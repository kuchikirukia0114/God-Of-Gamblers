import { el, faceName, yakuLabel } from './dom.js';

const TILE_DIR = './assets/mahjong/tiles/hud/';
const BACK = 'back';
const SCORE_START_DELAY = 3860;
const SCORE_DURATION = 1100;
const YAKU_START_DELAY = 2420;
const POST_YAKU_SCORE_DELAY = 580;
const RANK_VOICE_DELAY = 1940;

function msFromCssTime(value) {
  const text = String(value ?? '').trim();
  if (text.endsWith('ms')) return Number.parseFloat(text) || 0;
  if (text.endsWith('s')) return (Number.parseFloat(text) || 0) * 1000;
  return Number.parseFloat(text) || 0;
}

const rankLabel = (result) => {
  const yakuman = Number(result.yakuman) || 0;
  if (yakuman >= 2) return `${['', '', '兩', '三', '四', '五', '六'][Math.min(6, yakuman)]}倍役滿`;
  if (yakuman >= 1) return '役滿';
  const han = Number(result.han) || 0;
  const fu = Number(result.fu) || 0;
  if (han >= 13) return '累計役滿';
  if (han >= 11) return '三倍滿';
  if (han >= 8) return '倍滿';
  if (han >= 6) return '跳滿';
  if (han >= 5 || (han === 4 && fu >= 40) || (han === 3 && fu >= 70)) return '滿貫';
  return '';
};

const hanText = (yaku) => {
  if (typeof yaku.han === 'string') {
    return '役滿';
  }
  return `${yaku.han}番`;
};

function img(face, className = 'mj-settlement-tile', index = null) {
  const node = el('img', className);
  node.src = TILE_DIR + (face || BACK) + '.png';
  node.alt = face ? faceName(face) : '未翻开';
  if (index != null) node.style.setProperty('--tile-index', String(index));
  return node;
}

function tileGroupWidth(count) {
  if (!count) return 0;
  return count * 42 + Math.max(0, count - 1);
}

function appendTileGroup(parent, tiles, className = 'mj-settlement-hand__group', { htmlMainAnchor = false } = {}) {
  const group = el('div', className);
  for (const [index, tile] of (tiles ?? []).entries()) group.append(img(tile.face ?? tile, 'mj-settlement-tile', index));
  if (htmlMainAnchor) {
    // 原 HTML 中 13 张主牌从 left:40vw 开始，主牌右侧接 18px 后就是关键牌。
    // 动态牌数以“关键牌左侧”为锚点：牌变多只向左延伸，关键牌和自摸/荣和不动。
    const originalMainWidth = tileGroupWidth(13);
    group.style.marginLeft = `${originalMainWidth - tileGroupWidth(tiles?.length ?? 0)}px`;
  }
  parent.append(group);
  return group;
}

function appendMeld(parent, meld) {
  const group = el('div', 'mj-settlement-hand__group is-meld');
  for (const [index, tile] of (meld.tiles ?? []).entries()) {
    const node = img(tile.face, 'mj-settlement-tile', index);
    if (tile.called) node.classList.add('is-called');
    if (meld.kind === 'ankan' && !tile.called && (tile === meld.tiles[0] || tile === meld.tiles.at(-1))) {
      node.src = TILE_DIR + BACK + '.png';
      node.alt = '暗杠盖牌';
    }
    group.append(node);
  }
  parent.append(group);
}

function splitYakuRows(yaku) {
  const capacity = 5;
  const rows = (yaku ?? [])
    .slice(0, capacity * 2)
    .map((item) => ({ name: yakuLabel(item.name), han: hanText(item), rawHan: item.han }));
  const left = rows.slice(0, capacity);
  const right = rows.slice(capacity, capacity * 2);
  return { left, right, dense: false };
}

