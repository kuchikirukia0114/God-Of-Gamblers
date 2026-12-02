/** 清老头：一条直立混杂牌排整体坠地，杂牌被震飞，只留下并合拢清老头牌型。*/
import { AmbientLight, SpotLight } from 'three';
import { TILE } from '../layout.js';
import {
  createEffectRoot,
  createEffectStage,
  createEffectSceneBackground,
  YAKUMAN_BACKGROUND,
  createEffectTiles,
  EFFECT_TILE_SCALE,
} from './shared.js';

// 测试模式下使用的合法清老头目标牌；正式和牌会替换为本局真实牌面
const TARGET_FACES = [
  '1p', '1p', '1p',
  '9p', '9p', '9p',
  '1s', '1s', '1s',
  '1m', '1m', '1m',
  '9s', '9s',
];

// 原版筛牌演出张杂牌。它们只参与坠落与震飞，不进入最终和牌
const JUNK_FACES = ['4m', '6p', '2s', '5z', '8m', '3p', '7s', '6z'];

// 原版14张目标牌在混杂牌列中的顺序；keepRank仍指向最终真实牌列的位置
const TARGET_SOURCE_ORDER = [0, 6, 3, 9, 1, 12, 7, 4, 10, 2, 13, 5, 8, 11];

// 杂牌受到中心冲击后向左右、前后和上方飞散
const BLASTS = [
  { vx: -1.42, vy: 1.05, vz: 0.38, rx: -7.2, ry: 4.1, rz: -3.4 },
  { vx: -1.05, vy: 1.38, vz: -0.56, rx: 6.5, ry: -4.8, rz: 4.2 },
  { vx: -0.72, vy: 0.92, vz: 0.82, rx: -5.8, ry: 5.5, rz: -4.7 },
  { vx: -0.38, vy: 1.55, vz: -0.72, rx: 7.8, ry: 3.7, rz: 5.1 },
  { vx: 0.46, vy: 1.46, vz: 0.76, rx: -7.1, ry: -4.4, rz: 4.8 },
  { vx: 0.78, vy: 0.98, vz: -0.86, rx: 6.2, ry: 5.2, rz: -4.1 },
  { vx: 1.12, vy: 1.32, vz: 0.54, rx: -6.8, ry: -5.7, rz: 3.9 },
  { vx: 1.5, vy: 1.08, vz: -0.42, rx: 7.5, ry: 4.6, rz: -5.2 },
];
const SCALE = EFFECT_TILE_SCALE;
const DROP_START = 120;
const DROP_DURATION = 1050;
const BLAST_START = DROP_START + DROP_DURATION;
const BLAST_DURATION = 1050;
const ARRANGE_START = BLAST_START + 180;
const ARRANGE_DURATION = 880;
const DROP_HEIGHT = 1.82;
const STANDING_X = Math.PI / 2 - 0.035;
const WORD_START = 2780;
const WORD_STAGGER = 210;
const WORD_DURATION = 430;
const WORD_COMPLETE = WORD_START + WORD_STAGGER * 2 + WORD_DURATION;
const TIMING = {
  leave: WORD_COMPLETE + 5000,
  end: WORD_COMPLETE + 5000,
};
// 牌直立时，世界Y方向对应牌高，而不是平躺时的牌厚
const STANDING_GROUND_Y = TILE.height * SCALE / 2 + 0.004;
const DROP_STEP = TILE.width * SCALE * 0.86;
const ROW_STEP = TILE.width * SCALE * 1.07;
const GROUP_GAP = TILE.width * SCALE * 0.3;
const clamp01 = value => Math.max(0, Math.min(1, value));
const easeIn = value => value * value * value;
const easeOut = value => 1 - (1 - value) ** 3;
const smoothstep = value => value * value * (3 - 2 * value);
const lerp = (from, to, progress) => from + (to - from) * progress;

export function createChinroutouCallout({ host, stage }) {
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene, YAKUMAN_BACKGROUND.common);
  camera.position.set(0, 1.42, 2.55);
  camera.lookAt(0, 0.25, -0.08);
const ambient = new AmbientLight(0xfff4e8, 0.74);
const impactLight = new SpotLight(0xffca96, 13);
impactLight.position.set(0.12, 2.25, 1.15);
impactLight.target.position.set(0, 0, -0.08);
impactLight.angle = 0.58;
impactLight.penumbra = 0.72;
impactLight.decay = 1.2;
impactLight.distance = 7;
impactLight.castShadow = false;
  scene.add(ambient, impactLight, impactLight.target);

  /**
   * 将真实目标牌张原版杂牌交错4张时严格复原原始“每两张目标牌夹一张杂牌”顺序；
   * 158张时仍固张杂牌，并把额外杠牌均匀放入七段目标牌中   */
  function createEntries(tiles = null) {
    const targets = tiles?.length
      ? tiles.map((tile, keepRank) => ({ face: tile.face, keepRank }))
      : TARGET_FACES.map((face, keepRank) => ({ face, keepRank }));
const sourceOrder = [
      ...TARGET_SOURCE_ORDER.filter(index => index < targets.length),
      ...Array.from({ length: Math.max(0, targets.length - TARGET_SOURCE_ORDER.length) }, (_, i) => i + TARGET_SOURCE_ORDER.length),
    ];
const orderedTargets = sourceOrder.map(index => targets[index]);
const base = Math.floor(orderedTargets.length / 7);
const extra = orderedTargets.length % 7;
const entries = [];
let cursor = 0;
    for (let section = 0; section < 7; section += 1) {
      entries.push({ face: JUNK_FACES[section], blast: section });
const count = base + (section < extra ? 1 : 0);
      entries.push(...orderedTargets.slice(cursor, cursor + count));
      cursor += count;
    }
    entries.push({ face: JUNK_FACES[7], blast: 7 });
return entries;
  }

  let activeEntries = createEntries();
