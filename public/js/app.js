// 화면 전환, 홈/대기실/결과/랭킹/기록/설정
import { MODES, ROUND_INFO, LONG_TEXTS } from './content.js';
import { BOT_LEVELS } from './engine.js';
import * as store from './store.js';
import * as net from './net.js';
import * as play from './play.js';
import { $, h, avatar, toast, AVATAR_COLORS } from './ui.js';
import * as sound from './sound.js';
import * as music from './music.js';
import { resultSound, isNewBest } from './cues.js';

const MODE_META = {
  battle: ['⚔️', '낱말→문장→긴 글'],
  word: ['🔤', '4가지 낱말 20개'],
  sentence: ['💬', '6가지 문장'],
  long: ['📜', '애국가·시'],
};
const OPPONENTS = { bot: '🤖 컴퓨터', online: '👥 친구', solo: '🙂 혼자' };
const profile = store.profile;

let room = null;       // 접속 중인 방
let snapshot = null;   // 마지막 방 상태
let lastLocal = null;  // 다시 하기용

function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  document.body.classList.toggle('playing', id === 'play');
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.go === id || (b.dataset.go === 'home' && ['lobby', 'play', 'result'].includes(id))));
  closeMenu();
  window.scrollTo(0, 0);
}

function playerName() {
  return (profile.name || '').trim() || '손님';
}

const me = () => ({ name: playerName(), avatar: profile.avatar });

/* ---------- 홈 ---------- */
function choices(container, entries, key, render) {
  container.replaceChildren(...entries.map(([value, label]) => h('button', {
    type: 'button',
    'aria-pressed': String(profile[key] === value),
    onclick: () => { store.save({ [key]: value }); renderHome(); },
  }, render ? render(value, label) : label)));
}

function renderHome() {
  choices($('#modeGrid'), Object.entries(MODES).map(([k, v]) => [k, v.name]), 'mode', (value, label) => [
    h('span', { class: 'icon' }, MODE_META[value][0]), h('span', {}, label), h('small', {}, MODE_META[value][1]),
  ]);
  choices($('#opponentSeg'), Object.entries(OPPONENTS), 'opponent');
  choices($('#levelSeg'), Object.entries(BOT_LEVELS).map(([k, v]) => [k, `${v.name} ${v.cpm}타`]), 'level');
  choices($('#textChips'), LONG_TEXTS.map((t) => [t.id, t.title]), 'textId');
  $('#botOptions').hidden = profile.opponent !== 'bot';
  $('#textOptions').hidden = !MODES[profile.mode].rounds.includes('long');
  $('#startBtn').textContent = profile.opponent === 'online' ? '친구 방 만들기' : '게임 시작';
  $('#nameInput').value = profile.name;
}

function goHome() {
  show('home');
  renderHome();
}

/* ---------- 로컬 대전 ---------- */
function startLocalMatch(config) {
  lastLocal = config;
  show('play');
  play.openMatch({ ...config, seed: Math.floor(Math.random() * 2 ** 31), me: me(), onFinish: showResult });
  play.focusInput(); // 반드시 터치/클릭 처리 안에서
  play.startLocal();
}

/* ---------- 친구 대전 ---------- */
function leaveRoom() {
  room?.leave();
  room = null;
  snapshot = null;
}

async function enterRoom(request) {
  const buttons = [$('#startBtn'), $('#joinBtn')];
  buttons.forEach((b) => { b.disabled = true; });
  try {
    const info = await request();
    leaveRoom();
    room = net.connect(info, onSnapshot, () => {
      room = null;
      snapshot = null;
      play.closeMatch();
      goHome();
      toast('방 연결이 끊어졌어요.');
    });
    $('#roomCode').textContent = info.code;
    $('#lobbyList').replaceChildren();
    $('#lobbyMode').textContent = '';
    $('#readyBtn').disabled = true;
    showInvite(info.code);
    show('lobby');
  } catch (error) {
    toast(error.message);
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
}

async function showInvite(code) {
  let origin = location.origin;
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    origin = (await net.health().catch(() => null))?.lan || origin;
  }
  $('#inviteUrl').textContent = `${origin}/?room=${code}`;
}

