/**
 * 仅在 ?hudTest=1 下挂载的动画测试面板。
 * 面板只调用正式 effects/runtime.js，不创建第二套动画实例或WebGLRenderer。
 */
import { PARTICIPANTS } from '../config.js';
import { winCalloutDelay, winEffectDelay } from '../effects/runtime.js';
import { createSettlement } from '../hud/settlement.js';

const ACTIONS = ['吃', '碰', '杠', '立直', '自摸', '和', '拔北'];
const SPECIALS = [
  ['kokushi', '国士无双 · 3D', 'kokushi', {}],
  ['kokushi-13', '国士十三面 · 3D', 'kokushi', { thirteenSided: true }],
  ['suuankou', '四暗刻 · 月光 3D', 'suuankou', {}],
  ['suuankou-tanki', '四暗刻单骑 · 3D', 'suuankouTanki', {}],
  ['daisangen', '大三元 · 圆环 3D', 'daisangen', {}],
  ['ryuuiisou', '绿一色 · 落牌 3D', 'ryuuiisou', {}],
  ['chinroutou', '清老头 · 筛牌 3D', 'chinroutou', {}],
  ['shousuushii', '小四喜 · 四方 3D', 'shousuushii', {}],
  ['daisuushii', '大四喜 · 四方 3D', 'daisuushii', {}],
  ['tsuuiisou', '字一色 · 坠落 3D', 'tsuuiisou', {}],
  ['chuuren', '九莲宝灯 · 牌龙 3D', 'chuuren', {}],
  ['chuuren-pure', '纯正九莲宝灯 · 3D', 'chuuren', { pure: true }],
  ['suukantsu', '四杠子 · 骨牌 3D', 'suukantsu', {}],
  ['chiihou', '地和 · 牌山抽牌 3D', 'chiihou', {}],
  ['tenhou', '天和 · 悬空成牌 3D', 'tenhou', {}],
];

const BACK_ARROW =
  '<g stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
  '<path d="M6.5 9.5h6.5a4.8 4.8 0 0 1 4.8 4.8v3" />' +
  '<path d="M10.2 5.8 6 9.5l4.2 3.7" /></g>';

const KAN_CASES = [
  ['0', '无杠 · 14张'],
  ['1', '1杠 · 15张'],
  ['2', '2杠 · 16张'],
  ['3', '3杠 · 17张'],
  ['4', '4杠 · 18张'],
];

const SETTLEMENT_PREVIEW_STATE = Object.freeze({
  revision: 9001,
  handId: 'hud-test-settlement',
  phase: 'hule',
  dora: ['6p'],
  players: PARTICIPANTS.map((player) => ({ ...player, score: 25000 })),
  result: {
    kind: 'win',
    winner: 3,
    from: null,
    fu: 30,
    han: 5,
    yakuman: 0,
    deltas: [-2000, -4000, -2000, 8000],
    ura: [],
    yaku: [
      { name: '立直', han: 1 },
      { name: '一発', han: 1 },
      { name: '門前清自摸和', han: 1 },
      { name: '平和', han: 1 },
      { name: '断幺九', han: 1 },
      { name: '三色同順', han: 2 },
      { name: '一気通貫', han: 2 },
      { name: '翻牌 發', han: 1 },
      { name: '赤ドラ', han: 1 },
      { name: 'ドラ', han: 3 },
    ],
    hand: {
      // 默认预览对齐 html示例/麻将结算面板设计.html：13张主牌 + 最右关键单牌。
      concealed: ['6p', '7p', '8p', '2s', '3s', '4s', '5s', '6s', '7s', '4z', '4z', '7z', '7z']
        .map((face, index) => ({ id: `preview-hand-${index}`, face })),
      winning: { id: 'preview-winning', face: '7z' },
      melds: [],
    },
  },
});

const SETTLEMENT_PREVIEW_KAZOE_YAKUMAN_STATE = Object.freeze({
  ...SETTLEMENT_PREVIEW_STATE,
  revision: 9003,
  handId: 'hud-test-settlement-kazoe-yakuman',
  dora: ['1m', '2m', '3m', '4m', '5m'],
  result: {
    ...SETTLEMENT_PREVIEW_STATE.result,
    fu: 40,
    han: 13,
    yakuman: 0,
    deltas: [-8000, -16000, -8000, 32000],
    ura: ['6p', '7p', '8p'],
    yaku: [
      { name: '立直', han: 1 },
      { name: '一発', han: 1 },
      { name: '門前清自摸和', han: 1 },
      { name: '平和', han: 1 },
      { name: '断幺九', han: 1 },
      { name: '三色同順', han: 2 },
      { name: '一気通貫', han: 2 },
      { name: 'ドラ', han: 4 },
    ],
    hand: {
      concealed: ['1m', '2m', '3m', '2p', '3p', '4p', '2s', '3s', '4s', '6m', '7m', '8m', '5z']
        .map((face, index) => ({ id: `preview-kazoe-hand-${index}`, face })),
      winning: { id: 'preview-kazoe-winning', face: '5z' },
      melds: [],
    },
  },
});

