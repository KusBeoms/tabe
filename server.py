#!/usr/bin/env python3
"""한글 타자 배틀 서버: 정적 파일 + 친구 대전 방 (SSE). 표준 라이브러리만 사용."""
import argparse
import ipaddress
import json
import math
import os
import queue
import re
import secrets
import socket
import threading
import time
import traceback
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

PUBLIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")

# public/js/content.js 의 MODES, ROUND_INFO 와 같아야 한다 (테스트가 확인)
MODES = {"battle": ["word", "sentence", "long"], "word": ["word"], "sentence": ["sentence"], "long": ["long"]}
LIMITS = {"word": 60, "sentence": 90, "long": 120}
TEXTS = {"anthem", "prologue", "azalea", "sisters", "arirang"}

COUNTDOWN = 3.5       # 라운드 시작 전 대기(초)
BREAK = 6.0           # 라운드 사이 결과 확인 시간(초)
GRACE = 8.0           # 제한 시간 뒤 결과를 기다리는 여유(초)
DROP_AFTER = 20.0     # 게임 중 연결이 끊긴 참가자를 내보내는 시간(초)
LOBBY_DROP_AFTER = 180.0  # 대기실: 초대 주소를 보내러 다른 앱에 다녀올 수 있게 넉넉히
ROOM_TTL = 3600       # 아무 일 없는 방 삭제(초)
MAX_ROOMS = 200
MAX_PLAYERS = 4
MAX_BODY = 4096
MAX_ROOMS_PER_IP = 5
MAX_JOINS_PER_MINUTE = 20   # 방 번호 마구 넣기 방지 (IP 당)
MAX_STREAMS = 2             # 참가자 한 명의 동시 접속
MAX_CONNECTIONS = 128


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def push(q, item):
    """큐에는 최신 상태 하나만 남긴다. 호출할 때 LOBBY.lock 을 잡고 있어야 한다."""
    try:
        q.get_nowait()
    except queue.Empty:
        pass
    q.put_nowait(item)


def trusted_host(header):
    """IP 주소, localhost, *.local 로 들어온 요청만 받는다 (DNS 리바인딩 차단)."""
    try:
        host = urlsplit("//" + header).hostname or ""
        if host == "localhost" or host.endswith(".local"):
            return True
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def clean_name(value):
    name = re.sub(r"[\x00-\x1f\x7f<>]", "", str(value or "")).strip()[:10]
    return name or "손님"


def number(value, low, high):
    try:
        n = float(value)
    except (TypeError, ValueError, OverflowError):
        return low
    if not math.isfinite(n):
        return low
    return min(max(n, low), high)


def clean_result(raw):
    raw = raw if isinstance(raw, dict) else {}
    cpm = round(number(raw.get("cpm"), 0, 2000))
    accuracy = number(raw.get("accuracy"), 0, 1)
    return {
        "cpm": cpm,
        "accuracy": accuracy,
        "progress": number(raw.get("progress"), 0, 1),
        "score": round(cpm * accuracy),
        "seconds": round(number(raw.get("seconds"), 0, 600), 1),
    }


ZERO = {"cpm": 0, "accuracy": 0, "progress": 0, "score": 0, "seconds": 0}


class Player:
    def __init__(self, pid, name, avatar):
        self.id = pid
        self.token = secrets.token_urlsafe(16)
        self.name = name
        self.avatar = avatar
        self.ready = False
        self.live = {"cpm": 0, "progress": 0}
        self.results = []
        self.streams = []
        self.seen = time.monotonic()

    def public(self):
        return {"id": self.id, "name": self.name, "avatar": self.avatar, "ready": self.ready,
                "online": bool(self.streams), "live": self.live, "results": self.results}


