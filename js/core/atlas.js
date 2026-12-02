/**
 * 牌面图集
 *
 * 图集是 9 列 × 6 行的规整网格，每格 448×627。
 * 切图不需要 canvas、不需要 WebGL，用 CSS 背景定位就行：
 *
 *   background-size:     900% 600%      （把图放大到 9×6 倍）
 *   background-position:  col/(9-1)*100%  row/(6-1)*100%
 *
 * 54 张牌共享同一张图，浏览器只下载一次、只解码一次。
 */

const ATLAS_URL = './assets/cards/3d-atlas/card-faces.webp';
const VINTAGE_ATLAS_URL = './assets/cards/3d-atlas/card-faces-vintage.webp';
const META_URL = './assets/cards/3d-atlas/card-atlas.json';

export const DOUDIZHU_FACES = Object.freeze([
  {
    id: 'classic',
    name: '经典',
    atlasUrl: ATLAS_URL,
    previewUrl: './assets/cards/3d-atlas/card-face-preview-classic.webp',
    defaultBack: 'red',
    paperFill: '#ffffff',
  },
  {
    id: 'vintage',
    name: '久经岁月',
    atlasUrl: VINTAGE_ATLAS_URL,
    previewUrl: './assets/cards/3d-atlas/card-face-preview-vintage.webp',
    defaultBack: 'vintage-blue-small',
    paperFill: '#7e7060',
  },
  {
    id: 'rdr2-birds',
    name: '草莓镇 · 飞鸟',
    atlasUrl: './assets/cards/3d-atlas/card-faces-rdr2-birds.webp',
    previewUrl: './assets/cards/3d-atlas/card-face-preview-rdr2-birds.webp',
    defaultBack: 'rdr2-birds',
    paperFill: '#fbfaf6',
  },
  {
    id: 'rdr2-valentine',
    name: '瓦伦丁 · 牧场',
    atlasUrl: './assets/cards/3d-atlas/card-faces-rdr2-valentine.webp',
    previewUrl: './assets/cards/3d-atlas/card-face-preview-rdr2-valentine.webp',
    defaultBack: 'rdr2-valentine',
    paperFill: '#fbfaf6',
  },
  {
    id: 'rdr2-korrigan',
    name: '科里根赌船',
    atlasUrl: './assets/cards/3d-atlas/card-faces-rdr2-korrigan.webp',
    previewUrl: './assets/cards/3d-atlas/card-face-preview-rdr2-korrigan.webp',
    defaultBack: 'rdr2-korrigan',
    paperFill: '#fbfaf6',
  },
  {
    id: 'rdr2-emerald',
    name: '翡翠牧场 · 百兽',
    atlasUrl: './assets/cards/3d-atlas/card-faces-rdr2-emerald.webp',
    previewUrl: './assets/cards/3d-atlas/card-face-preview-rdr2-emerald.webp',
    defaultBack: 'rdr2-emerald',
    paperFill: '#fbfaf6',
  },
  {
    id: 'rdr2-opera',
    name: '圣丹尼斯 · 戏曲',
    atlasUrl: './assets/cards/3d-atlas/card-faces-rdr2-opera.webp',
    previewUrl: './assets/cards/3d-atlas/card-face-preview-rdr2-opera.webp',
    defaultBack: 'rdr2-opera',
    paperFill: '#fbfaf6',
  },
  {
    id: 'rdr2-skeletons',
    name: '风滚草 · 亡灵',
    atlasUrl: './assets/cards/3d-atlas/card-faces-rdr2-skeletons.webp',
    previewUrl: './assets/cards/3d-atlas/card-face-preview-rdr2-skeletons.webp',
    defaultBack: 'rdr2-skeletons',
    paperFill: '#fbfaf6',
  },
  {
    id: 'rdr2-royals',
    name: '黑水镇 · 王室',
    atlasUrl: './assets/cards/3d-atlas/card-faces-rdr2-royals.webp',
    previewUrl: './assets/cards/3d-atlas/card-face-preview-rdr2-royals.webp',
    defaultBack: 'rdr2-royals',
    paperFill: '#fbfaf6',
  },
  {
    id: 'rdr2-burlesque',
    name: '巴斯蒂尔 · 女郎',
    atlasUrl: './assets/cards/3d-atlas/card-faces-rdr2-burlesque.webp',
    previewUrl: './assets/cards/3d-atlas/card-face-preview-rdr2-burlesque.webp',
    defaultBack: 'rdr2-burlesque',
    paperFill: '#fbfaf6',
  },
  {
    id: 'rdr2-rhodes',
    name: '罗兹 · 贵族',
    atlasUrl: './assets/cards/3d-atlas/card-faces-rdr2-rhodes.webp',
    previewUrl: './assets/cards/3d-atlas/card-face-preview-rdr2-rhodes.webp',
    defaultBack: 'rdr2-rhodes',
    paperFill: '#fbfaf6',
  },
]);

