/** 麻将入口：默认可玩；?preview=1 保留独立外观预览，不启动规则/AI。 */
import { createMahjongStage, DEFAULT_LOOK, FIXED_LOOK } from './stage.js';
import { loadSavedLook } from './look-store.js';
import { createController } from './controller.js';
import { createMahjongEffectRuntime } from './effects/runtime.js';
import { createSettingsModal } from '../settings/settings-modal.js';
import { createGameNav } from '../ui/game-nav.js';
import { mountSeatPreview } from '../ui/seat-preview.js';
import { createGameChat } from '../ui/panel.js';
import { PARTICIPANTS } from './config.js';

/* 重开：环形箭头（Material refresh 路径），和音效/设置图标同一套视觉重量。 */
const RESTART_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.65 6.35A7.96 7.96 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg>';

export async function startMahjong(host) {
  const params = new URLSearchParams(location.search);
  if (params.get('preview') === '1') {
    const preview = await import('./preview.js');
    return preview.startMahjong(host);
  }
  const look = { ...DEFAULT_LOOK, ...loadSavedLook(), ...FIXED_LOOK, view: 'table' };
  const stage = await createMahjongStage(host, look, { live: true });
  const effects = await createMahjongEffectRuntime({ host, stage });
  const hudTestEnabled = params.get('hudTest') === '1';
  const returnParam = params.get('return');
  const returnGame = returnParam === 'blackjack' ? 'blackjack' : 'holdem';
  const returnUrl = returnParam === 'uno' ? 'uno.html' : returnParam === 'doudizhu' ? 'doudizhu.html' : '';
  let chatPanel;
  const controller = createController({ host, stage, effects, returnGame, returnUrl, onModelSpeech: (message) => chatPanel?.say(message) });
  chatPanel = createGameChat(host, 'mahjong', { play: () => controller.playSfx('ui-appear') }, controller.askChat, {
    getSelfAvatar: () => PARTICIPANTS[0]?.face ?? PARTICIPANTS[0]?.avatar,
  });
  chatPanel.el.classList.add('table-chat--mahjong');

  /**
   * 设置弹窗需要顶栏齿轮当触发器，而齿轮由 createGameNav 现场创建，
   * 所以这里等 onSettings 把按钮交回来时再建弹窗（只建一次）。
   */
  let settingsModal = null;
  const nav = createGameNav({
    host,
    active: 'mahjong',
    // 左上角被宝牌/点棒面板占着，麻将的切换栏贴右上角。
    align: 'right',
    sound: controller.sound,
    extraButtons: [
      {
        label: '重开',
        svg: RESTART_SVG,
        onClick: () => {
          if (window.confirm('结束当前对局并重新开始？')) {
            chatPanel.clear();
            controller.restart();
          }
        },
      },
    ],
    onSettings: (trigger) => {
      settingsModal = createSettingsModal({ trigger });
    },
  });

  mountSeatPreview(nav.el.querySelector('.game-nav__sound'), [
    { id: 0, label: '默认（自己）' }, { id: 1, label: '下家' },
    { id: 2, label: '对家' }, { id: 3, label: '上家' },
  ], stage.setSeatPreview);

  const hudTest = hudTestEnabled
    ? await import('./hud-test/index.js').then(({ createHudTest }) => createHudTest(host, effects, controller, stage))
    : null;
  document.title = '赌博达人 · 四人东';
  const session = {
    stage,
    controller,
    effects,
    hudTest,
    nav,
    get settingsModal() {
      return settingsModal;
    },
    dispose() {
      chatPanel.el.remove();
      controller.dispose();
      hudTest?.dispose();
      effects.dispose();
      nav.dispose();
      stage.dispose();
      settingsModal?.dispose?.();
      if (window.__mahjong === session) delete window.__mahjong;
    },
  };
  window.__mahjong = session;
  return session;
}
