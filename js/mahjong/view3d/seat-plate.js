/** 四方桌面照片牌：薄款扑克牌、红背落桌后翻面，不改变麻将规则。 */
import {
  CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace,
} from 'three';
import { SEAT_ANGLES, SEAT_PLATE, MAT_SURFACE_Y } from '../layout.js';

// 麻将桌只有约 71cm，保持扑克长宽比，缩小以避开牌墙和邻家的手牌。
const WIDTH = SEAT_PLATE.width;
const HEIGHT = SEAT_PLATE.height;
const BACK = './assets/cards/3d-atlas/card-back-red.webp';
const DROP_MS = 680, STAGGER_MS = 520, PAUSE_MS = 160, FLIP_MS = 420;
const DROP_HEIGHT = 0.24;
const clamp = value => Math.max(0, Math.min(1, value));
const easeOut = t => 1 - (1 - t) ** 3;
const easeInOut = t => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;

export function createSeatPlates({ anisotropy = 1, onReady = null } = {}) {
  const group = new Group();
  group.name = 'mahjong-seat-plates';
  const frontGeo = new PlaneGeometry(WIDTH, HEIGHT);
  frontGeo.rotateX(-Math.PI / 2);
  const backGeo = new PlaneGeometry(WIDTH, HEIGHT);
  backGeo.rotateX(Math.PI / 2);
  let disposed = false, handKey = null, startedAt = null;
  const images = new Map();
  const textures = new Set();

  function canvasTexture(canvas) {
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = anisotropy;
    textures.add(texture);
    return texture;
  }
  function cardCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = 448;
    canvas.height = 627;
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.roundRect(0, 0, 448, 627, 18);
    ctx.clip();
    ctx.fillStyle = '#eee5d5';
    ctx.fillRect(0, 0, 448, 627);
    return { canvas, ctx };
  }
  const backArt = cardCanvas();
  backArt.ctx.fillStyle = '#a31e29';
  backArt.ctx.fillRect(12, 12, 424, 603);
  const backTex = canvasTexture(backArt.canvas);
  const backMat = new MeshBasicMaterial({ map: backTex, transparent: true, alphaTest: 0.5, toneMapped: false });

  const plates = SEAT_ANGLES.map((angle, seat) => {
    const pivot = new Group();
    pivot.rotation.y = angle;
    const node = new Group();
    node.name = `mahjong-photo-seat-${seat}`;
    node.position.set(SEAT_PLATE.right - WIDTH / 2, MAT_SURFACE_Y + 0.001, SEAT_PLATE.outer - HEIGHT / 2);
    node.visible = false;
    const art = cardCanvas();
    const texture = canvasTexture(art.canvas);
    const material = new MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.5, toneMapped: false });
    const front = new Mesh(frontGeo, material);
    front.position.y = 0.00015;
    const back = new Mesh(backGeo, backMat);
    back.position.y = -0.00015;
    node.add(front, back);
    pivot.add(node);
    group.add(pivot);
    return { seat, node, ...art, texture, material, name: null, face: null, loaded: false, flip: Math.PI };
  });

  function drawFace(plate) {
    const { ctx, texture } = plate;
    ctx.fillStyle = '#eee5d5';
    ctx.fillRect(0, 0, 448, 627);
    const image = images.get(plate.face)?.image;
    if (image) {
      const scale = Math.max(448 / image.width, 627 / image.height);
      ctx.drawImage(image, (448 - image.width * scale) / 2, (627 - image.height * scale) * 0.2,
        image.width * scale, image.height * scale);
    }
    plate.loaded = Boolean(image);
    texture.needsUpdate = true;
  }

  // 同一 URL 只加载一次；异步回调只重画仍引用它的牌，避免换角色时旧图覆盖新图。
  function loadImage(url, draw) {
    if (images.has(url)) { draw(); return; }
    const image = new Image();
    images.set(url, { image: null });
    image.onload = () => {
      if (disposed) return;
      images.set(url, { image });
      if (url === BACK) {
        backArt.ctx.drawImage(image, 0, 0, 448, 627);
        backTex.needsUpdate = true;
      }
      for (const plate of plates) if (plate.face === url) drawFace(plate);
      onReady?.();
    };
    image.onerror = () => { if (!disposed) onReady?.(); };
    image.src = url;
    draw();
  }
  loadImage(BACK, () => {});

  function tick(now = performance.now()) {
    if (disposed || startedAt === null) return false;
    const revealAt = DROP_MS + STAGGER_MS * 3 + PAUSE_MS;
    const elapsed = now - startedAt;
    for (const plate of plates) {
      const dropElapsed = elapsed - plate.seat * STAGGER_MS;
      plate.node.visible = dropElapsed >= 0;
      const dropT = clamp(dropElapsed / DROP_MS);
      const flipT = clamp((elapsed - revealAt) / FLIP_MS);
      plate.flip = Math.PI * (1 - easeInOut(flipT));
      // 翻转时稍抬高，让牌边不会穿过桌面；落桌阶段没有回弹。
      const lift = Math.sin(Math.PI * flipT) * WIDTH * 0.52;
      plate.node.position.y = MAT_SURFACE_Y + 0.001 + DROP_HEIGHT * (1 - easeOut(dropT)) + lift;
      plate.node.rotation.z = plate.flip;
    }
    return elapsed < revealAt + FLIP_MS;
  }

  return {
    group,
    tick,
    reset() {
      handKey = null;
      startedAt = null;
      for (const plate of plates) plate.node.visible = false;
    },
    // 外观设置仍可调用此接口；照片牌不再包含木框或木材纹理。
    async setWood() { return false; },
    update(state) {
      if (disposed) return;
      for (const player of state?.players ?? []) {
        const plate = plates[player.id];
        if (!plate) continue;
        plate.name = player.name;
        const face = player.face ?? player.avatar ?? null;
        if (face !== plate.face) {
          plate.face = face;
          drawFace(plate);
          if (face) loadImage(face, () => drawFace(plate));
        }
      }
      if (!state || state.phase === 'ready') {
        handKey = null;
        startedAt = null;
        for (const plate of plates) plate.node.visible = false;
        return;
      }
      // 仅在四家手牌已经进入布局后出场，不在每次摸打或外观更新时重播。
      if (state.players?.every(player => player.handCount > 0) && handKey !== state.handId) {
        handKey = state.handId;
        startedAt = performance.now() + 360;
        for (const plate of plates) plate.node.visible = false;
        onReady?.();
      }
    },
    getDiagnostics: () => ({
      count: plates.length, flat: true, style: 'playing-card',
      widthMm: WIDTH * 1000, heightMm: HEIGHT * 1000,
      frameHasWoodMap: false, frameWood: null,
      names: plates.map(plate => plate.name),
      facesLoaded: plates.filter(plate => plate.loaded).length,
      backLoaded: Boolean(images.get(BACK)?.image),
      animation: { dropMs: DROP_MS, staggerMs: STAGGER_MS, flipMs: FLIP_MS },
      seats: plates.map(plate => ({ seat: plate.seat, visible: plate.node.visible,
        flip: plate.flip, position: plate.node.position.toArray(), yaw: SEAT_ANGLES[plate.seat] })),
    }),
    dispose() {
      disposed = true;
      startedAt = null;
      for (const texture of textures) texture.dispose();
      for (const plate of plates) plate.material.dispose();
      backMat.dispose();
      frontGeo.dispose();
      backGeo.dispose();
      images.clear();
      group.removeFromParent();
    },
  };
}
