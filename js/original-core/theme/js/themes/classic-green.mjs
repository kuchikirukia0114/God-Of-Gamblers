/**
 * 主题：classic-green（经典墨绿）
 *
 * 基调：90 年代港片木装修包厢，低垂吊灯只照亮桌面。
 * 铁律：不用纯黑 #000 / 纯白 #fff / 高饱和荧光色。
 */

export default {
  id: 'classic-green',
  name: '经典墨绿',

  color: {
    /* 环境 */
    void: '#0d0b09',
    lamp: '#ffd9a0',

    /* 桌面 */
    felt: '#1f5138',
    feltDark: '#123323',
    feltLight: '#2e6f4d',

    /* 木与金属 */
    wood: '#5a3a24',
    woodLight: '#8a5c38',
    brass: '#b98d4e',

    /* 牌 */
    card: '#f2ece0',
    suitRed: '#a8281f',
    suitBlack: '#1c1a17',

    /* 文字 */
    text: '#e6dcc8',
    textDim: '#8a8272',
    accent: '#c8722e',
  },

  /* three.js 灯光参数 */
  light: {
    lampColor: '#ffd9a0',
    lampIntensity: 3.2,
    lampHeight: 2.1,
    ambientColor: '#3a2f24',
    ambientIntensity: 0.35,
    shadowSoftness: 4,
  },

  /* 材质选择：对应 assets/textures/ 下的目录名 */
  material: {
    felt: 'felt',
    wood: 'wood',
    floor: 'floor',
    carpet: 'carpet',
    panel: 'panel',
    wallpaper: 'wallpaper',
  },

  /* 牌面主题：ornate（华丽）/ classic（经典）*/
  cards: {
    face: 'ornate',
    back: 'red',
  },

  /* 地毯调色：null = 保持原色 */
  tint: {
    carpet: null,
  },
};
