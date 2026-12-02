import { el } from './dom.js';
import { createInfo } from './info.js';
import { createWait } from './wait.js';
import { createActions } from './actions.js';
import { createSettlement } from './settlement.js';
import { createMenu } from './menu.js';
/*
 * 四家头像不在这里：已改为桌上的实体头像牌（view3d/seat-plate.js）。
 * 行动提示由中央计分盘的四块灰框负责，四家点数也印在盘上，
 * 所以不需要再在 HUD 重复一份 DOM 资料卡。
 *
 * 右上角的玩法切换栏（21点 / 德州 / 麻将 / 重开 / 音效 / 设置）不属于 HUD，
 * 它由 js/ui/game-nav.js 直接挂在页面上，这样设置弹窗能把齿轮当触发器。
 */
export function createHud(host, callbacks) {
  const root = el('div', 'mj-live-hud');
  host.append(root);
  const info = createInfo(root),
    wait = createWait(root),
    actions = createActions(root, callbacks),
    settlement = createSettlement(root, callbacks),
    menu = createMenu(root, callbacks);

  return {
    root,
    wait,
    update(state, ui = {}) {
      info.update(state);
      actions.update(state, ui);
      settlement.update(state, ui);
      menu.update(state);
    },
    dispose() {
      for (const component of [info, wait, actions, settlement, menu]) component.dispose();
      root.remove();
    },
  };
}
