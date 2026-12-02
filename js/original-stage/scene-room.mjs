/**
 * 房间：地板、地毯、四面墙与天花。
 *
 * 墙面是**分层**的，这是 90 年代港片木装修包厢的标志做法：
 *
 *     天花　　暗色，几乎看不见
 *   ──────────────────
 *     上半墙　大马士革壁纸　wallpaper
 *   ════════════════  黄铜腰线
 *     下半墙　木护墙板　　panel
 *   ──────────────────  踢脚线
 *     地面　　木地板 + 中心地毯
 *
 * 为什么不用一个 Box 包住（BackSide）：
 *   分层墙面需要不同材质，而且每面墙的贴图平铺次数要按实际尺寸算。
 *   Box 的 UV 是完全归一的，会把壁纸拉伸成不同比例。
 *
 * 只做三面墙 + 天花：玩家背后（+Z）那面永远在镜头后，
 * 而相机环绕只有 ±28°，永远转不到背后。省一面墙就省三个 draw call。
 * —— 但保留了开关，以后做大厅旋转镜头时能打开。
 */

import {
  Object3D,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  BoxGeometry,
  Color,
} from 'three';

import { ROOM, CARPET } from './layout.mjs';
import { roundedPlaneGeometry, scaleUv } from './geom.mjs';

/** 贴图平铺密度：一张贴图代表多少米 */
const TILE = {
  floor: 1.15,
  carpet: 1.30,
  panel: 0.95,
  wallpaper: 0.72,
};

