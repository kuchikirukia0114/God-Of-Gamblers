/** 绿一色：十四张真D牌从空中坠落，落稳后贴着地面收拢成一排。*/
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
const FACES = [
  '2s', '2s', '2s',
  '3s', '3s', '3s',
  '6s', '6s', '6s',
  '6z', '6z', '6z',
  '8s', '8s',
];

// 固定随机参数：保留“随机落牌”的观感，同时让每次视觉验收可复现
const FALLS = [
  { delay: 720, duration: 760, x: -0.61, z: 0.08, height: 1.52, drift: -0.18, yaw: -0.21, spin: -1.8 },
  { delay: 180, duration: 920, x: -0.27, z: -0.19, height: 1.86, drift: 0.16, yaw: 0.12, spin: 2.3 },
  { delay: 980, duration: 690, x: 0.44, z: 0.03, height: 1.43, drift: -0.11, yaw: -0.08, spin: -2.1 },
  { delay: 430, duration: 1040, x: 0.64, z: -0.23, height: 2.04, drift: 0.21, yaw: 0.24, spin: 2.8 },
  { delay: 60, duration: 850, x: -0.48, z: -0.31, height: 1.72, drift: -0.22, yaw: -0.27, spin: -2.5 },
  { delay: 830, duration: 990, x: 0.15, z: 0.12, height: 1.94, drift: 0.13, yaw: 0.15, spin: 2.0 },
  { delay: 300, duration: 730, x: -0.08, z: -0.06, height: 1.48, drift: -0.14, yaw: -0.17, spin: -1.7 },
  { delay: 1120, duration: 710, x: 0.56, z: 0.18, height: 1.61, drift: 0.19, yaw: 0.2, spin: 2.4 },
  { delay: 560, duration: 900, x: -0.69, z: -0.17, height: 1.82, drift: -0.2, yaw: -0.23, spin: -2.7 },
  { delay: 890, duration: 750, x: 0.3, z: -0.34, height: 1.57, drift: 0.15, yaw: 0.18, spin: 1.9 },
  { delay: 240, duration: 1090, x: -0.36, z: 0.2, height: 2.12, drift: -0.17, yaw: -0.19, spin: -3.0 },
  { delay: 650, duration: 820, x: 0.73, z: -0.04, height: 1.68, drift: 0.22, yaw: 0.26, spin: 2.6 },
  { delay: 1040, duration: 770, x: 0.04, z: -0.28, height: 1.63, drift: -0.12, yaw: -0.14, spin: -2.2 },
  { delay: 510, duration: 980, x: 0.4, z: 0.25, height: 1.98, drift: 0.18, yaw: 0.22, spin: 2.9 },
];
const SCALE = EFFECT_TILE_SCALE;
const GROUP_STARTS = new Set([3, 6, 9, 12]);
const ROW_STEP = TILE.width * SCALE * 1.07;
const GROUP_GAP = TILE.width * SCALE * 0.28;
const TOTAL_ROW_SPAN = ROW_STEP * (FACES.length - 1) + GROUP_GAP * GROUP_STARTS.size;
const ROW_LEFT = -TOTAL_ROW_SPAN / 2;
const ARRANGE_START = 2050;
const ARRANGE_DURATION = 900;
const WORD_START = 3100;
const WORD_STAGGER = 210;
const WORD_DURATION = 430;
const WORD_COMPLETE = WORD_START + WORD_STAGGER * 2 + WORD_DURATION;
const TIMING = {
  arrangeStart: ARRANGE_START,
  arrangeDuration: ARRANGE_DURATION,
  leave: WORD_COMPLETE + 5000,
  end: WORD_COMPLETE + 5000,
};
const GROUND_Y = TILE.depth * SCALE / 2 + 0.004;
const clamp01 = value => Math.max(0, Math.min(1, value));
const easeIn = value => value * value * value;
const easeOut = value => 1 - (1 - value) ** 3;
const smoothstep = value => value * value * (3 - 2 * value);
const lerp = (from, to, progress) => from + (to - from) * progress;

export function createRyuuiisouCallout({ host, stage }) {
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene, YAKUMAN_BACKGROUND.ryuuiisou);
  camera.position.set(0, 1.42, 2.45);
  camera.lookAt(0, 0.28, -0.08);

  // 微绿而非高饱和绿：环境光保证牌可读，聚光灯只给地面一点绿色气氛
  const ambient = new AmbientLight(0xdff7e6, 0.82);
