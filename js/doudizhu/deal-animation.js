/** 开局演出：固定可视牌堆 → 三张底牌 → 三家轮流收牌。 */
import * as THREE from 'three';
import { roundedRectShape } from '../original-stage/geom.mjs';

const DECK_COUNT = 54;
const PAPER_THICKNESS = 0.00042;
const DECK_HEIGHT = (DECK_COUNT - 1) * PAPER_THICKNESS + 0.0005;

// 放慢单张飞行并拉开发牌间隔，通常最多两张同时飞行，降低动画叠加压力。
export const DEAL_TIMING = Object.freeze({ pickup: 70, flight: 390, interval: 240, bottomGap: 120 });
const easeOut = t => 1 - (1 - t) ** 3;

export function createOpeningDeal({ root, room, world, tableTop, cardYaw, makeCard, getHandTarget, getBottomTarget,
  setHands, setBottom }) {
  const deck = new THREE.Group();
  deck.name = 'doudizhu-deck';
  deck.position.copy(world(-0.53, 0.18));
  deck.rotation.y = cardYaw - 0.13;
  root.add(deck);
  // 按真实纸厚紧密叠出整副牌，圆角与顶牌一致，不用会露方角的白盒填充。
  const paperGeometry = new THREE.ExtrudeGeometry(
    roundedRectShape(0.073 / 2, 0.113 / 2, 0.0032),
    { depth: PAPER_THICKNESS, bevelEnabled: false, curveSegments: 8 },
  );
  paperGeometry.rotateX(-Math.PI / 2);
  const paperMaterial = new THREE.MeshStandardMaterial({ color: 0xe8e2d8, roughness: 0.85 });
  const paperLayers = new THREE.InstancedMesh(paperGeometry, paperMaterial, DECK_COUNT - 1);
  paperLayers.name = 'doudizhu-deck-paper-layers';
  const matrix = new THREE.Matrix4();
  function applyPaperLayerColors(faceId = 'classic') {
    const isVintage = faceId === 'vintage';
    paperMaterial.color.setHex(isVintage ? 0xb5a28c : 0xe8e2d8);
    const oddHex = isVintage ? 0xc2b09a : 0xffffff;
    const evenHex = isVintage ? 0xae9c86 : 0xf5f2ed;
    for (let i = 0; i < DECK_COUNT - 1; i++) {
      paperLayers.setMatrixAt(i, matrix.makeTranslation(0, i * PAPER_THICKNESS, 0));
      paperLayers.setColorAt(i, new THREE.Color(i % 2 ? oddHex : evenHex));
    }
    paperLayers.instanceMatrix.needsUpdate = true;
    if (paperLayers.instanceColor) paperLayers.instanceColor.needsUpdate = true;
  }
  applyPaperLayerColors('classic');
  deck.add(paperLayers);
  const topCard = makeCard(null, false, 1);
  topCard.position.y = (DECK_COUNT - 1) * PAPER_THICKNESS + 0.00025;
  deck.add(topCard);
  const flying = new THREE.Group();
  flying.name = 'doudizhu-dealing-cards';
  root.add(flying);
  const jobs = new Set();
  let generation = 0, phase = 'idle', launched = 0, arrived = 0;
  let counts = [0, 0, 0], bottomCount = 0, history = [];

  function syncDeckStack() {
    const remaining = Math.max(0, DECK_COUNT - launched);
    if (remaining <= 0) {
      deck.visible = false;
      paperLayers.count = 0;
      return;
    }
    deck.visible = true;
    paperLayers.count = Math.max(0, remaining - 1);
    topCard.position.y = (remaining - 1) * PAPER_THICKNESS + 0.00025;
  }

  function tween(duration, update, token) {
    return new Promise(resolve => {
      const start = performance.now();
      const job = { raf: 0, finish: null };
      job.finish = success => {
        cancelAnimationFrame(job.raf);
        jobs.delete(job);
        resolve(success);
      };
      jobs.add(job);
      function step(now) {
        if (token !== generation) { job.finish(false); return; }
        const t = Math.min(1, Math.max(0, (now - start) / duration));
        update?.(t);
        if (update) room.requestRender();
        if (t < 1) job.raf = requestAnimationFrame(step);
        else job.finish(true);
      }
      job.raf = requestAnimationFrame(step);
    });
  }

  function ownTarget(screen) {
    // 让最后一段真正飞到 DOM 新牌的位置，落手时再无缝换成正面手牌。
    const ndc = new THREE.Vector2(screen.x / innerWidth * 2 - 1, 1 - screen.y / innerHeight * 2);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, room.camera);
    const point = new THREE.Vector3();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(tableTop + 0.07));
    if (!ray.ray.intersectPlane(plane, point)) point.copy(world(0, 0.6));
    const quaternion = room.camera.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    const cameraRight = new THREE.Vector3(1, 0, 0).applyQuaternion(room.camera.quaternion);
    const left = point.clone().addScaledVector(cameraRight, -0.073 / 2).project(room.camera);
    const right = point.clone().addScaledVector(cameraRight, 0.073 / 2).project(room.camera);
    const pixelWidth = Math.abs(right.x - left.x) * innerWidth / 2;
    const scale = screen.width / Math.max(1, pixelWidth);
    return { position: point, quaternion, scale };
  }

  async function sendCard(target, token, label, onLaunch) {
    if (token !== generation) return false;
    const card = makeCard(null, false, 1);
    card.name = `doudizhu-flying-${label}`;
    const currentRemaining = Math.max(1, DECK_COUNT - launched);
    const from = deck.position.clone();
    from.y += (currentRemaining - 1) * PAPER_THICKNESS + 0.00035;
    const startQ = deck.quaternion.clone();
    card.position.copy(from);
    card.quaternion.copy(startQ);
    flying.add(card);
    launched++;
    syncDeckStack();
    onLaunch?.();
    const total = DEAL_TIMING.pickup + DEAL_TIMING.flight;
    const complete = await tween(total, t => {
      const ms = t * total;
      const flight = Math.max(0, (ms - DEAL_TIMING.pickup) / DEAL_TIMING.flight);
      const k = easeOut(flight);
      const pickup = Math.min(1, ms / DEAL_TIMING.pickup);
      card.position.lerpVectors(from, target.position, k);
      card.position.y += 0.014 * pickup * (1 - k) + 4 * flight * (1 - flight) * 0.045;
      card.quaternion.slerpQuaternions(startQ, target.quaternion, k);
      // 轻微摆动，收牌时恢复目标朝向，不做夸张的整圈自转。
      card.rotateY(Math.sin(flight * Math.PI) * 0.10);
      card.scale.setScalar(1 + ((target.scale ?? 1) - 1) * k);
    }, token);
    flying.remove(card);
    if (complete) arrived++;
    return complete;
  }

  function reset() {
    generation++;
    for (const job of [...jobs]) job.finish(false);
    flying.clear();
    phase = 'idle';
    counts = [0, 0, 0];
    bottomCount = launched = arrived = 0;
    history = [];
    syncDeckStack();
    room.requestRender();
  }

  async function run({ bottom, hands, prepareSelf, receiveSelf, onLaunch }) {
    if (phase !== 'idle') return false;
    const token = generation;
    phase = 'bottom';
    for (let i = 0; i < 3; i++) {
      const done = await sendCard(getBottomTarget(i), token, `bottom-${i}`, onLaunch);
      if (!done || token !== generation) return false;
      bottomCount++;
      // 保持固定三格，先发出的牌不能因为后续牌加入而横移。
      setBottom(bottom.slice(0, bottomCount), false);
      history.push({ type: 'bottom', index: i });
      if (!await tween(DEAL_TIMING.bottomGap, null, token)) return false;
    }
    phase = 'hands';
    const deliveries = [];
    for (let round = 0; round < 17; round++) {
      for (let seat = 0; seat < 3; seat++) {
        if (token !== generation) return false;
        const count = round + 1;
        let screen = null;
        if (seat === 0) screen = await prepareSelf(count);
        if (token !== generation) return false;
        const target = seat === 0 && screen ? ownTarget(screen) : getHandTarget(seat, count);
        deliveries.push(sendCard(target, token, `hand-${seat}-${count}`, onLaunch).then(done => {
          if (!done || token !== generation) return;
          counts[seat] = count;
          if (seat === 0) receiveSelf(count);
          else setHands(counts);
          history.push({ type: 'hand', seat, count });
        }));
        if (!await tween(DEAL_TIMING.interval, null, token)) return false;
      }
    }
    await Promise.all(deliveries);
    if (token !== generation) return false;
    phase = 'done';
    return true;
  }

  return {
    run, reset,
    setPaperTheme(faceId = 'classic') {
      applyPaperLayerColors(faceId);
      room.requestRender();
    },
    diagnostics: () => ({ phase, counts: counts.slice(), bottomCount, launched, arrived,
      flying: flying.children.length, deckVisible: deck.visible, deckLayers: DECK_COUNT,
      deckHeightMm: DECK_HEIGHT * 1000, roundedPaperLayers: true,
      timing: { ...DEAL_TIMING }, history: history.slice() }),
    dispose() {
      reset();
      paperGeometry.dispose();
      paperMaterial.dispose();
      deck.removeFromParent();
      flying.removeFromParent();
    },
  };
}
