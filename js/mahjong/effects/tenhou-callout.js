/** 天和：十四张真实3D牌从双层牌山中抽出，在空中组成水平和牌并悬停。*/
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
} from './shared.js';
const HAND_FACES = [
  '1m', '1m', '1m',
  '4p', '4p', '4p',
  '6p', '7p', '8p',
  '5s', '6s', '7s',
  '9p', '9p',
];
const WALL_STACKS = 18;
const WALL_FACES = Array.from({ length: WALL_STACKS * 2 }, (_, index) => (
  ['2m', '6p', '8s', '4z'][index % 4]
));
const SCALE = EFFECT_TILE_SCALE;
const TILE_W = TILE.width * SCALE;
const TILE_H = TILE.height * SCALE;
const TILE_D = TILE.depth * SCALE;
const FLOOR_Y = 0.006;
const WALL_STEP = TILE_W * 1.035;
const WALL_LEFT = -WALL_STEP * (WALL_STACKS - 1) / 2;
const WALL_Z = -0.34;
const HAND_STEP = TILE_W * 1.09;
const HAND_SPAN = HAND_STEP * (HAND_FACES.length - 1);
const HAND_LEFT = -HAND_SPAN / 2;
const FLOATING_Y = 0.7;
const SOURCE_STACKS = Array.from({ length: HAND_FACES.length }, (_, index) => index + 2);
const SOURCE_WALL_INDICES = new Set(SOURCE_STACKS.map(stack => stack * 2 + 1));
const EXTRACT_START = 720;
const EXTRACT_STAGGER = 72;
const EXTRACT_DURATION = 980;
const HAND_COMPLETE = EXTRACT_START + EXTRACT_STAGGER * (HAND_FACES.length - 1) + EXTRACT_DURATION;
const WORD_START = HAND_COMPLETE + 260;
const WORD_STAGGER = 180;
const WORD_DURATION = 420;
const WORD_COMPLETE = WORD_START + WORD_STAGGER + WORD_DURATION;
const TIMING = {
  leave: WORD_COMPLETE + 5000,
  end: WORD_COMPLETE + 5000,
};
const clamp01 = value => Math.max(0, Math.min(1, value));
const easeInOut = value => value < 0.5
  ? 4 * value ** 3
  : 1 - ((-2 * value + 2) ** 3) / 2;
const easeOut = value => 1 - (1 - value) ** 3;
function wallPosition(stack, layer) {
  return {
    x: WALL_LEFT + stack * WALL_STEP,
    y: FLOOR_Y + TILE_D * (layer + 0.5),
    z: WALL_Z,
  };
}

/** 天和最终牌型保持完全水平，所有牌处于相同高度、深度和朝向。*/
function floatingTarget(index) {
  const x = HAND_LEFT + index * HAND_STEP;
return {
    x,
    y: FLOATING_Y,
    z: 0.08,
  };
}

export function createTenhouCallout({ host, stage }) {
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene, YAKUMAN_BACKGROUND.tenhou);
  camera.position.set(0, 1.22, 2.82);
  camera.lookAt(0, 0.43, -0.04);
const ambient = new AmbientLight(0xfff9e9, 0.72);
const wallLight = new SpotLight(0xffd77c, 10);
  wallLight.position.set(-0.75, 1.82, 1.0);
  wallLight.target.position.set(0, 0.08, WALL_Z);
  wallLight.angle = 0.65;
  wallLight.penumbra = 0.82;
  wallLight.decay = 1.2;
  wallLight.distance = 7;
  wallLight.castShadow = false;
const skyLight = new SpotLight(0xdaf8ff, 0);
  skyLight.position.set(0.72, 2.28, 1.28);
  skyLight.target.position.set(0, FLOATING_Y, 0.08);
  skyLight.angle = 0.64;
  skyLight.penumbra = 0.76;
  skyLight.decay = 1.15;
  skyLight.distance = 7;
  skyLight.castShadow = false;
  scene.add(ambient, wallLight, wallLight.target, skyLight, skyLight.target);
const configureMaterial = (material) => {
    if ('envMapIntensity' in material) material.envMapIntensity = 0.13;
  };
const wallLayer = createEffectTiles({
    stage, scene, faces: WALL_FACES, configureMaterial,
  });
