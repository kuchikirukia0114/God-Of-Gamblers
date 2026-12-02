import {
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  MeshStandardMaterial,
  Object3D,
  PointLight,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TABLE } from './layout.mjs';

/**
 * 西部酒馆场景（用于德州扑克与 21 点）。
 *
 * 将 `./assets/doudizhu/saloon.glb` 中的跑道形长木桌 `Tab`（`Tab_lak.wood_0`）
 * 对齐到原舞台世界坐标原点 `(0, tableHeight, 0)`，长轴沿 X、短轴沿 Z，
 * 玩家坐于 +Z 侧朝 -Z 望向酒馆大厅与吧台，清空桌面摆件，并换用
 * `wood_table_001_1k` 高清 PBR 木桌贴图（color + normal_gl + arm）。
 */
const SALOON_URL = './assets/doudizhu/saloon.glb';
const SALOON_SCALE = 0.00515;
const WOOD_TABLE_TEX_BASE = './assets/textures/wood-table-001';
const TABLE_UV_REPEAT = [2.0, 2.0];

async function loadWoodTablePbrTextures(anisotropy = 8) {
  const loader = new TextureLoader();
  const [colorMap, normalMap, armMap] = await Promise.all([
    loader.loadAsync(`${WOOD_TABLE_TEX_BASE}/color.webp`),
    loader.loadAsync(`${WOOD_TABLE_TEX_BASE}/normal.webp`),
    loader.loadAsync(`${WOOD_TABLE_TEX_BASE}/arm.webp`),
  ]);

  const setupTex = (tex, colorSpace) => {
    tex.flipY = false;
    tex.colorSpace = colorSpace;
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.repeat.set(TABLE_UV_REPEAT[0], TABLE_UV_REPEAT[1]);
    tex.minFilter = LinearMipmapLinearFilter;
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
  };

  setupTex(colorMap, SRGBColorSpace);
  setupTex(normalMap, LinearSRGBColorSpace);
  setupTex(armMap, LinearSRGBColorSpace);
  armMap.channel = 0;

  return { colorMap, normalMap, armMap };
}

