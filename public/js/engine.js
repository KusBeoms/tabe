// 라운드 진행과 채점 (DOM 과 무관)
import { judge, strokes, charStrokes, decompose, normalize } from './hangul.js';

export function score(cpm, accuracy) {
  return Math.round(cpm * accuracy);
}

export class Round {
  constructor(kind, items, limitSec) {
    this.kind = kind;
    this.items = items;
    this.limitMs = limitSec * 1000;
    this.totalStrokes = items.reduce((n, it) => n + strokes(it.text), 0);
    this.index = 0;
    this.typed = '';
    this.correct = 0;       // 확정된 정타
    this.errors = 0;        // 확정된 오타
    this.passed = 0;        // 지나간 문제의 총 타수 (진행률용)
    this.wrongAt = new Set();
    this.log = [];
    this.combo = 0;
    this.maxCombo = 0;
    this.startedAt = null;
    this.itemStartedAt = 0;
    this.endedAt = 0;
  }

  start(now) { this.startedAt = this.itemStartedAt = now; }
  get item() { return this.items[this.index]; }
  get done() { return this.endedAt > 0; }

  /** 입력값 갱신. 글자별 판정을 돌려준다. */
  input(value) {
    if (this.done) return [];
    // 천지인의 점(ㆍ, ᆢ)은 모음을 만드는 중이므로 아직 친 글자로 보지 않는다
    this.typed = normalize(value).replace(/[\u318D\u119E\u11A2\u2025\u00B7]+$/, '');
    const marks = judge(this.item.text, this.typed);
    // 마지막 글자는 아직 만드는 중일 수 있다 (천지인은 '히'를 거쳐 '하'가 된다). 지나간 글자만 오타로 기록한다.
    marks.forEach((m, i) => { if (m === 'bad' && i < marks.length - 1 && i < this.item.text.length) this.wrongAt.add(i); });
    return marks;
  }

  /** 지금 문제에서 맞게 친 타수 */
  currentStrokes() {
    const marks = judge(this.item.text, this.typed);
    return marks.reduce((n, m, i) => {
      if (m === 'ok') return n + charStrokes(this.item.text[i]);
      if (m === 'pending') return n + Math.min(decompose(this.typed[i]).length, charStrokes(this.item.text[i]));
      return n;
    }, 0);
  }

  /** 현재 문제를 확정하고 다음으로 넘어간다. */
  submit(now) {
    if (this.done) return null;
    const { text, section } = this.item;
    const typed = this.typed;
    let correct = 0;
    let errors = 0;
    for (let i = 0; i < text.length; i++) {
      const n = charStrokes(text[i]);
      const right = typed[i] === text[i];
      if (right) correct += n;
      if (!right || this.wrongAt.has(i)) errors += n;
    }
    for (let i = text.length; i < typed.length; i++) errors += charStrokes(typed[i]);
    const ok = typed === text;
    const ms = Math.max(now - this.itemStartedAt, 1);
    const entry = { section, text, typed, ok, correct, errors, ms };
    this.log.push(entry);
    this.correct += correct;
    this.errors += errors;
    this.passed += correct;
    this.combo = ok ? this.combo + 1 : 0;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.index += 1;
    this.typed = '';
    this.wrongAt = new Set();
    this.itemStartedAt = now;
    if (this.index >= this.items.length) {
      this.index = this.items.length - 1;
      this.endedAt = Math.min(now, this.startedAt + this.limitMs);
    }
    return entry;
  }

  /** 시간 종료: 치던 부분까지만 인정한다. */
  timeout() {
    if (this.done) return;
    const { text, section } = this.item;
    const marks = judge(text, this.typed);
    const correct = this.currentStrokes();
    let errors = 0;
    for (let i = 0; i < text.length; i++) {
      if (this.wrongAt.has(i) || marks[i] === 'bad') errors += charStrokes(text[i]);
    }
    if (this.typed) {
      this.log.push({ section, text, typed: this.typed, ok: false, correct, errors, ms: this.limitMs - (this.itemStartedAt - this.startedAt) });
    }
    this.correct += correct;
    this.errors += errors;
    this.passed += correct;
    this.typed = '';
    this.endedAt = this.startedAt + this.limitMs;
  }