class Room:
    def __init__(self, code, mode, text_id):
        self.code = code
        self.mode = mode
        self.text_id = text_id
        self.rounds = MODES[mode]
        self.players = {}
        self.next_id = 1
        self.touched = time.monotonic()
        self.reset()

    def reset(self):
        self.status = "lobby"
        self.round = 0
        self.start_at = 0.0
        self.seed = secrets.randbelow(2**31)
        for p in self.players.values():
            p.ready = False
            p.results = []
            p.live = {"cpm": 0, "progress": 0}

    def add(self, name, avatar):
        if self.status != "lobby":
            raise ApiError(409, "이미 게임이 시작된 방입니다.")
        if len(self.players) >= MAX_PLAYERS:
            raise ApiError(409, "방이 가득 찼습니다.")
        used = {other.avatar for other in self.players.values()}
        if avatar in used:  # 색이 겹치면 구분되게 바꾼다
            avatar = next(i for i in range(6) if i not in used)
        p = Player(self.next_id, name, avatar)
        self.next_id += 1
        self.players[p.id] = p
        return p

    def snapshot(self):
        return {"code": self.code, "mode": self.mode, "textId": self.text_id, "status": self.status,
                "round": self.round, "seed": self.seed, "startAt": int(self.start_at * 1000),
                "now": int(time.time() * 1000),
                "players": [p.public() for p in self.players.values()]}

    def broadcast(self):
        data = f"data: {json.dumps(self.snapshot(), ensure_ascii=False)}\n\n".encode()
        for p in self.players.values():
            for q in p.streams:
                push(q, data)

    def start_round(self, index, delay):
        self.status = "playing"
        self.round = index
        self.start_at = time.time() + delay
        for p in self.players.values():
            p.live = {"cpm": 0, "progress": 0}

    def advance(self):
        """모두 결과를 냈거나 시간이 지나면 다음 라운드로."""
        if self.status != "playing" or not self.players:
            return False
        expired = time.time() > self.start_at + LIMITS[self.rounds[self.round]] + GRACE
        if not expired and any(len(p.results) <= self.round for p in self.players.values()):
            return False
        for p in self.players.values():
            while len(p.results) <= self.round:
                p.results.append(dict(ZERO))
        if self.round + 1 < len(self.rounds):
            self.start_round(self.round + 1, BREAK)
        else:
            self.status = "done"
        return True

    def maybe_start(self):
        if self.status == "lobby" and len(self.players) >= 2 and all(p.ready for p in self.players.values()):
            self.start_round(0, COUNTDOWN)


