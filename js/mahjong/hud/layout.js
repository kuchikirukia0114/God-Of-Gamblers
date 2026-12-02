/**
 * HUD屏幕锚点统一入口。3D实体布局仍在mahjong/layout.js。
 *
 * 原来还有 players（四家资料卡的四个锚点），头像改成桌上实体牌后已删除；
 * 头像牌的位置是世界坐标，由 mahjong/layout.js 的 SEAT_PLATE 定。
 */
export const HUD_LAYOUT = {
  /* 右边缘锚定：跳過永远贴在这条线上，按钮增多向左生长 */
  actions: { right: '33%', bottom: '10%' },
};
export function place(node, position) {
  Object.assign(node.style, position);
}
