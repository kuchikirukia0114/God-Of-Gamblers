/**
 * 程序化表面材质（绒布 / 木纹）。
 *
 * 这两种已经有真实 PBR 素材了，所以这里只是**兜底**：
 * 素材加载失败、或者将来新主题没配套贴图时顶上。
 *
 * 两个硬要求：
 *   1. **无缝**：要铺满整张牌桌，接缝看得见就废了
 *   2. **同时给出法线图**：只有颜色图的表面在吹灯下是平的，没有质感
 */

import { createCanvas, mixColor } from './canvas.mjs';
import { createValueNoise, fbm } from './noise.mjs';

/**
 * 绒布（桌布）。
 * 绒毛感靠高频细噪声，大尺度的低频噪声则做出布面的深浅不匀。
 */
export function drawFelt({ size = 512, palette, rng }) {
  const { canvas, ctx } = createCanvas(size, size);
  const S = canvas.width;

  const base = palette.felt ?? '#1f5138';
  const dark = palette.feltDark ?? '#123323';
  const light = palette.feltLight ?? '#2e6f4d';

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);

  const coarse = createValueNoise(rng, 8);
  const fine = createValueNoise(rng, 32);
  const img = ctx.getImageData(0, 0, S, S);
  const data = img.data;

  const baseRgb = toRgb(base);
  const darkRgb = toRgb(dark);
  const lightRgb = toRgb(light);

  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const u = x / S;
      const v = y / S;

      // 低频：布面大范围深浅起伏
      const macro = fbm(coarse, u * 8, v * 8, 3);
      // 高频：绒毛颗粒
      const micro = fine(u * 32, v * 32);

      const t = macro * 0.65 + micro * 0.35;
      const target = t < 0.5 ? darkRgb : lightRgb;
      const w = Math.abs(t - 0.5) * 0.9;

      const i = (y * S + x) * 4;
      data[i] = baseRgb[0] + (target[0] - baseRgb[0]) * w;
      data[i + 1] = baseRgb[1] + (target[1] - baseRgb[1]) * w;
      data[i + 2] = baseRgb[2] + (target[2] - baseRgb[2]) * w;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * 木纹。
 *
 * 原理：年轮 = 沿某个方向的周期性条纹，再用噪声扭曲坐标。
 * 关键是扭曲量不能太大，否则看起来像大理石而不是木头。
 */
export function drawWood({ size = 512, palette, rng }) {
  const { canvas, ctx } = createCanvas(size, size);
  const S = canvas.width;

  const base = palette.wood ?? '#5a3a24';
  const light = palette.woodLight ?? '#8a5c38';
  const dark = mixColor(base, '#0d0b09', 0.45);

  const warp = createValueNoise(rng, 8);
  const grain = createValueNoise(rng, 32);

  const img = ctx.createImageData(S, S);
  const data = img.data;

  const darkRgb = toRgb(dark);
  const lightRgb = toRgb(light);

  // 周期取整数，保证左右边界能接上
  const rings = 9;

  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const u = x / S;
      const v = y / S;

      // 扭曲：让年轮不是直条
      const wobble = (fbm(warp, u * 4, v * 4, 3) - 0.5) * 0.35;
      const ring = Math.sin((u + wobble) * Math.PI * 2 * rings) * 0.5 + 0.5;

      // 顺纹细丝
      const fiber = grain(u * 48, v * 6) * 0.22;

      const t = clamp01(ring * 0.78 + fiber);

      const i = (y * S + x) * 4;
      data[i] = darkRgb[0] + (lightRgb[0] - darkRgb[0]) * t;
      data[i + 1] = darkRgb[1] + (lightRgb[1] - darkRgb[1]) * t;
      data[i + 2] = darkRgb[2] + (lightRgb[2] - darkRgb[2]) * t;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * 从颜色图反推法线图（Sobel 高差法）。
 *
 * 不是物理正确的（真正的法线要从高度场算），
 * 但对绒布、木纹这种「亮处高、暗处低」的材质完全够用，
 * 比给一张平坦的 #8080ff 强很多。
 *
 * 采用 OpenGL 约定（Y 向上），与烘焙素材的 nor_gl 保持一致。
 */
export function normalFromColor(source, strength = 2.2) {
  const S = source.width;
  const { canvas, ctx } = createCanvas(S, source.height);

  const srcCtx = source.getContext('2d');
  const src = srcCtx.getImageData(0, 0, S, source.height).data;
  const out = ctx.createImageData(S, source.height);
  const H = source.height;

  // 亮度取样，边界取模 → 法线图也是无缝的
  const lum = (x, y) => {
    const xx = ((x % S) + S) % S;
    const yy = ((y % H) + H) % H;
    const i = (yy * S + xx) * 4;
    return (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255;
  };

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const tl = lum(x - 1, y - 1);
      const t = lum(x, y - 1);
      const tr = lum(x + 1, y - 1);
      const l = lum(x - 1, y);
      const r = lum(x + 1, y);
      const bl = lum(x - 1, y + 1);
      const b = lum(x, y + 1);
      const br = lum(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      const nx = -dx * strength;
      const ny = -dy * strength;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;

      const i = (y * S + x) * 4;
      out.data[i] = ((nx / len) * 0.5 + 0.5) * 255;
      // OpenGL 约定：绿通道向上为正，所以这里取负
      out.data[i + 1] = ((-ny / len) * 0.5 + 0.5) * 255;
      out.data[i + 2] = ((nz / len) * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }

  ctx.putImageData(out, 0, 0);
  return canvas;
}

/**
 * 生成 ARM 贴图（R=AO, G=Roughness, B=Metalness）。
 * 用颜色图的亮度当 AO，粗糙度给一个带微扰动的基值。
 */
export function armFromColor(source, { roughness = 0.85, metalness = 0 } = {}) {
  const S = source.width;
  const H = source.height;
  const { canvas, ctx } = createCanvas(S, H);

  const src = source.getContext('2d').getImageData(0, 0, S, H).data;
  const out = ctx.createImageData(S, H);

  for (let i = 0; i < src.length; i += 4) {
    const l = (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255;
    // AO：暗处稍微遮蔽得多一点，但不能压到全黑
    out.data[i] = clamp01(0.55 + l * 0.45) * 255;
    out.data[i + 1] = clamp01(roughness + (0.5 - l) * 0.12) * 255;
    out.data[i + 2] = clamp01(metalness) * 255;
    out.data[i + 3] = 255;
  }

  ctx.putImageData(out, 0, 0);
  return canvas;
}

/* ───── 工具 ───── */

function toRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return [128, 128, 128];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
