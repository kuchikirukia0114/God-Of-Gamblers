/** 桌心点数：平面 CanvasTexture，便于后续做快速滚动数字；带轻微黑色描边。 */
import {
  CanvasTexture, ClampToEdgeWrapping, DoubleSide, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace,
} from '../../../vendor/three/three.module.js';
import { CENTER_PANEL, MAT_SURFACE_Y, SEAT_ANGLES } from '../layout.js';
import { scorePlacements } from './center-text.js';

const SCORE_TEX_W = 1024;
const SCORE_TEX_H = 256;
const SCORE_FONT_FAMILY = 'Bebas Neue, Arial, Microsoft YaHei, sans-serif';
const SCORE_FONT_SIZE = 224;
const SCORE_LETTER_SPACING = 9;
const SCORE_ROLL_DURATION = 900;
const SCORE_ROLL_STEP_MS = 34;

const SCORE_TONES = Object.freeze({
  normal: ['#fff1a8', '#f3c85d', '#b77822'],
  gain: ['#d5f3b8', '#86cf79', '#4b8d51'],
  loss: ['#f1c2b6', '#d98778', '#9b4c48'],
});

const easeOutCubic = t => 1 - (1 - t) ** 3;

function measureText(ctx, text, letterSpacing = 0) {
  const chars = Array.from(String(text));
  return chars.reduce((sum, char) => sum + ctx.measureText(char).width, 0)
    + Math.max(0, chars.length - 1) * letterSpacing;
}

function drawSpacedText(ctx, text, centerX, y, letterSpacing, method) {
  const chars = Array.from(String(text));
  let x = centerX - measureText(ctx, text, letterSpacing) / 2;
  for (const char of chars) {
    const width = ctx.measureText(char).width;
    ctx[method](char, x + width / 2, y);
    x += width + letterSpacing;
  }
}

function createCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = SCORE_TEX_W;
  canvas.height = SCORE_TEX_H;
  return canvas;
}

export function drawScoreCanvas(canvas, value, tone = 'normal') {
  const ctx = canvas.getContext('2d');
  const text = String(value);
  const colors = SCORE_TONES[tone] ?? SCORE_TONES.normal;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Bebas Neue 只打包了 400 字重；不要请求 500/600 让浏览器合成假粗，
  // 合成字重在斜视角缩小时会明显发糊。
  ctx.font = `400 ${SCORE_FONT_SIZE}px ${SCORE_FONT_FAMILY}`;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  // 不明显的黑色描边：只为提升桌心小字读数，不做夸张外发光。
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(5, 7, 12, 0.72)';
  drawSpacedText(ctx, text, canvas.width / 2, canvas.height / 2 + 10, SCORE_LETTER_SPACING, 'strokeText');

  const fill = ctx.createLinearGradient(0, 18, 0, canvas.height - 16);
  fill.addColorStop(0, colors[0]);
  fill.addColorStop(0.46, colors[1]);
  fill.addColorStop(1, colors[2]);
  ctx.fillStyle = fill;
  drawSpacedText(ctx, text, canvas.width / 2, canvas.height / 2 + 10, SCORE_LETTER_SPACING, 'fillText');

  // 极轻的顶面亮边，替代原凸字高光。
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 249, 213, 0.52)';
  drawSpacedText(ctx, text, canvas.width / 2, canvas.height / 2 + 8, SCORE_LETTER_SPACING, 'strokeText');
  ctx.restore();
}

export function createScoreTexture(value, tone = 'normal') {
  const canvas = createCanvas();
  drawScoreCanvas(canvas, value, tone);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  // 分数贴图在桌面斜视角下属于明显 minify；使用高分辨率画布 + mipmap，
  // 避免直接线性缩采样把细字糊成一团。
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.userData.canvas = canvas;
  return texture;
}

