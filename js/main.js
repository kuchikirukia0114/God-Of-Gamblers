/**
 * 赌博达人 2D —— 启动入口
 *
 * 两条互不干扰的分支：
 *
 *   扑克（21 点 / 德州）
 *     1. 预载牌面图集
 *     2. 创建音效
 *     3. 创建固定牌桌
 *     4. 创建右下角聊天区
 *     5. 创建左上角墨迹玩法切换栏
 *     6. 启动玩法
 *
 *   麻将
 *     独立的和室舞台，不加载扑克图集、不建扑克牌桌。
 *     麻将的玩法切换栏由 js/mahjong/index.js 创建，并且贴右上角
 *     （左上角留给宝牌/点棒面板），见 js/ui/game-nav.js。
 *
 * 玩法切换直接刷新页面，保证上一局的定时器和 DOM 全部干净释放。
 */

import { loadAtlas } from './core/atlas.js';
import { createAudio } from './core/audio.js';
import { createTable } from './table/table.js';
import { createSidePanel } from './ui/panel.js';
import { startBlackjack } from './games/blackjack/index.js';
import { startHoldem } from './games/holdem/index.js';
import { startMahjong } from './mahjong/index.js';
import { createSettingsModal } from './settings/settings-modal.js';
import { createGameNav } from './ui/game-nav.js';
import { mountSeatPreview } from './ui/seat-preview.js';

const app = document.getElementById('app');

boot().catch(showBootError);

async function boot() {
  const gameId = readGame();

  // UNO / 斗地主是独立页面，用 query 进来时重定向，保持 ?game=xxx 也能直达
  if (gameId === 'uno' || gameId === 'doudizhu') {
    location.replace(`./${gameId}.html`);
    return;
  }

  // 麻将是独立舞台，提前分流，避免白白加载扑克资源
  if (gameId === 'mahjong') {
    await startMahjong(app);
    return;
  }

  await loadAtlas();

  const audio = createAudio();
  const table = await createTable(app, audio, gameId);
  let gameSession;
  const panel = createSidePanel(app, {
    audio, game: gameId,
    onAsk: (text) => gameSession?.askChat(text),
    onSubmit: ['blackjack', 'holdem'].includes(gameId) ? (text) => window.dispatchEvent(new CustomEvent('casino2d-public-table-speech', {
      detail: { game: gameId, seat: gameId === 'blackjack' ? 2 : 0, text },
    })) : undefined,
  });

  const nav = mountGameNav(app, gameId, audio);
  const seats = [{ id: 0, label: '默认（自己）' }, ...(gameId === 'holdem'
    ? [1, 2, 3, 4, 5, 6].map((id) => ({ id, label: `${id} 号位` }))
    : [1, 2, 4, 5].map((id) => ({ id, label: `座 ${id}`, badge: String(id) })).concat({ id: 6, label: '庄家', badge: '庄' }))];
  mountSeatPreview(nav.el.querySelector('.game-nav__sound'), seats, table.stage.setSeatPreview, table.stage.viewSeat ?? 0);

  const deps = { table, audio, panel };
  gameSession = gameId === 'holdem' ? startHoldem(deps) : startBlackjack(deps);

  document.title = gameId === 'holdem' ? '赌博达人 · 德州扑克' : '赌博达人 · 21点';
}

function readGame() {
  try {
    const value = new URLSearchParams(location.search).get('game');
    if (value === 'holdem') return 'holdem';
    if (value === 'mahjong') return 'mahjong';
    if (value === 'uno') return 'uno';
    if (value === 'doudizhu') return 'doudizhu';
    return 'blackjack';
  } catch {
    return 'blackjack';
  }
}

/**
 * 启动失败提示。
 *
 * 麻将的常见失败是“还没烘焙材质”，所以把原始错误原文保留，
 * 里面已经写了该双击哪个 bat。
 */
function showBootError(err) {
  console.error(err);
  const message = escapeHtml(err?.message ?? String(err));
  app.innerHTML = `
    <div class="boot-error">
      <h1>启动失败</h1>
      <pre>${message}</pre>
      <p>请使用“进场.bat”打开，不要直接双击 index.html。</p>
    </div>
  `;
}

/**
 * 扑克页顶栏：左上角玩法切换 + 音效 + 设置。
 * 切换栏本身在 js/ui/game-nav.js，麻将页复用同一个组件但贴右上角。
 */
function mountGameNav(host, active, audio) {
  return createGameNav({
    host,
    active,
    align: 'left',
    // 把扑克音频包成顶栏要的适配器；切换玩法时播 switch 声，音效开关播 nav.sound。
    sound: {
      isMuted: () => audio.muted,
      setMuted: (value) => audio.setMuted(value),
      play: () => audio.play('nav.sound'),
      unlock: () => audio.unlock(),
    },
    onSettings: (trigger) => {
      /* 设置齿轮：挂载并关联 7 大设置板块弹窗 */
      createSettingsModal({ trigger, audio });
    },
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}
