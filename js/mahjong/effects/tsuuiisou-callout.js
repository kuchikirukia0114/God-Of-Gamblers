/** 字一色：十四张真D字牌保持直立，从空中依次落下并组成完整牌型。*/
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

// 沿用空白画布示例：东刻、西刻、发刻、中刻、北对
const FACES = [
  '1z', '1z', '1z',
  '3z', '3z', '3z',
  '6z', '6z', '6z',
  '7z', '7z', '7z',
  '4z', '4z',
];
const SCALE = EFFECT_TILE_SCALE;
const STANDING_X = Math.PI / 2 - 0.035;
const GROUND_Y = TILE.height * SCALE / 2 + 0.004;
const STEP = TILE.width * SCALE * 1.07;
const GROUP_GAP = TILE.width * SCALE * 0.34;
const GROUP_STARTS = new Set([3, 6, 9, 12]);
const GAPS_BEFORE = FACES.map((_, index) => (
  [...GROUP_STARTS].filter(start => start <= index).length
));
const TOTAL_SPAN = STEP * (FACES.length - 1) + GROUP_GAP * GROUP_STARTS.size;
const LEFT = -TOTAL_SPAN / 2;
const TILE_START = 120;
const TILE_STAGGER = 78;
const FALL_DURATION = 1060;
const DROP_HEIGHTS = [1.72, 1.96, 1.81, 2.08, 1.86];
const WORD_START = 2320;
const WORD_STAGGER = 140;
const WORD_DURATION = 560;
const WORD_COMPLETE = WORD_START + WORD_STAGGER * 2 + WORD_DURATION;
const TIMING = {
  leave: WORD_COMPLETE + 5000,
  end: WORD_COMPLETE + 5000,
};
const clamp01 = value => Math.max(0, Math.min(1, value));
const easeIn = value => value * value * value;
const easeOut = value => 1 - (1 - value) ** 3;

export function createTsuuiisouCallout({ host, stage }) {
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene, YAKUMAN_BACKGROUND.tsuuiisou);
  camera.position.set(0, 1.3, 2.45);
  camera.lookAt(0, 0.24, -0.08);

  // 冷蓝环境光与略带青色的主光构成宇宙空间氛围，仍保证字牌牌面清晰
  const ambient = new AmbientLight(0xa9c9ff, 0.76);
const dragonLight = new SpotLight(0x78baff, 12);
  dragonLight.position.set(0.08, 2.25, 1.15);
  dragonLight.target.position.set(0, GROUND_Y, -0.08);
  dragonLight.angle = 0.58;
  dragonLight.penumbra = 0.76;
  dragonLight.decay = 1.2;
  dragonLight.distance = 7;
  dragonLight.castShadow = false;
  scene.add(ambient, dragonLight, dragonLight.target);
const tileLayer = createEffectTiles({
    stage,
    scene,
    faces: FACES,
    configureMaterial(material) {
      if ('envMapIntensity' in material) material.envMapIntensity = 0.18;
    },
  });
const { pieces } = tileLayer;
  const root = createEffectRoot(host, 'mj-tsuuiisou-fx', `
    <div class="mj-tsuuiisou-fx__title" aria-label="字一色">
      <span class="mj-tsuuiisou-fx__word">字</span>
      <span class="mj-tsuuiisou-fx__word">一</span>
      <span class="mj-tsuuiisou-fx__word">色</span>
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
const totalSpan = STEP * (pieces.length - 1) + GROUP_GAP * groupStarts.size;
const left = -totalSpan / 2;
    pieces.forEach((piece, index) => {
      const raw = clamp01((elapsed - TILE_START - index * TILE_STAGGER) / FALL_DURATION);
const fall = easeIn(Math.min(raw / 0.82, 1));
const reboundProgress = clamp01((raw - 0.82) / 0.18);
const rebound = raw < 0.82
        ? 0
        : Math.sin(reboundProgress * Math.PI) * 0.07 * (1 - reboundProgress);
const gapsBefore = [...groupStarts].filter(start => start <= index).length;
const x = left + index * STEP + gapsBefore * GROUP_GAP;
const y = GROUND_Y + DROP_HEIGHTS[index % DROP_HEIGHTS.length] * (1 - fall) + rebound;
const entryTilt = (index % 3 - 1) * 0.055 * (1 - fall);
piece.group.position.set(x + leave * 0.45, y - leave * 0.1, -0.08 - Math.abs(index - 6.5) * 0.002);
piece.group.rotation.set(STANDING_X, entryTilt, entryTilt * 0.7);
piece.group.scale.setScalar(SCALE * (0.92 + raw * 0.08) * (1 - leave * 0.16));
piece.group.visible = active && raw > 0 && elapsed < TIMING.end;
    });
    dragonLight.intensity = 12 * (1 - leave);
ambient.intensity = 0.8 * (1 - leave);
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
    dragonLight.intensity = 12;
ambient.intensity = 0.8;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-leaving');
    void root.offsetWidth;
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    host.classList.add('mj-tsuuiisou-stage-visible');
    stage.requestRender();
return new Promise((resolve) => { resolvePlay = resolve; });
  }

  function finish() {
    if (!active) return;
active = false;
background.setVisible(false);
    leaving = false;
    dragonLight.intensity = 0;
ambient.intensity = 0;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-active', 'is-leaving');
    root.setAttribute('aria-hidden', 'true');
    host.classList.remove('mj-tsuuiisou-stage-visible');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 4.3 : 2.45;
    camera.lookAt(0, 0.24, -0.08);
  }

  function dispose() {
    if (disposed) return;
    finish();
    disposed = true;
    tileLayer.dispose();
    effectStage.dispose();
background.dispose();
ambient.dispose();
    dragonLight.dispose();
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x01040f,
    get visible() { return active; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
