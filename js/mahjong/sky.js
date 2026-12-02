/**
 * 屋外天空与环境反射。
 *
 * 这一模块同时管两件事，因为它们必须用**同一张 HDR** 才不穿帮：
 *   1. 看得见的天空——一个包住房子的大球，从障子向外看就是它；
 *   2. 看不见的环境光——scene.environment，给木头、牌面、翡翠牌底提供反射。
 *
 * 为什么用天空球而不是 scene.background：
 *   background 是**无限远**的，地平线永远卡在相机高度上，而且没有视差。
 *   把球心放在 y=0，HDR 的地平线（v=0.5）就落在世界 y=0 平面，
 *   也就是和地板同高——从障子往外看时庭院地面是接着榻榻米的，
 *   而不是悬在半空。这是 background 做不到的。
 *
 * 一张贴图两用的顺序很要紧（见 buildSource）：
 *   先拿原图生成 PMREM，生成完才改 mapping / repeat 给天空球用。
 *   PMREM 是一次性烧出来的 render target，之后不再依赖原图参数，
 *   所以不必 clone（clone 会让这张 2K HDR 在显存里占两份，各 16MB）。
 */

import {
  Mesh,
  SphereGeometry,
  MeshBasicMaterial,
  BackSide,
  EquirectangularReflectionMapping,
  UVMapping,
  RepeatWrapping,
  PMREMGenerator,
  MathUtils,
  Color,
} from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

/**
 * 天空球半径，米。
 *
 * 上限由 camera.far = 40 定：相机可能被拖到距桌心 6m（controls.maxDistance），
 * 球心在原点，所以球面最远可到 24+6 = 30m，仍小于 40 不会被远平面裁掉。
 * 下限由真实感定：庭院得看着在屋外几十米，太小会像贴在房子外的一块布景。
 */
const SKY_RADIUS = 24;

/** 经纬分段。球面 4800 面，相对房间的 5.6 万面可以忽略 */
const SEGMENTS = [60, 40];

/**
 * 建立天空与环境光。
 *
 * @param {object} opts.scene
 * @param {object} opts.renderer  PMREM 需要拿它烧 cubeUV
 * @param {object} opts.skin      拿 env 清单与文件路径
 * @param {Function} opts.onReady HDR 解码完毕后回调，用于补一帧
 */