export const DOUDIZHU_BACKS = Object.freeze([
  { id: 'red', face: 'classic', name: '经典红背', url: './assets/cards/3d-atlas/card-back-red.webp' },
  { id: 'blue', face: 'classic', name: '经典蓝背', url: './assets/cards/3d-atlas/card-back-blue.webp' },
  { id: 'vintage-blue-small', face: 'vintage', name: '灰蓝 · 细纹', url: './assets/cards/3d-atlas/card-back-vintage-blue-small.webp' },
  { id: 'vintage-blue-large', face: 'vintage', name: '灰蓝 · 大纹', url: './assets/cards/3d-atlas/card-back-vintage-blue-large.webp' },
  { id: 'vintage-white-small', face: 'vintage', name: '米白 · 细纹', url: './assets/cards/3d-atlas/card-back-vintage-white-small.webp' },
  { id: 'vintage-white-large', face: 'vintage', name: '米白 · 大纹', url: './assets/cards/3d-atlas/card-back-vintage-white-large.webp' },
  { id: 'rdr2-birds', face: 'rdr2-birds', name: '草莓镇 · 飞鸟', url: './assets/cards/3d-atlas/card-back-rdr2-birds.webp' },
  { id: 'rdr2-valentine', face: 'rdr2-valentine', name: '瓦伦丁 · 牧场', url: './assets/cards/3d-atlas/card-back-rdr2-valentine.webp' },
  { id: 'rdr2-korrigan', face: 'rdr2-korrigan', name: '科里根赌船', url: './assets/cards/3d-atlas/card-back-rdr2-korrigan.webp' },
  { id: 'rdr2-emerald', face: 'rdr2-emerald', name: '翡翠牧场 · 百兽', url: './assets/cards/3d-atlas/card-back-rdr2-emerald.webp' },
  { id: 'rdr2-opera', face: 'rdr2-opera', name: '圣丹尼斯 · 戏曲', url: './assets/cards/3d-atlas/card-back-rdr2-opera.webp' },
  { id: 'rdr2-skeletons', face: 'rdr2-skeletons', name: '风滚草 · 亡灵', url: './assets/cards/3d-atlas/card-back-rdr2-skeletons.webp' },
  { id: 'rdr2-royals', face: 'rdr2-royals', name: '黑水镇 · 王室', url: './assets/cards/3d-atlas/card-back-rdr2-royals.webp' },
  { id: 'rdr2-burlesque', face: 'rdr2-burlesque', name: '巴斯蒂尔 · 女郎', url: './assets/cards/3d-atlas/card-back-rdr2-burlesque.webp' },
  { id: 'rdr2-rhodes', face: 'rdr2-rhodes', name: '罗兹 · 贵族', url: './assets/cards/3d-atlas/card-back-rdr2-rhodes.webp' },
]);

export function resolveDoudizhuCardSkin(raw = {}) {
  const faceObj = DOUDIZHU_FACES.find((f) => f.id === raw?.face) || DOUDIZHU_FACES[0];
  const validBacks = DOUDIZHU_BACKS.filter((b) => b.face === faceObj.id);
  const backObj = validBacks.find((b) => b.id === raw?.back) || validBacks[0];
  return {
    face: faceObj.id,
    back: backObj.id,
    faceName: faceObj.name,
    backName: backObj.name,
    atlasUrl: faceObj.atlasUrl,
    backUrl: backObj.url,
    paperFill: faceObj.paperFill,
  };
}

/** 四个花色的顺序，与图集行对应 */
export const SUITS = ['S', 'H', 'D', 'C'];
/** 十三个点数 */
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

let meta = null;
/** 解码后的整张图集。所有牌共享，不重复下载 */
let atlasImage = null;
let activeFaceId = 'classic';
const atlasImageByFace = new Map();
const atlasPromiseByFace = new Map();

export async function ensureAtlasFaceLoaded(faceId = 'classic') {
  const faceObj = DOUDIZHU_FACES.find((f) => f.id === faceId) || DOUDIZHU_FACES[0];
  if (atlasImageByFace.has(faceObj.id)) return atlasImageByFace.get(faceObj.id);
  if (atlasPromiseByFace.has(faceObj.id)) return atlasPromiseByFace.get(faceObj.id);
  const p = loadImage(faceObj.atlasUrl).then((img) => {
    atlasImageByFace.set(faceObj.id, img);
    return img;
  }).finally(() => {
    atlasPromiseByFace.delete(faceObj.id);
  });
  atlasPromiseByFace.set(faceObj.id, p);
  return p;
}

