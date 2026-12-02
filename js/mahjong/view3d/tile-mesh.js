/**
 * 麻将牌的 3D 牌件。
 *
 * 形体比例移植自旧版（旧的参考思路/casino2d/js/stage3d/mahjong/tiles.js），
 * 牌面图仍用本项目自己的图集。旧版牌形好看在三件事：
 *
 *   1. 倒角大、圆角小。棱线倒角占牌宽 3.8%，四角圆角只占 5.7%。
 *      倒角大才能在棱上揭出一道高光，把牌“撑”成实心的；
 *      圆角反而要小，否则从正上方看就是一块圆角肥皂。
 *      上一版刚好反了：圆角 12%、倒角 2.75%，所以像卡片。
 *   2. 牌面图不铺到边。旧版把牌面当贴纸浮在牌身上方，
 *      四周自然留出一圈象牙白边。这里不多加一层网格（136 张牌多 136 个），
 *      而是把图只映到平顶面，倒角环交给象牙白，效果一样。
 *   3. 下层橙底比上层稍窄，交界处有个小台阶。
 *
 * 牌面图集由 tools/bake-tile-faces.py 生成，产物已固化在
 * assets/mahjong/tiles/，运行时不依赖外部素材目录。
 */

import {
  Group,
  Mesh,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  TextureLoader,
  SRGBColorSpace,
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
} from 'three';

import { roundedSlab } from '../geometry.js';
import { TILE } from '../layout.js';

const ROOT = './assets/mahjong/tiles';

/**
 * 旧版参考实现的实测尺寸（米）。
 *
 * 来自 旧的参考思路/casino2d/js/stage3d/mahjong/tiles.js。
 * 那边是 ExtrudeGeometry + bevel，实际尺寸要把 bevel 算进去才对：
 *   · 挤出件的 z 跨度是 [-bevelThickness, depth + bevelThickness]
 *   · 轮廓每边还会被 bevelSize 往外鼓一圈
 *
 * 算下来象牙白层 z∈[-.013,.027]、橙底 z∈[-.030,-.008]，
 * 总厚 .057（不是标称的 .060）。
 *
 * 只有倒角和圆角照搬过来：这两个是纯粹的形体特征，等比缩放即可。
 * 两层的厚度不照搬——旧版把橙底做得比牌身每边窄 1mm，
 * 于是橙底的上半截被牙白牌身挡住，看着既有一道台阶、橙色又只剩 30%。
 * 这里改成两层等宽（见 OVERLAP），分界线由 IVORY_SHARE 直接指定。
 */
const REF = {
  width: 0.105,
  bevel: 0.004,
  corner: 0.006,
};

/** 把旧版某个尺寸换算到当前牌宽 */
const ref = (v) => (v / REF.width) * TILE.width;

const BEVEL = ref(REF.bevel);

/**
 * 侧面上象牙白占的比例，其余是橙底。
 *
 * 这是直接看得见的那个数，所以直接声明它，而不是拿两层厚度去凑。
 * 旧版两层的分界线就落在 61.4%。
 */
const IVORY_SHARE = 0.614;

/**
 * 两层重叠 1.5 个倒角——这个值不能随便改。
 *
 * 两层各自都带倒角，若只是刚好拼齐（重叠 0），
 * 牌身的下倒角和橙底的上倒角会在交界处夹出一道 V 形凹槽，
 * 看上去就是「两截没接上」。
 *
 * 要让侧面平齐，橙底的**满宽区顶端**必须落进牌身的倒角带里：
 *   牌身底 < 橙底满宽顶 < 牌身底 + bevel
 * 展开就是  bevel < overlap < 2 × bevel，取中值 1.5。
 *
 * 这样橙底在交界处始终比牌身的内收面靠外，把凹槽填平；
 * 又因为两者的满宽区不重叠，不会出现共面 z-fighting。
 */
const OVERLAP = BEVEL * 1.5;

