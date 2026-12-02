// js/uno/cues.js —— UNO 局内果冻提示动画控制器
// 包含：出现+消失完整生命周期、从奶油白到深色的 Buff 蓄力色阶、
// 提示词先出现并停顿 480ms 后再启动内部动作与桌面牌面动画、
// 断牌结算“谁 +多少”（固定字号逐张慢速递增对齐抽牌飞行动画）、
// 大轮盘抽牌（仅数字跳动 + 颜色慢变）、7 换牌（赫敏 SWAP YOU 大弧线互换 + 中间 SWAP 轻微礼让）、
// 0 传牌（无中心 0 的四家圆环顺时针轮换）、转向/跳过/同色全弃/改色、以及 25 张爆牌出局逐字向四周爆开。

import { getUnoSeatName, escapeCueText } from './players.js';
const SEAT_COLORS = ['#ffd83b', '#4ec6ff', '#ff5c59', '#5ce346'];
const COLOR_HEX = {
  blue: '#4ec6ff',
  red: '#ff5c59',
  yellow: '#ffd426',
  green: '#5ce346',
};

// 提示词出现后等待多久再开始内部动作与牌面移动（ms）
export const CUE_ACTION_DELAY_MS = 480;
// 罚抽 / 轮盘每张牌慢速递增节拍（ms）
export const CUE_DRAW_STEP_MS = 320;

// 从奶油白一路加深到暗红/深紫的 Buff 蓄力色阶
export const BUFF_COLOR_STOPS = [
  { n: 1,  c: '#fff9eb' }, // 奶油白
  { n: 2,  c: '#fff3cc' }, // 浅奶油
  { n: 4,  c: '#ffe494' }, // 香草浅金
  { n: 6,  c: '#ffca52' }, // 暖杏金
  { n: 10, c: '#ff9838' }, // 琥珀橙
  { n: 14, c: '#ff5d33' }, // 烈焰橘红
  { n: 18, c: '#e62942' }, // 鲜绯红
  { n: 24, c: '#b5153b' }, // 深酒红
  { n: 32, c: '#7d104a' }, // 暗夜紫红
];

export const ROULETTE_BUFF_STOPS = [
  { n: 1,  c: '#fff9eb' }, // 奶油白
  { n: 2,  c: '#ffe79e' }, // 浅香草
  { n: 3,  c: '#ffca52' }, // 暖杏金
  { n: 4,  c: '#ff9838' }, // 琥珀橙
  { n: 5,  c: '#ff5d33' }, // 烈焰橘红
  { n: 6,  c: '#e62942' }, // 鲜绯红
  { n: 8,  c: '#b5153b' }, // 深酒红
  { n: 10, c: '#7d104a' }, // 暗夜紫红
];

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function lerpBuffColor(stops, value) {
  if (value <= stops[0].n) return stops[0].c;
  if (value >= stops[stops.length - 1].n) return stops[stops.length - 1].c;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i], b = stops[i + 1];
    if (value >= a.n && value <= b.n) {
      const t = (value - a.n) / (b.n - a.n);
      const [r1, g1, b1] = hexToRgb(a.c);
      const [r2, g2, b2] = hexToRgb(b.c);
      const r = Math.round(r1 + (r2 - r1) * t);
      const g = Math.round(g1 + (g2 - g1) * t);
      const bl = Math.round(b1 + (b2 - b1) * t);
      return `rgb(${r}, ${g}, ${bl})`;
    }
  }
  return stops[0].c;
}

