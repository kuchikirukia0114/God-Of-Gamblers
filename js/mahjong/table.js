/**
 * 日式麻将矮桌。
 *
 * 结构（从上到下）：
 *   麻将垫      嵌在木框里，比木框面低 4mm
 *   木框台面    带近直角开口的窄方环，四边可见宽约 4.5cm
 *   围板（裙边） 台面下一圈，向内收 4.5cm
 *   四条方腿    带轻微收分
 *   四根横檑    贴地连接四腿
 *
 * 为什么把木框做成挖洞的环而不是一整块板：
 *   一整块板上面再盖垫子，两层平行面相距 only 4mm，
 *   斜视角下垫子边缘会和木面产生 z-fighting 闪烁。
 *   木框挖洞后，桌垫再向木框下方多伸入3mm：既是真实内嵌关系，
 *   又不会因两个轮廓严丝合缝而在四角露出缺口。
 */

import {
  Object3D,
  Mesh,
  MeshStandardMaterial,
  Color,
} from 'three';

import { TABLE } from './layout.js';
import { roundedSlab, roundedFrame, roundedPlane, box } from './geometry.js';

/**
 * 桌沿/围板木纹按真实尺寸平铺：每20cm重复一轮。
 * 1m桌边约5轮，足以保留1K贴图细节且不会显得像细密噪点。
 */
const WOOD_UV_WORLD_SIZE = 0.20;
/** 垫子布纹平铺。布纹频率高，取得很小才看得出织纹 */
const MAT_TILE = 0.085;

