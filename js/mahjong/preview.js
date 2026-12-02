/**
 * 麻将入口。
 *
 * 当前阶段只有环境和桌子，没有玩法：
 * 先把外观调到满意，再做牌、牌墙和规则。
 *
 * 与 21 点 / 德州完全隔离：不加载牛牌图集、不创建扑克牌桌、
 * 不碰 original-runtime。main.js 里走单独一条分支。
 */

import { createMahjongStage, DEFAULT_LOOK, FIXED_LOOK } from './stage.js';
import { createSkinPanel, loadSavedLook } from './skin-panel.js';

export async function startMahjong(host) {
  // 可调项沿用上次设置；固定材质最后覆盖，旧 localStorage 也无法改回去。
  // 房间材质不在这里：它由 GLB 模型自己提供，没有可调项。
  const look = { ...DEFAULT_LOOK, ...loadSavedLook(), ...FIXED_LOOK };

  const stage = await createMahjongStage(host, look);
  const panel = createSkinPanel(host, stage);

  /* ═════ 临时返回牌局按钮 ═════ */

  // 从德州/21点导航进入时回到原玩法；直接启动麻将时默认回德州。
  const params = new URLSearchParams(location.search);
  const returnGame = params.get('return') === 'blackjack' ? 'blackjack' : 'holdem';
  const returnLabel = returnGame === 'blackjack' ? '返回 21 点牌局' : '返回德州牌局';

  const back = document.createElement('a');
  back.className = 'mj-back';
  back.href = `?game=${returnGame}`;
  back.innerHTML = `<span aria-hidden="true">‹</span>${returnLabel}`;
  back.title = '临时返回按钮；切换玩法会刷新页面';
  host.appendChild(back);

  const help = document.createElement('div');
  help.className = 'mj-camera-help';
  help.textContent = '1 对局机位 · 2/3/4 自由观察（可拖动） · L 天光/开灯 · F 帧率';
  host.appendChild(help);

  /**
   * 键盘快捷。
   *
   * 1 回到对局固定机位；2/3/4 切到自由观察机位。
   * 调材质时频繁要在对局视角和俯视之间来回看，每次点下拉框太累。
   *
   * F 开帧率仪表。默认关着：它自己要建 GPU timer query，
   * 平时挂着没必要。
   *
   * L 在「天光」与「开灯」之间来回切。两种照明的差别要靠来回对比才看得准，
   * 每次去面板点下拉框太慢。
   */
  function onKey(e) {
    if (e.target instanceof HTMLElement
      && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;

    if (e.key === '1') stage.set('view', 'table');
    else if (e.key === '2') stage.set('view', 'overhead');
    else if (e.key === '3') stage.set('view', 'corner');
    else if (e.key === '4') stage.set('view', 'room');
    else if (e.key === 'l' || e.key === 'L') {
      /*
       * 只在两种模式间切，所以直接取反即可。
       * 将来若加了第三种照明，这里要改成按 LIGHT_MODES 的键循环。
       */
      const next = stage.state.lightMode === 'lamp' ? 'daylight' : 'lamp';
      /*
       * stage.set 是 async（有的分支要等 HDR），所以用 then 而不是直接调——
       * 面板必须在模式真正应用完之后再同步，否则读到的还是旧的 envIntensity。
       */
      stage.set('lightMode', next).then(() => {
        panel.syncFromState();
        panel.flash(`照明 → ${next === 'lamp' ? '开灯 · 夜晚室内' : '天光 · 屋外照进来'}`);
      });
    }
    else if (e.key === 'f' || e.key === 'F') stage.toggleFps();
    else return;

    e.preventDefault();
  }

  window.addEventListener('keydown', onKey);

  document.title = '赌博达人 · 日麻雀卓';

  const session = {
    stage,
    panel,
    back,
    help,
    dispose() {
      window.removeEventListener('keydown', onKey);
      panel.dispose();
      back.remove();
      help.remove();
      stage.dispose();
      if (window.__mahjong === session) delete window.__mahjong;
    },
  };

  /*
   * 挂到 window 上给工具用。
   *
   * tools/ 下的无头脚本要摸到 scene / renderer 才能做性能测量和场景断言，
   * 否则只能靠 dataset 传字符串，能测的东西非常有限。
   * 只读句柄，游戏逻辑一律不从这里取东西。
   */
  window.__mahjong = session;

  return session;
}
