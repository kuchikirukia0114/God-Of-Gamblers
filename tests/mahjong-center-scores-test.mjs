import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CENTER_PANEL, MAT_SURFACE_Y, SEAT_ANGLES } from '../js/mahjong/layout.js';

function installCanvasStub() {
  if (globalThis.document?.createElement) return;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      return {
        width: 0,
        height: 0,
        getContext(type) {
          assert.equal(type, '2d');
          return {
            clearRect() {}, save() {}, restore() {}, strokeText() {}, fillText() {},
            measureText(value) { return { width: String(value).length * 48 }; },
            set textAlign(value) { this._textAlign = value; },
            set textBaseline(value) { this._textBaseline = value; },
            set font(value) { this._font = value; },
            set lineJoin(value) { this._lineJoin = value; },
            set miterLimit(value) { this._miterLimit = value; },
            set lineWidth(value) { this._lineWidth = value; },
            set strokeStyle(value) { this._strokeStyle = value; },
            set fillStyle(value) { this._fillStyle = value; },
            set globalAlpha(value) { this._globalAlpha = value; },
            createLinearGradient() {
              return { addColorStop() {} };
            },
          };
        },
      };
    },
  };
}

installCanvasStub();
const { createCenterScores, createScoreTexture } = await import('../js/mahjong/view3d/center-scores.js');

const state = { players: [25000, 28300, 24000, 22700].map((score, id) => ({ id, score })) };
const near = (a, b) => Math.abs(a - b) < 1e-7;

test('桌心分数改为带轻微黑描边的平面贴图，便于后续滚动刷新', () => {
  const texture = createScoreTexture('25000');
  try {
    assert.equal(texture.image.width, 1024);
    assert.equal(texture.image.height, 256);
    assert.equal(texture.userData.canvas, texture.image);
  } finally { texture.dispose(); }
});

test('四家平面分数字朝向、位置正确，贴在中央盘表面上方', () => {
  const scores = createCenterScores({ anisotropy: 4 });
  try {
    scores.update(state);
    const meshes = scores.group.children;
    const r = CENTER_PANEL.scoreRadius;
    const centers = [[0, r], [r, 0], [0, -r], [-r, 0]];
    meshes.forEach((mesh, i) => {
      assert.equal(mesh.rotation.y, SEAT_ANGLES[i]);
      assert.ok(near(mesh.position.x, centers[i][0]) && near(mesh.position.z, centers[i][1]));
      assert.equal(mesh.castShadow, false);
      assert.equal(mesh.material.isMeshBasicMaterial, true);
      assert.equal(mesh.material.transparent, true);
      assert.equal(mesh.material.depthTest, false);
      assert.equal(mesh.material.map.anisotropy, 4);
      assert.equal(mesh.userData.text, String(state.players[i].score));
    });
    assert.ok(near(scores.group.position.y, MAT_SURFACE_Y + CENTER_PANEL.thickness + CENTER_PANEL.faceLift + 0.00022));
    assert.equal(scores.getDiagnostics().style, 'canvas-flat');
    assert.equal(scores.getDiagnostics().outline, 'subtle-black');
  } finally { scores.dispose(); }
});

test('只重画变化的贴图，重复销毁及销毁后更新安全', () => {
  const scores = createCenterScores();
  scores.update(state);
  const meshes = scores.group.children;
  const textures = meshes.map(m => m.material.map);
  const updates = textures.map(t => t.version);
  scores.update(structuredClone(state));
  scores.update({ ...state, turn: 1 });
  assert.deepEqual(meshes.map(m => m.material.map), textures);
  assert.deepEqual(textures.map(t => t.version), updates);
  scores.update({ players: state.players.map((p, i) => ({ ...p, score: i === 0 ? -1200 : i === 1 ? 100000 : p.score })) });
  assert.deepEqual(meshes.map(m => m.material.map), textures);
  assert.equal(meshes[0].userData.text, '-1200');
  assert.equal(meshes[1].userData.text, '100000');
  const live = new Set([scores.group.children[0].geometry, ...meshes.flatMap(m => [m.material, m.material.map])]);
  let disposed = 0;
  for (const resource of live) resource.addEventListener('dispose', () => disposed++);
  scores.dispose();
  scores.dispose();
  scores.update(state);
  assert.equal(disposed, live.size);
});
