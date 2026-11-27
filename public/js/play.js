// 게임 화면: 라운드 진행, 입력 처리, 상대 표시
import { Round, makeBot, BOT_LEVELS } from './engine.js';
import { buildRound, rng, MODES, ROUND_INFO } from './content.js';
import { normalize } from './hangul.js';
import { $, h, avatar, AVATAR_COLORS } from './ui.js';
import * as sound from './sound.js';
import * as music from './music.js';
import { keyKind, keyBatcher, tickSecond, leadTracker, comboLevel } from './cues.js';

const COUNTDOWN_MS = 3500;
const BREAK_MS = 6000;
const input = $('#typeInput');

let match = null;
let timer = 0;
let composing = false; // 데스크톱 IME 조합 중 (아이폰 한글 키보드는 조합 이벤트가 없다)
let clearing = false;
const keySound = keyBatcher((kind) => sound.play(kind));

/** 입력창 비우기. 조합 중이면 포커스를 풀어 남은 글자가 다음 문제에 붙지 않게 한다. */
function clearInput() {
  clearing = true;
  const refocus = composing && document.activeElement === input;
  if (refocus) input.blur();
  input.value = '';
  composing = false;
  if (refocus) focusInput();
  clearing = false;
}

export function isPlaying() { return match !== null; }

/** 입력창에 포커스 (아이폰 키보드는 터치 동작 안에서만 열린다) */
export function focusInput() { input.focus({ preventScroll: true }); }

/**
 * config: { mode, textId, opponent: 'bot'|'solo'|'online', level, seed, me:{name,avatar},
 *           room?, onFinish(match), onQuit() }
 */
export function openMatch(config) {
  closeMatch();
  const me = { id: config.room ? config.room.playerId : 'me', ...config.me, isMe: true, results: [], live: { cpm: 0, progress: 0 } };
  match = {
    ...config,
    rounds: MODES[config.mode].rounds,
    players: [me],
    meId: me.id,
    details: [],
    index: -1,
    phase: 'idle',
    round: null,
    bot: null,
    startAt: 0,
    lastSent: 0,
    lastCount: 0,
  };
  if (config.opponent === 'bot') {
    const level = BOT_LEVELS[config.level] || BOT_LEVELS.normal;
    match.players.push({ id: 'bot', name: `컴퓨터(${level.name})`, avatar: me.avatar === 1 ? 3 : 1, results: [], live: { cpm: 0, progress: 0 } });
  }
  input.value = '';
  input.readOnly = false;
  $('#target').replaceChildren();
  $('#nextLine').textContent = '';
  $('#sectionTag').textContent = '';
  $('#itemCount').textContent = '';
  $('#hint').textContent = '';
  $('#roundTag').textContent = MODES[config.mode].name;
  $('#limitTag').textContent = `⏱ ${ROUND_INFO[match.rounds[0]].limit}초`;
  renderRacers();
  showOverlay(h('h2', {}, '잠시만요'), h('p', {}, '다른 참가자를 기다리고 있어요.'));
  timer = setInterval(tick, 100);
  music.start();
}

export function closeMatch() {
  clearInterval(timer);
  music.stop();
  match = null;
  clearInput();
  input.blur();
  $('#overlay').hidden = true;
}

/** 로컬(컴퓨터·혼자) 대전 시작 */
export function startLocal() { prepareRound(0, COUNTDOWN_MS); }

/** 서버가 보내는 방 상태 반영 */
export function applySnapshot(snapshot) {
  if (!match || !match.room) return;
  // 접속이 끊긴 사이에 게임이 끝나고 방이 다시 열린 경우
  if (match.index >= 0 && (snapshot.status === 'lobby' || snapshot.seed !== match.seed)) {
    const { onReset } = match;
    closeMatch();
    return onReset();
  }
  match.players = snapshot.players.map((p) => ({ ...p, isMe: p.id === match.meId }));
  // 늦게 도착한 알림에 속지 않도록, 가장 덜 지연된 값으로 서버 시계 차이를 잡는다
  match.clock = Math.max(match.clock ?? -Infinity, snapshot.now - Date.now());
  const startAt = snapshot.startAt - match.clock;
  if (snapshot.status === 'playing' && snapshot.round > match.index) {
    match.seed = snapshot.seed;
    prepareRound(snapshot.round, startAt - Date.now());
  } else if (snapshot.status === 'playing' && match.phase === 'countdown') {
    match.startAt = startAt;
  }
  if (snapshot.status === 'done' && match.index >= 0) finishMatch();
  else renderRacers();
}