const SETTLEMENT_PREVIEW_SINGLE_YAKUMAN_STATE = Object.freeze({
  ...SETTLEMENT_PREVIEW_STATE,
  revision: 9004,
  handId: 'hud-test-settlement-single-yakuman',
  dora: ['9m'],
  result: {
    ...SETTLEMENT_PREVIEW_STATE.result,
    fu: 0,
    han: 0,
    yakuman: 1,
    deltas: [-8000, -16000, -8000, 32000],
    ura: [],
    yaku: [
      { name: '国士無双', han: '*' },
    ],
    hand: {
      concealed: ['1m', '9m', '1p', '9p', '1s', '9s', '1z', '2z', '3z', '4z', '5z', '6z', '7z']
        .map((face, index) => ({ id: `preview-yakuman-hand-${index}`, face })),
      winning: { id: 'preview-yakuman-winning', face: '1m' },
      melds: [],
    },
  },
});

const SETTLEMENT_PREVIEW_DOUBLE_YAKUMAN_STATE = Object.freeze({
  ...SETTLEMENT_PREVIEW_SINGLE_YAKUMAN_STATE,
  revision: 9005,
  handId: 'hud-test-settlement-double-yakuman',
  result: {
    ...SETTLEMENT_PREVIEW_SINGLE_YAKUMAN_STATE.result,
    yakuman: 2,
    deltas: [-16000, -32000, -16000, 64000],
    yaku: [
      { name: '国士無双十三面', han: '**' },
    ],
    hand: {
      ...SETTLEMENT_PREVIEW_SINGLE_YAKUMAN_STATE.result.hand,
      concealed: ['1m', '9m', '1p', '9p', '1s', '9s', '1z', '2z', '3z', '4z', '5z', '6z', '7z']
        .map((face, index) => ({ id: `preview-double-yakuman-hand-${index}`, face })),
      winning: { id: 'preview-double-yakuman-winning', face: '7z' },
    },
  },
});

const SETTLEMENT_PREVIEW_LONG_STATE = Object.freeze({
  ...SETTLEMENT_PREVIEW_STATE,
  revision: 9002,
  handId: 'hud-test-settlement-long',
  result: {
    ...SETTLEMENT_PREVIEW_STATE.result,
    fu: 40,
    han: 8,
    deltas: [-4000, -8000, -4000, 16000],
    yaku: [
      { name: '立直', han: 1 },
      { name: '一発', han: 1 },
      { name: '門前清自摸和', han: 1 },
      { name: '平和', han: 1 },
      { name: '断幺九', han: 1 },
      { name: 'ドラ', han: 3 },
    ],
    hand: {
      concealed: [
        '1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m',
        '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p',
      ].map((face, index) => ({ id: `preview-long-hand-${index}`, face })),
      winning: { id: 'preview-long-winning', face: '9p' },
      melds: [],
    },
  },
});

const SETTLEMENT_PREVIEWS = Object.freeze({
  '1': { state: SETTLEMENT_PREVIEW_STATE, hint: '已打开5番结算预览；“5番”槽位保持数字+番，番数数字不限制位数' },
  long: { state: SETTLEMENT_PREVIEW_LONG_STATE, hint: '已打开18张极端结算预览；关键牌和自摸位置应不动' },
  kazoe: { state: SETTLEMENT_PREVIEW_KAZOE_YAKUMAN_STATE, hint: '已打开累计役满结算预览；中央大字应显示「累計役滿」' },
  yakuman: { state: SETTLEMENT_PREVIEW_SINGLE_YAKUMAN_STATE, hint: '已打开役满结算预览；“5番”槽位应按原布局显示「役」「滿」，不显示符' },
  doubleYakuman: { state: SETTLEMENT_PREVIEW_DOUBLE_YAKUMAN_STATE, hint: '已打开两倍役满结算预览；“5番”槽位仍只显示「役」「滿」，大字显示「兩倍役滿」' },
});

