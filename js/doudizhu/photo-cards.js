/**
 * 三方桌面身份照片牌：
 *   - 统一摆在各自座位的左手边、靠近各自桌沿；
 *   - 开局从空中落下，初始三张皆竖放且牌背朝上（盖着）；
 *   - 叫地主确定后，农民身份牌原地翻面（露出照片正面，保持竖放），
 *     地主身份牌跳跃中先水平旋转 90° 横过来、再翻面落桌。
 */
import * as THREE from 'three';

const W = 0.073, H = 0.113, SCALE = 0.95;
const FALLBACKS = ['harry', 'hermione', 'ron'].map((id) => `./assets/profiles/${id}.webp`);
const BACK = './assets/cards/3d-atlas/card-back-red.webp';

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => { image.src = ''; reject(new Error('Photo load timeout')); }, 8000);
    image.crossOrigin = 'anonymous';
    image.onload = () => { clearTimeout(timer); resolve(image); };
    image.onerror = () => { clearTimeout(timer); reject(new Error('Photo load failed')); };
    image.src = src;
  });
}

function easeOutCubic(t) {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
}

function easeInOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function createPhotoCards({ root, room, center, forward, right, tableTop, halfSpan }) {
  const group = new THREE.Group();
  group.name = 'doudizhu-photo-cards';
  root.add(group);

  const geometry = new THREE.PlaneGeometry(W, H);
  geometry.rotateX(-Math.PI / 2);
  const backGeometry = new THREE.PlaneGeometry(W, H);
  backGeometry.rotateX(Math.PI / 2);

  const anisotropy = room.renderer.capabilities.getMaxAnisotropy();
  const backTexture = new THREE.Texture();
  backTexture.colorSpace = THREE.SRGBColorSpace;
  backTexture.anisotropy = anisotropy;
  const backMaterial = new THREE.MeshBasicMaterial({
    map: backTexture,
    transparent: true,
    alphaTest: 0.5,
    toneMapped: false,
  });

  // 加载失败也保留照片正面，不阻塞牌桌初始化。
  const backReady = loadImage(BACK).then((image) => {
    backTexture.image = image;
    backTexture.needsUpdate = true;
    room.requestRender();
    return image;
  }).catch(() => null);

  const directions = [forward.clone(), forward.clone().negate(), right.clone()];
  const entries = directions.map((direction, seat) => {
    const node = new THREE.Group();
    node.name = `doudizhu-photo-seat-${seat}`;
    node.scale.setScalar(SCALE);
    node.rotation.order = 'YXZ';

    const material = new THREE.MeshBasicMaterial({
      transparent: true,
      alphaTest: 0.5,
      toneMapped: false,
    });
    const front = new THREE.Mesh(geometry, material);
    front.position.y = 0.00025;
    const back = new THREE.Mesh(backGeometry, backMaterial);
    back.position.y = -0.00025;
    node.add(front, back);
    node.visible = false;
    group.add(node);

    return {
      seat,
      direction,
      node,
      material,
      source: '',
      loadedSource: '',
      revision: 0,
      ready: false,
      landlord: false,
      revealed: false,
      animating: false,
      basePos: new THREE.Vector3(),
      baseYaw: Math.atan2(direction.x, direction.z),
      yawOffset: 0,
      flipAngle: Math.PI, // Math.PI = 盖着（牌背朝上），0 = 翻开（照片正面朝上）
    };
  });

  let animToken = 0;

  function computeAnchor(entry) {
    const { direction } = entry;
    const handDistance = halfSpan * 0.96 / Math.max(Math.abs(direction.x), Math.abs(direction.z)) - 0.06;
    // 每个人面向桌心（-direction）时，自己的左手边方向：cross(up, -direction)
    const ownLeft = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction.clone().negate()).normalize();
    // 三家完全一致：统一按各自桌沿距离 handDistance 贴边摆放，左手偏移统一 0.135m
    entry.basePos.copy(center)
      .addScaledVector(direction, handDistance - 0.07 - H * SCALE / 2)
      .addScaledVector(ownLeft, 0.135);
    entry.basePos.y = tableTop + 0.0012;
    entry.baseYaw = Math.atan2(direction.x, direction.z);
  }

  function applyPose(entry, yExtra = 0, pitchExtra = 0) {
    entry.node.position.set(entry.basePos.x, entry.basePos.y + yExtra, entry.basePos.z);
    entry.node.rotation.set(pitchExtra, entry.baseYaw + entry.yawOffset, entry.flipAngle, 'YXZ');
  }

  async function setImage(entry, source) {
    if (source === entry.source && entry.ready) return;
    entry.source = source;
    entry.ready = false;
    const revision = ++entry.revision;
    let image;
    let loadedSource = source;
    try {
      image = await loadImage(source);
    } catch {
      loadedSource = FALLBACKS[entry.seat];
      try {
        image = await loadImage(loadedSource);
      } catch {
        return;
      }
    }
    const back = await backReady;
    if (revision !== entry.revision) return;
    const canvas = document.createElement('canvas');
    canvas.width = 448;
    canvas.height = 627;
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.roundRect(0, 0, 448, 627, 18);
    ctx.clip();
    const gradient = ctx.createRadialGradient(224, 238, 24, 224, 314, 408);
    gradient.addColorStop(0, '#f5efe4');
    gradient.addColorStop(1, '#dfd3be');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 448, 627);
    const scale = Math.max(448 / image.width, 627 / image.height);
    ctx.drawImage(
      image,
      (448 - image.width * scale) / 2,
      (627 - image.height * scale) * 0.2,
      image.width * scale,
      image.height * scale,
    );
    if (back) {
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(back, 0, 0, 448, 627);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;
    entry.material.map?.dispose();
    entry.material.map = texture;
    entry.material.needsUpdate = true;
    entry.loadedSource = loadedSource;
    entry.ready = true;
    room.requestRender();
  }

  /** 开局出场：手牌发完后，三张身份牌皆竖放、盖着（牌背朝上），从更高处更慢地一个个依次掉落 */
  function playDropAnimation(token) {
    const start = performance.now();
    const dropHeight = 0.62;
    const duration = 680;
    const stagger = 520;

    entries.forEach((entry) => {
      entry.animating = true;
      entry.landlord = false;
      entry.revealed = false;
      entry.yawOffset = 0;
      entry.flipAngle = Math.PI;
      entry.node.visible = false;
      applyPose(entry, dropHeight, -0.26);
    });
    room.requestRender();

    const step = (now) => {
      if (token !== animToken) return;
      let anyActive = false;
      entries.forEach((entry, idx) => {
        const elapsed = now - start - idx * stagger;
        if (elapsed <= 0) {
          anyActive = true;
          entry.node.visible = false;
          applyPose(entry, dropHeight, -0.26);
          return;
        }
        entry.node.visible = true;
        const t = Math.min(1, elapsed / duration);
        const e = easeOutCubic(t);
        const yExtra = (1 - e) * dropHeight;
        const pitchExtra = (1 - e) * -0.26;
        applyPose(entry, yExtra, pitchExtra);
        if (t < 1) {
          anyActive = true;
        } else {
          entry.animating = false;
          applyPose(entry, 0, 0);
        }
      });
      room.requestRender();
      if (anyActive) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /**
   * 叫地主后揭晓身份动画：
   *   - 农民：从盖着（flip = π）直接跃起翻面到正面（flip = 0），保持竖放（yawOffset = 0）
   *   - 地主：跃起后先水平旋转 90° 横过来（yawOffset: 0 -> π/2），再翻面落桌（flip: π -> 0）
   */
  function playRevealAnimation(token, landlord) {
    const start = performance.now();
    const startYaws = entries.map((e) => e.yawOffset);
    const startFlips = entries.map((e) => e.flipAngle);

    entries.forEach((entry) => {
      entry.landlord = entry.seat === landlord;
      entry.revealed = landlord >= 0;
      entry.animating = true;
      entry.node.visible = true;
    });

    const step = (now) => {
      if (token !== animToken) return;
      let anyActive = false;

      entries.forEach((entry, idx) => {
        const isLandlord = entry.seat === landlord;
        const targetYaw = isLandlord ? Math.PI / 2 : 0;
        const targetFlip = landlord >= 0 ? 0 : Math.PI;
        const totalDuration = isLandlord ? 640 : 420;
        const elapsed = Math.max(0, now - start);
        const t = Math.min(1, elapsed / totalDuration);

        if (isLandlord && landlord >= 0) {
          // 地主两段式：前 46% 先水平转 90° 横放，后 54% 再翻面露出正面
          const turnT = easeInOutCubic(Math.min(1, t / 0.46));
          const flipT = t <= 0.40 ? 0 : easeInOutCubic((t - 0.40) / 0.60);
          entry.yawOffset = startYaws[idx] + (targetYaw - startYaws[idx]) * turnT;
          entry.flipAngle = startFlips[idx] + (targetFlip - startFlips[idx]) * flipT;
          const jump = Math.sin(t * Math.PI) * 0.088;
          applyPose(entry, jump, 0);
        } else {
          const e = easeInOutCubic(t);
          entry.yawOffset = startYaws[idx] + (targetYaw - startYaws[idx]) * e;
          entry.flipAngle = startFlips[idx] + (targetFlip - startFlips[idx]) * e;
          const jump = Math.sin(t * Math.PI) * 0.068;
          applyPose(entry, jump, 0);
        }

        if (t < 1) {
          anyActive = true;
        } else {
          entry.yawOffset = targetYaw;
          entry.flipAngle = targetFlip;
          entry.animating = false;
          applyPose(entry, 0, 0);
        }
      });

      room.requestRender();
      if (anyActive) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  return {
    hide() {
      ++animToken;
      entries.forEach((entry) => {
        entry.animating = false;
        entry.node.visible = false;
      });
      room.requestRender();
    },
    sync({ landlord = -1, avatars = [], revealed = landlord !== null && landlord >= 0, drop = false, animate = false } = {}) {
      const normalizedLandlord = landlord === null || landlord === undefined ? -1 : Number(landlord);
      entries.forEach((entry) => {
        computeAnchor(entry);
        if (avatars[entry.seat] || !entry.source) {
          void setImage(entry, avatars[entry.seat] || entry.source || FALLBACKS[entry.seat]);
        }
      });

      if (drop) {
        const token = ++animToken;
        playDropAnimation(token);
        return;
      }

      if (animate) {
        const token = ++animToken;
        playRevealAnimation(token, normalizedLandlord);
        return;
      }

      ++animToken;
      entries.forEach((entry) => {
        entry.landlord = Boolean(revealed) && entry.seat === normalizedLandlord;
        entry.revealed = Boolean(revealed);
        entry.animating = false;
        entry.yawOffset = entry.landlord ? Math.PI / 2 : 0;
        entry.flipAngle = entry.revealed ? 0 : Math.PI;
        entry.node.visible = true;
        applyPose(entry, 0, 0);
      });
      room.requestRender();
    },

    diagnostics: () => entries.map((entry) => ({
      seat: entry.seat,
      ready: entry.ready,
      landlord: entry.landlord,
      revealed: entry.revealed,
      faceUp: entry.flipAngle < Math.PI / 2,
      animating: entry.animating,
      orientation: entry.landlord ? 'landscape' : 'portrait',
      position: entry.node.position.toArray(),
      yaw: entry.baseYaw + entry.yawOffset,
      flip: entry.flipAngle,
      width: W * SCALE,
      height: H * SCALE,
      source: entry.loadedSource,
    })),
  };
}
