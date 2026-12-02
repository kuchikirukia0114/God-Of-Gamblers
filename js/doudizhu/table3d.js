/**
 * 斗地主 · 旧包间 3D 牌桌层
 *
 * 只负责「牌」：两名对手的牌背、桌面中央的出牌、三张底牌。
 * 玩家自己的手牌由 DOM 手牌区负责（见 hand-ui.js），这样点击与选中手感最直接。
 *
 * 坐标系直接使用旧包间实测数据：
 *   room.seatLayout.center / top  —— 桌面中心与桌面高度
 *   room.seatLayout.direction     —— 桌心指向玩家座位的水平方向
 * 卡牌平铺在桌面上，牌面朝向玩家。
 */

import * as THREE from 'three';
import { loadAtlas, resolveDoudizhuCardSkin } from '../core/atlas.js';
import { createPhotoCards } from './photo-cards.js';
import { createOpeningDeal } from './deal-animation.js';
import { roundedRectShape, layFlatWithNormalizedUv } from '../original-stage/geom.mjs';

const CARD_W = 0.073;
const CARD_H = 0.113;

const OPPONENT_CARD = 0.72;   // 对手扇形手牌相对标准牌的比例
const PLAY_CARD = 0.95;       // 桌面出牌
const BOTTOM_CARD = 0.95;     // 底牌

const PLAY_ROW_MAX = 7;

// 布局测试参数：可运行时通过 setLayout() 调整，不影响规则。
const layout = {
  opponentScale: OPPONENT_CARD,
  opponentFanRadius: 0.22,
  opponentFanStep: 0.055,
  opponentFanMaxAngle: 0.96,
  opponentTilt: 0.14,
  opponentElevation: 0.095,
  opponentInset: 0.06,
  playScale: PLAY_CARD,
  playSpacing: 0.70,
  playForward: 0.16,
  bottomScale: BOTTOM_CARD,
  bottomForward: 0.24,
  bottomSpacing: 1.12,
};

