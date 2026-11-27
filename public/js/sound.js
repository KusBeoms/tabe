// 효과음. 음원 파일 없이 Web Audio 로 합성한다.

export const KEY_STYLES = { blue: '청축', brown: '갈축', red: '적축', typewriter: '타자기', off: '끄기' };
const KEY_SOUNDS = new Set(['key', 'space', 'delete', 'bell']);

const noiseBuffers = new WeakMap();

function noiseBuffer(ctx) {
  let buffer = noiseBuffers.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  return buffer;
}

function envelope(ctx, out, at, dur, peak) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + Math.min(0.005, dur / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  gain.connect(out);
  return gain;
}

/** 그리기 도구: tone(음), noise(잡음). 시각 t0 기준의 초 단위 */
function kit(ctx, out, t0) {
  return {
    tone(freq, { at = 0, dur = 0.12, gain = 0.2, type = 'sine', to } = {}) {
      const start = t0 + at;
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (to) osc.frequency.exponentialRampToValueAtTime(to, start + dur);
      osc.connect(envelope(ctx, out, start, dur, gain));
      osc.start(start);
      osc.stop(start + dur + 0.02);
    },
    noise({ at = 0, dur = 0.03, gain = 0.3, filter = 'bandpass', freq = 2000, q = 1, to } = {}) {
      const start = t0 + at;
      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer(ctx);
      const biquad = ctx.createBiquadFilter();
      biquad.type = filter;
      biquad.Q.value = q;
      biquad.frequency.setValueAtTime(freq, start);
      if (to) biquad.frequency.exponentialRampToValueAtTime(to, start + dur);
      source.connect(biquad);
      biquad.connect(envelope(ctx, out, start, dur, gain));
      source.start(start, Math.random() * 0.5);
      source.stop(start + dur + 0.02);
    },
  };
}

/** 스타일별 자판 소리. pitch 로 높낮이, weight 로 길이를 바꾼다. */
const SWITCHES = {
  blue(s, p, w) {
    s.noise({ freq: 4200 * p, q: 1.5, dur: 0.012 * w, gain: 0.5 });
    s.noise({ at: 0.018, freq: 3200 * p, q: 2, dur: 0.018 * w, gain: 0.35 });
    s.tone(2100 * p, { dur: 0.012 * w, gain: 0.05, type: 'square' });
  },
  brown(s, p, w) {
    s.noise({ freq: 2200 * p, q: 0.9, dur: 0.03 * w, gain: 0.45 });
    s.tone(190 * p, { dur: 0.035 * w, gain: 0.12, type: 'triangle' });
  },
  red(s, p, w) {
    s.noise({ filter: 'lowpass', freq: 950 * p, dur: 0.045 * w, gain: 0.5 });
    s.tone(140 * p, { dur: 0.05 * w, gain: 0.18 });
  },
  typewriter(s, p, w) {
    s.noise({ filter: 'highpass', freq: 2600 * p, dur: 0.035 * w, gain: 0.2 });
    s.tone(760 * p, { dur: 0.02 * w, gain: 0.06, type: 'square', to: 300 * p });
    s.noise({ at: 0.03, freq: 1200 * p, dur: 0.02 * w, gain: 0.12 });
  },
};

const arpeggio = (s, notes, { step = 0.08, dur = 0.16, gain = 0.18, type = 'triangle' } = {}) =>
  notes.forEach((f, i) => s.tone(f, { at: i * step, dur, gain, type }));
const chord = (s, notes, { at = 0, dur = 0.4, gain = 0.12, type = 'triangle' } = {}) =>
  notes.forEach((f) => s.tone(f, { at, dur, gain, type }));
const vary = () => 0.92 + Math.random() * 0.16;
const press = (s, style, pitch, weight) => (SWITCHES[style] || SWITCHES.brown)(s, pitch, weight);