export async function createSaloonStage({
  log,
  scene,
  theme,
  perf,
  tableHeight = TABLE.height,
}) {
  const group = new Object3D();
  group.name = 'saloon-stage';
  scene.add(group);

  const aniso = Math.max(perf?.profile?.anisotropy ?? 4, 8);
  const [gltf, tableWoodPbr] = await Promise.all([
    new GLTFLoader().loadAsync(SALOON_URL),
    loadWoodTablePbrTextures(aniso).catch((err) => {
      log?.warn?.('高清木桌贴图 wood-table-001 加载失败，回退模型原材质', err?.message ?? err);
      return null;
    }),
  ]);
  const room = gltf.scene;
  room.name = 'saloon-room';
  group.add(room);

  const findNode = (name) => {
    let found = null;
    room.traverse((node) => {
      if (!found && (node.name === name || node.userData?.name === name)) {
        found = node;
      }
    });
    return found;
  };

  const tableNode = findNode('Tab');
  const tableMesh = findNode('Tab_lak.wood_0');
  if (!tableNode || !tableMesh) {
    throw new Error('酒馆模型缺少主牌桌节点 Tab / Tab_lak.wood_0');
  }

  // 1. 先按比例缩放并计算 Tab 的朝向，使桌面短轴（玩家入座方向）严格朝向 +Z，长轴沿 X。
  room.scale.setScalar(SALOON_SCALE);
  room.updateMatrixWorld(true);

  const tableMatrix = tableNode.matrixWorld.clone();
  const shortAxis = new Vector3().setFromMatrixColumn(tableMatrix, 0);
  const yaw = Math.atan2(-shortAxis.x, shortAxis.z);
  room.rotation.y = yaw;
  room.updateMatrixWorld(true);

  // 2. 旋转后桌面长宽已与世界 X/Z 轴对齐，将桌面顶面中心平移到 (0, tableHeight, 0)，
  //    并预留 0.4mm 微间隙以彻底杜绝薄扑克牌在斜视角下与木桌面 z-fighting。
  const tableBox = new Box3().setFromObject(tableMesh);
  const tableCenter = tableBox.getCenter(new Vector3());
  room.position.set(
    -tableCenter.x,
    tableHeight - tableBox.max.y - 0.0004,
    -tableCenter.z,
  );
  room.updateMatrixWorld(true);

  // 3. 清理材质、移除地面木桶（vedro）、清空当前牌桌桌面全部餐具/酒瓶/烛台/木板，并隐藏玩家正下方的座椅以防低头穿模。
  const fixedMaterials = new Set();
  const toRemove = [];
  const tempBox = new Box3();
  const tempCenter = new Vector3();

  room.traverse((node) => {
    if (!node.isMesh) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];

    for (const material of materials) {
      if (!material || fixedMaterials.has(material)) continue;
      fixedMaterials.add(material);
      material.depthWrite = !material.transparent;
      material.alphaTest = 0;
      if ('transmission' in material) {
        material.transmission = 0;
        material.transmissionMap = null;
      }
      if ('clearcoat' in material) material.clearcoat = 0;
      if (material.name === 'dask' || material.name === 'ends' || material.name === 'lak.wood') {
        material.roughness = 0.52;
      }
      if (material.name === 'wood.text.dark') {
        material.roughness = 0.36;
      }
      material.needsUpdate = true;
    }

    // 移除地面与二楼桶状杂物
    if (materials.some((m) => m?.name === 'vedro')) {
      toRemove.push(node);
      return;
    }

    if (node === tableMesh) {
      if (tableWoodPbr) {
        const geom = node.geometry;
        if (geom?.attributes?.uv && !geom.attributes.uv1) {
          geom.setAttribute('uv1', geom.attributes.uv);
        }
        const hdTableMat = new MeshStandardMaterial({
          name: 'wood_table_001',
          map: tableWoodPbr.colorMap,
          normalMap: tableWoodPbr.normalMap,
          normalScale: new Vector2(0.42, 0.42),
          aoMap: tableWoodPbr.armMap,
          aoMapIntensity: 0.85,
          roughnessMap: tableWoodPbr.armMap,
          roughness: 1.35,
          metalnessMap: tableWoodPbr.armMap,
          metalness: 0,
          color: new Color(0xebd8c8),
        });
        node.material = hdTableMat;
        fixedMaterials.add(hdTableMat);
      }
      node.castShadow = false;
      node.receiveShadow = true;
      return;
    }

    tempBox.setFromObject(node);
    tempBox.getCenter(tempCenter);

    // 清空当前牌桌（Tab_lak.wood_0）桌面上的全部餐盘、食物、刀叉、酒杯、酒瓶、花瓶、蜡烛与垫板
    const onPlayTabletop = Math.abs(tempCenter.x) <= 0.92
      && Math.abs(tempCenter.z) <= 0.56
      && tempBox.min.y >= tableHeight - 0.03
      && tempBox.max.y <= tableHeight + 0.55;
    if (onPlayTabletop) {
      toRemove.push(node);
      return;
    }

    // 隐藏玩家自身座位（+Z 正中）的椅子，避免第一人称低头时看到身下椅背/坐垫
    const isPlayerOwnChair = Math.abs(tempCenter.x) <= 0.30
      && tempCenter.z >= 0.35
      && tempCenter.z <= 0.95
      && tempBox.max.y <= tableHeight + 0.25;
    if (isPlayerOwnChair) {
      toRemove.push(node);
      return;
    }

    // 静态酒馆结构不参与每帧动态阴影投射，仅由桌面接收扑克与筹码的高清阴影
    node.castShadow = false;
    node.receiveShadow = true;
  });

  for (const node of toRemove) {
    node.removeFromParent();
  }

  // 4. 酒馆远景氛围补光（吧台暖光、大厅补光与斜向暖阳，不投射动态阴影以保证发牌流畅）
  const lightGroup = new Object3D();
  lightGroup.name = 'saloon-ambient-lights';
  group.add(lightGroup);

  const hemi = new HemisphereLight(0xd8e2f0, 0x3d281b, 0.28);
  lightGroup.add(hemi);

  const sun = new DirectionalLight(0xffe4bc, 1.35);
  sun.position.set(-4.5, 5.5, -3.5);
  sun.target.position.set(0, tableHeight, -2.5);
  sun.castShadow = false;
  lightGroup.add(sun, sun.target);

  const barLight = new PointLight(0xffc17f, 3.2, 11, 2);
  barLight.position.set(-3.2, tableHeight + 1.45, -6.2);
  lightGroup.add(barLight);

  const hallFill = new PointLight(0xffd9a3, 2.4, 10, 2);
  hallFill.position.set(-1.5, tableHeight + 1.65, -2.8);
  lightGroup.add(hallFill);

  scene.background = new Color('#1a1410');

  const offPerf = perf.onChange((p) => {
    tableMesh.receiveShadow = Boolean(p.shadow);
  });

  const offTheme = theme.onChange(() => {
    scene.background = new Color('#1a1410');
  });

  log?.info?.(`西部酒馆场景已加载（已清理桌面与杂物节点 ${toRemove.length} 个）`);

  const roomApi = {
    group,
    sources: { saloon: SALOON_URL },
    dispose() {
      offPerf();
      offTheme();
      scene.remove(group);
      group.traverse((obj) => {
        obj.geometry?.dispose?.();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m?.dispose?.());
        else obj.material?.dispose?.();
      });
      if (tableWoodPbr) {
        tableWoodPbr.colorMap?.dispose?.();
        tableWoodPbr.normalMap?.dispose?.();
        tableWoodPbr.armMap?.dispose?.();
      }
    },
  };

  const tableApi = {
    group: tableNode,
    felt: tableMesh,
    sources: { wood: tableWoodPbr ? 'asset:wood-table-001' : 'saloon:lak.wood' },
    dispose() {},
  };

  return [roomApi, tableApi];
}
