/**
 * 3D 筹码适配层。
 *
 * 面额拆分、堆叠和动画接口保持不变，底层改由 Three.js 圆柱几何体、
 * 原版程序化正面/侧面贴图和 PBR 材质负责呈现。
 */

export const DENOMS = [1000, 500, 100, 25, 5, 1];
export const CHIP_SIZE = 46;
export const STACK_STEP = 5;

export function createChipLayer(table) {
  if (!table?.stage?.chips) throw new Error('3D 筹码舞台尚未就绪');
  return table.stage.chips;
}
