// 친구 대전 서버 통신
async function request(path, body, options = {}) {
  let response;
  try {
    response = await fetch(path, body === undefined ? undefined : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      ...options,
    });
  } catch {
    throw new Error('서버에 연결할 수 없어요.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || '대전 서버가 없어요. server.py 로 실행해 주세요.');
  return data;
}

export const health = () => request('/api/health');
export const createRoom = (body) => request('/api/rooms', body);
export const joinRoom = (code, body) => request(`/api/rooms/${code}/join`, body);

/** 방에 접속한 상태. onState(snapshot) / onGone() */
export function connect({ code, token, playerId }, onState, onGone) {
  const source = new EventSource(`/api/rooms/${code}/events?token=${encodeURIComponent(token)}`);
  let closed = false;
  const close = () => { closed = true; source.close(); };
  source.onmessage = (event) => { if (!closed) onState(JSON.parse(event.data)); };
  source.addEventListener('gone', () => { if (!closed) { close(); onGone(); } });
  // CLOSED 는 서버가 거절한 경우 (그 밖의 끊김은 EventSource 가 다시 연결한다)
  source.onerror = () => { if (!closed && source.readyState === EventSource.CLOSED) { close(); onGone(); } };
  const send = (action, body = {}, options) => request(`/api/rooms/${code}/${action}`, { ...body, token }, options);
  return {
    code,
    playerId,
    send,
    leave() { close(); send('leave', {}, { keepalive: true }).catch(() => {}); },
  };
}