/**
 * 牌件结构。单位米。
 *
 * 两层各自多出 0.75 个倒角，加起来正好是上面那个 OVERLAP。
 * 这么配之后，“橙底从牌身里冒出来”的位置刚好落在 IVORY_SHARE 上。
 */
const BUILD = {
  /** 四角圆角（倒角前）。占牌宽 5.7% */
  cornerRadius: ref(REF.corner),
  /** 棱线倒角。占牌宽 3.8%——大倒角才揭得出高光 */
  bevel: BEVEL,
  /** 象牙白牌身总厚（含倒角） */
  faceTotal: TILE.depth * IVORY_SHARE + OVERLAP / 2,
  /** 橙色底总厚（含倒角） */
  backTotal: TILE.depth * (1 - IVORY_SHARE) + OVERLAP / 2,
  curveSegments: 4,
};

/**
 * 配色。
 *
 * 象牙白比图集底色（#f7f2e4）亮一点，
 * 侧壁和牌面才不会糊成一块。
 */
const LOOK = {
  ivory: 0xfff9e8,
};

/**
 * 牌底预设。
 *
 * 固定使用实心焰彩牌底。翡翠透射材质会触发 Three.js 的整场景
 * transmission pass，满桌时显著增加渲染开销，因此已连同仿翡翠预设删除。
 */
const BACKS = {

  amber: {
    label: '焰彩',
    /*
     * 旧版那个偏深的橙 #d96b23，不是雀魂的亮橙 #fe821a。
     * 亮橙在墨绿桌呢上会跳得厉害，把牌面压下去。
     */
    color: 0xd96b23,
    transmission: 0,
    roughness: 0.32,
    /** 一点点金属度，才有陶瓷/电木那种润泽感，不是一块塑料 */
    metalness: 0.05,
  },
};

const DEFAULT_BACK = 'amber';

/**
 * 图集采样的安全边（像素）。
 *
 * 图集格子是紧挨着排的，双线性过滤和 mipmap 都会向外多启一点，
 * 不留边就会在牌面边缘掺进隔壁那张牌的颜色。
 */
const ATLAS_PAD = 2;

const HALF_W = TILE.width / 2;
const HALF_D = TILE.height / 2;

/**
 * 造一层牌体。
 *
 * roundedSlab 的 halfW / depth 指的是“倒角前”的尺寸，
 * 倒角会再往外鼓出 bevel。所以想要最终刚好是 halfW，
 * 得先把传进去的值减掉一个 bevel，否则牌会胖一圈。
 */
function slab({ halfW, halfD, total }) {
  const { bevel, cornerRadius, curveSegments } = BUILD;

  const geo = roundedSlab({
    halfW: halfW - bevel,
    halfD: halfD - bevel,
    depth: total - 2 * bevel,
    radius: cornerRadius,
    bevel,
    curveSegments,
  });

  // roundedSlab 把「倒角前的顶面」摆在 y=0，倒角之后真正的最高点在 y=+bevel。
  // 下移一个 bevel，让顶面严格落在 y=0，后面摆放才好算。
  geo.translate(0, -bevel, 0);
  return geo;
}

/**
 * 把顶/底面的 UV 重映射到图集格子。
 *
 * roundedSlab 把顶面 UV 归一化到 0~1，但基准是“倒角前”的轮廓；
 * 倒角环在轮廓之外，所以它的 UV 会跑到 0~1 外面去。
 *
 * 这里把 UV 夹回 0~1：
 *   • 平顶面正好完整铺一张牌面图
 *   • 倒角环全部采到格子最边上的像素，而那里是象牙白底
 * 于是牌面图自然地“内嵌”在平面上，四周一圈白边——
 * 跟旧版拿一块透明贴纸浮在牌身上是一个效果，
 * 但不多一个网格、不用半透明、也没有深度排序问题。
 *
 * 牌平放面朝上时玩家坐在 +Z，牌面图的“上”要朝向 -Z，所以 V 要翻。
 * 只改法线朝上下的顶点（材质组 0），侧面用无贴图的象牙白，UV 无所谓。
 */