const greenLight = new SpotLight(0xb8e8c1, 13);
  greenLight.position.set(-0.18, 2.35, 1.15);
  greenLight.target.position.set(0, 0, -0.08);
  greenLight.angle = 0.62;
  greenLight.penumbra = 0.78;
  greenLight.decay = 1.25;
  greenLight.distance = 7;
  greenLight.castShadow = false;
  scene.add(ambient, greenLight, greenLight.target);
const tileLayer = createEffectTiles({
    stage,
    scene,
    faces: FACES,
    configureMaterial(material) {
      if ('envMapIntensity' in material) material.envMapIntensity = 0.12;
    },
  });
const { pieces } = tileLayer;
  const root = createEffectRoot(host, 'mj-ryuuiisou-fx', `
    <div class="mj-ryuuiisou-fx__title" aria-label="绿一色">
      <span class="mj-ryuuiisou-fx__word">绿</span>
      <span class="mj-ryuuiisou-fx__word">一</span>
      <span class="mj-ryuuiisou-fx__word">色</span>
    </div>
  `);
let active = false;
let startedAt = 0;
let resolvePlay = null;
let disposed = false;
let leaving = false;
function layout(elapsed) {
    const leave = 0;
const groupStarts = new Set();
    pieces.forEach((piece, index) => {
      if (index > 0 && piece.face !== pieces[index - 1].face) groupStarts.add(index);
    });
const rowSpan = ROW_STEP * (pieces.length - 1) + GROUP_GAP * groupStarts.size;
const rowLeft = -rowSpan / 2;
const arrange = smoothstep(clamp01((elapsed - TIMING.arrangeStart) / TIMING.arrangeDuration));
    pieces.forEach((piece, index) => {
      const fall = FALLS[index % FALLS.length];
const progress = clamp01((elapsed - fall.delay) / fall.duration);
const falling = easeIn(Math.min(progress / 0.78, 1));
const bounceProgress = clamp01((progress - 0.78) / 0.22);
const bounce = progress < 0.78 ? 0 : Math.sin(bounceProgress * Math.PI) * 0.09 * (1 - bounceProgress);
const gapsBefore = [...groupStarts].filter(start => start <= index).length;
const rowX = rowLeft + index * ROW_STEP + gapsBefore * GROUP_GAP;
const landedX = fall.x + fall.drift * (1 - falling);
const landedY = GROUND_Y + fall.height * (1 - falling) + bounce;
const x = lerp(landedX, rowX, arrange) + leave * 0.42;
const y = lerp(landedY, GROUND_Y, arrange) - leave * 0.1;
const z = lerp(fall.z, -0.08, arrange);
piece.group.position.set(x, y, z);
      // 下落时翻滚；收牌阶段贴着地面滑动，并把所有随机倾角平滑旋正
      piece.group.rotation.set(
        lerp((1 - falling) * fall.spin, 0, arrange),
        lerp(fall.yaw, 0, arrange),
        lerp(fall.yaw * 0.28 * (1 - progress), 0, arrange),
      );
piece.group.scale.setScalar(SCALE * (0.9 + progress * 0.1) * (1 - leave * 0.16));
piece.group.visible = active && progress > 0 && elapsed < TIMING.end;
    });
    greenLight.intensity = 13 * (1 - leave);
ambient.intensity = 0.82 * (1 - leave);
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
    tileLayer.setFaces(effectFaces(options, FACES));
active = true;
background.setVisible(true);
    leaving = false;
    startedAt = performance.now();
    greenLight.intensity = 13;
ambient.intensity = 0.82;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-leaving');
    void root.offsetWidth;
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    host.classList.add('mj-ryuuiisou-stage-visible');
    stage.requestRender();
return new Promise((resolve) => { resolvePlay = resolve; });
  }

  function finish() {
    if (!active) return;
active = false;
background.setVisible(false);
    leaving = false;
    greenLight.intensity = 0;
ambient.intensity = 0;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-active', 'is-leaving');
    root.setAttribute('aria-hidden', 'true');
    host.classList.remove('mj-ryuuiisou-stage-visible');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 4.15 : 2.45;
    camera.lookAt(0, 0.28, -0.08);
  }

  function dispose() {
    if (disposed) return;
    finish();
    disposed = true;
    tileLayer.dispose();
    effectStage.dispose();
background.dispose();
ambient.dispose();
    greenLight.dispose();
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x030806,
    get visible() { return active; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
