/** 由 mahjong-play-smoke 调用：真实 Canvas / Three 几何验收，不修改对局快照。 */
import assert from 'node:assert/strict';

export async function checkCenterPanel(evaluate) {
  const result = await evaluate(`(async () => {
    const { createCenterPanel } = await import('./js/mahjong/view3d/center-panel.js');
    const { PANEL_INK, PANEL_FONT_LOAD } = await import('./js/mahjong/view3d/center-art.js');
    const { CENTER_PANEL, MAT_SURFACE_Y, SEAT_ANGLES } = await import('./js/mahjong/layout.js');
    const { Box3, Raycaster, Vector3 } = await import('three');
    await document.fonts.load(PANEL_FONT_LOAD, '東南西北局余');
    // 显示窗的字体名必须与 css/fonts.css 里的 @font-face 对得上，
    // 否则会静默退回备用字体，截图上很难看出换没换。
    const panelFontLoaded = document.fonts.check(PANEL_FONT_LOAD, '東南西北局余');
    const panel = createCenterPanel();
    const sample = {
      phase: 'dapai', round: '东2局', remaining: 65, turn: 0,
      players: [
        { id: 0, wind: '东', score: 25000 }, { id: 1, wind: '南', score: 28300 },
        { id: 2, wind: '西', score: 24000 }, { id: 3, wind: '北', score: 22700 },
      ],
    };
    try {
      panel.update(sample);
      await document.fonts.ready;
      await new Promise(resolve => setTimeout(resolve, 30));
      panel.update(sample);
      panel.group.updateMatrixWorld(true);
      const face = panel.group.getObjectByName('center-artwork');
      const shell = panel.group.getObjectByName('center-chassis-top');
      const chassis = panel.group.getObjectByName('center-chassis');
      const floors = sample.players.map(p => panel.group.getObjectByName('center-wind-artwork-' + p.id));
      const glyphs = sample.players.map(p => panel.group.getObjectByName('center-wind-glyph-' + p.id));
      const scores = sample.players.map(p => panel.group.getObjectByName('center-score-' + p.id));
      const cellArt = [0, 1].map(i => panel.group.getObjectByName('center-window-cell-artwork-' + i));
      const cells = [0, 1].map(i => panel.group.getObjectByName('center-window-cell-' + i));
      const wall = panel.group.getObjectByName('center-window-wall');
      const maps = [face, ...cellArt].map(mesh => mesh.material.map);
      const versions = () => maps.map(map => map.version);
      const geometryIds = () => scores.map(mesh => mesh.geometry.uuid);
      const first = versions(), firstGeometry = geometryIds();
      panel.update(structuredClone(sample));
      const unchanged = versions(), unchangedGeometry = geometryIds();
      panel.update({ ...sample, turn: 1 });
      const turn = versions(), turnGeometry = geometryIds();
      const turnColors = floors.map(mesh => '#' + mesh.material.color.getHexString());
      panel.update({ ...sample, turn: 1, remaining: 64 });
      const remaining = versions();
      panel.update({ ...sample, turn: 1, remaining: 64, players: sample.players.map((p, i) =>
        ({ ...p, score: i === 0 ? -1200 : i === 1 ? 100000 : p.score })) });
      const score = versions(), scoreGeometry = geometryIds();
      panel.update(sample);
      panel.group.updateMatrixWorld(true);
      const box = new Box3().setFromObject(panel.group);
      function countColor(map, color) {
        const canvas = map.image, pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        const rgb = color.match(/[a-f0-9]{2}/gi).map(s => parseInt(s, 16));
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (rgb.every((n, j) => Math.abs(pixels[i + j] - n) <= 2) && pixels[i + 3] === 255) count++;
        }
        return count;
      }
      const cellPixels = {
        topCyan: countColor(maps[1], PANEL_INK.cyan),
        bottomCyan: countColor(maps[2], PANEL_INK.cyan),
        oldDarkLine: countColor(maps[1], '#242c36') + countColor(maps[2], '#242c36'),
        oldLightLine: countColor(maps[1], '#59616a') + countColor(maps[2], '#59616a'),
      };
      const mainTop = face.position.y;
      const floorY = floors[0].getWorldPosition(new Vector3()).y;
      const recessed = Math.abs(mainTop - floorY - CENTER_PANEL.wind.recess) < 1e-7;
      const glyphBoxes = glyphs.map(mesh => new Box3().setFromObject(mesh));
      const glyphRelief = glyphBoxes.every(glyphBox =>
        Math.abs(glyphBox.min.y - (floorY + CENTER_PANEL.faceLift)) < 1e-7
        && Math.abs(glyphBox.max.y - glyphBox.min.y - CENTER_PANEL.wind.glyphDepth) < 1e-7
        && glyphBox.max.y > mainTop);
      const actualGlyphs = glyphs.every((mesh, i) => mesh.geometry.type === 'ExtrudeGeometry'
        && mesh.userData.glyph === ['東', '南', '西', '北'][i] && mesh.castShadow && !mesh.material.map);
      // 東/西 是单一外形套多个字孔；方向判断反了会变成一堆碎外形加一个孔。
      const glyphTopology = [glyphs[0], glyphs[2]].every(mesh => mesh.geometry.userData.glyphShapeCount === 1 && mesh.geometry.userData.glyphHoleCount >= 4);
      const ray = new Raycaster(), down = new Vector3(0, -1, 0);
      function seatPoint(seat, localX, localZ) {
        const a = SEAT_ANGLES[seat], c = Math.cos(a), s = Math.sin(a);
        return new Vector3(localX * c + localZ * s, mainTop + 0.1, -localX * s + localZ * c);
      }
      const cavities = floors.every((floor, seat) => {
        const center = seatPoint(seat, -CENTER_PANEL.wind.offset, CENTER_PANEL.wind.offset);
        ray.set(center, down);
        const shellOpen = ray.intersectObject(shell, false).length === 0;
        const floorHit = ray.intersectObject(floor, false)[0];
        const border = seatPoint(seat,
          -CENTER_PANEL.wind.offset + CENTER_PANEL.wind.size * 0.46,
          CENTER_PANEL.wind.offset);
        ray.set(border, down);
        const borderHit = ray.intersectObject(shell, false)[0];
        return shellOpen && floorHit && borderHit
          && Math.abs(floorHit.point.y - floorY) < 1e-7
          && Math.abs(borderHit.point.y - mainTop + CENTER_PANEL.faceLift) < 1e-7;
      });
      const wallBox = new Box3().setFromObject(wall);
      const cellBoxes = cells.map(cell => new Box3().setFromObject(cell));
      const solidWindow = wall.geometry.type === 'ExtrudeGeometry'
        && Math.abs(wallBox.max.y - wallBox.min.y - CENTER_PANEL.window.wallDepth) < 1e-7
        && cellBoxes.every(cellBox => Math.abs(cellBox.max.y - cellBox.min.y - CENTER_PANEL.window.cellDepth) < 1e-7)
        && wallBox.max.y > Math.max(...cellBoxes.map(cellBox => cellBox.max.y))
        && !panel.group.getObjectByName('center-window-divider');
      const frames = [0, 1, 2, 3].map(i => panel.group.getObjectByName('center-frame-' + i));
      const roundedFrames = frames.every(frame => frame.geometry.type === 'ExtrudeGeometry'
        && frame.geometry === frames[0].geometry && frame.geometry.groups.length === 2
        && Array.isArray(frame.material) && frame.material.every(material => material.isMeshStandardMaterial));
      const noFrameBlackEdge = frames.every(frame => !frame.castShadow
        && frame.material[1].emissiveIntensity >= 0.18
        && frame.material[1].color.r > 0.15);
      const frameSeats = [2, 1, 0, 3];
      const glowingFrameSeat = () => {
        const quarter = frames.findIndex(frame => '#' + frame.material[0].emissive.getHexString() === PANEL_INK.glowGold
          && frame.material[0].emissiveIntensity > 0.5);
        return quarter < 0 ? null : frameSeats[quarter];
      };
      panel.update(sample);
      const initialFrameGlow = glowingFrameSeat();
      const windPalette = floors.map((floor, i) => ({
        floor: '#' + floor.material.color.getHexString(), glyph: '#' + glyphs[i].material.color.getHexString(),
      }));
      const thickBase = Math.abs(new Box3().setFromObject(chassis).max.y - MAT_SURFACE_Y
        - (CENTER_PANEL.thickness - CENTER_PANEL.wind.recess)) < 1e-7
        && Math.abs(new Box3().setFromObject(shell).max.y - MAT_SURFACE_Y - CENTER_PANEL.thickness) < 1e-7;
      panel.update({ ...sample, turn: 3 });
      const changedFrameGlow = glowingFrameSeat();
      panel.update({ ...sample, round: '南1局', turn: 3 });
      const southColors = floors.map(mesh => '#' + mesh.material.color.getHexString());
      panel.update({ ...sample, phase: 'ready' });
      const readyFrameGlow = glowingFrameSeat();
      const noActive = panel.getDiagnostics().winds.every(w => !w.active);
      const resources = new Set();
      panel.group.traverse(mesh => {
        if (mesh.geometry) resources.add(mesh.geometry);
        if (!mesh.material) return;
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          resources.add(material);
          if (material.map) resources.add(material.map);
        }
      });
      let disposed = 0;
      for (const resource of resources) resource.addEventListener('dispose', () => disposed++);
      panel.dispose();
      panel.dispose();
      const beforeLateVersions = versions(), beforeLateGeometry = geometryIds();
      panel.update(sample);
      return {
        panelFontLoaded,
        first, unchanged, turn, remaining, score, firstGeometry, unchangedGeometry, turnGeometry, scoreGeometry,
        turnColors, windPalette, initialFrameGlow, changedFrameGlow, readyFrameGlow, cellPixels, recessed, glyphRelief, actualGlyphs, glyphTopology, cavities, solidWindow, roundedFrames, noFrameBlackEdge,
        thickBase, noActive, southColors,
        bounds: [box.min.x, box.max.x, box.min.z, box.max.z].every(n => Math.abs(n) <= CENTER_PANEL.half + 1e-7),
        height: Math.abs(box.max.y - MAT_SURFACE_Y - CENTER_PANEL.height) < 1e-7,
        cleanup: disposed === resources.size,
        ignoresLateUpdate: JSON.stringify(beforeLateVersions) === JSON.stringify(versions())
          && JSON.stringify(beforeLateGeometry) === JSON.stringify(geometryIds()),
      };
    } finally { panel.dispose(); }
  })()`);
  assert.deepEqual(result.first, result.unchanged, '相同快照不得重新上传纹理');
  assert.deepEqual(result.firstGeometry, result.unchangedGeometry, '相同快照不重建数字');
  assert.deepEqual(result.turnGeometry, result.firstGeometry, '行动者变化不重建数字');
  assert.deepEqual(result.turn, result.first, '风位已经没有Canvas纹理，行动变化不得上传贴图');
  assert.deepEqual(result.turnColors, ['#bc3039', '#232b42', '#232b42', '#232b42'], '行动换席不移动场风红底');
  assert.deepEqual(result.southColors, ['#232b42', '#bc3039', '#232b42', '#232b42'], '南场才改为南字红底');
  assert.deepEqual(result.remaining.map((v, i) => v - result.turn[i]), [0, 0, 1], '余牌仅重绘下显示格');
  assert.deepEqual(result.score, result.remaining, '分数变化只更新实体字，不重绘贴图');
  assert.deepEqual(result.scoreGeometry.map((id, i) => id !== result.turnGeometry[i]), [true, true, false, false]);
  assert.ok(result.cellPixels.topCyan > 100 && result.cellPixels.bottomCyan > 100);
  assert.equal(result.cellPixels.oldDarkLine + result.cellPixels.oldLightLine, 0, '显示格不得绘制旧中间隔线');
  assert.deepEqual(result.windPalette, [
    { floor: '#bc3039', glyph: '#191923' },
    { floor: '#232b42', glyph: '#8d929a' }, { floor: '#232b42', glyph: '#8d929a' },
    { floor: '#232b42', glyph: '#8d929a' },
  ]);
  assert.deepEqual([result.initialFrameGlow, result.changedFrameGlow, result.readyFrameGlow], [0, 3, null],
    '灰框金光必须跟随行动座位，待机时关闭');
  for (const key of ['recessed', 'glyphRelief', 'actualGlyphs', 'glyphTopology', 'cavities', 'solidWindow', 'roundedFrames', 'noFrameBlackEdge',
    'thickBase', 'noActive', 'bounds', 'height', 'cleanup', 'ignoresLateUpdate',
    'panelFontLoaded']) assert.equal(result[key], true, key);
  console.log('PASS: 红底场风、行动框金黄切换、東西孔洞、凹槽与资源销毁');
}
