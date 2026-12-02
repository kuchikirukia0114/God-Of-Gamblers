/** 四杠子：十八张真D牌沿浅弧背面站立，再由右向左依次向前倒下。*/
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

// 四组杠牌与一对将牌，8张实体牌
const FACES = [
  '1p', '1p', '1p', '1p',
  '9p', '9p', '9p', '9p',
  '1m', '1m', '1m', '1m',
  '9s', '9s', '9s', '9s',
  '5z', '5z',
];
const SCALE = EFFECT_TILE_SCALE;
const TILE_W = TILE.width * SCALE;
const TILE_H = TILE.height * SCALE;
const TILE_D = TILE.depth * SCALE;
const STEP = TILE_W * 1.075;
const TOTAL_SPAN = STEP * (FACES.length - 1);
const LEFT = -TOTAL_SPAN / 2;
const FLOOR_Y = 0.006;
const STAND_ANGLE = -Math.PI / 2;
const FALL_START = 620;
const FALL_STAGGER = 92;
const FALL_DURATION = 620;
const LAST_FALL_END = FALL_START + FALL_STAGGER * (FACES.length - 1) + FALL_DURATION;
const WORD_START = LAST_FALL_END + 260;
const WORD_STAGGER = 150;
const WORD_DURATION = 420;
const WORD_COMPLETE = WORD_START + WORD_STAGGER * 2 + WORD_DURATION;
const TIMING = {
  leave: WORD_COMPLETE + 5000,
  end: WORD_COMPLETE + 5000,
};
const clamp01 = value => Math.max(0, Math.min(1, value));
const easeInOut = value => value < 0.5
  ? 4 * value ** 3
  : 1 - ((-2 * value + 2) ** 3) / 2;
const easeOut = value => 1 - (1 - value) ** 3;

/**
 * 横向浅U弧。中央更靠近镜头、两端稍远，屏幕上形成参考图的环抱构图 * 返回弧线深度以及切线对应的Y轴朝向角 */
function arcAt(index) {
  const x = LEFT + index * STEP;
const normalized = x / (TOTAL_SPAN / 2);
const z = 0.11 - normalized ** 2 * 0.25;
const dzdx = -0.5 * normalized / (TOTAL_SPAN / 2);
return { x, z, yaw: -Math.atan2(dzdx, 1) };
}

/** 先快速倾倒，末段轻微回弹后完全贴地。*/
function fallAngle(progress) {
  if (progress <= 0) return STAND_ANGLE;
if (progress >= 1) return 0;
const base = STAND_ANGLE * (1 - easeInOut(progress));
const rebound = progress > 0.76
    ? Math.sin(((progress - 0.76) / 0.24) * Math.PI) * 0.045
    : 0;
return base + rebound;
}

export function createSuukantsuCallout({ host, stage }) {
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene, YAKUMAN_BACKGROUND.suukantsu);
  camera.position.set(0, 1.18, 2.72);
  camera.lookAt(0, 0.22, -0.03);
const ambient = new AmbientLight(0xfff8fc, 0.82);
const magentaLight = new SpotLight(0xffa0d5, 9);
  magentaLight.position.set(0.65, 2.2, 1.35);
  magentaLight.target.position.set(0, 0.12, 0);
  magentaLight.angle = 0.65;
  magentaLight.penumbra = 0.78;
  magentaLight.decay = 1.2;
  magentaLight.distance = 7;
  magentaLight.castShadow = false;
const violetLight = new SpotLight(0xc5baff, 3.5);
  violetLight.position.set(-1.05, 1.45, 0.8);
  violetLight.target.position.set(0, 0.08, 0);
  violetLight.angle = 0.78;
  violetLight.penumbra = 0.82;
  violetLight.decay = 1.2;
  violetLight.distance = 6;
  violetLight.castShadow = false;
  scene.add(ambient, magentaLight, magentaLight.target, violetLight, violetLight.target);
const tileLayer = createEffectTiles({
    stage,
    scene,
    faces: FACES,
    configureMaterial(material) {
      if ('envMapIntensity' in material) material.envMapIntensity = 0.16;
    },
  });
const { pieces } = tileLayer;
  const root = createEffectRoot(host, 'mj-suukantsu-fx', `
    <div class="mj-suukantsu-fx__title" aria-label="四杠子">
      <span class="mj-suukantsu-fx__word">四</span>
      <span class="mj-suukantsu-fx__word">杠</span>
      <span class="mj-suukantsu-fx__word">子</span>
    </div>
  `);
let active = false;
let startedAt = 0;
let resolvePlay = null;
let disposed = false;
let wordsShown = false;
let leaving = false;
function layout(elapsed) {
    const leave = 0;
const totalSpan = STEP * (pieces.length - 1);
const left = -totalSpan / 2;
    pieces.forEach((piece, index) => {
      // 最右牌order=0，冲击波向左推进
      const order = pieces.length - 1 - index;
const progress = clamp01((elapsed - FALL_START - order * FALL_STAGGER) / FALL_DURATION);
const angle = fallAngle(progress);
const arc = arcAt(index + (LEFT - left) / STEP);
      // 围绕牌的下方长边旋转：站立时中心抬高，倒平时中心向镜头推进半张牌高
      const centerY = FLOOR_Y
        + (-Math.sin(angle) * TILE_H + Math.cos(angle) * TILE_D) / 2;
const forward = Math.cos(angle) * TILE_H / 2;
piece.group.position.set(
        arc.x + leave * 0.52,
        centerY - leave * 0.1,
        arc.z + forward,
      );
piece.group.rotation.order = 'YXZ';
piece.group.rotation.set(angle, arc.yaw, 0);
piece.group.scale.setScalar(SCALE * (1 - leave * 0.16));
piece.group.visible = active && elapsed < TIMING.end;
    });

    magentaLight.intensity = 9 * (1 - leave);
    violetLight.intensity = 3.5 * (1 - leave);
ambient.intensity = 0.82 * (1 - leave);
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
    tileLayer.setFaces(effectFaces(options, FACES));
active = true;
background.setVisible(true);
    leaving = false;
    wordsShown = false;
    startedAt = performance.now();
    magentaLight.intensity = 9;
    violetLight.intensity = 3.5;
ambient.intensity = 0.82;
    root.classList.remove('has-words', 'is-leaving');
    void root.offsetWidth;
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    host.classList.add('mj-suukantsu-stage-visible');
    layout(0);
    stage.requestRender();
return new Promise((resolve) => { resolvePlay = resolve; });
  }

  function finish() {
    if (!active) return;
active = false;
background.setVisible(false);
    leaving = false;
    magentaLight.intensity = 0;
    violetLight.intensity = 0;
ambient.intensity = 0;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-active', 'has-words', 'is-leaving');
    root.setAttribute('aria-hidden', 'true');
    host.classList.remove('mj-suukantsu-stage-visible');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 4.65 : 2.72;
    camera.lookAt(0, 0.22, -0.03);
  }

  function dispose() {
    if (disposed) return;
    finish();
    disposed = true;
    tileLayer.dispose();
    effectStage.dispose();
background.dispose();
ambient.dispose();
    magentaLight.dispose();
    violetLight.dispose();
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x050309,
    get visible() { return active; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
