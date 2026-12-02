/**
 * UNO 的座位名与头像统一从「设置 → Agent配置 → UNO · 角色」读取。
 *
 * 0 号位固定是玩家自己，名字走通用设置里的玩家名称；1~3 号位对应
 * `settings.unoAgents` 里 seat=1/2/3 的角色，头像则是该角色的 1:1 裁剪图。
 * 头像可以是裁剪后的 data URL，也可以是 `hermione` 这种短名（映射到
 * assets/profiles/*.webp），对局内的 3D 立绘与大喊 UNO 的播报图共用同一张。
 */

import { settingsStore } from '../settings/settings-store.js';

const PROFILE_DIR = './assets/profiles/';

/** 角色未配置头像时按座位回落的默认立绘，保持旧版观感 */
const FALLBACK_PORTRAITS = ['harry', 'hermione', 'ron', 'draco'];

export function getUnoSeatAgent(seat) {
  const settings = settingsStore.get();
  return (settings.unoAgents || []).find((item) => !item.isDefault && String(item.seat) === String(seat)) || null;
}

export function getUnoSeatName(seat) {
  const settings = settingsStore.get();
  if (Number(seat) === 0) return settings.userProfile?.name?.trim() || '玩家';
  const agent = getUnoSeatAgent(seat);
  return agent?.name?.trim() || `玩家 ${seat}`;
}

function isAssetPath(value) {
  return value.startsWith('data:')
    || value.startsWith('http://')
    || value.startsWith('https://')
    || value.startsWith('./')
    || value.startsWith('../')
    || value.includes('/');
}

/**
 * 座位头像地址。空配置或图片加载失败时由调用方回落到 FALLBACK_PORTRAITS。
 * @param {number|string} seat 0 = 自己，1~3 = 对手
 */
export function getUnoSeatAvatar(seat) {
  const index = Number(seat);
  const agent = getUnoSeatAgent(index);
  const value = String(agent?.avatar || '').trim();
  if (value) return isAssetPath(value) ? value : `${PROFILE_DIR}${value}.webp`;
  const fallback = FALLBACK_PORTRAITS[index] || FALLBACK_PORTRAITS[0];
  return `${PROFILE_DIR}${fallback}.webp`;
}

/** 角色头像加载失败时的兜底地址 */
export function getUnoSeatFallbackAvatar(seat) {
  const index = Number(seat);
  const fallback = FALLBACK_PORTRAITS[index] || FALLBACK_PORTRAITS[0];
  return `${PROFILE_DIR}${fallback}.webp`;
}

export function escapeCueText(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
