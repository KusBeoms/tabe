// 이 기기에 저장하는 설정과 기록
const KEY = 'hangul-battle';
const DEFAULTS = { name: '', avatar: 0, sound: true, keyStyle: 'brown', keyVolume: 70, fxVolume: 80, musicVolume: 35, mode: 'battle', opponent: 'bot', level: 'normal', textId: 'anthem' };

function read() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY)) || {};
    return {
      profile: { ...DEFAULTS, ...data.profile },
      history: Array.isArray(data.history) ? data.history : [],
    };
  } catch {
    return { profile: { ...DEFAULTS }, history: [] };
  }
}

const state = read();

function write() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 비공개 모드 등에서는 저장하지 않는다 */ }
}

export const profile = state.profile;
export const history = () => state.history;
export function save(changes) { Object.assign(state.profile, changes); write(); }
export function addRecord(record) {
  state.history.unshift(record);
  state.history.length = Math.min(state.history.length, 100);
  write();
}
export function clearHistory() { state.history.length = 0; write(); }
