/** 四暗刻单骑：四方暗刻依次揭示，中央单骑和牌张最后翻开并与明牌组成对子。*/
import { AmbientLight, SpotLight } from 'three';
import { TILE } from '../layout.js';
import {
  createEffectRoot,
  createEffectStage,
  createEffectSceneBackground,
  YAKUMAN_BACKGROUND,
  createEffectTiles,
  effectFaces,
  EFFECT_TILE_SCALE,
  groupPhysicalTiles,
} from './shared.js';
const FACES = [
  '9m', '9m', '9m',
  '1p', '1p', '1p',
  '1s', '1s', '1s',
  '9s', '9s', '9s',
  '1z', '1z',
];
const SCALE = EFFECT_TILE_SCALE;
const TILE_W = TILE.width * SCALE;
const TILE_H = TILE.height * SCALE;
const GROUND_Y = TILE_H / 2 + 0.004;
const STEP = TILE_W * 1.08;
const GROUP_GAP = TILE_W * 0.38;
const GROUP_STARTS = new Set([3, 6, 9, 12]);
const GAPS_BEFORE = FACES.map((_, index) => (
  [...GROUP_STARTS].filter(start => start <= index).length
));
const FINAL_SPAN = STEP * (FACES.length - 1) + GROUP_GAP * GROUP_STARTS.size;
const FINAL_LEFT = -FINAL_SPAN / 2;
const STANDING_FACE = Math.PI / 2;
const FINAL_Y = GROUND_Y;
const FINAL_Z = 0.12;
const GROUP_START = 400;
const GROUP_CYCLE = 800;
const LIGHT_IN = 220;
const FLIP_DURATION = 420;
const PAIR_START = GROUP_START + GROUP_CYCLE * 4 + 50;
const PAIR_LIGHT_DURATION = LIGHT_IN + FLIP_DURATION;
const ARRANGE_START = PAIR_START + PAIR_LIGHT_DURATION + 100;
const ARRANGE_DURATION = 900;
const WORD_START = ARRANGE_START + ARRANGE_DURATION + 260;
const WORD_STAGGER = 150;
const WORD_DURATION = 420;
const WORD_COMPLETE = WORD_START + WORD_STAGGER * 4 + WORD_DURATION;
const TIMING = {
  leave: WORD_COMPLETE + 5000,
  end: WORD_COMPLETE + 5000,
};
const clamp01 = value => Math.max(0, Math.min(1, value));
const easeInOut = value => value < 0.5
  ? 4 * value ** 3
  : 1 - ((-2 * value + 2) ** 3) / 2;
const easeOut = value => 1 - (1 - value) ** 3;
const smoothstep = value => {
  const t = clamp01(value);
return t * t * (3 - 2 * t);
};

// 四组三张牌全部立在地面，通过X/Z落点表达上、右、下、左
const GROUPS = [
  { first: 0, count: 3, x: 0, y: GROUND_Y, z: -0.62 },
  { first: 3, count: 3, x: 0.58, y: GROUND_Y, z: -0.03 },
  { first: 6, count: 3, x: 0, y: GROUND_Y, z: 0.58 },
  { first: 9, count: 3, x: -0.58, y: GROUND_Y, z: -0.03 },
];
const PAIR = { first: 12, count: 2, x: 0, y: GROUND_Y, z: -0.02 };
const LIGHT_STOPS = [...GROUPS, PAIR];
function formationPosition(index) {
  const group = GROUPS.find(entry => index >= entry.first && index < entry.first + entry.count);
const entry = group ?? PAIR;
const slot = index - entry.first;
return {
    x: entry.x + (slot - (entry.count - 1) / 2) * STEP,
    y: entry.y,
    z: entry.z,
  };
}

function finalPosition(index) {
  return {
    x: FINAL_LEFT + index * STEP + GAPS_BEFORE[index] * GROUP_GAP,
    y: FINAL_Y,
    z: FINAL_Z,
  };
}

