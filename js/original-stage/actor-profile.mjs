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
import { TABLE, profileCardLayoutFor } from './layout.mjs';

const CARD_CANVAS = { width: 448, height: 627 };
const DIALOGUE_CANVAS = { width: 1024, height: 320 };
const TABLE_SURFACE_Y = TABLE.height + 0.0012;

/** 静态平铺身份牌；保留回合光晕与台词气泡。 */
export function createProfileFactory({ scene, rendering, gameId }) {
  const { width: CARD_W, height: CARD_H } = profileCardLayoutFor(gameId);
  const root = new Object3D();
  root.name = 'profile-cards';
  scene.add(root);

  const live = new Set();
  const imageCache = new Map();
  const cameraPoint = new Vector3();

  const anisotropy = rendering?.renderer?.capabilities?.getMaxAnisotropy?.() ?? 4;

  const frontGeo = new PlaneGeometry(CARD_W, CARD_H);
  frontGeo.rotateX(-Math.PI / 2);
  const glowGeo = new PlaneGeometry(CARD_W * 1.42, CARD_H * 1.32);
  glowGeo.rotateX(-Math.PI / 2);

  const glowCanvas = drawGlow();
  const glowTexture = new CanvasTexture(glowCanvas);
  glowTexture.colorSpace = SRGBColorSpace;

  function updateFrame() {
    const { camera } = rendering;
    const viewportHeight = Math.max(1, rendering.size.height);
    const tanHalfFov = Math.tan((camera.fov * Math.PI) / 360);
    camera.updateMatrixWorld(true);

    for (const card of live) {
      if (card.dialogueSprite.visible) {
        cameraPoint.copy(card.object.position).applyMatrix4(camera.matrixWorldInverse);
        const depth = Math.max(0.05, -cameraPoint.z);
        const worldHeight = 2 * depth * tanHalfFov * (150 / viewportHeight);
        const scale = worldHeight / 0.24;
        card.dialogueSprite.scale.set(0.54 * scale, 0.17 * scale, 1);
      }
    }
  }

  const offFrame = rendering.onFrame(updateFrame);

  function syncDebugState() {
    rendering.canvas.dataset.profileCount = String([...live].filter((item) => item.showCard).length);
  }
  syncDebugState();

  function create({
    id,
    world,
    name,
    portrait,
    portraitUrl = `./assets/profiles/${portrait}.webp`,
    chips = 0,
    showChips = true,
    showCard = true,
  }) {
    const baseY = Number.isFinite(world.tableY) ? world.tableY : TABLE_SURFACE_Y;
    const baseYaw = Number.isFinite(world.yaw)
      ? world.yaw
      : Math.atan2(-world.x, -world.z);

    const group = new Object3D();
    group.name = `profile-card-${id}`;
    group.position.set(world.x, baseY, world.z);
    root.add(group);

    const faceCanvas = canvas(CARD_CANVAS.width, CARD_CANVAS.height);
    paintPhotoFace(faceCanvas, null);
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

    frontMesh.rotation.y = baseYaw;
    if (showCard) group.add(frontMesh);

    const glowMaterial = new MeshBasicMaterial({
      map: glowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      toneMapped: false,
    });
    const glowMesh = new Mesh(glowGeo, glowMaterial);
    glowMesh.position.y = -0.0005;
    glowMesh.rotation.y = baseYaw;
    glowMesh.name = `profile-card-glow-${id}`;
    if (showCard) group.add(glowMesh);

    const dialogueCanvas = canvas(DIALOGUE_CANVAS.width, DIALOGUE_CANVAS.height);
    const dialogueLayer = makeSprite(dialogueCanvas, 0.54, 0.17, 22);
    dialogueLayer.sprite.position.set(0, 0.095, 0);
    dialogueLayer.sprite.visible = false;
    dialogueLayer.sprite.name = `profile-card-dialogue-${id}`;
    dialogueLayer.sprite.frustumCulled = false;
    group.add(dialogueLayer.sprite);

    let currentChips = chips;
    let lineTimer = null;
    let out = false;
    let tagKind = null;
    let turn = false;
    if (showCard) loadImage(portraitUrl).then((image) => {
      if (!live.has(api)) return;
      paintPhotoFace(faceCanvas, image);
      faceTexture.needsUpdate = true;
      rendering.canvas.dataset.profileImagesLoaded = String(
        Number(rendering.canvas.dataset.profileImagesLoaded ?? 0) + 1,
      );
      rendering.requestRender(120);
    }).catch((error) => {
      rendering.canvas.dataset.profileImageError = 'true';
      console.error(`资料卡半身像加载失败：${portraitUrl}`, error);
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
      showCard,
      object: group,
      dialogueSprite: dialogueLayer.sprite,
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
      glowGeo.dispose();
      glowTexture.dispose();
      scene.remove(root);
      imageCache.clear();
      syncDebugState();
    },
  };
}

function paintPhotoFace(target, image) {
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