function yakuRow(item, side, index) {
  // 固定槽位：不按条数居中。左列永远从上往下填；左列满了右列也从上往下填。
  const offsets = [-92, -46, 0, 46, 92];
  const y = offsets[index] ?? offsets.at(-1);
  const abs = Math.abs(y);
  const xBase = abs > 90 ? 196 : abs > 30 ? 248 : 270;
  const row = el('div', `mj-settlement-yaku-row is-${side}`);
  row.style.setProperty('--x', `${side === 'left' ? -xBase : xBase}px`);
  row.style.setProperty('--y', `${y}px`);
  row.dataset.yakuName = item.name;
  row.dataset.yakuHan = item.rawHan;
  row.append(el('span', 'mj-settlement-yaku-name', item.name), el('span', 'mj-settlement-yaku-han', item.han));
  return row;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rankSfxKey(rankText) {
  if (!rankText) return '';
  if (rankText.includes('役滿')) return 'settlement-yakuman';
  if (rankText.includes('倍滿')) return 'settlement-beiman';
  if (rankText.includes('滿')) return 'settlement-mangan';
  return '';
}

function startYakuSequence(root, playSettlementFan, playSfx, pack, onComplete = () => {}, rankText = '') {
  const rows = [...root.querySelectorAll('.mj-settlement-yaku-row')];
  let cancelled = false;
  const timers = new Set();
  const later = (callback, delay) => {
    const id = setTimeout(() => { timers.delete(id); if (!cancelled) callback(); }, delay);
    timers.add(id);
  };
  (async () => {
    const introDelay = msFromCssTime(getComputedStyle(root).getPropertyValue('--intro-delay'));
    await wait(introDelay + YAKU_START_DELAY);
    for (const [index, row] of rows.entries()) {
      if (cancelled) return;
      playSfx?.('settlement-yaku', index);
      row.classList.add('is-revealed');
      await playSettlementFan(row.dataset.yakuName, pack, Number(row.dataset.yakuHan) || 0);
      await wait(90);
    }
    if (cancelled) return;
    root.classList.add('is-yaku-complete');
    playSfx?.('settlement-fu', 0);
    later(() => playSfx?.('settlement-point', 0), 440);
    onComplete();
    if (rankText) {
      await wait(RANK_VOICE_DELAY);
      if (cancelled) return;
      const key = rankSfxKey(rankText);
      if (key) playSfx?.(key, 0);
      await playSettlementFan(rankText, pack, 0);
    }
  })();
  return () => {
    cancelled = true;
    for (const id of timers) clearTimeout(id);
    timers.clear();
    root.classList.remove('is-yaku-complete');
  };
}

function startScoreRoll(root, target, delay = SCORE_START_DELAY, { includeIntroDelay = true } = {}) {
  const value = root.querySelector('.mj-settlement-total__value');
  const unit = root.querySelector('.mj-settlement-total__unit');
  if (!value || !unit) return () => {};
  let timer = 0;
  let frame = 0;
  const stop = () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    unit.classList.remove('is-bumped');
  };
  value.textContent = '0';
  const introDelay = msFromCssTime(getComputedStyle(root).getPropertyValue('--intro-delay'));
  timer = setTimeout(() => {
    const startedAt = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - startedAt) / SCORE_DURATION);
      const eased = 1 - ((1 - progress) ** 3);
      value.textContent = String(Math.round(target * eased));
      if (progress < 1) {
        frame = requestAnimationFrame(step);
        return;
      }
      value.textContent = String(target);
      void unit.offsetWidth;
      unit.classList.add('is-bumped');
    };
    frame = requestAnimationFrame(step);
  }, (includeIntroDelay ? introDelay : 0) + delay);
  return stop;
}

