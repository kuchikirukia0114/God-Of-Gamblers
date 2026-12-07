import {
  Quaternion, Raycaster, Vector2, Vector3,
} from '../../vendor/three/three.module.js';
import { createRenderer } from '../original-stage/renderer.mjs';
import { setupEnvironment } from '../original-stage/environment.mjs';
import { createLighting } from '../original-stage/lighting.mjs';
import { createRoom } from '../original-stage/scene-room.mjs';
import { createTable } from '../original-stage/scene-table.mjs';
import { createCardFactory } from '../original-stage/actor-card.mjs';
import { createChipFactory } from '../original-stage/actor-chip.mjs';
import { createProfileFactory } from '../original-stage/actor-profile.mjs';
import { createTextureFactory } from '../original-stage/textures.mjs';
import {
  CARD, CHIP, DEAL, tableHeightFor, BLACKJACK_PLAYER_REGIONS,
} from '../original-stage/layout.mjs';
import { HOLDEM_PHYSICAL } from '../original-stage/holdem-layout.mjs';
import { createAssets } from '../original-core/assets/js/assets.mjs';
import { createTextureService } from '../original-texture/texture.mjs';
import { createTimeline } from '../original-core/timeline/js/timeline.mjs';
import { createRng } from '../original-core/rng/js/rng.mjs';
import { createThemeService } from '../original-core/theme/js/theme.mjs';
import classicGreen from '../original-core/theme/js/themes/classic-green.mjs';

const DESIGN = { w: 1200, h: 700 };

/**
 * 原版场景运行桥。
 *
 * 此文件不重建任何视觉物件，只负责给原版模块补齐它们原先从 kernel
 * 获取的服务，并把 casino2d 的 1200×700 游戏坐标投影到原版桌面。
 */
export async function createOriginalRuntime(container, audio, gameId = 'blackjack') {
  const log = createLog();
  const bus = createBus(log);
  const theme = createThemeService({ log, bus, themes: [classicGreen], initial: classicGreen.id });
  const perf = createFixedHighQualityProfile();
  const rng = createRng(Date.now(), 'casino2d-original-stage');
  const timeline = createTimeline({ log, config: staticConfig() });
  const assets = await createAssets({ log, bus, baseUrl: './assets/' });
  const texture = createTextureService({ log, bus, theme, assets, rng, perf });

  // 以下初始化顺序与原版 stage.mjs 完全一致。
  const rendering = createRenderer({ log, bus, perf, theme, container });
  const tableHeight = tableHeightFor(gameId);
  const { scene, camera, renderer } = rendering;
  const textures = createTextureFactory({ perf });
  const environment = await setupEnvironment({ log, renderer, scene, assets, perf, theme });
  const lighting = createLighting({ log, scene, theme, perf, tableHeight });
  const room = await createRoom({ log, scene, texture, textures, theme, perf, includeBackWall: true });
  const tableModel = await createTable({ log, scene, texture, textures, theme, perf, gameId });
  const cardFactory = createCardFactory({
    scene, texture, textures, theme, timeline, perf, audio, tableHeight,
  });
  const chipFactory = createChipFactory({
    scene, texture, textures, theme, timeline, perf, rng, audio, tableHeight,
  });
  const profileFactory = createProfileFactory({ scene, rendering, gameId });

  // 原版 player 机位是“展示完整桌子”的验收镜头，位置在桌沿外约 1 米，
  // 会看见整根桌脚。正式玩法把眼睛前移到玩家椅子/桌沿处，形成真正坐下
  // 的第一人称视角；场景、桌体和灯光仍完全使用原版内容。
  const baseSeatedView = {
    // 镜头和注视点同步向桌心前移 8cm，保持原俯角。
    position: [0, 1.15, 0.82],
    target: [0, 0.775, -0.14],
    fov: 43,
  };
  // 21 点的专用默认机位也前移 8cm；德州的可选 NPC 观察机位不变。
  const defaultSeatedView = gameId === 'blackjack' ? {
    ...baseSeatedView,
    position: [0, 1.15, 0.76],
    target: [0, 0.775, -0.20],
  } : baseSeatedView;
  const { view: seatedView, seatId: viewSeat } = holdemObserverView(gameId, defaultSeatedView);
  camera.position.set(...seatedView.position);
  camera.fov = seatedView.fov;
  camera.lookAt(...seatedView.target);
  camera.updateProjectionMatrix();

  const headLook = createSeatedHeadLook(camera, rendering.canvas, seatedView, rendering);

  rendering.start();
  rendering.invalidateShadows(250);

  const feltMap = createFeltMappers();
  const cards = createCardBridge(cardFactory, rendering, feltMap.card, audio, camera, tableHeight, renderer);
  const chips = createChipBridge(chipFactory, rendering, feltMap.chip, timeline, audio, tableHeight);

  let activeSkinKey = (() => {
    const s = cardFactory.getCardSkin?.();
    return s ? `${s.face}:${s.back}` : '';
  })();
  const onSettingsChanged = (e) => {
    const look = e?.detail?.generalSettings?.doudizhuLook
      ?? globalThis.window?.Casino2dSettings?.store?.get?.()?.generalSettings?.doudizhuLook;
    if (!look) return;
    cardFactory.setCardSkin?.(look).then((next) => {
      if (next) activeSkinKey = `${next.face}:${next.back}`;
      rendering.invalidateShadows(180);
    }).catch(() => {});
  };
  globalThis.window?.addEventListener?.('casino2d-settings-changed', onSettingsChanged);

  return {
    scene,
    camera,
    renderer,
    canvas: rendering.canvas,
    cards,
    chips,
    profiles: profileFactory,
    environment,
    lighting,
    room,
    tableModel,
    viewSeat,
    setSeatPreview(id) {
      if (!id) return headLook.setView(defaultSeatedView);
      if (gameId === 'holdem') {
        const view = holdemSeatView(id, defaultSeatedView);
        return headLook.setView(view);
      }
      const region = BLACKJACK_PLAYER_REGIONS[id - 1];
      if (region) return headLook.setView({ ...defaultSeatedView,
        position: [region.edge[0] - region.inward[0] * .36, 1.15, region.edge[1] - region.inward[1] * .36],
        target: [0, .79, -.05],
      });
      if (id === 6) return headLook.setView({ ...defaultSeatedView, position: [0, 1.15, -.73], target: [0, .79, .12] });
    },
    requestRender: rendering.invalidateShadows,
    resize: rendering.resize,
    dispose() {
      globalThis.window?.removeEventListener?.('casino2d-settings-changed', onSettingsChanged);
      headLook.dispose();
      cards.dispose();
      profileFactory.dispose();
      chipFactory.dispose();
      cardFactory.dispose();
      tableModel.dispose();
      room.dispose();
      lighting.dispose();
      environment.dispose();
      textures.dispose();
      rendering.dispose();
    },
  };
}

