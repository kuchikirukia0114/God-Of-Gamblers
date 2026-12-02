/**
 * 静态摆盘：牌山、手牌、牌河。
 *
 * P1 只摆一局「冻住的牌面」，不动、不能点。
 * 目的是先把尺寸链和观感定下来：
 * 牌山四角能不能合上、牌河会不会压到牌山、手牌从坐姿机位看得清不清。
 * 这些一旦定错，后面的动画和交互全得跟着改。
 *
 * 坐标约定
 * ────────
 * 每家一个 Group，rotation.y = SEAT_ANGLES[seat]。
 * 组内全部是「坐位本地坐标」：
 *
 *   +Z = 朝这一家的外侧（离桌心更远）
 *   +X = 这一家的右手边
 *
 * 四家的牌山、牌河、手牌摆法完全一样，只是朝向不同。
 * 放在坐位本地坐标里就只需写一份摆法，
 * 而不是四份带 sin/cos 的坐标计算。
 *
 * 实例化的牌也挂在坐位组下，同样只写本地坐标：
 * InstancedMesh 的最终变换是 mesh.matrixWorld × instanceMatrix，
 * 坐位旋转已经包在 matrixWorld 里，不需要自己再乘一遗。
 *
 * 牌的朝向
 * ────────
 * 牌件自身：牌面在 +Y，牌背在 -Y，牌面图的「上」指向 -Z。
 *
 *   牌河   不转。面朝上，图的上方指向桌心——即背对打牌的人，
 *          跟真牌桌一样，每家都从自己那侧正着读对家的河。
 *   牌山   绕 X 转 180°。面朝下、牌背朝上。
 *   手牌   绕 X 转 +90°。牌面转到 +Z（正对本家），
 *          图的上方从 -Z 转到 +Y，所以站着也是正的。
 */

import {
  Group, Box3, Matrix4, Euler, Vector3,
} from 'three';

import {
  TILE, BOARD, MAT_SURFACE_Y, SEAT_ANGLES, CENTER_PANEL,
  TABLE,
} from '../layout.js';
import { dealStaticBoard, STACKS_PER_SIDE } from '../core/wall.js';
import { createCenterPanel } from './center-panel.js';
import { PARTICIPANTS } from '../config.js';

/** 平铺牌的牌心高度 */
const FLAT_Y = MAT_SURFACE_Y + TILE.depth / 2;

/** 站立牌的牌心高度 */
const STAND_Y = MAT_SURFACE_Y + TILE.height / 2;

/** 伏着码：绕 X 转 180° */
const FACE_DOWN = new Euler(Math.PI, 0, 0);

/** 站着拿：绕 X 转 +90°，牌面朝向本家 */
const STANDING = new Euler(Math.PI / 2, 0, 0);

/** 桌垫开口半边。摆盘的进深都是它的比例，诊断里也要报 */
const MAT_OPENING_HALF = TABLE.mat.openingHalf;


/**
 * 把一排牌居中排开时，第 i 张的横向位置。
 *
 * `slots` 是这排一共能摆几张，而不是「实际摆了几张」。
 * 牌河最后一排没摆满时应该靠左对齐、空的在右边，
 * 而不是把三张牌居中摆成一小堆。
 *
 * `step` 单独传：牌山、手牌、牌河的间距各不相同（都带一线缝），
 * 用 TILE.width 顶替会让三者宽度对不上。
 */
function slotX(i, slots, step) {
  return (i - (slots - 1) / 2) * step;
}

/**
 * 建整张桌面。
 *
 * @param {object}  opts.tiles            createTileFactory() 的返回值
 * @param {number=} opts.seed             牌序种子
 * @param {number=} opts.discardsPerSeat  每家已打出几张
 */