class Lobby:
    def __init__(self):
        self.rooms = {}
        self.lock = threading.RLock()
        self.joins = {}

    def limit_joins(self, ip):
        with self.lock:
            now = time.monotonic()
            recent = [t for t in self.joins.get(ip, []) if now - t < 60]
            if len(recent) >= MAX_JOINS_PER_MINUTE:
                raise ApiError(429, "잠시 후 다시 시도하세요.")
            self.joins[ip] = recent + [now]

    def create(self, body, ip):
        mode = body.get("mode")
        if not isinstance(mode, str) or mode not in MODES:
            raise ApiError(400, "알 수 없는 게임 방식입니다.")
        text_id = body.get("textId")
        if not isinstance(text_id, str) or text_id not in TEXTS:
            text_id = "anthem"
        with self.lock:
            if len(self.rooms) >= MAX_ROOMS:
                raise ApiError(503, "방이 너무 많습니다. 잠시 후 다시 시도하세요.")
            if sum(1 for r in self.rooms.values() if r.owner == ip) >= MAX_ROOMS_PER_IP:
                raise ApiError(429, "방을 너무 많이 만들었습니다. 잠시 후 다시 시도하세요.")
            while True:
                code = f"{secrets.randbelow(10000):04d}"
                if code not in self.rooms:
                    break
            room = Room(code, mode, text_id)
            room.owner = ip
            player = room.add(clean_name(body.get("name")), int(number(body.get("avatar"), 0, 5)))
            self.rooms[code] = room
            return {"code": code, "playerId": player.id, "token": player.token}

    def room(self, code):
        room = self.rooms.get(code)
        if not room:
            raise ApiError(404, "방을 찾을 수 없습니다.")
        return room

    def player(self, room, token):
        for p in room.players.values():
            if isinstance(token, str) and secrets.compare_digest(p.token.encode(), token.encode()):
                return p
        raise ApiError(403, "참가 정보가 올바르지 않습니다.")

    def action(self, code, name, body):
        with self.lock:
            room = self.room(code)
            room.touched = time.monotonic()
            if name == "join":
                p = room.add(clean_name(body.get("name")), int(number(body.get("avatar"), 0, 5)))
                room.broadcast()
                return {"code": code, "playerId": p.id, "token": p.token}
            p = self.player(room, body.get("token"))
            p.seen = time.monotonic()
            current = body.get("round") == room.round and body.get("seed") == room.seed
            if name == "ready":
                if room.status == "lobby":
                    p.ready = True
                    room.maybe_start()
            elif name == "progress":
                if room.status == "playing" and current:
                    p.live = {"cpm": round(number(body.get("cpm"), 0, 2000)),
                              "progress": number(body.get("progress"), 0, 1)}
            elif name == "result":
                if room.status == "playing" and current and len(p.results) == room.round:
                    result = clean_result(body.get("result"))
                    p.results.append(result)
                    p.live = {"cpm": result["cpm"], "progress": result["progress"]}
                    room.advance()
            elif name == "rematch":
                if room.status == "done":
                    room.reset()
            elif name == "leave":
                self.remove(room, p)
                return {"ok": True}
            else:
                raise ApiError(404, "없는 요청입니다.")
            room.broadcast()
            return {"ok": True}

    def remove(self, room, player):
        room.players.pop(player.id, None)
        for q in player.streams:
            push(q, None)
        if not room.players:
            self.rooms.pop(room.code, None)
            return
        room.advance()
        room.maybe_start()
        room.broadcast()

    def tick(self):
        with self.lock:
            now = time.monotonic()
            for room in list(self.rooms.values()):
                if now - room.touched > ROOM_TTL:
                    for p in list(room.players.values()):
                        for q in p.streams:
                            push(q, None)
                    del self.rooms[room.code]
                    continue
                for p in list(room.players.values()):
                    limit = DROP_AFTER if room.status == "playing" else LOBBY_DROP_AFTER
                    if not p.streams and now - p.seen > limit:
                        self.remove(room, p)
                if room.code in self.rooms and room.advance():
                    room.broadcast()