const tileLayer = createEffectTiles({
    stage,
    scene,
    faces: activeEntries.map(entry => entry.face),
    configureMaterial(material) {
      if ('envMapIntensity' in material) material.envMapIntensity = 0.12;
    },
  });
const { pieces } = tileLayer;
  const root = createEffectRoot(host, 'mj-chinroutou-fx', `
    <div class="mj-chinroutou-fx__title" aria-label="清老头">
      <span class="mj-chinroutou-fx__word">清</span>
      <span class="mj-chinroutou-fx__word">老</span>
      <span class="mj-chinroutou-fx__word">头</span>
    </div>
  `);
let active = false;
let startedAt = 0;
let resolvePlay = null;
let disposed = false;
let leaving = false;
function dropState(elapsed) {
    const progress = clamp01((elapsed - DROP_START) / DROP_DURATION);
const fall = easeIn(Math.min(progress / 0.84, 1));
const reboundProgress = clamp01((progress - 0.84) / 0.16);
const rebound = progress < 0.84 ? 0 : Math.sin(reboundProgress * Math.PI) * 0.055 * (1 - reboundProgress);
return { progress, fall, rebound };
  }

  function layout(elapsed) {
    const arrange = smoothstep(clamp01((elapsed - ARRANGE_START) / ARRANGE_DURATION));
const leave = 0;
const targets = activeEntries.filter(entry => entry.keepRank != null).sort((a, b) => a.keepRank - b.keepRank);
const groupStarts = [];
    targets.forEach((entry, index) => {
      if (index > 0 && entry.face !== targets[index - 1].face) groupStarts.push(index);
    });
const dropLeft = -DROP_STEP * (pieces.length - 1) / 2;
const rowSpan = ROW_STEP * (targets.length - 1) + GROUP_GAP * groupStarts.length;
const rowLeft = -rowSpan / 2;
    pieces.forEach((piece, index) => {
      const entry = activeEntries[index];
const { progress, fall, rebound } = dropState(elapsed);
const landedX = dropLeft + index * DROP_STEP;
const landedZ = -0.08;
let x = landedX;
let y = STANDING_GROUND_Y + DROP_HEIGHT * (1 - fall) + rebound;
let z = landedZ;
let rotationX = STANDING_X;
let rotationY = 0;
let rotationZ = 0;
let visible = progress > 0;
if (entry.keepRank != null) {
        const gapsBefore = groupStarts.filter(start => start <= entry.keepRank).length;
const rowX = rowLeft + entry.keepRank * ROW_STEP + gapsBefore * GROUP_GAP;
        // 目标牌留在地面，在杂牌飞散时贴地滑入最终真实牌型
        x = lerp(landedX, rowX, arrange) + leave * 0.45;
y = lerp(y, STANDING_GROUND_Y, arrange);
z = lerp(landedZ, -0.08, arrange);
      } else if (elapsed >= BLAST_START) {
        const blast = BLASTS[entry.blast];
const seconds = (elapsed - BLAST_START) / 1000;
const blastProgress = clamp01((elapsed - BLAST_START) / BLAST_DURATION);
x = landedX + blast.vx * seconds;
y = STANDING_GROUND_Y + blast.vy * seconds - 1.9 * seconds * seconds;
z = landedZ + blast.vz * seconds;
        rotationX = STANDING_X + blast.rx * seconds;
        rotationY = blast.ry * seconds;
        rotationZ = blast.rz * seconds;
        visible = blastProgress < 1 && y > -0.35;
      }

      y -= leave * 0.1;
piece.group.position.set(x, y, z);
piece.group.rotation.set(rotationX, rotationY, rotationZ);
piece.group.scale.setScalar(SCALE * (0.92 + progress * 0.08) * (1 - leave * 0.16));
piece.group.visible = active && visible && elapsed < TIMING.end;
    });

    // 砸地瞬间有一个短促暖色闪光，随后回到柔和照明
    const impactPulse = Math.max(0, 1 - Math.abs(elapsed - BLAST_START) / 190);
impactLight.intensity = (13 + impactPulse * 10) * (1 - leave);
ambient.intensity = 0.74 * (1 - leave);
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
    activeEntries = createEntries(options.tiles);
    tileLayer.setFaces(activeEntries.map(entry => entry.face));
active = true;
background.setVisible(true);
    leaving = false;
    startedAt = performance.now();
impactLight.intensity = 13;
ambient.intensity = 0.74;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-leaving');
    void root.offsetWidth;
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    host.classList.add('mj-chinroutou-stage-visible');
    stage.requestRender();
return new Promise((resolve) => { resolvePlay = resolve; });
  }

  function finish() {
    if (!active) return;
active = false;
background.setVisible(false);
    leaving = false;
impactLight.intensity = 0;
ambient.intensity = 0;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-active', 'is-leaving');
    root.setAttribute('aria-hidden', 'true');
    host.classList.remove('mj-chinroutou-stage-visible');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 5.4 : 2.55;
    camera.lookAt(0, 0.25, -0.08);
  }

  function dispose() {
    if (disposed) return;
    finish();
    disposed = true;
    tileLayer.dispose();
    effectStage.dispose();
background.dispose();
ambient.dispose();
impactLight.dispose();
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x070605,
    get visible() { return active; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