const FLOW_PRESETS = Object.freeze({
  '5han': { label: '5番完整流程', settlement: '1', type: 'action', action: '自摸', seat: 3 },
  kazoe: { label: '累计役满完整流程', settlement: 'kazoe', type: 'action', action: '自摸', seat: 3 },
  yakuman: { label: '役满完整流程', settlement: 'yakuman', type: 'effect', specialId: 'kokushi', effectId: 'kokushi', options: { thirteenSided: false }, seat: 3 },
  doubleYakuman: { label: '两倍役满完整流程', settlement: 'doubleYakuman', type: 'effect', specialId: 'kokushi-13', effectId: 'kokushi', options: { thirteenSided: true }, seat: 3 },
});



const repeat = (face, count) => Array(count).fill(face);
const grouped = (...groups) => groups.map((faces, index) => ({
  faces,
  canKan: index < groups.length - 1 && faces.length === 3 && new Set(faces).size === 1,
}));

/**
 * 合法示例牌组。groups始终按“四面子＋对子”描述，buildFixture会把前N个
 * 可杠刻子扩为四张，因此实体数严格为14～18张。
 */
const FIXTURES = {
  kokushi: { fixedKans: 0, faces: ['1m', '9m', '1p', '9p', '1s', '9s', '1z', '2z', '3z', '4z', '5z', '6z', '7z', '7z'] },
  'kokushi-13': { fixedKans: 0, faces: ['1m', '9m', '1p', '9p', '1s', '9s', '1z', '2z', '3z', '4z', '5z', '6z', '7z', '7z'] },
  suuankou: { groups: grouped(repeat('9m', 3), repeat('1p', 3), repeat('1s', 3), repeat('9s', 3), repeat('1z', 2)) },
  'suuankou-tanki': { groups: grouped(repeat('9m', 3), repeat('1p', 3), repeat('1s', 3), repeat('9s', 3), repeat('1z', 2)) },
  daisangen: { groups: grouped(repeat('5z', 3), repeat('6z', 3), repeat('7z', 3), repeat('2m', 3), repeat('8p', 2)) },
  ryuuiisou: { groups: grouped(repeat('2s', 3), repeat('3s', 3), repeat('6s', 3), repeat('6z', 3), repeat('8s', 2)) },
  chinroutou: { groups: grouped(repeat('1m', 3), repeat('9m', 3), repeat('1p', 3), repeat('9s', 3), repeat('1s', 2)) },
  shousuushii: { groups: grouped(repeat('5z', 3), repeat('1z', 3), repeat('2z', 3), repeat('3z', 3), repeat('4z', 2)) },
  daisuushii: { groups: grouped(repeat('1z', 3), repeat('2z', 3), repeat('3z', 3), repeat('4z', 3), repeat('5m', 2)) },
  tsuuiisou: { groups: grouped(repeat('1z', 3), repeat('3z', 3), repeat('5z', 3), repeat('7z', 3), repeat('4z', 2)) },
  chuuren: { fixedKans: 0, faces: ['1p', '1p', '1p', '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '9p', '9p'] },
  'chuuren-pure': { fixedKans: 0, faces: ['1p', '1p', '1p', '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '9p', '9p'] },
  suukantsu: { fixedKans: 4, groups: grouped(repeat('1p', 3), repeat('9p', 3), repeat('1m', 3), repeat('9s', 3), repeat('5z', 2)) },
  chiihou: { fixedKans: 0, faces: ['1m', '2m', '3m', '4m', '5m', '6m', '2p', '3p', '4p', '6s', '7s', '8s', '5z', '5z'] },
  tenhou: { fixedKans: 0, faces: ['1m', '2m', '3m', '4m', '5m', '6m', '2p', '3p', '4p', '6s', '7s', '8s', '5z', '5z'] },
};

export function buildFixture(specialId, requestedKans) {
  const fixture = FIXTURES[specialId];
  if (!fixture) return { tiles: [], kans: 0, fixed: true };
  const kans = fixture.fixedKans ?? Math.max(0, Math.min(4, requestedKans));
  const faces = fixture.faces
    ? [...fixture.faces]
    : fixture.groups.flatMap((group, index) => (
      group.canKan && index < kans ? [...group.faces, group.faces[0]] : group.faces
    ));
  return {
    kans,
    fixed: fixture.fixedKans != null,
    tiles: faces.map((face, index) => ({
      id: `hud-test-${specialId}-${kans}-${index}`,
      face,
    })),
  };
}

const STYLE_URL = new URL('../../../css/mahjong/hud-test.css', import.meta.url).href;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function createHudTest(host, effects, controller = null, stage = null) {
  await loadStyle(STYLE_URL);

  const panel = document.createElement('aside');
  panel.className = 'mj-hud-test is-folded';
  panel.innerHTML = `
    <button class="mj-hud-test__toggle" type="button" aria-expanded="false">动画测试</button>
    <div class="mj-hud-test__panel" hidden>
      <strong>人物行动动画</strong>
      <div class="mj-hud-test__actions">
        ${ACTIONS.map(action => `<button type="button" data-action="${action}">${action}</button>`).join('')}
      </div>
      <strong class="mj-hud-test__section">测试座位／人物</strong>
      <div class="mj-hud-test__seats">
        ${['自家', '右家', '对家', '左家'].map((label, seat) => (
          `<button type="button" data-seat="${seat}" class="${seat === 0 ? 'is-selected' : ''}">${label}</button>`
        )).join('')}
      </div>
      <strong class="mj-hud-test__section">实体牌情况</strong>
      <div class="mj-hud-test__kans">
        ${KAN_CASES.map(([count, label]) => (
          `<button type="button" data-kans="${count}" class="${count === '0' ? 'is-selected' : ''}">${label}</button>`
        )).join('')}
      </div>
      <strong class="mj-hud-test__section">特殊牌型动画</strong>
      <div class="mj-hud-test__specials">
        ${SPECIALS.map(([id, label]) => `<button type="button" data-special="${id}">${label}</button>`).join('')}
      </div>
      <strong class="mj-hud-test__section">结算面板</strong>
      <div class="mj-hud-test__actions">
        <button type="button" data-settlement-preview="1">5番结算预览</button>
        <button type="button" data-settlement-preview="long">18张极端预览</button>
        <button type="button" data-settlement-preview="kazoe">累计役满预览</button>
        <button type="button" data-settlement-preview="yakuman">役满预览</button>
        <button type="button" data-settlement-preview="doubleYakuman">两倍役满预览</button>
      </div>
      <strong class="mj-hud-test__section">完整流程预设</strong>
      <div class="mj-hud-test__actions">
        ${Object.entries(FLOW_PRESETS).map(([id, preset]) => (
          `<button type="button" data-flow-preset="${id}">${preset.label}</button>`
        )).join('')}
        <button type="button" data-draw-preview="1">流局：四家摊牌</button>
        <button type="button" data-score-roll="1">桌心分数滚动</button>
      </div>
      <button class="mj-hud-test__stop" type="button">停止演出</button>
      <small class="mj-hud-test__hint">复用正式动画运行时；不会创建第二个渲染器</small>
    </div>
  `;
  host.appendChild(panel);

  const toggle = panel.querySelector('.mj-hud-test__toggle');
  const body = panel.querySelector('.mj-hud-test__panel');
  const hint = panel.querySelector('.mj-hud-test__hint');
  let selectedSeat = 0;
  let selectedKans = 0;
  let settlementPreview = null;
  let riichiBackPreview = null;

  function svgEl(className, viewBox, inner) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    svg.innerHTML = inner;
    return svg;
  }

  function hideRiichiBackPreview() {
    riichiBackPreview?.remove();
    riichiBackPreview = null;
  }

  function showRiichiBackPreview() {
    hideRiichiBackPreview();
    const button = document.createElement('button');
    button.className = 'mj-chi-back mj-riichi-back-preview';
    button.type = 'button';
    button.setAttribute('aria-label', '返回');
    button.append(svgEl('', '0 0 24 24', BACK_ARROW));
    button.addEventListener('click', hideRiichiBackPreview, { once: true });
    host.appendChild(button);
    riichiBackPreview = button;
  }

  function closeSettlementPreview() {
    settlementPreview?.dispose();
    settlementPreview = null;
  }

  function showSettlementPreview(state = SETTLEMENT_PREVIEW_STATE, message = '已打开和牌结算预览；点「下一场」关闭') {
    closeSettlementPreview();
    const root = document.createElement('div');
    root.className = 'mj-live-hud';
    host.appendChild(root);
    const settlement = createSettlement(root, {
      next: closeSettlementPreview,
      playSettlementFan: (name, pack, han) => controller?.playSettlementFan?.(name, pack, han) ?? Promise.resolve(),
      playSfx: (key, salt) => controller?.playSfx?.(key, salt),
      animateScoreDeltas: (previewState) => stage?.board?.animateScoreDeltas?.(previewState, {
        scoresAreFinal: false,
      }),
    });
    settlement.update(state);
    settlementPreview = {
      dispose() {
        settlement.dispose();
        root.remove();
      },
    };
    hint.textContent = message;
  }

  function showWinTablePrelude(previewState, fallbackSeat = 0) {
    const state = controller?.getSnapshot?.();
    if (!state || !stage?.board?.update) return fallbackSeat;
    const winner = state.players.find(player => player.drawn || player.drawnVisible)?.id ?? fallbackSeat;
    const deltas = previewState.result?.deltas ?? [];
    const players = state.players.map(player => ({
      ...player,
      score: player.score + (Number(deltas[player.id]) || 0),
    }));
    stage.board.update({
      ...state,
      players,
      phase: 'hule',
      result: {
        ...previewState.result,
        winner,
        from: null,
      },
    });
    stage.requestRender?.();
    return winner;
  }

  function showDrawTablePreview() {
    closeSettlementPreview();
    effects.stop();
    controller?.start?.();
    controller?.pauseAutomation?.();
    const state = controller?.getSnapshot?.();
    if (!state || !stage?.board?.update) {
      hint.textContent = '当前没有可用的流局测试环境';
      return;
    }
    const tenpai = [1, 2];
    const deltas = [-1500, 1500, 1500, -1500];
    const drawState = {
      ...state,
      players: state.players.map(player => ({
        ...player,
        score: player.score + (deltas[player.id] ?? 0),
      })),
      phase: 'pingju',
      result: {
        kind: 'draw',
        name: '荒牌平局',
        tenpai,
        deltas,
      },
    };
    stage.board.update(drawState);
    stage.requestRender?.();
    effects.playTestDraw?.({
      tenpaiSeats: tenpai,
      waitsBySeat: {
        1: ['2p', '5p'],
        2: ['1s', '4s', '7s'],
      },
      state: drawState,
    });
    hint.textContent = '已播放流局测试：只有右家、对家听牌并正面摊牌；自家和左家支付听牌料。';
  }

  function runScoreRollPreview() {
    const base = controller?.getSnapshot?.();
    if (!base || !stage?.board?.animateScoreDeltas) {
      hint.textContent = '当前没有可用的桌心分数测试环境';
      return;
    }
    const state = {
      ...base,
      result: {
        kind: 'win',
        winner: 3,
        from: null,
        deltas: [-2000, -4000, -2000, 8000],
      },
    };
    void stage.board.animateScoreDeltas(state, { scoresAreFinal: false });
    hint.textContent = '已播放桌心分数滚动：赢家绿色，失分红色，低对比度配色';
  }

  async function runFlowPreset(id) {
    const preset = FLOW_PRESETS[id] ?? FLOW_PRESETS['5han'];
    const preview = SETTLEMENT_PREVIEWS[preset.settlement] ?? SETTLEMENT_PREVIEWS['1'];
    closeSettlementPreview();
    effects.stop();
    controller?.start?.();
    controller?.pauseAutomation?.();
    const winner = showWinTablePrelude(preview.state, preset.seat ?? selectedSeat);
    hint.textContent = `正在播放${preset.label}：赢家推倒牌，随后其他家盖牌…`;

    let started = false;
    await wait(winCalloutDelay(true));
    if (!panel.isConnected) return;
    controller?.playActionVoice?.('tsumo', winner);
    started = effects.playTestAction('自摸', winner);
    await effects.whenIdle();
    const waitBeforeYakuman = Math.max(0, winEffectDelay(true) - winCalloutDelay(true) - 1440);
    if (waitBeforeYakuman) await wait(waitBeforeYakuman);
    if (!panel.isConnected) return;

    if (preset.type === 'effect') {
      const fixture = buildFixture(preset.specialId, selectedKans);
      started = effects.playTestEffect(preset.effectId, {
        ...preset.options,
        seat: winner,
        tiles: fixture.tiles,
      });
    }

    if (!started) {
      hint.textContent = `${preset.label}无法启动，已直接打开结算面板`;
      showSettlementPreview(preview.state, preview.hint);
      return;
    }

    try {
      await effects.whenIdle();
    } catch (error) {
      console.error(error);
    }
    if (!panel.isConnected) return;
    showSettlementPreview(
      preview.state,
      `${preset.label}已进入结算面板；此流程模拟正式接入的“前置演出→结算”时序`,
    );
  }

  const onToggle = () => {
    const open = body.hidden;
    body.hidden = !open;
    panel.classList.toggle('is-folded', !open);
    toggle.setAttribute('aria-expanded', String(open));
  };

  const onClick = (event) => {
    const seatButton = event.target.closest('[data-seat]');
    if (seatButton) {
      selectedSeat = Number(seatButton.dataset.seat);
      panel.querySelectorAll('[data-seat]').forEach(button => {
        button.classList.toggle('is-selected', button === seatButton);
      });
      hint.textContent = `当前测试：${seatButton.textContent}`;
      return;
    }

    const kanButton = event.target.closest('[data-kans]');
    if (kanButton) {
      selectedKans = Number(kanButton.dataset.kans);
      panel.querySelectorAll('[data-kans]').forEach(button => {
        button.classList.toggle('is-selected', button === kanButton);
      });
      hint.textContent = `当前实体牌情况：${kanButton.textContent}`;
      return;
    }

    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action) {
      closeSettlementPreview();
      if (action === '立直') showRiichiBackPreview();
      else hideRiichiBackPreview();
      effects.playTestAction(action, selectedSeat);
      return;
    }

    const settlementButton = event.target.closest('[data-settlement-preview]');
    if (settlementButton) {
      effects.stop();
      const preview = SETTLEMENT_PREVIEWS[settlementButton.dataset.settlementPreview] ?? SETTLEMENT_PREVIEWS['1'];
      showSettlementPreview(preview.state, preview.hint);
      return;
    }

    const flowId = event.target.closest('[data-flow-preset]')?.dataset.flowPreset;
    if (flowId) {
      void runFlowPreset(flowId);
      return;
    }

    if (event.target.closest('[data-draw-preview]')) {
      showDrawTablePreview();
      return;
    }

    if (event.target.closest('[data-score-roll]')) {
      runScoreRollPreview();
      return;
    }

    const specialId = event.target.closest('[data-special]')?.dataset.special;
    if (!specialId) return;
    const special = SPECIALS.find(([id]) => id === specialId);
    if (!special) return;
    const [, , effectId, options] = special;
    const fixture = buildFixture(specialId, selectedKans);
    const playback = effects.playTestEffect(effectId, {
      ...options,
      seat: selectedSeat,
      tiles: fixture.tiles,
    });
    if (!playback) hint.textContent = '当前座位没有可用于飞天的实体手牌';
    else if (fixture.fixed) hint.textContent = `${special[1]}固定为${fixture.tiles.length}张实体牌`;
    else hint.textContent = `${special[1]}：${fixture.kans}杠，共${fixture.tiles.length}张实体牌`;
  };

  const onStop = () => {
    closeSettlementPreview();
    effects.stop();
  };
  toggle.addEventListener('click', onToggle);
  body.addEventListener('click', onClick);
  panel.querySelector('.mj-hud-test__stop').addEventListener('click', onStop);

  // 浏览器截图回归入口，仅hudTest模块加载后可用。例如：
  // ?game=mahjong&hudTest=1&effectTest=chinroutou&kans=0
  const params = new URLSearchParams(location.search);
  const autoId = params.get('effectTest');
  const autoFlow = params.get('flowTest');
  if (autoId) {
    const special = SPECIALS.find(([id]) => id === autoId);
    if (special) {
      selectedKans = Math.max(0, Math.min(4, Number(params.get('kans')) || 0));
      const [, , effectId, options] = special;
      const fixture = buildFixture(autoId, selectedKans);
      setTimeout(() => {
        controller?.start();
      }, 0);
      // 等开局状态和实体手牌同步到live-board后再执行真实飞牌前奏。
      setTimeout(() => {
        effects.playTestEffect(effectId, { ...options, seat: selectedSeat, tiles: fixture.tiles });
      }, 800);
    }
  }
  if (autoFlow) {
    setTimeout(() => void runFlowPreset(autoFlow), 300);
  }

  return {
    panel,
    dispose() {
      closeSettlementPreview();
      hideRiichiBackPreview();

      effects.stop();
      toggle.removeEventListener('click', onToggle);
      body.removeEventListener('click', onClick);
      panel.querySelector('.mj-hud-test__stop')?.removeEventListener('click', onStop);
      panel.remove();
    },
  };
}

function loadStyle(href) {
  const existing = [...document.styleSheets].some(sheet => sheet.href === href);
  if (existing) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.addEventListener('load', resolve, { once: true });
    link.addEventListener('error', () => reject(new Error(`动画测试面板样式加载失败：${href}`)), {
      once: true,
    });
    document.head.appendChild(link);
  });
}
