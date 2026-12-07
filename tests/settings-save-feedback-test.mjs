import assert from 'node:assert/strict';
import { test } from 'node:test';
import { showSaveFeedback } from '../js/settings/save-feedback.mjs';

function makeButton(textContent = '保存') {
  const classes = new Set();
  return {
    textContent,
    isConnected: true,
    classList: {
      toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
    },
  };
}

test('successful feedback restarts on repeat saves and restores the original label', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const button = makeButton('保存方案');
  showSaveFeedback(button, true);
  assert.equal(button.textContent, '已保存');
  assert.equal(button.classList.contains('is-saved'), true);
  t.mock.timers.tick(1200);
  showSaveFeedback(button, true);
  t.mock.timers.tick(1200);
  assert.equal(button.textContent, '已保存');
  t.mock.timers.tick(400);
  assert.equal(button.textContent, '保存方案');
  assert.equal(button.classList.contains('is-saved'), false);
});

test('failure replaces earlier success without leaving the green state', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const button = makeButton();
  showSaveFeedback(button, true);
  showSaveFeedback(button, false);
  assert.equal(button.textContent, '保存失败');
  assert.equal(button.classList.contains('is-saved'), false);
  t.mock.timers.tick(1600);
  assert.equal(button.textContent, '保存');
});

test('feedback ignores a disconnected button after repaint', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const oldButton = makeButton();
  oldButton.isConnected = false;
  const currentButton = makeButton();
  showSaveFeedback(oldButton, true);
  showSaveFeedback(currentButton, true);
  assert.equal(oldButton.textContent, '保存');
  assert.equal(currentButton.textContent, '已保存');
});
