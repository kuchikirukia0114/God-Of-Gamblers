/**
 * 环境光（HDRI）。
 *
 * 作用：给黄铜、酒杯、筹码金属边提供**有层次的反射**。
 * 只靠点光源的金属会像塑料，因为金属的质感几乎完全来自环境反射。
 *
 * 两条路径：
 *   1. 有 HDRI 且画质够 → RGBELoader 读 .hdr → PMREM 预处理
 *   2. 否则 → 程序化生成一张暖色渐变环境图
 *
 * 为什么必须过 PMREMGenerator：
 *   MeshStandardMaterial 的粗糙反射需要一组预先模糊好的 mipmap。
 *   直接把等矩形贴图当 envMap 在新版 three 里会报错，
 *   即使不报错，粗糙表面也只会反射出锜齿噪点。
 *
 * 阶段 4 只用 scene.environment（反射），**不用 scene.background** ——
 * 我们有真实房间四壁，让酒馆全景图当背景会直接穿帮。
 */

import {
  PMREMGenerator,
  DataTexture,
  EquirectangularReflectionMapping,
  FloatType,
  RGBAFormat,
  LinearFilter,
} from 'three';

import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const TIER_ORDER = { low: 0, medium: 1, high: 2 };

export async function setupEnvironment({ log, renderer, scene, assets, perf, theme }) {
  const pmrem = new PMREMGenerator(renderer);
  // 预编译等矩形着色器：不做的话第一次 fromEquirectangular 会卡一下
  pmrem.compileEquirectangularShader();

  let source = 'procedural';
  let envRT = null;

  const url = assets.envHdriUrl?.();
  const minTier = assets.envMinTier?.() ?? 'medium';
  const tierOk = (TIER_ORDER[perf.tier] ?? 0) >= (TIER_ORDER[minTier] ?? 1);

  if (url && tierOk) {
    try {
      const hdr = await new RGBELoader().loadAsync(url);
      hdr.mapping = EquirectangularReflectionMapping;
      envRT = pmrem.fromEquirectangular(hdr);
      // 原图用完就可以丢，PMREM 产物已经是独立的纹理
      hdr.dispose();
      source = 'hdri';
      log.info('环境光：HDRI 已加载');
    } catch (err) {
      log.warn('HDRI 加载失败，改用程序化环境图', err?.message ?? err);
    }
  } else if (url && !tierOk) {
    log.info(`环境光：画质为 ${perf.tier}，跳过 HDRI（需 ${minTier} 以上）`);
  }

  if (!envRT) {
    const fake = proceduralEnv(theme.get().color);
    envRT = pmrem.fromEquirectangular(fake);
    fake.dispose();
    source = 'procedural';
  }

  scene.environment = envRT.texture;
  // 默认 1.0 会让房间整体偏亮，失去“四周暗下去”的对比。
  // 0.34 只够给金属一点反射，不抬整体亮度。
  scene.environmentIntensity = 0.34;

  return {
    source,
    get intensity() {
      return scene.environmentIntensity;
    },
    setIntensity(v) {
      scene.environmentIntensity = Math.max(0, Math.min(2, v));
    },
    dispose() {
      scene.environment = null;
      envRT?.dispose();
      pmrem.dispose();
    },
  };
}

/**
 * 程序化环境图：上暖下暗的等矩形渐变，顶部加一块亮斑充当吹灯。
 *
 * 用 FloatType 而不是 8 位：
 *   环境图的意义就在于有**超过 1.0 的亮部**。
 *   8 位图最高只能到 1.0，金属反射出来就是一片死灰。
 *   这里把灯区给到 6.0，金属边才能撑出亮点。
 *
 * 尺寸只要 64×32 —— 反正要过 PMREM 模糊，细节完全浪费。
 */
function proceduralEnv(palette) {
  const W = 64;
  const H = 32;
  const data = new Float32Array(W * H * 4);

  const lamp = hexToLinear(palette.lamp ?? '#ffd9a0');
  const void_ = hexToLinear(palette.void ?? '#0d0b09');
  const wood = hexToLinear(palette.wood ?? '#5a3a24');

  for (let y = 0; y < H; y += 1) {
    // v: 0 = 天顶，1 = 地面
    const v = y / (H - 1);

    for (let x = 0; x < W; x += 1) {
      const i = (y * W + x) * 4;

      let r;
      let g;
      let b;

      if (v < 0.28) {
        // 上方：吹灯区，亮且暖，亮度远超 1.0
        const t = 1 - v / 0.28;
        const gain = 0.35 + t * t * 5.6;
        r = lamp[0] * gain;
        g = lamp[1] * gain;
        b = lamp[2] * gain;
      } else if (v < 0.62) {
        // 中部：护墙板的木色反光
        const t = (v - 0.28) / 0.34;
        r = mix(lamp[0] * 0.30, wood[0] * 0.42, t);
        g = mix(lamp[1] * 0.30, wood[1] * 0.42, t);
        b = mix(lamp[2] * 0.30, wood[2] * 0.42, t);
      } else {
        // 下方：地面，基本没光
        const t = (v - 0.62) / 0.38;
        r = mix(wood[0] * 0.42, void_[0], t);
        g = mix(wood[1] * 0.42, void_[1], t);
        b = mix(wood[2] * 0.42, void_[2], t);
      }

      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 1;
    }
  }

  const tex = new DataTexture(data, W, H, RGBAFormat, FloatType);
  tex.mapping = EquirectangularReflectionMapping;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

/**
 * #rrggbb → 线性空间 [r,g,b]。
 *
 * 为什么要转线性：主题色是设计稿里的 sRGB 值，
 * 而环境图里存的必须是线性光照强度。直接用 sRGB 值会偏亮。
 */
function hexToLinear(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return [0.5, 0.5, 0.5];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map(srgbToLinear);
}

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
