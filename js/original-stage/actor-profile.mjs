import {
  CanvasTexture,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { TABLE } from './layout.mjs';

const CARD_W = 0.070;
const CARD_H = 0.104;
const CARD_CANVAS = { width: 448, height: 627 };
const DIALOGUE_CANVAS = { width: 1024, height: 320 };
const BACK_URL = './assets/cards/3d-atlas/card-back-red.webp';
const TABLE_SURFACE_Y = TABLE.height + 0.0012;

const DROP_MS = 520;
const STAGGER_MS = 130;
const PAUSE_MS = 110;
const FLIP_MS = 380;
const DROP_HEIGHT = 0.26;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOutCubic = (t) => 1 - (1 - clamp01(t)) ** 3;
const easeInOutCubic = (t) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x ** 3 : 1 - ((-2 * x + 2) ** 3) / 2;
};

/**
 * 3D 桌面身份照片扑克牌（用于德州扑克与 21 点的 NPC 及荷官）。
 *
 * 与斗地主、UNO、麻将的身份照片牌统一风格：
 *   - 背面固定使用经典红背（card-back-red.webp），正面为暖米白底色 + 角色半身像；
 *   - 平铺在各自席位前方的木桌面上，朝向各自座位（从该座位看去头像正立）；
 *   - 入场时牌背朝上从空中依次落下，落定后原地跃起翻面露出角色正面；
 *   - 轮到行动或获胜时牌底浮现柔和光晕，发言/思考时在牌面正上方浮现台词气泡。
 */