export function createCenterScores({ anisotropy = 1 } = {}) {
  const group = new Group();
  group.name = 'center-scores';
  group.position.y = MAT_SURFACE_Y + CENTER_PANEL.thickness + CENTER_PANEL.faceLift + 0.00022;

  // Canvas 字本身没有实体凸起的侧壁厚度；贴图平面要比原凸字占位稍大，
  // 否则在俯视机位下会显得过小。位置仍由 scorePlacements 决定，不外移。
  const scoreHeight = CENTER_PANEL.half * CENTER_PANEL.scoreFont * 1.28;
  const scoreWidth = CENTER_PANEL.score.maxWidth * 1.22;
  const geometry = new PlaneGeometry(scoreWidth, scoreHeight);
  // PlaneGeometry 默认在 XY 面；转到桌面 XZ 面。四家朝向仍由 mesh.rotation.y 控制。
  geometry.rotateX(-Math.PI / 2);

  const slots = SEAT_ANGLES.map((angle, seat) => {
    const texture = createScoreTexture('25000');
    texture.anisotropy = anisotropy;
    const material = new MeshBasicMaterial({
      map: texture,
      transparent: true,
      toneMapped: false,
      side: DoubleSide,
      depthWrite: false,
      depthTest: false,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = `center-score-${seat}`;
    mesh.rotation.y = angle;
    mesh.renderOrder = 30;
    mesh.visible = false;
    group.add(mesh);
    return { mesh, material, texture, text: null, tone: 'normal' };
  });

  let disposed = false;
  let rollTimer = 0;

  function setSlotText(slot, text, tone = 'normal') {
    if (slot.text === text && slot.tone === tone) return;
    drawScoreCanvas(slot.texture.userData.canvas, text, tone);
    slot.texture.needsUpdate = true;
    slot.mesh.userData.text = text;
    slot.mesh.userData.tone = tone;
    slot.mesh.visible = true;
    slot.text = text;
    slot.tone = tone;
  }

  function stopRoll() {
    clearInterval(rollTimer);
    rollTimer = 0;
  }

  return {
    group,
    update(state) {
      if (disposed) return;
      if (rollTimer) return;
      for (const p of scorePlacements(state, CENTER_PANEL.scoreRadius)) {
        const slot = slots[p.seat];
        const hasDeltas = state.result?.kind === 'win' || state.result?.kind === 'draw';
        const delta = hasDeltas ? Number(state.result.deltas?.[p.seat]) || 0 : 0;
        const baseScore = (Number(state.players[p.seat]?.score) || 0) - delta;
        const text = hasDeltas ? String(baseScore) : p.text;
        setSlotText(slot, text, 'normal');
        slot.mesh.position.set(p.x, 0, p.z);
      }
    },
    animateDeltas(state, { scoresAreFinal = true, duration = SCORE_ROLL_DURATION, stepMs = SCORE_ROLL_STEP_MS, requestRender = null } = {}) {
      stopRoll();
      if (disposed || !['win', 'draw'].includes(state.result?.kind) || !state.result.deltas) return Promise.resolve(false);
      const placements = scorePlacements(state, CENTER_PANEL.scoreRadius);
      const tracks = placements.map((p) => {
        const delta = Number(state.result.deltas[p.seat]) || 0;
        const finalScore = Number(state.players[p.seat]?.score) || 0;
        const from = scoresAreFinal ? finalScore - delta : finalScore;
        const to = scoresAreFinal ? finalScore : finalScore + delta;
        const tone = delta > 0 ? 'gain' : delta < 0 ? 'loss' : 'normal';
        return { ...p, from, to, delta, tone };
      });
      for (const track of tracks) {
        const slot = slots[track.seat];
        slot.mesh.position.set(track.x, 0, track.z);
        setSlotText(slot, String(track.from), track.tone);
      }
      requestRender?.();
      const startedAt = performance.now();
      return new Promise((resolve) => {
        rollTimer = setInterval(() => {
          if (disposed) {
            stopRoll();
            resolve(false);
            return;
          }
          const progress = Math.min(1, (performance.now() - startedAt) / duration);
          const eased = easeOutCubic(progress);
          for (const track of tracks) {
            const value = progress >= 1
              ? track.to
              : Math.round((track.from + (track.to - track.from) * eased) / 100) * 100;
            setSlotText(slots[track.seat], String(value), track.tone);
          }
          requestRender?.();
          if (progress < 1) return;
          stopRoll();
          resolve(true);
        }, stepMs);
      });
    },
    getDiagnostics: () => ({
      style: 'canvas-flat',
      outline: 'subtle-black',
      textureSize: [SCORE_TEX_W, SCORE_TEX_H],
      texts: slots.map(slot => slot.text),
      tones: slots.map(slot => slot.tone),
      rolling: Boolean(rollTimer),
    }),
    dispose() {
      if (disposed) return;
      disposed = true;
      stopRoll();
      for (const slot of slots) {
        slot.texture.dispose();
        slot.material.dispose();
      }
      geometry.dispose();
      group.removeFromParent();
    },
  };
}
