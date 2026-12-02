/**
 * 3D 扑克牌适配层。
 *
 * 游戏规则仍调用熟悉的 create/deal/moveTo/flip 接口，实际物件全部由
 * Three.js 舞台创建。这样玩法代码不需要知道 Mesh、材质或世界坐标。
 */

export const CARD_W = 96;
export const CARD_H = CARD_W * (627 / 448);

export function createCardLayer(table) {
  if (!table?.stage?.cards) throw new Error('3D 扑克牌舞台尚未就绪');
  return table.stage.cards;
}
