/**
 * 麻将场景的材质库。
 *
 * 从 assets/mahjong/manifest.json 读材质清单，把每套 color/normal/arm
 * 装成 Three.js 的 MeshStandardMaterial 参数。
 *
 * 为什么单独一个模块：
 *   你要在游戏里现场换材质，所以“哪些材质可选”不能写在代码里，
 *   必须从 manifest 动态读。manifest 里新增一套材质，这边自动多一个选项，
 *   不需要改任何代码。
 *
 * 素材已固化：原始 PBR 源图已删除，assets/mahjong/ 就是母版，
 * 不再存在“重新烘焙”这条退路。
 *
 * ARM 贴图的约定（和烘焙器一致）：
 *   R = AO、G = Roughness、B = Metalness
 *   Three.js 允许同一张贴图同时充当这三个 map，
 *   它会自动只取各自需要的通道。
 */

import {
  TextureLoader,
  RepeatWrapping,
  SRGBColorSpace,
  LinearFilter,
  LinearMipmapLinearFilter,
} from 'three';

/** 麻将素材根目录，相对页面，不依赖服务器挂载点 */
const BAKED = './assets/mahjong';

export async function createSkinLibrary({ renderer, onTextureReady = null } = {}) {
  const loader = new TextureLoader();

  const manifest = await fetch(`${BAKED}/manifest.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .catch((err) => {
      throw new Error(
        `读不到麻将素材清单 ${BAKED}/manifest.json（${err.message}）。\n` +
        '该目录是已固化的母版素材，若丢失需从备份恢复，无法重新生成。',
      );
    });

  /** 最大各向异性过滤，倒着看地面时纹理不至于糊成一片 */
  const maxAnisotropy = renderer?.capabilities?.getMaxAnisotropy?.() ?? 1;

  /**
   * 贴图缓存：key = `${url}|${repeatX}x${repeatY}`。
   *
   * 每项同时保存 texture 与 promise：
   *   · 初始建场景时可以同步拿到占位 texture；
   *   · 切换材质时可以等待 promise，确保图片解码完成后再替换材质。
   */
  const cache = new Map();

  function loadTexture(url, { srgb, repeat }) {
    const key = `${url}|${repeat[0]}x${repeat[1]}`;
    const hit = cache.get(key);
    if (hit) return hit;

    let resolveReady;
    let rejectReady;
    const ready = new Promise((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });

    const tex = loader.load(
      url,
      (loaded) => {
        resolveReady(loaded);
        // 初始建场景仍使用同步占位纹理；图片解码完成时必须再画一帧。
        // 否则按需渲染器已经停住，GPU 画面会一直保持黑色占位纹理。
        onTextureReady?.(loaded);
      },
      undefined,
      (err) => rejectReady(new Error(`贴图加载失败：${url}（${err?.message ?? '未知错误'}）`)),
    );
    // 颜色贴图在 sRGB 空间；法线和 ARM 是数据，必须线性，
    // 弄错会让凹凸强度和粗糙度都偏。
    if (srgb) tex.colorSpace = SRGBColorSpace;
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
    tex.anisotropy = maxAnisotropy;
    tex.magFilter = LinearFilter;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.generateMipmaps = true;

    const entry = { texture: tex, ready };
    cache.set(key, entry);
    return entry;
  }

  return {
    manifest,

    /** 按部位列出可选材质，给切换面板用 */
    listFor(usage) {
      return manifest.textures.filter((t) => t.usage.includes(usage));
    },

    /** 取单套材质的元信息 */
    get(id) {
      const found = manifest.textures.find((t) => t.id === id);
      if (!found) throw new Error(`没有这套材质：${id}`);
      return found;
    },

    /** 环境光列表 */
    listEnv() {
      return manifest.env ?? [];
    },

    envUrl(id) {
      const found = (manifest.env ?? []).find((e) => e.id === id);
      return found ? `${BAKED}/${found.file}` : null;
    },

    /**
     * 组出 MeshStandardMaterial 的构造参数。
     *
     * @param {string} id       材质 id
     * @param {number[]} repeat 平铺次数 [u, v]
     */
    pbr(id, { repeat = [1, 1] } = {}) {
      const item = this.get(id);
      const out = {};

      out.map = loadTexture(
        `${BAKED}/${item.files.color}`,
        { srgb: true, repeat },
      ).texture;

      if (item.files.normal) {
        out.normalMap = loadTexture(
          `${BAKED}/${item.files.normal}`,
          { srgb: false, repeat },
        ).texture;
      }

      // 一张 ARM 同时当三个 map。注意 aoMap 默认读 uv2，
      // 所以几何体必须把 uv 拷一份到 uv2（见 geometry.js 的 withAoUv）。
      const arm = loadTexture(
        `${BAKED}/${item.files.arm}`,
        { srgb: false, repeat },
      ).texture;
      out.aoMap = arm;
      out.roughnessMap = arm;
      out.metalnessMap = arm;

      return out;
    },

    /**
     * 完整加载一套 PBR 后再返回。
     *
     * 切换时必须走这里，不能把 TextureLoader 的空壳 texture 直接挂到材质上；
     * 否则当前帧会先变黑，而按需渲染又可能不再画下一帧。
     */
    async pbrAsync(id, { repeat = [1, 1] } = {}) {
      const item = this.get(id);
      const color = loadTexture(`${BAKED}/${item.files.color}`, { srgb: true, repeat });
      const normal = item.files.normal
        ? loadTexture(`${BAKED}/${item.files.normal}`, { srgb: false, repeat })
        : null;
      const arm = loadTexture(`${BAKED}/${item.files.arm}`, { srgb: false, repeat });

      await Promise.all([color.ready, normal?.ready, arm.ready].filter(Boolean));

      return {
        map: color.texture,
        normalMap: normal?.texture ?? null,
        aoMap: arm.texture,
        roughnessMap: arm.texture,
        metalnessMap: arm.texture,
      };
    },

    dispose() {
      for (const entry of cache.values()) entry.texture.dispose();
      cache.clear();
    },
  };
}
