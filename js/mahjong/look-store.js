import { LIGHT_MODES } from './layout.js';

export const LOOK_STORE_KEY = 'mahjong-look-v6';

/** 读取有效的场景偏好，忽略已删除或固定的外观项。 */
export function loadSavedLook() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOOK_STORE_KEY) ?? '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    for (const key of ['mat', 'matColor', 'tileBack', 'floor', 'wall', 'trim']) delete saved[key];
    if (!['wood-008', 'wood-026'].includes(saved.wood)) delete saved.wood;
    if (!['table', 'overhead', 'corner', 'room'].includes(saved.view)) delete saved.view;
    saved.lightMode = { day: 'daylight', night: 'lamp' }[saved.lightMode] || saved.lightMode;
    if (!LIGHT_MODES[saved.lightMode]) delete saved.lightMode;
    if (!['ninomaru-teien', 'off'].includes(saved.sky)) delete saved.sky;
    return saved;
  } catch {
    return {};
  }
}