function replayClass(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

function buildExplodeCharsHtml(text, rowSign = -1) {
  const chars = Array.from(text);
  const mid = (chars.length - 1) / 2;
  return chars.map((ch, idx) => {
    if (ch === ' ') return '<span class="ko-char is-space">&nbsp;</span>';
    const offset = idx - mid;
    const tx = Math.round(offset * 28 + (idx % 2 === 0 ? -12 : 12));
    const ty = Math.round(rowSign * (34 + Math.abs(offset) * 10) + (idx % 2 === 0 ? -14 : 16));
    const rot = Math.round(offset * 22 + (idx % 2 === 0 ? -24 : 28));
    const delay = (idx % 4) * 18;
    return `<span class="ko-char" style="--tx:${tx}px;--ty:${ty}px;--rot:${rot}deg;--delay:${delay}ms">${escapeCueText(ch)}</span>`;
  }).join('');
}

export function createUnoCues({ root = document.querySelector('#uno-cue-overlay'), audio = null, setStackPenalty = () => {} } = {}) {
  const timers = new Set();
  const intervals = new Set();
  let lastCueType = null;

  function addTimer(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function addInterval(fn, ms) {
    const id = setInterval(fn, ms);
    intervals.add(id);
    return id;
  }

  function clearAll() {
    timers.forEach(clearTimeout);
    timers.clear();
    intervals.forEach(clearInterval);
    intervals.clear();
    if (root) {
      root.innerHTML = '';
      root.setAttribute('aria-hidden', 'true');
    }
  }

  function mountUnit(innerHtml, holdMs = 1150, exitMode = 'shrink') {
    if (!root) return null;
    clearAll();
    root.setAttribute('aria-hidden', 'false');
    const unit = document.createElement('div');
    unit.className = 'cue-unit is-entering';
    unit.innerHTML = innerHtml;
    root.append(unit);
    if (holdMs > 0) {
      addTimer(() => {
        unit.classList.remove('is-entering');
        unit.classList.add(exitMode === 'explode' ? 'is-exploding' : 'is-leaving');
      }, holdMs);
      addTimer(() => {
        if (unit.parentNode === root) {
          root.innerHTML = '';
          root.setAttribute('aria-hidden', 'true');
        }
      }, holdMs + (exitMode === 'explode' ? 560 : 330));
    }
    return unit;
  }

  function playCue(cue) {
    if (!cue) return;
    lastCueType = cue.type;
    const seatName = seat => escapeCueText(getUnoSeatName(seat));
    const who = seatName(cue.seat);
    if (cue.type === 'settle-penalty') setStackPenalty(0);

    // 1. 叠牌累计（STACK +N，从奶油白到深色，出现 480ms 后数字跳动）
    if (cue.type === 'stack') {
      const total = Math.max(2, Number(cue.total) || 2);
      clearAll();
      setStackPenalty(total);
      addTimer(() => audio?.playChoosePick?.(total >= 14 ? 'red' : 'yellow'), CUE_ACTION_DELAY_MS);
      return;
    }

    // 2. 到谁断了 / 罚抽结算：先出现“谁 +1”（奶油白），停顿 480ms 后按慢速 320ms/张 逐张递增对齐抽牌飞行动画
    if (cue.type === 'settle-penalty') {
      const total = Math.max(1, Number(cue.total) || 2);
      const stepMs = total <= 10 ? CUE_DRAW_STEP_MS : 220;
      const totalRollMs = CUE_ACTION_DELAY_MS + Math.max(240, (total - 1) * stepMs);
      const unit = mountUnit(`
        <div class="stack-badge" id="live-settle-badge" style="color:${lerpBuffColor(BUFF_COLOR_STOPS, 1)}">
          <span class="stack-badge__tag">${who}</span>
          <span class="stack-badge__num" id="live-settle-num">+1</span>
        </div>
      `, totalRollMs + 850);
      const badge = unit?.querySelector('#live-settle-badge');
      const numEl = unit?.querySelector('#live-settle-num');
      addTimer(() => {
        replayClass(badge, 'is-bumping');
        audio?.playChoosePick?.('yellow');
        if (total > 1 && badge && numEl) {
          let cur = 1;
          const iv = addInterval(() => {
            cur++;
            numEl.textContent = `+${cur}`;
            badge.style.color = lerpBuffColor(BUFF_COLOR_STOPS, cur);
            replayClass(badge, 'is-bumping');
            audio?.playChoosePick?.(cur >= 12 ? 'red' : 'yellow');
            if (cur >= total) {
              clearInterval(iv);
              intervals.delete(iv);
            }
          }, stepMs);
        }
      }, CUE_ACTION_DELAY_MS);
      return;
    }

    // 3. 大轮盘抽牌（先出现 UNTIL COLOR + 谁 +1，停顿 480ms 后数字随抽牌慢速跳动变色）
    if (cue.type === 'roulette') {
      const targetCount = Math.max(1, Number(cue.count) || 1);
      const upper = String(cue.color || 'blue').toUpperCase();
      const titleColor = COLOR_HEX[cue.color] || '#4ec6ff';
      const stepMs = targetCount <= 8 ? CUE_DRAW_STEP_MS : 220;
      const totalRollMs = CUE_ACTION_DELAY_MS + Math.max(240, (targetCount - 1) * stepMs);
      const unit = mountUnit(`
        <div class="nm-banner">
          <div class="nm-headline" style="color:${titleColor}">UNTIL ${upper}</div>
        </div>
        <div class="roulette-hud">
          <span class="roulette-static-label">${who}</span>
          <span class="roulette-num" id="live-rl-num" style="color:${lerpBuffColor(ROULETTE_BUFF_STOPS, 1)}">+1</span>
        </div>
      `, totalRollMs + 880);
      const numEl = unit?.querySelector('#live-rl-num');
      addTimer(() => {
        replayClass(numEl, 'is-ticking');
        audio?.playChoosePick?.('blue');
        if (targetCount > 1 && numEl) {
          let cur = 1;
          const iv = addInterval(() => {
            cur++;
            numEl.textContent = `+${cur}`;
            numEl.style.color = lerpBuffColor(ROULETTE_BUFF_STOPS, cur);
            replayClass(numEl, 'is-ticking');
            audio?.playChoosePick?.(cur >= targetCount ? cue.color : 'blue');
            if (cur >= targetCount) {
              clearInterval(iv);
              intervals.delete(iv);
            }
          }, stepMs);
        }
      }, CUE_ACTION_DELAY_MS);
      return;
    }

    // 4. 7 换牌（先出现 赫敏 SWAP YOU，停顿 480ms 后两个名字沿大弧线互换 + 中间 SWAP 微缩礼让）
    if (cue.type === 'swap') {
      const leftName = seatName(cue.seat);
      const rightName = seatName(cue.target);
      const leftColor = SEAT_COLORS[cue.seat] ?? '#ffd83b';
      const rightColor = SEAT_COLORS[cue.target] ?? '#4ec6ff';
      const unit = mountUnit(`
        <div class="swap-orbit-wrap">
          <div class="swap-inline-stage" id="live-swap-stage">
            <span class="swap-inline-name swap-inline-name--left" style="color:${leftColor}">${leftName}</span>
            <span class="swap-inline-word">SWAP</span>
            <span class="swap-inline-name swap-inline-name--right" style="color:${rightColor}">${rightName}</span>
          </div>
        </div>
      `, CUE_ACTION_DELAY_MS + 1150);
      addTimer(() => {
        const stage = unit?.querySelector('#live-swap-stage');
        replayClass(stage, 'is-running');
        audio?.playSwapPick?.(cue.target || 1);
      }, CUE_ACTION_DELAY_MS);
      return;
    }

    // 5. 0 传牌（根据在场存活角色 alive 动态生成圆环或双人互换，已爆牌出局者绝不显示）
    if (cue.type === 'pass-all') {
      // 标准顺时针方位顺序：2(罗恩:北) -> 3(德拉科:东) -> 0(YOU:南) -> 1(赫敏:西)
      const clockwiseOrder = [2, 3, 0, 1];
      const aliveSet = new Set(Array.isArray(cue.alive) && cue.alive.length ? cue.alive : [0, 1, 2, 3]);
      const ringSeats = clockwiseOrder.filter(s => aliveSet.has(s));
      const count = ringSeats.length;
      if (count === 2) {
        // 仅剩 2 人存活时，0 传牌直接展示这 2 个在场角色大弧线互换
        const leftSeat = ringSeats[0], rightSeat = ringSeats[1];
        const unit = mountUnit(`
          <div class="nm-banner">
            <div class="nm-headline" style="color:#5ce346;font-size:34px">PASS ALL</div>
          </div>
          <div class="swap-orbit-wrap">
            <div class="swap-inline-stage" id="live-pass-pair">
              <span class="swap-inline-name swap-inline-name--left" style="color:${SEAT_COLORS[leftSeat]}">${seatName(leftSeat)}</span>
              <span class="swap-inline-word" style="color:#5ce346">PASS</span>
              <span class="swap-inline-name swap-inline-name--right" style="color:${SEAT_COLORS[rightSeat]}">${seatName(rightSeat)}</span>
            </div>
          </div>
        `, CUE_ACTION_DELAY_MS + 1150);
        addTimer(() => {
          replayClass(unit?.querySelector('#live-pass-pair'), 'is-running');
          audio?.playSwapOpen?.();
        }, CUE_ACTION_DELAY_MS);
        return;
      }
      const nodesHtml = ringSeats.map((seatId, idx) => (
        `<span class="pass-ring-node" data-idx="${idx}" data-pos="${idx}" style="color:${SEAT_COLORS[seatId]}">${seatName(seatId)}</span>`
      )).join('');
      const unit = mountUnit(`
        <div class="nm-banner">
          <div class="nm-headline" style="color:#5ce346;font-size:34px">PASS ALL</div>
        </div>
        <div class="swap-orbit-wrap">
          <div class="pass-ring-stage">
            <div class="pass-ring-wheel" data-ring-count="${count}">
              ${nodesHtml}
            </div>
          </div>
        </div>
      `, CUE_ACTION_DELAY_MS + 1150);
      const step = cue.direction < 0 ? (count - 1) : 1;
      addTimer(() => {
        unit?.querySelectorAll('.pass-ring-node').forEach(node => {
          const idx = Number(node.dataset.idx) || 0;
          node.dataset.pos = String((idx + step) % count);
        });
        audio?.playSwapOpen?.();
      }, CUE_ACTION_DELAY_MS);
      return;
    }

    // 6. 转向与禁止出牌（REVERSE / REVERSE +4 / SKIP / SKIP ALL）
    if (cue.type === 'reverse' || cue.type === 'reverse4' || cue.type === 'skip' || cue.type === 'skip-all') {
      const titleMap = {
        reverse: { text: 'REVERSE', color: '#ffd426', sound: 'yellow' },
        reverse4: { text: 'REVERSE +4', color: '#ff5d33', sound: 'red' },
        skip: { text: 'SKIP', color: '#4ec6ff', sound: 'blue' },
        'skip-all': { text: 'SKIP ALL', color: '#5ce346', sound: 'green' },
      };
      const cfg = titleMap[cue.type] || titleMap.reverse;
      mountUnit(`
        <div class="nm-banner">
          <div class="nm-headline" style="color:${cfg.color}">${cfg.text}</div>
        </div>
        <div class="nm-subpill">${who}</div>
      `, 1150);
      audio?.playChoosePick?.(cfg.sound);
      return;
    }

    // 7. 同色全弃（DISCARD ALL）与万能牌改色（BLUE / RED / GREEN / YELLOW）
    if (cue.type === 'discard-all') {
      const cHex = COLOR_HEX[cue.color] || '#ff5c59';
      mountUnit(`
        <div class="nm-banner">
          <div class="nm-headline" style="color:${cHex}">DISCARD ALL</div>
        </div>
        <div class="nm-subpill" style="color:${cHex}">${who} -${cue.count || 2}</div>
      `, 1200);
      audio?.playChoosePick?.(cue.color || 'red');
      return;
    }

    if (cue.type === 'wild-color') {
      const upper = String(cue.color || 'blue').toUpperCase();
      const cHex = COLOR_HEX[cue.color] || '#4ec6ff';
      mountUnit(`
        <div class="nm-banner">
          <div class="nm-headline" style="color:${cHex}">${upper}</div>
        </div>
        <div class="nm-subpill">${who}</div>
      `, 1050);
      return;
    }

    // 8. 25 张爆牌出局（25 CARDS + 谁 OUT，出现 480ms 后每个字母和汉字向四周炸开）
    if (cue.type === 'knockout') {
      mountUnit(`
        <div class="ko-explode-line" style="color:#e82c42;font-size:44px;letter-spacing:0.06em">${buildExplodeCharsHtml('25 CARDS', -1)}</div>
        <div class="ko-explode-line" style="color:#ffd83b;font-size:36px;letter-spacing:0.06em">${buildExplodeCharsHtml(`${getUnoSeatName(cue.seat)} OUT`, 1)}</div>
      `, 820, 'explode');
    }
  }

  function pickPrimaryCue(queue) {
    if (!Array.isArray(queue) || !queue.length) return null;
    const list = queue.splice(0, queue.length);
    const ko = list.find(x => x.type === 'knockout');
    const settle = list.find(x => x.type === 'settle-penalty' || x.type === 'roulette');
    const swapOrPass = list.find(x => x.type === 'swap' || x.type === 'pass-all');
    return ko || settle || swapOrPass || list[list.length - 1] || null;
  }

  function flushQueue(queue) {
    const primary = pickPrimaryCue(queue);
    if (primary) playCue(primary);
    return primary;
  }

  return {
    playCue,
    pickPrimaryCue,
    flushQueue,
    clearAll,
    diagnostics: () => ({
      active: Boolean(root && root.getAttribute('aria-hidden') === 'false'),
      lastCueType,
      text: root?.innerText?.replace(/\s+/g, ' ').trim() || '',
    }),
  };
}
