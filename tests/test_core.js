// 실행: tests/run.sh (macOS 내장 JavaScriptCore)
import { decompose, strokes, judge, normalize } from '../public/js/hangul.js';
import { Round, makeBot } from '../public/js/engine.js';
import { keyKind, keyBatcher, tickSecond, leadTracker, comboLevel, resultSound, isNewBest } from '../public/js/cues.js';
import { buildRound, rng, MODES, ROUND_INFO, WORD_SECTIONS, SENTENCE_SETS, LONG_TEXTS } from '../public/js/content.js';

let fails = 0;
let count = 0;
function eq(actual, expected, label) {
  count++;
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fails++;
    print(`FAIL ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

eq(decompose('한'), 'ㅎㅏㄴ', 'decompose');
eq(decompose('값'), 'ㄱㅏㅂㅅ', 'decompose cluster');
eq(decompose('와'), 'ㅇㅗㅏ', 'decompose diphthong');
eq(strokes('한글'), 6, 'strokes');
eq(strokes('까'), 3, 'shift consonant is 2 strokes');
eq(strokes('가 나.'), 6, 'space and punctuation');
eq(normalize('‘a’'), "'a'", 'smart quotes');
eq(normalize('한'.normalize('NFD')), '한', 'NFD');

// 조합 중 상태
eq(judge('하늘', 'ㅎ'), ['pending'], 'initial consonant');
eq(judge('하늘', '하'), ['ok'], 'syllable');
eq(judge('하늘', '한'), ['pending'], 'dokkaebibul');
eq(judge('하늘', '하ㄴ'), ['ok', 'pending'], 'next initial');
eq(judge('값', '갑'), ['pending'], 'building cluster');
eq(judge('닭이', '달'), ['pending'], 'partial cluster');
eq(judge('과', '고'), ['pending'], 'partial diphthong');
eq(judge('하늘', '허'), ['bad'], 'wrong vowel');
eq(judge('하늘', '허늘'), ['bad', 'ok'], 'committed wrong');
eq(judge('가', '가나'), ['ok', 'bad'], 'overflow');

const items = [{ text: '나무', section: 'a' }, { text: '바다', section: 'b' }];
let r = new Round('word', items, 60);
r.start(1000);
r.input('나무'); r.submit(7000);
r.input('바다'); r.submit(13000);
let res = r.result(99999);
eq(r.done, true, 'done');
eq(res.accuracy, 1, 'perfect accuracy');
eq(res.progress, 1, 'full progress');
eq(res.cpm, 40, '8 strokes in 12s');
eq(res.score, 40, 'score');
eq(res.correctItems, 2, 'correct items');
eq(res.maxCombo, 2, 'combo');
eq(res.sections.map((s) => s.name), ['a', 'b'], 'sections');

// 고쳐 쓴 오타도 정확도에 반영
r = new Round('word', items, 60);
r.start(0);
r.input('너'); r.input('너무'); r.input('너'); r.input('나'); r.input('나무'); r.submit(1000);
eq(r.stats(1000).accuracy < 1, true, 'corrected typo counts');
eq(r.log[0].ok, true, 'but item is ok');

// 건너뛰면 오타 처리
r = new Round('word', items, 60);
r.start(0);
r.input('ㅋ'); r.submit(500); r.input('ㅋ'); r.submit(1000);
eq(r.result(1000).score, 0, 'skipping scores nothing');

// 천지인: 중간에 거쳐 가는 글자는 오타가 아니다
r = new Round('word', [{ text: '하늘', section: 'a' }], 60);
r.start(0);
for (const v of ['ㅎ', '히', 'ㅎㆍ', '하', '한', '하느', '하는', '하늘']) r.input(v);
r.submit(1000);
eq(r.result(1000).accuracy, 1, 'cheonjiin intermediates');

// 건너뛴 문제는 진행률에 넣지 않는다 / 아무것도 안 치면 정확도 0
r = new Round('word', items, 60);
r.start(0);
r.input('ㅋ'); r.submit(100);
eq(r.stats(100).progress, 0, 'skip gives no progress');
r = new Round('word', items, 10);
r.start(0);
r.timeout();
eq(r.result(20000).accuracy, 0, 'untouched round');

// 시간 종료
r = new Round('word', items, 10);
r.start(0);
r.input('나'); r.timeout();
res = r.result(20000);
eq(res.seconds, 10, 'timeout seconds');
eq(res.accuracy, 1, 'timeout does not punish untyped');
eq(res.progress > 0 && res.progress < 1, true, 'partial progress');
eq(r.submit(11000), null, 'no submit after done');

// 문제 생성
for (const kind of Object.keys(ROUND_INFO)) {
  eq(buildRound(kind, 42), buildRound(kind, 42), `deterministic ${kind}`);
}
eq(buildRound('word', 7).items.length, 20, '20 words');
eq(new Set(buildRound('word', 7).items.map((i) => i.section)).size, 4, '4 word sections');
eq(buildRound('sentence', 7).items.length, 6, '6 sentences');
eq(buildRound('long', 7, 'anthem').items.length, 16, 'anthem lines');
eq(buildRound('long', 7, 'nope').items.length, 16, 'unknown text falls back');
eq(MODES.battle.rounds, ['word', 'sentence', 'long'], 'battle rounds');

// 모든 문제는 두벌식 한글 키보드로 칠 수 있는 글자만 (영타 없음)
const all = [
  ...WORD_SECTIONS.flatMap((s) => s.words),
  ...SENTENCE_SETS.flatMap((s) => s.items),
  ...LONG_TEXTS.flatMap((t) => t.lines),
];
eq(all.filter((t) => !/^[가-힣 .,]+$/.test(t)), [], 'hangul only');
eq(all.filter((t) => t !== normalize(t) || /  /.test(t)), [], 'normalized');

const bot = makeBot('normal', new Round('word', buildRound('word', 1).items, 60), rng(1));
eq(bot.at(0).progress, 0, 'bot start');
eq(bot.at(60000).done, true, 'bot ends');
eq(bot.at(60000).progress, bot.result().progress, 'bot result matches');

// 효과음 판단 로직
eq(keyKind('insertText', ' '), 'space', 'space kind');
eq(keyKind('deleteContentBackward', null), 'delete', 'delete kind');
eq(keyKind('insertCompositionText', '한'), 'key', 'composition kind');
const heard = [];
let flush;
const batch = keyBatcher((k) => heard.push(k), (fn) => { flush = fn; });
batch('delete'); batch('key'); flush();           // 아이폰: 삭제+삽입
batch('key'); batch('space'); flush();            // 맥: 조합 확정+공백
batch('delete'); flush();
eq(heard, ['key', 'space', 'delete'], 'batched key sounds');
eq([11000, 10000, 9001, 1, 0].map(tickSecond), [0, 10, 10, 1, 0], 'tick seconds');
const lead = leadTracker(3000);
eq([lead(false, 0), lead(true, 100), lead(false, 200), lead(false, 3200), lead(false, 9000)], [null, 'lead', null, 'lost', null], 'lead changes');
eq([0, 4, 5, 10].map(comboLevel), [0, 0, 1, 2], 'combo levels');
eq([
  resultSound({ players: 1, rank: 1, tied: false }), resultSound({ players: 2, rank: 1, tied: false }),
  resultSound({ players: 2, rank: 1, tied: true }), resultSound({ players: 2, rank: 2, tied: false }),
], ['finish', 'win', 'draw', 'lose'], 'result sounds');
eq(isNewBest([], 'word', 100), false, 'first game is not a record');
eq(isNewBest([{ mode: 'word', total: 90 }, { mode: 'long', total: 999 }], 'word', 100), true, 'new best');
eq(isNewBest([{ mode: 'word', total: 100 }], 'word', 100), false, 'equal is not a record');

print(`${count - fails}/${count} passed`);
if (fails) throw new Error(`${fails} failed`);
