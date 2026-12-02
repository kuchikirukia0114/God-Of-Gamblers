/**
 * 外部 GLB 模型的公共处理。
 *
 * 和室和摆件都是 Sketchfab 导出的 GLB，碰到的问题是同一批：
 * 贴图要设各向异性、环境反射要压一压、卸载时要逐槽位释放贴图。
 * 集中在一处，免得两边各写一份、改了一边忘了另一边。
 */

import { Box3, Group, InstancedMesh, Matrix4, Vector3 } from 'three';

/**
 * 材质上所有可能挂贴图的槽位。
 *
 * three 不会在 material.dispose() 时顺手释放贴图，
 * 必须自己逐个找出来 dispose，否则显存一直留着。
 */
export const TEXTURE_SLOTS = [
  'map', 'normalMap', 'aoMap', 'roughnessMap', 'metalnessMap', 'emissiveMap',
];

/**
 * 给模型自带材质做最小调整。
 *
 * 只动两个地方，不改颜色也不改粗糙度——那是作者调好的：
 *   anisotropy      斜着看榜榜米、座布团时不致于糊成一片
 *   envMapIntensity 这批模型大多只有 baseColor，环境反射太强会发灏
 *
 * 幂等：同一份材质常被几十个 mesh 共享，打个标记避免重复处理。
 */
export function tuneModelMaterial(material, anisotropy, envMapIntensity = 0.55) {
  if (material.userData.__mjTuned) return;
  for (const slot of TEXTURE_SLOTS) {
    const tex = material[slot];
    if (tex) tex.anisotropy = anisotropy;
  }
  material.envMapIntensity = envMapIntensity;
  material.needsUpdate = true;
  material.userData.__mjTuned = true;
}

/**
 * 登记子树里用到的全部几何体与材质。
 *
 * 必须在裁剪之前调：被裁掉的节点和留下的节点可能共享同一份
 * BufferGeometry（和室就是同一块墙板复制几十次拼的）。
 * 裁完再收集会漏掉一部分，dispose 时就泄漏显存。
 */
export function collectResources(root, into) {
  const bag = into ?? { geometries: new Set(), materials: new Set() };
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    bag.geometries.add(obj.geometry);
    for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (m) bag.materials.add(m);
    }
  });
  return bag;
}

/** 释放 collectResources 登记的全部资源（含贴图） */
export function disposeResources({ geometries, materials }) {
  for (const geo of geometries) geo.dispose();
  for (const m of materials) {
    for (const slot of TEXTURE_SLOTS) m[slot]?.dispose?.();
    m.dispose();
  }
}

/** 单个 Mesh 在 Three.js 主颜色通道中会产生多少次绘制。 */
function meshDrawCalls(mesh) {
  if (!Array.isArray(mesh.material)) return 1;
  return mesh.geometry.groups.filter(group => mesh.material[group.materialIndex]).length || 1;
}

/**
 * 统计外部模型的网格与理论主通道 draw calls。
 * 阴影通道不计入：房间不投影；摆件是否投影会另外由 renderer.info 反映。
 */
export function getModelRenderStats(root) {
  let meshes = 0, instances = 0, drawCalls = 0, transparentCalls = 0;
  const geometries = new Set(), materials = new Set();
  root.traverse((obj) => {
    if (!obj.isMesh || obj.visible === false) return;
    meshes++;
    instances += obj.isInstancedMesh ? obj.count : 1;
    geometries.add(obj.geometry);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.filter(Boolean).forEach(material => materials.add(material));
    const calls = meshDrawCalls(obj);
    drawCalls += calls;
    if (mats.some(material => material?.transparent)) transparentCalls += calls;
  });
  return {
    meshes,
    instances,
    drawCalls,
    transparentCalls,
    geometries: geometries.size,
    materials: materials.size,
  };
}

/**
 * 把同一子树里重复使用“相同几何体 + 相同材质”的静态 Mesh 改为 InstancedMesh。
 *
 * GLB 房间通常由同一块墙板/榻榻米复制几十次拼成；摆件则是 clone 出四份。
 * 实例化不复制顶点、不改 UV/材质/透明排序，只把多次 draw call 合成一次。
 * 单件、蒙皮、变形目标和多材质数组均保守跳过，避免改变复杂模型语义。
 */
export function instanceRepeatedMeshes(root, { minInstances = 2, name = 'model-instances' } = {}) {
  root.updateMatrixWorld(true);
  const before = getModelRenderStats(root);
  const geometryIds = new Map(), materialIds = new Map();
  let nextGeometryId = 1, nextMaterialId = 1;
  const groups = new Map();

  root.traverse((obj) => {
    if (!obj.isMesh || obj.visible === false || obj.isInstancedMesh || obj.isSkinnedMesh
      || obj.morphTargetInfluences) return;
    // 多材质模型的 geometry.groups 与渲染顺序更复杂，先保守保留原样。
    if (Array.isArray(obj.material) || !obj.geometry || !obj.material) return;
    // 透明物体需要逐物体排序；合成实例后只剩一个排序中心，障子等会前后穿插。
    if (obj.material.transparent || obj.material.opacity < 1) return;
    if (!geometryIds.has(obj.geometry)) geometryIds.set(obj.geometry, nextGeometryId++);
    if (!materialIds.has(obj.material)) materialIds.set(obj.material, nextMaterialId++);
    const key = [
      geometryIds.get(obj.geometry), materialIds.get(obj.material),
      obj.castShadow ? 1 : 0, obj.receiveShadow ? 1 : 0,
      obj.renderOrder,
    ].join('/');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(obj);
  });

  const container = new Group();
  container.name = name;
  root.add(container);
  root.updateMatrixWorld(true);
  const inverseRoot = root.matrixWorld.clone().invert();
  const localMatrix = new Matrix4();
  let batches = 0, replacedMeshes = 0;

  for (const meshes of groups.values()) {
    if (meshes.length < minInstances) continue;
    const source = meshes[0];
    const batch = new InstancedMesh(source.geometry, source.material, meshes.length);
    batch.name = `${name}-${batches}`;
    batch.castShadow = source.castShadow;
    batch.receiveShadow = source.receiveShadow;
    batch.renderOrder = source.renderOrder;
    meshes.forEach((mesh, index) => {
      mesh.updateWorldMatrix(true, false);
      localMatrix.multiplyMatrices(inverseRoot, mesh.matrixWorld);
      batch.setMatrixAt(index, localMatrix);
      mesh.removeFromParent();
    });
    batch.instanceMatrix.needsUpdate = true;
    batch.computeBoundingBox();
    batch.computeBoundingSphere();
    container.add(batch);
    batches++;
    replacedMeshes += meshes.length;
  }

  if (!batches) container.removeFromParent();
  const after = getModelRenderStats(root);
  return {
    before,
    after,
    batches,
    replacedMeshes,
    dispose() {
      container.traverse(obj => { if (obj.isInstancedMesh) obj.dispose(); });
      container.removeFromParent();
    },
  };
}

/** 子树的三角面总数，用于监控摆件开销 */
export function countTriangles(root) {
  let total = 0;
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const g = obj.geometry;
    const count = g.index ? g.index.count : g.attributes.position?.count ?? 0;
    total += count / 3;
  });
  return Math.round(total);
}

/**
 * 当前子树在世界坐标下的包围盒尺寸与中心。
 *
 * 返回普通数组而不是 Vector3，方便直接写进诊断 JSON。
 */
export function measure(object) {
  object.updateMatrixWorld(true);
  const box = new Box3().setFromObject(object);
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  return { box, size, center };
}
