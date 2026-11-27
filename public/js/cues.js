// 어떤 순간에 어떤 소리를 낼지 판단하는 로직 (DOM·오디오와 무관)

const PRIORITY = { delete: 0, key: 1, space: 2 };

export function keyKind(inputType = '', data = null) {
  if (inputType.startsWith('delete')) return 'delete';
  return data === ' ' || data === ' ' ? 'space' : 'key';
}

/**
 * 짧은 순간에 몰린 입력 이벤트를 소리 한 번으로 묶는다.
 * 아이폰 한글 자판은 글자 하나에 삭제+삽입이 오고, 맥은 스페이스에 조합 확정+공백이 온다.
 */
export function keyBatcher(emit, schedule = (fn) => setTimeout(fn, 25)) {
  let pending = null;
  return (kind) => {
    if (pending === null) {
      pending = kind;
      schedule(() => {
        const out = pending;
        pending = null;
        emit(out);
      });
    } else if (PRIORITY[kind] > PRIORITY[pending]) {
      pending = kind;
    }
  };
}

/** 마지막 10초의 째깍: 남은 초(1~10), 그 밖에는 0 */
export function tickSecond(remainingMs) {
  const second = Math.ceil(remainingMs / 1000);
  return second >= 1 && second <= 10 ? second : 0;
}

/** 1위가 바뀐 순간을 알려 준다. 너무 자주 울리지 않게 간격을 둔다. */
export function leadTracker(gapMs = 3000) {
  let leading = null;
  let last = -Infinity;
  return (isFirst, now) => {
    if (leading === null) {
      leading = isFirst;
      return null;
    }
    if (isFirst === leading || now - last < gapMs) return null;
    leading = isFirst;
    last = now;
    return isFirst ? 'lead' : 'lost';
  };
}

/** 연속 정답 5개마다 1단계씩 */
export function comboLevel(combo) {
  return combo > 0 && combo % 5 === 0 ? combo / 5 : 0;
}

export function resultSound({ players, rank, tied }) {
  if (players < 2) return 'finish';
  if (rank > 1) return 'lose';
  return tied ? 'draw' : 'win';
}

/** 같은 방식의 이전 기록이 있고 그보다 높을 때만 최고 기록 */
export function isNewBest(history, mode, total) {
  const past = history.filter((r) => r.mode === mode).map((r) => r.total);
  return past.length > 0 && total > Math.max(...past);
}