function prepareRound(index, delay) {
  // 이전 라운드를 못 끝낸 상태로 넘어온 경우(백그라운드 탭 등)
  if (match.phase === 'playing') { match.round.timeout(); match.details[match.index] = match.round.result(Date.now()); }
  const kind = match.rounds[index];
  const built = buildRound(kind, match.seed, match.textId);
  match.index = index;
  match.round = new Round(kind, built.items, ROUND_INFO[kind].limit);
  match.bot = match.opponent === 'bot' ? makeBot(match.level, match.round, rng(match.seed + index + 99)) : null;
  match.startAt = Date.now() + delay;
  match.phase = 'countdown';
  match.title = built.title;
  match.lastCount = 0;
  match.lastTick = 0;
  match.lead = leadTracker();
  match.rivalsDone = new Set();
  match.players.forEach((p) => { p.live = { cpm: 0, progress: 0 }; });
  const label = match.rounds.length > 1 ? `${index + 1}라운드 · ${ROUND_INFO[kind].name}` : `${ROUND_INFO[kind].name} 배틀`;
  $('#playTitle').textContent = `⚔️ ${label}`;
  $('#limitTag').textContent = `⏱ ${ROUND_INFO[kind].limit}초`;
  clearInput();
  renderItem();
  renderRacers();
  renderStats(match.round.stats(match.startAt));
  tick();
}

function tick() {
  if (!match) return;
  const now = Date.now();
  if (match.phase === 'countdown') {
    const left = match.startAt - now;
    if (left <= 0) return begin();
    const count = Math.ceil(left / 1000);
    if (count !== match.lastCount) {
      if (count > 3 && !match.lastCount && match.index > 0) sound.play('whoosh', { delay: 0.7 });
      match.lastCount = count;
      if (count > 3) showBreak(count);
      else {
        sound.play('count', { step: count });
        showOverlay(h('h2', {}, `${match.title} 준비`), h('div', { class: 'count' }, String(count)),
          h('p', {}, match.round.kind === 'word' ? '낱말을 치고 스페이스 또는 엔터' : '한 줄을 다 치고 스페이스 또는 엔터'));
      }
    }
  } else if (match.phase === 'playing') {
    if (now - match.startAt >= match.round.limitMs) {
      match.round.timeout();
      return finishRound(true);
    }
    const stats = match.round.stats(now);
    renderStats(stats);
    updateMe(stats);
    updateBot(now);
    playCues(stats, renderRacers(), now);
    if (match.room && now - match.lastSent > 400) {
      match.lastSent = now;
      send('progress', { cpm: stats.cpm, progress: stats.progress }).catch(() => {});
    }
  }
}

function begin() {
  match.phase = 'playing';
  match.round.start(match.startAt);
  clearInput();
  $('#overlay').hidden = true;
  focusInput();
  renderItem();
  updateHint();
  sound.play('go');
}

/** 게임 중 상황 효과음: 마지막 10초, 1위 변동, 상대 완주 */
function playCues(stats, ranked, now) {
  const second = tickSecond(stats.remaining);
  if (second && second !== match.lastTick) {
    match.lastTick = second;
    sound.play('tick', { urgent: second <= 3 });
  }
  if (ranked.length < 2) return;
  const [first, runnerUp] = ranked.map((r) => r.p);
  if (first.live.progress > runnerUp.live.progress) {
    const change = match.lead(Boolean(first.isMe), now);
    if (change) sound.play(change);
  }
  for (const p of match.players) {
    if (p.isMe || match.rivalsDone.has(p.id)) continue;
    const finished = p.id === 'bot' ? p.live.done && stats.remaining > 500 : (p.results?.length || 0) > match.index;
    if (finished) {
      match.rivalsDone.add(p.id);
      sound.play('rival');
    }
  }
}

function updateMe(stats) {
  const me = match.players.find((p) => p.isMe);
  if (me) me.live = { cpm: stats.cpm, progress: stats.progress };
}

function updateBot(now) {
  const bot = match.players.find((p) => p.id === 'bot');
  if (bot && match.bot) bot.live = match.bot.at(now - match.startAt);
}

function send(action, body) {
  const { room, seed, index } = match;
  return room.send(action, { ...body, seed, round: index });
}

