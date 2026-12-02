/**
 * 斗地主 · 基础 AI
 *
 * 原则很简单，但足够把一局打完：
 *   · 能压就压，优先用最小的普通牌型，炸弹/王炸留着；
 *   · 农民不压自己的农民队友；
 *   · 领出时用点数最小、张数尽量多的普通牌型；
 *   · 对手只剩一两张牌时才舍得用炸弹。
 */

import { findPlays, isTeammate } from './rules.mjs';

function rankCounts(hand) {
  const map = new Map();
  for (const card of hand) map.set(card.rank, (map.get(card.rank) || 0) + 1);
  return map;
}

/** 手里有四张同点时，拆开当单/对/三会破坏炸弹 */
function breaksBomb(play, hand) {
  if (play.combo.type === 'bomb' || play.combo.type === 'rocket') return false;
  const handCounts = rankCounts(hand);
  const playCounts = rankCounts(play.cards);
  for (const [rank, count] of playCounts) {
    if (handCounts.get(rank) === 4 && count < 4) return true;
  }
  return false;
}

function pickLead(plays, hand, state, player) {
  if (!plays.length) return null;

  // 能一把出完就直接赢
  const finishing = plays.find((play) => play.cards.length === hand.length);
  if (finishing) return finishing;

  const normal = plays.filter((play) => play.combo.type !== 'bomb' && play.combo.type !== 'rocket');
  const pool = (normal.length ? normal : plays).filter((play) => !breaksBomb(play, hand));
  const usable = pool.length ? pool : normal.length ? normal : plays;

  // 点数优先，其次张数多（同样点数先甩对子/三张，少留散牌）
  usable.sort((a, b) => a.combo.rank - b.combo.rank || b.cards.length - a.cards.length);
  return usable[0];
}

function pickFollow(plays, hand, state, player, last) {
  if (!plays.length) return null;

  const opponent = last.player;
  const opponentCards = state.hands[opponent]?.length ?? 99;
  const landlordSide = state.landlord;

  const normal = plays.filter((play) => play.combo.type !== 'bomb' && play.combo.type !== 'rocket');
  const safe = normal.filter((play) => !breaksBomb(play, hand));
  const pool = safe.length ? safe : normal;

  if (pool.length) return pool[0];

  // 只剩炸弹/王炸：对手快走完才用
  const bombs = plays.filter((play) => play.combo.type === 'bomb' || play.combo.type === 'rocket');
  if (!bombs.length) return null;
  const urgent = opponentCards <= 2;
  const iAmFarmer = player !== landlordSide;
  const opponentIsLandlord = opponent === landlordSide;
  if (urgent || (iAmFarmer && opponentIsLandlord && opponentCards <= 4)) return bombs[0];
  return null;
}

/**
 * AI 回合决策。
 * @returns {{cards:Array, combo:object}|null} null 表示不要
 */
export function chooseAiPlay(state, player, rng = Math.random) {
  const hand = state.hands[player];
  const last = state.lastPlay;

  if (!last) {
    return pickLead(findPlays(hand, null), hand, state, player);
  }

  if (isTeammate(state, player, last.player)) return null;

  return pickFollow(findPlays(hand, last.combo), hand, state, player, last);
}