export async function setActiveAtlasFace(faceId = 'classic') {
  const faceObj = DOUDIZHU_FACES.find((f) => f.id === faceId) || DOUDIZHU_FACES[0];
  if (!meta) {
    const res = await fetch(META_URL);
    if (!res.ok) throw new Error(`牌面坐标表读不到：${res.status}`);
    meta = await res.json();
  }
  const img = await ensureAtlasFaceLoaded(faceObj.id);
  activeFaceId = faceObj.id;
  atlasImage = img;
  return meta;
}

export function getActiveAtlasFace() {
  return activeFaceId;
}

/**
 * 读图集坐标表。只读一次。
 */
export async function loadAtlas(faceId = activeFaceId) {
  if (!meta) {
    const res = await fetch(META_URL);
    if (!res.ok) throw new Error(`牌面坐标表读不到：${res.status}`);
    meta = await res.json();
  }

  // 预先解码整张图集。后面每张牌只从这一个 Image 裁切，
  // 不会重复请求，也不依赖 CSS 背景坐标。
  const img = await ensureAtlasFaceLoaded(faceId);
  activeFaceId = (DOUDIZHU_FACES.find((f) => f.id === faceId) || DOUDIZHU_FACES[0]).id;
  atlasImage = img;

  return meta;
}

export function drawFaceToCanvas(canvas, id, faceId = activeFaceId) {
  const faceObj = DOUDIZHU_FACES.find((f) => f.id === faceId) || DOUDIZHU_FACES[0];
  const img = atlasImageByFace.get(faceObj.id) || atlasImage;
  if (!meta || !img) throw new Error('图集还没加载，先 await loadAtlas()');

  const f = meta.frames[id];
  if (!f) throw new Error(`图集里没有这张牌：${id}`);

  if (canvas.width !== f.w) canvas.width = f.w;
  if (canvas.height !== f.h) canvas.height = f.h;

  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = faceObj.paperFill || '#ffffff';
  ctx.fillRect(0, 0, f.w, f.h);
  ctx.drawImage(img, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);

  const sample = ctx.getImageData(Math.floor(f.w / 2), Math.floor(f.h / 2), 2, 2).data;
  canvas.dataset.rendered = sample.some((v, i) => i % 4 !== 3 && v > 0) ? '1' : '0';
  canvas.dataset.faceStyle = faceObj.id;
  return canvas;
}

/**
 * 从高清图集精确裁出一张牌。
 *
 * Canvas 内部分辨率保持素材原始的 448×627，CSS 再按实际牌尺寸显示。
 * 即使在 2× 高分屏上也有充足像素，不会模糊。
 */
export function createFaceCanvas(id, faceId = activeFaceId) {
  const canvas = document.createElement('canvas');
  canvas.className = 'card__face';
  return drawFaceToCanvas(canvas, id, faceId);
}

/**
 * 算一张牌在图集里的背景定位。
 *
 * @param {string} id 如 'SA' / 'H10' / 'JR'
 * @param {number} displayWidth 这张牌在屏幕上的宽度（设计像素）
 * @returns {{bx:string, by:string, size:string}} 可直接写进 CSS
 */
export function framePos(id, displayWidth) {
  if (!meta) throw new Error('图集还没加载，先 await loadAtlas()');

  const f = meta.frames[id];
  if (!f) throw new Error(`图集里没有这张牌：${id}`);

  /*
   * 不能用 900%×600% 近似：图集是 4096²，但六行牌实际只占 3798px，
   * 底下还有留白。按整图六等分会把 627px 高的牌误当成 683px，
   * 既轻微变形，又可能切到下一张边缘。
   *
   * 这里按牌框真实像素算缩放：448px → displayWidth，然后把整张
   * 4096 图按同一倍数放大，并精确偏移到 frame.x/frame.y。
   */
  const scale = displayWidth / f.w;
  const atlasW = meta.atlas.width * scale;
  const atlasH = meta.atlas.height * scale;

  return {
    bx: `${-f.x * scale}px`,
    by: `${-f.y * scale}px`,
    size: `${atlasW}px ${atlasH}px`,
  };
}

/** 全部 54 张牌的 id */
export function allCardIds() {
  return meta ? Object.keys(meta.frames) : [];
}

/** 一副标准 52 张（不含大小王） */
export function deck52() {
  const out = [];
  for (const s of SUITS) {
    for (const r of RANKS) out.push(s + r);
  }
  return out;
}

/** 牌面比例，布局算牌宽高时用 */
export function cardAspect() {
  return meta ? meta.card.width / meta.card.height : 448 / 627;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`牌面图集读不到：${url}`));
    img.src = url;
  });
}