/** 대기실에 친구가 들어오거나 준비하면 알려 준다 */
function lobbySounds(before, after) {
  if (before?.status !== 'lobby' || after.status !== 'lobby') return;
  const old = new Map(before.players.map((p) => [p.id, p]));
  if (after.players.some((p) => !old.has(p.id))) sound.play('join');
  else if (after.players.some((p) => p.ready && !old.get(p.id).ready)) sound.play('ready');
}

function onSnapshot(next) {
  lobbySounds(snapshot, next);
  snapshot = next;
  if (play.isPlaying()) return play.applySnapshot(next);
  if ($('#lobby').classList.contains('active')) renderLobby();
  if ($('#result').classList.contains('active')) updateRematch();
}

function renderLobby() {
  const text = MODES[snapshot.mode].rounds.includes('long') ? ` · ${LONG_TEXTS.find((t) => t.id === snapshot.textId)?.title}` : '';
  $('#lobbyMode').textContent = `${MODES[snapshot.mode].name}${text}`;
  $('#lobbyList').replaceChildren(...snapshot.players.map((p) => h('li', {},
    avatar(p.avatar),
    h('span', {}, p.id === room.playerId ? `${p.name} (나)` : p.name),
    h('span', {}, p.ready ? '✅ 준비' : '⏳ 대기'),
  )));
  const mine = snapshot.players.find((p) => p.id === room.playerId);
  $('#readyBtn').disabled = snapshot.status !== 'lobby' || !mine || mine.ready;
}

/** 준비: 게임 화면으로 옮겨 키보드를 미리 연다 */
function ready() {
  if (!room || !snapshot) return;
  show('play');
  play.openMatch({
    mode: snapshot.mode, textId: snapshot.textId, opponent: 'online', seed: snapshot.seed,
    me: me(), room, onFinish: showResult, onReset: backToLobby,
  });
  play.focusInput();
  play.applySnapshot(snapshot);
  room.send('ready').catch((error) => {
    toast(error.message);
    play.closeMatch();
    backToLobby();
  });
}

function backToLobby() {
  show('lobby');
  if (snapshot) renderLobby();
}

/* ---------- 결과 ---------- */
const sum = (results) => results.reduce((n, r) => n + (r?.score || 0), 0);
const percent = (v) => `${Math.floor(v * 100)}%`;
const average = (list, key) => (list.length ? list.reduce((n, r) => n + r[key], 0) / list.length : 0);

function showResult(match) {
  const standings = match.players.map((p) => ({ ...p, total: sum(p.results) })).sort((a, b) => b.total - a.total);
  const mine = standings.find((p) => p.isMe);
  const rank = standings.filter((p) => p.total > mine.total).length + 1;
  const tied = standings.filter((p) => p.total === mine.total).length > 1;
  const details = match.details.filter(Boolean);

  sound.play(resultSound({ players: standings.length, rank, tied }), { delay: 0.25 });
  if (isNewBest(store.history(), match.mode, mine.total)) sound.play('record', { delay: 1.4 });

  store.addRecord({
    date: Date.now(), mode: match.mode, opponent: match.opponent, name: mine.name,
    total: mine.total, cpm: Math.round(average(details, 'cpm')), accuracy: average(details, 'accuracy'),
    rank, players: standings.length,
  });

  let banner = ['🎉', '완주했어요!'];
  if (standings.length > 1) {
    if (rank === 1 && tied) banner = ['🤝', '무승부!'];
    else if (rank === 1) banner = ['🏆', '우승!'];
    else banner = ['💪', `아쉬워요, ${rank}위`];
  }

  const table = h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, '순위'), h('th', {}, '총점'),
      match.rounds.map((k) => h('th', {}, ROUND_INFO[k].name)),
      h('th', { class: 'wide' }, '평균 타수'))),
    h('tbody', {}, standings.map((p) => h('tr', { class: p.isMe ? 'me' : '' },
      h('td', {}, `${standings.filter((o) => o.total > p.total).length + 1}위 ${p.name}`),
      h('td', {}, h('strong', {}, String(p.total))),
      match.rounds.map((k, i) => h('td', {}, String(p.results[i]?.score ?? 0))),
      h('td', { class: 'wide' }, String(Math.round(average(p.results.filter(Boolean), 'cpm')))),
    )))));

  const cards = details.map((r) => h('div', { class: 'card' },
    h('h2', {}, `${ROUND_INFO[r.kind].name} 분석`),
    h('div', { class: 'metrics' }, [
      ['타수', `${r.cpm}타`], ['정확도', percent(r.accuracy)], ['점수', `${r.score}점`],
      [r.kind === 'word' ? '맞힌 낱말' : '맞힌 줄', `${r.correctItems}/${r.totalItems}`], ['최고 타수', `${r.bestCpm}타`], ['연속 정답', `${r.maxCombo}`],
    ].map(([label, value]) => h('div', {}, h('span', {}, label), h('b', {}, value)))),
    r.kind !== 'long' && r.sections.length ? [h('h3', {}, '부문별 (타수 · 정확도)'), sectionRows(r.sections)] : null,
  ));

  const again = h('button', { class: 'primary big', id: 'againBtn' }, '다시 하기');
  again.addEventListener('click', () => {
    if (match.opponent !== 'online') return startLocalMatch(lastLocal);
    if (!room) return goHome();
    room.send('rematch').then(() => { show('lobby'); if (snapshot) renderLobby(); }).catch((e) => toast(e.message));
  });

  $('#result').replaceChildren(
    h('div', { class: 'banner' }, h('div', { class: 'emoji' }, banner[0]), h('h1', {}, banner[1]),
      h('p', { class: 'muted' }, `${MODES[match.mode].name} · 점수 = 타수 × 정확도`)),
    h('div', { class: 'card' }, h('h2', {}, '최종 결과'), table),
    ...cards,
    h('div', { class: 'actions' }, again,
      h('button', { class: 'big', onclick: () => { leaveRoom(); goHome(); } }, '처음으로')),
  );
  show('result');
}

