/** 有唯一物理身份的牌山。只在规则适配层使用，不向AI暴露牌序。 */
import { buildTileSet, createRng, shuffleInPlace } from './wall.js';
import { codeOf } from './notation.js';

export class PhysicalWall {
  constructor(rule, seed, handId, dealer) {
    this.rule = rule;
    const rng = createRng(seed);
    this.dice = [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
    const total = this.dice[0] + this.dice[1];
    const breakSeat = (dealer + total - 1) % 4;
    const start = (breakSeat * 34 + total * 2) % 136;
    this.tiles = shuffleInPlace(
      buildTileSet().map((face, i) => ({ id: `${handId}:${i}`, face })),
      rng,
    );
    // 从开门处顺序摸，上层先取。每张牌的槽位固定，取走后不补成整排。
    this.tiles.forEach((tile, index) => {
      tile.slot = (start + 135 - index) % 136;
    });
    this.drawn = [];
    this.indicators = [this.tiles[4]];
    this.ura = [this.tiles[9]];
    this.pendingKan = false;
    this.closed = false;
  }
  get paishu() {
    return this.tiles.length - 14;
  }
  get baopai() {
    return this.indicators.map((t) => codeOf(t.face));
  }
  get fubaopai() {
    return this.closed && this.rule['裏ドラあり'] ? this.ura.map((t) => codeOf(t.face)) : null;
  }
  zimo() {
    if (this.closed || this.pendingKan || this.paishu <= 0) throw new Error('不能从活牌山摸牌');
    const tile = this.tiles.pop();
    this.drawn.push(tile);
    return codeOf(tile.face);
  }
  gangzimo() {
    if (this.closed || this.pendingKan || this.paishu <= 0 || this.indicators.length >= 5)
      throw new Error('不能岭上摸牌');
    // 王牌数组头部按物理槽位是“下层、上层”成对排列；岭上牌应先取同一幢的上层。
    // 如果直接 shift() 先取下层，就会在3D牌山里留下没有支撑的上层牌。
    const first = this.tiles[0], second = this.tiles[1];
    const drawIndex = first && second
      && first.slot % 2 === 1
      && second.slot === first.slot - 1
      ? 1
      : 0;
    const [tile] = this.tiles.splice(drawIndex, 1);
    this.drawn.push(tile);
    this.pendingKan = true;
    return codeOf(tile.face);
  }
  kaigang() {
    if (!this.pendingKan || this.closed) throw new Error('没有待翻杠宝牌');
    this.indicators.push(this.tiles[4]);
    this.ura.push(this.tiles[9]);
    this.pendingKan = false;
    return this;
  }
  close() {
    this.closed = true;
    return this;
  }
  takeDrawn() {
    return this.drawn.splice(0);
  }
  visibleSlots() {
    return this.tiles.map((tile) => ({
      slot: tile.slot,
      face: this.indicators.includes(tile) ? tile.face : null,
    }));
  }
}