/**
 * 可选验收机位：?viewSeat=1..6 可临时坐到 NPC 座位。
 * 默认始终使用正式玩家机位，保证游玩体验不受调试功能影响。
 */
function holdemObserverView(gameId, fallback) {
  if (gameId !== 'holdem') return { view: fallback, seatId: null };
  let seatId = null;
  try {
    const raw = new URLSearchParams(globalThis.location?.search ?? '').get('viewSeat');
    if (raw !== null && /^[1-6]$/.test(raw)) seatId = Number(raw);
  } catch { /* 非浏览器测试环境使用正式机位 */ }

  return { seatId, view: holdemSeatView(seatId, fallback) };
}

function holdemSeatView(seatId, fallback) {
  const seat = seatId == null ? null : HOLDEM_PHYSICAL.seats[seatId];
  if (!seat) return fallback;

  // 眼睛位于该座桌沿外46cm；目标略高于桌面并偏向桌心，模拟坐姿平视。
  return {
      position: [
        seat.edge.x - seat.inward.x * .46,
        1.15,
        seat.edge.z - seat.inward.z * .46,
      ],
      target: [0, .79, 0],
      fov: 43,
  };
}

/** 固定座位的第一人称视角控制：按住拖动扭头，双击恢复初始视角。 */
function createSeatedHeadLook(camera, canvas, view, rendering) {
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const baseTarget = new Vector3(...view.target);
  const forward = baseTarget.sub(camera.position).normalize();
  let baseYaw = Math.atan2(-forward.x, -forward.z);
  let basePitch = Math.asin(clamp(forward.y, -1, 1));

  let yaw = baseYaw;
  let pitch = basePitch;
  let dragging = false;
  let pointerId = null;
  let lastX = 0;
  let lastY = 0;

  const YAW_LIMIT = Math.PI * .92;
  const MIN_PITCH = -Math.PI * .42;
  const MAX_PITCH = Math.PI * .32;
  const SENSITIVITY = .0032;

  camera.rotation.order = 'YXZ';

  function apply() {
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    rendering.invalidateShadows(34);
  }

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    dragging = true;
    pointerId = event.pointerId;
    lastX = event.clientX;
    lastY = event.clientY;
    canvas.classList.add('is-looking');
    canvas.setPointerCapture?.(pointerId);
    event.preventDefault();
  }

  function onPointerMove(event) {
    if (!dragging || event.pointerId !== pointerId) return;
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    yaw = clamp(yaw - dx * SENSITIVITY, baseYaw - YAW_LIMIT, baseYaw + YAW_LIMIT);
    pitch = clamp(pitch - dy * SENSITIVITY, MIN_PITCH, MAX_PITCH);
    apply();
    event.preventDefault();
  }

  function stopLooking(event) {
    if (event?.pointerId !== undefined && event.pointerId !== pointerId) return;
    dragging = false;
    canvas.classList.remove('is-looking');
    if (pointerId != null) canvas.releasePointerCapture?.(pointerId);
    pointerId = null;
  }

  function recenter(event) {
    event?.preventDefault();
    yaw = baseYaw;
    pitch = basePitch;
    apply();
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', stopLooking);
  canvas.addEventListener('pointercancel', stopLooking);
  canvas.addEventListener('dblclick', recenter);
  apply();

  return {
    setView(next) {
      stopLooking();
      camera.position.set(...next.position);
      camera.fov = next.fov;
      camera.updateProjectionMatrix();
      const direction = new Vector3(...next.target).sub(camera.position).normalize();
      baseYaw = Math.atan2(-direction.x, -direction.z);
      basePitch = Math.asin(clamp(direction.y, -1, 1));
      recenter();
    },
    dispose() {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', stopLooking);
      canvas.removeEventListener('pointercancel', stopLooking);
      canvas.removeEventListener('dblclick', recenter);
    },
  };
}

function createFeltMappers() {
  /**
   * 旧 2D 玩法坐标 → 原版牌桌物理坐标。
   *
   * 扑克与下注筹码不能共用同一条 Y 轴线性映射：旧布局里筹码的 y
   * 比手牌更大，但在真实桌面上筹码应当比手牌更靠桌心。这里分别按
   * 原版丝印的牌框与下注圈锚点做分段映射。
   */
  function worldX(x) {
    return Math.max(-.70, Math.min(.70, ((x - DESIGN.w / 2) / (DESIGN.w / 2)) * .78));
  }

  function mapCard(x, y) {
    // 庄家牌 y≈105 → z=-.285；公共牌 y≈318 → 0；
    // 玩家牌 y≈438/520 → z=.25/.295（原版近端牌框）。
    const worldZ = interpolateAnchors(y, [
      [105, -.285], [186, -.20], [318, 0], [438, .25], [520, .295], [590, .31],
    ]);
    return [worldX(x), worldZ];
  }

  function mapChip(x, y) {
    // 下注区始终位于手牌与桌心之间；21点 y=566 也钳在近端注圈 z=.135。
    const worldZ = interpolateAnchors(y, [
      [105, -.20], [216, -.115], [288, -.05], [350, 0], [452, .135], [566, .135],
    ]);
    return [worldX(x), worldZ];
  }

  return { card: mapCard, chip: mapChip };
}

function interpolateAnchors(value, anchors) {
  if (value <= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i += 1) {
    const [x1, y1] = anchors[i];
    const [x0, y0] = anchors[i - 1];
    if (value <= x1) {
      const t = (value - x0) / (x1 - x0);
      return y0 + (y1 - y0) * t;
    }
  }
  return anchors[anchors.length - 1][1];
}

