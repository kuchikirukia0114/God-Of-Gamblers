/**
 * UNO 桌面角色照片牌（四方座位平铺）：
 *   - 0=我方（哈利）、1=左家（赫敏）、2=对家（罗恩）、3=右家（德拉科）；
 *   - 背面使用当前主题的 UNO 牌背（随 classic / modern / nomercy 切换实时更新）；
 *   - 朝向：每人从自己座位低头看时照片为正立（头顶朝桌心、脚底朝自己桌沿）；
 *   - 位置：三名对手（1/2/3号位）以各自实际的 3D 手牌列（开场 7 张及后续增加的牌）为基准摆放，
 *     并在手牌列宽度变化时平滑跟随；
 *     - 小包间（private）：对家（2号位）更靠右、更靠近桌心，左/右家贴在各自手牌列左侧前方的桌面上；
 *     - 怪奇物语（stranger-props）：我方（0号位）保持不动，其余三家相对各自手牌列往右移并靠近桌中心，避开陶罐、书本与杂志等桌面模型遮挡；
 *   - 开局/重开等手牌发完后，四张照片牌皆竖放、盖着（UNO 牌背朝上）从高处慢速一个个依次平稳落下（不回弹），
 *     全部落定后直接翻面露出角色照片正面。
 */
import * as THREE from 'three';
import { getUnoSeatAvatar, getUnoSeatFallbackAvatar } from './players.js';
import { cardUrl } from './card-themes.js';

const W = 0.073, H = 0.113, SCALE = 0.95;

// 在 root 的局部坐标系中（root 已旋转使 +Z 指向玩家、-X 左家、-Z 对家、+X 右家）：
// PlaneGeometry.rotateX(-PI/2) 在 yaw=0 时图像顶部朝 -Z（桌心）、底部朝 +Z（玩家）；
// 因此：0号位 yaw=0，1号位 yaw=-PI/2，2号位 yaw=PI，3号位 yaw=PI/2。
const SEAT_SPECS = [
  { seat: 0, dir: [0, 0, 1], left: [-1, 0, 0], yaw: 0 },
  { seat: 1, dir: [-1, 0, 0], left: [0, 0, -1], yaw: -Math.PI / 2 },
  { seat: 2, dir: [0, 0, -1], left: [1, 0, 0], yaw: Math.PI },
  { seat: 3, dir: [1, 0, 0], left: [0, 0, 1], yaw: Math.PI / 2 },
];

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => { image.src = ''; reject(new Error('Portrait load timeout')); }, 8000);
    image.crossOrigin = 'anonymous';
    image.onload = () => { clearTimeout(timer); resolve(image); };
    image.onerror = () => { clearTimeout(timer); reject(new Error('Portrait load failed')); };
    image.src = src;
  });
}

async function loadSeatImage(seat) {
  const url = getUnoSeatAvatar(seat);
  try {
    return await loadImage(url);
  } catch {
    const fallbackUrl = getUnoSeatFallbackAvatar(seat);
    return loadImage(fallbackUrl);
  }
}

function easeOutCubic(t) {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
}

function easeInOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function paintPhotoFace(canvas, image) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, 448, 627);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, 448, 627, 36);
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
  ctx.restore();
}

function paintUnoBack(canvas, image) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, 448, 627);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, 448, 627, 36);
  ctx.clip();
  // backGeo 经过 rotateX(PI/2)，再配合盖牌时 node.rotation.z = PI，一共旋转 180° 使图像上下颠倒，
  // 因此画布做一次 180° 旋转（scale(-1, -1)）即可让盖着时 UNO 牌背正向显示。
  ctx.translate(448, 627);
  ctx.scale(-1, -1);
  ctx.fillStyle = '#100f12';
  ctx.fillRect(0, 0, 448, 627);
  ctx.drawImage(image, -2, -2, 452, 631);
  ctx.restore();
}

