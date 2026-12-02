/**
 * 手牌与副露的共享度量。
 *
 * 两个不动点
 * ────────
 * 手牌钉在左端 BOARD.hand.left，向右生长；
 * 副露钉在右端 BOARD.meld.right，向左生长。
 * 两头都是常量，中间那段空白自由伸缩。
 *
 * 这比「整排居中」强一个量级，因为它把位移降到**精确为零**：
 *
 *   居中时，张数一变整排就要重新对中——摸一张全排右移 8mm、
 *   打一张又移回来（每巡都在呼吸 16.3mm）；碰一次少 3 张，
 *   手牌少的宽度与副露多的宽度不相等，整排平移 19.3mm。
 *
 *   钉住两端后，留下来的牌一毫米都不动：第 i 张的位置只由
 *   left + i × step 决定，与总张数、有无副露全部无关。
 *   新牌只在右端出现或消失。真人打牌也是这样。
 *
 * 为什么还需要这个共享模块
 * ──────────────────
 * 锚点变成常量后，hand.js 与 melds.js 已经不再互相依赖，
 * 但「一组副露展开成哪几张、哪张横置、占多宽」这套逻辑不简单，
 * 而验收与诊断也要算它，所以仍然只留一份实现。
 */

import { BOARD, TILE } from '../layout.js';

/**
 * 把一组副露展开成实际摆放顺序，并量出它的横向占位。
 *
 * 来源牌（被吃/碰的那张）横置，位置表示是从谁那里来的：
 *   '-' 上家 → 最左；'=' 对家 → 中间；'+' 下家 → 最右。
 * 暗杠没有来源牌，四张全部竖放（sidewaysIndex = -1 使所有牌都不横置）。
 *
 * 加杠那第四张是**叠在**原横牌上的，所以不占横向宽度——span
 * 累加前先滤掉 stacked。滤掉不会错位：stacked 总是 push 到末尾，
 * 不影响它前面那些牌的下标，sidewaysIndex 仍然对得上。
 */
export function meldLine(meld) {
  const sidewaysIndex =
    meld.kind === 'ankan' ? -1 : meld.direction === '-' ? 0 : meld.direction === '=' ? 1 : 2;
  const called = meld.tiles.find((t) => t.called);
  const others = meld.tiles.filter((t) => !t.called);

  let line;
  if (meld.kind === 'ankan') line = [...meld.tiles];
  else {
    const added = meld.added ? others.pop() : null;
    line = [...others];
    line.splice(sidewaysIndex, 0, called);
    if (added) line.push({ ...added, stacked: true });
  }

  const gap = BOARD.meld.tileGap;
  const span = line
    .filter((t) => !t.stacked)
    .reduce((n, t, i) => n + (i === sidewaysIndex ? TILE.height : TILE.width) + gap, -gap);

  return { kind: meld.kind, line, sidewaysIndex, span };
}

/**
 * 这一家手上要摆几张牌、末尾那张是不是摸上来的。
 *
 * 对手的暗手牌没有跨快照稳定的物理 ID，只能按张数占位，
 * 且**不能**伪造 tileId —— 三家会生成同名 ID，动态合批按 ID 复用时
 * 会把三家的同一序号误认成同一张牌，最终叠到最后一家的位置上，
 * 看起来就像另外两家的手牌消失了。所以这里 id 一律为 null，
 * 只给 key 一个带座位区分的占位名。
 */
export function handTiles(player) {
  const known = (player.hand?.length ?? 0) > 0 || Boolean(player.drawn);
  const values = known
    ? [...(player.hand ?? []), ...(player.drawn ? [player.drawn] : [])]
    : Array.from({ length: player.handCount ?? 0 }, (_, i) => ({
      id: null,
      key: `hidden-${i}`,
      face: null,
    }));
  const hasDrawn = known ? Boolean(player.drawn) : Boolean(player.drawnVisible);
  return { values, hasDrawn };
}

/** 手牌这一段的横向占位。摸牌要多留一道缝，所以它会让整段变宽 */
export function handSpan({ values, hasDrawn }) {
  return Math.max(0, values.length - 1) * BOARD.hand.step
    + TILE.width
    + (hasDrawn ? BOARD.hand.tsumoGap : 0);
}

/**
 * 整条横排的度量，供验收与诊断使用。
 *
 * handLeft / meldRight 直接取自常量，不随牌数变——这正是不动点的定义。
 * middleGap 是手牌右端到第一组副露左端的净距，只用于检查两者永不相接。
 */
export function handRow(player) {
  const melds = (player.melds ?? []).map(meldLine);
  const meldTotal = melds.length
    ? melds.reduce((n, m) => n + m.span + BOARD.meld.groupGap, -BOARD.meld.groupGap)
    : 0;

  const tiles = handTiles(player);
  const hand = handSpan(tiles);
  const handLeft = BOARD.hand.left;
  const meldRight = BOARD.meld.right;

  return {
    tiles,
    melds,
    handSpan: hand,
    meldTotal,
    handLeft,
    handRight: handLeft + hand,
    meldRight,
    meldLeft: melds.length ? meldRight - meldTotal : null,
    middleGap: melds.length ? meldRight - meldTotal - (handLeft + hand) : null,
  };
}