function finishRound(timedOut = false) {
  const result = match.round.result(Date.now());
  match.details[match.index] = result;
  match.phase = 'waiting';
  clearInput();
  renderStats(match.round.stats(Date.now()));
  updateMe(result);
  // 로컬 마지막 라운드는 곧바로 결과 효과음이 나온다
  if (timedOut) sound.play('timeup');
  else if (match.room || match.index + 1 < match.rounds.length) sound.play('clear', { delay: 0.2 });
  if (match.room) {
    renderRacers();
    showOverlay(h('h2', {}, '완료!'), summary(result), h('p', {}, '다른 참가자를 기다리는 중…'));
    submitResult(match, match.index, result);
    return;
  }
  match.players[0].results[match.index] = result;
  const bot = match.players.find((p) => p.id === 'bot');
  if (bot) {
    const botResult = match.bot.result();
    bot.results[match.index] = botResult;
    bot.live = { cpm: botResult.cpm, progress: botResult.progress };
  }
  renderRacers();
  if (match.index + 1 < match.rounds.length) prepareRound(match.index + 1, BREAK_MS);
  else finishMatch();
}

function submitResult(current, index, result, attempt = 0) {
  if (match !== current || current.index !== index) return;
  current.room.send('result', { result, seed: current.seed, round: index }).catch(() => {
    if (attempt < 5) setTimeout(() => submitResult(current, index, result, attempt + 1), 1000);
  });
}

function summary(result) {
  return h('p', {}, `${result.cpm}타/분 · 정확도 ${Math.round(result.accuracy * 100)}% · ${result.score}점`);
}

function showBreak(count) {
  const previous = match.details[match.index - 1];
  showOverlay(
    h('h2', {}, previous ? `${ROUND_INFO[previous.kind].name} 라운드 끝!` : '곧 시작합니다'),
    previous ? summary(previous) : null,
    h('p', {}, `다음: ${match.title} (${count - 3}초 후 카운트다운)`),
  );
}

function showOverlay(...children) {
  const box = $('#overlayBox');
  box.replaceChildren(...children.filter(Boolean),
    h('button', { class: 'link quit-over', onclick: () => $('#quitBtn').click() }, '그만하기'));
  $('#overlay').hidden = false;
}

function finishMatch() {
  const done = match;
  clearInterval(timer);
  music.stop(); // 결과 효과음이 잘 들리게
  match = null;
  clearInput();
  input.blur();
  $('#overlay').hidden = true;
  done.onFinish(done);
}

function renderItem() {
  const { round, phase } = match;
  const { text, section } = round.item;
  const hidden = phase === 'countdown';
  // 시작 전에는 문제를 가려 미리 외우지 못하게 한다
  $('#target').replaceChildren(...[...(hidden ? '준비하세요' : text)].map((c) => h('span', {}, c)));
  $('#sectionTag').textContent = hidden ? match.title : section;
  $('#itemCount').textContent = `${round.index + 1} / ${round.items.length}`;
  const next = round.items[round.index + 1];
  $('#nextLine').textContent = !hidden && next ? `다음: ${next.text}` : '';
  if (!hidden) paint(round.input(input.value));
}

function paint(marks) {
  const spans = $('#target').children;
  for (let i = 0; i < spans.length; i++) {
    spans[i].className = marks[i] || (i === marks.length ? 'cursor' : '');
  }
  // 목표보다 길게 친 경우
  input.classList.toggle('over', marks.length > spans.length);
}

function renderStats(stats) {
  const seconds = Math.ceil(stats.remaining / 1000);
  $('#statTime').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  $('#statProgress').textContent = `${Math.floor(stats.progress * 100)}%`;
  $('#statCpm').textContent = stats.cpm;
  $('#statAcc').textContent = `${Math.floor(stats.accuracy * 100)}%`;
}

