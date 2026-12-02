/**
 * 房间照明。
 *
 * 吊灯的可见模型（灯线、灯罩、灯泡）已经移除，但灯光效果保留：
 * 中央暖色 SpotLight 仍从天花方向照向牌桌，负责桌面层次和阴影。
 * 半球光与环境光负责暗部填充。避免使用额外 PointLight：点光会让每个
 * PBR 材质每像素重复计算，三个弱点光的成本远高于它们的视觉收益。
 */

import {
  SpotLight,
  AmbientLight,
  HemisphereLight,
  Object3D,
  Color,
} from 'three';

import { TABLE } from './layout.mjs';

/** 不再对应可见灯具，只表示中央光源的空间位置 */
const KEY_HEIGHT = 1.95;
const MIN_BRIGHTNESS = 0.6;
const MAX_BRIGHTNESS = 1.2;

export function createLighting({ log, scene, theme, perf, tableHeight = TABLE.height }) {
  let brightness = 1;

  const group = new Object3D();
  group.name = 'lighting';
  scene.add(group);

  /* ═════ 中央暖色聚光（无可见灯具模型） ═════ */

  const spot = new SpotLight(0xffffff, 1);
  spot.position.set(0, KEY_HEIGHT, 0);
  spot.target.position.set(0, tableHeight, 0);
  spot.penumbra = 0.76;
  spot.angle = Math.atan2(0.96, KEY_HEIGHT - tableHeight);
  spot.decay = 2;
  spot.distance = 6.5;
  group.add(spot, spot.target);

  /* ═════ 环境填充 ═════ */

  const hemi = new HemisphereLight(0xffffff, 0xffffff, 1);
  hemi.position.set(0, 2.4, 0);
  group.add(hemi);

  const ambient = new AmbientLight(0xffffff, 1);
  group.add(ambient);

  function applyTheme() {
    const t = theme.get();
    const L = t.light ?? {};
    const warm = new Color(L.lampColor ?? t.color.lamp);
    const ambientColor = new Color(L.ambientColor ?? '#4a4035');

    spot.color = warm;
    // 保留中央光感，但沿用降曝后的强度，不恢复最初刺眼的 5.5 倍版本。
    spot.intensity = (L.lampIntensity ?? 3.2) * 2.5 * brightness;

    hemi.color = new Color('#fff0d5');
    hemi.groundColor = new Color(t.color.wood);
    // 合并原灯泡点光与两侧补光的填充职责，成本远低于三个 PointLight。
    hemi.intensity = 0.46 * brightness;

    ambient.color = ambientColor;
    ambient.intensity = 0.38 * brightness;
  }

  function applyQuality() {
    const p = perf.profile;
    spot.castShadow = p.shadow;

    if (p.shadow) {
      spot.shadow.mapSize.set(p.shadowMapSize, p.shadowMapSize);
      spot.shadow.camera.near = 0.3;
      spot.shadow.camera.far = 3.2;
      spot.shadow.camera.fov = 70;
      // normalBias 原为 6mm，比旧遮挡层与绒布的 4mm 间距还大，
      // 会把地下遮挡面的轮廓推到可见桌面。1.5mm 足以抑制 acne，
      // 又不会造成牌影漂浮或地下几何穿出。
      spot.shadow.bias = -0.00012;
      spot.shadow.normalBias = 0.0015;
      spot.shadow.radius = theme.get().light?.shadowSoftness ?? 4;
    }

  }

  applyTheme();
  applyQuality();

  const offTheme = theme.onChange(() => {
    applyTheme();
    applyQuality();
  });
  const offPerf = perf.onChange(() => {
    applyQuality();
    log.debug(`照明重配（阴影 ${perf.profile.shadow ? '开' : '关'}）`);
  });

  return {
    group,
    spot,

    /**
     * 人工灯光总亮度。范围固定在 60%~120%，防止用户把场景调成全黑
     * 或恢复成最初的严重过曝状态。
     */
    setBrightness(value) {
      const n = Number(value);
      if (!Number.isFinite(n)) return brightness;
      brightness = Math.min(MAX_BRIGHTNESS, Math.max(MIN_BRIGHTNESS, n));
      applyTheme();
      return brightness;
    },

    getBrightness() {
      return brightness;
    },

    count() {
      return group.children.filter((c) => c.isLight && c.visible).length;
    },

    dispose() {
      offTheme();
      offPerf();
      spot.dispose();
      scene.remove(group);
    },
  };
}