function updateRematch() {
  // 다른 사람이 먼저 '다시 하기'를 누르면 방이 대기 상태가 된다
  if (snapshot.status === 'lobby') {
    const button = $('#againBtn');
    if (button) button.textContent = '다시 하기 (친구가 기다려요)';
  }
}

function sectionRows(sections) {
  const best = Math.max(1, ...sections.map((s) => s.cpm));
  return sections.map((s) => h('div', { class: 'section-row' },
    h('span', {}, s.name),
    h('span', { class: 'bar' }, h('i', { style: `width:${(s.cpm / best) * 100}%` })),
    h('span', {}, `${s.cpm}타 · ${percent(s.accuracy)}`),
  ));
}

/* ---------- 랭킹·기록·설정 ---------- */
const dateText = (t) => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

let rankMode = 'battle';
function renderRank() {
  const top = store.history().filter((r) => r.mode === rankMode).sort((a, b) => b.total - a.total).slice(0, 10);
  $('#rank').replaceChildren(
    h('div', { class: 'hero' }, h('div', { class: 'pill-title' }, '🏆 랭킹')),
    h('div', { class: 'card' },
      h('div', { class: 'seg' }, Object.entries(MODES).map(([k, v]) => h('button', {
        'aria-pressed': String(k === rankMode), onclick: () => { rankMode = k; renderRank(); },
      }, v.name.replace(' 배틀', '')))),
      top.length ? h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['순위', '타수', '정확도', '점수', '날짜'].map((t) => h('th', {}, t)))),
        h('tbody', {}, top.map((r, i) => h('tr', {},
          h('td', {}, `${['🥇', '🥈', '🥉'][i] || `${i + 1}위`} ${r.name}`),
          h('td', {}, String(r.cpm)), h('td', {}, percent(r.accuracy)), h('td', {}, String(r.total)), h('td', {}, dateText(r.date)),
        ))))) : h('p', { class: 'empty' }, '아직 기록이 없어요. 한 판 해 보세요!'),
      h('p', { class: 'muted small' }, '이 기기에 저장된 기록의 순위예요.'),
    ),
  );
}

