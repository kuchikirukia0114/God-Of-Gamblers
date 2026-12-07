const feedbackByButton = new WeakMap();

export function showSaveFeedback(button, saved, duration = 1600) {
  if (!button?.isConnected) return;
  const active = feedbackByButton.get(button);
  if (active) clearTimeout(active.timer);
  const originalText = active?.originalText ?? button.textContent;
  button.textContent = saved ? '已保存' : '保存失败';
  button.classList.toggle('is-saved', Boolean(saved));
  const timer = setTimeout(() => {
    button.textContent = originalText;
    button.classList.remove('is-saved');
    feedbackByButton.delete(button);
  }, duration);
  feedbackByButton.set(button, { originalText, timer });
}
