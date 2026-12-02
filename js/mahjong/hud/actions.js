import { el } from './dom.js';
import { HUD_LAYOUT, place } from './layout.js';

/*
 * 设计牌按钮与候选选择面板（源：html示例/麻将HUD设计.html）。
 * 同类行动有多个候选（多向吃、赤五碰、多杠）时只出一颗大字牌，
 * 点击后按钮区原位切换为八角铜框选择面板，选牌组提交，返回键回到按钮。
 */
const STYLE = {
  riichi: 'is-riichi',
  chi: 'is-chi',
  pon: 'is-call',
  kan: 'is-kan',
  tsumo: 'is-tsumo',
  ron: 'is-ron',
  pass: 'is-pass',
  abort: 'is-draw',
};
const TEXT = { chi: '吃', pon: '碰', kan: '杠', ron: '和', pass: '跳過', abort: '流局' };
const PICK_TITLE = { chi: '请选择要吃的牌', pon: '请选择要碰的牌', kan: '请选择要杠的牌' };
const TILE_DIR = './assets/mahjong/tiles/hud/';
// 五瓣暗花与返回箭头（静态SVG，无用户输入）
const PETAL =
  '<g fill="currentColor">' +
  '<ellipse cx="12" cy="7" rx="2.4" ry="2.8"/>' +
  '<ellipse cx="16.8" cy="10.2" rx="2.4" ry="2.8" transform="rotate(72 16.8 10.2)"/>' +
  '<ellipse cx="14.8" cy="16" rx="2.4" ry="2.8" transform="rotate(144 14.8 16)"/>' +
  '<ellipse cx="9.2" cy="16" rx="2.4" ry="2.8" transform="rotate(216 9.2 16)"/>' +
  '<ellipse cx="7.2" cy="10.2" rx="2.4" ry="2.8" transform="rotate(288 7.2 10.2)"/>' +
  '<circle cx="12" cy="12" r="1.2"/></g>';
const BACK_ARROW =
  '<g stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
  '<path d="M6.5 9.5h6.5a4.8 4.8 0 0 1 4.8 4.8v3" />' +
  '<path d="M10.2 5.8 6 9.5l4.2 3.7" /></g>';

function svgEl(className, viewBox, inner) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  svg.innerHTML = inner;
  return svg;
}

function actButton(text, style, onClick) {
  const node = el('button', `mj-act ${style}`);
  node.type = 'button';
  const label = el('span', 'label', text);
  label.dataset.text = text;
  node.append(el('span', 'plate'), svgEl('petal s', '0 0 24 24', PETAL), label, svgEl('petal b', '0 0 24 24', PETAL));
  node.addEventListener('click', onClick);
  return node;
}