  stats(now) {
    const end = this.endedAt || Math.min(now, this.startedAt + this.limitMs);
    const elapsed = this.startedAt !== null ? Math.max(end - this.startedAt, 0) : 0;
    const live = this.done ? 0 : this.currentStrokes();
    const correct = this.correct + live;
    let liveErrors = 0;
    if (!this.done) for (const i of this.wrongAt) liveErrors += charStrokes(this.item.text[i]);
    const errors = this.errors + liveErrors;
    // 시작 직후 속도가 튀지 않도록 최소 2초로 나눈다
    const cpm = correct ? Math.round(correct / (Math.max(elapsed, 2000) / 60000)) : 0;
    const accuracy = correct + errors ? correct / (correct + errors) : 1;
    const progress = Math.min((this.passed + live) / this.totalStrokes, 1);
    return {
      cpm, accuracy, progress,
      score: score(cpm, accuracy),
      elapsed,
      remaining: Math.max(this.limitMs - elapsed, 0),
      correctItems: this.log.filter((e) => e.ok).length,
      totalItems: this.items.length,
      maxCombo: this.maxCombo,
    };
  }

  result(now) {
    const s = this.stats(now);
    const sections = [];
    for (const e of this.log) {
      let sec = sections.find((x) => x.name === e.section);
      if (!sec) sections.push(sec = { name: e.section, correct: 0, errors: 0, ms: 0, ok: 0, total: 0 });
      sec.correct += e.correct;
      sec.errors += e.errors;
      sec.ms += e.ms;
      sec.ok += e.ok ? 1 : 0;
      sec.total += 1;
    }
    return {
      kind: this.kind,
      cpm: s.cpm,
      accuracy: this.correct + this.errors ? s.accuracy : 0,
      progress: s.progress,
      score: s.score,
      seconds: Math.round(s.elapsed / 100) / 10,
      correctItems: s.correctItems,
      totalItems: s.totalItems,
      maxCombo: s.maxCombo,
      bestCpm: Math.round(Math.max(0, ...this.log.filter((e) => e.ok).map((e) => e.correct / (Math.max(e.ms, 1000) / 60000)))),
      sections: sections.map((x) => ({
        name: x.name,
        cpm: Math.round(x.correct / (Math.max(x.ms, 1000) / 60000)),
        accuracy: x.correct + x.errors ? x.correct / (x.correct + x.errors) : 0,
        ok: x.ok,
        total: x.total,
      })),
    };
  }
}

export const BOT_LEVELS = {
  easy: { name: '새싹', cpm: 150, accuracy: 0.92 },
  normal: { name: '보통', cpm: 280, accuracy: 0.95 },
  hard: { name: '고수', cpm: 430, accuracy: 0.97 },
  master: { name: '타신', cpm: 620, accuracy: 0.985 },
};

/** 컴퓨터 상대: 시간에 따른 진행 상황과 최종 결과 */
export function makeBot(level, round, random) {
  const base = BOT_LEVELS[level] || BOT_LEVELS.normal;
  const cpm = Math.round(base.cpm * (0.9 + random() * 0.2));
  const accuracy = Math.min(1, base.accuracy + (random() - 0.5) * 0.03);
  const finishMs = Math.min((round.totalStrokes / cpm) * 60000, round.limitMs);
  const total = round.totalStrokes;
  return {
    at(ms) {
      const t = Math.min(Math.max(ms, 0), finishMs);
      const progress = Math.min((cpm * t) / 60000 / total, 1);
      return { cpm: t > 0 ? cpm : 0, accuracy, progress, done: ms >= finishMs };
    },
    result() {
      const progress = Math.min((cpm * finishMs) / 60000 / total, 1);
      return { kind: round.kind, cpm, accuracy, progress, score: score(cpm, accuracy), seconds: Math.round(finishMs / 100) / 10 };
    },
  };
}
