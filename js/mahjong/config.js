/**
 * 麻将固定配置：人物、皮肤与语音绑定身份，不随座风变化。
 *
 * 外观面板可为四个座位分别选择角色与皮肤。选择写入 localStorage，刷新后由这里同步生成 PARTICIPANTS。
 * 配图优先走 images/skins/<skin>/；外层 images/head/avatar/full 只作为旧导入兼容副本。
 */
const CHARACTER_ROOT = './assets/mahjong/characters/';
export const CHARACTER_SELECTION_STORE_KEY = 'mahjong-character-selection-v1';

export const CHARACTER_SKIN_LABELS = Object.freeze({
  default: '默认',
  bond: '羁绊',
  collab: '联动',
  'floral-dance': '花之舞',
  'showdown-of-light-and-shadow': '光影对决',
  "all-the-world's-a-table": '天地皆牌桌',
});

export const CHARACTER_OPTIONS = Object.freeze([
  { id: 'akagi', name: '赤木', work: '斗牌传说', skins: ['default', 'bond', 'collab', 'showdown-of-light-and-shadow'] },
  { id: 'gintoki', name: '坂田银时', work: '银魂', skins: ['default', 'bond', "all-the-world's-a-table"] },
  { id: 'katsura', name: '桂小太郎', work: '银魂', skins: ['default', 'bond', "all-the-world's-a-table"] },
  { id: 'kirari', name: '桃喰绮罗莉', work: '狂赌之渊', skins: ['default', 'bond', 'collab', 'floral-dance'] },
  { id: 'mary', name: '早乙女芽亚里', work: '狂赌之渊', skins: ['default', 'bond', 'collab', 'floral-dance'] },
  { id: 'midari', name: '生志摩妄', work: '狂赌之渊', skins: ['default', 'bond', 'collab', 'floral-dance'] },
  { id: 'sakamoto', name: '坂本辰马', work: '银魂', skins: ['default', 'bond', "all-the-world's-a-table"] },
  { id: 'takasugi', name: '高杉晋助', work: '银魂', skins: ['default', 'bond', "all-the-world's-a-table"] },
  { id: 'washizu', name: '鹫巢岩', work: '斗牌传说', skins: ['default', 'bond', 'collab', 'showdown-of-light-and-shadow'] },
  { id: 'yumeko', name: '蛇喰梦子', work: '狂赌之渊', skins: ['default', 'bond', 'collab', 'floral-dance'] },
]);

export const DEFAULT_CHARACTER_SELECTION = Object.freeze([
  'gintoki',
  'katsura',
  'sakamoto',
  'takasugi',
]);

export const DEFAULT_SKIN_SELECTION = Object.freeze(['default', 'default', 'default', 'default']);

const CHARACTER_BY_ID = new Map(CHARACTER_OPTIONS.map((c) => [c.id, c]));


export function skinsForCharacter(characterId) {
  return CHARACTER_BY_ID.get(characterId)?.skins ?? ['default'];
}

export function skinLabel(skinId) {
  return CHARACTER_SKIN_LABELS[skinId] ?? skinId;
}

function normalizeSeat(entry, seat) {
  const fallbackId = DEFAULT_CHARACTER_SELECTION[seat] ?? DEFAULT_CHARACTER_SELECTION[0];
  const rawId = typeof entry === 'string' ? entry : (entry?.id ?? entry?.character);
  const id = CHARACTER_BY_ID.has(rawId) ? rawId : fallbackId;
  const skins = skinsForCharacter(id);
  const rawSkin = typeof entry === 'string' ? DEFAULT_SKIN_SELECTION[seat] : entry?.skin;
  const customSkin = entry && typeof entry === 'object' && entry.customSkin && typeof entry.customSkin === 'object'
    ? entry.customSkin
    : null;
  const skin = customSkin ? String(rawSkin || customSkin.id || 'default') : (skins.includes(rawSkin) ? rawSkin : 'default');
  return {
    id,
    skin,
    name: typeof entry === 'object' && entry?.name ? String(entry.name).trim() : '',
    customAvatar: typeof entry === 'object' && entry?.customAvatar ? String(entry.customAvatar) : '',
    customSkin,
  };
}

