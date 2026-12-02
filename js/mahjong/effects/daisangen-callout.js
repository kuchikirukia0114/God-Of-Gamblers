/** 大三元：十四张真D牌逐张旋转展开为圆环，随后稳定绕心旋转。*/
import { AmbientLight } from 'three';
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
  '7z', '7z', '7z',
  '6z', '6z', '6z',
  '5z', '5z', '5z',
  '2m', '2m', '2m',
  '8p', '8p',
];
const WORDS_COMPLETE = 2360 + 390;
const HOLD_AFTER_WORDS = 5000;
const TIMING = {
  firstTile: 90,
  stagger: 90,
  orbit: 520,
  spin: 1780,
  spinPeriod: 14000,
  leave: WORDS_COMPLETE + HOLD_AFTER_WORDS,
  end: WORDS_COMPLETE + HOLD_AFTER_WORDS,
};
const SCALE = EFFECT_TILE_SCALE;
const RADIUS = 0.64;
const CENTER_Y = 0.55;
const START_RADIUS = 0.045;
const START_OFFSET = 210 * Math.PI / 180;
const OVERSHOOT = 5 * Math.PI / 180;
const clamp01 = value => Math.max(0, Math.min(1, value));
const easeOut = value => 1 - (1 - value) ** 3;
const lerp = (a, b, t) => a + (b - a) * t;

export function createDaisangenCallout({ host, stage }) {
  // 大三元没有地面、光柱和牌面自发光；中性环境光只保证牌面可见
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene, YAKUMAN_BACKGROUND.daisangen);
  camera.position.set(0, 0.78, 2.45);
  camera.lookAt(0, CENTER_Y, -0.12);
const ambient = new AmbientLight(0xffffff, 1.35);
  scene.add(ambient);
const tileLayer = createEffectTiles({
    stage,
    scene,
    faces: FACES,
    configureMaterial(material) {
      if ('envMapIntensity' in material) material.envMapIntensity = 0.08;
    },
  });
const { pieces } = tileLayer;
  const root = createEffectRoot(host, 'mj-daisangen-fx', `
    <div class="mj-daisangen-fx__title" aria-label="大三元">
      <span class="mj-daisangen-fx__word">大</span>
      <span class="mj-daisangen-fx__word">三</span>
      <span class="mj-daisangen-fx__word">元</span>
    </div>
  `);
let active = false;
let startedAt = 0;
let resolvePlay = null;
let disposed = false;
let leaving = false;
function orbitState(index, elapsed) {
    const count = Math.max(1, pieces.length);
const baseAngle = index * Math.PI * 2 / count;
const raw = clamp01((elapsed - TIMING.firstTile - index * TIMING.stagger) / TIMING.orbit);
if (raw <= 0.68) {
      const progress = easeOut(raw / 0.68);
return {
        angle: lerp(baseAngle - START_OFFSET, baseAngle + OVERSHOOT, progress),
        radius: lerp(START_RADIUS, RADIUS, progress),
        scale: lerp(0.18, 1.04, progress),
        visible: raw > 0,
      };
    }
    const settle = easeOut((raw - 0.68) / 0.32);
return {
      angle: lerp(baseAngle + OVERSHOOT, baseAngle, settle),
      radius: RADIUS,
      scale: lerp(1.04, 1, settle),
      visible: true,
    };
  }

  function layout(elapsed) {
    const spin = Math.max(0, elapsed - TIMING.spin) / TIMING.spinPeriod * Math.PI * 2;
const leave = 0;
    pieces.forEach((piece, index) => {
      const state = orbitState(index, elapsed);
const angle = state.angle + spin;
const x = Math.sin(angle) * state.radius + leave * 0.34;
const y = CENTER_Y + Math.cos(angle) * state.radius - leave * 0.14;
piece.group.position.set(x, y, -0.12);
      // 只让牌的位置绕圆心运动；牌本身始终正立并正对镜头
      piece.group.rotation.set(Math.PI / 2 - 0.035, 0, 0);
piece.group.scale.setScalar(SCALE * state.scale * (1 - leave * 0.18));
piece.group.visible = active && state.visible && elapsed < TIMING.end;
    });
ambient.intensity = 1.35 * (1 - leave);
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
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-leaving');
    void root.offsetWidth;
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    host.classList.add('mj-daisangen-stage-visible');
    stage.requestRender();
return new Promise((resolve) => { resolvePlay = resolve; });
  }

  function finish() {
    if (!active) return;
active = false;
background.setVisible(false);
    leaving = false;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-active', 'is-leaving');
    root.setAttribute('aria-hidden', 'true');
    host.classList.remove('mj-daisangen-stage-visible');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 3.9 : 2.45;
    camera.lookAt(0, CENTER_Y, -0.12);
  }

  function dispose() {
    if (disposed) return;
    finish();
    disposed = true;
    tileLayer.dispose();
    effectStage.dispose();
background.dispose();
ambient.dispose();
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x02020b,
    get visible() { return active; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