function renderRacers() {
  const list = $('#racers');
  $('#playerCount').textContent = `👥 ${match.players.length}명`;
  const finished = Math.max(match.index, 0);
  const total = (p) => (p.results || []).slice(0, finished).reduce((n, r) => n + r.score, 0);
  // 순위: 지난 라운드 합계 + 이번 라운드 진행률
  const ranked = match.players
    .map((p) => ({ p, past: total(p) }))
    .sort((a, b) => b.p.live.progress - a.p.live.progress || b.past - a.past || b.p.live.cpm - a.p.live.cpm);
  const ids = match.players.map((p) => p.id).join();
  if (list.dataset.ids !== ids) {
    list.dataset.ids = ids;
    list.replaceChildren(...match.players.map((p) => h('li', { 'data-id': p.id },
      h('span', { class: 'crown' }),
      avatar(p.avatar),
      h('span', { class: 'racer-name' }, h('em', {}), h('span', {})),
      h('span', { class: 'racer-cpm' }, h('b', {}, '0'), h('small', {}, '타/분')),
      h('span', { class: 'bar' }, h('i', { style: `width:0;background:${AVATAR_COLORS[p.avatar]}` })),
      h('span', { class: 'racer-pct' }),
    )));
  }
  ranked.forEach(({ p }, rank) => {
    const li = [...list.children].find((el) => el.dataset.id === String(p.id));
    const [crown, , name, cpm, bar, pct] = li.children;
    if (list.children[rank] !== li) list.insertBefore(li, list.children[rank]);
    crown.textContent = rank === 0 && ranked.length > 1 && p.live.progress > 0 ? '👑' : '';
    name.firstChild.textContent = `${rank + 1}위`;
    name.firstChild.className = rank === 0 ? 'first' : '';
    name.lastChild.textContent = !p.isMe && p.online === false ? `${p.name} (끊김)` : p.name;
    li.classList.toggle('me', Boolean(p.isMe));
    cpm.firstChild.textContent = p.live.cpm;
    bar.firstChild.style.width = `${p.live.progress * 100}%`;
    pct.textContent = `${Math.floor(p.live.progress * 100)}%`;
  });
  return ranked;
}

function submit() {
  const entry = match.round.submit(Date.now());
  if (!entry) return;
  const level = comboLevel(match.round.combo);
  if (level) sound.play('combo', { level });
  else sound.play(entry.ok ? 'correct' : 'wrong');
  if (entry.ok && match.round.kind !== 'word') sound.play('bell');
  clearInput();
  if (match.round.done) return finishRound();
  renderItem();
}

function handleInput() {
  if (clearing || !match || match.phase !== 'playing') return;
  const { round } = match;
  const target = round.item.text;
  const value = normalize(input.value);
  const typos = round.wrongAt.size;
  if (round.kind === 'word' && /\s/.test(value)) {
    const typed = value.replace(/\s/g, '');
    if (!typed) { input.value = ''; return; }
    round.input(typed);
    return submit();
  }
  if (round.kind !== 'word' && /\s$/.test(value)) {
    const body = value.slice(0, -1);
    // 줄 끝까지 쳤거나, 띄어쓰기를 빠뜨려 조금 짧지만 마지막 글자까지 친 경우
    if (body.length >= target.length || (body.length >= target.length - 2 && body.endsWith(target.slice(-1)))) {
      round.input(body);
      return submit();
    }
  }
  paint(round.input(value));
  if (round.wrongAt.size > typos) sound.play('typo');
  // 마지막 문제는 다 맞게 치면 바로 끝
  if (round.index === round.items.length - 1 && value === target) submit();
}

function handleEnter() {
  if (!match || match.phase !== 'playing') return;
  const { round } = match;
  paint(round.input(input.value));
  if (!round.typed) return;
  keySound('space');
  submit();
}

function updateHint() {
  const hint = $('#hint');
  const focused = document.activeElement === input;
  hint.textContent = focused ? '스페이스 / 엔터: 다음 · Esc: 나가기' : '👆 여기를 눌러 키보드를 열어 주세요';
  hint.classList.toggle('show', !focused);
}

input.addEventListener('input', (event) => {
  if (!clearing && match?.phase === 'playing') keySound(keyKind(event.inputType, event.data));
  handleInput();
});
input.addEventListener('keydown', (event) => {
  // 한글 조합 중의 엔터는 무시한다 (조합이 끝난 뒤의 엔터가 따로 온다)
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    if (!event.repeat) handleEnter();
  }
});
input.addEventListener('compositionstart', () => { composing = true; });
input.addEventListener('compositionend', () => { composing = false; });
input.addEventListener('focus', updateHint);
input.addEventListener('blur', updateHint);
for (const type of ['paste', 'drop']) input.addEventListener(type, (e) => e.preventDefault());

// 소리 버튼을 눌러도 키보드가 닫히지 않게
$('#muteBtn').addEventListener('mousedown', (event) => event.preventDefault());

// 게임 화면의 다른 곳을 눌러도 키보드가 닫히지 않게 한다
$('#play').addEventListener('mousedown', (event) => {
  if (event.target !== input && !event.target.closest('button')) event.preventDefault();
});
$('#play').addEventListener('click', (event) => {
  if (!event.target.closest('button')) focusInput();
});
