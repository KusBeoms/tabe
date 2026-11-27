// 한글 자모 분해, 타수 계산, 입력 판정
const CHO = ['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
const JUNG = ['ㅏ','ㅐ','ㅑ','ㅒ','ㅓ','ㅔ','ㅕ','ㅖ','ㅗ','ㅘ','ㅙ','ㅚ','ㅛ','ㅜ','ㅝ','ㅞ','ㅟ','ㅠ','ㅡ','ㅢ','ㅣ'];
const JONG = ['','ㄱ','ㄲ','ㄳ','ㄴ','ㄵ','ㄶ','ㄷ','ㄹ','ㄺ','ㄻ','ㄼ','ㄽ','ㄾ','ㄿ','ㅀ','ㅁ','ㅂ','ㅄ','ㅅ','ㅆ','ㅇ','ㅈ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];

// 두벌식에서 두 번 눌러 만드는 겹모음·겹받침
const SPLIT = {
  'ㅘ':'ㅗㅏ','ㅙ':'ㅗㅐ','ㅚ':'ㅗㅣ','ㅝ':'ㅜㅓ','ㅞ':'ㅜㅔ','ㅟ':'ㅜㅣ','ㅢ':'ㅡㅣ',
  'ㄳ':'ㄱㅅ','ㄵ':'ㄴㅈ','ㄶ':'ㄴㅎ','ㄺ':'ㄹㄱ','ㄻ':'ㄹㅁ','ㄼ':'ㄹㅂ','ㄽ':'ㄹㅅ','ㄾ':'ㄹㅌ','ㄿ':'ㄹㅍ','ㅀ':'ㄹㅎ','ㅄ':'ㅂㅅ',
};
// Shift 를 함께 눌러야 하는 자모는 2타
const SHIFTED = new Set(['ㄲ','ㄸ','ㅃ','ㅆ','ㅉ','ㅒ','ㅖ']);

export function decompose(ch) {
  const code = ch.charCodeAt(0) - 0xac00;
  let parts;
  if (code >= 0 && code <= 11171) {
    parts = [CHO[Math.floor(code / 588)], JUNG[Math.floor((code % 588) / 28)], JONG[code % 28]];
  } else {
    parts = [ch];
  }
  return parts.map((p) => SPLIT[p] || p).join('');
}

export function charStrokes(ch) {
  let n = 0;
  for (const j of decompose(ch)) n += SHIFTED.has(j) ? 2 : 1;
  return n;
}

export function strokes(text) {
  let n = 0;
  for (const ch of text) n += charStrokes(ch);
  return n;
}

// iOS 등에서 들어올 수 있는 특수 따옴표·NFD 입력을 정리
export function normalize(text) {
  return text.normalize('NFC')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/ /g, ' ');
}

/**
 * 입력 중인 글자를 목표와 비교한다.
 * 마지막 글자는 조합 중일 수 있으므로(도깨비불 포함) 목표 자모열의 앞부분이면 'pending'.
 * 반환: 입력 글자 수만큼의 'ok' | 'bad' | 'pending'
 */
export function judge(target, typed) {
  const out = [];
  for (let i = 0; i < typed.length; i++) {
    if (typed[i] === target[i]) { out.push('ok'); continue; }
    if (i === typed.length - 1 && i < target.length) {
      const want = decompose(target[i]) + (target[i + 1] ? decompose(target[i + 1]) : '');
      if (want.startsWith(decompose(typed[i]))) { out.push('pending'); continue; }
    }
    out.push('bad');
  }
  return out;
}