export function createSuuankouTankiCallout({ host, stage }) {
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene, YAKUMAN_BACKGROUND.suuankouTanki);
  camera.position.set(0, 1.18, 2.62);
  camera.lookAt(0, 0.16, -0.04);

  // 未受光牌只保留轮廓；相同的窄月光参数复用五次，亮起后持续保持
  const ambient = new AmbientLight(0xb9c6dc, 0.14);
const moons = LIGHT_STOPS.map((stop) => {
    const moon = new SpotLight(0xe5efff, 0);
moon.position.set(stop.x, stop.y + 1.05, stop.z + 1.12);
moon.target.position.set(stop.x, stop.y, stop.z);
moon.angle = 0.16;
moon.penumbra = 0.62;
moon.decay = 1.15;
moon.distance = 5;
moon.castShadow = false;
    scene.add(moon, moon.target);
return moon;
  });
  scene.add(ambient);
const tileLayer = createEffectTiles({
    stage,
    scene,
    faces: FACES,
    configureMaterial(material) {
      if ('envMapIntensity' in material) material.envMapIntensity = 0.12;
    },
  });
const { pieces } = tileLayer;
  const root = createEffectRoot(host, 'mj-suuankou-tanki-fx', `
    <div class="mj-suuankou-tanki-fx__title" aria-label="四暗刻单骑">
      <span class="mj-suuankou-tanki-fx__word">四</span>
      <span class="mj-suuankou-tanki-fx__word">暗</span>
      <span class="mj-suuankou-tanki-fx__word">刻</span>
      <span class="mj-suuankou-tanki-fx__word">单</span>
      <span class="mj-suuankou-tanki-fx__word">骑</span>
    </div>
  `);
