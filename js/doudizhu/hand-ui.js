/**
 * 斗地主 · 玩家手牌区（DOM）
 *
 * 与 UNO 手牌同一种「从桌面飞进来 + 位置变化补间 + 选中上抬」手感，
 * 但牌面用扑克图集裁切，单行铺开，点一下选中、再点取消。
 */

import {
  createFaceCanvas, drawFaceToCanvas, resolveDoudizhuCardSkin, setActiveAtlasFace,
} from '../core/atlas.js';

const MIN_CARD_WIDTH = 42;
const MAX_CARD_WIDTH = 92;
const CARD_ASPECT = 627 / 448;

// 布局测试参数：牌宽 / 重叠比例 / 手牌距底边
const layout = {
  minCardWidth: MIN_CARD_WIDTH,
  maxCardWidth: MAX_CARD_WIDTH,
  overlap: 0.36,
  availableRatio: 0.90,
  maxAvailable: 1160,
  bottom: 18,
};

export function createHandUI(onToggle, initialSkin = null) {
  const root = document.querySelector('#hand');
  const panel = document.querySelector('#hand-panel');
  const buttons = new Map();
  const motions = [];
  let revision = 0;
  let lastAnimated = [];
  let savedRects = null;
  const flips = new Map();
  const preparedFaces = new Map();
  let currentSkin = resolveDoudizhuCardSkin(initialSkin);
  const backImage = new Image();
  backImage.src = currentSkin.backUrl;
  let backReady = backImage.decode().catch(() => {});
  let sorting = false;
  const FLIP_MS = 560;
  const SORT_MS = 900;
  const SORT_STAGGER = 22;
  let selectedIds = new Set();
  let orderedIds = [];
  let dragStartIdx = -1;
  let dragEndIdx = -1;
  let suppressNextClick = false;

  function updatePressingHighlight() {
    const lo = Math.min(dragStartIdx, dragEndIdx);
    const hi = Math.max(dragStartIdx, dragEndIdx);
    orderedIds.forEach((id, idx) => {
      const btn = buttons.get(id);
      if (!btn) return;
      btn.classList.toggle('is-pressing', dragStartIdx >= 0 && idx >= lo && idx <= hi);
    });
  }

  function finishDrag(commit) {
    if (dragStartIdx < 0) return;
    const lo = Math.min(dragStartIdx, dragEndIdx);
    const hi = Math.max(dragStartIdx, dragEndIdx);
    const targetIds = orderedIds.slice(lo, hi + 1);
    dragStartIdx = -1;
    dragEndIdx = -1;
    updatePressingHighlight();
    window.removeEventListener('pointermove', onWindowPointerMove);
    window.removeEventListener('pointerup', onWindowPointerUp);
    window.removeEventListener('pointercancel', onWindowPointerCancel);
    if (commit && targetIds.length) {
      suppressNextClick = true;
      setTimeout(() => { suppressNextClick = false; }, 0);
      for (const id of targetIds) onToggle(id);
    }
  }

  function onWindowPointerMove(event) {
    if (dragStartIdx < 0) return;
    const el = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('.dz-hand-card');
    if (!el || el.disabled) return;
    const idx = orderedIds.indexOf(el.dataset.cardId);
    if (idx >= 0 && idx !== dragEndIdx) {
      dragEndIdx = idx;
      updatePressingHighlight();
    }
  }

  function onWindowPointerUp() {
    finishDrag(true);
  }

  function onWindowPointerCancel() {
    finishDrag(false);
  }

  function layoutCards(count) {
    const n = Math.max(1, count);
    const available = Math.min(innerWidth * layout.availableRatio, layout.maxAvailable);
    const width = Math.max(
      layout.minCardWidth,
      Math.min(layout.maxCardWidth, available / (1 + (n - 1) * (1 - layout.overlap))),
    );
    const column = width * (1 - layout.overlap);
    root.style.setProperty('--hand-width', `${width}px`);
    root.style.setProperty('--hand-columns', String(n));
    root.style.setProperty('--hand-col-width', `${column}px`);
    root.style.setProperty('--hand-height', `${Math.round(width * CARD_ASPECT)}px`);
    root.style.setProperty('--hand-gap', '0px');
    if (panel) panel.style.bottom = `${layout.bottom}px`;
  }

  function project(id) {
    const rect = buttons.get(id)?.getBoundingClientRect();
    return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2,
      width: rect.width, height: rect.height } : null;
  }

  function applySelection() {
    for (const [id, button] of buttons) {
      button.classList.toggle('is-selected', selectedIds.has(id));
    }
  }

  async function sync(hand, { interactive = false, selected = new Set(), initial = false,
    animateAdded = true, concealAdded = false, hiddenAdded = false, sortMotion = false } = {}) {
    const token = ++revision;
    motions.forEach((animation) => animation.cancel());
    motions.length = 0;
    sorting = sortMotion;
    orderedIds.forEach((id, index) => {
      const button = buttons.get(id);
      if (button) button.style.zIndex = String(index + 1);
    });
    // 下面的批量位置读取负责一次性刷新取消动画后的布局，不再额外强制回流。
    lastAnimated = [];
    selectedIds = new Set(selected);

    const prevRects = savedRects ?? new Map([...buttons].map(([id, button]) => [id, button.getBoundingClientRect()]));
    savedRects = null;

    const ids = new Set(hand.map((card) => card.id));
    for (const [id, button] of buttons) {
      if (!ids.has(id)) {
        flips.get(id)?.animation.cancel();
        flips.delete(id);
        button.remove();
        buttons.delete(id);
        prevRects.delete(id);
      }
    }

    if (!hand.length) preparedFaces.clear();
    const added = [];
    orderedIds = hand.map((card) => card.id);
    for (let index = 0; index < hand.length; index += 1) {
      const card = hand[index];
      let button = buttons.get(card.id);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'dz-hand-card';
        button.dataset.cardId = card.id;
        button.setAttribute('aria-label', `${card.id}`);
        const skin = document.createElement('span');
        skin.className = 'dz-hand-card__flip';
        skin.append(preparedFaces.get(card.id) ?? createFaceCanvas(card.id, currentSkin.face));
        const back = document.createElement('img');
        back.className = 'dz-hand-card__back';
        back.src = currentSkin.backUrl;
        back.dataset.backId = currentSkin.back;
        back.alt = '';
        back.draggable = false;
        back.hidden = !concealAdded;
        skin.append(back);
        button.append(skin);
        button.dataset.faceUp = String(!concealAdded);
        skin.style.transform = concealAdded ? 'rotateY(180deg)' : 'none';
        button.addEventListener('pointerdown', (event) => {
          if (event.button !== 0 || button.disabled) return;
          const idx = orderedIds.indexOf(card.id);
          if (idx < 0) return;
          dragStartIdx = idx;
          dragEndIdx = idx;
          updatePressingHighlight();
          window.addEventListener('pointermove', onWindowPointerMove);
          window.addEventListener('pointerup', onWindowPointerUp);
          window.addEventListener('pointercancel', onWindowPointerCancel);
        });
        button.addEventListener('click', () => {
          if (suppressNextClick) {
            suppressNextClick = false;
            return;
          }
          onToggle(card.id);
        });
        buttons.set(card.id, button);
        root.append(button);
        added.push(button);
      }
      button.style.gridColumn = String(index + 1);
      button.style.gridRow = '1';
      button.style.zIndex = String(index + 1);
      button.classList.toggle('is-sorting', sortMotion);
      button.disabled = !interactive;
      if (added.includes(button) && (concealAdded || hiddenAdded)) button.style.visibility = 'hidden';
    }

    layoutCards(hand.length);
    applySelection();

    const nextRects = new Map([...buttons].map(([id, button]) => [id, button.getBoundingClientRect()]));
    for (const [id, oldRect] of prevRects) {
      const button = buttons.get(id);
      if (!button) continue;
      const newRect = nextRects.get(id);
      const dx = oldRect.left - newRect.left;
      const dy = oldRect.top - newRect.top;
      if (sortMotion) {
        const index = orderedIds.indexOf(id);
        button.style.zIndex = String(100 + index);
        const tilt = index % 2 ? 1.3 : -1.3;
        motions.push(button.animate([
          { transform: `translate(${dx}px, ${dy}px) rotate(0deg)`, offset: 0 },
          { transform: `translate(${dx}px, ${dy - 20}px) rotate(${tilt}deg)`, offset: 0.22 },
          { transform: 'translate(0, -20px) rotate(0deg)', offset: 0.78 },
          { transform: 'translate(0, 0) rotate(0deg)', offset: 1 },
        ], { duration: SORT_MS, delay: index * SORT_STAGGER,
          easing: 'cubic-bezier(.4,0,.2,1)', fill: 'backwards' }));
      } else if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        motions.push(button.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
          { duration: 280, easing: 'cubic-bezier(.25,.8,.25,1)' },
        ));
      }
    }

    const from = { x: innerWidth / 2, y: innerHeight / 2 };
    const stepGap = initial ? 55 : added.length > 1 ? 45 : 0;
    const animations = (animateAdded ? added : []).map((button, index) => {
      const rect = nextRects.get(button.dataset.cardId);
      const animation = button.animate([
        { transform: `translate(${from.x - rect.x - rect.width / 2}px, ${from.y - rect.y - rect.height / 2}px) scale(.32)`, opacity: 0 },
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
      ], { duration: initial ? 420 : 320, delay: index * stepGap, easing: 'cubic-bezier(.25,.85,.35,1)', fill: 'backwards' });
      motions.push(animation);
      const raw = button.dataset.cardId;
      lastAnimated.push(Number.isNaN(Number(raw)) ? raw : Number(raw));
      return animation.finished.catch(() => {});
    });
    await Promise.all(sortMotion ? motions.map(animation => animation.finished.catch(() => {})) : animations);
    if (token !== revision) return false;
    sorting = false;
    if (sortMotion) root.append(...orderedIds.map(id => buttons.get(id)));
    orderedIds.forEach((id, index) => {
      const button = buttons.get(id);
      button.style.zIndex = String(index + 1);
      button.classList.remove('is-sorting');
      button.disabled = !interactive;
    });
    return true;
  }

  /** 出牌时先把牌从手牌里抽走，返回屏幕坐标供 3D 飞牌使用（第一版只做 DOM 侧） */
  function remove(id) {
    const button = buttons.get(id);
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    savedRects = new Map();
    for (const [otherId, other] of buttons) {
      if (otherId !== id) savedRects.set(otherId, other.getBoundingClientRect());
    }
    button.remove();
    buttons.delete(id);
    return point;
  }

  function setInteractive(interactive) {
    for (const button of buttons.values()) button.disabled = !interactive;
  }

  function setSelected(selected) {
    selectedIds = new Set(selected);
    applySelection();
  }

  function relayout() {
    layoutCards(buttons.size);
  }

  function setLayout(patch = {}) {
    Object.assign(layout, patch);
    layoutCards(buttons.size);
  }

  return {
    sync,
    async prepare(cards) {
      const token = revision;
      for (const card of cards) {
        if (!preparedFaces.has(card.id)) preparedFaces.set(card.id, createFaceCanvas(card.id, currentSkin.face));
      }
      await backReady;
      return token === revision;
    },
    async setCardSkin(rawSkin) {
      const nextSkin = resolveDoudizhuCardSkin(rawSkin);
      currentSkin = nextSkin;
      await setActiveAtlasFace(nextSkin.face);
      if (backImage.src !== nextSkin.backUrl) {
        backImage.src = nextSkin.backUrl;
        backReady = backImage.decode().catch(() => {});
      }
      for (const [id, canvas] of preparedFaces) {
        drawFaceToCanvas(canvas, id, nextSkin.face);
      }
      for (const [id, button] of buttons) {
        const canvas = button.querySelector('canvas.card__face');
        if (canvas) drawFaceToCanvas(canvas, id, nextSkin.face);
        const backEl = button.querySelector('.dz-hand-card__back');
        if (backEl) {
          backEl.src = nextSkin.backUrl;
          backEl.dataset.backId = nextSkin.back;
        }
      }
      return nextSkin;
    },
    getCardSkin: () => ({ ...currentSkin }),
    async reveal(id) {
      const button = buttons.get(id);
      if (!button) return false;
      if (flips.has(id)) return flips.get(id).promise;
      button.style.visibility = '';
      if (button.dataset.faceUp === 'true') return true;
      const skin = button.querySelector('.dz-hand-card__flip');
      button.classList.add('is-flipping');
      button.querySelector('.dz-hand-card__back').hidden = false;
      const animation = skin.animate([
        { transform: 'translateY(0) rotateY(180deg)' },
        { transform: 'translateY(-10px) rotateY(90deg)', offset: 0.5 },
        { transform: 'translateY(0) rotateY(0deg)' },
      ], { duration: FLIP_MS, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' });
      const entry = { animation, promise: null };
      entry.promise = animation.finished.then(() => {
        if (buttons.get(id) !== button || flips.get(id) !== entry) return false;
        skin.style.transform = 'none';
        button.dataset.faceUp = 'true';
        button.querySelector('.dz-hand-card__back').hidden = true;
        button.classList.remove('is-flipping');
        animation.cancel();
        flips.delete(id);
        return true;
      }).catch(() => {
        if (flips.get(id) === entry) {
          flips.delete(id);
          button.classList.remove('is-flipping');
        }
        return false;
      });
      flips.set(id, entry);
      return entry.promise;
    },
    waitReveals: () => Promise.all([...flips.values()].map(entry => entry.promise)),
    sort: (cards) => sync(cards, { interactive: false, animateAdded: false, sortMotion: true }),
    landCard(id) {
      const button = buttons.get(id);
      if (!button) return;
      button.style.visibility = '';
      const anim = button.animate([
        { transform: 'translateY(-10px) scale(1.03)' },
        { transform: 'translateY(0) scale(1)' },
      ], { duration: 150, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      motions.push(anim);
      anim.finished.then(() => {
        anim.cancel();
      }).catch(() => {});
    },
    remove,
    project,
    setInteractive,
    setSelected,
    relayout,
    setLayout,
    diagnostics: () => ({ cards: buttons.size, animatedIds: lastAnimated, layout: { ...layout },
      flipping: flips.size, sorting, faceUp: [...buttons.values()].filter(button => button.dataset.faceUp === 'true').length,
      order: orderedIds.slice(), timing: { flip: FLIP_MS, sort: SORT_MS, sortStagger: SORT_STAGGER } }),
  };
}
