/**
 * 牌桌：绒布台面 + 丝印 + 木沿 + 黄铜镶边 + 裙板 + 中柱底座。
 *
 * 层次（从下往上）：
 *   0.652  裙板顶
 *   0.738  木沿底
 *   0.755  绒布面   ← TABLE.height，所有牌与筹码都以此为基准
 *   0.7554 丝印层
 *   0.7585 黄铜镶边
 *   0.768  木沿顶（手靠比台面高一点，真牌桌就是这样）
 *
 * 为什么层高差都取到 0.1mm 级：
 *   z-fighting 在斜视角下特别明显，两个面差 0.4mm 就能完全避开，
 *   而 0.4mm 在镜头里又看不出来。再大就能看到丝印“浮”在布上了。
 */

import {
  Object3D,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  CylinderGeometry,
  Color,
  DoubleSide,
} from 'three';

import {
  TABLE, FELT_BOUNDS, sectionBounds, tableShapeFor, tableLiftFor,
} from './layout.mjs';
import {
  feltGeometry, ringGeometry, dFeltGeometry, dRingGeometry,
} from './geom.mjs';
import { drawFeltPrint, printSizeFor, PRINT_LIFT } from './felt-print.mjs';

/** 绒布布纹的平铺密度：一张贴图代表多少米 */
const FELT_TILE = 0.34;

