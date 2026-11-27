// 작은 DOM 도우미. 사용자 입력(별명 등)은 항상 텍스트 노드로 넣는다.
import * as sound from './sound.js';

export const $ = (selector) => document.querySelector(selector);

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'style') el.style.cssText = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const AVATAR_COLORS = ['#5fdc8c', '#9a6cff', '#ffcf3f', '#5cc3ff', '#ff8fab', '#ff9f4a'];

export function avatar(index) {
  const color = AVATAR_COLORS[index] || AVATAR_COLORS[0];
  const el = h('span', { class: 'avatar', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 40 40" width="100%" height="100%"><circle cx="20" cy="20" r="18.5" fill="${color}" stroke="#101c2c" stroke-width="1.5"/><path d="M9 28V12l6 5q5-2 10 0l6-5v16q-4 6-11 6T9 28z" fill="#fff"/><circle cx="15" cy="24" r="1.8" fill="#101c2c"/><circle cx="25" cy="24" r="1.8" fill="#101c2c"/><path d="M17 28q3 2.5 6 0" fill="none" stroke="#101c2c" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  return el;
}

let toastTimer;
export function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  sound.play('notice');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}