export function createMahjongTable({ scene, skin, state }) {
  const group = new Object3D();
  group.name = 'mahjong-table';
  scene.add(group);

  /* ═════ 材质 ═════ */

  /**
   * 木材。
   *
   * 候选已收敛为 Wood008 / Wood026。
   * color 保持纯白，显示贴图真实颜色。
   */
  const woodMat = new MeshStandardMaterial({
    ...skin.pbr(state.wood, { repeat: [1, 1] }),
    color: new Color(0xffffff),
    roughness: 1,
    metalness: 0,
  });

  /**
   * 麻将垫。
   *
   * 色彩与表面质感拆开处理：
   *
   *   预设色：不使用 color.webp，直接用所选颜色作为真实基础色；
   *           仍保留 normal + ARM，所以织纹、凹凸、粗糙度和 AO 都在。
   *   原色：  使用 color.webp，并把 material.color 设为纯白，不额外染色。
   *
   * 不能再用“深色原图 × 鲜绿”的乘法：颜色乘法只能变暗，
   * Rubber004 这类 #292b31 原图乘绿色必然接近黑色。
   *
   * roughness 0.82：比扑克绒布（0.94）低一点。
   * 麻将垫是橡胶/尼龙质，有很弱的哑光，不像呢绒那么完全吃光。
   */
  const matRepeat = [
    (TABLE.mat.half * 2) / MAT_TILE,
    (TABLE.mat.half * 2) / MAT_TILE,
  ];
  const initialMatPbr = skin.pbr(state.mat, { repeat: matRepeat });
  let currentMatColorMap = initialMatPbr.map;
  const initialUsesOriginal = state.matColor === 'original';

  const matMat = new MeshStandardMaterial({
    ...initialMatPbr,
    map: initialUsesOriginal ? currentMatColorMap : null,
    color: new Color(initialUsesOriginal ? 0xffffff : state.matColor),
    roughness: 0.82,
    metalness: 0,
  });
  if (matMat.normalMap) matMat.normalScale.set(1.2, 1.2);

  /* ═════ 木框台面 ═════ */

  const frame = new Mesh(
    roundedFrame({
      outerHalf: TABLE.half,
      innerHalf: TABLE.mat.openingHalf,
      depth: TABLE.topThickness,
      outerRadius: TABLE.cornerRadius,
      innerRadius: TABLE.mat.openingCornerRadius,
      curveSegments: 12,
      uvWorldSize: WOOD_UV_WORLD_SIZE,
    }),
    woodMat,
  );
  frame.position.y = TABLE.height;
  frame.castShadow = true;
  frame.receiveShadow = true;
  frame.name = 'table-frame';
  group.add(frame);

  /* ═════ 麻将垫 ═════ */

  /**
   * 垫底板：垫子下面那层木底。
   *
   * 没它的话从侧面低角度看会直接看穿桌面看到地面。
   * 必须放在桌垫底面以下，不能像旧版那样插进桌垫厚度中间。
   */
  const matBase = new Mesh(
    roundedPlane(TABLE.mat.half, TABLE.mat.half, TABLE.mat.cornerRadius, 10),
    woodMat,
  );
  matBase.position.y = TABLE.height - TABLE.mat.inset
    - TABLE.mat.thickness - 0.001;
  matBase.receiveShadow = true;
  matBase.name = 'mat-base';
  group.add(matBase);

  const mat = new Mesh(
    roundedSlab({
      halfW: TABLE.mat.half,
      halfD: TABLE.mat.half,
      depth: TABLE.mat.thickness,
      radius: TABLE.mat.cornerRadius,
      curveSegments: 10,
    }),
    matMat,
  );
  // roundedSlab 的定位点就是顶面；垫顶比木框顶低 inset。
  mat.position.y = TABLE.height - TABLE.mat.inset;
  // 垫子只接收牌与点棒的阴影，自己不投影：
  // 它是嵌在框里的平面，投影只会在自己边缘制造一圈假阴影。
  mat.castShadow = false;
  mat.receiveShadow = true;
  mat.name = 'mat';
  group.add(mat);

  /* ═════ 围板 ═════ */

  const apronHalf = TABLE.half - TABLE.apron.inset;
  const apron = new Mesh(
    roundedFrame({
      outerHalf: apronHalf,
      innerHalf: apronHalf - 0.018,
      depth: TABLE.apron.height,
      outerRadius: Math.max(0.004, TABLE.cornerRadius - TABLE.apron.inset),
      innerRadius: 0.004,
      curveSegments: 10,
      uvWorldSize: WOOD_UV_WORLD_SIZE,
    }),
    woodMat,
  );
  apron.position.y = TABLE.height - TABLE.topThickness + 0.004;
  apron.castShadow = true;
  apron.name = 'table-apron';
  group.add(apron);

  /* ═════ 桌腿与横檑 ═════ */

  /** 腿顶顶到围板底，腿底落地 */
  const legTop = TABLE.height - TABLE.topThickness;
  const legHeight = legTop;
  const legOffset = TABLE.half - TABLE.leg.inset;

  const corners = [
    [legOffset, legOffset],
    [-legOffset, legOffset],
    [legOffset, -legOffset],
    [-legOffset, -legOffset],
  ];

  for (const [x, z] of corners) {
    const leg = new Mesh(box(TABLE.leg.size, legHeight, TABLE.leg.size), woodMat);
    leg.position.set(x, legHeight / 2, z);
    leg.castShadow = true;
    leg.receiveShadow = true;
    leg.name = 'table-leg';
    group.add(leg);
  }

  /**
   * 四根横檑。
   *
   * 每根横檑只连接同一侧的两条腿，长度取两腿中心距，
   * 两端刚好埋进腿里，不会穿出来。
   */
  const railSpan = legOffset * 2;
  const railSets = [
    { pos: [0, TABLE.rail.y, legOffset], size: [railSpan, TABLE.rail.height, TABLE.rail.thickness] },
    { pos: [0, TABLE.rail.y, -legOffset], size: [railSpan, TABLE.rail.height, TABLE.rail.thickness] },
    { pos: [legOffset, TABLE.rail.y, 0], size: [TABLE.rail.thickness, TABLE.rail.height, railSpan] },
    { pos: [-legOffset, TABLE.rail.y, 0], size: [TABLE.rail.thickness, TABLE.rail.height, railSpan] },
  ];

  for (const { pos, size } of railSets) {
    const rail = new Mesh(box(...size), woodMat);
    rail.position.set(...pos);
    rail.castShadow = true;
    rail.name = 'table-rail';
    group.add(rail);
  }

  /* ═════ 换材质 ═════ */

  // 防止用户快速连续切换时，较慢的旧请求最后回来覆盖新选择。
  let woodVersion = 0;
  let matVersion = 0;

  /**
   * 换贴图而不重建网格。
   *
   * 旧贴图不在这里 dispose：skin 层有纹理缓存，
   * 同一张可能被其他物体共用，随手释放会把别人的贴图弄成白色。
   * 统一由 skin.dispose() 在场景销毁时清。
   */
  async function setWood(id) {
    const version = ++woodVersion;
    const next = await skin.pbrAsync(id, { repeat: [1, 1] });
    if (version !== woodVersion) return false;
    woodMat.map = next.map;
    woodMat.normalMap = next.normalMap ?? null;
    woodMat.aoMap = next.aoMap;
    woodMat.roughnessMap = next.roughnessMap;
    woodMat.metalnessMap = next.metalnessMap;
    woodMat.needsUpdate = true;
    return true;
  }

  async function setMat(id) {
    const version = ++matVersion;
    const next = await skin.pbrAsync(id, { repeat: matRepeat });
    if (version !== matVersion) return false;
    currentMatColorMap = next.map;
    // 预设色只换表面质感，不让新桌布的深色颜色图重新参与乘法。
    matMat.map = state.matColor === 'original' ? currentMatColorMap : null;
    matMat.normalMap = next.normalMap ?? null;
    matMat.aoMap = next.aoMap;
    matMat.roughnessMap = next.roughnessMap;
    matMat.metalnessMap = next.metalnessMap;
    if (matMat.normalMap) matMat.normalScale.set(1.2, 1.2);
    matMat.needsUpdate = true;
    return true;
  }

  function setMatColor(value) {
    if (value === 'original') {
      // 原色模式：白色不改变颜色图，展示素材本身颜色。
      matMat.map = currentMatColorMap;
      matMat.color.set(0xffffff);
    } else {
      // 实际颜色模式：移除颜色图，避免“深原图 × 亮预设色”变黑；
      // normal / ARM 仍挂着，所以桌布的物理质感保留。
      matMat.map = null;
      matMat.color.set(value);
    }
    // map 从有到无或从无到有会改变 shader define，必须重编译材质。
    matMat.needsUpdate = true;
  }

  /** 给验收和调试面板看的语义状态，不暴露整个 Three.js 材质对象 */
  function getMatAppearance() {
    return {
      mode: matMat.map ? 'original' : 'solid',
      color: `#${matMat.color.getHexString()}`,
      hasColorMap: Boolean(matMat.map),
      hasNormalMap: Boolean(matMat.normalMap),
      hasArmMap: Boolean(matMat.roughnessMap && matMat.aoMap),
    };
  }

  function getWoodUvDiagnostics() {
    return {
      frame: frame.geometry.userData.uvProjection ?? null,
      apron: apron.geometry.userData.uvProjection ?? null,
      worldSize: WOOD_UV_WORLD_SIZE,
    };
  }

  /** 桌型尺寸验收，不暴露可变配置对象 */
  function getShapeDiagnostics() {
    return {
      /** 台面外缘边长。木纹平铺轮数要按它算，不能写死 */
      outerSize: TABLE.half * 2,
      matOpeningSize: TABLE.mat.openingHalf * 2,
      height: TABLE.height,
      topThickness: TABLE.topThickness,
      visibleRailWidth: TABLE.half - TABLE.mat.openingHalf,
      railAboveMat: TABLE.mat.inset,
      matOverlap: TABLE.mat.half - TABLE.mat.openingHalf,
      outerCornerRadius: TABLE.cornerRadius,
      openingCornerRadius: TABLE.mat.openingCornerRadius,
      matCornerRadius: TABLE.mat.cornerRadius,
    };
  }

  return {
    group,
    /** 拾取用：以后点击出牌要对这个面做射线 */
    matMesh: mat,
    setWood,
    setMat,
    setMatColor,
    getMatAppearance,
    getWoodUvDiagnostics,
    getShapeDiagnostics,

    dispose() {
      scene.remove(group);
      group.traverse((o) => {
        o.geometry?.dispose?.();
      });
      woodMat.dispose();
      matMat.dispose();
    },
  };
}