export function loadCharacterSelection() {
  try {
    const raw = globalThis.localStorage?.getItem(CHARACTER_SELECTION_STORE_KEY);
    if (!raw) return DEFAULT_CHARACTER_SELECTION.map((id, seat) => ({ id, skin: DEFAULT_SKIN_SELECTION[seat] }));
    const parsed = JSON.parse(raw);
    const seats = Array.isArray(parsed) ? parsed : parsed?.seats;
    if (!Array.isArray(seats)) return DEFAULT_CHARACTER_SELECTION.map((id, seat) => ({ id, skin: DEFAULT_SKIN_SELECTION[seat] }));
    return DEFAULT_CHARACTER_SELECTION.map((_, seat) => normalizeSeat(seats[seat], seat));
  } catch {
    return DEFAULT_CHARACTER_SELECTION.map((id, seat) => ({ id, skin: DEFAULT_SKIN_SELECTION[seat] }));
  }
}

export function saveCharacterSelection(seats) {
  const normalized = DEFAULT_CHARACTER_SELECTION.map((_, seat) => normalizeSeat(seats?.[seat], seat));
  globalThis.localStorage?.setItem(
    CHARACTER_SELECTION_STORE_KEY,
    JSON.stringify({ version: 2, seats: normalized }),
  );
  return normalized;
}

const characterAsset = (id, path) => `${CHARACTER_ROOT}${id}/${path}`;
const characterSkinAsset = (id, skin, file) => characterAsset(id, `images/skins/${skin}/${file}`);
// 新版10人语音包从 素材/角色/voice_xxx/ 搬运后，在 assets 内重新分类：
// voice/actions、voice/yaku、voice/gameend、voice/misc。
const characterVoice = (id) => ({
  kind: 'character',
  root: `../characters/${id}/`,
  actions: {
    chi: 'voice/actions/action - chii.mp3',
    kan: 'voice/actions/action - kan.mp3',
    pon: 'voice/actions/action - pon.mp3',
    riichi: 'voice/actions/action - riichi.mp3',
    'double-riichi': 'voice/actions/action - double riichi.mp3',
    ron: 'voice/actions/action - ron.mp3',
    tsumo: 'voice/actions/action - tsumo.mp3',
  },
  yakuDir: 'voice/yaku',
  gameEndDir: 'voice/gameend',
  miscDir: 'voice/misc',
  actionDir: 'voice/actions',
});

export const CHARACTER_SELECTION = Object.freeze(loadCharacterSelection());

function participantFromCharacter(selection, seat) {
  const normalized = normalizeSeat(selection, seat);
  const character = CHARACTER_BY_ID.get(normalized.id) ?? CHARACTER_BY_ID.get(DEFAULT_CHARACTER_SELECTION[seat]);
  const id = character?.id ?? DEFAULT_CHARACTER_SELECTION[seat];
  const customSkin = normalized.customSkin;
  const builtInSkin = skinsForCharacter(id).includes(normalized.skin) ? normalized.skin : 'default';
  const defaultBighead = characterSkinAsset(id, builtInSkin, 'bighead.png');
  const defaultFull = characterSkinAsset(id, builtInSkin, 'full.png');
  const defaultSmallhead = characterSkinAsset(id, builtInSkin, 'smallhead.png');
  return {
    id: seat,
    name: normalized.name || character?.name || id,
    character: id,
    skin: customSkin ? customSkin.id : builtInSkin,
    // bighead：动作播报/头像；smallhead：桌上头像牌；full：结算立绘。支持设置页创建的自定义皮肤方案。
    avatar: customSkin?.bighead || normalized.customAvatar || defaultBighead,
    fullBody: customSkin?.full || customSkin?.bighead || defaultFull,
    face: normalized.customAvatar || customSkin?.smallhead || customSkin?.bighead || defaultSmallhead,
    voice: characterVoice(id),
    human: seat === 0,
  };
}

export const PARTICIPANTS = Object.freeze(
  CHARACTER_SELECTION.map((selection, seat) => participantFromCharacter(selection, seat)),
);
export const RULE_OPTIONS = Object.freeze({
  場数: 2,
  最大同時和了数: 1,
  延長戦方式: 0,
  連荘方式: 2,
  オーラス止めあり: true,
  トビ終了あり: true,
  順位点: ['20.0', '10.0', '-10.0', '-20.0'],
});
// 必须长于跨区移动动画（360ms），否则下一次状态会在牌飞行途中改写目标。
// 留约140ms收尾，在保证完整路径的前提下进一步加快节奏。
export const AI_DELAY = 500;
/*
 * 和牌／流局后停留多久再自动进入下一局。
 *
 * 原来这一步由结算面板上的「下一局」按钮触发，面板删除后必须由 controller
 * 自己推进，否则对局会永久停在 hule/pingju，玩家没有任何出路。
 * 计时只在演出（人物播报、役满动画）结束后才开始，见 controller.schedule。
 */
export const SETTLE_DELAY = 2200;
