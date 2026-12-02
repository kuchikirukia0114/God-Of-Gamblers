import { createStrangerRoom } from '../rooms/stranger-room.js';

// The environment-preview page owns its UI and legacy diagnostics contract.
export async function createStrangerPreview(sceneId) {
  if (sceneId !== 'stranger-props') throw new Error(`Unknown room: ${sceneId}`);
  document.title = '怪奇物语 · 陈设版';
  const credit = document.querySelector('#credit');
  if (credit) credit.textContent = '怪奇物语房间 · 用户提供素材（作者与授权待补充）';
  const room = await createStrangerRoom({
    mount: document.body,
    qualityInput: document.querySelector('#quality'),
    exposureInput: document.querySelector('#exposure'),
    viewButtons: [...document.querySelectorAll('[data-view]')],
  });
  const status = document.querySelector('#status');
  if (status) status.textContent = '陈设版环境预览，未接对局 · 左键旋转 / 右键平移 / 滚轮缩放';
  window.__doudizhuPreview = room;
  window.__doudizhuReady = true;
  return room;
}