export function createActions(root, { act, setRiichi, playSfx = () => {} }) {
  const group = el('section', 'mj-live-actions');
  place(group, HUD_LAYOUT.actions);
  root.append(group);
  // 选择面板状态：局面（revision）一变就作废
  let picker = null,
    pickerRevision = -1,
    lastState = null,
    lastUi = null,
    lastPromptKey = '';

  function renderPicker() {
    const wrap = el('div', 'mj-chi');
    // 所有候选保持单行；外框按实际牌数和组间距向两侧扩宽。
    const groupWidths = picker.options.map((option) => {
      const count = option.faces?.length ?? 0;
      return count * 50 + Math.max(0, count - 1) * 2;
    });
    const w = Math.max(380, groupWidths.reduce((sum, width) => sum + width, 0)
      + Math.max(0, picker.options.length - 1) * 34 + 44);
    wrap.style.width = w + 'px';
    const title = el('div', 'mj-chi-title');
    title.append(el('span', '', picker.title));
    const box = el('div', 'mj-chi-box');
    const groups = el('div', 'mj-chi-groups');
    box.append(groups);
    for (const option of picker.options) {
      const pick = el('button', 'mj-chi-group');
      pick.type = 'button';
      for (const face of option.faces ?? []) {
        const img = el('img');
        img.src = TILE_DIR + face + '.png';
        img.alt = face;
        pick.append(img);
      }
      pick.addEventListener('click', () => {
        picker = null;
        act(option.id);
      });
      groups.append(pick);
    }
    const back = el('button', 'mj-chi-back');
    back.type = 'button';
    back.setAttribute('aria-label', '返回');
    back.append(svgEl('', '0 0 24 24', BACK_ARROW));
    back.addEventListener('click', () => {
      playSfx('ui-cancel');
      picker = null;
      render();
    });
    wrap.append(title, box, back);
    group.append(wrap);
  }

  function renderRiichiBack() {
    const back = el('button', 'mj-chi-back mj-riichi-back');
    back.type = 'button';
    back.setAttribute('aria-label', '取消立直选择');
    back.append(svgEl('', '0 0 24 24', BACK_ARROW));
    back.addEventListener('click', () => {
      playSfx('ui-cancel');
      setRiichi(false);
    });
    group.append(back);
  }

  function render() {
    const state = lastState,
      ui = lastUi;
    group.replaceChildren();
    if (['ready', 'hule', 'pingju', 'jieju'].includes(state.phase)) {
      group.hidden = true;
      lastPromptKey = '';
      return;
    }
    group.hidden = false;
    if (picker) {
      renderPicker();
      return;
    }
    if (ui.riichi) renderRiichiBack();
    const all = state.legalActions;
    const hint = el(
      'small',
      'mj-action-hint',
      ui.riichi
        ? '立直：点击桌面上要打出的牌'
        : all.some((a) => a.type === 'discard')
          ? '点击桌面手牌直接打出'
          : '等待其他玩家',
    );
    group.append(hint);
    hint.hidden = !ui.riichi && all.length > 0 && !all.some((a) => a.type === 'discard');
    const row = el('div', 'mj-action-buttons');
    group.append(row);
    // 先按视觉左→右收集（跳過最右），再反向插入DOM：
    // 配合CSS row-reverse，跳過锚定最右，新按钮向左生长。
    const list = [];
    // 已立直（state）：只显示 tsumo/ron 等特殊响应（摸切由 controller 自动处理）
    // 立直选牌中（ui.riichi）：不能取消，只等玩家点桌面上的牌
    const isRiichiDeclared = state.players?.[0]?.riichi;
    if (!ui.riichi && !isRiichiDeclared) {
      if (all.some((a) => a.type === 'riichi'))
        list.push(['立直', 'is-riichi', () => setRiichi(true)]);
    }
    if (!ui.riichi) {
      const seen = new Set();
      for (const a of all.filter((a) => !['discard', 'riichi'].includes(a.type))) {
        if (['chi', 'pon', 'kan'].includes(a.type)) {
          if (seen.has(a.type)) continue;
          seen.add(a.type);
          const options = all.filter((o) => o.type === a.type);
          list.push([
            TEXT[a.type],
            STYLE[a.type],
            options.length === 1
              ? () => act(options[0].id)
              : () => {
                  playSfx('ui-appear');
                  picker = { title: PICK_TITLE[a.type], options };
                  pickerRevision = state.revision;
                  render();
                },
          ]);
          continue;
        }
        list.push([TEXT[a.type] ?? a.label, STYLE[a.type] ?? 'is-pass', () => {
          if (a.type === 'pass' || a.type === 'abort') playSfx('ui-cancel');
          act(a.id);
        }]);
      }
    }
    const promptKey = list
      // btn_appear 是“可操作提示出现”的声音，不用于常驻的跳过/流局按钮单独出现。
      .filter(([, style]) => style !== 'is-pass' && style !== 'is-draw')
      .map(([label, style]) => `${style}:${label}`)
      .join('|');
    if (promptKey && promptKey !== lastPromptKey) {
      playSfx('ui-appear');
    }
    lastPromptKey = promptKey;
    list.reverse().forEach((args, i) => {
      const node = actButton(...args);
      // 视觉靠左的牌压在上面（设计稿的叠放方向）
      node.style.zIndex = String(i + 1);
      row.append(node);
    });
  }

  return {
    update(state, ui) {
      if (picker && state.revision !== pickerRevision) picker = null;
      lastState = state;
      lastUi = ui;
      render();
    },
    dispose() {
      group.remove();
    },
  };
}
