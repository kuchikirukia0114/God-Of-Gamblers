/**
 * 和室摆件：座布团、湯呑、掛け軸。
 *
 * 这批模型来自不同作者，尺度和原点没有任何共识：
 * 座布团建成了 2m 见方，掛け軸只有 35cm 高、还偏在离原点很远的地方。
 * 所以这里不直接用模型自带坐标，而是统一做两件事：
 *   1. 归一尺寸——把指定轴缩到真实尺寸，其余轴等比
 *   2. 归一锚点——底面贴地或整体居中，使摆放坐标真的就是物体位置
 *
 * 为什么不直接改模型根节点的 scale/position：
 *   Sketchfab 导出的根节点上本来就带着变换（常见的是米/厘米换算的
 *   0.01 缩放和 -90° 的 X 旋转）。直接赋值会把它们覆盖掉，
 *   模型立刻放大一百倍或者躺倒。因此总是套一层容器，把归一化变换
 *   加在容器上，模型本身一根手指不动。
 *
 * 多个实例用 clone()：three 的 clone 共享几何体和材质，
 * 四个坐垫只占一份显存，只是多几次 draw call。
 */

import { Object3D, Vector3, Raycaster, Box3, Frustum, Matrix4 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { PROPS } from './layout.js';
import {
  tuneModelMaterial,
  collectResources,
  disposeResources,
  countTriangles,
  instanceRepeatedMeshes,
  measure,
} from './model-utils.js';

/**
 * 创建全部摆件。
 *
 * @param {object}  opts.scene       场景
 * @param {Promise} opts.roomReady   和室的 Promise。贴墙件要向墙打射线，
 *                                   必须等房间到位；传 Promise 而不是房间本身，
 *                                   是为了让摆件的下载与房间并行。
 * @param {number}  opts.anisotropy  各向异性过滤上限
 */
export async function createProps({ scene, roomReady, anisotropy = 1 }) {
  const group = new Object3D();
  group.name = 'mahjong-props';
  scene.add(group);

  const loader = new GLTFLoader();
  const specs = Object.entries(PROPS);

  /** 加载失败的摆件。记下来而不抛，理由见下方 fetchUrl */
  const failed = [];

  /*
   * 按 URL 去重下载。
   *
   * 允许多件摆件取自同一个文件（整套家具包里挑单件），
   * 这时同一个 URL 只能下载解码一次。
   * 目前每件各用各的文件，这里等价于逐个加载。
   */
  const urls = [...new Set(specs.map(([, spec]) => spec.url))];
  const scenes = new Map();

  async function fetchUrl(url) {
    try {
      const gltf = await loader.loadAsync(url);
      scenes.set(url, gltf.scene);
    } catch (err) {
      /*
       * 摆件是装饰，缺一件不该让整个牌桌打不开。
       * 但也不能悄悄没了：记进诊断，自动验收会因此报错。
       *
       * 一个文件挂掉会连累取自它的所有摆件，所以逐个登记。
       */
      for (const [id, spec] of specs) {
        if (spec.url !== url) continue;
        failed.push({ id, url, message: err?.message ?? '未知错误' });
      }
    }
  }

  // 摆件之间互不依赖，也不依赖房间的下载；一起并行，不要把等待时间叠加
  const [, room] = await Promise.all([
    Promise.all(urls.map(fetchUrl)),
    roomReady,
  ]);

  // 向墙打射线前必须保证房间的世界矩阵是新的
  scene.updateMatrixWorld(true);

  const resources = { geometries: new Set(), materials: new Set() };
  const report = {};
  /** 每个实例的世界包围盒，用于事后判断它到底进没进画面 */
  const boxes = {};

  for (const [id, spec] of specs) {
    // 不要叫 scene：会遮蔽外层那个真正的场景参数
    const sourceScene = scenes.get(spec.url);
    if (!sourceScene) continue;

    let source;
    try {
      source = spec.node ? extractNode(sourceScene, spec.node) : sourceScene;
    } catch (err) {
      failed.push({ id, url: spec.url, message: err.message });
      continue;
    }

    // 登记整份场景而不只是取出的那一件：同一个套件里没被用到的
    // 陈设也已经解码进显存了，一样要释放
    collectResources(sourceScene, resources);
    collectResources(source, resources);
    const dropped = dropNodes(source, spec.drop);

    source.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = spec.castShadow ?? false;
      obj.receiveShadow = true;
      for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (m) tuneModelMaterial(m, anisotropy);
      }
    });

    const template = normalize(id, source, spec);
    const triangles = countTriangles(source);
    const placed = [];

    for (const placement of spec.placements) {
      const holder = new Object3D();
      holder.name = `${id}-instance`;
      holder.add(template.node.clone());

      /*
       * rotationY 必须一起传给 resolveMount。
       * 它要靠这个把「模型自身的厚度轴」换算到世界轴，
       * 不传就会在摆件转过朝向后退让错误的距离（见 worldSpan）。
       */
      const spot = placement.mount
        ? resolveMount(placement.mount, room.model, template.size, placement.rotationY ?? 0)
        : { position: placement.position, hit: null };

      holder.position.set(...spot.position);
      holder.rotation.y = placement.rotationY ?? 0;
      group.add(holder);
      holder.updateMatrixWorld(true);
      (boxes[id] ??= []).push(new Box3().setFromObject(holder));

      placed.push({
        position: spot.position.map((v) => Number(v.toFixed(3))),
        rotationY: Number((placement.rotationY ?? 0).toFixed(3)),
        // 贴墙件才有：null 表示射线没打中、用了回退坐标
        mountDistance: spot.hit === null ? null : Number(spot.hit.toFixed(3)),
      });
    }

    report[id] = {
      label: spec.label,
      instances: placed.length,
      // 单个实例的面数与总面数：高模模型一旦重复摆四份很容易失控
      triangles,
      trianglesTotal: triangles * placed.length,
      fittedSize: template.size,
      dropped,
      placements: placed,
    };
  }

  // 四个坐垫、四只茶杯共享几何体与材质，转成实例批次可直接减少重复 calls。
  // 单件挂轴、透明或多材质子网格会被工具自动保守跳过。
  const batching = instanceRepeatedMeshes(group, { name: 'props-static-instances' });

  return {
    group,

    /**
     * 给定相机，统计每件摆件有多少个实例落在视锥内。
     *
     * 摆件放错位置（陷进墙里、埋在桌下、飞到屋外）时，坐标本身
     * 往往看着还算合理，只有真正拿镜头去框才看得出来。
     * 这里不做遮挡判断，只回答「在不在取景范围内」。
     */
    inFrustum(camera) {
      camera.updateMatrixWorld();
      const frustum = new Frustum().setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse,
        ),
      );
      return Object.fromEntries(
        Object.entries(boxes).map(([id, list]) => [
          id, list.filter((b) => frustum.intersectsBox(b)).length,
        ]),
      );
    },

    /** 自动验收用：确认每件都到位、尺寸已归一、面数没失控 */
    getDiagnostics() {
      return {
        failed,
        /*
         * 实际下载了几个文件。
         *
         * 多件摆件共用一个文件时，这个数必须小于摆件数；
         * 相等则说明目前每件各用各的文件。绝不能大于。
         */
        files: urls.length,
        propCount: specs.length,
        props: report,
        batching: { ...batching, dispose: undefined },
        trianglesTotal: Object.values(report)
          .reduce((sum, p) => sum + p.trianglesTotal, 0),
      };
    },

    dispose() {
      scene.remove(group);
      batching.dispose();
      // clone 出来的实例共享同一份几何体/材质，按登记表释放一次就够
      disposeResources(resources);
    },
  };
}

