/** 对局近景：四排牌河容量、视线遮挡、取景边界与窄屏回退。无需浏览器/GPU。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Vector3, Box3, Ray } from '../vendor/three/three.module.js';
import {
  BOARD, TILE, TABLE, TABLE_VIEW, CENTER_PANEL, MAT_SURFACE_Y, tableCamera,
} from '../js/mahjong/layout.js';

// 这是需要保证的布局容量，不是规则上的弃牌张数上限。
const POND_ROWS = 4;
const VIEWPORTS = [[1920, 1080], [1877, 912], [1440, 900], [1024, 768], [390, 844]];
const EPSILON = 1e-8;

function cameraFor(aspect, view = tableCamera(aspect)) {
  const camera = new PerspectiveCamera(view.fov, aspect, 0.05, 40);
  camera.position.set(...view.position);
  camera.lookAt(...view.target);
  camera.updateMatrixWorld(true);
  return camera;
}

function projectBox(camera, center, size) {
  const points = Array.from({ length: 8 }, (_, i) => {
    const point = center.map((value, axis) => value + (i & (1 << axis) ? 1 : -1) * size[axis] / 2);
    return new Vector3(...point).project(camera);
  });
  const x = points.map((p) => 0.5 + p.x / 2);
  const y = points.map((p) => 0.5 - p.y / 2);
  return { left: Math.min(...x), right: Math.max(...x), top: Math.min(...y), bottom: Math.max(...y) };
}

// 完整四道牌山 + 四家四排牌河是保守的占位包络，不是合法的一副牌状态。
// 不能只用当前静态发牌剩下的两道牌山，或假定第四排出现时前方牌山已摸空。
function allTableTiles() {
  const tiles = [];
  const place = (seat, region, x, y, z, size) => {
    const angle = seat * Math.PI / 2;
    const s = Math.sin(angle), c = Math.cos(angle);
    tiles.push({
      name: `${region}.${seat}.${tiles.length}`,
      region,
      center: [x * c + z * s, y, z * c - x * s],
      size: seat % 2 ? [size[2], size[1], size[0]] : size,
    });
  };
  const flatSize = [TILE.width, TILE.depth, TILE.height];
  for (let seat = 0; seat < 4; seat++) {
    for (let i = 0; i < BOARD.wall.stacks; i++) {
      for (let layer = 0; layer < BOARD.wall.layers; layer++) {
        place(seat, 'wall', (i - (BOARD.wall.stacks - 1) / 2) * BOARD.wall.step + BOARD.wall.pinwheel,
          MAT_SURFACE_Y + TILE.depth * (layer + 0.5), BOARD.wall.forward, flatSize);
      }
    }
    for (let row = 0; row < POND_ROWS; row++) {
      for (let col = 0; col < BOARD.pond.perRow; col++) {
        place(seat, 'pond', (col - (BOARD.pond.perRow - 1) / 2) * BOARD.pond.colStep,
          MAT_SURFACE_Y + TILE.depth / 2, BOARD.pond.firstRowForward + row * BOARD.pond.rowStep, flatSize);
      }
    }
    const count = BOARD.hand.count + (seat === 0 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const extra = seat === 0
        ? -BOARD.hand.tsumoGap / 2 + (i === count - 1 ? BOARD.hand.tsumoGap : 0)
        : 0;
      place(seat, seat === 0 ? 'hand' : 'oppo', (i - (count - 1) / 2) * BOARD.hand.step + extra,
        MAT_SURFACE_Y + TILE.height / 2, BOARD.hand.forward, [TILE.width, TILE.height, TILE.depth]);
    }
  }
  return tiles;
}

function tableBoxes() {
  const panelHeight = CENTER_PANEL.height;
  const objects = [...allTableTiles(), {
    name: 'center', region: 'center',
    center: [0, MAT_SURFACE_Y + panelHeight / 2, 0],
    size: [CENTER_PANEL.half * 2, panelHeight, CENTER_PANEL.half * 2],
  }];
  return objects.map((object) => ({
    ...object,
    box: new Box3().setFromCenterAndSize(new Vector3(...object.center), new Vector3(...object.size)),
  }));
}

test('四排牌河、完整牌山、四家实体手牌及中央盘互不穿插，全部位于桌垫内', () => {
  const objects = tableBoxes();
  for (let i = 0; i < objects.length; i++) {
    const a = objects[i];
    for (const axis of ['x', 'z']) {
      assert.ok(a.box.min[axis] >= -TABLE.mat.openingHalf && a.box.max[axis] <= TABLE.mat.openingHalf,
        `${a.name} 超出桌垫`);
    }
    for (let j = i + 1; j < objects.length; j++) {
      const b = objects[j];
      // 上下叠牌可以接触，但不能有正体积的交叠。
      const penetrates = ['x', 'y', 'z'].every((axis) =>
        Math.min(a.box.max[axis], b.box.max[axis]) - Math.max(a.box.min[axis], b.box.min[axis]) > EPSILON);
      assert.ok(!penetrates, `${a.name} 与 ${b.name} 穿插`);
    }
  }
});

test('第四排到双层牌山：远距离极限仍保留至少10mm的水平视线余量', () => {
  const pondOuter = BOARD.pond.firstRowForward + (POND_ROWS - 1) * BOARD.pond.rowStep + TILE.height / 2;
  const wallInner = BOARD.wall.forward - TILE.height / 2;
  const heightDifference = (BOARD.wall.layers - 1) * TILE.depth;
  const requiredGap = heightDifference / Math.tan(TABLE_VIEW.pitchDeg * Math.PI / 180);
  const margin = wallInner - pondOuter - requiredGap;
  // 窄屏沿视线后退时，近侧第四排的视角趋于pitchDeg，是当前机位的最不利极限。
  // 外移前仅余1.06mm；此断言同时防止镜头压低或牌厚增加后悄悄挡牌。
  assert.ok(margin >= 0.010, `第四排视线水平余量仅 ${(margin * 1000).toFixed(2)}mm`);
});

for (const [width, height] of VIEWPORTS) {
  test(`${width}×${height}：所有桌面牌件完整入镜，避开底部 HUD`, () => {
    const camera = cameraFor(width / height);
    for (const tile of allTableTiles()) {
      const r = projectBox(camera, tile.center, tile.size);
      assert.ok(r.left >= 0.01 && r.right <= 0.99 && r.top >= 0.01,
        `${tile.name} 出框：${JSON.stringify(r)}`);
      assert.ok(r.bottom < 0.83, `${tile.name} 进入底部手牌区：${r.bottom}`);
    }
  });

  test(`${width}×${height}：自家14张实体手牌正面无遮挡，摸牌在右侧留缝`, () => {
    const objects = tableBoxes();
    const hand = objects.filter((object) => object.region === 'hand');
    assert.equal(hand.length, 14);
    assert.ok(hand.at(-1).box.min.x - hand.at(-2).box.max.x > BOARD.hand.tsumoGap);
    const camera = cameraFor(width / height);
    const ray = new Ray();
    const hit = new Vector3();
    for (const tile of hand) {
      for (let ix = 0; ix <= 8; ix++) {
        for (let iy = 0; iy <= 8; iy++) {
          const { min, max } = tile.box;
          // 自家站立牌正面朝+Z，不是牌河朝+Y的顶面。
          const point = new Vector3(min.x + (max.x - min.x) * ix / 8,
            min.y + (max.y - min.y) * iy / 8, max.z);
          const distance = camera.position.distanceTo(point);
          ray.set(camera.position, point.sub(camera.position).normalize());
          for (const blocker of objects) {
            if (blocker === tile || !ray.intersectBox(blocker.box, hit)) continue;
            assert.ok(camera.position.distanceTo(hit) >= distance - EPSILON,
              `${tile.name} 正面被 ${blocker.name} 遮挡`);
          }
        }
      }
    }
  });

  test(`${width}×${height}：四家四排牌河顶面不被完整双层牌山和四家实体手牌挡住`, () => {
    const camera = cameraFor(width / height);
    const objects = tableBoxes();
    const ray = new Ray();
    const point = new Vector3();
    const direction = new Vector3();
    const hit = new Vector3();
    const samples = 20;
    for (const tile of objects.filter((object) => object.region === 'pond')) {
      // 顶面21×21采样含四边四角。遮挡物按不透明实心盒算，
      // 比真实倒角形体更保守，不依赖翡翠透射或牌山缺口来读牌。
      const { min, max } = tile.box;
      for (let ix = 0; ix <= samples; ix++) {
        for (let iz = 0; iz <= samples; iz++) {
          point.set(min.x + (max.x - min.x) * ix / samples, max.y,
            min.z + (max.z - min.z) * iz / samples);
          const distance = camera.position.distanceTo(point);
          ray.set(camera.position, direction.subVectors(point, camera.position).normalize());
          for (const blocker of objects) {
            if (blocker === tile) continue;
            if (!ray.intersectBox(blocker.box, hit)) continue;
            assert.ok(camera.position.distanceTo(hit) >= distance - EPSILON,
              `${tile.name} 顶面采样(${ix},${iz})被 ${blocker.name} 遮挡`);
          }
        }
      }
    }
  });
}

test('16:9：中央盘位于中上部，桌面牌件放大而非修改几何尺寸', () => {
  const aspect = 16 / 9;
  const camera = cameraFor(aspect);
  const center = [0, MAT_SURFACE_Y + CENTER_PANEL.thickness / 2, 0];
  const size = [CENTER_PANEL.half * 2, CENTER_PANEL.thickness, CENTER_PANEL.half * 2];
  const r = projectBox(camera, center, size);
  const cy = (r.top + r.bottom) / 2;
  assert.ok(cy > 0.38 && cy < 0.45, `中央盘位置 ${cy}`);
  assert.ok(r.right - r.left > 0.14, '中央盘仍太小');

  const unit = TABLE.mat.openingHalf;
  const oldCamera = cameraFor(aspect, {
    position: [0, MAT_SURFACE_Y + unit * 2.02, unit * 2.10],
    target: [0, MAT_SURFACE_Y, unit * 0.054], fov: 40,
  });
  const old = projectBox(oldCamera, center, size);
  const magnification = (r.right - r.left) / (old.right - old.left);
  // 自家实体手牌加入取景，镜头稍退；仍比最初整桌全景明显大。
  assert.ok(magnification > 1.35 && magnification < 1.6, `放大倍率 ${magnification}`);

  const mat = projectBox(camera, [0, MAT_SURFACE_Y, 0], [unit * 2, 0, unit * 2]);
  assert.ok(mat.right - mat.left > 0.9 && mat.bottom > 0.85, '桌面应保持近景尺寸，不能退回环境全景');
});

test('窄屏后退保持俯角；窗口往返可还原构图', () => {
  const wide = tableCamera(16 / 9);
  for (const aspect of [16 / 9, 4 / 3, 390 / 844]) {
    const v = tableCamera(aspect);
    const dy = v.position[1] - v.target[1];
    const dz = v.position[2] - v.target[2];
    assert.ok(Math.abs(Math.atan2(dy, dz) * 180 / Math.PI - TABLE_VIEW.pitchDeg) < 1e-8);
    assert.deepEqual(v.target, wide.target);
  }
  assert.deepEqual(tableCamera(16 / 9), wide);
  for (const aspect of [0, -1, NaN, Infinity]) {
    assert.ok(tableCamera(aspect).position.every(Number.isFinite));
  }
});
