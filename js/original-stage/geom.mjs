/**
 * 几何工具。
 *
 * 集中处理两件事情，three 自带的 API 做不好的：
 *   1. **跑道形（stadium）轮廓** —— 牌桌的形状
 *   2. **平面 UV 重映射** —— ShapeGeometry / ExtrudeGeometry 默认的 UV
 *      是直接拿顶点的 x/y 当 uv（单位是米），不是 0~1。
 *      想把一张丝印图恰好铺满牌桌就必须重算。
 */

import {
  Shape,
  Path,
  ShapeGeometry,
  ExtrudeGeometry,
  BufferGeometry,
  Float32BufferAttribute,
} from 'three';

/**
 * 跑道形轮廓：中间一段直边 + 两头半圆。
 *
 * halfLength = 0 时退化为正圆，所以圆桌也能用这个函数。
 *
 * @param {number} halfLength 直边部分的半长
 * @param {number} radius     两头半圆半径
 * @param {boolean} [reverse] 反向绕行（做孔洞时用）
 * @returns {Shape}
 */
export function stadiumShape(halfLength, radius, reverse = false) {
  const s = new Shape();
  const hl = Math.max(0, halfLength);

  if (reverse) {
    s.absarc(hl, 0, radius, Math.PI / 2, -Math.PI / 2, true);
    s.absarc(-hl, 0, radius, -Math.PI / 2, -Math.PI * 1.5, true);
  } else {
    s.absarc(hl, 0, radius, -Math.PI / 2, Math.PI / 2, false);
    s.absarc(-hl, 0, radius, Math.PI / 2, Math.PI * 1.5, false);
  }
  s.closePath();
  return s;
}

/** 圆角矩形轮廓（地毯、牌靴底盘这类用） */
export function roundedRectShape(halfW, halfH, radius, reverse = false) {
  const r = Math.min(radius, halfW, halfH);
  const s = new Shape();

  // 四个圆角的圆心
  const cx = halfW - r;
  const cy = halfH - r;

  if (reverse) {
    s.absarc(cx, -cy, r, -Math.PI / 2, -Math.PI, true);
    s.absarc(-cx, -cy, r, Math.PI, Math.PI / 2, true);
    s.absarc(-cx, cy, r, Math.PI / 2, 0, true);
    s.absarc(cx, cy, r, 0, -Math.PI / 2, true);
  } else {
    s.absarc(cx, -cy, r, -Math.PI / 2, 0, false);
    s.absarc(cx, cy, r, 0, Math.PI / 2, false);
    s.absarc(-cx, cy, r, Math.PI / 2, Math.PI, false);
    s.absarc(-cx, -cy, r, Math.PI, Math.PI * 1.5, false);
  }
  s.closePath();
  return s;
}

/**
 * 带孔的环形形状（木沿、黄铜镶边、裙板都是这个）。
 */
export function stadiumRingShape(halfLength, outerRadius, innerHalfLength, innerRadius) {
  const shape = stadiumShape(halfLength, outerRadius);
  const inner = stadiumShape(innerHalfLength, innerRadius, true);
  shape.holes.push(new Path(inner.getPoints(64)));
  return shape;
}

/**
 * D 字轮廓（真实 21 点半圆桌）：一条平直的荷官边 + 一整条玩家圆弧。
 *
 * 方向必须和 layFlatWithNormalizedUv 的旋转对齐：
 *   该函数把 shape 绕 X 轴转 -90°，于是 shape 的 +Y 变成世界的 -Z。
 *   荷官在 -Z，所以**直边画在 +Y**，弧线朝 -Y（世界 +Z、玩家侧）鼓出。
 *
 * 用半椭圆而不是正半圆：真实赌场 21 点桌约 1.8m 宽、0.9m 深，
 * 正半圆会让桌子深度等于半宽，玩家侧凸出近一米，坐姿机位完全装不下。
 * 半椭圆保持原有 1.72×0.92 的外形包围盒，只把跑道形换成 D 字。
 *
 * @param {number} halfWidth  X 方向半宽
 * @param {number} halfDepth  Z 方向半深（直边在 +halfDepth，弧顶在 -halfDepth）
 * @param {boolean} [reverse] 反向绕行（做孔洞时用）
 * @returns {Shape}
 */
export function dShape(halfWidth, halfDepth, reverse = false) {
  const s = new Shape();
  // 椭圆圆心落在直边上，纵向半轴取满深度，弧顶正好抵住 -halfDepth
  const cy = halfDepth;
  const ry = halfDepth * 2;

  if (reverse) {
    s.absellipse(0, cy, halfWidth, ry, Math.PI * 2, Math.PI, true);
  } else {
    s.absellipse(0, cy, halfWidth, ry, Math.PI, Math.PI * 2, false);
  }
  // closePath 补上的这条线段就是荷官侧的平直桌边
  s.closePath();
  return s;
}

/** 带孔的 D 字环（半圆桌的木沿 / 镶边 / 裙板） */
export function dRingShape(outerHalfWidth, outerHalfDepth, innerHalfWidth, innerHalfDepth) {
  const shape = dShape(outerHalfWidth, outerHalfDepth);
  const inner = dShape(innerHalfWidth, innerHalfDepth, true);
  shape.holes.push(new Path(inner.getPoints(96)));
  return shape;
}