export function createProfileFactory({ scene, rendering }) {
  const root = new Object3D();
  root.name = 'profile-cards';
  scene.add(root);

  const live = new Set();
  const imageCache = new Map();
  const cameraPoint = new Vector3();

  const anisotropy = rendering?.renderer?.capabilities?.getMaxAnisotropy?.() ?? 4;

  const frontGeo = new PlaneGeometry(CARD_W, CARD_H);
  frontGeo.rotateX(-Math.PI / 2);
  const backGeo = new PlaneGeometry(CARD_W, CARD_H);
  backGeo.rotateX(Math.PI / 2);
  const glowGeo = new PlaneGeometry(CARD_W * 1.42, CARD_H * 1.32);
  glowGeo.rotateX(-Math.PI / 2);

  // 共享红背纹理与发光纹理
  const backCanvas = canvas(CARD_CANVAS.width, CARD_CANVAS.height);
  paintFallbackBack(backCanvas);
  const backTexture = new CanvasTexture(backCanvas);
  backTexture.colorSpace = SRGBColorSpace;
  backTexture.anisotropy = anisotropy;
  const sharedBackMaterial = new MeshBasicMaterial({
    map: backTexture,
    transparent: true,
    alphaTest: 0.5,
    toneMapped: false,
  });

  const glowCanvas = drawGlow();
  const glowTexture = new CanvasTexture(glowCanvas);
  glowTexture.colorSpace = SRGBColorSpace;

  let backImageRef = null;
  const backReady = loadImage(BACK_URL).then((img) => {
    backImageRef = img;
    paintCardBack(backCanvas, img);
    backTexture.needsUpdate = true;
    for (const item of live) {
      if (item._redrawFace) item._redrawFace();
    }
    rendering.requestRender(80);
    return img;
  }).catch(() => null);

  function updateFrame() {
    const now = performance.now();
    const { camera } = rendering;
    const viewportHeight = Math.max(1, rendering.size.height);
    const tanHalfFov = Math.tan((camera.fov * Math.PI) / 360);
    camera.updateMatrixWorld(true);

    let anyAnimating = false;
    for (const card of live) {
      if (card._tickAnimation(now)) {
        anyAnimating = true;
      }
      if (card.dialogueSprite.visible) {
        cameraPoint.copy(card.object.position).applyMatrix4(camera.matrixWorldInverse);
        const depth = Math.max(0.05, -cameraPoint.z);
        const worldHeight = 2 * depth * tanHalfFov * (150 / viewportHeight);
        const scale = worldHeight / 0.24;
        card.dialogueSprite.scale.set(0.54 * scale, 0.17 * scale, 1);
      }
    }
    if (anyAnimating) {
      rendering.requestRender(40);
    }
  }

  const offFrame = rendering.onFrame(updateFrame);

  function syncDebugState() {
    rendering.canvas.dataset.profileCount = String(live.size);
  }
  syncDebugState();

  function create({
    id,
    world,
    name,
    portrait,
    chips = 0,
    showChips = true,
    screenScale = 1,
  }) {
    const orderIndex = live.size;
    const baseY = Number.isFinite(world.tableY) ? world.tableY : TABLE_SURFACE_Y;
    const baseYaw = Number.isFinite(world.yaw)
      ? world.yaw
      : Math.atan2(-world.x, -world.z);

    const group = new Object3D();
    group.name = `profile-card-${id}`;
    group.position.set(world.x, baseY, world.z);
    root.add(group);

    // 扑克牌旋转节点（YXZ 顺序：yaw 决定座位朝向，flip 绕自身长轴翻面）
    const cardNode = new Object3D();
    cardNode.name = `profile-card-mesh-${id}`;
    cardNode.rotation.order = 'YXZ';
    group.add(cardNode);

    const faceCanvas = canvas(CARD_CANVAS.width, CARD_CANVAS.height);
    paintPhotoFace(faceCanvas, null, backImageRef);
    const faceTexture = new CanvasTexture(faceCanvas);
    faceTexture.colorSpace = SRGBColorSpace;
    faceTexture.anisotropy = anisotropy;
    const faceMaterial = new MeshBasicMaterial({
      map: faceTexture,
      transparent: true,
      alphaTest: 0.5,
      toneMapped: false,
    });

    const frontMesh = new Mesh(frontGeo, faceMaterial);
    frontMesh.position.y = 0.00025;
    frontMesh.name = `profile-card-face-${id}`;

    const backMesh = new Mesh(backGeo, sharedBackMaterial);
    backMesh.position.y = -0.00025;
    backMesh.name = `profile-card-back-${id}`;

    cardNode.add(frontMesh, backMesh);

    const glowMaterial = new MeshBasicMaterial({
      map: glowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      toneMapped: false,
    });
    const glowMesh = new Mesh(glowGeo, glowMaterial);
    glowMesh.position.y = -0.0005;
    glowMesh.name = `profile-card-glow-${id}`;
    group.add(glowMesh);

    const dialogueCanvas = canvas(DIALOGUE_CANVAS.width, DIALOGUE_CANVAS.height);
    const dialogueLayer = makeSprite(dialogueCanvas, 0.54, 0.17, 22);
    dialogueLayer.sprite.position.set(0, 0.095, 0);
    dialogueLayer.sprite.visible = false;
    dialogueLayer.sprite.name = `profile-card-dialogue-${id}`;
    dialogueLayer.sprite.frustumCulled = false;
    group.add(dialogueLayer.sprite);

    let currentImage = null;
    let currentChips = chips;
    let lineTimer = null;
    let out = false;
    let tagKind = null;
    let turn = false;
    const createdAt = performance.now() + 80;
    let animDone = false;

    function redrawFace() {
      paintPhotoFace(faceCanvas, currentImage, backImageRef);
      faceTexture.needsUpdate = true;
    }

    function applyCardPose(yExtra = 0, pitchExtra = 0, flipAngle = 0) {
      cardNode.position.y = yExtra;
      cardNode.rotation.set(pitchExtra, baseYaw, flipAngle, 'YXZ');
    }

    function tickAnimation(now) {
      if (animDone) return false;
      const totalCards = Math.max(1, live.size);
      const revealAt = DROP_MS + STAGGER_MS * Math.max(0, totalCards - 1) + PAUSE_MS;
      const elapsed = now - createdAt;
      const dropElapsed = elapsed - orderIndex * STAGGER_MS;
      if (dropElapsed <= 0) {
        cardNode.visible = false;
        applyCardPose(DROP_HEIGHT, -0.22, Math.PI);
        return true;
      }
      cardNode.visible = true;
      const dropT = clamp01(dropElapsed / DROP_MS);
      const dropEase = easeOutCubic(dropT);
      const flipT = clamp01((elapsed - revealAt) / FLIP_MS);
      const flipEase = easeInOutCubic(flipT);
      const flipAngle = Math.PI * (1 - flipEase);
      const jumpLift = Math.sin(Math.PI * flipT) * 0.042;
      const yExtra = (1 - dropEase) * DROP_HEIGHT + jumpLift;
      const pitchExtra = (1 - dropEase) * -0.22;
      applyCardPose(yExtra, pitchExtra, flipAngle);

      if (elapsed >= revealAt + FLIP_MS) {
        animDone = true;
        applyCardPose(0, 0, 0);
        return false;
      }
      return true;
    }

    Promise.all([
      loadImage(`./assets/profiles/${portrait}.webp`),
      backReady,
    ]).then(([image]) => {
      if (!live.has(api)) return;
      currentImage = image;
      redrawFace();
      rendering.canvas.dataset.profileImagesLoaded = String(
        Number(rendering.canvas.dataset.profileImagesLoaded ?? 0) + 1,
      );
      rendering.requestRender(120);
    }).catch((error) => {
      rendering.canvas.dataset.profileImageError = 'true';
      console.error(`资料卡半身像加载失败：${portrait}`, error);
    });

    function setLine(text, { mumble = false, ms = 0 } = {}) {
      clearTimeout(lineTimer);
      lineTimer = null;
      dialogueLayer.sprite.visible = Boolean(text);
      if (text) {
        drawDialogue(dialogueCanvas, text, mumble);
        dialogueLayer.texture.needsUpdate = true;
      }
      rendering.requestRender(80);
      if (text && ms > 0) lineTimer = setTimeout(() => setLine(''), ms);
    }

    function refreshAppearance() {
      faceMaterial.color.setHex(out ? 0x7c7670 : 0xffffff);
      faceMaterial.opacity = out ? 0.55 : 1;

      const glow = turn || tagKind === 'allin' || tagKind === 'win';
      glowMaterial.opacity = glow ? (tagKind === 'win' ? 0.78 : 0.62) : 0;
      glowMaterial.color.setHex(tagKind === 'win' ? 0x8ad69a : 0xe7b75d);
      rendering.requestRender(80);
    }

    const api = {
      id,
      name,
      showChips,
      object: group,
      screenScale,
      dialogueSprite: dialogueLayer.sprite,
      _redrawFace: redrawFace,
      _tickAnimation: tickAnimation,
      setTurn(on) {
        turn = Boolean(on);
        if (!turn && dialogueLayer.sprite.visible && dialogueLayer.userData?.mumble) setLine('');
        refreshAppearance();
      },
      setOut(on) {
        out = Boolean(on);
        refreshAppearance();
      },
      setTag(text, kind = 'fold') {
        tagKind = text ? kind : null;
        refreshAppearance();
      },
      setChips(value) {
        currentChips = value;
      },
      get chips() {
        return currentChips;
      },
      say(text, ms = 2400) {
        dialogueLayer.userData = { mumble: false };
        setLine(text ? `「${text}」` : '', { ms });
      },
      thinking(on) {
        dialogueLayer.userData = { mumble: Boolean(on) };
        setLine(on ? '思考中…' : '', { mumble: true });
      },
      startTimer() {},
      stopTimer() {},
      destroy() {
        if (!live.delete(api)) return;
        syncDebugState();
        clearTimeout(lineTimer);
        root.remove(group);
        faceMaterial.dispose();
        faceTexture.dispose();
        glowMaterial.dispose();
        disposeLayer(dialogueLayer);
      },
    };

    live.add(api);
    syncDebugState();
    refreshAppearance();
    tickAnimation(performance.now());
    rendering.requestRender(DROP_MS + STAGGER_MS * 8 + PAUSE_MS + FLIP_MS + 250);
    return api;
  }

  function loadImage(url) {
    if (imageCache.has(url)) return imageCache.get(url);
    const result = new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.addEventListener('load', () => resolve(image), { once: true });
      image.addEventListener('error', () => reject(new Error(url)), { once: true });
      image.src = url;
    });
    imageCache.set(url, result);
    return result;
  }

  return {
    root,
    create,
    cards: () => [...live],
    dispose() {
      offFrame();
      for (const card of [...live]) card.destroy();
      frontGeo.dispose();
      backGeo.dispose();
      glowGeo.dispose();
      sharedBackMaterial.dispose();
      backTexture.dispose();
      glowTexture.dispose();
      scene.remove(root);
      imageCache.clear();
      syncDebugState();
    },
  };
}

