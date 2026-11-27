// 게임에 쓰는 한글 낱말·문장·글. 같은 seed 면 모든 참가자에게 같은 문제가 나온다.
const split = (s) => s.trim().split(/\s+/);

export const WORD_SECTIONS = [
  { name: '기본 낱말', words: split(`나무 바다 하늘 구름 사과 우유 머리 다리 모자 지도 고기 나비 오리 여우 기차 버스 노래 이마 어머니 아버지
    누나 바지 치마 가수 두부 포도 라디오 소나무 도시 우주 파도 휴지 보리 호수 마루 거미 개미 제비 타조 사자`) },
  { name: '받침 낱말', words: split(`학교 친구 사랑 책상 연필 공책 선생님 운동장 강아지 가방 안경 신발 병원 식당 공원 달력 별빛 햇살 눈물 마음
    웃음 얼굴 손목 발등 들판 산길 강물 숲속 겨울 봄날 여름밤 단풍 열쇠 창문 지붕 등불 방학 소풍 편지 우산`) },
  { name: '쌍자음·겹받침', words: split(`토끼 까치 딸기 빵집 쌀밥 찌개 꽃밭 뿌리 씨앗 짝꿍 꼬리 떡국 뻐꾸기 쓰레기 아저씨 옳다 닭장 흙길 삶다 젊음
    값지다 읽기 밝다 넓이 여덟 앉다 많다 싫증 핥다 읊다 몫 넋두리 까닭 껍질 빨래 싸움 쪽지 뚜껑 깜빡 훑다`) },
  { name: '긴 낱말', words: split(`대한민국 무궁화나무 해바라기 고슴도치 미끄럼틀 아이스크림 자전거도로 도서관장 초등학교 우체국장 크리스마스 텔레비전
    컴퓨터실 비행기표 놀이동산 할아버지 할머니댁 달팽이집 개구리알 은하수길 징검다리 허수아비 가을하늘 반딧불이 소금쟁이 장수풍뎅이
    백두대간 한라산국립공원 세종대왕 훈민정음 거북선 첨성대 석굴암 경복궁`) },
];

export const SENTENCE_SETS = [
  { name: '속담', items: [
    '가는 말이 고와야 오는 말이 곱다.', '낮말은 새가 듣고 밤말은 쥐가 듣는다.', '티끌 모아 태산이 된다.',
    '돌다리도 두들겨 보고 건너라.', '원숭이도 나무에서 떨어질 때가 있다.', '백지장도 맞들면 낫다.',
    '호랑이도 제 말 하면 온다.', '소 잃고 외양간 고친다.', '콩 심은 데 콩 나고 팥 심은 데 팥 난다.', '천 리 길도 한 걸음부터 시작한다.' ] },
  { name: '일상', items: [
    '오늘은 맑은 하늘 아래 산책을 했어요.', '점심에는 따뜻한 국수를 먹고 싶어요.', '주말에 친구들과 영화를 보기로 했어요.',
    '창문을 여니 시원한 바람이 불어왔어요.', '퇴근길에 작은 꽃다발을 하나 샀어요.', '자기 전에 책을 몇 장 읽는 습관이 생겼어요.',
    '비가 올 것 같으니 우산을 챙기세요.', '엄마가 끓여 주신 된장찌개가 생각나요.' ] },
  { name: '격언', items: [
    '시작이 반이라는 말을 기억하세요.', '실패는 성공으로 가는 길목에 있다.', '오늘 걷지 않으면 내일은 뛰어야 한다.',
    '작은 친절이 하루를 바꿀 수 있다.', '꾸준함은 어떤 재능보다 힘이 세다.', '좋은 습관은 평생의 재산이 된다.',
    '남의 말을 잘 듣는 것도 큰 지혜다.' ] },
  { name: '자연', items: [
    '봄이 오면 산과 들에 진달래가 피어난다.', '여름밤 풀숲에서는 반딧불이가 반짝인다.', '가을 들판은 황금빛 물결로 넘실거린다.',
    '겨울 산에는 하얀 눈이 소복하게 쌓였다.', '맑은 시냇물이 돌 틈 사이를 흘러간다.', '밤하늘에 별들이 보석처럼 빛나고 있다.' ] },
  { name: '상식', items: [
    '세종대왕은 백성을 위해 훈민정음을 만들었다.', '한라산은 제주도에 있는 가장 높은 산이다.', '무궁화는 우리나라를 상징하는 꽃이다.',
    '지구는 하루에 한 바퀴씩 스스로 돈다.', '꿀벌은 춤으로 꽃이 있는 곳을 알려 준다.', '측우기는 비의 양을 재던 도구이다.' ] },
  { name: '말놀이', items: [
    '간장 공장 공장장은 강 공장장이다.', '내가 그린 기린 그림은 잘 그린 기린 그림이다.', '저기 있는 말뚝이 말 맬 말뚝이냐.',
    '뜰에 깐 콩깍지는 깐 콩깍지이다.', '서울특별시 특허 허가과 허가 과장.', '들의 콩깍지는 깐 콩깍지인가 안 깐 콩깍지인가.' ] },
];