function renderHistory() {
  const list = store.history();
  const recent = list.slice(0, 20).reverse();
  const best = Math.max(1, ...recent.map((r) => r.cpm));
  $('#history').replaceChildren(
    h('div', { class: 'hero' }, h('div', { class: 'pill-title' }, '📊 기록')),
    h('div', { class: 'card' }, list.length ? [
      h('div', { class: 'metrics' }, [
        ['게임 수', `${list.length}판`], ['최고 타수', `${Math.max(...list.map((r) => r.cpm))}타`], ['평균 정확도', percent(average(list, 'accuracy'))],
      ].map(([a, b]) => h('div', {}, h('span', {}, a), h('b', {}, b)))),
      h('h3', {}, '최근 타수 변화'),
      h('div', { class: 'chart' }, recent.map((r) => h('i', { style: `height:${(r.cpm / best) * 100}%`, title: `${r.cpm}타` }))),
      h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['방식', '타수', '정확도', '결과', '날짜'].map((t) => h('th', {}, t)))),
        h('tbody', {}, list.map((r) => h('tr', {},
          h('td', {}, MODES[r.mode]?.name || r.mode), h('td', {}, String(r.cpm)), h('td', {}, percent(r.accuracy)),
          h('td', {}, r.players > 1 ? `${r.rank}위` : '혼자'), h('td', {}, dateText(r.date)),
        ))))),
      h('button', {
        class: 'link',
        onclick: () => { if (confirm('모든 기록을 지울까요?')) { store.clearHistory(); renderHistory(); } },
      }, '기록 모두 지우기'),
    ] : h('p', { class: 'empty' }, '아직 기록이 없어요.')),
  );
}

function renderSettings() {
  $('#settings').replaceChildren(
    h('div', { class: 'hero' }, h('div', { class: 'pill-title' }, '⚙️ 설정')),
    h('div', { class: 'card' },
      h('label', { class: 'field' }, '별명', h('input', {
        maxlength: '10', value: profile.name, autocomplete: 'off', oninput: (e) => store.save({ name: e.target.value }),
      })),
      h('h3', {}, '캐릭터 색'),
      h('div', { class: 'swatches' }, AVATAR_COLORS.map((_, i) => h('button', {
        'aria-label': `캐릭터 ${i + 1}`, 'aria-pressed': String(profile.avatar === i),
        onclick: () => { store.save({ avatar: i }); renderSettings(); },
      }, avatar(i)))),
      h('p', { class: 'muted small' }, '두벌식·천지인 등 한글 키보드로 바꾼 뒤 게임하세요.'),
    ),
    soundCard(),
  );
}

/* ---------- 효과음 ---------- */
const PREVIEWS = [
  ['글자', 'key'], ['스페이스', 'space'], ['지우기', 'delete'],
  ['카운트다운', 'count', { step: 3 }], ['시작', 'go'], ['정답', 'correct'], ['틀림', 'wrong'], ['오타', 'typo'],
  ['연속 정답', 'combo', { level: 2 }], ['째깍', 'tick'], ['시간 종료', 'timeup'], ['라운드 완료', 'clear'], ['전환', 'whoosh'],
  ['1위 등극', 'lead'], ['1위 뺏김', 'lost'], ['상대 완주', 'rival'], ['친구 입장', 'join'], ['준비', 'ready'],
  ['우승', 'win'], ['패배', 'lose'], ['무승부', 'draw'], ['완주', 'finish'], ['최고 기록', 'record'], ['알림', 'notice'],
];

function applySound() {
  const { keyStyle, keyVolume, fxVolume, musicVolume } = profile;
  sound.configure({ on: profile.sound, keyStyle, keyVolume, fxVolume, musicVolume });
  music.setEnabled(profile.sound);
  const button = $('#muteBtn');
  button.textContent = profile.sound ? '🔊' : '🔇';
  button.setAttribute('aria-label', profile.sound ? '소리 끄기' : '소리 켜기');
}

function saveSound(changes) {
  store.save(changes);
  applySound();
}

function volume(label, key, preview) {
  return h('label', { class: 'volume' }, h('span', {}, label), h('input', {
    type: 'range', min: '0', max: '100', step: '5', value: String(profile[key]),
    oninput: (e) => saveSound({ [key]: Number(e.target.value) }),
    onchange: () => { if (preview) sound.play(preview); },
  }));
}

