/**
 * 麻将场景的几何工具。
 *
 * 只做两件事：
 *   1. 圆角方形（台面、垫子、牌）—— 真实家具没有尖角
 *   2. 给几何体补 uv2 与归一化 uv
 *
 * 关于 uv2：
 *   Three.js 的 aoMap 默认读第二套 uv（属性名 uv2，新版叫 uv1）。
 *   不补的话 AO 完全不生效，而且不报错 —— 只是静静地没效果，
 *   很难发现。所以所有要用 ARM 的几何体都得过一道 withAoUv。
 */

import {
  Shape,
  Path,
  ShapeGeometry,
  ExtrudeGeometry,
  BoxGeometry,
} from 'three';

/**
 * 圆角矩形轮廓。
 *
 * @param {number} halfW   半宽
 * @param {number} halfH   半高
 * @param {number} radius  倒圆半径
 * @param {boolean} reverse 反向绕序（挖洞时需要）
 */
export function roundedRectShape(halfW, halfH, radius, reverse = false) {
  const r = Math.max(0, Math.min(radius, halfW, halfH));
  const s = new Shape();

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
 * 把竖着的 2D 形状摆平成水平面，并归一化 UV。
 *
 * ShapeGeometry 生成的是 XY 平面，且 UV 直接用顶点坐标（单位是米）。
 * 不归一化的话，贴图 repeat 就没法算，因为 UV 范围不是 0~1。
 */
export function layFlat(geo, halfW, halfD) {
  geo.rotateX(-Math.PI / 2);

  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  for (let i = 0; i < uv.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uv.setXY(i, (x + halfW) / (halfW * 2), (z + halfD) / (halfD * 2));
  }
  uv.needsUpdate = true;

  geo.computeVertexNormals();
  return withAoUv(geo);
}

/**
 * 拷一份 uv 到 uv1/uv2，让 aoMap 生效。
 *
 * Three r152+ 把属性名从 uv2 改成了 uv1，两个都写上，
 * 无论 vendor 里是哪个版本都能对上。
 */
export function withAoUv(geo) {
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  if (!geo.attributes.uv1) geo.setAttribute('uv1', uv.clone());
  if (!geo.attributes.uv2) geo.setAttribute('uv2', uv.clone());
  return geo;
}

/** 圆角方形平面（麻将垫、地面这类） */
export function roundedPlane(halfW, halfD, radius, segments = 8) {
  const geo = new ShapeGeometry(roundedRectShape(halfW, halfD, radius), segments);
  return layFlat(geo, halfW, halfD);
}

/**
 * 圆角方形板材（有厚度）—— 台面、垫子用。
 *
 * ExtrudeGeometry 默认沿 +Z 拉伸，所以先拉伸再绕 X 转 -90°
 * 把它摆平，此时板材占 y ∈ [-depth, 0]，顶面在 y=0。
 * 这样调用方直接把 mesh.position.y 设为“顶面高度”即可，最直观。
 */
export function roundedSlab({
  halfW,
  halfD,
  depth,
  radius,
  bevel = 0,
  curveSegments = 8,
  uvWorldSize = null,
}) {
  const shape = roundedRectShape(halfW, halfD, radius);
  const geo = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments,
  });

  geo.rotateX(-Math.PI / 2);
  // Extrude 沿 +Z；绕 X -90° 后它占 y∈[0, depth]。
  // 下移 depth，才会变成“顶面 y=0、底面 y=-depth”。
  geo.translate(0, -depth, 0);

  geo.computeVertexNormals();
  projectExtrudedUv(geo, halfW, halfD, depth, uvWorldSize);
  return withAoUv(geo);
}

/**
 * 带洞的圆角方环（木框）。
 *
 * 为什么要挖洞而不是“大板 + 盖一块垫”：
 *   两层面叠在一起会 z-fighting，而且偷懒的话垫子边缘会看到木头穿插。
 *   真实雀卓就是一圈木框内嵌一块垫，按实做反而简单。
 */
