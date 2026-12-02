/**
 * 和室（外部 GLB 模型，已定稿）。
 *
 * 为什么不再程序化搭墙：
 *   旧实现用四个平面 + 几条 Box 拼出“墙 + 踢脚 + 长押 + 障子”，
 *   结果就是一整面 4m 宽的空白灰泥墙。真实旧宅的柱、长押、
 *   鸭居、欄間透雕、天花木格靠手搭盒子是凑不出来的。
 *
 * 为什么完全用模型自带材质：
 *   这个模型每张贴图都是图集——一张图里同时画了木框和灰泥、
 *   或者草席和席边（Wall 一张就包含 16 个 UV 岛）。
 *   整块换成平铺材质会把木框一起冲掉，反而比原样差。
 *   房间已定稿，所以接管机制整个移除，只保留加载与裁剪。
 *
 * 还做一件事：裁掉屋外的“标准件母版”。
 *   模型作者把一块墙板、一张榜榜米、一扇欄間摆在房子外面，
 *   房间是把它们复制粘贴拼出来的。母版本身不属于场景。
 */

import { Object3D, Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { ROOM_MODEL } from './layout.js';
import {
  tuneModelMaterial,
  collectResources,
  disposeResources,
  measure,
} from './model-utils.js';

/**
 * 创建和室。
 *
 * 异步：必须等 GLB 下载解析完。
 * 调用方（stage）本来就是 async，不额外增加复杂度。
 *
 * @param {object}  opts.scene       场景
 * @param {number}  opts.anisotropy  各向异性过滤上限
 */
export async function createRoom({ scene, anisotropy = 1 }) {
  const group = new Object3D();
  group.name = 'mahjong-room';

  /*
   * 整间房的朝向。
   *
   * 转 group 而不是 model：model 靠 offset 把主间中心挪到了原点，
   * 绕原点转半圈主间仍居中。若转 model，变换顺序是 T·R，
   * offset 会先被旋转带走，主间中心要跑到 Z=+1.5。
   *
   * 必须在 createProps 的贴墙射线之前生效——Raycaster 用的是 matrixWorld，
   * 而 matrixWorld 是沿父链累积的，所以只要这里先转好、
   * 下面 model.updateWorldMatrix(true, true) 再刷一遍，
   * props 打出去的射线就自动落在转向后的墙上。
   * 反过来说，如果把旋转挪到 createProps 之后，掛け軸会挂到原来那面墙上。
   */
  group.rotation.y = ROOM_MODEL.rotationY ?? 0;

  scene.add(group);
  group.updateMatrixWorld(true);

  /* ═════ 加载模型 ═════ */

  let gltf;
  try {
    gltf = await new GLTFLoader().loadAsync(ROOM_MODEL.url);
  } catch (err) {
    throw new Error(
      `和室模型加载失败：${ROOM_MODEL.url}\n`
      + `请确认文件存在于 素材/麻将相关素材/模型/ 下（${err?.message ?? '未知错误'}）`,
    );
  }

  const model = gltf.scene;
  model.name = 'washitsu-model';

  // 必须在裁剪之前登记：被裁掉的节点与保留节点共享几何体
  const resources = collectResources(model);

  const pruned = pruneToRoom(model);

  /*
   * 截短必须在设置 offset 之前。
   *
   * trimX 的 keepHalf 是按「模型自己的 X 中心在原点」定的，
   * 先挪了 offset 再截，判定基准就跟着偏了。
   */
  const trimmed = trimAlongX(model, ROOM_MODEL.trimX);

  // 把主间中心挪到原点，麻将桌才正好落在房间正中
  model.position.set(...ROOM_MODEL.offset);
  group.add(model);
  /*
   * 刷到世界矩阵。
   *
   * 第二个参数 true 会连子树一起更新，这样 props 的贴墙射线
   * 才能拿到含 group 旋转的正确网格位置。
   */
  model.updateWorldMatrix(true, true);

  /* ═════ 阴影与贴图微调 ═════ */

  const materialNames = new Set();

  model.traverse((obj) => {
    if (!obj.isMesh) return;

    // 地面和墙面接阴影；模型本身不投影，
    // 否则只为桌子服务的那盏聚光要多渲染一堆墙体阴影图。
    obj.castShadow = false;
    obj.receiveShadow = true;

    for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (!m) continue;
      materialNames.add(m.name || '(无名)');
      tuneModelMaterial(m, anisotropy);
    }
  });

  const { box: bounds, size } = measure(model);

  return {
    group,
    model,

    /** 自动验收用：确认母版已裁、尺寸正确、材质全部来自模型 */
    getDiagnostics() {
      return {
        url: ROOM_MODEL.url,
        rotationY: Number(group.rotation.y.toFixed(4)),
        // 被裁掉的「标准件母版」，正常应为一批屋外的散件
        pruned,
        // 沿 X 截短：删掉的模块 + 移到新边界的端墙
        trimmed,
        materials: [...materialNames].sort(),
        size: [size.x, size.y, size.z].map((v) => Number(v.toFixed(3))),
        floorY: Number(bounds.min.y.toFixed(3)),
      };
    },

    dispose() {
      scene.remove(group);
      // 用裁剪前登记的全量集合：只遍历现有子树会漏掉被裁节点的几何体
      disposeResources(resources);
    },
  };
}

