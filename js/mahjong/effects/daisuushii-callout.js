/** 大四喜：中央对子先落地，东南西北四组风刻随后从四方依次落下。*/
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
  ...['1z', '1z', '1z'].map((face, slot) => ({ face, direction: 'east', slot })),
  ...['2z', '2z', '2z'].map((face, slot) => ({ face, direction: 'south', slot })),
  ...['3z', '3z', '3z'].map((face, slot) => ({ face, direction: 'west', slot })),
  ...['4z', '4z', '4z'].map((face, slot) => ({ face, direction: 'north', slot })),
  ...['5m', '5m'].map((face, slot) => ({ face, direction: 'pair', slot })),
];
const SCALE = EFFECT_TILE_SCALE;
const TILE_W = TILE.width * SCALE;
const TILE_H = TILE.height * SCALE;
const GROUND_Y = TILE_H / 2 + 0.004;
const STEP = TILE_W * 1.08;
const GROUP_GAP = TILE_W * 0.38;
const DIRECTIONS = {
  east: { order: 0, x: 0, z: -0.56, count: 3 },
  south: { order: 1, x: 0.59, z: -0.02, count: 3 },
  west: { order: 2, x: 0, z: 0.52, count: 3 },
  north: { order: 3, x: -0.59, z: -0.02, count: 3 },
  pair: { order: 4, x: 0, z: -0.02, count: 2 },
};
const PAIR_START = 260;
const PAIR_DURATION = 560;
const WIND_START = PAIR_START + PAIR_DURATION + 180;
const DIRECTION_STAGGER = 330;
const TILE_STAGGER = 55;
const FALL_DURATION = 850;
const WIND_COMPLETE = WIND_START + DIRECTION_STAGGER * 3 + TILE_STAGGER * 2 + FALL_DURATION;
const ARRANGE_START = WIND_COMPLETE + 180;
const ARRANGE_DURATION = 900;
const WORD_START = ARRANGE_START + ARRANGE_DURATION + 260;
const WORD_STAGGER = 180;
const WORD_DURATION = 520;
const WORD_COMPLETE = WORD_START + WORD_STAGGER * 2 + WORD_DURATION;
const TIMING = {
  leave: WORD_COMPLETE + 5000,
  end: WORD_COMPLETE + 5000,
};
const clamp01 = value => Math.max(0, Math.min(1, value));
const easeIn = value => value ** 3;
const easeInOut = value => value < 0.5
  ? 4 * value ** 3
  : 1 - ((-2 * value + 2) ** 3) / 2;
const easeOut = value => 1 - (1 - value) ** 3;
function formationPosition(entry) {
  const direction = DIRECTIONS[entry.direction];
return {
    x: direction.x + (entry.slot - (direction.count - 1) / 2) * STEP,
    y: GROUND_Y,
    z: direction.z,
  };
}

function finalPosition(index, entries) {
  const starts = entries.reduce((list, entry, i) => (i > 0 && entry.group !== entries[i - 1].group ? [...list, i] : list), []);
const span = STEP * (entries.length - 1) + GROUP_GAP * starts.length;
const gapsBefore = starts.filter(start => start <= index).length;
return {
    x: -span / 2 + index * STEP + gapsBefore * GROUP_GAP,
    y: GROUND_Y,
    z: 0.13,
  };
}

export function createDaisuushiiCallout({ host, stage }) {
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene, YAKUMAN_BACKGROUND.daisuushii);
  camera.position.set(0, 1.22, 2.55);
  camera.lookAt(0, 0.17, -0.04);
const ambient = new AmbientLight(0xffeadc, 0.58);
const cardinalLight = new SpotLight(0xffc078, 13);
  cardinalLight.position.set(0, 2.2, 1.15);
  cardinalLight.target.position.set(0, 0.06, -0.03);
  cardinalLight.angle = 0.68;
  cardinalLight.penumbra = 0.78;
  cardinalLight.decay = 1.2;
  cardinalLight.distance = 7;
  cardinalLight.castShadow = false;
  scene.add(ambient, cardinalLight, cardinalLight.target);
const tileLayer = createEffectTiles({
    stage,
    scene,
    faces: ENTRIES.map(entry => entry.face),
    configureMaterial(material) {
      if ('envMapIntensity' in material) material.envMapIntensity = 0.12;
    },
  });
const { pieces } = tileLayer;
  const root = createEffectRoot(host, 'mj-daisuushii-fx', `
    <div class="mj-daisuushii-fx__title" aria-label="大四喜">
      <span class="mj-daisuushii-fx__word">大</span>
      <span class="mj-daisuushii-fx__word">四</span>
      <span class="mj-daisuushii-fx__word">喜</span>
    </div>
  `);