const SOUNDS = {
  // 타건음
  key: (s, o) => press(s, o.style, vary(), 1),
  space: (s, o) => { press(s, o.style, 0.6 * vary(), 1.6); s.tone(100, { dur: 0.07, gain: 0.16 }); },
  delete: (s) => s.noise({ freq: 2600, to: 900, q: 0.7, dur: 0.07, gain: 0.22 }),
  bell: (s) => { s.tone(2093, { dur: 0.7, gain: 0.14 }); s.tone(4186, { dur: 0.4, gain: 0.05 }); },
  // 진행·판정
  count: (s, o) => s.tone({ 3: 440, 2: 523, 1: 659 }[o.step] || 440, { dur: 0.18, gain: 0.25, type: 'triangle' }),
  go: (s) => { s.tone(523, { dur: 0.1, gain: 0.2, type: 'triangle' }); chord(s, [659, 784, 1047], { at: 0.09 }); },
  correct: (s) => { s.tone(1319, { dur: 0.09, gain: 0.14 }); s.tone(1760, { at: 0.05, dur: 0.14, gain: 0.1 }); },
  wrong: (s) => s.tone(185, { dur: 0.16, gain: 0.12, type: 'square', to: 140 }),
  typo: (s) => s.tone(920, { dur: 0.03, gain: 0.07, type: 'triangle', to: 700 }),
  combo: (s, o) => {
    const base = 523 * 2 ** ((Math.min(o.level || 1, 4) - 1) / 6);
    arpeggio(s, [base, base * 1.26, base * 1.5, base * 2], { step: 0.06 });
  },
  tick: (s, o) => s.tone(o.urgent ? 1568 : 1047, { dur: 0.05, gain: o.urgent ? 0.2 : 0.12, type: 'square' }),
  timeup: (s) => { chord(s, [147, 156], { dur: 0.6, gain: 0.13, type: 'sawtooth' }); },
  clear: (s) => arpeggio(s, [659, 784, 1047], { step: 0.1, dur: 0.22 }),
  whoosh: (s) => s.noise({ freq: 300, to: 3200, q: 0.7, dur: 0.35, gain: 0.7 }),
  // 대결
  lead: (s) => s.tone(520, { dur: 0.18, gain: 0.16, type: 'triangle', to: 1180 }),
  lost: (s) => s.tone(620, { dur: 0.22, gain: 0.16, type: 'triangle', to: 260 }),
  rival: (s) => { s.tone(988, { dur: 0.25, gain: 0.16 }); s.tone(740, { at: 0.18, dur: 0.35, gain: 0.16 }); },
  join: (s) => s.tone(300, { dur: 0.12, gain: 0.22, to: 900 }),
  ready: (s) => { s.noise({ freq: 3000, dur: 0.02, gain: 0.3 }); s.tone(880, { at: 0.03, dur: 0.1, gain: 0.16 }); },
  win: (s) => {
    arpeggio(s, [523, 659, 784], { step: 0.12, dur: 0.18 });
    chord(s, [784, 1047, 1319], { at: 0.38, dur: 0.7 });
  },
  lose: (s) => arpeggio(s, [440, 370, 294], { step: 0.18, dur: 0.3, gain: 0.16 }),
  draw: (s) => { chord(s, [523, 784], { dur: 0.2 }); chord(s, [523, 784], { at: 0.25, dur: 0.4 }); },
  finish: (s) => { arpeggio(s, [523, 784], { step: 0.14, dur: 0.2 }); chord(s, [659, 1047], { at: 0.3, dur: 0.5 }); },
  record: (s) => arpeggio(s, [1568, 2093, 2637, 3136, 2637, 3136], { step: 0.07, dur: 0.18, gain: 0.09, type: 'sine' }),
  // 화면 조작
  tap: (s) => s.tone(660, { dur: 0.04, gain: 0.09, to: 440 }),
  notice: (s) => arpeggio(s, [880, 1175], { step: 0.07, dur: 0.12, gain: 0.12, type: 'sine' }),
};

export const SOUND_NAMES = Object.keys(SOUNDS);

/** 주어진 AudioContext(OfflineAudioContext 포함)의 출력에 소리를 예약한다. */
export function render(ctx, out, name, options = {}, at = ctx.currentTime) {
  SOUNDS[name]?.(kit(ctx, out, at), options);
}

const settings = { on: true, keyStyle: 'brown', keyVolume: 70, fxVolume: 80, musicVolume: 35 };
let ctx = null;
let buses = null;

function applyVolume() {
  if (!buses) return;
  buses.keys.gain.value = settings.keyVolume / 100;
  buses.fx.gain.value = settings.fxVolume / 100;
  buses.music.gain.value = settings.musicVolume / 100;
}

export function configure(changes) {
  Object.assign(settings, changes);
  applyVolume();
}

/** 터치·키 입력 안에서 불러야 아이폰에서 소리가 난다. */
export function unlock() {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      buses = { keys: ctx.createGain(), fx: ctx.createGain(), music: ctx.createGain() };
      for (const bus of Object.values(buses)) bus.connect(ctx.destination);
      applyVolume();
      // 확인 창 등으로 오디오가 잠깐 멈추면 바로 깨운다 (멈춘 채로는 페이드가 진행되지 않는다)
      ctx.onstatechange = () => {
        if (!document.hidden && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume()?.catch(() => {});
      };
    }
    // iOS 는 앱을 전환하면 'suspended' 나 'interrupted' 가 된다
    if (ctx.state !== 'running') ctx.resume()?.catch(() => {});
  } catch { /* 소리 없이 진행 */ }
}

/** 배경음악을 같은 출력에 연결한다. 아이폰은 audio.volume 을 무시해서 이렇게 해야 음량이 조절된다. */
export function connectMusic(element) {
  if (!ctx) {
    element.volume = settings.musicVolume / 100;
    return null;
  }
  const fader = ctx.createGain(); // 페이드용. 음량 설정(buses.music)과 따로 움직인다
  fader.gain.value = 0;
  ctx.createMediaElementSource(element).connect(fader);
  fader.connect(buses.music);
  return fader;
}

/** 지금 크기에서 목표 크기까지 seconds 동안 서서히 바꾼다. */
export function fade(node, target, seconds) {
  if (!node) return;
  const now = ctx.currentTime;
  const from = node.gain.value;
  node.gain.cancelScheduledValues(now);
  node.gain.setValueAtTime(from, now);
  node.gain.linearRampToValueAtTime(target, now + seconds);
}

/** 효과음 재생. options.delay(초) 만큼 늦출 수 있다. */
export function play(name, options = {}) {
  const isKey = KEY_SOUNDS.has(name);
  if (!settings.on) return;
  if (isKey && settings.keyStyle === 'off') return;
  if (name === 'bell' && settings.keyStyle !== 'typewriter') return;
  document.dispatchEvent(new CustomEvent('sfx', { detail: name })); // 자동 검증용
  if (!ctx || document.hidden) return;
  try {
    if (ctx.state === 'suspended') ctx.resume()?.catch(() => {});
    if (ctx.state === 'closed' || ctx.state === 'interrupted') return;
    render(ctx, isKey ? buses.keys : buses.fx, name, { style: settings.keyStyle, ...options }, ctx.currentTime + (options.delay || 0));
  } catch { /* 소리 문제로 게임이 멈추지 않게 */ }
}

if (typeof document !== 'undefined') {
  for (const type of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(type, unlock, { capture: true, passive: true });
}
