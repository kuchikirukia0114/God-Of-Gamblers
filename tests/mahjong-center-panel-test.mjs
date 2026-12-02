import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CENTER_PANEL, TABLE, BOARD, TILE } from '../js/mahjong/layout.js';
import {
  windGlyph, windowLines, seatToWorld, canvasRotation, scorePlacements, windPlacements,
} from '../js/mahjong/view3d/center-text.js';
import {
  CHASSIS_OUTLINE, FRAME_SEGMENTS, WIND_OUTLINE, PANEL_INK, rotateOutline,
} from '../js/mahjong/view3d/center-art.js';
import { createWindGlyphGeometry } from '../js/mahjong/view3d/center-winds.js';

const state = {
  phase: 'dapai', round: '东2局', remaining: 65, turn: 0,
  players: [
    { id: 0, wind: '东', score: 25000 },
    { id: 1, wind: '南', score: 28300 },
    { id: 2, wind: '西', score: 24000 },
    { id: 3, wind: '北', score: 22700 },
  ],
};
const near = (a, b) => Math.abs(a - b) < 1e-9;

function contains(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j];
    if ((a[1] > y) !== (b[1] > y)
      && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

test('显示窗：局数用日文汉字，余牌跟引擎，开局前不显示余0', () => {
  assert.deepEqual(windowLines(state), { line1: '東2局', line2: '余65' });
  assert.equal(windGlyph('南3局'), '南3局');
  assert.ok(!windowLines({ ...state, phase: 'ready', remaining: 0 }).line2.includes('0'));
});

test('四家点数：落在自家那一边、字朝自家转正', () => {
  const r = CENTER_PANEL.scoreRadius;
  const placed = scorePlacements(state, r);
  const expect = [[0, r], [r, 0], [0, -r], [-r, 0]];
  placed.forEach((p, i) => {
    assert.ok(near(p.x, expect[i][0]) && near(p.z, expect[i][1]), `seat ${i} 位置`);
    assert.equal(p.text, String(state.players[i].score));
  });
  assert.ok(near(canvasRotation(0), 0));
  assert.ok(near(Math.abs(canvasRotation(2)), Math.PI));
  assert.ok(near(canvasRotation(1), -Math.PI / 2));
  assert.ok(near(canvasRotation(3), Math.PI / 2));
});

test('风位牌：在各家左手边的角，只有场风标红，开局前谁都不亮', () => {
  const o = CENTER_PANEL.wind.offset;
  const winds = windPlacements(state, o);
  const expect = [[-o, o], [o, o], [o, -o], [-o, -o]];
  winds.forEach((w, i) => {
    assert.ok(near(w.x, expect[i][0]) && near(w.z, expect[i][1]), `seat ${i} 角位`);
  });
  assert.deepEqual(winds.map((w) => w.glyph), ['東', '南', '西', '北']);
  assert.deepEqual(winds.map((w) => w.active), [true, false, false, false]);
  assert.ok(windPlacements({ ...state, phase: 'ready' }, o).every((w) => !w.active));
  assert.ok(near(seatToWorld(1, 0, 1).x, 1));
});

test('红底跟场风而非行动者：换席不变，换场和轮庄跟随实际风字', () => {
  const selected = s => windPlacements(s, CENTER_PANEL.wind.offset)
    .filter(w => w.active).map(w => ({ seat: w.seat, glyph: w.glyph }));
  for (const turn of [0, 1, 2, 3]) {
    assert.deepEqual(selected({ ...state, turn }), [{ seat: 0, glyph: '東' }]);
  }
  for (const [i, round] of ['東3局', '南1局', '西2局', '北4局'].entries()) {
    assert.deepEqual(selected({ ...state, round, turn: (i + 2) % 4 }),
      [{ seat: i, glyph: '東南西北'[i] }]);
  }
  const rotated = { ...state, round: '东3局', turn: 1,
    players: state.players.map((p, i) => ({ ...p, wind: '南西北东'[i] })) };
  assert.deepEqual(selected(rotated), [{ seat: 3, glyph: '東' }]);
  assert.deepEqual(selected({ ...rotated, round: '南1局' }), [{ seat: 0, glyph: '南' }]);
  assert.deepEqual(selected({ ...state, round: '' }), []);
});

test('场风红底在和牌/流局结算时保留，不受 turn 清空影响', () => {
  for (const phase of ['hule', 'pingju', 'jieju']) {
    assert.deepEqual(windPlacements({ ...state, phase, turn: null }, 0).map(w => w.active),
      [true, false, false, false]);
  }
});

test('尺寸链：小显示窗、分数、折角框分离，外框不碰牌河', () => {
  const { half, windowHalf, windowFrame, scoreRadius, scoreFont, wind, window } = CENTER_PANEL;
  assert.ok(windowHalf + windowFrame < scoreRadius - half * scoreFont / 2, '点数不压窗框');
  assert.ok(scoreRadius + half * scoreFont / 2 < half * 0.68, '点数不压框条中央内沿');
  assert.ok(windowHalf / half <= 0.36, '不恢复旧版大显示窗');
  assert.ok(wind.offset + wind.size / 2 <= half + 1e-9, '风位牌不超出外框');
  assert.ok(window.wallDepth > window.cellDepth, '窗框护壁高于两块显示格');
  assert.ok(half < BOARD.pond.firstRowForward - TILE.height / 2, '外框与牌河首排留空');
  assert.ok(half < TABLE.mat.openingHalf);
  assert.ok(CENTER_PANEL.height >= CENTER_PANEL.thickness + window.wallDepth + CENTER_PANEL.faceLift);
  assert.ok(CENTER_PANEL.height < 0.006, '加厚底座和护壁仍是低矮桌心');
  for (const old of ['plateHalf', 'plateLift', 'rimWidth', 'bodyLift']) {
    assert.equal(old in CENTER_PANEL, false, `旧叠层参数 ${old} 已删除`);
  }
});

test('底座沿四角叶形连续包边；四段框条彼此独立且旋转对称', () => {
  assert.ok(CHASSIS_OUTLINE.length > 24, '底座圆弧不是旧版24点缺角');
  const turns = CHASSIS_OUTLINE.map((a, i, points) => {
    const b = points[(i + 1) % points.length], c = points[(i + 2) % points.length];
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-5, '相邻顶点不重复');
    assert.ok(a.every((v) => Math.abs(v) <= 1 + 1e-9), '底座在占位以内');
    return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  });
  assert.ok(turns.some((n) => n > 0) && turns.some((n) => n < 0), '不是凸八边形');
  assert.equal(FRAME_SEGMENTS.length, 4);
  FRAME_SEGMENTS.forEach((segment, i) => {
    const expected = rotateOutline(FRAME_SEGMENTS[0], i);
    segment.forEach((p, j) => p.forEach((v, k) => assert.ok(near(v, expected[j][k]))));
  });
});