const handLayer = createEffectTiles({
    stage, scene, faces: HAND_FACES, configureMaterial,
  });
  const root = createEffectRoot(host, 'mj-tenhou-fx', `
    <div class="mj-tenhou-fx__title" aria-label="天和">
      <span class="mj-tenhou-fx__word">天</span>
      <span class="mj-tenhou-fx__word">和</span>
    </div>
  `);
let active = false;
let startedAt = 0;
let resolvePlay = null;
let disposed = false;
let wordsShown = false;
let leaving = false;
function layoutWall(elapsed, leave) {
    const settle = easeOut(clamp01(elapsed / 500));
    wallLayer.pieces.forEach((piece, index) => {
      const stack = Math.floor(index / 2);
const layer = index % 2;
const sourceOrder = SOURCE_STACKS.indexOf(stack);
const extraction = sourceOrder < 0
        ? 0
        : clamp01((elapsed - EXTRACT_START - sourceOrder * EXTRACT_STAGGER) / 140);
const target = wallPosition(stack, layer);
piece.group.position.set(
        target.x - leave * 0.4,
        target.y + (1 - settle) * 0.15 - leave * 0.08,
        target.z - (1 - settle) * 0.12,
      );
piece.group.rotation.set(Math.PI, 0, 0);
piece.group.scale.setScalar(SCALE * (0.94 + settle * 0.06) * (1 - leave * 0.14));
piece.group.visible = active
        && elapsed < TIMING.end
        && !(layer === 1 && SOURCE_WALL_INDICES.has(index) && extraction >= 0.06);
    });
  }

  function layoutHand(elapsed, leave) {
    handLayer.pieces.forEach((piece, index) => {
      const raw = clamp01((elapsed - EXTRACT_START - index * EXTRACT_STAGGER) / EXTRACT_DURATION);
const move = easeInOut(raw);
const source = wallPosition(SOURCE_STACKS[index], 1);
const target = floatingTarget(index);
const lift = Math.sin(move * Math.PI) * 0.34;
piece.group.position.set(
        source.x + (target.x - source.x) * move + leave * 0.5,
        source.y + (target.y - source.y) * move + lift - leave * 0.1,
        source.z + (target.z - source.z) * move,
      );
piece.group.rotation.order = 'YXZ';
piece.group.rotation.set(
        Math.PI - move * Math.PI / 2,
        0,
        0,
      );
piece.group.scale.setScalar(SCALE * (1 - leave * 0.16));
piece.group.visible = active && raw > 0 && elapsed < TIMING.end;
    });
  }

  function layout(elapsed) {
    const leave = 0;
const handFocus = easeOut(clamp01((elapsed - EXTRACT_START) / (HAND_COMPLETE - EXTRACT_START)));
    layoutWall(elapsed, leave);
    layoutHand(elapsed, leave);
    wallLight.intensity = (10 - handFocus * 5.5) * (1 - leave);
    skyLight.intensity = 12 * handFocus * (1 - leave);
ambient.intensity = 0.72 * (1 - leave);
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
    handLayer.setFaces(effectFaces(options, HAND_FACES));
active = true;
background.setVisible(true);
    leaving = false;
    wordsShown = false;
    startedAt = performance.now();
    wallLight.intensity = 10;
    skyLight.intensity = 0;
ambient.intensity = 0.72;
    root.classList.remove('has-words', 'is-leaving');
    void root.offsetWidth;
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    host.classList.add('mj-tenhou-stage-visible');
    layout(0);
    stage.requestRender();
return new Promise((resolve) => { resolvePlay = resolve; });
  }

  function finish() {
    if (!active) return;
active = false;
background.setVisible(false);
    leaving = false;
    wallLight.intensity = 0;
    skyLight.intensity = 0;
ambient.intensity = 0;
    wallLayer.pieces.forEach(piece => { piece.group.visible = false; });
    handLayer.pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-active', 'has-words', 'is-leaving');
    root.setAttribute('aria-hidden', 'true');
    host.classList.remove('mj-tenhou-stage-visible');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 4.85 : 2.82;
    camera.lookAt(0, 0.43, -0.04);
  }

  function dispose() {
    if (disposed) return;
    finish();
    disposed = true;
    wallLayer.dispose();
    handLayer.dispose();
    effectStage.dispose();
background.dispose();
ambient.dispose();
    wallLight.dispose();
    skyLight.dispose();
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x040609,
    get visible() { return active; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