export async function createTable({ log, scene, texture, textures, theme, perf, gameId = 'blackjack' }) {
  const group = new Object3D();
  group.name = 'table';
  scene.add(group);

  /**
   * 21 点用真实赌场半圆桌和较窄木沿，其余玩法保持跑道形长桌。
   * 绒布尺寸、台面高度和所有玩法坐标均保持不变。
   *
   * 下面两个工厂函数把“选形状”这件事收敛到一处，
   * 各层网格照旧按原来的顺序和高度创建。
   */
  const shape = tableShapeFor(gameId);
  const isSemicircle = shape === 'semicircle';
  const tableLift = tableLiftFor(gameId);
  /**
   * 21 点使用更窄、更薄的专用木沿；其他玩法继续使用原桌参数。
   * railOuter 同时提供阴影遮挡层的外轮廓，防止遮挡层越过新木沿露出来。
   */
  const railOuter = isSemicircle ? TABLE.blackjackRail.outer : TABLE.outer;
  const railProfile = isSemicircle ? TABLE.blackjackRail : TABLE.rail;

  /** 平面台面（绒布、丝印、阴影遮挡层） */
  const surfaceGeometry = (section, segments) => {
    const { halfWidth, halfDepth } = sectionBounds(section);
    return isSemicircle
      ? dFeltGeometry(halfWidth, halfDepth, segments)
      : feltGeometry(section.halfLength, section.radius, segments);
  };

  /** 带孔的环（木沿、黄铜镶边、裙板） */
  const bandGeometry = ({ outer, inner, depth, bevel = 0, curveSegments }) => {
    if (isSemicircle) {
      return dRingGeometry({
        outer: sectionBounds(outer),
        inner: sectionBounds(inner),
        depth,
        bevel,
        curveSegments,
      });
    }
    return ringGeometry({
      halfLength: outer.halfLength,
      outerRadius: outer.radius,
      innerHalfLength: inner.halfLength,
      innerRadius: inner.radius,
      depth,
      bevel,
      curveSegments,
    });
  };

  const palette = () => theme.get().color;

  const [feltSet, woodSet] = await Promise.all([
    texture.surface('felt'),
    texture.surface('wood'),
  ]);

  const sources = { felt: feltSet.source, wood: woodSet.source };
  log.debug(`牌桌材质来源：${JSON.stringify(sources)}`);

  /* ═════ 绒布 ═════ */

  /**
   * 绒布材质。
   *
   * roughness 给 0.94：呢绒几乎不反光。给低了会变成绿丝绸。
   * normalScale 抬到 1.35：强化绒毛颗粒，否则暖光下看起来是绿纸片。
   *
   * 【color 必须接近白色，不能再叠主题绿】
   * 烘焙出来的 felt 颜色图本身就是墨绿的（平均 R48 G120 B48）。
   * 再乘一个 #1f5138 等于把绿色乘两遍 —— 结果是近乎黑的暗绿，
   * 在暖光下反而被灯色拉成土褐，桌面完全看不出是绿的。
   * 这里只做极轻的降亮（0.88），把桌面压得比木沿暗一点。
   */
  const feltRepeat = [FELT_BOUNDS.width / FELT_TILE, FELT_BOUNDS.depth / FELT_TILE];
  const feltMat = new MeshStandardMaterial({
    ...textures.pbr(feltSet, { repeat: feltRepeat, key: 'felt' }),
    color: new Color(0xe0e0e0),
    roughness: 0.94,
    metalness: 0,
  });
  if (feltMat.normalMap) feltMat.normalScale.set(1.35, 1.35);

  const feltMesh = new Mesh(
    surfaceGeometry(TABLE.felt, 56),
    feltMat,
  );
  feltMesh.position.y = TABLE.height + tableLift;
  /**
   * 绒布只负责接收牌与筹码的阴影，绝不能让它自己投影。
   *
   * 之前为了阻止牌影穿透桌面，把 feltMesh.castShadow 打开了；
   * 但跑道形平面的边缘会写进阴影贴图。中画质只有 512px 阴影图，
   * 这个边缘被放大成截图里那条粗黑弧线。高画质分辨率较高所以不明显，
   * 低画质关闭阴影所以也看不到，恰好只在中画质暴露。
   */
  feltMesh.castShadow = false;
  feltMesh.receiveShadow = true;
  feltMesh.name = 'felt';
  group.add(feltMesh);

  /**
   * 不可见的整桌阴影遮挡层。
   *
   * 旧版与绒布同尺寸且仅低 4mm；阴影 normalBias 足以把它的跑道形边缘
   * 偏移到绒布上，高画质下就成了截图里的粗黑弧线。
   *
   * 现在遮挡层覆盖整张桌子的外轮廓，并下沉到木沿/桌裙内部：
   *   · 边缘藏在木沿外缘下方，不可能横穿绿色绒布；
   *   · 仍会在 shadow map 中封住整张桌板，阻止牌影落到地毯；
   *   · colorWrite/depthWrite 关闭，不参与正常画面和拾取。
   */
  const shadowBlocker = new Mesh(
    surfaceGeometry(railOuter, 56),
    new MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      side: DoubleSide,
    }),
  );
  shadowBlocker.position.y = railProfile.baseY + tableLift - 0.010;
  shadowBlocker.castShadow = perf.profile.shadow;
  shadowBlocker.receiveShadow = false;
  shadowBlocker.name = 'table-shadow-blocker';
  group.add(shadowBlocker);

  /* ═════ 丝印 ═════ */

  // Canvas 必须等字体真正载入后再绘字，否则首次进入牌桌会退回系统衬线体，
  // 且生成的纹理不会在字体加载完成后自动重画。
  if (gameId === 'blackjack' && globalThis.document?.fonts) {
    // 字体属于装饰资源，加载失败时回退 Georgia，绝不能阻断整张牌桌启动。
    await document.fonts.load('700 32px "Garamond Bold"',
      'PAYS 2 TO 1 ✦ INSURANCE ✦ PAYS 2 TO 1')
      .catch(() => []);
  }

  const printCanvas = drawFeltPrint({
    gameId,
    palette: palette(),
    width: printSizeFor(perf.tier),
  });

  /**
   * 丝印层。
   *
   * 第一人称近距离下，负 polygonOffset 会把透明丝印强制推到扑克前方，
   * 造成桌面横线“透过”牌面。丝印已有独立微小高度，不再做朝镜头偏移；
   * 保持 depthTest，让实体扑克自然遮挡桌面印刷。
   *
   * depthWrite = false：丝印是半透明的，写深度会遮住后面的牌。
   */
  const printMat = new MeshStandardMaterial({
    map: textures.color(printCanvas),
    transparent: true,
    depthWrite: false,
    depthTest: true,
    roughness: 0.88,
    metalness: 0,
    polygonOffset: false,
  });

  const printMesh = new Mesh(
    surfaceGeometry(TABLE.felt, 56),
    printMat,
  );
  printMesh.position.y = TABLE.height + tableLift + PRINT_LIFT;
  printMesh.name = 'felt-print';
  group.add(printMesh);

  /* ═════ 木沿 ═════ */

  const woodRepeat = [2.4, 2.4];
  const woodPbr = textures.pbr(woodSet, { repeat: woodRepeat, key: 'wood' });
  const woodMat = new MeshStandardMaterial({
    // 木材的 normal/ARM WebP 虽为1024²，却分别只有18KB/13KB；在聚光高光下
    // 会把有损压缩块放大成方形亮斑。保留清晰的259KB颜色图，材质参数改用
    // 均匀值，避免灯光再次显出数据贴图中的块状伪影。
    map: woodPbr.map,
    color: new Color(0xd8cfc4),
    roughness: 0.48,
    metalness: 0,
  });

  const rail = new Mesh(
    bandGeometry({
      outer: railOuter,
      inner: TABLE.felt,
      depth: railProfile.depth,
      bevel: railProfile.bevel,
      curveSegments: 56,
    }),
    woodMat,
  );
  // ringGeometry 向下拉伸，所以 y 就是顶面高度
  rail.position.y = railProfile.baseY + tableLift + railProfile.depth;
  rail.castShadow = perf.profile.shadow;
  // 木沿自身就是一整圈连续几何，接收自己的聚光阴影容易产生低分辨率
  // self-shadow texel 方块。它仍然投影，但不再接收自身阴影。
  rail.receiveShadow = false;
  rail.name = 'rail';
  group.add(rail);

  /* ═════ 黄铜镶边 ═════ */

  const brassMat = new MeshStandardMaterial({
    color: new Color(palette().brass),
    metalness: 1,
    roughness: 0.28,
  });

  const inlay = new Mesh(
    bandGeometry({
      outer: { halfLength: TABLE.felt.halfLength, radius: TABLE.felt.radius + TABLE.inlay.width },
      inner: TABLE.felt,
      depth: 0.006,
      bevel: 0.0015,
      curveSegments: 56,
    }),
    brassMat,
  );
  inlay.position.y = TABLE.inlay.y + tableLift + 0.006;
  inlay.name = 'inlay';
  group.add(inlay);

  /* ═════ 裙板 ═════ */

  /**
   * 21 点不生成沿桌边向下凸出的裙板，只保留薄木沿、中柱和底座。
   * 德州等跑道桌仍保留原有裙板，因此这项改动不会改变其他玩法外观。
   */
  let apron = null;
  if (!isSemicircle) {
    apron = new Mesh(
      bandGeometry({
        outer: { halfLength: TABLE.outer.halfLength, radius: TABLE.outer.radius - 0.012 },
        inner: { halfLength: TABLE.outer.halfLength, radius: TABLE.outer.radius - 0.052 },
        depth: TABLE.apron.depth,
        bevel: 0,
        curveSegments: 48,
      }),
      woodMat,
    );
    apron.position.y = TABLE.apron.baseY + tableLift + TABLE.apron.depth;
    apron.castShadow = perf.profile.shadow;
    apron.name = 'apron';
    group.add(apron);
  }

  /* ═════ 中柱与底座 ═════ */

  const pedestal = new Mesh(
    new CylinderGeometry(
      TABLE.pedestal.radiusTop,
      TABLE.pedestal.radiusBottom,
      TABLE.pedestal.top + tableLift - TABLE.base.height,
      20,
    ),
    woodMat,
  );
  pedestal.position.y = TABLE.base.height + (TABLE.pedestal.top + tableLift - TABLE.base.height) / 2;
  pedestal.castShadow = perf.profile.shadow;
  pedestal.name = 'pedestal';
  group.add(pedestal);

  const base = new Mesh(
    new CylinderGeometry(TABLE.base.radius, TABLE.base.radius * 1.04, TABLE.base.height, 32),
    woodMat,
  );
  base.position.y = TABLE.base.height / 2;
  base.castShadow = perf.profile.shadow;
  base.receiveShadow = true;
  base.name = 'base';
  group.add(base);

  /* ═════ 主题与画质 ═════ */

  const offTheme = theme.onChange((t) => {
    brassMat.color.set(t.color.brass);
    // 丝印颜色跟主题走，所以得重画
    const next = drawFeltPrint({ gameId, palette: t.color, width: printSizeFor(perf.tier) });
    const oldMap = printMat.map;
    printMat.map = textures.color(next);
    printMat.needsUpdate = true;
    oldMap?.dispose();
  });

  const offPerf = perf.onChange((p) => {
    for (const m of [rail, apron, pedestal, base]) if (m) m.castShadow = p.shadow;
    // 可见绒布永不投影；由下方不可见遮挡层阻止阴影穿透桌板。
    feltMesh.castShadow = false;
    feltMesh.receiveShadow = p.shadow;
    shadowBlocker.castShadow = p.shadow;
  });

  return {
    group,
    sources,
    /** 绒布网格，picking 需要用它做射线目标 */
    feltMesh,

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