function paintFallbackBack(target) {
  const ctx = target.getContext('2d');
  const { width: w, height: h } = target;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  roundedPath(ctx, 0, 0, w, h, 22);
  ctx.clip();
  ctx.fillStyle = '#eee5d5';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#a31e29';
  ctx.fillRect(14, 14, w - 28, h - 28);
  ctx.restore();
}

function paintCardBack(target, image) {
  const ctx = target.getContext('2d');
  const { width: w, height: h } = target;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  roundedPath(ctx, 0, 0, w, h, 22);
  ctx.clip();
  ctx.drawImage(image, 0, 0, w, h);
  ctx.restore();
}

function paintPhotoFace(target, image, backMask) {
  const ctx = target.getContext('2d');
  const { width: w, height: h } = target;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  roundedPath(ctx, 0, 0, w, h, 22);
  ctx.clip();

  const gradient = ctx.createRadialGradient(w * 0.5, h * 0.38, 24, w * 0.5, h * 0.5, h * 0.65);
  gradient.addColorStop(0, '#f5efe4');
  gradient.addColorStop(1, '#dfd3be');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);

  if (image) {
    const scale = Math.max(w / image.width, h / image.height);
    ctx.drawImage(
      image,
      (w - image.width * scale) / 2,
      (h - image.height * scale) * 0.2,
      image.width * scale,
      image.height * scale,
    );
  }

  if (backMask) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(backMask, 0, 0, w, h);
  }
  ctx.restore();
}