/**
 * 把模型归一到真实尺寸与统一锚点。
 *
 * 包一层容器而不是改模型自身的变换，原因见文件头注释。
 * 容器变换为 T(p)·S(s)，作用在模型已有世界包围盒上：
 * 先绕原点缩放 s，再平移 p，所以 p 取 -中心·s 就能居中。
 * 各轴缩放可以不同（见 thickness），平移也要按对应轴的缩放算。
 */
function normalize(id, source, spec) {
  const { box, size, center } = measure(source);

  // 没写 fit 表示模型自身尺寸已经正确，原样使用
  let scale = 1;
  if (spec.fit) {
    const current = size[spec.fit.axis];
    if (!(current > 1e-6)) {
      throw new Error(`摆件 ${id} 的 ${spec.fit.axis} 轴尺寸为 0，无法归一化`);
    }
    scale = spec.fit.meters / current;
  }

  /*
   * 厚度单独压。
   *
   * 通用坐垫资源普遍是「抱枕」比例（3:1 上下），等比放大到座布団的
   * 宽度后厚得离谱。真实座布団是 5~8cm 的扁平方垫，只能把 Y 轴
   * 再单独压一道。布料法线会跟着略微拉伸，但软织物看不出来。
   */
  let scaleY = scale;
  if (spec.fit?.thickness) {
    if (!(size.y > 1e-6)) {
      throw new Error(`摆件 ${id} 的 Y 轴尺寸为 0，无法压厚度`);
    }
    scaleY = spec.fit.thickness / size.y;
  }

  const node = new Object3D();
  node.name = `${id}-fit`;
  node.add(source);
  node.scale.set(scale, scaleY, scale);
  node.position.set(
    -center.x * scale,
    // 贴地件对齐底面，其余整体居中（掛け軸要按中心挂在墙上）
    spec.anchor === 'floor' ? -box.min.y * scaleY : -center.y * scaleY,
    -center.z * scale,
  );

  return {
    node,
    size: [
      Number((size.x * scale).toFixed(3)),
      Number((size.y * scaleY).toFixed(3)),
      Number((size.z * scale).toFixed(3)),
    ],
  };
}

