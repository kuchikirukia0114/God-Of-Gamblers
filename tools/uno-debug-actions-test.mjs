import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createGame } from '../js/uno/rules.mjs';
import { createUnoDebugActions } from '../js/uno/debug-actions.mjs';

let state = createGame(), busy = false, tableReady = true, updates = 0, roulette = 0, swaps = 0;
const debug = createUnoDebugActions({
  getContext: () => ({ state, gameMode: state.mode, busy, tableReady }),
  update: async () => { updates++; busy = false; },
  startNewGame: async mode => { state = createGame({ mode }); debug.reset(); },
  refreshControls() {},
  beginUpdate() { busy = true; },
  openRoulettePreview() { roulette++; },
  openSwapPreview() { swaps++; },
});
await debug.actions.addCards();
assert.equal(state.hands[0].length, 12);
busy = true;
const pendingAdd = debug.actions.addCards();
await Promise.resolve();
assert.equal(state.hands[0].length, 12, 'Wait for animations before adding');
busy = false;
await pendingAdd;
assert.equal(state.hands[0].length, 17);
await debug.actions.addOpponentCards(3);
assert.deepEqual(state.hands.map(hand => hand.length), [17, 12, 12, 12]);
await debug.actions.setMode('nomercy');
assert.equal(state.mode, 'nomercy');
await debug.actions.addOpponentCards();
assert.deepEqual(state.hands.map(hand => hand.length), [7, 12, 7, 7]);
// A real rules transition queues the burst; the UI update consumes/animates it.
await debug.actions.triggerBurst(1);
assert(state.eliminated[1]);
assert.equal(state.hands[1].length, 0);
assert.equal(state.burstQueue[0].cards.length, 25);
assert.equal(state.mode, 'nomercy');
await debug.actions.setMode('standard');
await debug.actions.triggerBurst(2);
assert(state.eliminated[2]);
assert.equal(state.mode, 'standard', 'Preview must restore the actual game mode');
state.eliminated.fill(true);
await debug.actions.triggerBurst(1);
assert.equal(state.mode, 'nomercy', 'All eliminated must restart against a fresh state');
assert(state.eliminated[1]);
const before = updates;
busy = true;
await debug.actions.triggerBurst(0);
busy = false; tableReady = false;
await debug.actions.triggerBurst(0);
assert.equal(updates, before, 'Burst must respect busy/readiness guards');
tableReady = true;
state.winner = 0;
const count = state.hands[0].length;
await debug.actions.addCards();
assert.equal(state.hands[0].length, count, 'Do not add cards to a finished game');
debug.actions.openRoulettePreview();
debug.actions.openSwapPreview();
assert.equal(roulette, 1); assert.equal(swaps, 1);

for (const path of ['../uno.html', '../js/uno/app.js', '../js/uno/uno.css']) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  assert(!/temp-debug-bar|debug-pass|debug-win|forcePassPreview|testOpponent/.test(source), `${path}: temporary debug UI remains`);
}
const unoHtml = await readFile(new URL('../uno.html', import.meta.url), 'utf8');
assert(!/mercy-toggle|mercy-label/.test(unoHtml), 'uno.html: mode button must live in settings, not top toolbar');
const generalSettingsSource = await readFile(new URL('../js/settings/sections/general-settings.js', import.meta.url), 'utf8');
assert(/data-uno-mode-toggle/.test(generalSettingsSource) && /jelly-mercy/.test(generalSettingsSource), 'general-settings.js: UNO mode jelly button missing');
console.log('PASS: debug actions, fresh-state/reset, burst guards, mode restoration and temporary UI removal');