let active = false;
let startedAt = 0;
let resolvePlay = null;
let disposed = false;
let wordsShown = false;
let leaving = false;
let metadata = FACES.map((_, index) => ({ groupIndex: Math.min(4, Math.floor(index / 3)), slot: index % 3, count: index >= 12 ? 2 : 3 }));
function configureTiles(options) {
    if (!options.tiles?.length) {
      tileLayer.setFaces(FACES);
      metadata = FACES.map((_, index) => ({ groupIndex: Math.min(4, Math.floor(index / 3)), slot: index % 3, count: index >= 12 ? 2 : 3 }));
return;
    }
    const groups = groupPhysicalTiles(options.tiles, { pairLast: true, winningTileId: options.tileId });
const ordered = groups.flat();
    tileLayer.setFaces(ordered.map(tile => tile.face));
    metadata = groups.flatMap((group, groupIndex) => group.map((tile, slot) => ({
      groupIndex, slot, count: group.length, winning: tile.id === options.tileId,
    })));
  }

  function dynamicPosition(index) {
    const meta = metadata[index];
const entry = meta.groupIndex < 4 ? GROUPS[meta.groupIndex] : PAIR;
return {
      x: entry.x + (meta.slot - (meta.count - 1) / 2) * STEP,
      y: entry.y,
      z: entry.z,
    };
  }

  function dynamicFinalPosition(index) {
    const starts = metadata.reduce((list, meta, i) => (i > 0 && meta.groupIndex !== metadata[i - 1].groupIndex ? [...list, i] : list), []);
const span = STEP * (pieces.length - 1) + GROUP_GAP * starts.length;
return { x: -span / 2 + index * STEP + starts.filter(start => start <= index).length * GROUP_GAP, y: FINAL_Y, z: FINAL_Z };
  }

  function layout(elapsed) {
    const arrange = easeInOut(clamp01((elapsed - ARRANGE_START) / ARRANGE_DURATION));
const leave = 0;

    pieces.forEach((piece, index) => {
      const meta = metadata[index];
const groupIndex = meta.groupIndex;
const isPair = groupIndex >= 4;
const isWinningTile = Boolean(meta.winning) || (!meta.winning && !metadata.some(item => item.winning) && index === pieces.length - 1);
      // 原有单张将牌从开场就是正面，只有4张单骑和牌在第五次月光下翻开
      const revealStart = isWinningTile
        ? PAIR_START + LIGHT_IN
        : GROUP_START + groupIndex * GROUP_CYCLE + LIGHT_IN;
const flip = isPair && !isWinningTile
        ? 1
        : easeInOut(clamp01((elapsed - revealStart) / FLIP_DURATION));
const source = dynamicPosition(index);
const target = dynamicFinalPosition(index);
const arrangeLift = Math.sin(arrange * Math.PI) * 0.12;
piece.group.position.set(
        source.x + (target.x - source.x) * arrange + leave * 0.48,
        source.y + (target.y - source.y) * arrange + arrangeLift,
        source.z + (target.z - source.z) * arrange,
      );
      // 始终竖立，绕自身竖直轴左右翻转；每张牌独立，同组只共享开始时间
      const turnY = Math.PI * (1 - flip);
piece.group.rotation.order = 'YXZ';
piece.group.rotation.set(STANDING_FACE, turnY, 0);
const pairPulse = isPair
        ? Math.sin(clamp01((elapsed - PAIR_START) / PAIR_LIGHT_DURATION) * Math.PI) * 0.055
        : 0;
piece.group.scale.setScalar(SCALE * (1 + pairPulse));
piece.group.visible = active && elapsed < TIMING.end;
    });

    // 第五盏中央灯淡入时，前四盏灯同步淡出；中央灯出现完成后只保留它
    const centralTakeover = smoothstep((elapsed - PAIR_START) / LIGHT_IN);
    moons.forEach((moon, index) => {
      const start = index < 4 ? GROUP_START + index * GROUP_CYCLE : PAIR_START;
const lit = smoothstep((elapsed - start) / LIGHT_IN);
const retained = index < 4 ? 1 - centralTakeover : 1;
moon.intensity = (index < 4 ? 12 : 14) * lit * retained * (1 - leave);
if (index === 4) {
        // 第五次照到中央后扩大范围，并接管此前四盏灯的整体照明
        const widen = smoothstep((elapsed - PAIR_START) / PAIR_LIGHT_DURATION);
moon.angle = 0.16 + (0.58 - 0.16) * widen;
      }
    });
const revealed = clamp01((elapsed - GROUP_START) / (PAIR_START - GROUP_START));
const finalLight = easeOut(clamp01((elapsed - ARRANGE_START) / ARRANGE_DURATION));
ambient.intensity = (0.14 + revealed * 0.18 + finalLight * 0.42) * (1 - leave * 0.75);
  }

  function tick(now) {
    if (!active) return false;
const elapsed = now - startedAt;
    layout(elapsed);
if (!wordsShown && elapsed >= WORD_START) {
      wordsShown = true;
      root.classList.add('has-words');
    }
    if (elapsed >= TIMING.end) {
      finish();
return false;
    }
    return true;
  }

  function play(options = {}) {
    if (disposed) return Promise.resolve();
    finish();
    configureTiles(options);
active = true;
background.setVisible(true);
    leaving = false;
    wordsShown = false;
    startedAt = performance.now();
    moons.forEach(moon => { moon.intensity = 0; });
    moons[4].angle = 0.16;
ambient.intensity = 0.14;
    root.classList.remove('has-words', 'is-leaving');
    void root.offsetWidth;
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    host.classList.add('mj-suuankou-tanki-stage-visible');
    layout(0);
    stage.requestRender();
return new Promise((resolve) => { resolvePlay = resolve; });
  }

  function finish() {
    if (!active) return;
active = false;
background.setVisible(false);
    leaving = false;
    moons.forEach(moon => { moon.intensity = 0; });
ambient.intensity = 0;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-active', 'has-words', 'is-leaving');
    root.setAttribute('aria-hidden', 'true');
    host.classList.remove('mj-suuankou-tanki-stage-visible');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 4.45 : 2.62;
    camera.lookAt(0, 0.16, -0.04);
  }

  function dispose() {
    if (disposed) return;
    finish();
    disposed = true;
    tileLayer.dispose();
    effectStage.dispose();
background.dispose();
ambient.dispose();
    moons.forEach(moon => moon.dispose());
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x000000,
    get visible() { return active; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
