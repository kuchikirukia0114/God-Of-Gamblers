/**
 * 和室照明。
 *
 * 四盏光，各有分工：
 *   主聚光  屋里的灯。从天花高度照向桌心，只在「开灯」模式下亮
 *   天光      屋外的光。从障子那一侧斜射，在「天光」模式下是主光
 *   半球光    天顶 / 地面反光的色彩关系
 *   环境光    只托最深的暗部，避免桌下死黑
 *
 * 为什么不用点光阵列：
 *   每盏点光都让每个 PBR 像素多算一轮光照。四盏弱点光的成本
 *   远高于它们的视觉收益，而且会把层次洗平。
 *
 * 这里不放任何可见模型。和室的灯具由房间模型自己提供，
 * 我们只出光；再加一个自己搭的纸罩灯只会和模型打架。
 *
 * ────────────────────────────────────────────────────
 * 两种互斐的照明模式（参数表在 layout.js 的 LIGHT_MODES）：
 *
 *   daylight  屋外天光照进来。灯全关，方向光当主光并负责投影。
 *   lamp      关窗开灯。聚光当主光并投影，天光降到只够勾出障子轮廓，
 *             屋外的天空同时被压暗压蓝（否则屋里点灯、窗外大白天）。
 *
 * 模式切换时会改动强度、颜色、阴影归属三组东西。
 * 尤其是阴影：白天把聚光关了，若不让方向光接手投影，
 * 桌上的牌会一点阴影都没有、彻底变成贴纸。
 *
 * 为什么泛光细水长流地压低（房间“偏亮”的根因）：
 *   hemi 与 ambient 都是**无方向**的，它们把每个面都抬到同一个底亮度，
 *   于是墙角、桌下、天花全都均匀地亮——看上去“亮”，其实是“没有明暗”。
 *   真实和室的亮度全部来自障子那一面，进屋之后迅速衰减。
 */

import {
  Object3D,
  SpotLight,
  DirectionalLight,
  HemisphereLight,
  AmbientLight,
  Color,
} from 'three';

import {
  ROOM,
  MAT_SURFACE_Y,
  LIGHT_MODES,
  DEFAULT_LIGHT_MODE,
  SUN_SHADOW_RADIUS,
} from './layout.js';

/**
 * 主聚光的悬挂高度。
 *
 * 不对应任何可见灯具，只是「光从多高照下来」。
 * 保持在离桌面约 1.2m，光斑大小和阴影软硬都是按这个距离调的。
 */
const LAMP_Y = 1.62;

/**
 * 障子天光的方向。
 *
 * 必须和两件事同时对齐：模型里真正的采光面，以及屋外 HDR 的太阳。
 *
 * 房间转了半圈（ROOM_MODEL.rotationY），障子从 +Z 换到了 **-Z**，
 * 所以光必须从 -Z 逆射进来。上一版是 (1.1, 2.4, 4.6) 从 +Z 打，
 * 不改的话光会从实墙那侧穿进来，而障子自己反而是暗的——
 * 开着窗却背光，一眼就假。
 *
 * 逆光是有意的：障子在玩家对面，天光从对面照过来，
 * 牌的阴影就往玩家这侧倒、牌顶边缘吃到一道亮边。
 * 这是对局近景的主要收益；障子本身在当前取景范围之外。
 *
 * 仰角约 20°，对应 HDR 里实测的太阳高度（见 manifest 的 sunElevation）；
 * 侧偏一点取自 sunU=0.599，否则正对着射会没有侧向层次。
 */
const SKY_LIGHT_POS = [-1.6, 2.0, -4.6];