/**
 * 把平面几何体摊平到 XZ 平面，并重算 UV。
 *
 * 为什么要自己算 UV：
 *   ShapeGeometry 的 UV = 顶点的原始 x/y（单位米）。
 *   铺无缝贴图时这正好（配合 texture.repeat 就是物理尺度铺贴），
 *   但铺一张**整张图**（比如带丝印的绒布）就必须归一到 0~1。
 *
 * 关于 v 的方向（这里非常容易搞反，写清楚）：
 *   three 的贴图默认 flipY = true，意思是**图的第一行（顶部）对应 v = 1**。
 *   而我们约定绒布贴图的画布顶部是荷官侧（z = -halfDepth）。
 *   所以 v = 1 - (z + halfDepth) / depth。
 *   这样保持 flipY 默认值，法线贴图的绿通道方向也不会反。
 *
 * @param {BufferGeometry} geometry 位于 XY 平面的几何体
 * @param {number} halfWidth  X 方向半宽
 * @param {number} halfDepth  Z 方向半深
 */
export function layFlatWithNormalizedUv(geometry, halfWidth, halfDepth) {
  // XY 平面 → XZ 平面。注意旋转后 shape 的 +Y 变成了世界的 -Z
  geometry.rotateX(-Math.PI / 2);
  geometry.computeVertexNormals();

  const pos = geometry.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const width = halfWidth * 2;
  const depth = halfDepth * 2;

  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uv[i * 2] = (x + halfWidth) / width;
    uv[i * 2 + 1] = 1 - (z + halfDepth) / depth;
  }

  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return geometry;
}

/** 跑道形平面（绒布台面），UV 已归一 */
export function feltGeometry(halfLength, radius, segments = 48) {
  const geo = new ShapeGeometry(stadiumShape(halfLength, radius), segments);
  return layFlatWithNormalizedUv(geo, halfLength + radius, radius);
}

/**
 * D 字平面（半圆桌绒布台面），UV 已归一。
 *
 * 归一化用的包围盒与跑道形版本一致（±halfWidth、±halfDepth），
 * 所以丝印贴图、feltToPixel 与所有既有坐标都不需要改。
 */
export function dFeltGeometry(halfWidth, halfDepth, segments = 64) {
  const geo = new ShapeGeometry(dShape(halfWidth, halfDepth), segments);
  return layFlatWithNormalizedUv(geo, halfWidth, halfDepth);
}

/**
 * 跑道形环（木沿 / 镶边 / 裙板）。
 *
 * 用 ExtrudeGeometry 而不是自己拼：它自带 bevel，
 * 而倒角恰好就是“手靠有个圆润转角”那个感觉的来源。
 * 直角边的桌沿在暖光下会很硬，不像包浆过的旧家具。
 *
 * UV 保持 three 默认（物理尺度），因为木纹就该按真实尺寸铺。
 */
export function ringGeometry({
  halfLength,
  outerRadius,
  innerHalfLength,
  innerRadius,
  depth,
  bevel = 0,
  curveSegments = 48,
}) {
  const shape = stadiumRingShape(halfLength, outerRadius, innerHalfLength, innerRadius);

  const geo = new ExtrudeGeometry(shape, {
    depth: Math.max(0.0001, depth - bevel * 2),
    curveSegments,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
  });

  // 拉伸方向是 shape 的 +Z，旋转后变成世界 -Y，
  // 所以拉伸体会向下长。调用方按“顶面高度”定位就行。
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * D 字环（半圆桌的木沿 / 黄铜镶边 / 裙板）。
 *
 * 参数与 ringGeometry 等价，只是内外轮廓改用半宽/半深描述。
 * 拉伸方向、倒角与 UV 处理完全沿用跑道形版本，材质表现不变。
 */
export function dRingGeometry({
  outer,
  inner,
  depth,
  bevel = 0,
  curveSegments = 64,
}) {
  const shape = dRingShape(outer.halfWidth, outer.halfDepth, inner.halfWidth, inner.halfDepth);

  const geo = new ExtrudeGeometry(shape, {
    depth: Math.max(0.0001, depth - bevel * 2),
    curveSegments,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
  });

  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 圆角矩形平面（地毯），UV 已归一。
 */
export function roundedPlaneGeometry(halfW, halfD, radius, segments = 12) {
  const geo = new ShapeGeometry(roundedRectShape(halfW, halfD, radius), segments);
  return layFlatWithNormalizedUv(geo, halfW, halfD);
}

/**
 * 圆角矩形细环（地毯内框这类装饰线）。
 *
 * 为什么不用“半透明大色块盖上去”：那会把整块地毯都染色。
 * 真正要的是一条**只有 width 宽的线**，所以必须挖洞。
 */
export function roundedRingGeometry(halfW, halfD, radius, width, segments = 12) {
  const shape = roundedRectShape(halfW, halfD, radius);
  const inner = roundedRectShape(
    Math.max(0.001, halfW - width),
    Math.max(0.001, halfD - width),
    Math.max(0.001, radius - width),
    true,
  );
  shape.holes.push(new Path(inner.getPoints(segments * 4)));

  const geo = new ShapeGeometry(shape, segments);
  return layFlatWithNormalizedUv(geo, halfW, halfD);
}


/**
 * 把一个平面几何体的 UV 改成按物理尺度重复（米 → 贴图循环数）。
 * 给地毯这类“要无缝平铺但不想拉伸”的面用。
 */
export function scaleUv(geometry, repeatX, repeatY) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(i, uv.getX(i) * repeatX, uv.getY(i) * repeatY);
  }
  uv.needsUpdate = true;
  return geometry;
}
