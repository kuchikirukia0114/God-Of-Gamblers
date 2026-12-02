/** 小四喜：四组直立风牌先落到东南西北，最后中央普通面子落下。*/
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
const ENTRIES = [
  // 中央先出现的普通面子
  { face: '6m', kind: 'center', slot: 0 },
  { face: '7m', kind: 'center', slot: 1 },
  { face: '8m', kind: 'center', slot: 2 },
  // 东（上）、南（右）、西（下）、北（左）
  { face: '1z', kind: 'wind', direction: 'east', slot: 0 },
  { face: '1z', kind: 'wind', direction: 'east', slot: 1 },
  { face: '1z', kind: 'wind', direction: 'east', slot: 2 },
  { face: '2z', kind: 'wind', direction: 'south', slot: 0 },
  { face: '2z', kind: 'wind', direction: 'south', slot: 1 },
  { face: '2z', kind: 'wind', direction: 'south', slot: 2 },
  { face: '3z', kind: 'wind', direction: 'west', slot: 0 },
  { face: '3z', kind: 'wind', direction: 'west', slot: 1 },
  { face: '3z', kind: 'wind', direction: 'west', slot: 2 },
  { face: '4z', kind: 'wind', direction: 'north', slot: 0 },
  { face: '4z', kind: 'wind', direction: 'north', slot: 1 },
];
const SCALE = EFFECT_TILE_SCALE;
const STANDING_X = Math.PI / 2 - 0.035;
const GROUND_Y = TILE.height * SCALE / 2 + 0.004;
const TILE_STEP = TILE.width * SCALE * 1.08;
const WIND_START = 160;
const DIRECTION_STAGGER = 190;
const TILE_STAGGER = 55;
const FALL_DURATION = 780;
const CENTER_START = WIND_START + DIRECTION_STAGGER * 3 + TILE_STAGGER * 2 + FALL_DURATION + 160;
const CENTER_STAGGER = 90;
const CENTER_DURATION = 480;
const DROP_HEIGHTS = [1.55, 1.82, 1.68];
const WORD_START = CENTER_START + CENTER_STAGGER * 2 + CENTER_DURATION + 140;
const WORD_STAGGER = 200;
const WORD_DURATION = 620;
const WORD_COMPLETE = WORD_START + WORD_STAGGER * 2 + WORD_DURATION;
const TIMING = {
  leave: WORD_COMPLETE + 5000,
  end: WORD_COMPLETE + 5000,
};
const DIRECTIONS = {
  // 相机+Z 看向中心；四个方位的每一组牌都沿世界X轴横向排开
  east: { order: 0, x: 0, z: -0.43, count: 3 },
  south: { order: 1, x: 0.48, z: -0.02, count: 3 },
  west: { order: 2, x: 0, z: 0.38, count: 3 },
  north: { order: 3, x: -0.48, z: -0.02, count: 2 },
};
const clamp01 = value => Math.max(0, Math.min(1, value));
const easeOut = value => 1 - (1 - value) ** 3;
const easeIn = value => value * value * value;
function targetPosition(entry) {
  if (entry.kind === 'center') {
    return {
      x: (entry.slot - 1) * TILE_STEP,
      z: -0.02,
    };
  }
  const direction = DIRECTIONS[entry.direction];
const offset = (entry.slot - (direction.count - 1) / 2) * TILE_STEP;
return {
    x: direction.x + offset,
    z: direction.z,
  };
}

export function createShousuushiiCallout({ host, stage }) {
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene, YAKUMAN_BACKGROUND.shousuushii);
  camera.position.set(0, 1.25, 2.05);
  camera.lookAt(0, 0.15, -0.03);

  // 与空白画布凤凰橙配色呼应，但让牌面保持自然暖白
  const ambient = new AmbientLight(0xfff3e6, 0.78);
const phoenixLight = new SpotLight(0xffd09a, 12);
  phoenixLight.position.set(0.1, 2.35, 1.2);
  phoenixLight.target.position.set(0, 0, -0.04);
  phoenixLight.angle = 0.64;
  phoenixLight.penumbra = 0.76;
  phoenixLight.decay = 1.2;
  phoenixLight.distance = 7;
  phoenixLight.castShadow = false;
  scene.add(ambient, phoenixLight, phoenixLight.target);
const tileLayer = createEffectTiles({
    stage,
    scene,
    faces: ENTRIES.map(entry => entry.face),
    configureMaterial(material) {
      if ('envMapIntensity' in material) material.envMapIntensity = 0.12;
    },
  });
const { pieces } = tileLayer;
  const root = createEffectRoot(host, 'mj-shousuushii-fx', `
    <div class="mj-shousuushii-fx__title" aria-label="小四喜">
      <span class="mj-shousuushii-fx__word">小</span>
      <span class="mj-shousuushii-fx__word">四</span>
      <span class="mj-shousuushii-fx__word">喜</span>
    </div>
  `);
