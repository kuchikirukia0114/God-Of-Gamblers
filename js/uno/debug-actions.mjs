import { checkMercyBurst, MERCY_BURST_LIMIT } from './rules.mjs';

// Test operations deliberately bypass deck conservation. Never call from gameplay UI.
// Read live context on each operation so restarting cannot retain an old state object.
export function createUnoDebugActions({
  getContext, update, startNewGame, refreshControls, beginUpdate,
  openRoulettePreview, openSwapPreview,
}) {
  let opponent = 1, burstSeat = 1;
  async function waitForIdle() {
    while (getContext().busy) await new Promise(resolve => setTimeout(resolve, 20));
  }
  async function addCardsOnce(toOpponent = false) {
    const { state, busy } = getContext();
    if (busy || state.winner !== null) return;
    const sample = state.hands[0].slice();
    if (!sample.length) return;
    if (toOpponent) {
      const target = state.hands[opponent];
      for (let i = 0; i < 5; i++) {
        const source = sample[(target.length + i) % sample.length];
        target.push({ ...source, id: `test-opponent-${opponent}-${Date.now()}-${i}` });
      }
      opponent = opponent === 3 ? 1 : opponent + 1;
    } else {
      state.hands[0].push(...Array.from({ length: 5 }, (_, i) => ({
        ...sample[i % sample.length], id: `test-${Date.now()}-${i}`,
      })));
    }
    await update();
  }
  async function addBatches(n, toOpponent) {
    for (let i = 0; i < n; i++) {
      await waitForIdle();
      await addCardsOnce(toOpponent);
    }
  }
  async function triggerBurst(targetSeat = burstSeat) {
    let context = getContext();
    if (!context.tableReady || context.busy) return;
    if (context.state.winner !== null) {
      context.state.winner = null;
      refreshControls();
    }
    if (context.state.eliminated?.every(Boolean)) {
      await startNewGame('nomercy');
      context = getContext();
    }
    const { state, gameMode } = context;
    let seat = targetSeat;
    for (let i = 0; i < 4; i++) {
      if (!state.eliminated?.[seat]) break;
      seat = (seat + 1) % 4;
    }
    burstSeat = (seat + 1) % 4;
    beginUpdate();
    const sample = state.hands[0].length ? state.hands[0] : state.discard;
    while (state.hands[seat].length < MERCY_BURST_LIMIT) {
      const index = state.hands[seat].length;
      const source = sample[index % sample.length] ?? { color: 'red', value: String(index % 10) };
      state.hands[seat].push({
        ...source, id: `burst-demo-${seat}-${Date.now()}-${index}`, mercy: gameMode === 'nomercy',
      });
    }
    const previousMode = state.mode;
    try {
      state.mode = 'nomercy';
      checkMercyBurst(state);
    } finally {
      state.mode = previousMode;
    }
    await update();
  }
  return {
    reset() { opponent = 1; },
    actions: {
      async setMode(mode) { await waitForIdle(); await startNewGame(mode); },
      triggerBurst,
      openRoulettePreview,
      openSwapPreview,
      addCards: (n = 1) => addBatches(n, false),
      addOpponentCards: (n = 1) => addBatches(n, true),
    },
  };
}