function soundCard() {
  const option = (key, value, label) => h('button', {
    'aria-pressed': String(profile[key] === value),
    'data-quiet': '',
    onclick: () => { saveSound({ [key]: value }); sound.play(key === 'keyStyle' ? 'key' : 'tap'); renderSettings(); },
  }, label);
  return h('div', { class: 'card' },
    h('h2', {}, '소리'),
    h('div', { class: 'seg' }, option('sound', true, '켜기'), option('sound', false, '끄기')),
    h('h3', {}, '타건음'),
    h('div', { class: 'seg' }, Object.entries(sound.KEY_STYLES).map(([value, label]) => option('keyStyle', value, label))),
    volume('타건음 크기', 'keyVolume', 'key'),
    volume('효과음 크기', 'fxVolume', 'correct'),
    volume('배경음악 크기', 'musicVolume'),
    h('h3', {}, '효과음 들어보기'),
    h('div', { class: 'chips' }, PREVIEWS.map(([label, name, options]) => h('button', {
      'data-quiet': '', onclick: () => sound.play(name, options),
    }, label))),
    h('p', { class: 'muted small' }, '아이폰은 무음 모드이면 소리가 나지 않아요.'),
  );
}

/* ---------- 공통 ---------- */
function closeMenu() {
  $('#nav').classList.remove('open');
  $('#menuBtn').setAttribute('aria-expanded', 'false');
}

function quit() {
  if (!confirm('게임을 그만둘까요?')) { play.focusInput(); return false; }
  play.closeMatch();
  leaveRoom();
  goHome();
  return true;
}

document.querySelectorAll('[data-go]').forEach((button) => button.addEventListener('click', () => {
  if (play.isPlaying() && !quit()) return;
  const target = button.dataset.go;
  leaveRoom();
  if (target === 'home') return goHome();
  ({ rank: renderRank, history: renderHistory, settings: renderSettings })[target]();
  show(target);
}));

$('#menuBtn').addEventListener('click', () => {
  const open = $('#nav').classList.toggle('open');
  $('#menuBtn').setAttribute('aria-expanded', String(open));
});
$('#nameInput').addEventListener('input', (e) => store.save({ name: e.target.value }));
$('#startBtn').addEventListener('click', () => {
  const { mode, textId, opponent, level } = profile;
  if (opponent === 'online') return enterRoom(() => net.createRoom({ ...me(), mode, textId }));
  startLocalMatch({ mode, textId, opponent, level });
});

function join() {
  const code = $('#codeInput').value.trim();
  if (!/^\d{4}$/.test(code)) return toast('방 번호 4자리를 입력하세요.');
  enterRoom(() => net.joinRoom(code, me()));
}
$('#joinBtn').addEventListener('click', join);
$('#codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
$('#readyBtn').addEventListener('click', ready);
$('#lobbyLeave').addEventListener('click', () => { leaveRoom(); goHome(); });
$('#quitBtn').addEventListener('click', quit);
$('#copyBtn').addEventListener('click', async () => {
  const text = $('#inviteUrl').textContent;
  try {
    await navigator.clipboard.writeText(text);
    toast('복사했어요.');
  } catch {
    // http 주소에서는 클립보드를 쓸 수 없다
    getSelection().selectAllChildren($('#inviteUrl'));
    toast('주소를 길게 눌러 복사하세요.');
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.isComposing && play.isPlaying()) quit();
});
window.addEventListener('pagehide', () => leaveRoom());
// 뒤로 가기 캐시에서 되살아나면 방은 이미 나간 상태라 새로 연다
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

// 키보드가 올라오면 보이는 영역에 맞춘다 (iOS Safari)
function fitViewport() {
  const vv = window.visualViewport;
  const height = vv ? vv.height : window.innerHeight;
  const root = document.documentElement.style;
  root.setProperty('--vv-height', `${height}px`);
  root.setProperty('--vv-top', `${vv ? vv.offsetTop : 0}px`);
  document.body.classList.toggle('compact', height < 560);
}
window.visualViewport?.addEventListener('resize', fitViewport);
window.visualViewport?.addEventListener('scroll', fitViewport);
window.addEventListener('resize', fitViewport);

// 버튼 누름 소리 (소리를 직접 내는 버튼은 data-quiet)
document.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button && !button.matches('[data-quiet]')) sound.play('tap');
});
$('#muteBtn').addEventListener('click', () => saveSound({ sound: !profile.sound }));

fitViewport();
applySound();
goHome();

const invited = new URLSearchParams(location.search).get('room');
if (invited && /^\d{4}$/.test(invited)) {
  $('#codeInput').value = invited;
  window.history.replaceState(null, '', location.pathname);
  $('#joinBox').scrollIntoView({ block: 'center' });
  toast('별명을 정하고 참가하기를 누르세요.');
}