let active = false;
let startedAt = 0;
let resolvePlay = null;
let disposed = false;
let leaving = false;
let activeEntries = defaultEntries();
function defaultEntries() {
    return ENTRIES.map((entry, index) => ({
      ...entry,
      count: entry.kind === 'center' ? 3 : DIRECTIONS[entry.direction].count,
      group: entry.kind === 'center' ? 0 : DIRECTIONS[entry.direction].order + 1,
      sourceIndex: index,
    }));
  }

  function entriesFor(options) {
    if (!options.tiles?.length) return defaultEntries();
const directions = { '1z': 'east', '2z': 'south', '3z': 'west', '4z': 'north' };
const groups = groupPhysicalTiles(options.tiles, { pairLast: false, winningTileId: options.tileId });
const ordinary = groups.filter(group => !directions[group[0]?.face]).flat();
const winds = groups.filter(group => directions[group[0]?.face]);
const centerEntries = ordinary.map((tile, slot) => ({
      face: tile.face,
      kind: 'center',
      slot,
      count: ordinary.length,
      group: 0,
    }));
const windEntries = winds.flatMap((group, groupIndex) => group.map((tile, slot) => ({
      face: tile.face,
      kind: 'wind',
      direction: directions[tile.face],
      slot,
      count: group.length,
      group: groupIndex + 1,
    })));
return [...centerEntries, ...windEntries];
  }

  function dynamicTarget(entry) {
    if (entry.kind === 'center') return { x: (entry.slot - (entry.count - 1) / 2) * TILE_STEP, z: -0.02 };
const direction = DIRECTIONS[entry.direction];
return {
      x: direction.x + (entry.slot - (entry.count - 1) / 2) * TILE_STEP,
      z: direction.z,
    };
  }

  function layout(elapsed) {
    const leave = 0;
    pieces.forEach((piece, index) => {
      const entry = activeEntries[index];
const target = dynamicTarget(entry);
let progress;
let y;
let rotationY = 0;
let rotationZ = 0;
if (entry.kind === 'center') {
        const raw = clamp01(
          (elapsed - CENTER_START - entry.slot * CENTER_STAGGER) / CENTER_DURATION,
        );
const fall = easeIn(Math.min(raw / 0.8, 1));
const bounceProgress = clamp01((raw - 0.8) / 0.2);
const bounce = raw < 0.8
          ? 0
          : Math.sin(bounceProgress * Math.PI) * 0.06 * (1 - bounceProgress);
        progress = raw;
y = GROUND_Y + DROP_HEIGHTS[entry.slot % DROP_HEIGHTS.length] * (1 - fall) + bounce;
        rotationY = (1 - fall) * (entry.slot - 1) * 0.06;
        rotationZ = (1 - fall) * (entry.slot - 1) * 0.045;
      } else {
        const direction = DIRECTIONS[entry.direction];
const delay = WIND_START + direction.order * DIRECTION_STAGGER + entry.slot * TILE_STAGGER;
const raw = clamp01((elapsed - delay) / FALL_DURATION);
const fall = easeIn(Math.min(raw / 0.82, 1));
const bounceProgress = clamp01((raw - 0.82) / 0.18);
const bounce = raw < 0.82 ? 0 : Math.sin(bounceProgress * Math.PI) * 0.065 * (1 - bounceProgress);
        progress = raw;
y = GROUND_Y + DROP_HEIGHTS[entry.slot % DROP_HEIGHTS.length] * (1 - fall) + bounce;
        rotationY = (1 - fall) * (entry.slot - 1) * 0.08;
        rotationZ = (1 - fall) * (entry.slot - 1) * 0.055;
      }

      piece.group.position.set(target.x + leave * 0.4, y, target.z);
      // 所有牌始终直立并面向镜头；东南西北仅通过地面落点表达
      piece.group.rotation.set(STANDING_X, rotationY, rotationZ);
piece.group.scale.setScalar(SCALE * (entry.kind === 'center'
        ? 0.82 + progress * 0.18
        : 0.92 + progress * 0.08));
piece.group.visible = active && progress > 0 && elapsed < TIMING.end;
    });
    phoenixLight.intensity = 12 * (1 - leave);
ambient.intensity = 0.78 * (1 - leave * 0.7);
  }

  function tick(now) {
    if (!active) return false;
const elapsed = now - startedAt;
    layout(elapsed);
if (elapsed >= TIMING.end) {
      finish();
return false;
    }
    return true;
  }

  function play(options = {}) {
    if (disposed) return Promise.resolve();
    finish();
    activeEntries = entriesFor(options);
    tileLayer.setFaces(activeEntries.map(entry => entry.face));
active = true;
background.setVisible(true);
    leaving = false;
    startedAt = performance.now();
    phoenixLight.intensity = 12;
ambient.intensity = 0.78;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-leaving');
    void root.offsetWidth;
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    host.classList.add('mj-shousuushii-stage-visible');
    stage.requestRender();
return new Promise((resolve) => { resolvePlay = resolve; });
  }

  function finish() {
    if (!active) return;
active = false;
background.setVisible(false);
    leaving = false;
    phoenixLight.intensity = 0;
ambient.intensity = 0;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-active', 'is-leaving');
    root.setAttribute('aria-hidden', 'true');
    host.classList.remove('mj-shousuushii-stage-visible');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 3.8 : 2.05;
    camera.lookAt(0, 0.15, -0.03);
  }

  function dispose() {
    if (disposed) return;
    finish();
    disposed = true;
    tileLayer.dispose();
    effectStage.dispose();
background.dispose();
ambient.dispose();
    phoenixLight.dispose();
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x070504,
    get visible() { return active; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