/**
 * 从一份场景里取出指定名字的子树。
 *
 * 和室家具套件把 21 件陈设摊在一个 8.77×4.62m 的场景里，
 * 每件各占一块地。我们一次只要其中一件。
 *
 * 关键是把世界矩阵烘进节点自身：
 *   节点的实际位置/旋转/缩放是父链一层层乘出来的
 *   （Sketchfab 外面套了四五层壳，常带着厘米换算的缩放）。
 *   直接 removeFromParent 会把这些变换全丢掉，模型立刻变形。
 *   先把累积的 matrixWorld 分解回自身的 TRS，才能安全脱离。
 */
function extractNode(root, name) {
  root.updateMatrixWorld(true);

  let found = null;
  root.traverse((obj) => {
    if (!found && obj.name === name) found = obj;
  });

  if (!found) {
    throw new Error(
      `套件里找不到节点：${name}。`
      + '模型可能换版本了，用 inspect-glb.mjs --all 重新核对节点名。',
    );
  }

  const world = found.matrixWorld.clone();
  found.removeFromParent();
  world.decompose(found.position, found.quaternion, found.scale);
  found.updateMatrixWorld(true);
  return found;
}


/**
 * 删掉指定名字的节点。
 *
 * Sketchfab 经常把作者场景里的灯光、地面阴影板一并导出。
 * 灯光会污染我们调好的照明，阴影板则会在榜榜米上多出一块脏斑。
 *
 * 先收集再删：traverse 过程中改动 children 会漏遍历。
 */
function dropNodes(root, names) {
  if (!names?.length) return [];
  const wanted = new Set(names);
  const targets = [];
  root.traverse((obj) => {
    if (wanted.has(obj.name)) targets.push(obj);
  });
  for (const t of targets) t.removeFromParent();
  return targets.map((t) => t.name);
}

/**
 * 贴墙定位：朝指定方向打一条射线，贴在真正打到的面上。
 *
 * 为什么不硬写 Z：
 *   墙面的确切位置取决于模型自身的板厚。同一面墙上，镶门的那段
 *   和实墙的那段还差着几厘米。硬写一个值，不是浮在墙前就是陷进墙里。
 *
 * 还要退让自身厚度的一半：摆件是按中心对齐的，只退 gap 会让
 * 背面那半片插进墙体，斜看就是一条闪烁的接缝。
 *
 * @param {number} rotationY 摆件绕 Y 的朝向，弧度。**必须传**，
 *   否则「厚度」会取错轴，见 worldSpan 的注释。
 */
function resolveMount(mount, roomModel, fittedSize, rotationY = 0) {
  const origin = new Vector3(...mount.from);
  const dir = new Vector3(...mount.dir).normalize();
  const hits = new Raycaster(origin, dir).intersectObject(roomModel, true);

  if (!hits.length) {
    console.warn('[mahjong] 摆件贴墙射线未命中，已使用回退坐标');
    return { position: [...mount.fallback], hit: null };
  }

  /*
   * 射线方向上摆件有多厚：取 dir 分量最大的那根**世界**轴。
   *
   * 注意 axis 是世界轴索引，所以不能直接拿它去索引 fittedSize——
   * 后者是模型**自身坐标系**的尺寸。摆件一旦有 rotationY，两套轴就错开了。
   *
   * 这里踩过一次：掛け軸挂侧墙时 dir=(-1,0,0)、axis=0，
   * 直接取 fittedSize[0] 拿到的是画的「宽」0.384 而不是「厚」0.032，
   * 于是退让了 192mm、画浮在离墙将近 20cm 的空中。
   * 之前挂 -Z 墙时 rotationY=0、两套轴恰好重合，这个错误一直被掩盖着。
   */
  const axis = [Math.abs(dir.x), Math.abs(dir.y), Math.abs(dir.z)]
    .reduce((best, v, i, all) => (v > all[best] ? i : best), 0);

  const clearance = (mount.gap ?? 0.01) + worldSpan(fittedSize, rotationY)[axis] / 2;

  const point = hits[0].point.clone().addScaledVector(dir, -clearance);
  return { position: [point.x, point.y, point.z], hit: hits[0].distance };
}

/**
 * 把模型自身坐标系的尺寸换算成绕 Y 旋转后的世界轴向跨度。
 *
 * 只绕 Y 转，所以 Y 跨度不变，X 与 Z 按角度混合。
 * 取绝对值是因为要的是轴对齐包围盒的**跨度**，与朝向正负无关：
 *   rotationY = 0     → [x, y, z]  原样
 *   rotationY = π/2   → [z, y, x]  宽厚互换
 *   rotationY = π/4   → 两者各占一半
 */
function worldSpan(size, rotationY) {
  const c = Math.abs(Math.cos(rotationY));
  const s = Math.abs(Math.sin(rotationY));
  return [
    size[0] * c + size[2] * s,
    size[1],
    size[0] * s + size[2] * c,
  ];
}
