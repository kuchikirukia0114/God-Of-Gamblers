/** 四块折角框共用的圆角实体几何；不再用贴图画斜面、亮边或接缝。 */
import { Shape, Vector2, ExtrudeGeometry } from '../../../vendor/three/three.module.js';
import { CENTER_PANEL } from '../layout.js';
import { FRAME_SEGMENT } from './center-art.js';

function roundedFrameShape() {
  const { half, frame } = CENTER_PANEL;
  const vertices = FRAME_SEGMENT.map(([x, y]) => new Vector2(x * half, -y * half));
  const corners = vertices.map((point, i) => {
    const incoming = vertices[(i + vertices.length - 1) % vertices.length].clone().sub(point);
    const outgoing = vertices[(i + 1) % vertices.length].clone().sub(point);
    // 同时圆化内凹转角和外凸端角，裁切量限制在邻边以内，避免短边被吃光。
    const cut = Math.min(frame.corner, incoming.length() * 0.35, outgoing.length() * 0.35);
    return {
      point,
      entry: point.clone().add(incoming.normalize().multiplyScalar(cut)),
      exit: point.clone().add(outgoing.normalize().multiplyScalar(cut)),
    };
  });
  const shape = new Shape();
  shape.moveTo(corners[0].entry.x, corners[0].entry.y);
  corners.forEach(({ point, entry, exit }, i) => {
    if (i > 0) shape.lineTo(entry.x, entry.y);
    shape.quadraticCurveTo(point.x, point.y, exit.x, exit.y);
  });
  shape.closePath();
  return shape;
}

/**
 * 倒圆和侧面平滑连接；平顶/平底保持统一垂直法线。
 * 不能把倒角法线混进大平面，否则三角剖分会变成可见的斜线、三角色差。
 */
function smoothFrameNormals(geometry, depth) {
  const position = geometry.attributes.position, normal = geometry.attributes.normal;
  const sums = new Map(), keys = [];
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)]
      .map(v => Math.round(v * 1e7)).join(',');
    keys.push(key);
    const sum = sums.get(key) ?? [0, 0, 0];
    sum[0] += normal.getX(i);
    sum[1] += normal.getY(i);
    sum[2] += normal.getZ(i);
    sums.set(key, sum);
  }
  for (let i = 0; i < normal.count; i++) {
    const height = position.getY(i);
    // 包括与平面重合的倒角端点，让圆边的光照连续过渡到真正的平顶/平底。
    if (Math.abs(height - depth) < 1e-7) {
      normal.setXYZ(i, 0, 1, 0);
      continue;
    }
    if (Math.abs(height) < 1e-7) {
      normal.setXYZ(i, 0, -1, 0);
      continue;
    }
    const [x, y, z] = sums.get(keys[i]);
    const length = Math.hypot(x, y, z) || 1;
    normal.setXYZ(i, x / length, y / length, z / length);
  }
  normal.needsUpdate = true;
}

export function createCenterFrameGeometry() {
  const { frame } = CENTER_PANEL;
  const geometry = new ExtrudeGeometry(roundedFrameShape(), {
    depth: frame.depth - frame.bevel * 2,
    bevelEnabled: true,
    bevelThickness: frame.bevel,
    bevelSize: frame.bevel,
    // 将倒角向轮廓内部收，侧壁不外胀；相邻框块不会因倒角挤到一起。
    bevelOffset: -frame.bevel,
    bevelSegments: 4,
    curveSegments: 6,
    steps: 1,
  });
  // 高度包含上下倒圆：底面为0、顶面恰好为frame.depth，整块贴住主盘。
  geometry.translate(0, 0, frame.bevel);
  geometry.rotateX(-Math.PI / 2);
  smoothFrameNormals(geometry, frame.depth);
  // 保留 ExtrudeGeometry 的顶/底面(材质0)与侧面/倒圆(材质1)分组。
  // 侧面可单独提亮，避免厚度与接影叠加成黑色描边。
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
