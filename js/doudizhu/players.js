import { settingsStore } from '../settings/settings-store.js';

const PORTRAITS = ['harry', 'hermione', 'ron'];
const PROFILE_DIR = './assets/profiles/';

export function getDoudizhuSeatAgent(seat) {
  return settingsStore.get().doudizhuAgents.find((agent) =>
    !agent.isDefault && agent.seat === String(seat)) ?? null;
}

export function getDoudizhuSeatName(seat) {
  if (Number(seat) === 0) return settingsStore.get().userProfile?.name?.trim() || '玩家';
  return getDoudizhuSeatAgent(seat)?.name?.trim() || `玩家 ${seat}`;
}

export function getDoudizhuSeatFallbackAvatar(seat) {
  return `${PROFILE_DIR}${PORTRAITS[Number(seat)] || PORTRAITS[0]}.webp`;
}

export function getDoudizhuSeatAvatar(seat) {
  const avatar = getDoudizhuSeatAgent(seat)?.avatar?.trim();
  if (!avatar) return getDoudizhuSeatFallbackAvatar(seat);
  return avatar.startsWith('data:') || avatar.includes('/') ? avatar : `${PROFILE_DIR}${avatar}.webp`;
}
