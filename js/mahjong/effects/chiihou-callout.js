/** 地和：十四张真实3D牌从双层牌山中抽出、翻面，在前方组成完整和牌。*/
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
  '2p', '3p', '4p',
  '4p', '5p', '6p',
  '6s', '7s', '8s',
  '5z', '5z',
];
const WALL_STACKS = 18;
const WALL_FACES = Array.from({ length: WALL_STACKS * 2 }, (_, index) => (
  ['1m', '3p', '5s', '7z'][index % 4]
));
const SCALE = EFFECT_TILE_SCALE;
const TILE_W = TILE.width * SCALE;
const TILE_H = TILE.height * SCALE;
const TILE_D = TILE.depth * SCALE;
const WALL_STEP = TILE_W * 1.035;
const WALL_LEFT = -WALL_STEP * (WALL_STACKS - 1) / 2;
const WALL_Z = -0.27;
const FLOOR_Y = 0.006;
const HAND_STEP = TILE_W * 1.08;
const GROUP_GAP = TILE_W * 0.3;
const GROUP_STARTS = new Set([3, 6, 9, 12]);
const GAPS_BEFORE = HAND_FACES.map((_, index) => (
  [...GROUP_STARTS].filter(start => start <= index).length
));
const HAND_SPAN = HAND_STEP * (HAND_FACES.length - 1) + GROUP_GAP * GROUP_STARTS.size;
const HAND_LEFT = -HAND_SPAN / 2;
// 牌山中央14幢的上层牌，按最终手牌从左到右一一对应
const SOURCE_STACKS = Array.from({ length: HAND_FACES.length }, (_, index) => index + 2);
const SOURCE_WALL_INDICES = new Set(SOURCE_STACKS.map(stack => stack * 2 + 1));
const EXTRACT_START = 760;
const EXTRACT_STAGGER = 74;
const EXTRACT_DURATION = 920;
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

function handTarget(index) {
  const x = HAND_LEFT + index * HAND_STEP + GAPS_BEFORE[index] * GROUP_GAP;
return {
    x,
    y: FLOOR_Y + TILE_H / 2,
    z: 0.28,
  };
}

export function createChiihouCallout({ host, stage }) {
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene, YAKUMAN_BACKGROUND.common);
  camera.position.set(0, 1.22, 2.78);
  camera.lookAt(0, 0.25, -0.05);
const ambient = new AmbientLight(0xf6f4e8, 0.72);
const wallLight = new SpotLight(0xffdfa0, 11);
  wallLight.position.set(-0.72, 1.9, 1.05);
  wallLight.target.position.set(0, 0.08, WALL_Z);
  wallLight.angle = 0.64;
  wallLight.penumbra = 0.8;
  wallLight.decay = 1.2;
  wallLight.distance = 7;
  wallLight.castShadow = false;
const handLight = new SpotLight(0xaeefff, 0);
  handLight.position.set(0.78, 1.7, 1.18);
  handLight.target.position.set(0, TILE_H / 2, 0.26);
  handLight.angle = 0.68;
  handLight.penumbra = 0.82;
  handLight.decay = 1.2;
  handLight.distance = 7;
  handLight.castShadow = false;
  scene.add(ambient, wallLight, wallLight.target, handLight, handLight.target);
const configureMaterial = (material) => {
    if ('envMapIntensity' in material) material.envMapIntensity = 0.12;
  };
const wallLayer = createEffectTiles({
    stage, scene, faces: WALL_FACES, configureMaterial,
  });
const handLayer = createEffectTiles({
    stage, scene, faces: HAND_FACES, configureMaterial,
  });
  const root = createEffectRoot(host, 'mj-chiihou-fx', `
    <div class="mj-chiihou-fx__title" aria-label="地和">
      <span class="mj-chiihou-fx__word">地</span>
      <span class="mj-chiihou-fx__word">和</span>
    </div>
  `);
let active = false;
let startedAt = 0;
let resolvePlay = null;
let disposed = false;
let wordsShown = false;
let leaving = false;
function layoutWall(elapsed, leave) {
    const settle = easeOut(clamp01(elapsed / 520));
    wallLayer.pieces.forEach((piece, index) => {
      const stack = Math.floor(index / 2);
const layer = index % 2;
const sourceOrder = SOURCE_STACKS.indexOf(stack);
const extraction = sourceOrder < 0
        ? 0
        : clamp01((elapsed - EXTRACT_START - sourceOrder * EXTRACT_STAGGER) / 140);
const target = wallPosition(stack, layer);
piece.group.position.set(
        target.x - leave * 0.38,
        target.y + (1 - settle) * 0.16 - leave * 0.08,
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
const target = handTarget(index);
const lift = Math.sin(move * Math.PI) * 0.5;
const landing = raw > 0.84
        ? Math.sin(((raw - 0.84) / 0.16) * Math.PI) * 0.025 * (1 - raw)
        : 0;
piece.group.position.set(
        source.x + (target.x - source.x) * move + leave * 0.5,
        source.y + (target.y - source.y) * move + lift + landing - leave * 0.1,
        source.z + (target.z - source.z) * move,
      );
      // 背朝上的牌山姿态π，翻到正面朝镜头的直立姿态π/2
      piece.group.rotation.order = 'YXZ';
piece.group.rotation.set(Math.PI - move * Math.PI / 2, 0, 0);
piece.group.scale.setScalar(SCALE * (1 - leave * 0.16));
piece.group.visible = active && raw > 0 && elapsed < TIMING.end;
    });
  }

  function layout(elapsed) {
    const leave = 0;
const handFocus = easeOut(clamp01((elapsed - EXTRACT_START) / (HAND_COMPLETE - EXTRACT_START)));
    layoutWall(elapsed, leave);
    layoutHand(elapsed, leave);
    wallLight.intensity = (11 - handFocus * 5.5) * (1 - leave);
    handLight.intensity = 10 * handFocus * (1 - leave);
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
    wallLight.intensity = 11;
    handLight.intensity = 0;
ambient.intensity = 0.72;
    root.classList.remove('has-words', 'is-leaving');
    void root.offsetWidth;
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    host.classList.add('mj-chiihou-stage-visible');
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
    handLight.intensity = 0;
ambient.intensity = 0;
    wallLayer.pieces.forEach(piece => { piece.group.visible = false; });
    handLayer.pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-active', 'has-words', 'is-leaving');
    root.setAttribute('aria-hidden', 'true');
    host.classList.remove('mj-chiihou-stage-visible');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 4.75 : 2.78;
    camera.lookAt(0, 0.25, -0.05);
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
    handLight.dispose();
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x040709,
    get visible() { return active; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