let active = false;
let startedAt = 0;
let resolvePlay = null;
let disposed = false;
let wordsShown = false;
let leaving = false;
let activeEntries = defaultEntries();
function defaultEntries() {
    return ENTRIES.map((entry) => ({
      ...entry,
      count: DIRECTIONS[entry.direction].count,
      group: DIRECTIONS[entry.direction].order,
    }));
  }

  function entriesFor(options) {
    if (!options.tiles?.length) return defaultEntries();
const directions = { '1z': 'east', '2z': 'south', '3z': 'west', '4z': 'north' };
return groupPhysicalTiles(options.tiles, { pairLast: true, winningTileId: options.tileId })
      .flatMap((group, groupIndex) => group.map((tile, slot) => ({
        face: tile.face,
        direction: directions[tile.face] ?? 'pair',
        slot,
        count: group.length,
        group: groupIndex,
      })));
  }

  function layout(elapsed) {
    const arrange = easeInOut(clamp01((elapsed - ARRANGE_START) / ARRANGE_DURATION));
const leave = 0;
    pieces.forEach((piece, index) => {
      const entry = activeEntries[index];
const direction = DIRECTIONS[entry.direction];
const source = { x: direction.x + (entry.slot - (entry.count - 1) / 2) * STEP, y: GROUND_Y, z: direction.z };
const target = finalPosition(index, activeEntries);
let reveal;
let dropHeight;
if (entry.direction === 'pair') {
        const raw = clamp01((elapsed - PAIR_START - entry.slot * 70) / PAIR_DURATION);
const fall = easeIn(Math.min(raw / 0.8, 1));
const bounceProgress = clamp01((raw - 0.8) / 0.2);
const bounce = raw < 0.8
          ? 0
          : Math.sin(bounceProgress * Math.PI) * 0.055 * (1 - bounceProgress);
        reveal = raw;
        dropHeight = 1.48 * (1 - fall) + bounce;
      } else {
        const direction = DIRECTIONS[entry.direction];
const delay = WIND_START + direction.order * DIRECTION_STAGGER + entry.slot * TILE_STAGGER;
const raw = clamp01((elapsed - delay) / FALL_DURATION);
const fall = easeIn(Math.min(raw / 0.82, 1));
const bounceProgress = clamp01((raw - 0.82) / 0.18);
const bounce = raw < 0.82 ? 0 : Math.sin(bounceProgress * Math.PI) * 0.055 * (1 - bounceProgress);
        reveal = raw;
        dropHeight = 1.55 * (1 - fall) + bounce;
      }
      const arrangeLift = Math.sin(arrange * Math.PI) * 0.12;
piece.group.position.set(
        source.x + (target.x - source.x) * arrange + leave * 0.48,
        source.y + dropHeight * (1 - arrange) + arrangeLift,
        source.z + (target.z - source.z) * arrange,
      );
piece.group.rotation.set(Math.PI / 2, 0, (1 - reveal) * (entry.slot - 1) * 0.07);
piece.group.scale.setScalar(SCALE * (0.9 + reveal * 0.1));
piece.group.visible = active && reveal > 0 && elapsed < TIMING.end;
    });
    cardinalLight.intensity = 13 * (1 - leave);
ambient.intensity = 0.58 * (1 - leave * 0.7);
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
    activeEntries = entriesFor(options);
    tileLayer.setFaces(activeEntries.map(entry => entry.face));
active = true;
background.setVisible(true);
    leaving = false;
    wordsShown = false;
    startedAt = performance.now();
    cardinalLight.intensity = 13;
ambient.intensity = 0.58;
    root.classList.remove('has-words', 'is-leaving');
    void root.offsetWidth;
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    host.classList.add('mj-daisuushii-stage-visible');
    pieces.forEach(piece => { piece.group.visible = false; });
    stage.requestRender();
return new Promise((resolve) => { resolvePlay = resolve; });
  }

  function finish() {
    if (!active) return;
active = false;
background.setVisible(false);
    leaving = false;
    cardinalLight.intensity = 0;
ambient.intensity = 0;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-active', 'has-words', 'is-leaving');
    root.setAttribute('aria-hidden', 'true');
    host.classList.remove('mj-daisuushii-stage-visible');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 4.35 : 2.55;
    camera.lookAt(0, 0.17, -0.04);
  }

  function dispose() {
    if (disposed) return;
    finish();
    disposed = true;
    tileLayer.dispose();
    effectStage.dispose();
background.dispose();
ambient.dispose();
    cardinalLight.dispose();
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x060302,
    get visible() { return active; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