LOBBY = Lobby()
ROOM_PATH = re.compile(r"^/api/rooms/(\d{4})/([a-z]+)$")


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript; charset=utf-8",
                      ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8"}
    timeout = 30

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC, **kwargs)

    def log_message(self, fmt, *args):
        pass  # 토큰이 URL 에 담기므로 접속 기록을 남기지 않는다

    def end_headers(self):
        # 큰 음원은 매번 다시 받지 않도록 하루 동안 저장
        audio = urlsplit(self.path).path.startswith("/audio/")
        self.send_header("Cache-Control", "max-age=86400" if audio else "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def send_head(self):
        """부분 요청(Range) 지원. 아이폰 Safari 는 이게 없으면 음악을 재생하지 않는다."""
        self.remaining = None
        match = re.fullmatch(r"bytes=(\d{0,15})-(\d{0,15})", self.headers.get("Range", ""))
        path = self.translate_path(self.path)
        if not match or not any(match.groups()) or not os.path.isfile(path):
            return super().send_head()
        first, last = match.groups()
        source = open(path, "rb")
        size = os.fstat(source.fileno()).st_size
        start = int(first) if first else max(size - int(last), 0)
        end = min(int(last), size - 1) if first and last else size - 1
        if start > end:
            source.close()
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        source.seek(start)
        self.remaining = end - start + 1
        return source

    def copyfile(self, source, outputfile):
        try:
            if self.remaining is None:
                return super().copyfile(source, outputfile)
            while self.remaining > 0:
                chunk = source.read(min(self.remaining, 65536))
                if not chunk:
                    break
                outputfile.write(chunk)
                self.remaining -= len(chunk)
        except OSError:  # 브라우저가 재생 중에 연결을 끊는 것은 정상
            self.close_connection = True

    def list_directory(self, path):
        self.send_error(404)
        return None

    def reply(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def handle(self):
        if not self.server.slots.acquire(blocking=False):
            return
        try:
            super().handle()
        finally:
            self.server.slots.release()

    def do_GET(self):
        if not trusted_host(self.headers.get("Host", "")):
            return self.reply(421, {"error": "허용되지 않은 주소입니다."})
        url = urlsplit(self.path)
        if url.path == "/api/health":
            return self.reply(200, {"ok": True, "lan": getattr(self.server, "lan_url", None)})
        match = ROOM_PATH.match(url.path)
        if match and match.group(2) == "events":
            return self.stream(match.group(1), parse_qs(url.query).get("token", [""])[0])
        return super().do_GET()

    def do_POST(self):
        try:
            if not trusted_host(self.headers.get("Host", "")):
                raise ApiError(421, "허용되지 않은 주소입니다.")
            # JSON 만 받는다: 다른 사이트의 단순 폼 요청 차단
            if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
                raise ApiError(415, "JSON 요청만 받습니다.")
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 <= length <= MAX_BODY:
                    raise ApiError(413, "요청이 너무 큽니다.")
                body = json.loads(self.rfile.read(length) or b"{}")
            except (ValueError, RecursionError):
                raise ApiError(400, "잘못된 요청입니다.")
            if not isinstance(body, dict):
                raise ApiError(400, "잘못된 요청입니다.")
            path = urlsplit(self.path).path
            if path == "/api/rooms":
                return self.reply(200, LOBBY.create(body, self.client_address[0]))
            match = ROOM_PATH.match(path)
            if not match:
                raise ApiError(404, "없는 요청입니다.")
            if match.group(2) == "join":
                LOBBY.limit_joins(self.client_address[0])
            return self.reply(200, LOBBY.action(match.group(1), match.group(2), body))
        except ApiError as error:
            return self.reply(error.status, {"error": error.message})

    def stream(self, code, token):
        q = queue.Queue(maxsize=1)
        try:
            with LOBBY.lock:
                room = LOBBY.room(code)
                player = LOBBY.player(room, token)
                while len(player.streams) >= MAX_STREAMS:
                    push(player.streams.pop(0), None)
                player.streams.append(q)
                room.broadcast()
        except ApiError as error:
            return self.reply(error.status, {"error": error.message})
        try:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.end_headers()
            while True:
                try:
                    data = q.get(timeout=5)
                    if data is None:
                        self.wfile.write(b"event: gone\ndata: {}\n\n")
                        self.wfile.flush()
                        return
                    self.wfile.write(data)
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")
                self.wfile.flush()
        except OSError:
            pass
        finally:
            with LOBBY.lock:
                if q in player.streams:
                    player.streams.remove(q)
                player.seen = time.monotonic()
                if player.id in room.players:
                    room.broadcast()


def ticker():
    while True:
        time.sleep(0.5)
        try:
            LOBBY.tick()
        except Exception:  # 한 번의 오류로 방 정리가 영영 멈추지 않게
            traceback.print_exc()


class Server(ThreadingHTTPServer):
    daemon_threads = True
    lan_url = None

    def __init__(self, *args):
        self.slots = threading.BoundedSemaphore(MAX_CONNECTIONS)
        super().__init__(*args)


def lan_ip():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("10.255.255.255", 1))
            return s.getsockname()[0]
        except OSError:
            return None


def main():
    parser = argparse.ArgumentParser(description="한글 타자 배틀 서버")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--host", default="0.0.0.0", help="이 컴퓨터에서만 쓰려면 127.0.0.1")
    args = parser.parse_args()
    server = Server((args.host, args.port), Handler)
    threading.Thread(target=ticker, daemon=True).start()
    print(f"이 컴퓨터:  http://localhost:{args.port}")
    ip = lan_ip()
    if args.host == "0.0.0.0" and ip:
        server.lan_url = f"http://{ip}:{args.port}"
        print(f"같은 와이파이의 아이폰:  {server.lan_url}")
    print("종료: Ctrl+C", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