/**
 * 找到真正的内容根。
 *
 * Sketchfab 导出的 FBX 外面套了好几层单子节点的壳
 * （Sketchfab_model / xxx.fbx / Object_2 / RootNode），
 * 真正的内容都挂在最里面那层。逐层下钻到第一个有多个子节点的层。
 */
function findContentRoot(model) {
  let root = model;
  while (root.children.length === 1 && !root.isMesh) root = root.children[0];
  return root;
}

/**
 * 裁掉房子以外的「标准件母版」。
 *
 * 按白名单裁内容根的直接子节点。
 *
 * 只 remove、不 dispose：母版和房间里的实例共享几何体，
 * 这里 dispose 会把还在用的墙板一起清掉。
 *
 * @returns {string[]} 被裁掉的节点名，供验收核对
 */
function pruneToRoom(model) {
  const root = findContentRoot(model);
  const keep = new Set(ROOM_MODEL.keepNodes);
  const removed = [];

  // 复制一份再遍历：removeFromParent 会改动 children 数组本身
  for (const child of [...root.children]) {
    if (keep.has(child.name)) continue;
    removed.push(child.name || '(无名)');
    child.removeFromParent();
  }

  const missing = ROOM_MODEL.keepNodes.filter(
    (name) => !root.children.some((c) => c.name === name),
  );
  if (missing.length) {
    throw new Error(
      `和室模型缺少应保留的节点：${missing.join(', ')}。`
      + '模型可能换版本了，请重新核对 ROOM_MODEL.keepNodes。',
    );
  }

  return removed;
}

/**
 * 沿 X 方向把房间截短。
 *
 * 模型是严格的 1.5m 模块网格拼的，所以不用改任何几何体或 UV：
 *   超出范围的整块删掉
 *   两端的端墙整体移到新边界上
 *
 * 端墙靠形状认，不靠名字：
 *   垂直于 X 的薄片（X 跨度远小于 Z 跨度）就是端墙。
 *   把 master_plain_wall5~12 这种名字写死的话，模型换个版本就全废，
 *   而且“哪几块是端墙”本来就是几何事实，不是命名约定。
 *
 * @returns {{removed: string[], moved: object[], keepHalf: number}}
 */
function trimAlongX(model, spec) {
  if (!spec) return null;

  const { keepHalf, expectedSideWalls } = spec;
  model.updateMatrixWorld(true);

  const root = findContentRoot(model);
  const box = new Box3();
  const removed = [];
  const moved = [];

  // 容差：模块边界刚好落在 keepHalf 上是常态，浮点误差不能算越界
  const EPS = 1e-3;

  for (const groupNode of root.children) {
    // 复制一份再遍历：removeFromParent 会改动 children 数组本身
    for (const module of [...groupNode.children]) {
      box.setFromObject(module);
      if (!Number.isFinite(box.min.x)) continue;

      // 完全在保留范围内：不动
      if (box.min.x >= -keepHalf - EPS && box.max.x <= keepHalf + EPS) continue;

      const spanX = box.max.x - box.min.x;
      const spanZ = box.max.z - box.min.z;

      /*
       * 端墙：删了房间就漏了，所以改为整体平移到新边界。
       * 把它的外表面（朝屋外那一侧）对齐到 ±keepHalf。
       */
      if (spanX < spanZ * 0.2) {
        const side = box.min.x < 0 ? -1 : 1;
        const outer = side < 0 ? box.min.x : box.max.x;
        const dx = side * keepHalf - outer;
        moveWorldX(module, dx);
        moved.push({ name: module.name || '(无名)', dx: Number(dx.toFixed(3)) });
        continue;
      }

      removed.push(module.name || '(无名)');
      module.removeFromParent();
    }
  }

  if (moved.length !== expectedSideWalls) {
    throw new Error(
      `截短房间时识别出 ${moved.length} 块端墙，应为 ${expectedSideWalls} 块。`
      + '模型可能换版本了，用 glb-layout.mjs --under walls 重新核对模块划分。',
    );
  }

  return { removed, moved, keepHalf };
}

/**
 * 在世界坐标下沿 X 平移一个节点。
 *
 * 不能直接改 position.x：节点的父链上带着 Sketchfab 的
 * 厘米→米缩放（常见 0.01），本地一个单位不等于世界一米。
 * 先取世界位置、加上位移、再换回父空间，才与缩放无关。
 */
function moveWorldX(node, dx) {
  const world = new Vector3();
  node.getWorldPosition(world);
  world.x += dx;
  node.parent.worldToLocal(world);
  node.position.copy(world);
  node.updateMatrixWorld(true);
}