export function createLighting({ scene, renderer = null, state }) {
  const group = new Object3D();
  group.name = 'mahjong-lighting';
  scene.add(group);

  /* ═════ 主聚光（屋里的灯）═════ */

  const spot = new SpotLight(0xffe9c4, 1);
  spot.position.set(0, LAMP_Y, 0);
  spot.target.position.set(0, MAT_SURFACE_Y, 0);
  // angle 按“要盖住多大一块桌面”反推，而不是拍个角度：
  // 比桌子略大（半径 0.78），让光斑边缘落在地面而不是桌沿上。
  spot.angle = Math.atan2(0.78, LAMP_Y - MAT_SURFACE_Y);
  spot.penumbra = 0.72;
  spot.decay = 2;
  spot.distance = 5.5;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.camera.near = 0.2;
  spot.shadow.camera.far = 4;
  // normalBias 防止平面自遮蔽产生的斑马纹（shadow acne）
  spot.shadow.normalBias = 0.018;
  spot.shadow.bias = -0.0004;
  group.add(spot, spot.target);

  /* ═════ 障子天光（屋外的光）═════ */

  const sky = new DirectionalLight(0xe8eeff, 1);
  sky.position.set(...SKY_LIGHT_POS);
  sky.target.position.set(0, MAT_SURFACE_Y, 0);

  /*
   * 方向光的阴影相机是**正交**的，必须手动收紧范围。
   *
   * 默认 ±5 意味着 1024 的阴影图要摊在 10m 上，9.8mm/像素，
   * 而牌宽只有 20mm——一张牌的影子只占 2 个像素，糊得看不出形状。
   * 收到 ±1.1m 后是 2.1mm/像素，一张牌约 9 像素。
   *
   * near/far 沿光的视线算：光在 (-1.6, 2.0, -4.6)、看向桌心，
   * 距离约 5.3m，所以取 2.5~8.5 能把桌面上下都包进去。
   */
  sky.shadow.mapSize.set(1024, 1024);
  sky.shadow.camera.left = -SUN_SHADOW_RADIUS;
  sky.shadow.camera.right = SUN_SHADOW_RADIUS;
  sky.shadow.camera.top = SUN_SHADOW_RADIUS;
  sky.shadow.camera.bottom = -SUN_SHADOW_RADIUS;
  sky.shadow.camera.near = 2.5;
  sky.shadow.camera.far = 8.5;
  sky.shadow.normalBias = 0.012;
  sky.shadow.bias = -0.0003;
  sky.shadow.camera.updateProjectionMatrix();

  group.add(sky, sky.target);

  /* ═════ 环境填充 ═════ */

  const hemi = new HemisphereLight(0xfff2d8, 0xa8905c, 1);
  hemi.position.set(0, ROOM.height, 0);
  group.add(hemi);

  const ambient = new AmbientLight(0xffffff, 1);
  group.add(ambient);

  /* ═════ 模式与亮度 ═════ */

  let modeId = LIGHT_MODES[state.lightMode] ? state.lightMode : DEFAULT_LIGHT_MODE;
  let brightness = state.brightness ?? 1;

  /**
   * 把当前模式的参数 × 亮度系数，写到四盏灯上。
   *
   * 强度、颜色、阴影归属三组一起刷，不分几个函数——
   * 分开写很容易出现“改了强度忘了改颜色”，
   * 而那种错在画面上只是“有点怪”，很难定位。
   */
  function apply() {
    const m = LIGHT_MODES[modeId];
    /*
     * 亮度缩放当前模式的**直接光与填充光**（spot/sky/hemi/ambient），
     * 不碰 PBR environment。白天当然也会缩放方向天光，不是只管屋里的灯。
     */
    const k = Math.max(0.2, Math.min(2.5, brightness));

    spot.intensity = m.spot * k;
    sky.intensity = m.sky * k;
    hemi.intensity = m.hemi * k;
    ambient.intensity = m.ambient * k;

    sky.color.setHex(m.skyColor);
    hemi.color.setHex(m.hemiSky);
    hemi.groundColor.setHex(m.hemiGround);

    /*
     * 阴影只能有一盏在投。
     *
     * 两盏同时投不仅多一遗 shadow pass，还会在牌下出现
     * 两道方向不同的影子——现实里只有一个主光源时不会那样。
     * 而且关灯后聚光强度为 0，它的阴影图仍会照渲，纯浪费。
     */
    spot.castShadow = m.shadowFrom === 'spot';
    sky.castShadow = m.shadowFrom === 'sky';

    /*
     * 换了投影的灯就得重建阴影图。
     *
     * 按需渲染下场景平时一帧不画，three 不会自己发现
     * “现在该换一盏灯投影了”，不推一下会看到上一盏灯留下的陈旧影子。
     */
    if (renderer) renderer.shadowMap.needsUpdate = true;
  }

  apply();

  return {
    group,

    /** 当前模式 id */
    get mode() {
      return modeId;
    },

    /**
     * 切照明模式。
     *
     * 返回该模式建议的环境反射强度，由调用方转给天空模块——
     * 照明不直接摸 scene.environment，否则天空和照明会两头争抢同一个值。
     */
    setMode(id) {
      if (!LIGHT_MODES[id]) throw new Error(`没有这个照明模式：${id}`);
      modeId = id;
      apply();
      return {
        envIntensity: LIGHT_MODES[id].envIntensity,
        skyTint: LIGHT_MODES[id].skyTint,
      };
    },

    /**
     * 当前模式的直接光/填充光总倍率。
     * 不影响 scene.environmentIntensity；后者由「环境光」滑块单独控制。
     */
    setBrightness(v) {
      brightness = v;
      apply();
    },

    /** 取模式建议的天空参数，用于初始化时同步 */
    getSkyPreset(id = modeId) {
      const m = LIGHT_MODES[id] ?? LIGHT_MODES[DEFAULT_LIGHT_MODE];
      return { envIntensity: m.envIntensity, skyTint: m.skyTint };
    },

    /**
     * 自动验收用：照明组里的网格数。
     * 吊灯删除后必须恒为 0——这一组只负责出光，不该再有可见模型。
     */
    countMeshes() {
      let n = 0;
      group.traverse((o) => { if (o.isMesh) n += 1; });
      return n;
    },

    /**
     * 自动验收用。
     *
     * 天光方向与房间朝向是一对绑定关系，房间转了而光没转
     * 是个无声无息的错（画面仍然正常，只是“不对”）。
     * shadowFrom 同理：两模式必须各有且只有一盏在投影。
     */
    getDiagnostics() {
      const m = LIGHT_MODES[modeId];
      return {
        mode: modeId,
        label: m.label,
        brightness: Number(brightness.toFixed(3)),
        spot: Number(spot.intensity.toFixed(3)),
        sky: Number(sky.intensity.toFixed(3)),
        hemi: Number(hemi.intensity.toFixed(3)),
        ambient: Number(ambient.intensity.toFixed(3)),
        spotShadow: spot.castShadow,
        skyShadow: sky.castShadow,
        shadowFrom: m.shadowFrom,
        // 正在投影的灯数，必须恒为 1
        shadowCasters: (spot.castShadow ? 1 : 0) + (sky.castShadow ? 1 : 0),
        skyPosition: SKY_LIGHT_POS,
        // 平行光的入射方向（从光源指向目标），用于断言“从障子那侧来”
        skyTowardZ: Number((0 - SKY_LIGHT_POS[2]).toFixed(3)),
        sunShadowRadius: SUN_SHADOW_RADIUS,
        // 阴影图的空间分辨率，毫米/像素。牌宽 20mm，这个值得远小于它
        sunShadowMmPerPixel: Number(
          (SUN_SHADOW_RADIUS * 2 * 1000 / sky.shadow.mapSize.x).toFixed(2),
        ),
        modeColors: {
          sky: `#${new Color(m.skyColor).getHexString()}`,
          hemiSky: `#${new Color(m.hemiSky).getHexString()}`,
          hemiGround: `#${new Color(m.hemiGround).getHexString()}`,
        },
      };
    },

    setShadow(on) {
      /*
       * 总开关。关的时候两盏全关；
       * 开的时候交回给 apply，由当前模式决定该哪盏投——
       * 不能两盏都开，否则会出现两道方向不同的影子。
       */
      if (on) {
        apply();
      } else {
        spot.castShadow = false;
        sky.castShadow = false;
        if (renderer) renderer.shadowMap.needsUpdate = true;
      }
    },

    dispose() {
      scene.remove(group);
      // 现在这一组里只有灯，没有任何几何体或材质需要释放
    },
  };
}