test('参考配色：红底黑字场风牌，蓝底米灰字常规牌，行动框为饱和金黄', () => {
  assert.equal(PANEL_INK.activeGlyph, '#191923');
  assert.equal(PANEL_INK.active, '#bc3039');
  assert.equal(PANEL_INK.wind, '#232b42');
  assert.equal(PANEL_INK.windGlyph, '#8d929a');
  assert.equal(PANEL_INK.glowGold, '#ffd21a');
  assert.equal(PANEL_INK.railSide, '#706d76');
  assert.notEqual(PANEL_INK.windGlyph, PANEL_INK.activeGlyph);
});

test('叶形是两个对角圆、两个对角尖，不是普通圆角矩形', () => {
  for (const [x, y] of [[-0.9, -0.9], [0.9, 0.9]]) {
    assert.equal(contains(WIND_OUTLINE, x, y), false, '大圆角须明显收进');
    assert.equal(contains(WIND_OUTLINE, -x, y), true, '另两个角须保留叶尖');
  }
  assert.equal(contains(WIND_OUTLINE, 0, 0), true);
});

test('四处叶形外沿属于连续底座，内面凹下且实体字从槽底凸起', () => {
  const { half, wind } = CENTER_PANEL;
  assert.ok(wind.recess > 0 && wind.recess < CENTER_PANEL.thickness);
  assert.ok(wind.glyphDepth > wind.recess, '风字顶部略高于底座顶面');
  assert.ok(wind.glyphDepth > wind.glyphBevel * 2);
  for (let seat = 0; seat < 4; seat++) {
    for (const [x, y] of WIND_OUTLINE) {
      const p = seatToWorld(seat, -wind.offset + x * wind.size / 2, wind.offset + y * wind.size / 2);
      assert.ok(contains(CHASSIS_OUTLINE, p.x / half, p.z / half), `seat ${seat} 叶缘有承托`);
    }
    for (let step = 0; step <= 40; step++) {
      const p = seatToWorld(seat, -wind.offset * step / 40, wind.offset * step / 40);
      assert.ok(contains(CHASSIS_OUTLINE, p.x / half, p.z / half), `seat ${seat} 与底座不脱节`);
    }
  }
});