function remapCapUv(geo, rect, atlas) {
  const uv = geo.attributes.uv;
  const normal = geo.attributes.normal;
  if (!uv || !normal) return;

  const u0 = (rect.x + ATLAS_PAD) / atlas.width;
  const du = (rect.w - 2 * ATLAS_PAD) / atlas.width;
  // 图片坐标原点在左上，纹理坐标原点在左下，所以要 1 - y/H。
  const vTop = 1 - (rect.y + ATLAS_PAD) / atlas.height;
  const dv = (rect.h - 2 * ATLAS_PAD) / atlas.height;

  for (let i = 0; i < uv.count; i += 1) {
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    if (ny < nx || ny < nz) continue;

    const u = Math.min(1, Math.max(0, uv.getX(i)));
    const v = Math.min(1, Math.max(0, uv.getY(i)));
    uv.setXY(i, u0 + u * du, vTop - v * dv);
  }

  uv.needsUpdate = true;

  // withAoUv 在几何体刚建好时拷过一份 uv2，现在 uv 改了，得重新拷。
  if (geo.attributes.uv2) {
    geo.attributes.uv2.copy(uv);
    geo.attributes.uv2.needsUpdate = true;
  }
}

/**
 * 牌件工厂。
 *
 * 图集与材质全局只一份，几何体按牌面缓存：
 * 同一种牌只建一次，一副牌 136 张实际只有 37 份几何体。
 *
 * @param {number} anisotropy 各向异性过滤级别，斜着看牌面才不糊
 */