function createCardBridge(factory, rendering, toFelt, audio, camera, tableHeight, renderer) {
  const live = new Set();
  const decorative = new Set();
  const inspectable = new Set();
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const axisX = new Vector3(1, 0, 0);
  const axisY = new Vector3(0, 1, 0);
  let pointerStart = null;
  let activeInspect = null;
  let inspectToken = 0;
  let deckClickTarget = null;
  // 必须大于实体牌厚度，否则相邻牌的正面仍可能落入同一深度精度区间。
  const STACK_LIFT = CARD.thickness + 0.00025;

  /**
   * 单击任意公共牌：当前已有的所有公共牌在各自槽位原地升高并竖立。
   * 翻牌立3张、转牌立4张、河牌立5张；不移到镜头前，也不修改牌局状态。
   */
  function inspect(clickedCard) {
    if (!clickedCard || !inspectable.has(clickedCard) || !live.has(clickedCard)) return;
    if (activeInspect) {
      // 展示过程中再次点击只延长最终停留，不打断正在进行的竖立/旋转动画。
      activeInspect.extraHold = 900;
      return;
    }

    const token = ++inspectToken;
    const cards = [...inspectable]
      .filter((card) => live.has(card))
      .map((card) => ({
        card,
        hingeOffset: new Vector3(0, 0, CARD.height / 2),
        original: {
          position: card.root.position.clone(),
          quaternion: card.root.quaternion.clone(),
          scale: card.root.scale.clone(),
        },
        standQuaternion: card.root.quaternion.clone()
          .multiply(new Quaternion().setFromAxisAngle(axisX, Math.PI / 2)),
        hinge: null,
        standPosition: null,
      }));
    if (!cards.length) return;
    // 以牌靠近用户的一条短边为铰链：翻起时边缘留在原位，不是整张牌凭空旋转。
    for (const item of cards) {
      item.hinge = item.original.position.clone().add(
        item.hingeOffset.clone().applyQuaternion(item.original.quaternion),
      );
      item.standPosition = item.hinge.clone().sub(
        item.hingeOffset.clone().applyQuaternion(item.standQuaternion),
      );
    }
    activeInspect = { cards, token, holdTimer: null, extraHold: 0 };

    rendering.invalidateShadows(760);
    audio?.play('card.slide', { volume: .42 });

    // 沿边缘翻起的同时轻微上升，使用平滑缓入缓出，不做过冲回弹。
    animateHinge(cards, 0, Math.PI / 2, 380, token, () => {
      if (activeInspect?.token !== token) return;
      activeInspect.holdTimer = setTimeout(() => spinInspect(token), 650);
    }, { fromLift: 0, toLift: .024 });
  }

  function animateHinge(cards, fromAngle, toAngle, duration, token, onComplete, {
    fromLift = 0,
    toLift = 0,
  } = {}) {
    const startedAt = performance.now();
    const rotation = new Quaternion();
    function tick(now) {
      if (!activeInspect || activeInspect.token !== token) return;
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = t < .5 ? 4 * t ** 3 : 1 - ((-2 * t + 2) ** 3) / 2;
      const angle = fromAngle + (toAngle - fromAngle) * eased;
      const lift = fromLift + (toLift - fromLift) * eased;
      rotation.setFromAxisAngle(axisX, angle);
      for (const item of cards) {
        item.card.root.quaternion.copy(item.original.quaternion).multiply(rotation);
        item.card.root.position.copy(item.hinge).sub(
          item.hingeOffset.clone().applyQuaternion(item.card.root.quaternion),
        );
        item.card.root.position.y += lift;
      }
      if (t < 1) requestAnimationFrame(tick);
      else onComplete?.();
    }
    requestAnimationFrame(tick);
  }

  function spinInspect(token) {
    if (!activeInspect || activeInspect.token !== token) return;
    const state = activeInspect;
    const startedAt = performance.now();
    const duration = 1750;
    rendering.invalidateShadows(duration + 80);
    audio?.play('card.slide', { volume: .32 });

    function tick(now) {
      if (!activeInspect || activeInspect.token !== token) return;
      const t = Math.min(1, (now - startedAt) / duration);
      // 缓入缓出，但角度严格走满 2π；不能使用 quaternion.slerp，
      // 因为起点和转满一圈的终点是同一个四元数，会被取最短路径而不旋转。
      const eased = t < .5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
      const angle = eased * Math.PI * 2;
      state.cards.forEach(({ card, standQuaternion }, index) => {
        // 每帧从固定竖立姿态重新计算，再绕世界竖直轴转动；避免四元数累积误差。
        card.root.quaternion.copy(standQuaternion);
        card.root.rotateOnWorldAxis(axisY, angle);
      });
      if (t < 1) {
        requestAnimationFrame(tick);
      } else {
        // 转完后稍停一下，再一起落回桌面。
        const hold = 420 + state.extraHold;
        state.holdTimer = setTimeout(() => restoreInspect(), hold);
      }
    }
    requestAnimationFrame(tick);
  }

  function restoreInspect({ instant = false } = {}) {
    if (!activeInspect) return;
    const state = activeInspect;
    clearTimeout(state.holdTimer);
    const token = ++inspectToken;
    state.token = token;

    const finish = () => {
      if (activeInspect !== state) return;
      for (const { card, original } of state.cards) {
        card.root.position.copy(original.position);
        card.root.quaternion.copy(original.quaternion);
        card.root.scale.copy(original.scale);
      }
      activeInspect = null;
      rendering.invalidateShadows(80);
    };

    if (instant) {
      finish();
      return;
    }

    rendering.invalidateShadows(520);
    // 下降与倒牌同步进行：牌越接近桌面，姿态也越接近平躺。
    animateHinge(state.cards, Math.PI / 2, 0, 440, token, finish, {
      fromLift: .024,
      toLift: 0,
    });
  }

  function tweenTransform(object, {
    position, quaternion, scale, duration, token, onComplete,
  }) {
    const fromPosition = object.position.clone();
    const fromQuaternion = object.quaternion.clone();
    const fromScale = object.scale.clone();
    const startedAt = performance.now();

    function tick(now) {
      if (token !== inspectToken) return;
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = t < .5 ? 4 * t ** 3 : 1 - ((-2 * t + 2) ** 3) / 2;
      object.position.lerpVectors(fromPosition, position, eased);
      object.quaternion.slerpQuaternions(fromQuaternion, quaternion, eased);
      object.scale.lerpVectors(fromScale, scale, eased);
      if (t < 1) requestAnimationFrame(tick);
      else onComplete?.();
    }
    requestAnimationFrame(tick);
  }

  function pickInspectable(event) {
    if (!inspectable.size) return null;
    const rect = rendering.canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    camera.updateMatrixWorld(true);
    raycaster.setFromCamera(pointer, camera);
    const roots = [...inspectable].filter((card) => live.has(card)).map((card) => card.root);
    const hit = raycaster.intersectObjects(roots, true)[0];
    if (!hit) return null;
    return [...inspectable].find((card) => {
      let object = hit.object;
      while (object) {
        if (object === card.root) return true;
        object = object.parent;
      }
      return false;
    }) ?? null;
  }

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    pointerStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function onPointerUp(event) {
    if (!pointerStart || event.pointerId !== pointerStart.id) return;
    const moved = Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y);
    pointerStart = null;
    // 大于 6px 视为扭头拖动，不触发查看牌。
    if (moved > 6) return;
    // 牌堆点击优先于公共牌检视：牌堆位于荷官区，不会与手牌重叠。
    if (deckClickTarget?.hitTest(event)) {
      deckClickTarget.onClick();
      return;
    }
    const card = pickInspectable(event);
    if (card) inspect(card);
  }

  function onPointerCancel() {
    pointerStart = null;
  }

  rendering.canvas.addEventListener('pointerdown', onPointerDown);
  rendering.canvas.addEventListener('pointerup', onPointerUp);
  rendering.canvas.addEventListener('pointercancel', onPointerCancel);

  /**
   * 只对同一手牌区域内的牌递增层级，不用全桌统一序号。
   * 这样玩家手牌稳定压住前一张，同时不会让后发的公共牌整组悬高。
   */
  function nextStackIndex(x, y) {
    let highest = -1;
    for (const card of live) {
      if (Math.abs(card.x - x) <= 115 && Math.abs(card.y - y) <= 90) {
        highest = Math.max(highest, card.stackIndex ?? 0);
      }
    }
    return highest + 1;
  }

  const cardPoint = (x, y, world) => {
    if (Array.isArray(world)) return world;
    if (world) return [world.x, world.z];
    return toFelt(x, y);
  };

  async function create({ id, x, y, world, faceUp = true, concealed = false, rot = 0, stackIndex: fixedStackIndex }) {
    const stackIndex = fixedStackIndex ?? nextStackIndex(x, y);
    const card = await factory.place({
      id, at: cardPoint(x, y, world), lift: stackIndex * STACK_LIFT,
      yaw: -rot * Math.PI / 180, faceUp, concealed,
    });
    decorate(card, { id, x, y, faceUp: concealed ? false : faceUp, concealed, stackIndex });
    live.add(card);
    rendering.invalidateShadows(80);
    return card;
  }

  /**
   * 创建不参与牌局状态的常驻背面牌堆。它不会被 clear() 清掉，
   * 可作为牌靴或后续洗牌动画的视觉实体。返回对象可整体移动并逐张抽顶牌。
   */
  async function createDeck({ world, count = 52, rot = 0 } = {}) {
    const home = cardPoint(600, 120, world);
    const deckCards = [];
    const step = CARD.thickness + .00008;
    let deckYaw = -rot * Math.PI / 180;
    for (let index = 0; index < count; index += 1) {
      // eslint-disable-next-line no-await-in-loop -- 逐张创建以保持对象池与贴图状态稳定
      const card = await factory.place({
        id: 'SA',
        at: [
          home[0] + Math.sin(index * 1.73) * .00045,
          home[1] + Math.cos(index * 1.31) * .00035,
        ],
        lift: index * step,
        yaw: deckYaw + Math.sin(index * .91) * .004,
        faceUp: false,
        concealed: true,
      });
      // 静止牌靴仍保留完整厚度和材质，但不让 52 张重叠牌逐张进入动态阴影 pass。
      // 真正发出的牌由对象池 acquire() 自动恢复真实阴影。
      factory.setShadow(card, false);
      decorative.add(card);
      deckCards.push(card);
    }
    // 顶牌保留真实阴影，肉眼仍能看到整叠牌的接触感；其余 51 张不重复投射重叠阴影。
    factory.setShadow(deckCards.at(-1), true);
    rendering.invalidateShadows(120);
    let center = { x: home[0], z: home[1] };

    async function moveTo(worldTarget, { lift = 0, duration = 420 } = {}) {
      const [tx, tz] = cardPoint(600, 120, worldTarget);
      const dx = tx - center.x;
      const dz = tz - center.z;
      const moves = deckCards.map((card, index) => {
        const targetY = tableHeight + CARD.thickness / 2 + lift + index * step;
        const state = {
          x: card.root.position.x,
          y: card.root.position.y,
          z: card.root.position.z,
        };
        return timelineTweenPromise(state, {
          x: card.root.position.x + dx,
          y: targetY,
          z: card.root.position.z + dz,
        }, duration, (next) => card.root.position.set(next.x, next.y, next.z));
      });
      rendering.invalidateShadows(duration + 80);
      await Promise.all(moves);
      center = { x: tx, z: tz };
    }

    /** 整叠牌原地转向；平时/发牌为纵向，只有洗牌期间横向。 */
    async function rotateTo(rot, { duration = 260 } = {}) {
      const targetYaw = -rot * Math.PI / 180;
      rendering.invalidateShadows(duration + 80);
      await Promise.all(deckCards.map((card, index) => flyCard(card, {
        x: card.root.position.x,
        z: card.root.position.z,
        y: card.root.position.y,
        pitch: 0,
        roll: 0,
        yaw: targetYaw + Math.sin(index * .91) * .004,
        duration,
      })));
      deckYaw = targetYaw;
    }

    function takeTop() {
      const card = deckCards.pop();
      if (!card) return null;
      const source = {
        world: { x: card.root.position.x, z: card.root.position.z },
        y: card.root.position.y,
        yaw: card.root.rotation.y,
      };
      // 被抽走后由下一张顶牌接管整叠牌的阴影。
      factory.setShadow(deckCards.at(-1), true);
      decorative.delete(card);
      factory.remove(card);
      rendering.invalidateShadows(40);
      return source;
    }

    /**
     * 把一张已发出的牌直接收回可视牌堆顶部，不销毁或重建 Mesh。
     * 调用前应先翻到背面；完成后该牌脱离牌局 live 集合，成为常驻牌堆成员。
     */
    async function collect(card, { duration = 320 } = {}) {
      if (!card) return;
      if (activeInspect?.cards.some((item) => item.card === card)) restoreInspect({ instant: true });
      inspectable.delete(card);
      live.delete(card);
      const index = deckCards.length;
      await flyCard(card, {
        x: center.x + Math.sin(index * 1.73) * .00045,
        z: center.z + Math.cos(index * 1.31) * .00035,
        y: restY(index),
        pitch: 0,
        roll: 0,
        yaw: deckYaw + Math.sin(index * .91) * .004,
        duration,
      });
      // 旧顶牌关闭、刚收回的牌成为唯一投影顶牌。
      factory.setShadow(deckCards.at(-1), false);
      factory.setShadow(card, true);
      decorative.add(card);
      deckCards.push(card);
    }

    function hitTest(event) {
      if (!deckCards.length) return false;
      const rect = rendering.canvas.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      camera.updateMatrixWorld(true);
      raycaster.setFromCamera(pointer, camera);
      return Boolean(raycaster.intersectObjects(deckCards.map((card) => card.root), true)[0]);
    }

    /** 注册点击回调；同一时间只允许一副可点击牌堆。 */
    function onClick(handler) {
      deckClickTarget = handler
        ? { hitTest, onClick: handler }
        : (deckClickTarget?.hitTest === hitTest ? null : deckClickTarget);
    }

    /** 洗牌展开时临时恢复逐张阴影；收拢后只保留顶牌阴影。 */
    function setExpandedShadows(enabled) {
      if (enabled) {
        for (const card of deckCards) factory.setShadow(card, true);
      } else {
        for (const card of deckCards) factory.setShadow(card, false);
        factory.setShadow(deckCards.at(-1), true);
      }
      rendering.invalidateShadows(80);
    }

    /** 单张牌飞到指定位置与姿态；洗牌各阶段共用。 */
    function flyCard(card, { x, z, y, pitch = 0, roll = 0, yaw = card.root.rotation.y, duration = 200 }) {
      // 按需渲染模式下必须逐段续期，否则较长的洗牌会在中途休眠，
      // 画面停住、动画其实还在跑，看起来就是“卡住后突然洗好”。
      rendering.invalidateShadows(duration + 120);
      const state = {
        x: card.root.position.x,
        y: card.root.position.y,
        z: card.root.position.z,
        pitch: card.pitch.rotation.x,
        roll: card.root.rotation.z,
        yaw: card.root.rotation.y,
      };
      return timelineTweenPromise(state, { x, y, z, pitch, roll, yaw }, duration, (next) => {
        card.root.position.set(next.x, next.y, next.z);
        card.pitch.rotation.x = next.pitch;
        card.root.rotation.z = next.roll;
        card.root.rotation.y = next.yaw;
      });
    }

    function restY(index) {
      return tableHeight + CARD.thickness / 2 + index * step;
    }

    /** 洗牌各阶段之间的短暂停顿，让每个动作都能被看清。 */
    function pause(ms) {
      // 停顿期间同样要保持渲染唤醒，否则休眠后画面会静止在停顿那一帧。
      rendering.invalidateShadows(ms + 120);
      return new Promise((resolve) => { setTimeout(resolve, ms); });
    }

    /** 真实赌场洗牌：分堆、交错、桥式回弹、切牌、收拢。 */
    async function shuffle({ spread = .085, onPhase } = {}) {
      if (deckCards.length < 4) return;
      const total = deckCards.length;
      const half = Math.ceil(total / 2);
      // 真正从整叠中间切开；移动时左右两边都从 level 0 重新堆起，
      // 因此 52 张会显示为严格等高的 26 / 26，而不会保留原整叠的上下高度。
      const left = deckCards.slice(0, half);
      const right = deckCards.slice(half);
      if (Math.abs(left.length - right.length) > 1) {
        throw new Error(`洗牌分堆数量异常：左 ${left.length} / 右 ${right.length}`);
      }

      onPhase?.('split');
      await Promise.all([
        ...left.map((card, index) => flyCard(card, {
          x: center.x - spread, z: center.z, y: restY(index) + .025, roll: .12, duration: 320,
        })),
        ...right.map((card, index) => flyCard(card, {
          x: center.x + spread, z: center.z, y: restY(index) + .025, roll: -.12, duration: 320,
        })),
      ]);

      onPhase?.('riffle');
      const merged = [];
      let li = 0;
      let ri = 0;
      // 严格左右各一张交错，不允许随机出现同一侧连续两张。
      while (li < left.length || ri < right.length) {
        // 交错阶段是整套洗牌里最长的一段，逐张续期渲染窗口最保险。
        rendering.invalidateShadows(260);
        const fromLeft = ri >= right.length || (li < left.length && merged.length % 2 === 0);
        const card = fromLeft ? left[li++] : right[ri++];
        const index = merged.length;
        merged.push(card);
        const progress = index / Math.max(1, total - 1);
        // eslint-disable-next-line no-await-in-loop -- 逐张落下才有交错洗牌的层次
        await flyCard(card, {
          x: center.x + (fromLeft ? -.004 : .004) + (Math.random() - .5) * .002,
          z: center.z + (Math.random() - .5) * .002,
          y: restY(index) + .004,
          duration: 120 - 66 * progress,
        });
      }

      await pause(180);
      onPhase?.('bridge');
      // 紧凑桥形：宽度只略大于一张牌的长边，避免旧版 20cm 大弧像扇形摊牌。
      // 使用抛物线让中央圆润抬高、两端自然落低。
      const bridgeWidth = .12;
      const bridgeHeight = .045;
      const bridgeBaseY = tableHeight + CARD.thickness / 2 + .009;
      await Promise.all(merged.map((card, index) => {
        const t = total <= 1 ? 0 : index / (total - 1);
        const arc = 4 * t * (1 - t);
        const tangentRoll = (1 - 2 * t) * .44;
        return flyCard(card, {
          x: center.x + (t - .5) * bridgeWidth,
          z: center.z + arc * .008,
          y: bridgeBaseY + arc * bridgeHeight + index * .00005,
          roll: tangentRoll,
          duration: 440,
        });
      }));
      // HTMLAudioElement 从 play() 到真正出声通常有几十毫秒启动延迟。
      // 在桥式回弹前预发音效提示，但保持桥形展示总停顿仍为 360ms。
      await pause(270);
      onPhase?.('bridgeReleaseCue');
      await pause(90);

      onPhase?.('bridgeRelease');
      // 先在桥形原位回弹落平：中央最先释放，再向两端传播。
      // 此阶段不横向收拢，避免牌一边塌桥一边互相穿插。
      await Promise.all(merged.map((card, index) => {
        const t = total <= 1 ? 0 : index / (total - 1);
        const x = center.x + (t - .5) * bridgeWidth;
        const delay = Math.abs(t - .5) * 360;
        return pause(delay).then(() => flyCard(card, {
          x,
          z: center.z,
          y: bridgeBaseY + index * .00005,
          roll: 0,
          duration: 190,
        }));
      }));
      await pause(120);

      // 桥已经完全塌平后，再把横向牌列平稳收成中央一摞。
      await Promise.all(merged.map((card, index) => flyCard(card, {
        x: center.x + (Math.random() - .5) * .0008,
        z: center.z + (Math.random() - .5) * .0006,
        y: restY(index),
        roll: 0,
        duration: 300,
      })));
      await pause(220);

      const cutSound = onPhase?.('cut');
      const working = [...merged];
      let cutRound = 0;
      const cutStartedAt = performance.now();

      // 每轮都从真正的底部随机抽取 10～20 张，统一移到右侧后放到顶部。
      // 有音效时持续到 ended；静音或音频未解锁时固定执行五轮。
      do {
        const maxPacket = Math.min(20, working.length - 1);
        const minPacket = Math.min(10, maxPacket);
        const packetSize = Math.min(
          working.length - 1,
          minPacket + Math.floor(Math.random() * (maxPacket - minPacket + 1)),
        );
        const packet = working.splice(0, packetSize);

        // 1）底部小叠始终向右侧抽出并抬起，不再左右交替。
        // eslint-disable-next-line no-await-in-loop -- 每轮切牌必须完整完成后再抽下一叠
        await Promise.all(packet.map((card, index) => flyCard(card, {
          x: center.x + spread * 1.35,
          z: center.z + .012,
          y: restY(index) + .045,
          roll: -.06,
          duration: 170,
        })));

        // 2）剩余牌堆下移补齐底部空位，同时小叠移回中央上方。
        // eslint-disable-next-line no-await-in-loop -- 保持抽底与补位同步
        await Promise.all([
          ...working.map((card, index) => flyCard(card, {
            x: center.x, z: center.z, y: restY(index), duration: 125,
          })),
          ...packet.map((card, index) => flyCard(card, {
            x: center.x,
            z: center.z,
            y: restY(working.length + index) + .025,
            roll: 0,
            duration: 145,
          })),
        ]);

        // 3）小叠落到顶部，实体顺序同步改变。
        // eslint-disable-next-line no-await-in-loop -- 小叠逐轮落稳
        await Promise.all(packet.map((card, index) => flyCard(card, {
          x: center.x,
          z: center.z,
          y: restY(working.length + index),
          duration: 95,
        })));
        working.push(...packet);
        cutRound += 1;
      } while (
        (!cutSound && cutRound < 5)
        || (cutSound && !cutSound.ended && performance.now() - cutStartedAt < 8000)
      );

      // 最后统一对齐牌边，消除连续抽底留下的轻微偏差。
      await Promise.all(working.map((card, index) => flyCard(card, {
        x: center.x + (Math.random() - .5) * .0009,
        z: center.z + (Math.random() - .5) * .0007,
        y: restY(index),
        roll: 0,
        duration: 240,
      })));

      deckCards.length = 0;
      deckCards.push(...working);
      rendering.invalidateShadows(200);
    }

    function destroy() {
      if (deckClickTarget?.hitTest === hitTest) deckClickTarget = null;
      for (const card of deckCards) {
        decorative.delete(card);
        factory.remove(card);
      }
      deckCards.length = 0;
      rendering.invalidateShadows(60);
    }

    return {
      moveTo,
      rotateTo,
      takeTop,
      collect,
      shuffle,
      setExpandedShadows,
      onClick,
      destroy,
      get count() { return deckCards.length; },
      get world() { return { ...center }; },
      get topY() { return deckCards.at(-1)?.root.position.y ?? tableHeight + CARD.thickness / 2; },
    };
  }

  async function deal({ id, from, fromWorld, fromWorldY, fromWorldYaw, to, world, faceUp = true, concealed = false, rot = 0, delay = 0, stackIndex: fixedStackIndex }) {
    const before = new Set(factory.cards());
    const stackIndex = fixedStackIndex ?? nextStackIndex(to.x, to.y);
    // 必须覆盖“取顶牌 + 飞行 + 翻面”的完整时长。旧代码漏算 145ms 取牌阶段，
    // 导致翻面最后约 65ms 时间轴仍在走、渲染循环却已休眠，最终姿态会突然跳变。
    const flipDuration = faceUp && !concealed ? DEAL.flipDuration : 0;
    rendering.invalidateShadows(delay + DEAL.pickupDuration + DEAL.flyDuration + flipDuration + 80);
    await factory.deal({
      id,
      // 玩法可指定稳定的3D发牌点；未指定时继续兼容原有屏幕坐标映射。
      from: fromWorld ? cardPoint(0, 0, fromWorld) : toFelt(from.x, from.y),
      fromY: fromWorldY,
      fromYaw: fromWorldYaw,
      at: cardPoint(to.x, to.y, world),
      lift: stackIndex * STACK_LIFT,
      yaw: -rot * Math.PI / 180,
      faceUp, concealed,
      delay,
    });
    const card = factory.cards().find((item) => !before.has(item));
    if (!card) throw new Error(`原版扑克工厂没有返回新牌：${id}`);
    decorate(card, { id, x: to.x, y: to.y, faceUp: concealed ? false : faceUp, concealed, stackIndex });
    live.add(card);
    return card;
  }

  function decorate(card, state) {
    Object.assign(card, state);
    // 兼容现有玩法保存的句柄字段；实际渲染仍完全由原版 Object3D 完成。
    card.el = card.root;
  }

  function setInspectable(card, on = true) {
    if (!card || !live.has(card)) return;
    inspectable[on ? 'add' : 'delete'](card);
    if (!on && activeInspect?.cards.some((item) => item.card === card)) {
      restoreInspect({ instant: true });
    }
  }

  function moveTo(card, x, y, { rot, dur = 260, world, stackIndex } = {}) {
    if (activeInspect?.cards.some((item) => item.card === card)) restoreInspect({ instant: true });
    const [tx, tz] = cardPoint(x, y, world);
    const ty = stackIndex == null
      ? card.root.position.y
      : tableHeight + CARD.thickness / 2 + stackIndex * STACK_LIFT;
    const state = { x: card.root.position.x, y: card.root.position.y, z: card.root.position.z };
    rendering.invalidateShadows(dur + 40);
    const movement = timelineTweenPromise(state, { x: tx, y: ty, z: tz }, dur, (v) => {
      card.root.position.x = v.x;
      card.root.position.y = v.y;
      card.root.position.z = v.z;
      if (rot != null) card.root.rotation.y = -rot * Math.PI / 180;
    });
    card.x = x;
    card.y = y;
    return movement;
  }

  async function flip(card, faceUp = true) {
    if (card.concealed) {
      card.faceUp = false;
      card.pitch.rotation.x = 0;
      card.flip.rotation.z = Math.PI;
      return;
    }
    rendering.invalidateShadows(DEAL.flipDuration + 60);
    await factory.flip(card, faceUp);
    card.faceUp = faceUp;
  }

  /**
   * 公开一张发牌时使用双面牌背材质的隐藏牌。
   * 必须先恢复其真实正面材质，再播放标准翻牌动画；直接修改 concealed 后 flip
   * 只会翻出另一张牌背。
   */
  async function reveal(card) {
    if (card.concealed) {
      await factory.reveal(card);
      card.concealed = false;
    }
    rendering.invalidateShadows(DEAL.flipDuration + 60);
    await factory.flip(card, true);
    card.faceUp = true;
  }

  async function setId(card, id) {
    // 当前两个玩法不会在牌已生成后换 id；保留明确错误，避免静默显示错牌。
    if (card.id !== id) throw new Error('原版扑克演员不支持在场换牌面，请重新创建该牌');
  }

  function remove(card) {
    if (activeInspect?.cards.some((item) => item.card === card)) restoreInspect({ instant: true });
    inspectable.delete(card);
    live.delete(card);
    factory.remove(card);
    rendering.invalidateShadows(40);
  }

  function clear() {
    if (activeInspect) restoreInspect({ instant: true });
    inspectable.clear();
    const n = live.size;
    for (const card of [...live]) factory.remove(card);
    live.clear();
    rendering.invalidateShadows(60);
    return n;
  }

  // 小型本地补间只用于“已有牌重新居中”，发牌与翻牌仍使用原版 timeline。
  function timelineTween(state, target, duration, apply) {
    const start = performance.now();
    const keys = Object.keys(target);
    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const e = 1 - (1 - t) ** 3;
      const value = {};
      for (const key of keys) {
        value[key] = state[key] + (target[key] - state[key]) * e;
      }
      apply(value);
      if (t < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  /** Promise 版本本地补间，供整叠牌移动等待完成后再开始发牌。 */
  function timelineTweenPromise(state, target, duration, apply) {
    return new Promise((resolve) => {
      const start = performance.now();
      const keys = Object.keys(target);
      function tick(now) {
        const t = Math.min(1, (now - start) / duration);
        const e = 1 - (1 - t) ** 3;
        const value = {};
        for (const key of keys) value[key] = state[key] + (target[key] - state[key]) * e;
        apply(value);
        if (t < 1) requestAnimationFrame(tick);
        else resolve();
      }
      requestAnimationFrame(tick);
    });
  }

  return {
    create, createDeck, deal, moveTo, flip, reveal, setId, setInspectable, inspect,
    setCardSkin: async (rawSkin) => {
      const next = await factory.setCardSkin?.(rawSkin);
      rendering.invalidateShadows(180);
      return next;
    },
    getCardSkin: () => factory.getCardSkin?.() ?? null,
    /**
     * 浏览器空闲时分批准备牌面材质并主动上传纹理，避免首次翻牌才触发 CanvasTexture 上传。
     * 不创建牌、不改变牌序，也不会阻塞调用方流程。
     */
    async prepareFaces(ids = []) {
      for (const id of [...new Set(ids)]) {
        // eslint-disable-next-line no-await-in-loop -- 刻意分帧，避免把预热本身变成主线程尖峰
        await new Promise((resolve) => {
          if (globalThis.requestIdleCallback) requestIdleCallback(resolve, { timeout: 180 });
          else setTimeout(resolve, 16);
        });
        try {
          // eslint-disable-next-line no-await-in-loop -- 材质与 GPU 上传逐张完成
          const material = await factory.prepareFace(id);
          renderer.initTexture?.(material.map);
        } catch {
          // 预热失败不影响正式发牌；正式路径仍会按原逻辑创建材质。
        }
      }
    },
    remove, clear, cards: () => [...live], get count() { return live.size; },
    dispose() {
      if (activeInspect) restoreInspect({ instant: true });
      inspectable.clear();
      for (const card of decorative) factory.remove(card);
      decorative.clear();
      rendering.canvas.removeEventListener('pointerdown', onPointerDown);
      rendering.canvas.removeEventListener('pointerup', onPointerUp);
      rendering.canvas.removeEventListener('pointercancel', onPointerCancel);
    },
  };
}

function createChipBridge(factory, rendering, toFelt, timeline, audio, tableHeight) {
  const live = new Set();
  const DENOMS = [1000, 500, 100, 25, 5, 1];
  const MAX_STACK_HEIGHT = 20;
  let generation = 0;
  const chipPoint = (x, y, world) => {
    if (Array.isArray(world)) return world;
    if (world) return [world.x, world.z];
    return toFelt(x, y);
  };

  async function place({ value, x, y, world, level = 0, rotation, jitter }) {
    const version = generation;
    const chip = await factory.place({ value, at: chipPoint(x, y, world), level, rotation, jitter });
    if (version !== generation) { factory.remove(chip); return null; }
    chip.el = chip.mesh;
    chip.x = x;
    chip.y = y;
    chip.level = level;
    live.add(chip);
    rendering.invalidateShadows(60);
    return chip;
  }

  async function stack({ value, count, x, y, world, animate = true, baseLevel = 0, fromAbove = false }) {
    const version = generation;
    const at = chipPoint(x, y, world);
    // 筹码从对应玩家一侧进入桌面，而不是在目标点上方凭空生成。
    const from = fromAbove ? at : toFelt(x, y >= 350 ? 660 : 40);
    const items = [];
    rendering.invalidateShadows(animate ? count * 165 + 100 : 50);

    if (animate) audio?.play('chip.handle', { volume: .35 });

    for (let level = 0; level < count; level += 1) {
      const absoluteLevel = baseLevel + level;
      const tower = Math.floor(absoluteLevel / MAX_STACK_HEIGHT);
      const stackLevel = absoluteLevel % MAX_STACK_HEIGHT;
      // 满 20 枚后在旁边起新摞；左右交替展开，避免一直向一个方向延伸。
      const side = tower === 0 ? 0 : (tower % 2 ? 1 : -1) * Math.ceil(tower / 2);
      const towerAt = [at[0] + side * .047, at[1] + Math.abs(side) % 2 * .008];
      // eslint-disable-next-line no-await-in-loop -- 必须逐枚落下才能形成堆叠节奏
      const chip = await factory.place({ value, at: towerAt, level: stackLevel, jitter: .0018 });
      if (version !== generation) {
        factory.remove(chip);
        break;
      }
      chip.el = chip.mesh;
      chip.x = x;
      chip.y = y;
      chip.level = stackLevel;
      live.add(chip);
      items.push(chip);

      if (animate) {
        const target = chip.mesh.position.clone();
        const state = { t: 0 };
        chip.mesh.position.set(
          from[0], target.y + (fromAbove ? .14 + Math.min(level, 6) * .006 : .045), from[1],
        );
        // 只有落到空桌面的第一枚使用 lay；其余落在已有筹码上，必须使用堆叠音效。
        audio?.play(absoluteLevel === 0 ? 'chip.lay' : 'chip.stack', {
          volume: absoluteLevel === 0 ? .42 : .34,
        });
        // eslint-disable-next-line no-await-in-loop -- 每枚相隔一点才有“哗啦啦堆高”的感觉
        await timeline.tween({
          target: state,
          to: { t: 1 },
          duration: 135,
          ease: 'outCubic',
          onUpdate: () => {
            const t = state.t;
            chip.mesh.position.x = from[0] + (target.x - from[0]) * t;
            chip.mesh.position.z = from[1] + (target.z - from[1]) * t;
            chip.mesh.position.y = fromAbove
              ? target.y + (1 - t) * (.14 + Math.min(level, 6) * .006)
              : target.y + Math.sin(t * Math.PI) * .026 + (1 - t) * .012;
          },
        });
        if (level > 0 && level % 4 === 0) audio?.play('chip.collide', { volume: .3 });
      }
    }

    return items;
  }

  function split(amount) {
    const grouped = [];
    let rest = amount;
    for (const value of DENOMS) {
      const count = Math.floor(rest / value);
      if (count) {
        grouped.push({ value, count });
        rest -= value * count;
      }
    }
    return grouped;
  }

  /** 点击一个面额就只添加一枚该面额筹码。 */
  async function add({ value, x, y, animate = true }) {
    const level = live.size;
    const items = await stack({ value, count: 1, x, y, animate, baseLevel: level });
    return items[0] ?? null;
  }

  async function bet({ amount, x, y, world, animate = true, clustered = false }) {
    const groups = split(amount);
    const out = [];
    const spread = 35;
    const startX = x - (groups.length - 1) * spread / 2;
    const clusterOffsets = [
      [0, 0], [.034, .014], [-.030, .020], [.018, -.031], [-.026, -.026],
      [.058, -.012], [-.056, -.008],
    ];
    const results = await Promise.all(groups.map((group, i) => {
      const worldAt = world ? chipPoint(x, y, world) : null;
      if (worldAt) {
        if (clustered) {
          const offset = clusterOffsets[i % clusterOffsets.length];
          worldAt[0] += offset[0];
          worldAt[1] += offset[1];
        } else {
          worldAt[0] += (i - (groups.length - 1) / 2) * .045;
        }
      }
      return stack({
        ...group,
        x: clustered ? x + clusterOffsets[i % clusterOffsets.length][0] * 700 : startX + i * spread,
        y: clustered ? y + clusterOffsets[i % clusterOffsets.length][1] * 700 : y + (i % 2) * 9,
        world: worldAt,
        animate,
      });
    }));
    results.forEach((list) => out.push(...list));
    return out;
  }

  /** 把已有筹码移动到指定物理位置与叠层；用于下注筹码原样收进公池。 */
  function moveTo(chip, { world, level = 0, duration = 420, rotation } = {}) {
    const [tx, tz] = chipPoint(chip.x, chip.y, world);
    const targetY = tableHeight + CHIP.thickness / 2 + level * CHIP.stackStep;
    const from = chip.mesh.position.clone();
    const fromRotation = chip.mesh.rotation.y;
    // 指定朝向时走最短角度；普通筹码仍保留原来的轻微滚动效果。
    const rotationDelta = Number.isFinite(rotation)
      ? Math.atan2(Math.sin(rotation - fromRotation), Math.cos(rotation - fromRotation))
      : 0;
    const state = { t: 0 };
    rendering.invalidateShadows(duration + 80);
    return timeline.tween({
      target: state,
      to: { t: 1 },
      duration,
      ease: 'outCubic',
      onUpdate: () => {
        const t = state.t;
        chip.mesh.position.x = from.x + (tx - from.x) * t;
        chip.mesh.position.z = from.z + (tz - from.z) * t;
        chip.mesh.position.y = from.y + (targetY - from.y) * t + Math.sin(t * Math.PI) * .045;
        chip.mesh.rotation.y = Number.isFinite(rotation)
          ? fromRotation + rotationDelta * t
          : fromRotation + t * Math.PI * .55;
      },
    }).then(() => {
      chip.mesh.position.set(tx, targetY, tz);
      if (Number.isFinite(rotation)) chip.mesh.rotation.y = rotation;
      chip.level = level;
      return chip;
    });
  }

  async function pushTo(items, x, y) {
    const [tx, tz] = toFelt(x, y);
    rendering.invalidateShadows(520);
    audio?.play('chip.handle', { volume: .68 });
    await Promise.all(items.map((chip, index) => {
      const from = chip.mesh.position.clone();
      const state = { t: 0 };
      return timeline.tween({
        target: state, to: { t: 1 }, duration: 420 + Math.min(index, 8) * 12, ease: 'outCubic',
        onUpdate: () => {
          const t = state.t;
          chip.mesh.position.x = from.x + (tx - from.x) * t;
          chip.mesh.position.z = from.z + (tz - from.z) * t;
          chip.mesh.position.y = from.y + Math.sin(t * Math.PI) * .045;
          chip.mesh.rotation.y += .045;
        },
      });
    }));
    audio?.play('chip.collide', { volume: .62 });
  }

  /**
   * 兑换时从堆顶开始逐枚上浮消失。
   *
   * 启动间隔由慢到快，每枚自身也使用加速上升；不再旋转或缩放 Mesh，
   * 避免整摞同时变形时产生橡皮般的扭曲感。
   */
  async function vanish(items, { duration = 360, lift = .12 } = {}) {
    if (!items.length) return;
    const ordered = [...items].sort((a, b) => b.mesh.position.y - a.mesh.position.y);
    const delays = [];
    let elapsed = 0;
    for (let index = 0; index < ordered.length; index += 1) {
      delays.push(elapsed);
      const progress = ordered.length <= 1 ? 1 : index / (ordered.length - 1);
      // 第一枚到第二枚约隔 86ms，随后逐渐加速，末段约隔 24ms。
      elapsed += 86 - 62 * progress;
    }
    const totalDuration = elapsed + duration;
    rendering.invalidateShadows(totalDuration + 80);
    audio?.play('chip.handle', { volume: .55 });
    await Promise.all(ordered.map(async (chip, index) => {
      if (delays[index] > 0) await timeline.wait(delays[index]);
      const fromY = chip.mesh.position.y;
      const state = { t: 0 };
      await timeline.tween({
        target: state,
        to: { t: 1 },
        duration,
        ease: 'inCubic',
        onUpdate: () => {
          chip.mesh.position.y = fromY + lift * state.t;
        },
      });
      remove(chip);
    }));
    audio?.play('chip.collide', { volume: .38 });
  }

  function remove(chip) {
    live.delete(chip);
    factory.remove(chip);
  }

  function clear() {
    generation += 1;
    const n = live.size;
    for (const chip of [...live]) factory.remove(chip);
    live.clear();
    rendering.invalidateShadows(60);
    return n;
  }

  return { place, stack, add, bet, split, moveTo, pushTo, vanish, remove, clear, chips: () => [...live], get count() { return live.size; } };
}

function createFixedHighQualityProfile() {
  const listeners = new Set();
  const profile = {
    tier: 'high', shadow: true, shadowMapSize: 512, postfx: false, dust: false,
    // 牌桌以 CSS 设计坐标显示，内部绘制缓冲无需按高分屏 DPR 成倍扩张。
    // 0.9× + MSAA 在牌面可读性和 GPU 像素填充成本之间更均衡；相比
    // 旧 1.25× 缓冲少约 48% 像素，集显进入牌桌视野时不会被压到 20 FPS。
    antialias: true, pixelRatioCap: Math.min(0.9, devicePixelRatio || 1),
    anisotropy: 4, maxLights: 3, reducedMotion: false,
  };
  return {
    tier: 'high', profile, fps: () => 60, startMonitor() {}, stopMonitor() {},
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

function staticConfig() {
  return { get(key) { return key === 'ui.animSpeed' ? 1 : undefined; }, onChange() { return () => {}; } };
}

function createBus(log) {
  const listeners = new Map();
  return {
    on(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); return () => listeners.get(type)?.delete(fn); },
    emit(type, payload) { for (const fn of listeners.get(type) ?? []) { try { fn(payload, type); } catch (err) { log.error(type, err); } } },
  };
}

function createLog() {
  const make = (scope = 'original') => ({
    debug: (...args) => console.debug(`[${scope}]`, ...args),
    info: (...args) => console.info(`[${scope}]`, ...args),
    warn: (...args) => console.warn(`[${scope}]`, ...args),
    error: (...args) => console.error(`[${scope}]`, ...args),
    scope: (child) => make(`${scope}:${child}`),
  });
  return make();
}