test('底座轮廓无自交，防止叶形角与盘身连接处出现裂片', () => {
  const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const p = CHASSIS_OUTLINE;
  for (let i = 0; i < p.length; i++) {
    for (let j = i + 2; j < p.length; j++) {
      if (i === 0 && j === p.length - 1) continue;
      const a = p[i], b = p[(i + 1) % p.length], c = p[j], d = p[(j + 1) % p.length];
      const intersect = cross(a, b, c) * cross(a, b, d) < -1e-12
        && cross(c, d, a) * cross(c, d, b) < -1e-12;
      assert.equal(intersect, false, `边 ${i} 与 ${j} 不相交`);
    }
  }
});

test('叶形宽包边属于加厚底座，最高层由实体窗护壁决定', () => {
  assert.ok(CENTER_PANEL.wind.faceScale <= 0.8 && CENTER_PANEL.wind.faceScale >= 0.75);
  assert.equal('windBorder' in PANEL_INK, false, '旧灰线颜色已删除');
  assert.ok(CENTER_PANEL.score.depth > CENTER_PANEL.score.bevel * 2);
  assert.ok(CENTER_PANEL.frame.depth > CENTER_PANEL.score.depth);
  assert.ok(near(CENTER_PANEL.height,
    CENTER_PANEL.thickness + CENTER_PANEL.faceLift + CENTER_PANEL.window.wallDepth));
});

test('東南西北均为有真实厚度、圆角和字孔的实体几何', () => {
  // 手写体的封闭内框比黑体多，数值跟着 wind-font-data.js 的生成源走；
  // 一旦轮廓方向判断反了，外形会被拆成好几块、字孔几乎全丢，这里就会挂。
  const topology = { 東: [1, 5], 南: [1, 6], 西: [1, 6], 北: [3, 2] };
  for (const char of '東南西北') {
    const geometry = createWindGlyphGeometry(char);
    try {
      assert.deepEqual(
        [geometry.userData.glyphShapeCount, geometry.userData.glyphHoleCount],
        topology[char], `${char} 的外形/字孔数量不对`);
      const box = geometry.boundingBox;
      assert.ok(near(box.max.y - box.min.y, CENTER_PANEL.wind.glyphDepth));
      assert.ok(box.max.x - box.min.x <= CENTER_PANEL.wind.glyphSize + 1e-7);
      assert.ok(box.max.z - box.min.z <= CENTER_PANEL.wind.glyphSize + 1e-7);
      assert.ok(geometry.attributes.position.count > 0);
      assert.ok([...geometry.attributes.position.array].every(Number.isFinite));
    } finally { geometry.dispose(); }
  }
});