export async function createTileFactory({ anisotropy = 1, back = DEFAULT_BACK } = {}) {
  const overlap = BUILD.faceTotal + BUILD.backTotal - TILE.depth;
  /*
   * 重叠量必须落在 (bevel, 2×bevel) 里，理由见 OVERLAP 的说明：
   *   ≤ bevel  两层倒角夹出 V 形凹槽，看着像没接上
   *   ≥ 2×bevel 两层的满宽区重叠，侧壁共面会 z-fighting
   */
  if (overlap <= BUILD.bevel || overlap >= BUILD.bevel * 2) {
    throw new Error(
      `牌件两层重叠 ${overlap} 必须落在 (${BUILD.bevel}, ${BUILD.bevel * 2}) 之间，`
      + '否则交界处要么露凹槽、要么 z-fighting',
    );
  }

  const meta = await fetch(`${ROOT}/faces.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .catch((err) => {
      throw new Error(
        `读不到牌面图集清单 ${ROOT}/faces.json（${err.message}）。\n`
        + '跑 python casino2d/tools/bake-tile-faces.py 重新生成。',
      );
    });
  /*
   * 单格长宽比必须等于牌面长宽比。
   *
   * 整个单格会被映射到牌的顶面，两者比例不一致时字会被横向压扁或拉长。
   * 这种变形很难一眼看出来，但每张牌都有，所以宁可在这里直接拦下。
   */
  const tileAspect = TILE.height / TILE.width;
  const cellAspect = meta.atlas.cellHeight / meta.atlas.cellWidth;
  if (Math.abs(cellAspect - tileAspect) > 0.01) {
    throw new Error(
      `图集单格长宽比 ${cellAspect.toFixed(3)} 与牌面 ${tileAspect.toFixed(3)} 不符，`
      + '牌面图会被拉变形。改 bake-tile-faces.py 的 TILE_ASPECT 后重烘。',
    );
  }


  // 必须用 loadAsync：TextureLoader.load 会先返回一个空壳纹理，
  // 而舞台是按需渲染的，可能永远不会再画下一帧，牌面就一直是黑的。
  const texture = await new TextureLoader().loadAsync(`${ROOT}/${meta.atlas.file}`);
  texture.colorSpace = SRGBColorSpace;
  // 图集绝不能重复寻址，否则边缘会采到隔壁那张牌。
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.anisotropy = anisotropy;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;

  /* ═════ 材质 ═════ */

  // 牌面：贴图里已经带了象牙白底色，所以 color 保持纯白不去乘。
  const faceMaterial = new MeshStandardMaterial({
    map: texture,
    roughness: 0.44,
    metalness: 0,
  });

  // 牌身侧壁与倒角环。倒角能不能被看见，全靠这个材质的高光。
  const bodyMaterial = new MeshStandardMaterial({
    color: LOOK.ivory,
    roughness: 0.3,
    metalness: 0,
  });

  // 暗版材质：立直选牌时给不能打出的手牌用。全部牌共享这两份，不逐牌克隆。
  const dimFaceMaterial = faceMaterial.clone();
  dimFaceMaterial.color.setScalar(0.42);
  const dimBodyMaterial = bodyMaterial.clone();
  dimBodyMaterial.color.multiplyScalar(0.42);

  /**
   * 实心牌底材质。仍用 PhysicalMaterial 保留细腻高光，但 transmission 恒为 0。
   */
  const backMaterials = Object.fromEntries(
    Object.entries(BACKS).map(([id, spec]) => {
      const mat = new MeshStandardMaterial({
        color: spec.color,
        roughness: spec.roughness,
        metalness: spec.metalness ?? 0,
      });

      // clearcoat 与透射无关，实心预设也用得上
      mat.clearcoat = spec.clearcoat ?? 0;
      mat.clearcoatRoughness = spec.clearcoatRoughness ?? 0;

      return [id, mat];
    }),
  );

  /**
   * 当前牌底预设，以及所有活着的牌底 mesh。
   *
   * 用 Set 记着是为了切换预设时能就地换掉每一张牌的材质。
   * 将来 136 张牌都在场上时，这个集合就是那 136 个 mesh。
   */
  let currentBack = BACKS[back] ? back : DEFAULT_BACK;
  const tiles = new Set();

  /* ═════ 几何体 ═════ */

  const faceGeometries = new Map();

  function faceGeometry(face) {
    const hit = faceGeometries.get(face);
    if (hit) return hit;

    const rect = meta.faces[face];
    if (!rect) throw new Error(`图集里没有这张牌：${face}`);

    const geo = slab({ halfW: HALF_W, halfD: HALF_D, total: BUILD.faceTotal });
    remapCapUv(geo, rect, meta.atlas);
    faceGeometries.set(face, geo);
    return geo;
  }

  // 橙底所有牌长得一模一样，建一份共用就够了。
  // 与牌身**等宽**：窄一点点就会被牌身挡住，交界处露出台阶。
  const backGeometry = slab({
    halfW: HALF_W,
    halfD: HALF_D,
    total: BUILD.backTotal,
  });

  /**
   * 藏牌用的牌身几何体。
   *
   * 牌山是伏着码的、别家手牌是背朝我们的，牌面本来就看不见。
   * 所以这些牌全都共用一份几何体，不必按牌面各建一份——
   * 这是它们能进 InstancedMesh 的前提。
   *
   * 但顶面 UV 不能随便指向某张牌：万一镜头转到别家背后，
   * 就会看到十三张一模一样的牌。图集是 8×5 = 40 格、只装了 37 张，
   * 剩下的格子是纯象牙白底色（烘焙时整张画布都用 BG 填过），
   * 拿它当「无字牌面」正好。
   */
  const hiddenGeometry = (() => {
    const { cols, rows, cellWidth, cellHeight } = meta.atlas;
    const idx = meta.order.length;
    const geo = slab({ halfW: HALF_W, halfD: HALF_D, total: BUILD.faceTotal });

    if (idx >= cols * rows) {
      // 图集排满了就退回第一张牌，至少不会采到图集外面去
      remapCapUv(geo, meta.faces[meta.order[0]], meta.atlas);
      return geo;
    }

    remapCapUv(geo, {
      x: (idx % cols) * cellWidth,
      y: Math.floor(idx / cols) * cellHeight,
      w: cellWidth,
      h: cellHeight,
    }, meta.atlas);
    return geo;
  })();

  /* ═════ 牌件 ═════ */

  /**
   * 造一张牌。
   *
   * 返回的 group 原点在牌的几何中心，面朝 +Y。
   * 平放在桌上时，y 设为 MAT_SURFACE_Y + TILE.depth / 2。
   * face 为 null 时使用无字面，供暗杠边牌等仍需独立移动的暗牌使用。
   */
  function create(face) {
    const group = new Group();
    group.name = face ? `tile-${face}` : 'tile-hidden';

    // 两层几何体的顶面都在局部 y=0，所以直接按「顶面该在哪」摆。
    const body = new Mesh(face ? faceGeometry(face) : hiddenGeometry, [faceMaterial, bodyMaterial]);
    body.position.y = TILE.depth / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // 牌底按「底面贴齐牌底」定位，多出来的部分自然藏进牌身里。
    const back = new Mesh(backGeometry, backMaterials[currentBack]);
    back.position.y = -TILE.depth / 2 + BUILD.backTotal;
    /*
     * 牌底不投影：它和牌身等宽，外轮廓完全重合，
     * 牌身的影子已经把它盖住了。让透射材质去投影只会得到一块
     * 与玉质感不符的实心黑影，还白白多一次 shadow pass。
     */
    back.castShadow = false;
    back.receiveShadow = true;
    group.add(back);

    let current = face;
    tiles.add(back);
    let dimmed = false;
    const applyLook = () => {
      body.material = dimmed
        ? [dimFaceMaterial, dimBodyMaterial]
        : [faceMaterial, bodyMaterial];
    };

    return {
      group,
      get face() { return current; },

      /** 换牌面。只换几何体，材质不动 */
      setFace(next) {
        if (next === current) return;
        body.geometry = next ? faceGeometry(next) : hiddenGeometry;
        current = next;
        group.name = next ? `tile-${next}` : 'tile-hidden';
      },

      /** 立直选牌：不能打出的牌换暗材质；false 恢复共享正常材质 */
      setDimmed(value) {
        if (dimmed === value) return;
        dimmed = value;
        applyLook();
      },

      /** 共享的几何体与材质由工厂统一释放，这里只摘下节点 */
      dispose() {
        tiles.delete(back);
        group.removeFromParent();
      },
    };
  }

  /*
   * 两层牌体在牌件里各有一个 Y 偏移（牌身垫起半个牌厚、牌底贴齐底面）。
   *
   * 普通牌件靠子节点的 position 实现；实例化牌不行——
   * InstancedMesh 的最终变换是 mesh.matrixWorld × instanceMatrix，
   * 偏移写在 mesh 上会在实例旋转**之后**才施加，
   * 于是伏着的牌山会朝错误的方向错开半个牌厚。
   * 所以偏移必须乘进每个实例矩阵里。
   */
  const BODY_OFFSET = new Matrix4().makeTranslation(0, TILE.depth / 2, 0);
  const BACK_OFFSET = new Matrix4().makeTranslation(
    0, -TILE.depth / 2 + BUILD.backTotal, 0,
  );
  const scratch = new Matrix4();

  /**
   * 造一批牌面可见、但已经静止的牌。
   *
   * 不同牌面的 UV 已经烘在不同几何体里，不能全塞进同一个普通 InstancedMesh。
   * 因此按牌面分组：每种实际出现的牌面一个牌身实例批次，所有牌底共用一个批次。
   * 这不改 shader，也不改变图集采样、倒角或材质，代价只是每种牌面仍有 2 calls。
   *
   * @param {{ face: string|null, matrix: Matrix4 }[]} entries
   */
  function createVisibleBatch(entries, name = 'visible-tile-batch') {
    const group = new Group();
    group.name = name;
    const byFace = new Map();
    for (const entry of entries) {
      const key = entry.face ?? '';
      if (!byFace.has(key)) byFace.set(key, []);
      byFace.get(key).push(entry.matrix);
    }

    const bodies = [];
    for (const [face, matrices] of byFace) {
      const body = new InstancedMesh(
        face ? faceGeometry(face) : hiddenGeometry,
        [faceMaterial, bodyMaterial],
        matrices.length,
      );
      body.name = `${name}-body-${face || 'hidden'}`;
      body.castShadow = true;
      body.receiveShadow = true;
      matrices.forEach((entryMatrix, index) => {
        body.setMatrixAt(index, scratch.multiplyMatrices(entryMatrix, BODY_OFFSET));
      });
      body.instanceMatrix.needsUpdate = true;
      body.computeBoundingSphere();
      group.add(body);
      bodies.push(body);
    }

    const back = new InstancedMesh(backGeometry, backMaterials[currentBack], entries.length);
    back.name = `${name}-back`;
    back.castShadow = false;
    back.receiveShadow = true;
    entries.forEach((entry, index) => {
      back.setMatrixAt(index, scratch.multiplyMatrices(entry.matrix, BACK_OFFSET));
    });
    back.instanceMatrix.needsUpdate = true;
    back.computeBoundingSphere();
    group.add(back);
    tiles.add(back);

    return {
      group,
      bodies,
      back,
      count: entries.length,
      faceGroups: byFace.size,
      dispose() {
        tiles.delete(back);
        group.removeFromParent();
        for (const body of bodies) body.dispose();
        back.dispose();
      },
    };
  }

  /**
   * 造一批共用外观的牌（牌山、别家手牌）。
   *
   * 这些牌看不见牌面，可以合成 InstancedMesh：
   * 60 张牌山从 180 次 draw call 降到 3 次。
   *
   * 代价是单张牌不能再独立动画。要动的牌（自家手牌、牌河）用 create()。
   */
  function createBatch({ count, name = 'tile-batch' }) {
    const group = new Group();
    group.name = name;

    const body = new InstancedMesh(hiddenGeometry, [faceMaterial, bodyMaterial], count);
    body.name = `${name}-body`;
    /*
     * 动态合批的实例每帧都可能移动。关闭视锥剔除可避免每帧为 136 个实例
     * 重算两次包围球；牌桌本身始终在对局镜头内，关闭剔除不会多画屏外批次。
     */
    body.frustumCulled = false;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const back = new InstancedMesh(backGeometry, backMaterials[currentBack], count);
    back.name = `${name}-back`;
    back.frustumCulled = false;
    // 与 create() 保持一致：牌底和牌身外轮廓重合，影子是重复劳动
    back.castShadow = false;
    back.receiveShadow = true;
    group.add(back);

    // 换牌底时靠这个集合找到所有活着的牌底，InstancedMesh 也有 .material
    tiles.add(back);

    return {
      group,
      /*
       * 把两个 InstancedMesh 也交出去。
       *
       * 验收要量「牌真的摆到哪了」，只能去读渲染用的那份实例矩阵；
       * 拿 BOARD 里的常量再算一遍等于把公式抄两遍，
       * 旋转乘错、坐位组挂错这类错完全测不出来。
       */
      body,
      back,

      /** @param {Matrix4} matrix 这张牌**几何中心**的变换 */
      setAt(i, matrix) {
        body.setMatrixAt(i, scratch.multiplyMatrices(matrix, BODY_OFFSET));
        back.setMatrixAt(i, scratch.multiplyMatrices(matrix, BACK_OFFSET));
      },

      /** 调整实际绘制实例数，容量仍由创建时的 count 决定。 */
      setCount(value) {
        const visible = Math.max(0, Math.min(count, value));
        body.count = visible;
        back.count = visible;
      },

      get count() { return body.count; },

      /** 填完必须调一次，否则实例矩阵不上传、牌全叠在原点 */
      commit() {
        body.instanceMatrix.needsUpdate = true;
        back.instanceMatrix.needsUpdate = true;
      },

      dispose() {
        tiles.delete(back);
        group.removeFromParent();
        // 只释放实例矩阵；几何体与材质是共享的，由工厂统一释放
        body.dispose();
        back.dispose();
      },
    };
  }

  return {
    meta,
    texture,
    create,
    createBatch,
    createVisibleBatch,

    /** 可选牌面，按烘焙时的顺序 */
    faces: meta.order.slice(),

    /** 可选牌底，给面板生成下拉用 */
    backs: Object.entries(BACKS).map(([id, spec]) => ({ id, label: spec.label })),

    get back() { return currentBack; },

    /** 翡翠透射已删除，固定实心牌底不触发 transmission pass。 */
    get usesTransmission() {
      return false;
    },

    /**
     * 换牌底。就地替换所有活着的牌底材质，不重建几何体。
     */
    setBack(id) {
      if (!BACKS[id]) throw new Error(`没有这种牌底：${id}`);
      if (id === currentBack) return;
      currentBack = id;
      for (const mesh of tiles) mesh.material = backMaterials[id];
    },

    /** 自动验收用：形体比例、材质组、图集规格都得对得上 */
    getDiagnostics() {
      const probe = faceGeometry(meta.order[0]);
      probe.computeBoundingBox();
      const bb = probe.boundingBox;
      return {
        faces: meta.order.length,
        atlas: `${meta.atlas.width}x${meta.atlas.height}`,
        cell: `${meta.atlas.cellWidth}x${meta.atlas.cellHeight}`,
        groups: probe.groups.length,
        size: [TILE.width, TILE.height, TILE.depth],
        layers: [BUILD.faceTotal, BUILD.backTotal],
        overlap: Number(overlap.toFixed(6)),
        /*
         * 形体比例。换牌的绝对尺寸时这三个数不该变，
         * 它们才是「牌看起来像不像麻将牌」的真正决定因素。
         */
        heightRatio: Number((TILE.height / TILE.width).toFixed(4)),
        depthRatio: Number((TILE.depth / TILE.width).toFixed(4)),
        /*
         * 侧面上象牙白占的比例，其余是橙底。
         *
         * 从几何反推而不是直接回读 IVORY_SHARE：
         * 分界线在「橙底从牌身里冒出来」的位置，也就是牌身底往上半个重叠量，
         * 这样万一哪天两层厚度被改乱，这里能立刻发现。
         */
        ivoryShare: Number(((BUILD.faceTotal - overlap / 2) / TILE.depth).toFixed(4)),
        /* 交界是否平齐：落在 1~2 之间说明没凹槽也没共面，见 OVERLAP */
        overlapPerBevel: Number((overlap / BUILD.bevel).toFixed(3)),
        cellAspect: Number(cellAspect.toFixed(4)),
        artFill: meta.artFill ?? null,
        // 倒角与圆角都按占牌宽的比例报，换尺寸时这两个数才有可比性
        bevelRatio: Number((BUILD.bevel / TILE.width).toFixed(4)),
        cornerRatio: Number((BUILD.cornerRadius / TILE.width).toFixed(4)),
        // 实测包围盒：验证「倒角后正好是 20mm 宽」而不是胖了一圈
        bodyWidth: Number((bb.max.x - bb.min.x).toFixed(6)),
        bodyDepth: Number((bb.max.y - bb.min.y).toFixed(6)),
        ivory: `#${LOOK.ivory.toString(16).padStart(6, '0')}`,
        back: currentBack,
        backColor: `#${BACKS[currentBack].color.toString(16).padStart(6, '0')}`,
        backTransmission: 0,
        backAttenuation: null,
        synthesized: meta.synthesized ?? [],
      };
    },

    dispose() {
      for (const geo of faceGeometries.values()) geo.dispose();
      faceGeometries.clear();
      backGeometry.dispose();
      hiddenGeometry.dispose();
      faceMaterial.dispose();
      bodyMaterial.dispose();
      dimFaceMaterial.dispose();
      dimBodyMaterial.dispose();
      for (const mat of Object.values(backMaterials)) mat.dispose();
      tiles.clear();
      texture.dispose();
    },
  };
}