function renderPanel(root, state, next, animateScoreDeltas = null) {
  const result = state.result;
  const winner = state.players[result.winner];
  root.replaceChildren();

  const ribbon = el('section', 'mj-settlement-ribbon');
  const ribbonSweep = el('div', 'mj-settlement-ribbon__sweep');
  const ribbonBody = el('div', 'mj-settlement-ribbon__body');
  ribbonBody.append(
    el('div', 'mj-settlement-ribbon__piece is-outer'),
    el('div', 'mj-settlement-ribbon__piece is-blue'),
    el('div', 'mj-settlement-ribbon__piece is-copper is-top'),
    el('div', 'mj-settlement-ribbon__piece is-copper is-bottom'),
  );
  ribbonSweep.append(ribbonBody);
  ribbon.append(ribbonSweep);
  root.append(ribbon);

  /*
   * 结算面板不再单独展示“副露区”。
   * 如果赢家有副露，就把副露牌直接并入手牌主横排，按普通牌正面显示；
   * 不再分组、不横置、不标 called，避免右侧额外挤出一坨副露破坏版式。
   */
  const concealedTiles = result.hand?.concealed ?? result.faces.map((face) => ({ face }));
  const meldTiles = result.hand?.melds?.flatMap((meld) => (
    (meld.tiles ?? []).map((tile) => ({ face: tile.face }))
  )) ?? [];
  const mainTiles = [...concealedTiles, ...meldTiles];
  const hand = el('div', 'mj-settlement-hand');
  appendTileGroup(
    hand,
    mainTiles,
    'mj-settlement-hand__group is-main',
    { htmlMainAnchor: true },
  );
  if (result.hand?.winning) {
    const key = img(result.hand.winning.face, 'mj-settlement-tile mj-settlement-hand__key');
    hand.append(key);
  }
  const winWrap = el('span', 'mj-settlement-win-label-wrap');
  winWrap.append(el('span', 'mj-settlement-win-label', result.from === null ? '自摸' : '榮和'));
  hand.append(winWrap);
  root.append(hand);

  const bonus = el('div', 'mj-settlement-bonus');
  const doraRow = el('div', 'mj-settlement-bonus__row');
  doraRow.append(el('span', 'mj-settlement-bonus__label', '宝牌'));
  for (let i = 0; i < 5; i++) doraRow.append(img(state.dora?.[i] ?? null, 'mj-settlement-bonus__tile'));
  bonus.append(doraRow);
  const uraRow = el('div', 'mj-settlement-bonus__row');
  uraRow.append(el('span', 'mj-settlement-bonus__label', '里宝牌'));
  for (let i = 0; i < 5; i++) uraRow.append(img(result.ura?.[i] ?? null, 'mj-settlement-bonus__tile'));
  bonus.append(uraRow);
  root.append(bonus);

  const score = el('div', 'mj-settlement-han-score-wrap');
  const scoreInner = el('div', 'mj-settlement-han-score');
  if (!result.yakuman) scoreInner.append(el('span', 'mj-settlement-han-score__fu', `${result.fu}符`));
  const yakumanCount = Number(result.yakuman) || 0;
  scoreInner.append(
    // 这里复用原“5番”两段布局：普通牌型左侧可无限数字，右侧固定“番”；
    // 役满不显示倍数，也不把两个字塞进后缀区，而是“役”占原数字位、“滿”占原“番”位。
    el('span', 'mj-settlement-han-score__han', result.yakuman ? '役' : String(result.han)),
    el('span', 'mj-settlement-han-score__suffix', result.yakuman ? '滿' : '番'),
  );
  scoreInner.querySelector('.mj-settlement-han-score__han')?.style.setProperty('--han-extra-digits', String(result.yakuman ? 0 : Math.max(0, String(result.han).length - 1)));
  score.append(scoreInner);
  root.append(score);

  const yakuList = el('div', 'mj-settlement-yaku-list');
  const rows = splitYakuRows(result.yaku);
  yakuList.classList.toggle('is-dense', rows.dense);
  rows.left.forEach((item, index) => yakuList.append(yakuRow(item, 'left', index)));
  rows.right.forEach((item, index) => yakuList.append(yakuRow(item, 'right', index)));
  root.append(yakuList);

  const rankText = rankLabel(result);
  if (rankText) {
    const rankWrap = el('div', 'mj-settlement-rank-wrap');
    const rank = el('div', 'mj-settlement-rank', rankText);
    rank.style.setProperty('--rank-extra-chars', String(Math.max(0, Array.from(rankText).length - 2)));
    rankWrap.append(rank);
    root.append(rankWrap);
  }

  const total = Math.max(0, result.deltas?.[result.winner] ?? 0);
  const totalNode = el('div', 'mj-settlement-total');
  totalNode.append(el('span', 'mj-settlement-total__value', total.toLocaleString('en-US').replace(/,/g, '')), el('span', 'mj-settlement-total__unit', '點'));
  root.append(totalNode);

  const button = el('button', 'mj-settlement-next', '下一场');
  button.type = 'button';
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      /*
       * 分数变化动画应发生在“进入下一局、回到桌面”之后。
       * 所以这里先收掉结算面板并推进 next()，让牌桌进入下一局；
       * 再拿当前结算 state 的 deltas，在新局桌心计分盘上滚动上一局分数变化。
       */
      const settlementState = state;
      root.hidden = true;
      root.classList.remove('is-playing', 'is-yaku-complete');
      root.parentElement?.classList.remove('has-settlement');
      next();
      await animateScoreDeltas?.(settlementState);
    } finally {
      // next() 已在动画前调用；这里不再重复推进。
    }
  });
  root.append(button);

  const portraitWrap = el('div', 'mj-settlement-character-wrap');
  const portrait = el('img', 'mj-settlement-character');
  portrait.src = winner.fullBody ?? winner.avatar;
  portrait.alt = winner.name;
  portraitWrap.append(portrait);
  root.append(portraitWrap);

  root.classList.remove('is-playing');
  root.classList.remove('is-yaku-complete');
  void root.offsetWidth;
  root.classList.add('is-playing');
}

export function createSettlement(root, { next, playSettlementFan = async () => wait(450), playSfx = null, animateScoreDeltas = null }) {
  const panel = el('section', 'mj-settlement');
  panel.hidden = true;
  panel.setAttribute('aria-label', '麻将和牌结算');
  root.append(panel);
  let key = '';
  let stopScore = () => {};
  let stopYaku = () => {};

  return {
    update(state, ui = {}) {
      const result = state.result;
      if (result?.kind !== 'win' || ui.settlementReady === false) {
        stopScore();
        stopYaku();
        panel.hidden = true;
        root.classList.remove('has-settlement');
        panel.classList.remove('is-yaku-complete');
        key = '';
        return;
      }
      const nextKey = `${state.handId}:${state.revision}:${result.winner}`;
      if (key === nextKey) return;
      key = nextKey;
      stopScore();
      stopYaku();
      panel.hidden = false;
      root.classList.add('has-settlement');
      renderPanel(panel, state, next, animateScoreDeltas);
      const total = Math.max(0, result.deltas?.[result.winner] ?? 0);
      const rankText = rankLabel(result);
      const winnerVoice = state.players[result.winner]?.voice ?? 'voice_sigonghuiye';
      stopYaku = startYakuSequence(panel, playSettlementFan, playSfx, winnerVoice, () => {
        stopScore();
        stopScore = startScoreRoll(panel, total, POST_YAKU_SCORE_DELAY, { includeIntroDelay: false });
      }, rankText);
    },
    dispose() {
      stopScore();
      stopYaku();
      root.classList.remove('has-settlement');
      panel.remove();
    },
  };
}