function makeSprite(source, width, height, renderOrder) {
  const texture = new CanvasTexture(source);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  const material = new SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const sprite = new Sprite(material);
  sprite.scale.set(width, height, 1);
  sprite.renderOrder = renderOrder;
  return { sprite, material, texture, canvas: source };
}

function disposeLayer(layer) {
  if (!layer) return;
  layer.sprite.removeFromParent();
  layer.material.dispose();
  layer.texture.dispose();
}

function canvas(width, height) {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  return el;
}

function drawDialogue(target, text, mumble) {
  const ctx = target.getContext('2d');
  const { width: w, height: h } = target;
  ctx.clearRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${mumble ? 'italic 400' : '600'} 46px "Microsoft YaHei", "PingFang SC", sans-serif`;
  ctx.fillStyle = mumble ? '#c5af80' : '#f0e5ce';
  ctx.shadowColor = 'rgba(0,0,0,1)';
  ctx.shadowBlur = 15;

  const lines = wrapText(ctx, String(text), w - 90, 4);
  const lineHeight = 66;
  const startY = h / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, index) => ctx.fillText(line, w / 2, startY + index * lineHeight));
  ctx.shadowBlur = 0;
}

function drawGlow() {
  const target = canvas(320, 420);
  const ctx = target.getContext('2d');
  ctx.save();
  ctx.filter = 'blur(22px)';
  ctx.shadowColor = 'rgba(255,174,42,.95)';
  ctx.shadowBlur = 28;
  ctx.fillStyle = 'rgba(255,191,70,.75)';
  roundedPath(ctx, 48, 44, 224, 332, 22);
  ctx.fill();
  ctx.restore();
  return target;
}

function roundedPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth, maxLines) {
  const chars = [...text];
  const lines = [];
  let line = '';
  for (const char of chars) {
    const next = line + char;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = char;
      if (lines.length === maxLines - 1) break;
    } else {
      line = next;
    }
  }
  if (line && lines.length < maxLines) {
    const consumed = lines.join('').length + line.length;
    lines.push(consumed < chars.length ? `${line.slice(0, -1)}…` : line);
  }
  return lines.length ? lines : [''];
}