export function createSky({ scene, renderer, skin, onReady = null }) {
  const geometry = new SphereGeometry(SKY_RADIUS, ...SEGMENTS);

  const material = new MeshBasicMaterial({
    // 从球内往外看，所以只画背面
    side: BackSide,
    // 缺贴图时先给个深色，不要默认白——白球会把整屋照成一片惨白
    color: 0x14110d,
  });

  const mesh = new Mesh(geometry, material);
  mesh.name = 'mahjong-sky';
  /*
   * 天空不参与阴影。
   *
   * 不投影是显而易见的；不接阴影是因为主聚光的 shadow.camera.far 只有 4m，
   * 球面在 24m 处本来也进不了阴影图，开着只是白花开销。
   */
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = false;
  scene.add(mesh);

  const pmrem = new PMREMGenerator(renderer);
  /*
   * 提前编译。
   *
   * 不做的话，第一次 fromEquirectangular 会同时编 shader + 烧 6 个面，
   * 在首屏造成一段可见的卡顿。
   */
  pmrem.compileEquirectangularShader();

  /**
   * 已加载的源：key = env 条目 id。
   *
   * 缓存起来是因为面板上可能来回切，而每次重新下 7.4MB + 重烧 PMREM
   * 完全没必要。代价是多占显存，但 env 清单只有两项。
   */
  const cache = new Map();

  let current = null;
  let rotationDeg = 0;
  let intensity = 1;

  /**
   * 天空染色。
   *
   * 夜晚（开灯模式）要把这张白天实拍的 HDR 压暗压蓝，否则会出现
   * 「屋里点着灯、窗外大白天」的穿帮。乘在 MeshBasicMaterial.color 上，
   * 逐通道相乘，所以深蓝色会把亮度压到约 1/8 且保留最多蓝通道。
   *
   * 为什么不直接隐藏天空球：从障子往外该看到暗蓝的夜色，
   * 藏掉会露出纯黑背景，反而像场景没做完。
   *
   * 单独记一个变量而不是只写进 material：load() 换贴图时会把 color
   * 重置成白色（否则染色会和上一张图的 tint 叠加），换完得照这个值再刷一遍。
   */
  let tint = 0xffffff;

  /**
   * 下载并制备一个源。
   *
   *返回 { equirect, envMap }：
   *   equirect 给天空球当 map（UVMapping + 水平翻转）
   *   envMap   给 scene.environment（PMREM cubeUV）
   */
  async function buildSource(id) {
    const hit = cache.get(id);
    if (hit) return hit;

    const url = skin.envUrl(id);
    if (!url) throw new Error(`env 清单里没有这项：${id}`);

    const equirect = await new RGBELoader().loadAsync(url);

    /* ── 第一步：先拿原始参数烧 PMREM ── */

    equirect.mapping = EquirectangularReflectionMapping;
    const envMap = pmrem.fromEquirectangular(equirect);

    /* ── 第二步：烧完了才改成天空球需要的样子 ── */

    /*
     * 当普通贴图用，所以必须改回 UVMapping。
     * SphereGeometry 的 UV 正好是 (u=经度/2π, v=纬度/π)，
     * 与等距柱状投影一一对应，不需额外换算。
     */
    equirect.mapping = UVMapping;

    /*
     * 水平翻转：抵消 BackSide 带来的镜像。
     *
     * 从球内看球面内侧，左右是反的（就像站在镜子里）。
     * repeat.x = -1 配 offset.x = 1 等于 u' = 1 - u，把景物的左右关系换回来。
     * 不用 mesh.scale.x = -1：负缩放会把法线也翻过来，BackSide 变回 FrontSide，
     * 还得反过来改 side，绕且易错。
     */
    equirect.wrapS = RepeatWrapping;
    equirect.repeat.x = -1;
    equirect.offset.x = 1;
    equirect.needsUpdate = true;

    const entry = { equirect, envMap };
    cache.set(id, entry);
    return entry;
  }

  /**
   * 切换天空。
   *
   * @param {string} id  env 条目 id；'off' 表示不要天空
   * @param {string} fallbackEnv  关天空时拿哪个 HDR 当纯反射源
   */
  async function load(id, fallbackEnv = null) {
    const wantSky = id && id !== 'off';
    const sourceId = wantSky ? id : fallbackEnv;

    if (!sourceId) {
      // 既不要天空也没反射源：清空，完全靠灯光
      mesh.visible = false;
      material.map = null;
      material.needsUpdate = true;
      scene.environment = null;
      current = null;
      onReady?.();
      return;
    }

    let entry;
    try {
      entry = await buildSource(sourceId);
    } catch (err) {
      /*
       * 天空是锦上添花，失败不能阻断整个舞台。
       * 但也不能默不作声，否则只会看到一片黑而不知道为什么。
       */
      console.warn(`[mahjong] 天空/环境 HDR 加载失败（${sourceId}），已跳过：`, err.message);
      mesh.visible = false;
      current = null;
      onReady?.();
      return;
    }

    scene.environment = entry.envMap.texture;

    if (wantSky) {
      material.map = entry.equirect;
      // 有贴图时 color 变成「染色」通道：白=原样，深蓝=夜化
      material.color.setHex(tint);
      material.needsUpdate = true;
      mesh.visible = true;
    } else {
      mesh.visible = false;
    }

    current = { id: sourceId, asSky: wantSky };
    applyRotation();
    onReady?.();
  }

  /**
   * 同步天空球与环境反射的方位。
   *
   * 两边的旋转量**必须取反**，推导如下：
   *   天空球：几何体上的点 p 被转到 R(θ)p，所以世界方向 d 处现在看到的
   *             是原本 R(-θ)d 处的内容，即 E(R(-θ)d)。
   *   environment：shader 里是 envMapRotation * reflectVec，即 E(R(θ)d)。
   * 同号会让水面反光里的太阳跑到天空里太阳的对称位置，旋转时最明显。
   */
  function applyRotation() {
    const rad = MathUtils.degToRad(rotationDeg);
    mesh.rotation.y = rad;
    scene.environmentRotation.y = -rad;
  }

  return {
    mesh,
    load,

    setRotation(deg) {
      rotationDeg = Number(deg) || 0;
      applyRotation();
    },

    /**
     * 设置天空染色（白天 0xffffff / 夜晚深蓝）。
     *
     * 只在挂了贴图时才写进 material：没贴图时 color 是「无图时的底色」，
     * 那是另一层含义，被染色覆盖会让关掉天空后的背景色莫名变化。
     */
    setTint(hex) {
      tint = hex ?? 0xffffff;
      if (material.map) {
        material.color.setHex(tint);
        material.needsUpdate = true;
      }
    },

    /**
     * 环境反射强度。
     *
     * 它只作用于 PBR 的环境项，不影响天空球本身的亮度——
     * 天空球是 MeshBasicMaterial，不吃任何光照与环境参数。
     * 想让屋内暂亮而天空不变，调的就是这个。
     */
    setEnvIntensity(v) {
      intensity = Math.max(0, Math.min(3, Number(v) || 0));
      scene.environmentIntensity = intensity;
    },

    getDiagnostics() {
      return {
        source: current?.id ?? null,
        visible: mesh.visible,
        radius: SKY_RADIUS,
        rotationDeg,
        tint: `#${new Color(tint).getHexString()}`,
        envIntensity: Number(scene.environmentIntensity.toFixed(3)),
        envRotationDeg: Number(MathUtils.radToDeg(scene.environmentRotation.y).toFixed(1)),
        hasEnvironment: scene.environment !== null,
        hasSkyMap: material.map !== null,
        triangles: SEGMENTS[0] * SEGMENTS[1] * 2,
      };
    },

    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
      for (const { equirect, envMap } of cache.values()) {
        equirect.dispose();
        envMap.dispose();
      }
      cache.clear();
      pmrem.dispose();
      scene.environment = null;
    },
  };
}