export function roundedFrame({
  outerHalf,
  innerHalf,
  depth,
  outerRadius,
  innerRadius,
  curveSegments = 8,
  uvWorldSize = null,
}) {
  const shape = roundedRectShape(outerHalf, outerHalf, outerRadius);
  const hole = roundedRectShape(innerHalf, innerHalf, innerRadius, true);
  shape.holes.push(new Path(hole.getPoints(curveSegments * 4)));

  const geo = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments,
  });

  geo.rotateX(-Math.PI / 2);
  // 同 roundedSlab：把定位原点固定在环的顶面。
  geo.translate(0, -depth, 0);

  geo.computeVertexNormals();
  projectExtrudedUv(geo, outerHalf, outerHalf, depth, uvWorldSize);
  return withAoUv(geo);
}

/**
 * 按表面方向重算挤出件 UV。
 *
 * 旧实现把所有顶点都投影到 XZ 平面。对垂直侧面来说，Y 被完全丢掉，
 * 前后侧的 V 甚至是常量；整张木纹因此被压成一条线再拉满侧面，
 * 画面就是一排没有纹理细节的竖条。
 *
 * 新规则按顶点法线选择投影平面：
 *   顶/底面：X → U、Z → V
 *   前/后侧：Y → U、X → V
 *   左/右侧：Y → U、Z → V
 *
 * 侧面故意把高度放在 U、横向长度放在 V，相当于把木纹旋转 90°：
 * 桌沿和围板沿各自长边显示横向木纹；桌腿不是挤出件，仍保持竖纹。
 *
 * uvWorldSize 不传时保持0~1归一化（桌垫等普通材质）；
 * 传入米制尺寸时按真实世界平铺。例如0.20表示纹理每20cm重复一轮：
 * 1m长桌边会重复5次，而4cm高侧面只取纹理20%的高度，
 * 不再把整张正方形贴图挤进一条窄边导致模糊。
 */
function projectExtrudedUv(geo, halfW, halfD, depth, uvWorldSize = null) {
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const normal = geo.attributes.normal;
  if (!uv || !normal) return;

  const ranges = {
    top: { minU: Infinity, maxU: -Infinity, minV: Infinity, maxV: -Infinity, count: 0 },
    sideX: { minU: Infinity, maxU: -Infinity, minV: Infinity, maxV: -Infinity, count: 0 },
    sideZ: { minU: Infinity, maxU: -Infinity, minV: Infinity, maxV: -Infinity, count: 0 },
  };

  const world = Number.isFinite(uvWorldSize) && uvWorldSize > 0;
  const scaleU = world ? uvWorldSize : null;
  const scaleV = world ? uvWorldSize : null;

  for (let i = 0; i < uv.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));

    let surface;
    let u;
    let v;
    if (ny >= nx && ny >= nz) {
      // 水平顶/底面
      surface = 'top';
      u = world
        ? (x + halfW) / scaleU
        : (x + halfW) / (halfW * 2);
      v = world
        ? (z + halfD) / scaleV
        : (z + halfD) / (halfD * 2);
    } else if (nx >= nz) {
      // 左右侧：长边沿 Z，纹理 V 沿 Z 水平展开
      surface = 'sideX';
      u = world
        ? (y + depth) / scaleU
        : (y + depth) / depth;
      v = world
        ? (z + halfD) / scaleV
        : (z + halfD) / (halfD * 2);
    } else {
      // 前后侧：长边沿 X，纹理 V 沿 X 水平展开
      surface = 'sideZ';
      u = world
        ? (y + depth) / scaleU
        : (y + depth) / depth;
      v = world
        ? (x + halfW) / scaleV
        : (x + halfW) / (halfW * 2);
    }
    uv.setXY(i, u, v);
    const range = ranges[surface];
    range.minU = Math.min(range.minU, u);
    range.maxU = Math.max(range.maxU, u);
    range.minV = Math.min(range.minV, v);
    range.maxV = Math.max(range.maxV, v);
    range.count += 1;
  }
  uv.needsUpdate = true;
  // 调试/自动验收用：侧面 U、V 都必须有跨度，任何一轴退化为常量都会重现竖条。
  geo.userData.uvProjection = ranges;
  geo.userData.uvWorldSize = world ? uvWorldSize : null;
}

/**
 * 带 uv2 的盒子。
 *
 * 桌腿、横檑、墙体这类直接用盒子就行，
 * 但一样要补 uv2，否则共用材质时 AO 会在它们身上失效。
 */
export function box(w, h, d, segments = 1) {
  return withAoUv(new BoxGeometry(w, h, d, segments, segments, segments));
}