const lines = (s) => s.trim().split('\n').map((l) => l.trim()).filter(Boolean);

export const LONG_TEXTS = [
  { id: 'anthem', title: '애국가', author: '1절 ~ 4절', lines: lines(`
    동해 물과 백두산이 마르고 닳도록
    하느님이 보우하사 우리나라 만세
    무궁화 삼천리 화려 강산
    대한 사람 대한으로 길이 보전하세
    남산 위에 저 소나무 철갑을 두른 듯
    바람 서리 불변함은 우리 기상일세
    무궁화 삼천리 화려 강산
    대한 사람 대한으로 길이 보전하세
    가을 하늘 공활한데 높고 구름 없이
    밝은 달은 우리 가슴 일편단심일세
    무궁화 삼천리 화려 강산
    대한 사람 대한으로 길이 보전하세
    이 기상과 이 맘으로 충성을 다하여
    괴로우나 즐거우나 나라 사랑하세
    무궁화 삼천리 화려 강산
    대한 사람 대한으로 길이 보전하세`) },
  { id: 'prologue', title: '서시', author: '윤동주', lines: lines(`
    죽는 날까지 하늘을 우러러
    한 점 부끄럼이 없기를,
    잎새에 이는 바람에도
    나는 괴로워했다.
    별을 노래하는 마음으로
    모든 죽어 가는 것을 사랑해야지
    그리고 나한테 주어진 길을
    걸어가야겠다.
    오늘 밤에도 별이 바람에 스치운다.`) },
  { id: 'azalea', title: '진달래꽃', author: '김소월', lines: lines(`
    나 보기가 역겨워
    가실 때에는
    말없이 고이 보내 드리우리다
    영변에 약산
    진달래꽃
    아름 따다 가실 길에 뿌리우리다
    가시는 걸음 걸음
    놓인 그 꽃을
    사뿐히 즈려밟고 가시옵소서
    나 보기가 역겨워
    가실 때에는
    죽어도 아니 눈물 흘리우리다`) },
  { id: 'sisters', title: '엄마야 누나야', author: '김소월', lines: lines(`
    엄마야 누나야 강변 살자,
    뜰에는 반짝이는 금모래빛,
    뒷문 밖에는 갈잎의 노래,
    엄마야 누나야 강변 살자.`) },
  { id: 'arirang', title: '아리랑', author: '우리 민요', lines: lines(`
    아리랑 아리랑 아라리요
    아리랑 고개로 넘어간다
    나를 버리고 가시는 님은
    십 리도 못 가서 발병 난다
    청천 하늘엔 잔별도 많고
    우리네 가슴엔 희망도 많다`) },
];

// mulberry32: seed 기반 난수
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(list, n, random) {
  const pool = list.slice();
  const out = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
  return out;
}

export const ROUND_INFO = {
  word: { name: '낱말', limit: 60 },
  sentence: { name: '문장', limit: 90 },
  long: { name: '긴 글', limit: 120 },
};

export const MODES = {
  battle: { name: '종합 배틀', rounds: ['word', 'sentence', 'long'] },
  word: { name: '낱말 배틀', rounds: ['word'] },
  sentence: { name: '문장 배틀', rounds: ['sentence'] },
  long: { name: '긴 글 배틀', rounds: ['long'] },
};

/** 라운드의 문제 목록 [{text, section}] 을 만든다. */
export function buildRound(kind, seed, textId = 'anthem') {
  const random = rng(seed + { word: 1, sentence: 2, long: 3 }[kind]);
  if (kind === 'word') {
    const items = WORD_SECTIONS.flatMap((s) => pick(s.words, 5, random).map((text) => ({ text, section: s.name })));
    return { title: '낱말', items };
  }
  if (kind === 'sentence') {
    const items = SENTENCE_SETS.map((s) => ({ text: pick(s.items, 1, random)[0], section: s.name }));
    return { title: '문장', items };
  }
  const t = LONG_TEXTS.find((x) => x.id === textId) || LONG_TEXTS[0];
  return { title: `${t.title} · ${t.author}`, items: t.lines.map((text) => ({ text, section: t.title })) };
}
