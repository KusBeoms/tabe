// 게임 중 배경음악. 긴 파일이라 통째로 읽지 않고 <audio> 로 흘려 듣는다.
import * as sound from './sound.js';

const FADE_IN = 1.5;      // 초
const FADE_OUT = 1.2;
const FADE_MUTE = 0.4;    // 끄기 버튼은 빠르게 반응

let element = null;
let fader = null;
let pauseTimer = 0;
let wanted = false;   // 게임 화면에 있는가
let enabled = true;   // 소리 켜기 설정

export const track = () => element;
export const level = () => (fader ? fader.gain.value : 1);

function create() {
  element = new Audio('audio/background.mp3');
  element.loop = true;
  sound.unlock();
  fader = sound.connectMusic(element);
}

function sync() {
  clearTimeout(pauseTimer);
  if (wanted && enabled) {
    if (!element) create();
    // 파일이 없거나 재생이 거절돼도 게임은 계속된다
    if (element.paused) element.play()?.catch(() => {});
    sound.fade(fader, 1, FADE_IN);
  } else if (element && !element.paused) {
    const seconds = enabled ? FADE_OUT : FADE_MUTE;
    sound.fade(fader, 0, seconds);
    pauseTimer = setTimeout(() => element.pause(), fader ? seconds * 1000 : 0);
  }
}

/** 터치·클릭 처리 안에서 불러야 아이폰에서 재생된다. 멈춘 곳부터 이어진다. */
export function start() { wanted = true; sync(); }
export function stop() { wanted = false; sync(); }
export function setEnabled(on) { enabled = on; sync(); }

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      element?.pause();
      sound.fade(fader, 0, 0.01); // 돌아오면 다시 서서히 커진다
    } else {
      sync();
    }
  });
}