export async function createRoom({ log, scene, texture, textures, theme, perf, includeBackWall = false }) {
  const group = new Object3D();
  group.name = 'room';
  scene.add(group);

  const palette = () => theme.get().color;

  /* ═════ 材质 ═════ */

  // 并行拉四套 PBR，比串行快很多
  const [floorSet, carpetSet, panelSet, paperSet] = await Promise.all([
    texture.surface('floor'),
    texture.surface('carpet'),
    texture.surface('panel'),
    texture.surface('wallpaper'),
  ]);

  const sources = {
    floor: floorSet.source,
    carpet: carpetSet.source,
    panel: panelSet.source,
    wallpaper: paperSet.source,
  };
  log.debug(`房间材质来源：${JSON.stringify(sources)}`);

  const floorMat = new MeshStandardMaterial({
    ...textures.pbr(floorSet, {
      repeat: [ROOM.width / TILE.floor, ROOM.depth / TILE.floor],
      key: 'floor',
    }),
    roughness: 0.72,
    metalness: 0,
    // 地板在暗处，略压一点亮度避免足部抢戳
    color: new Color(0xbfbfbf),
  });

  /**
   * 下面三套几何会用 scaleUv() 把 UV 放大到 1 以上。
   * 因此贴图必须启用 RepeatWrapping；仅仅缩放 UV 而保持 ClampToEdge，
   * 超过 1 的区域会反复采样贴图最后一行/列，形成截图里的长横线。
   *
   * repeat: [1,1] 看似没做缩放，但它的关键作用是让 texture factory
   * 把 color / normal / ARM 三张图全部切到 RepeatWrapping。
   */
  const carpetMat = new MeshStandardMaterial({
    ...textures.pbr(carpetSet, { repeat: [1, 1], key: 'carpet' }),
    roughness: 0.95,
    metalness: 0,
  });

  const panelMat = new MeshStandardMaterial({
    ...textures.pbr(panelSet, { repeat: [1, 1], key: 'panel' }),
    roughness: 0.62,
    metalness: 0,
  });

  const paperMat = new MeshStandardMaterial({
    ...textures.pbr(paperSet, { repeat: [1, 1], key: 'wallpaper' }),
    roughness: 0.88,
    metalness: 0,
  });

  const brassMat = new MeshStandardMaterial({
    color: new Color(palette().brass),
    // 黄铜：metalness 拉满，roughness 给 0.32。
    // 完全光滑的金属在只有一盏灯的房间里会黑成一块 ——
    // 它只反射“什么都没有”的黑暗。略粗糙才能把环境光摊开。
    metalness: 1,
    roughness: 0.32,
  });


  const darkMat = new MeshStandardMaterial({
    color: new Color(palette().void),
    roughness: 0.94,
    metalness: 0,
  });

  /* ═════ 地面 ═════ */

  const floor = new Mesh(new PlaneGeometry(ROOM.width, ROOM.depth), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = 'floor';
  group.add(floor);

  /* ═════ 地毯 ═════ */

  const carpetGeo = roundedPlaneGeometry(
    CARPET.width / 2,
    CARPET.depth / 2,
    CARPET.corner,
  );
  // 地毯要按物理尺度平铺，不能拉伸（否则绒毛方向会变形）
  scaleUv(carpetGeo, CARPET.width / TILE.carpet, CARPET.depth / TILE.carpet);

  const carpet = new Mesh(carpetGeo, carpetMat);
  carpet.position.y = CARPET.y;
  carpet.receiveShadow = true;
  carpet.name = 'carpet';
  group.add(carpet);


  /* ═════ 墙 ═════ */

  /**
   * 建一面分层墙。
   *
   * @param {number} spanWidth 墙面宽度
   * @param {[number,number,number]} pos 墙中心位置
   * @param {number} yaw 墙的朝向（法线指向房间内部）
   */
  function buildWall(spanWidth, pos, yaw, tag) {
    const wall = new Object3D();
    wall.name = `wall-${tag}`;
    wall.position.set(...pos);
    wall.rotation.y = yaw;

    /* —— 下半：护墙板 —— */
    const lowerH = ROOM.wainscot - ROOM.skirting;
    const lowerGeo = new PlaneGeometry(spanWidth, lowerH);
    scaleUv(lowerGeo, spanWidth / TILE.panel, lowerH / TILE.panel);
    const lower = new Mesh(lowerGeo, panelMat);
    lower.position.y = ROOM.skirting + lowerH / 2;
    lower.receiveShadow = true;
    wall.add(lower);

    /* —— 上半：壁纸 —— */
    const upperH = ROOM.height - ROOM.wainscot;
    const upperGeo = new PlaneGeometry(spanWidth, upperH);
    scaleUv(upperGeo, spanWidth / TILE.wallpaper, upperH / TILE.wallpaper);
    const upper = new Mesh(upperGeo, paperMat);
    upper.position.y = ROOM.wainscot + upperH / 2;
    upper.receiveShadow = true;
    wall.add(upper);

    /* —— 黄铜腰线 —— */
    const rail = new Mesh(
      new BoxGeometry(spanWidth, ROOM.chairRail, 0.022),
      brassMat,
    );
    rail.position.set(0, ROOM.wainscot, 0.012);
    rail.castShadow = false;
    wall.add(rail);

    /* —— 踢脚线 —— */
    const skirt = new Mesh(
      new BoxGeometry(spanWidth, ROOM.skirting, 0.026),
      panelMat,
    );
    skirt.position.set(0, ROOM.skirting / 2, 0.014);
    wall.add(skirt);

    group.add(wall);
    return wall;
  }

  const halfW = ROOM.width / 2;
  const halfD = ROOM.depth / 2;

  //   后墙（-Z）：法线指 +Z，所以 yaw = 0
  buildWall(ROOM.width, [0, 0, -halfD], 0, 'back');
  //   左墙（-X）：法线指 +X，yaw = +90°
  buildWall(ROOM.depth, [-halfW, 0, 0], Math.PI / 2, 'left');
  //   右墙（+X）：法线指 -X，yaw = -90°
  buildWall(ROOM.depth, [halfW, 0, 0], -Math.PI / 2, 'right');

  if (includeBackWall) {
    buildWall(ROOM.width, [0, 0, halfD], Math.PI, 'front');
  }

  /* ═════ 天花 ═════ */

  const ceiling = new Mesh(new PlaneGeometry(ROOM.width, ROOM.depth), darkMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = ROOM.height;
  ceiling.name = 'ceiling';
  group.add(ceiling);

  /* ═════ 主题响应 ═════ */

  const offTheme = theme.onChange((t) => {
    brassMat.color.set(t.color.brass);
    darkMat.color.set(t.color.void);
  });

  /* ═════ 阴影开关跟随画质 ═════ */

  const offPerf = perf.onChange((p) => {
    floor.receiveShadow = p.shadow;
    carpet.receiveShadow = p.shadow;
  });

  return {
    group,
    sources,

    dispose() {
      offTheme();
      offPerf();
      scene.remove(group);
      group.traverse((o) => {
        o.geometry?.dispose?.();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material?.dispose?.();
      });
    },
  };
}
