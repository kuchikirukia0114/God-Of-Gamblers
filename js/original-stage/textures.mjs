/**
 * 贴图转接层：canvas / Image → THREE.Texture。
 *
 * 为什么需要单独一层：
 *   texture 模块按约定不能 
 *   碰 three，它只产出 canvas。而 three 的贴图有一堆很容易错的开关：
 *
 *   colorSpace   颜色图必须是 sRGB；法线/ARM 必须是线性。
 *                弄错了不会报错，只是颜色发白、凹凸发歪，很难查。
 *   flipY        默认 true（图顶部 = v1）。与 geom.mjs 的 UV 算法配套。
 *   anisotropy   牌桌是大斜视角面，不开各向异性过滤会糊成一片。
 *   generateMipmaps  图集切片默认开会渗色，得单独处理。
 *
 * 把这些集中到一处，就不会“有的地方设了有的地方忘了”。
 *
 * 另外这里管着所有贴图的生命周期 —— dispose 时统一释放显存。
 */

import {
  CanvasTexture,
  Texture,
  SRGBColorSpace,
  LinearSRGBColorSpace,
  RepeatWrapping,
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
} from 'three';

export function createTextureFactory({ perf }) {
  /** 所有造出来的贴图，统一释放 */
  const owned = new Set();
  /** 贴图缓存，避免同一张 canvas 重复上传显存 */
  const cache = new Map();

  const aniso = () => perf?.profile?.anisotropy ?? 1;

  /**
   * 包一层：canvas 用 CanvasTexture，Image/ImageBitmap 用 Texture。
   *
   * 为什么分开：CanvasTexture 会把 needsUpdate 默认置 true，
   * 而普通 Texture 包 Image 时必须手动置一次，否则永远不上传。
   */
  function wrap(source) {
    if (!source) return null;

    const isCanvasLike =
      typeof OffscreenCanvas === 'function' && source instanceof OffscreenCanvas
        ? true
        : source.tagName === 'CANVAS' || typeof source.getContext === 'function';

    const tex = isCanvasLike ? new CanvasTexture(source) : new Texture(source);
    tex.needsUpdate = true;
    owned.add(tex);
    return tex;
  }

  /**
   * 颜色贴图（albedo / 牌面 / 筹码面）。
   * @param {object} source canvas | Image | ImageBitmap
   * @param {object} [opts]
   * @param {[number,number]} [opts.repeat] 平铺次数，不传则不平铺
   */
  function color(source, { repeat, key } = {}) {
    if (key && cache.has(key)) return cache.get(key);

    const tex = wrap(source);
    if (!tex) return null;

    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = aniso();
    applyRepeat(tex, repeat);

    if (key) cache.set(key, tex);
    return tex;
  }

  /**
   * 线性数据贴图（法线 / ARM / 粗糙度）。
   *
   * 这些图存的是**数字**而不是颜色，绝对不能标 sRGB。
   * 标错了法线会被做一次 gamma 反变换，凹凸方向就偏了。
   */
  function data(source, { repeat, key } = {}) {
    if (key && cache.has(key)) return cache.get(key);

    const tex = wrap(source);
    if (!tex) return null;

    tex.colorSpace = LinearSRGBColorSpace;
    tex.anisotropy = aniso();
    applyRepeat(tex, repeat);

    if (key) cache.set(key, tex);
    return tex;
  }

  /**
   * 一整套 PBR（color / normal / arm）。
   * 直接就能展开到 MeshStandardMaterial 的对应字段。
   *
   * ARM 的三个通道必须分开绑：
   *   aoMap        读 R
   *   roughnessMap 读 G
   *   metalnessMap 读 B
   * three 支持同一张贴图充当三个插槽，它会自动按通道取 ——
   * 这正是烘焙时把三张图打包成一张的目的（省两个纹理单元）。
   *
   * ⚠️ aoMap 默认读的是 uv2（three r15x 里叫 channel=1）。
   * 我们的几何体只有一套 uv，所以必须把 channel 改回 0。
   */
  function pbr(set, { repeat, key } = {}) {
    if (!set) return {};

    const k = key ? `pbr:${key}` : null;
    if (k && cache.has(k)) return cache.get(k);

    const map = color(set.color, { repeat, key: k ? `${k}:c` : null });
    const normalMap = data(set.normal, { repeat, key: k ? `${k}:n` : null });
    const armMap = data(set.arm, { repeat, key: k ? `${k}:a` : null });

    if (armMap) armMap.channel = 0;

    const out = {
      map,
      normalMap,
      aoMap: armMap,
      roughnessMap: armMap,
      metalnessMap: armMap,
    };

    if (k) cache.set(k, out);
    return out;
  }

  /**
   * 图集切片专用。
   *
   * 关闭 mipmap 的原因：
   *   图集里牌与牌之间只隔 6px。生成 mipmap 时低级层会把相邻牌的像素
   *   平均进来，远处的牌边缘会出现其他牌的颜色渗边。
   *   但我们是先把单张牌 cut 成独立 canvas 再上传的，没有邻居，
   *   所以可以开 mipmap。这里保留开关供以后直接用大图集 + UV 偏移时用。
   */
  function cardFace(source, { mipmaps = true } = {}) {
    const tex = color(source);
    if (!tex) return null;

    tex.wrapS = ClampToEdgeWrapping;
    tex.wrapT = ClampToEdgeWrapping;
    tex.generateMipmaps = mipmaps;
    tex.minFilter = mipmaps ? LinearMipmapLinearFilter : LinearFilter;
    tex.magFilter = LinearFilter;
    // 牌面在斜视角下最容易糊，各向异性拉满
    tex.anisotropy = Math.max(aniso(), 4);
    return tex;
  }

  function applyRepeat(tex, repeat) {
    if (!repeat) {
      tex.wrapS = ClampToEdgeWrapping;
      tex.wrapT = ClampToEdgeWrapping;
      return;
    }
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }

  return {
    color,
    data,
    pbr,
    cardFace,

    /** 当前持有多少张贴图，调试用 */
    get count() {
      return owned.size;
    },

    dispose() {
      for (const tex of owned) tex.dispose();
      owned.clear();
      cache.clear();
    },
  };
}