export async function createUnoPortraits(root, room, top = 0.45) {
  const isPrivate = room.sceneId === 'private';
  // 在 root 局部系下，小包间有整体缩放 roomLayout.scale，除以 scale 让牌在世界空间保持统一扑克尺寸
  const invScale = isPrivate ? 1 / (room.unoLayout?.scale || 1) : 1;
  const cardScale = SCALE * invScale;
  const sideDistance = isPrivate ? 0.52 : 0.72;
  const oppositeDistance = isPrivate ? 0.26 : 0.72;
  const sideForward = room.unoLayout?.sideForward ?? 0;

  const frontGeo = new THREE.PlaneGeometry(W, H);
  frontGeo.rotateX(-Math.PI / 2);
  const backGeo = new THREE.PlaneGeometry(W, H);
  backGeo.rotateX(Math.PI / 2);

  const anisotropy = room.renderer.capabilities.getMaxAnisotropy();
  const backCanvas = document.createElement('canvas');
  backCanvas.width = 448;
  backCanvas.height = 627;
  const backTexture = new THREE.CanvasTexture(backCanvas);
  backTexture.colorSpace = THREE.SRGBColorSpace;
  backTexture.anisotropy = anisotropy;

  let currentBackTheme = '';
  async function updateBackTheme(theme = 'classic') {
    if (theme === currentBackTheme) return;
    currentBackTheme = theme;
    try {
      const img = await loadImage(cardUrl(null, theme));
      paintUnoBack(backCanvas, img);
      backTexture.needsUpdate = true;
      room.requestRender();
    } catch {
      // 保留上一次绘制的牌背
    }
  }
  await updateBackTheme('classic');

  let animToken = 0;
  let slideToken = 0;

  /**
   * 根据各家手牌张数（默认开场 7 张，随摸牌/罚牌增加）计算身份牌基准位置：
   *   - 对手手牌单行最多 12 张，每列步距 spread = W + 0.005 = 0.078；
   *   - 首行实际列数 cols = clamp(count, 1, 12)，半宽 halfRow = (cols - 1) * 0.078 / 2；
   */
  function computeBasePose(spec, handCount = 7) {
    const dir = new THREE.Vector3(...spec.dir);
    const left = new THREE.Vector3(...spec.left);
    const cols = Math.max(1, Math.min(12, handCount || 7));
    const spread = W + 0.005;
    const halfRow = (cols - 1) * spread / 2;

    if (!isPrivate) {
      // 怪奇物语茶几：root 局部桌面实际范围 X ∈ [-0.899, +0.899]，Z ∈ [-0.599, +0.599]
      //   - 0号位（我方）保持原位不动：dist = 0.52（紧贴 +Z 桌边 0.599），leftOffset = 0.30
      //   - 1号位（左家）与 3号位（右家）：贴左/右桌边（x = -0.82 / +0.80），并且在长边前后方向居中（z = 0）
      //   - 2号位（对家罗恩）：和我方一样紧贴上桌边（z = -0.52），避开右上角杂志放在 z = -0.52, x = 0.08
      if (spec.seat === 0) {
        const pos = new THREE.Vector3(0, top + 0.0014, 0)
          .addScaledVector(dir, 0.52)
          .addScaledVector(left, 0.30);
        return { pos, yaw: spec.yaw };
      }
      if (spec.seat === 1) {
        return { pos: new THREE.Vector3(-0.82, top + 0.0014, 0), yaw: spec.yaw };
      }
      if (spec.seat === 2) {
        return { pos: new THREE.Vector3(0.08, top + 0.0014, -0.52), yaw: spec.yaw };
      }
      return { pos: new THREE.Vector3(0.80, top + 0.0014, 0), yaw: spec.yaw };
    }

    // 小包间（private）：
    //   三名对手（1/2/3号位）的身份牌全部摆在各自「手牌与桌边之间」的空桌面上！
    //   由于摄像机从玩家斜上方看桌面，悬空立牌（高出桌面 0.14）会遮挡其视线正后方的一条桌面，
    //   1/3号位手牌在 x=±0.52、2号位手牌在 z=-0.42，往各自桌边外推 0.34（到 x=±0.86 与 z=-0.76，桌边在 ±1.025），
    //   即可让三家的身份牌完整露在各自「手牌后方与桌边之间」的桌面上，并且三家与各自手牌的相对位置完全一致！
    if (spec.seat === 0) {
      const pos = new THREE.Vector3(0, top + 0.0014, 0)
        .addScaledVector(dir, 0.84)
        .addScaledVector(left, 0.24 * invScale);
      return { pos, yaw: spec.yaw };
    }
    // 小包间（private）：
    //   摄像机在局部 (0, top+0.687, 1.184) 斜向下看桌面，而三名对手的手牌悬空在 y = top+0.14（底边 y_b = top+0.0835）。
    //   先计算每家 7 张悬空手牌列中心底边从镜头投射到桌面 (y=top) 的真实桌面投影中心：
    //     - 1号位（赫敏）：手牌底边中心 (-0.52, y_b, 0.305)  -> 桌面投影中心 (-0.592, top, 0.183)
    //     - 2号位（罗恩）：手牌底边中心 (0,     y_b, -0.26)  -> 桌面投影中心 (0,      top, -0.460)
    //     - 3号位（德拉科）：手牌底边中心 (+0.52, y_b, 0.305) -> 桌面投影中心 (+0.592, top, 0.183)
    //   再从该视觉手牌投影中心出发：
    //     1) 往各自桌边方向外推 0.24（落在手牌与桌边正中间区域）；
    //     2) 往各自左手方向偏移 halfRow * 0.42（赫敏和德拉科相对手牌列的位置完全对称一致，罗恩则偏到最右侧立牌外侧以免被竖立手牌挡住）。
    if (spec.seat === 0) {
      const pos = new THREE.Vector3(0, top + 0.0014, 0)
        .addScaledVector(dir, 0.84)
        .addScaledVector(left, 0.24 * invScale);
      return { pos, yaw: spec.yaw };
    }
    const camZ = 1.184;
    const projT = 0.687 / (0.687 - (0.14 - H / 2)); // ≈ 1.1384
    const projectHandBottomToTable = (hx, hz) => new THREE.Vector3(
      projT * hx,
      top + 0.0014,
      camZ + projT * (hz - camZ),
    );
    const handCenter3D = spec.seat === 1
      ? [-sideDistance, sideForward]
      : spec.seat === 2
        ? [0, -oppositeDistance]
        : [sideDistance, sideForward];
    const projectedCenter = projectHandBottomToTable(handCenter3D[0], handCenter3D[1]);
    // 赫敏与德拉科在屏幕左右两侧完全镜像对称（同为 z = projectedCenter.z - halfRow * 0.42 = 0.085）；
    // 罗恩在对家手牌后方与上桌边之间，并往右多拉开一格半（halfRow + 0.24），与自己的手牌列留出呼吸间距
    if (spec.seat === 1 || spec.seat === 3) {
      const sideSign = spec.seat === 1 ? -1 : 1;
      const xPos = sideSign * (Math.abs(projectedCenter.x) + 0.24);
      const zPos = projectedCenter.z - Math.min(0.22, halfRow * 0.42);
      return { pos: new THREE.Vector3(xPos, top + 0.0014, zPos), yaw: spec.yaw };
    }
    const pos = projectedCenter
      .addScaledVector(dir, 0.28)
      .addScaledVector(left, Math.min(0.64, halfRow + 0.24));
    return { pos, yaw: spec.yaw };
  }

  const cards = await Promise.all(SEAT_SPECS.map(async (spec) => {
    const canvas = document.createElement('canvas');
    canvas.width = 448;
    canvas.height = 627;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;

    const frontMat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.5,
      depthTest: true,
      depthWrite: true,
      toneMapped: false,
    });
    const backMat = new THREE.MeshBasicMaterial({
      map: backTexture,
      transparent: true,
      alphaTest: 0.5,
      depthTest: true,
      depthWrite: true,
      toneMapped: false,
    });

    const node = new THREE.Group();
    node.name = `uno-avatar-seat-${spec.seat}`;
    node.scale.setScalar(cardScale);
    node.rotation.order = 'YXZ';

    const frontMesh = new THREE.Mesh(frontGeo, frontMat);
    frontMesh.name = 'photo-front';
    frontMesh.position.y = 0.00025;
    const backMesh = new THREE.Mesh(backGeo, backMat);
    backMesh.name = 'photo-back';
    backMesh.position.y = -0.00025;
    node.add(frontMesh, backMesh);

    const { pos, yaw } = computeBasePose(spec, 7);
    node.position.copy(pos);
    node.rotation.set(0, yaw, 0, 'YXZ');
    node.visible = false;

    node.userData.seat = spec.seat;
    node.userData.spec = spec;
    node.userData.handCount = 7;
    node.userData.basePos = pos;
    node.userData.baseYaw = yaw;
    node.userData.flipAngle = Math.PI;
    node.userData.revealed = false;
    node.userData.animating = false;
    node.userData.width = W * SCALE;
    node.userData.height = H * SCALE;
    node.userData.frontMaterial = frontMat;
    node.userData.backMaterial = backMat;
    node.userData.setEliminated = (elim) => {
      const opacity = elim ? 0.28 : 1;
      frontMat.opacity = opacity;
      backMat.opacity = opacity;
    };
    node.userData.paintAvatar = async () => {
      const image = await loadSeatImage(spec.seat);
      paintPhotoFace(canvas, image);
      texture.needsUpdate = true;
      room.requestRender();
    };

    await node.userData.paintAvatar();
    root.add(node);
    return node;
  }));

  function applyCardPose(card, yExtra = 0, pitchExtra = 0) {
    const basePos = card.userData.basePos;
    card.position.set(basePos.x, basePos.y + yExtra, basePos.z);
    card.rotation.set(pitchExtra, card.userData.baseYaw, card.userData.flipAngle, 'YXZ');
  }

  /**
   * 随四家手牌数量变化（开场 7 张或后续摸牌/罚牌增减）更新基准位置：
   *   - 若当前还未显示或正在执行开局掉落动画，直接更新 basePos；
   *   - 若已在桌面上静止展示，平滑补间滑动到新的手牌基准点。
   */
  function syncHandCounts(counts = [7, 7, 7, 7], { immediate = false } = {}) {
    const moves = [];
    cards.forEach((card) => {
      const seat = card.userData.seat;
      const count = Math.max(1, Number(counts?.[seat]) || 7);
      card.userData.handCount = count;
      const { pos } = computeBasePose(card.userData.spec, count);
      const prev = card.userData.basePos;
      const distSq = prev.distanceToSquared(pos);
      if (distSq < 1e-8) return;
      if (immediate || !card.visible || card.userData.animating) {
        card.userData.basePos.copy(pos);
        if (!card.userData.animating) applyCardPose(card, 0, 0);
      } else {
        moves.push({ card, from: prev.clone(), to: pos.clone() });
      }
    });

    if (!moves.length) {
      room.requestRender();
      return;
    }

    const token = ++slideToken;
    const start = performance.now();
    const dur = 280;
    function step(now) {
      if (token !== slideToken) return;
      const t = Math.min(1, (now - start) / dur);
      const e = easeOutCubic(t);
      for (const { card, from, to } of moves) {
        if (card.userData.animating) continue;
        card.userData.basePos.lerpVectors(from, to, e);
        applyCardPose(card, 0, 0);
      }
      room.requestRender();
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  /**
   * 发完手牌后触发：
   *   1. 四张身份照片牌皆竖放、盖着（flip = π），从高处慢速一个个依次平稳落下（无回弹）；
   *   2. 全部落定后稍顿一下，四张直接翻面（flip: π -> 0）露出角色照片正面。
   */
  function playDropAndFlip() {
    const token = ++animToken;
    ++slideToken;
    const start = performance.now();
    const dropHeight = 0.62 * invScale;
    const dropDur = 680;
    const stagger = 520;
    const totalDropTime = (cards.length - 1) * stagger + dropDur;
    const flipPause = 160;
    const flipStart = totalDropTime + flipPause;
    const flipDur = 420;
    const flipLift = (W * SCALE * 0.55) * invScale;

    cards.forEach((card) => {
      const { pos } = computeBasePose(card.userData.spec, card.userData.handCount);
      card.userData.basePos.copy(pos);
      card.userData.animating = true;
      card.userData.revealed = false;
      card.userData.flipAngle = Math.PI;
      card.visible = false;
      applyCardPose(card, dropHeight, -0.26);
    });
    room.requestRender();

    return new Promise((resolve) => {
      function step(now) {
        if (token !== animToken) {
          resolve();
          return;
        }
        const totalElapsed = now - start;
        let anyActive = false;

        cards.forEach((card, idx) => {
          const dropElapsed = totalElapsed - idx * stagger;
          if (dropElapsed <= 0) {
            anyActive = true;
            card.visible = false;
            applyCardPose(card, dropHeight, -0.26);
            return;
          }
          card.visible = true;

          if (dropElapsed < dropDur) {
            anyActive = true;
            const t = Math.min(1, dropElapsed / dropDur);
            const e = easeOutCubic(t);
            const yExtra = (1 - e) * dropHeight;
            const pitchExtra = (1 - e) * -0.26;
            card.userData.flipAngle = Math.PI;
            applyCardPose(card, yExtra, pitchExtra);
            return;
          }

          if (totalElapsed < flipStart) {
            anyActive = true;
            card.userData.flipAngle = Math.PI;
            applyCardPose(card, 0, 0);
            return;
          }

          const flipElapsed = totalElapsed - flipStart;
          const ft = Math.min(1, flipElapsed / flipDur);
          const fe = easeInOutCubic(ft);
          card.userData.flipAngle = Math.PI * (1 - fe);
          const lift = Math.sin(ft * Math.PI) * flipLift;

          if (ft < 1) {
            anyActive = true;
            applyCardPose(card, lift, 0);
          } else {
            card.userData.flipAngle = 0;
            card.userData.revealed = true;
            card.userData.animating = false;
            applyCardPose(card, 0, 0);
          }
        });

        room.requestRender();
        if (anyActive) requestAnimationFrame(step);
        else resolve();
      }
      requestAnimationFrame(step);
    });
  }

  function hideAll() {
    ++animToken;
    ++slideToken;
    cards.forEach((card) => {
      card.userData.animating = false;
      card.visible = false;
    });
    room.requestRender();
  }

  cards.playDropAndFlip = playDropAndFlip;
  cards.hideAll = hideAll;
  cards.setBackTheme = updateBackTheme;
  cards.syncHandCounts = syncHandCounts;
  room.requestRender();
  return cards;
}

/** Agent配置改动后重绘四方座位的照片牌 */
export async function refreshUnoPortraits(portraits) {
  await Promise.all((portraits || []).map(async (card) => {
    try {
      await card?.userData?.paintAvatar?.();
    } catch (error) {
      // 单个头像加载失败不应打断对局，保留上一张图即可
      console.error('UNO 头像刷新失败', error);
    }
  }));
}
