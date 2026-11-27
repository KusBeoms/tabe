import json
import os
import re
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server  # noqa: E402


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.MAX_ROOMS_PER_IP = server.MAX_JOINS_PER_MINUTE = 1000
        cls.httpd = server.Server(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def post(self, path, body, content_type="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        request = urllib.request.Request(self.base + path, data, {"Content-Type": content_type})
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.load(error)

    def room(self, code):
        return server.LOBBY.rooms[code]

    def make_pair(self, mode="battle"):
        _, a = self.post("/api/rooms", {"name": "가", "mode": mode})
        _, b = self.post(f"/api/rooms/{a['code']}/join", {"name": "나"})
        return a["code"], a, b

    def act(self, code, who, action, **extra):
        room = server.LOBBY.rooms.get(code)
        base = {"token": who["token"]}
        if room:
            base.update(round=room.round, seed=room.seed)
        return self.post(f"/api/rooms/{code}/{action}", {**base, **extra})

    def test_static_and_traversal(self):
        with urllib.request.urlopen(self.base + "/", timeout=5) as response:
            self.assertIn("타자", response.read().decode())
        for path in ("/../server.py", "/%2e%2e/server.py", "/js/"):
            with self.assertRaises(urllib.error.HTTPError, msg=path) as raised:
                urllib.request.urlopen(self.base + path, timeout=5)
            raised.exception.close()

    def test_range_requests(self):
        def get(value, path="/styles.css"):
            request = urllib.request.Request(self.base + path, headers={"Range": value})
            try:
                with urllib.request.urlopen(request, timeout=5) as response:
                    return response.status, response.headers.get("Content-Range"), response.read()
            except urllib.error.HTTPError as error:
                with error:
                    return error.code, error.headers.get("Content-Range"), b""

        with open(os.path.join(server.PUBLIC, "styles.css"), "rb") as f:
            data = f.read()
        size = len(data)
        self.assertEqual(get("bytes=0-1"), (206, f"bytes 0-1/{size}", data[:2]))
        self.assertEqual(get("bytes=10-"), (206, f"bytes 10-{size - 1}/{size}", data[10:]))
        self.assertEqual(get("bytes=-5"), (206, f"bytes {size - 5}-{size - 1}/{size}", data[-5:]))
        self.assertEqual(get(f"bytes=0-{size * 9}")[2], data)
        self.assertEqual(get(f"bytes={size}-")[:2], (416, f"bytes */{size}"))
        self.assertEqual(get("junk")[0], 200)
        self.assertEqual(get("bytes=0-1", "/%2e%2e/server.py")[0], 404)

    def test_full_battle(self):
        code, a, b = self.make_pair()
        room = self.room(code)
        self.act(code, a, "ready")
        self.assertEqual(room.status, "lobby")
        self.act(code, b, "ready")
        self.assertEqual((room.status, room.round), ("playing", 0))
        for index in range(3):
            self.assertEqual(room.round, index)
            self.act(code, a, "result", result={"cpm": 300, "accuracy": 0.5, "score": 99999})
            self.act(code, a, "result", result={"cpm": 900, "accuracy": 1})  # 중복은 무시
            self.act(code, b, "result", result={"cpm": 200, "accuracy": 1})
        self.assertEqual(room.status, "done")
        results = [p.results for p in room.players.values()]
        self.assertEqual([r["score"] for r in results[0]], [150, 150, 150])
        self.assertEqual([r["score"] for r in results[1]], [200, 200, 200])
        seed = room.seed
        self.act(code, a, "rematch")
        self.assertEqual(room.status, "lobby")
        self.assertNotEqual(room.seed, seed)

    def test_stale_round_ignored(self):
        code, a, b = self.make_pair()
        self.act(code, a, "ready")
        self.act(code, b, "ready")
        self.act(code, a, "result", round=2, result={"cpm": 100, "accuracy": 1})
        self.assertEqual(self.room(code).players[a["playerId"]].results, [])

    def test_timeout_and_leave(self):
        code, a, b = self.make_pair("word")
        self.act(code, a, "ready")
        self.act(code, b, "ready")
        room = self.room(code)
        self.act(code, a, "result", result={"cpm": 100, "accuracy": 1})
        room.start_at = time.time() - 1000
        server.LOBBY.tick()
        self.assertEqual(room.status, "done")
        self.assertEqual(room.players[b["playerId"]].results[0]["score"], 0)
        self.act(code, a, "leave")
        self.act(code, b, "leave")
        self.assertNotIn(code, server.LOBBY.rooms)

    def test_bad_input(self):
        code, a, b = self.make_pair()
        self.assertEqual(self.post("/api/rooms", {"mode": "x"})[0], 400)
        self.assertEqual(self.post("/api/rooms", {"mode": []})[0], 400)
        self.assertEqual(self.post("/api/rooms", b"{oops")[0], 400)
        self.assertEqual(self.post("/api/rooms", b"[1]")[0], 400)
        self.assertEqual(self.post("/api/rooms", {"mode": "word"}, "text/plain")[0], 415)
        self.assertEqual(self.post("/api/rooms", b"x" * 5000)[0], 413)
        self.assertEqual(self.post(f"/api/rooms/{code}/ready", {"token": "wrong"})[0], 403)
        self.assertEqual(self.post(f"/api/rooms/{code}/ready", {"token": "한글"})[0], 403)
        self.assertEqual(self.post("/api/rooms/0000x/join", {})[0], 404)
        self.assertEqual(server.clean_name("<img src=x>"), "img src=x")
        self.assertEqual(server.clean_result({"cpm": float("nan"), "accuracy": 9})["score"], 0)
        self.assertEqual(server.clean_result("junk")["cpm"], 0)

    def test_room_full(self):
        code, a, b = self.make_pair()
        self.post(f"/api/rooms/{code}/join", {})
        self.post(f"/api/rooms/{code}/join", {})
        self.assertEqual(len({p.avatar for p in self.room(code).players.values()}), 4)
        self.assertEqual(self.post(f"/api/rooms/{code}/join", {})[0], 409)

    def test_events_stream(self):
        code, a, b = self.make_pair()
        url = f"{self.base}/api/rooms/{code}/events?token={a['token']}"
        with urllib.request.urlopen(url, timeout=5) as response:
            line = response.readline().decode()
        snapshot = json.loads(line[len("data: "):])
        self.assertEqual(len(snapshot["players"]), 2)
        self.assertNotIn("token", line)

    def test_limits(self):
        for host, ok in {"localhost:8000": True, "192.168.0.5:8000": True, "[::1]:8000": True,
                         "mac.local:8000": True, "evil.example:8000": False, "": False}.items():
            self.assertEqual(server.trusted_host(host), ok, host)
        lobby = server.Lobby()
        server.MAX_ROOMS_PER_IP, server.MAX_JOINS_PER_MINUTE = 1, 2
        try:
            lobby.create({"mode": "word"}, "a")
            self.assertRaises(server.ApiError, lobby.create, {"mode": "word"}, "a")
            lobby.create({"mode": "word"}, "b")
            lobby.limit_joins("a")
            lobby.limit_joins("a")
            self.assertRaises(server.ApiError, lobby.limit_joins, "a")
        finally:
            server.MAX_ROOMS_PER_IP = server.MAX_JOINS_PER_MINUTE = 1000

    def test_stream_cap(self):
        code, a, b = self.make_pair()
        url = f"{self.base}/api/rooms/{code}/events?token={a['token']}"
        streams = [urllib.request.urlopen(url, timeout=5) for _ in range(4)]
        try:
            self.assertEqual(len(self.room(code).players[a["playerId"]].streams), server.MAX_STREAMS)
        finally:
            for s in streams:
                s.close()

    def test_constants_match_client(self):
        path = os.path.join(os.path.dirname(__file__), "..", "public", "js", "content.js")
        with open(path, encoding="utf-8") as f:
            source = f.read()
        for kind, limit in server.LIMITS.items():
            self.assertRegex(source, rf"{kind}: {{ name: '[^']+', limit: {limit} }}")
        for mode, rounds in server.MODES.items():
            joined = ", ".join(f"'{r}'" for r in rounds)
            self.assertRegex(source, rf"{mode}: {{ name: '[^']+', rounds: \[{joined}\] }}")
        self.assertEqual(set(re.findall(r"\{ id: '(\w+)', title", source)), server.TEXTS)


if __name__ == "__main__":
    unittest.main()