export async function createDoudizhuTable(room, { photoPlayers = false, cardSkin = null } = {}) {
  const { scene, renderer } = room;
  let currentSkin = resolveDoudizhuCardSkin(cardSkin);
  const meta = await loadAtlas(currentSkin.face);

  const textureLoader = new THREE.TextureLoader();
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const textureCache = new Map();

  async function getLoadedTexture(url) {
    if (textureCache.has(url)) return textureCache.get(url);
    const tex = await textureLoader.loadAsync(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    renderer.initTexture(tex);
    textureCache.set(url, tex);
    return tex;
  }

  let atlasTexture = await getLoadedTexture(currentSkin.atlasUrl);
  let backTexture = await getLoadedTexture(currentSkin.backUrl);
  // 与德州一样以真实圆角几何形成牌边，避免 alphaTest 硬裁切造成台阶和闪烁。
  const shape = roundedRectShape(CARD_W / 2, CARD_H / 2, 0.0032);
  const geometry = layFlatWithNormalizedUv(new THREE.ShapeGeometry(shape, 8), CARD_W / 2, CARD_H / 2);
  const standingGeometry = geometry.clone();
  standingGeometry.rotateX(Math.PI / 2);
  const bodyGeometry = new THREE.ExtrudeGeometry(shape, { depth: 0.0005, bevelEnabled: false, curveSegments: 8 });
  bodyGeometry.rotateX(-Math.PI / 2);
  bodyGeometry.translate(0, -0.00025, 0);
  const standingBodyGeometry = bodyGeometry.clone();
  standingBodyGeometry.rotateX(Math.PI / 2);
  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: currentSkin.face === 'vintage' ? 0xb5a28c : 0xe8e2d8,
    roughness: 0.85,
  });

  const backMaterial = new THREE.MeshBasicMaterial({
    map: backTexture,
    transparent: false,
    alphaTest: 0,
    depthWrite: true,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  // 整张图集只上传一次；每张牌用自己的 UV 几何体取对应格子。
  const faceMaterialShared = new THREE.MeshBasicMaterial({
    map: atlasTexture,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const faceGeometryCache = new Map();
  function faceGeometry(id) {
    if (faceGeometryCache.has(id)) return faceGeometryCache.get(id);
    const frame = meta.frames[id];
    if (!frame) throw new Error(`图集里没有这张牌：${id}`);
    const geo = geometry.clone();
    const uv = geo.attributes.uv;
    const u0 = frame.x / meta.atlas.width;
    const u1 = (frame.x + frame.w) / meta.atlas.width;
    const v0 = 1 - (frame.y + frame.h) / meta.atlas.height;
    const v1 = 1 - frame.y / meta.atlas.height;
    for (let i = 0; i < uv.count; i += 1) {
      uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    }
    uv.needsUpdate = true;
    faceGeometryCache.set(id, geo);
    return geo;
  }

  const center = new THREE.Vector3(...room.seatLayout.center);
  const tableTop = room.table.top;
  center.y = tableTop + 0.0012;
  const forward = new THREE.Vector3(...room.seatLayout.direction).setY(0).normalize();
  const right = new THREE.Vector3(forward.z, 0, -forward.x);
  const halfSpan = Math.min(room.seatLayout.size[0], room.seatLayout.size[1]) / 2;
  const cardYaw = Math.atan2(forward.x, forward.z);

  // 两名对手分别作为对家（正对面 -forward）与右家（右侧 +right），左边不放牌
  function opponentDirection(seat) {
    return seat === 1 ? forward.clone().negate() : right.clone();
  }

  const root = new THREE.Group();
  root.name = 'doudizhu-card-layer';
  scene.add(root);
  const photos = photoPlayers ? createPhotoCards({ root, room, center, forward, right, tableTop, halfSpan }) : null;

  const opponentGroups = [null, new THREE.Group(), new THREE.Group()];
  opponentGroups[1].name = 'doudizhu-opponent-1';
  opponentGroups[2].name = 'doudizhu-opponent-2';
  root.add(opponentGroups[1], opponentGroups[2]);

  const playGroup = new THREE.Group();
  playGroup.name = 'doudizhu-played-cards';
  root.add(playGroup);

  const bottomGroup = new THREE.Group();
  bottomGroup.name = 'doudizhu-bottom-cards';
  root.add(bottomGroup);

  const showdownGroup = new THREE.Group();
  showdownGroup.name = 'doudizhu-showdown-hands';
  root.add(showdownGroup);

  const world = (lx, lz) => center.clone().addScaledVector(right, lx).addScaledVector(forward, lz);

  function makeCard(card, faceUp, scale, standing = false) {
    const group = new THREE.Group();
    group.name = `doudizhu-card-${card?.id || 'back'}`;
    const geo = standing ? standingGeometry : (faceUp ? faceGeometry(card.id) : geometry);
    const mesh = new THREE.Mesh(geo, faceUp ? faceMaterialShared : backMaterial);
    mesh.scale.setScalar(scale);
    if (standing) mesh.position.z = 0.0003 * scale;
    else mesh.position.y = 0.0003 * scale;
    group.add(mesh);
    const body = new THREE.Mesh(standing ? standingBodyGeometry : bodyGeometry, bodyMaterial);
    body.scale.setScalar(scale);
    group.add(body);
    group.userData.card = card;
    group.userData.faceUp = faceUp;
    group.userData.scale = scale;
    group.userData.standing = standing;
    return group;
  }

  function place(group, lx, lz, yaw = cardYaw) {
    const point = world(lx, lz);
    group.position.copy(point);
    group.rotation.set(0, yaw, 0);
  }

  /** 对手手牌：对家与右家各自以手部支点握持成一柄扇形立牌 */
  let lastCounts = null;
  let lastCountsForHands = [0, 0, 0];
  function setHands(counts) {
    const signature = `${Number(counts?.[1]) || 0}-${Number(counts?.[2]) || 0}`;
    if (signature === lastCounts) return;
    lastCounts = signature;
    lastCountsForHands = counts?.slice?.() ?? [0, 0, 0];
    for (const seat of [1, 2]) {
      const group = opponentGroups[seat];
      group.visible = true;
      for (const child of [...group.children]) group.remove(child);
      const count = Math.max(0, Number(counts?.[seat]) || 0);
      if (!count) continue;

      const direction = opponentDirection(seat);
      const edgeDistance = halfSpan * 0.96 / Math.max(0.001, Math.max(Math.abs(direction.x), Math.abs(direction.z)));
      const anchor = center.clone().addScaledVector(direction, edgeDistance - layout.opponentInset);
      anchor.y = tableTop + (layout.opponentElevation ?? 0.095);

      // 扇形整组朝向桌心，并带微幅后仰角模拟手握视角
      const yaw = Math.atan2(-direction.x, -direction.z);
      group.position.copy(anchor);
      group.rotation.order = 'YXZ';
      group.rotation.set(-(layout.opponentTilt ?? 0.14), yaw, 0);

      const fanRadius = layout.opponentFanRadius ?? 0.22;
      const totalSpan = count > 1
        ? Math.min(layout.opponentFanMaxAngle ?? 0.96, (count - 1) * (layout.opponentFanStep ?? 0.055))
        : 0;

      for (let i = 0; i < count; i += 1) {
        const t = count > 1 ? i / (count - 1) - 0.5 : 0;
        const angle = t * totalSpan;
        const card = makeCard(null, false, layout.opponentScale, true);
        // 围绕下方支点 (0, -fanRadius, 0) 展开圆弧，每张牌沿 +Z 微移 0.45mm 保证叠放前后次序
        card.position.set(
          Math.sin(angle) * fanRadius,
          (Math.cos(angle) - 1) * fanRadius,
          i * 0.00045,
        );
        card.rotation.set(0, 0, -angle);
        group.add(card);
      }
    }
    room.requestRender();
  }

  /** 桌面中央出牌：所有打出的牌飞向桌子正中间叠放，对局中途不消失 */
  let lastPlay = null;
  let playedLayerCount = 0;
  let playBatchCount = 0;
  let playAnimGeneration = 0;
  const activePlayRafs = new Set();

  function cancelPlayAnimations() {
    playAnimGeneration += 1;
    for (const rafId of activePlayRafs) cancelAnimationFrame(rafId);
    activePlayRafs.clear();
  }

  function screenToTablePlane(screenPoint, planeY = tableTop + 0.09) {
    if (!screenPoint || !Number.isFinite(screenPoint.x) || !Number.isFinite(screenPoint.y)) {
      return center.clone().addScaledVector(forward, 0.50).setY(planeY);
    }
    const ndc = new THREE.Vector2(
      (screenPoint.x / Math.max(1, innerWidth)) * 2 - 1,
      1 - (screenPoint.y / Math.max(1, innerHeight)) * 2,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, room.camera);
    const hit = new THREE.Vector3();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
    if (ray.ray.intersectPlane(plane, hit)) return hit;
    return center.clone().addScaledVector(forward, 0.50).setY(planeY);
  }

  function getPlayStartPose(seat, index, total, sourcePoint) {
    const scale = layout.playScale;
    const spacing = CARD_W * scale * 0.54;
    const offset = (index - (total - 1) / 2) * spacing;
    if (seat === 0) {
      const pos = sourcePoint
        ? screenToTablePlane(sourcePoint, tableTop + 0.085)
        : center.clone().addScaledVector(forward, 0.50).addScaledVector(right, offset).setY(tableTop + 0.085);
      const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.32, cardYaw, 0, 'YXZ'));
      return { position: pos, quaternion: quat, scaleRatio: 1.06 };
    }
    const count = Math.max(1, Number(lastCountsForHands[seat]) || 6);
    const handPose = getHandTarget(seat, count);
    const dir = opponentDirection(seat);
    const sideVec = new THREE.Vector3(dir.z, 0, -dir.x);
    const pos = handPose.position.clone().addScaledVector(sideVec, offset * 0.45);
    return {
      position: pos,
      quaternion: handPose.quaternion.clone(),
      scaleRatio: (layout.opponentScale || 0.72) / Math.max(0.1, scale),
    };
  }

  function setPlay(seat, cards, { sourcePoints = null, animate = true } = {}) {
    if (!cards?.length) {
      room.requestRender();
      return Promise.resolve(false);
    }
    lastPlay = { seat, cards: cards.slice() };
    bottomGroup.visible = false;

    const scale = layout.playScale;
    const rows = Math.ceil(cards.length / PLAY_ROW_MAX);
    const spacing = CARD_W * scale * 0.56;
    const rowDepth = CARD_H * scale * 0.58;

    // 随手丢在桌子正中间区域：加大落点随机散布、整手旋转角度与单张牌微散乱度
    const batchIdx = playBatchCount++;
    const seedAngle = (batchIdx * 2.39996 + seat * 2.094) % (Math.PI * 2);
    const jitterR = Math.sin(seedAngle) * 0.042 + (Math.random() - 0.5) * 0.105;
    const jitterF = Math.cos(seedAngle) * 0.034 + (Math.random() - 0.5) * 0.085;
    const seatBiasF = seat === 0 ? 0.026 : seat === 1 ? -0.026 : 0.0;
    const seatBiasR = seat === 2 ? 0.032 : 0.0;

    const pileAnchor = center.clone()
      .addScaledVector(forward, 0.07 + seatBiasF + jitterF)
      .addScaledVector(right, seatBiasR + jitterR);

    const groupYaw = cardYaw + (Math.random() - 0.5) * 0.62;
    const comboRight = right.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), groupYaw - cardYaw);
    const comboForward = forward.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), groupYaw - cardYaw);

    const items = cards.map((cardData, i) => {
      const row = Math.floor(i / PLAY_ROW_MAX);
      const col = i % PLAY_ROW_MAX;
      const rowCount = Math.min(PLAY_ROW_MAX, cards.length - row * PLAY_ROW_MAX);
      const centeredCol = col - (rowCount - 1) / 2;
      const node = makeCard(cardData, true, scale);

      const layerIndex = ++playedLayerCount;
      node.traverse((obj) => {
        if (obj.isMesh) obj.renderOrder = 10 + layerIndex;
      });

      // 多张同出时带自然微弧度与随手散落偏移，不再像尺子量出来一样死板
      const cardJitterR = (Math.random() - 0.5) * 0.010;
      const cardJitterF = Math.abs(centeredCol) * 0.004 + (Math.random() - 0.5) * 0.016;
      const targetPos = pileAnchor.clone()
        .addScaledVector(comboRight, centeredCol * spacing + cardJitterR)
        .addScaledVector(comboForward, (row - (rows - 1) / 2) * rowDepth + cardJitterF);
      targetPos.y = tableTop + 0.0014 + layerIndex * 0.00042;

      const cardYawJitter = groupYaw - centeredCol * 0.035 + (Math.random() - 0.5) * 0.16;
      const targetQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, cardYawJitter, 0, 'YXZ'));

      const startPose = getPlayStartPose(seat, i, cards.length, sourcePoints?.[i] ?? null);
      if (animate) {
        node.position.copy(startPose.position);
        node.quaternion.copy(startPose.quaternion);
        node.scale.setScalar(startPose.scaleRatio);
      } else {
        node.position.copy(targetPos);
        node.quaternion.copy(targetQuat);
        node.scale.setScalar(1);
      }

      playGroup.add(node);
      const cardDuration = 320 + Math.random() * 75;
      const cardDelay = i * (20 + Math.random() * 14);
      const arcHeight = 0.076 + Math.random() * 0.038;
      return {
        node,
        startPos: startPose.position,
        startQuat: startPose.quaternion,
        startScale: startPose.scaleRatio,
        targetPos,
        targetQuat,
        delay: cardDelay,
        duration: cardDuration,
        arcHeight,
      };
    });

    room.requestRender();
    if (!animate) return Promise.resolve(true);

    const token = playAnimGeneration;
    const totalDuration = Math.max(...items.map((it) => it.delay + it.duration));
    const startTime = performance.now();

    return new Promise((resolve) => {
      let rafId = 0;
      const step = (now) => {
        activePlayRafs.delete(rafId);
        if (token !== playAnimGeneration) {
          resolve(false);
          return;
        }
        const elapsed = Math.max(0, now - startTime);
        for (const it of items) {
          const t = Math.min(1, Math.max(0, (elapsed - it.delay) / it.duration));
          const ease = 1 - Math.pow(1 - t, 3);
          it.node.position.lerpVectors(it.startPos, it.targetPos, ease);
          it.node.position.y += Math.sin(t * Math.PI) * it.arcHeight;
          it.node.quaternion.slerpQuaternions(it.startQuat, it.targetQuat, ease);
          it.node.scale.setScalar(THREE.MathUtils.lerp(it.startScale, 1, ease));
        }
        room.requestRender();
        if (elapsed < totalDuration) {
          rafId = requestAnimationFrame(step);
          activePlayRafs.add(rafId);
        } else {
          for (const it of items) {
            it.node.position.copy(it.targetPos);
            it.node.quaternion.copy(it.targetQuat);
            it.node.scale.setScalar(1);
          }
          room.requestRender();
          resolve(true);
        }
      };
      rafId = requestAnimationFrame(step);
      activePlayRafs.add(rafId);
    });
  }

  function buildPlay() {
    room.requestRender();
  }

  function clearPlay() {
    cancelPlayAnimations();
    lastPlay = null;
    playedLayerCount = 0;
    playBatchCount = 0;
    for (const child of [...playGroup.children]) playGroup.remove(child);
    room.requestRender();
  }

  /** 底牌：先牌背朝上，决定地主后翻开 */
  let bottomCards = [];
  let bottomRevealed = false;
  let bottomFlipRaf = 0;
  let bottomFlipPending = null;
  function cancelBottomFlip() {
    cancelAnimationFrame(bottomFlipRaf);
    bottomFlipRaf = 0;
    bottomFlipPending?.resolve(false);
    bottomFlipPending = null;
  }
  function setBottom(cards, revealed = false) {
    bottomCards = cards?.slice() ?? [];
    bottomRevealed = Boolean(revealed);
    bottomGroup.visible = true;
    buildBottom();
  }

  function buildBottom() {
    cancelBottomFlip();
    for (const child of [...bottomGroup.children]) bottomGroup.remove(child);
    const spacing = CARD_W * layout.bottomScale * layout.bottomSpacing;
    const anchor = center.clone().addScaledVector(forward, layout.bottomForward);
    bottomCards.forEach((card, index) => {
      const node = makeCard(card, bottomRevealed, layout.bottomScale);
      node.position.copy(anchor).addScaledVector(right, (index - 1) * spacing);
      node.position.y = tableTop + 0.0012;
      node.rotation.set(0, cardYaw, 0);
      bottomGroup.add(node);
    });
    room.requestRender();
  }

  function revealBottom() {
    if (bottomFlipPending) return bottomFlipPending.promise;
    if (bottomRevealed) return Promise.resolve(true);
    const nodes = [...bottomGroup.children];
    if (!nodes.length) return Promise.resolve(false);
    const faces = nodes.map((node, index) => {
      const face = new THREE.Mesh(faceGeometry(bottomCards[index].id), faceMaterialShared);
      face.scale.setScalar(layout.bottomScale);
      // 正面起初在牌体下方，完整翻转 180° 后图案自然朝上、方向与原布局一致。
      face.rotation.z = Math.PI;
      face.position.y = -0.0003 * layout.bottomScale;
      node.add(face);
      return face;
    });
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    const pending = { promise, resolve };
    bottomFlipPending = pending;
    let elapsed = 0, lastTime = null;
    const duration = 580, stagger = 120;
    const step = now => {
      if (bottomFlipPending !== pending) return;
      // 首次材质准备或偶发慢帧不能直接吞掉翻牌中段。
      elapsed += lastTime === null ? 0 : Math.min(50, Math.max(0, now - lastTime));
      lastTime = now;
      nodes.forEach((node, index) => {
        const t = Math.max(0, Math.min(1, (elapsed - index * stagger) / duration));
        const k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
        const angle = Math.PI * k;
        node.rotation.set(0, cardYaw, angle, 'YXZ');
        node.position.y = tableTop + 0.0012 + Math.sin(angle) * (CARD_W * layout.bottomScale / 2 + 0.003);
        node.userData.faceUp = k >= 0.5;
        node.userData.flip = angle;
      });
      room.requestRender();
      if (elapsed < duration + stagger * (nodes.length - 1)) {
        bottomFlipRaf = requestAnimationFrame(step);
      } else {
        nodes.forEach((node, index) => {
          const skin = node.children[0];
          skin.geometry = faceGeometry(bottomCards[index].id);
          skin.material = faceMaterialShared;
          node.remove(faces[index]);
          node.rotation.set(0, cardYaw, 0);
          node.position.y = tableTop + 0.0012;
          node.userData.faceUp = true;
          node.userData.flip = 0;
        });
        bottomRevealed = true;
        bottomFlipPending = null;
        bottomFlipRaf = 0;
        room.requestRender();
        resolve(true);
      }
    };
    bottomFlipRaf = requestAnimationFrame(step);
    return promise;
  }

  /**
   * 地主底牌翻开后飞入地主手牌动画：
   *   - landlordSeat === 0：3张底牌从桌面中央沿弧线依次飞向玩家 DOM 手牌对应槽位，落位即无缝切换为 DOM 手牌
   *   - landlordSeat === 1/2：3张底牌从桌面中央竖起翻转飞入对应 AI 的立式扇形手牌中
   */
  let bottomCollectRaf = 0;
  let bottomCollectPending = null;
  function cancelBottomCollect() {
    cancelAnimationFrame(bottomCollectRaf);
    bottomCollectRaf = 0;
    bottomCollectPending?.resolve(false);
    bottomCollectPending = null;
  }

  function ownHandSlotTarget(screen) {
    if (!screen || !Number.isFinite(screen.x) || !Number.isFinite(screen.y)) {
      return {
        position: world(0, 0.56).setY(tableTop + 0.07),
        quaternion: room.camera.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)),
        scaleRatio: 1,
      };
    }
    const ndc = new THREE.Vector2(
      (screen.x / Math.max(1, innerWidth)) * 2 - 1,
      1 - (screen.y / Math.max(1, innerHeight)) * 2,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, room.camera);
    const point = new THREE.Vector3();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(tableTop + 0.07));
    if (!ray.ray.intersectPlane(plane, point)) point.copy(world(0, 0.56).setY(tableTop + 0.07));
    const quaternion = room.camera.quaternion.clone()
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    const cameraRight = new THREE.Vector3(1, 0, 0).applyQuaternion(room.camera.quaternion);
    const left = point.clone().addScaledVector(cameraRight, -(CARD_W * layout.bottomScale) / 2).project(room.camera);
    const rightPt = point.clone().addScaledVector(cameraRight, (CARD_W * layout.bottomScale) / 2).project(room.camera);
    const pixelWidth = Math.abs(rightPt.x - left.x) * innerWidth / 2;
    const scaleRatio = (screen.width || 62) / Math.max(1, pixelWidth);
    return { position: point, quaternion, scaleRatio };
  }

  function collectBottom(landlordSeat = 0, { targetScreens = [], onCardArrive = null, pauseMs = 180 } = {}) {
    cancelBottomCollect();
    const nodes = [...bottomGroup.children];
    if (!nodes.length) return Promise.resolve(false);

    const items = nodes.map((node, index) => {
      const startPos = node.position.clone();
      const startQuat = node.quaternion.clone();
      let target;
      if (landlordSeat === 0) {
        target = ownHandSlotTarget(targetScreens[index]);
      } else {
        const aiTarget = getHandTarget(landlordSeat, 18 + index);
        target = {
          position: aiTarget.position,
          quaternion: aiTarget.quaternion,
          scaleRatio: (aiTarget.scale || layout.opponentScale) / Math.max(0.1, layout.bottomScale),
        };
      }
      return {
        node,
        card: bottomCards[index],
        index,
        startPos,
        startQuat,
        targetPos: target.position,
        targetQuat: target.quaternion,
        targetScale: target.scaleRatio,
        delay: pauseMs + index * 75,
        arrived: false,
      };
    });

    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    const pending = { promise, resolve };
    bottomCollectPending = pending;

    const duration = 360;
    const totalMs = pauseMs + Math.max(0, items.length - 1) * 75 + duration;
    let elapsed = 0;
    let lastTime = null;

    const step = (now) => {
      if (bottomCollectPending !== pending) return;
      elapsed += lastTime === null ? 0 : Math.min(50, Math.max(0, now - lastTime));
      lastTime = now;

      for (const it of items) {
        if (elapsed <= it.delay) continue;
        const t = Math.min(1, Math.max(0, (elapsed - it.delay) / duration));
        const ease = 1 - Math.pow(1 - t, 3);
        it.node.position.lerpVectors(it.startPos, it.targetPos, ease);
        it.node.position.y += Math.sin(t * Math.PI) * 0.088;
        it.node.quaternion.slerpQuaternions(it.startQuat, it.targetQuat, ease);
        it.node.scale.setScalar(THREE.MathUtils.lerp(1, it.targetScale, ease));
        if (t >= 1 && !it.arrived) {
          it.arrived = true;
          it.node.visible = false;
          onCardArrive?.(it.card, it.index);
        }
      }

      room.requestRender();
      if (elapsed < totalMs) {
        bottomCollectRaf = requestAnimationFrame(step);
      } else {
        for (const it of items) {
          if (!it.arrived) {
            it.arrived = true;
            it.node.visible = false;
            onCardArrive?.(it.card, it.index);
          }
        }
        bottomGroup.visible = false;
        bottomCollectPending = null;
        bottomCollectRaf = 0;
        room.requestRender();
        resolve(true);
      }
    };

    bottomCollectRaf = requestAnimationFrame(step);
    return promise;
  }

  /**
   * 终局输家扇形丢牌上桌动画：
   *   将输家（或未出完牌的座位）手中的剩余手牌从握牌处直接向前抛落到桌面上，并展开成扇形明牌
   */
  function revealOpponentHands(handsBySeat = [], { loserSeats = null } = {}) {
    for (const child of [...showdownGroup.children]) showdownGroup.remove(child);
    const animItems = [];
    const targetSeats = Array.isArray(loserSeats) ? loserSeats : [1, 2];

    for (const seat of targetSeats) {
      const cards = handsBySeat[seat] ?? [];
      if (!cards.length) continue;
      if (seat === 1 || seat === 2) {
        opponentGroups[seat].visible = false;
      }

      const dir = seat === 0 ? forward.clone() : opponentDirection(seat);
      const inward = dir.clone().negate();
      // 让每张牌从左往右扇形展开，保证左上角点数花色不被遮挡
      const side = seat === 0
        ? right.clone()
        : seat === 1
          ? right.clone()
          : forward.clone();

      const edgeDistance = halfSpan * 0.96 / Math.max(0.001, Math.max(Math.abs(dir.x), Math.abs(dir.z)));
      const scale = seat === 0 ? 0.86 : 0.80;
      const count = cards.length;

      // 扇形圆心与半径：带随手一甩的整扇偏角、落点偏移与单张牌松散滑出随机度
      const fanRadius = seat === 0 ? 0.30 : 0.25;
      const stepAngle = Math.min(0.092, (seat === 0 ? 1.28 : 1.16) / Math.max(1, count - 1));
      const totalSpan = (count - 1) * stepAngle;
      const fanYawOffset = (Math.random() - 0.5) * 0.34;

      const landingCenter = center.clone()
        .addScaledVector(dir, edgeDistance - (seat === 0 ? 0.24 : 0.19) + (Math.random() - 0.5) * 0.032)
        .addScaledVector(side, (Math.random() - 0.5) * 0.045);
      const fanPivot = landingCenter.clone().addScaledVector(dir, fanRadius);
      const startHandCenter = center.clone().addScaledVector(dir, edgeDistance - 0.04);
      startHandCenter.y = tableTop + (seat === 0 ? 0.09 : (layout.opponentElevation ?? 0.095));

      const baseYaw = (seat === 2 ? cardYaw - Math.PI / 2 : cardYaw) + fanYawOffset;

      cards.forEach((cardData, i) => {
        const u = count > 1 ? i / (count - 1) - 0.5 : 0;
        const baseAngle = u * totalSpan;
        const angle = baseAngle + (Math.random() - 0.5) * stepAngle * 0.68;
        const startAngle = baseAngle * 0.42;
        const cardRadius = fanRadius + (Math.random() - 0.5) * 0.044;
        const sideJitter = (Math.random() - 0.5) * 0.018;

        const node = makeCard(cardData, true, scale);
        node.traverse((obj) => {
          if (obj.isMesh) obj.renderOrder = 300 + seat * 30 + i;
        });

        // 起点：在手部握牌位置呈收拢立扇姿态
        const startPos = startHandCenter.clone()
          .addScaledVector(side, Math.sin(startAngle) * (fanRadius * 0.55))
          .addScaledVector(inward, (Math.cos(startAngle) - 1) * (fanRadius * 0.35));
        startPos.y += (Math.cos(startAngle) - 1) * 0.04 + i * 0.0003;

        // 终点：随手甩落到桌面上展开成松散自然的扇形
        const targetPos = fanPivot.clone()
          .addScaledVector(side, Math.sin(angle) * cardRadius + sideJitter)
          .addScaledVector(inward, Math.cos(angle) * cardRadius);
        targetPos.y = tableTop + 0.0016 + i * 0.00038;

        const startQuat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(seat === 0 ? -0.65 : -1.05, baseYaw - startAngle * 0.5, (Math.random() - 0.5) * 0.25, 'YXZ'),
        );
        const targetQuat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(0, baseYaw - angle + (Math.random() - 0.5) * 0.22, 0, 'YXZ'),
        );

        node.position.copy(startPos);
        node.quaternion.copy(startQuat);
        showdownGroup.add(node);

        animItems.push({
          node,
          startPos,
          targetPos,
          startQuat,
          targetQuat,
          delay: i * (9 + Math.random() * 8),
          duration: 310 + Math.random() * 110,
          arcHeight: 0.052 + Math.random() * 0.038,
        });
      });
    }

    if (!animItems.length) {
      room.requestRender();
      return Promise.resolve(false);
    }

    const startTime = performance.now();
    const totalMs = Math.max(...animItems.map((it) => it.delay + it.duration));
    const token = playAnimGeneration;
    return new Promise((resolve) => {
      let rafId = 0;
      const step = (now) => {
        activePlayRafs.delete(rafId);
        if (token !== playAnimGeneration) {
          resolve(false);
          return;
        }
        const elapsed = Math.max(0, now - startTime);
        for (const it of animItems) {
          const t = Math.min(1, Math.max(0, (elapsed - it.delay) / it.duration));
          const ease = 1 - Math.pow(1 - t, 3);
          it.node.position.lerpVectors(it.startPos, it.targetPos, ease);
          it.node.position.y += Math.sin(t * Math.PI) * it.arcHeight;
          it.node.quaternion.slerpQuaternions(it.startQuat, it.targetQuat, ease);
        }
        room.requestRender();
        if (elapsed < totalMs) {
          rafId = requestAnimationFrame(step);
          activePlayRafs.add(rafId);
        } else {
          for (const it of animItems) {
            it.node.position.copy(it.targetPos);
            it.node.quaternion.copy(it.targetQuat);
          }
          room.requestRender();
          resolve(true);
        }
      };
      rafId = requestAnimationFrame(step);
      activePlayRafs.add(rafId);
    });
  }

  /** 结算/重开时清空桌面牌 */
  function reset() {
    openingDeal.reset();
    cancelBottomFlip();
    cancelBottomCollect();
    cancelPlayAnimations();
    lastCountsForHands = [0, 0, 0];
    lastCounts = null;
    lastPlay = null;
    playedLayerCount = 0;
    playBatchCount = 0;
    bottomRevealed = false;
    bottomGroup.visible = true;
    opponentGroups[1].visible = true;
    opponentGroups[2].visible = true;
    photos?.hide?.();
    for (const group of [opponentGroups[1], opponentGroups[2], playGroup, bottomGroup, showdownGroup]) {
      for (const child of [...group.children]) group.remove(child);
    }
    bottomCards = [];
    room.requestRender();
  }

  /** 布局测试：改完参数立即重建桌面牌 */
  function setLayout(patch = {}) {
    Object.assign(layout, patch);
    lastCounts = null;
    setHands(lastCountsForHands);
    buildPlay();
    buildBottom();
  }

  /** 座位在屏幕上的位置，用于对手名牌定位（可选） */
  function projectSeat(seat) {
    const point = seat === 0
      ? center.clone().addScaledVector(forward, halfSpan * 0.92).add(new THREE.Vector3(0, 0.28, 0))
      : center.clone().addScaledVector(opponentDirection(seat), halfSpan * 0.9).add(new THREE.Vector3(0, 0.34, 0));
    const projected = point.clone().project(room.camera);
    if (projected.z > 1) return null;
    return {
      x: (projected.x + 1) / 2 * innerWidth,
      y: (1 - projected.y) / 2 * innerHeight,
    };
  }

  // 发牌终点使用与正式牌扇一致的支点与最后一张牌姿态。
  function getHandTarget(seat, count) {
    const direction = seat === 0 ? forward : opponentDirection(seat);
    const edge = halfSpan * 0.96 / Math.max(Math.abs(direction.x), Math.abs(direction.z));
    const position = center.clone().addScaledVector(direction, edge - layout.opponentInset);
    position.y = tableTop + layout.opponentElevation;
    const yaw = Math.atan2(-direction.x, -direction.z);
    const pivotQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-layout.opponentTilt, yaw, 0, 'YXZ'));
    const span = Math.min(layout.opponentFanMaxAngle, (count - 1) * layout.opponentFanStep);
    const angle = span / 2;
    position.add(new THREE.Vector3(Math.sin(angle) * layout.opponentFanRadius,
      (Math.cos(angle) - 1) * layout.opponentFanRadius, (count - 1) * 0.00045).applyQuaternion(pivotQ));
    const quaternion = pivotQ.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -angle))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    return { position, quaternion, scale: layout.opponentScale };
  }

  const openingDeal = createOpeningDeal({
    root, room, world, tableTop, cardYaw, makeCard, getHandTarget, setHands, setBottom,
    getBottomTarget(index) {
      const spacing = CARD_W * layout.bottomScale * layout.bottomSpacing;
      const position = center.clone().addScaledVector(forward, layout.bottomForward).addScaledVector(right, (index - 1) * spacing);
      return { position, quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), cardYaw), scale: layout.bottomScale };
    },
  });
  openingDeal.setPaperTheme?.(currentSkin.face);

  async function setCardSkin(rawSkin) {
    const nextSkin = resolveDoudizhuCardSkin(rawSkin);
    currentSkin = nextSkin;
    const [nextFaceTex, nextBackTex] = await Promise.all([
      getLoadedTexture(nextSkin.atlasUrl),
      getLoadedTexture(nextSkin.backUrl),
    ]);
    atlasTexture = nextFaceTex;
    backTexture = nextBackTex;
    faceMaterialShared.map = nextFaceTex;
    faceMaterialShared.needsUpdate = true;
    backMaterial.map = nextBackTex;
    backMaterial.needsUpdate = true;
    bodyMaterial.color.setHex(nextSkin.face === 'vintage' ? 0xb5a28c : 0xe8e2d8);
    openingDeal.setPaperTheme?.(nextSkin.face);
    room.requestRender();
    return nextSkin;
  }

  return {
    dealOpening: (options) => openingDeal.run(options),
    setHands,
    setPhotoPlayers: (players) => photos?.sync(players),
    setPlay,
    clearPlay,
    setBottom,
    revealBottom,
    collectBottom,
    revealOpponentHands,
    setCardSkin,
    getCardSkin: () => ({ ...currentSkin }),
    reset,
    projectSeat,
    cardYaw,
    setLayout,
    layout: () => ({ ...layout }),
    diagnostics: () => ({
      scene: 'private',
      cardSkin: { ...currentSkin },
      cardRendering: {
        antialias: renderer.getContext().getContextAttributes().antialias,
        samples: renderer.getContext().getParameter(renderer.getContext().SAMPLES),
        pixelRatio: renderer.getPixelRatio(), roundedGeometry: true, bodyThicknessMm: 0.5,
        alphaCutout: backMaterial.alphaTest, mipmaps: backTexture.generateMipmaps,
      },
      opening: openingDeal.diagnostics(),
      photos: photos?.diagnostics() ?? [],
      opponents: [1, 2].map((seat) => opponentGroups[seat].children.length),
      opponentStanding: [1, 2].every((seat) => opponentGroups[seat].children.every((node) => node.userData.standing === true)),
      played: playGroup.children.length,
      bottom: bottomGroup.children.length,
      bottomFlipping: Boolean(bottomFlipPending),
      bottomFlipAngles: bottomGroup.children.map(node => node.userData.flip ?? 0),
      bottomRevealed: bottomGroup.children.every((node) => node.userData.faceUp),
    }),
  };
}