export function createBoard({
  tiles,
  seed,
  discardsPerSeat,
  anisotropy = 1,
  onReady = null,
}) {
  const deal = dealStaticBoard({ seed, discardsPerSeat });

  const group = new Group();
  group.name = 'mahjong-board';

  const seats = SEAT_ANGLES.map((angle, seat) => {
    const g = new Group();
    g.name = `seat-${seat}`;
    g.rotation.y = angle;
    group.add(g);
    return g;
  });

  /** 单独网格的牌（牌面可见）*/
  const pieces = [];
  /** 实例化的牌（牌面不可见）*/
  const batches = [];

  /**
   * 摆一张看得见牌面的牌。
   *
   * 这类牌必须一张一个网格：每张的顶面 UV 不同，
   * 共不了几何体，也就进不了 InstancedMesh。
   */
  function place({ region, seat, face, x, y, z, rotation }) {
    const piece = tiles.create(face);
    piece.group.position.set(x, y, z);
    if (rotation) piece.group.rotation.copy(rotation);
    seats[seat].add(piece.group);
    pieces.push({ piece, region, seat });
    return piece;
  }

  /**
   * 摆一批看不见牌面的牌。
   *
   * 按坐位分批而不是全桌一批：
   *   · 每道牌山能单独量尺寸，验收时才能判四角有没有合上
   *   · 将来摸牌要从某一道牌山抽，分开也更好改
   * 代价是多几次 draw call，相对整个场景可以忽略。
   */
  function placeBatch({ region, seat, slots, rotation }) {
    const batch = tiles.createBatch({
      count: slots.length,
      name: `${region}-${seat}`,
    });

    const m = new Matrix4();
    const pos = new Vector3();
    slots.forEach((slot, n) => {
      // setPosition 只改平移列，所以结果是「先旋转再平移」
      m.makeRotationFromEuler(rotation);
      m.setPosition(pos.set(slot.x, slot.y, slot.z));
      batch.setAt(n, m);
    });
    batch.commit();

    seats[seat].add(batch.group);
    batches.push({ batch, region, seat });
    return batch;
  }

  /* ═════ 牌山 ═════ */

  let wallTiles = 0;
  for (let seat = 0; seat < 4; seat += 1) {
    const slots = [];
    for (let i = 0; i < STACKS_PER_SIDE; i += 1) {
      const stack = deal.wall[seat][i];
      if (!stack) continue;

      const x = slotX(i, STACKS_PER_SIDE, BOARD.wall.step) + BOARD.wall.pinwheel;
      // 下层一定在；上层只有取牌前沿那一幢可能缺
      slots.push({ x, y: FLAT_Y, z: BOARD.wall.forward });
      if (stack.upper) {
        slots.push({ x, y: FLAT_Y + TILE.depth, z: BOARD.wall.forward });
      }
    }

    wallTiles += slots.length;
    if (slots.length) {
      placeBatch({ region: 'wall', seat, slots, rotation: FACE_DOWN });
    }
  }

  /* ═════ 牌河 ═════ */

  deal.discards.forEach((pond, seat) => {
    pond.forEach((face, k) => {
      const row = Math.floor(k / BOARD.pond.perRow);
      const col = k % BOARD.pond.perRow;
      place({
        region: 'pond',
        seat,
        face,
        x: slotX(col, BOARD.pond.perRow, BOARD.pond.colStep),
        y: FLAT_Y,
        // 牌河从桌心往外长：第一排贴着中央盘，越打越靠近自己
        z: BOARD.pond.firstRowForward + row * BOARD.pond.rowStep,
      });
    });
  });

  /* ═════ 自家实体手牌 ═════ */

  // 桌面显示真实手牌；HUD只是这14张的放大视图，不再从牌山取一份。
  // 13张与右侧摸牌作为一整排居中；摸牌额外留缝，和HUD的牌序一致。
  const ownCount = deal.hands[0].length;
  const ownSlotX = (index) => slotX(index, ownCount + 1, BOARD.hand.step)
    - BOARD.hand.tsumoGap / 2 + (index === ownCount ? BOARD.hand.tsumoGap : 0);
  const ownHand = deal.hands[0].map((face, index) => place({
    region: 'hand',
    seat: 0,
    face,
    x: ownSlotX(index),
    y: STAND_Y,
    z: BOARD.hand.forward,
    rotation: STANDING,
  }));
  const ownTsumo = place({
    region: 'tsumo',
    seat: 0,
    face: deal.tsumo,
    x: ownSlotX(ownCount),
    y: STAND_Y,
    z: BOARD.hand.forward,
    rotation: STANDING,
  });

  /* ═════ 别家手牌 ═════ */

  /*
   * 别家手牌背对我们，牌面是隐藏信息。所以这三十九张不仅**可以**
   * 实例化，而且本就**应该**长得一样——真坐在桌前也看不到对家手里是什么。
   * 它们用无字牌面（见 tile-mesh.js 的 hiddenGeometry），
   * 镜头绕到别家背后也不会泄露牌面。
   */
  let oppoTiles = 0;
  for (let seat = 1; seat < 4; seat += 1) {
    const slots = deal.hands[seat].map((_, j) => ({
      x: slotX(j, BOARD.hand.count, BOARD.hand.step),
      y: STAND_Y,
      z: BOARD.hand.forward,
    }));
    oppoTiles += slots.length;
    placeBatch({ region: 'oppo', seat, slots, rotation: STANDING });
  }

  /* ═════ 中央盘 ═════ */

  /*
   * 桌心计分盘与正式对局同一套实现，这里喂一局「东1局刚开」的静态数据，
   * 调外观时看到的就是对局里的样子。
   *
   * 它同时给牌河定了内边界——四家牌河都从它外沿往外长。
   */
  const center = createCenterPanel({ anisotropy, onReady });
  center.update({
    phase: 'dapai',
    round: '东1局',
    remaining: 70,
    turn: 0,
    players: PARTICIPANTS.map((p, i) => ({
      id: p.id,
      wind: '东南西北'[i],
      score: 25000,
    })),
  });
  group.add(center.group);

  /* ═════ 量尺寸 ═════ */

  /**
   * 量每个区域真实的世界包围盒。
   *
   * 关键是「真实」：不重新根据常量算一遍，而是去量已经摆好的网格。
   * 若只是拿 BOARD 里的数字再算一次，那就只是把公式拄了两遍，
   * 旋转乘错、坐位组挂错这类错完全测不出来。
   *
   * 返回值单位是毫米，四舍五入到 0.1mm——写断言时比看米制小数方便。
   */
  function measure() {
    // 包围盒要拿 matrixWorld 算，而舞台是按需渲染的，不能指望它刚好是新的
    group.updateMatrixWorld(true);

    const boxes = new Map();
    const scratch = new Box3();

    const union = (key, box) => {
      if (box.isEmpty()) return;
      const hit = boxes.get(key);
      if (hit) hit.union(box);
      else boxes.set(key, box.clone());
    };

    for (const { piece, region, seat } of pieces) {
      scratch.setFromObject(piece.group);
      union(region, scratch);
      union(`${region}.${seat}`, scratch);
    }

    for (const { batch, region, seat } of batches) {
      for (const mesh of [batch.body, batch.back]) {
        // InstancedMesh 自己能把所有实例包进一个本地包围盒
        mesh.computeBoundingBox();
        if (!mesh.boundingBox) continue;
        scratch.copy(mesh.boundingBox).applyMatrix4(mesh.matrixWorld);
        union(region, scratch);
        union(`${region}.${seat}`, scratch);
      }
    }

    const mm = (v) => Math.round(v * 1e5) / 100;
    const out = {};
    for (const [key, box] of boxes) {
      out[key] = {
        min: [mm(box.min.x), mm(box.min.y), mm(box.min.z)],
        max: [mm(box.max.x), mm(box.max.y), mm(box.max.z)],
      };
    }
    return out;
  }

  return {
    group,
    deal,

    /** 外观面板的摸牌预览。仅换显示，不篡改静态发牌数据。 */
    setTsumoFace(face) {
      ownTsumo.setFace(face);
    },

    measure,

    getDiagnostics() {
      return {
        seed: deal.seed,
        breakSeat: deal.breakSeat,
        counts: deal.counts,
        pieces: pieces.length,
        instanced: wallTiles + oppoTiles,
        wallTiles,
        oppoTiles,
        ownTiles: ownHand.length + 1,
        ownFaces: [...ownHand.map((piece) => piece.face), ownTsumo.face],
        /* 设计尺寸，单位 mm。measure() 量出来的得跟这些对得上 */
        design: {
          matHalf: +(MAT_OPENING_HALF * 1000).toFixed(2),
          wallSpan: +((16 * BOARD.wall.step + TILE.width) * 1000).toFixed(2),
          wallForward: +(BOARD.wall.forward * 1000).toFixed(2),
          wallInner: +((BOARD.wall.forward - TILE.height / 2) * 1000).toFixed(2),
          wallOuter: +((BOARD.wall.forward + TILE.height / 2) * 1000).toFixed(2),
          wallTop: +((MAT_SURFACE_Y + 2 * TILE.depth) * 1000).toFixed(2),
          /**
           * 牌山端头到相邻那道牌山的角缝。
           *
           * 四道牌山不再咬合成闭合方框，角上是**故意**留缝的
           * ——两个参考实现都是这样，牌山贴边、中间让给牌河。
           */
          cornerGap: +((BOARD.wall.forward
            - (16 * BOARD.wall.step + TILE.width) / 2) * 1000).toFixed(2),
          pondFirstRow: +(BOARD.pond.firstRowForward * 1000).toFixed(2),
          handForward: +(BOARD.hand.forward * 1000).toFixed(2),
          handOuter: +((BOARD.hand.forward + TILE.depth / 2) * 1000).toFixed(2),
          handTop: +((MAT_SURFACE_Y + TILE.height) * 1000).toFixed(2),
          matSurface: +(MAT_SURFACE_Y * 1000).toFixed(2),
          centerHalf: +(CENTER_PANEL.half * 1000).toFixed(2),
          pondRowStep: +(BOARD.pond.rowStep * 1000).toFixed(2),
        },
      };
    },

    dispose() {
      for (const { piece } of pieces) piece.dispose();
      pieces.length = 0;
      for (const { batch } of batches) batch.dispose();
      batches.length = 0;
      // 中央盘是这个模块自己建的，得自己释放
      center.dispose();
      group.removeFromParent();
    },
  };
}
