/**
 * 桌心计分盘：加厚连续底座、真实风位凹槽/凸字、圆角实体框和实体双行窗。
 * 仅底座色块与内盘仍用不受灯光漂白的 Canvas 贴面；所有高低关系由几何表达。
 */
import {
  CanvasTexture, ExtrudeGeometry, Group, LinearFilter, LinearMipmapLinearFilter, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Path, Shape, ShapeGeometry, ShadowMaterial,
  ShapeUtils, SRGBColorSpace, Vector2,
} from 'three';
import { CENTER_PANEL, MAT_SURFACE_Y, SEAT_ANGLES } from '../layout.js';
import { windowLines, windPlacements } from './center-text.js';
import {
  CHASSIS_OUTLINE, WIND_OUTLINE, PANEL_FONT_LOAD, PANEL_INK, drawPanelBackground,
} from './center-art.js';
import { createCenterScores } from './center-scores.js';
import { createCenterFrameGeometry } from './center-frame.js';
import { createCenterWinds } from './center-winds.js';
import { createCenterWindow } from './center-window.js';

const PANEL_TEX = 1024;

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

/** 输入 +Y 向下的桌面轮廓，转到 Three 的 XY（+Y 向上）。 */
function flatPoints(points, scale) {
  return points.map(([x, y]) => new Vector2(x * scale, -y * scale));
}

function pathFrom(points, PathType = Shape) {
  const path = new PathType();
  points.forEach((point, i) => i ? path.lineTo(point.x, point.y) : path.moveTo(point.x, point.y));
  path.closePath();
  return path;
}

function outlineShape(points, scale) {
  return pathFrom(flatPoints(points, scale));
}

function windHolePoints(seat) {
  const { wind } = CENTER_PANEL;
  const half = wind.size * wind.faceScale / 2;
  const a = SEAT_ANGLES[seat], c = Math.cos(a), s = Math.sin(a);
  return WIND_OUTLINE.map(([x, z]) => {
    const localX = -wind.offset + x * half;
    const localZ = wind.offset + z * half;
    return [localX * c + localZ * s, -localX * s + localZ * c];
  });
}

/** 顶层底座在四个风位内面开孔；下面的厚底自然成为凹槽地面。 */
function topShellShape() {
  const shape = outlineShape(CHASSIS_OUTLINE, CENTER_PANEL.half);
  const outerClockwise = ShapeUtils.isClockWise(shape.getPoints());
  for (let seat = 0; seat < 4; seat++) {
    let points = flatPoints(windHolePoints(seat), 1);
    if (ShapeUtils.isClockWise(points) === outerClockwise) points = points.reverse();
    shape.holes.push(pathFrom(points, Path));
  }
  return shape;
}

function slabGeometry(shape, depth) {
  const geometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

function faceGeometry(shape, half) {
  const geometry = new ShapeGeometry(shape, 8);
  const position = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / (half * 2) + 0.5, position.getY(i) / (half * 2) + 0.5);
  }
  uv.needsUpdate = true;
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

export function createCenterPanel({ anisotropy = 1, onReady = null } = {}) {
  const { half, thickness, faceLift, wind } = CENTER_PANEL;
  const group = new Group();
  group.name = 'center-panel';
  const geometries = new Set(), materials = new Set(), textures = new Set();
  const ownGeometry = geometry => { geometries.add(geometry); return geometry; };
  const ownMaterial = material => { materials.add(material); return material; };

  function texture(c) {
    const value = new CanvasTexture(c);
    value.colorSpace = SRGBColorSpace;
    value.anisotropy = anisotropy;
    value.minFilter = LinearMipmapLinearFilter;
    value.magFilter = LinearFilter;
    textures.add(value);
    return value;
  }

  const sideMaterial = ownMaterial(new MeshStandardMaterial({
    color: 0x35313b, roughness: 0.95, metalness: 0,
  }));
  const bodyShape = outlineShape(CHASSIS_OUTLINE, half);
  const lowerDepth = thickness - wind.recess;
  const chassis = new Mesh(ownGeometry(slabGeometry(bodyShape, lowerDepth)), sideMaterial);
  chassis.name = 'center-chassis';
  chassis.position.y = MAT_SURFACE_Y;
  chassis.castShadow = chassis.receiveShadow = true;
  group.add(chassis);

  // 顶壳与下层厚底外缘完全重合；四个叶形孔的侧壁就是风位凹槽护边。
  const shellShape = topShellShape();
  const shell = new Mesh(ownGeometry(slabGeometry(shellShape, wind.recess)), sideMaterial);
  shell.name = 'center-chassis-top';
  shell.position.y = MAT_SURFACE_Y + lowerDepth;
  shell.castShadow = shell.receiveShadow = true;
  group.add(shell);

  const print = canvas(PANEL_TEX);
  drawPanelBackground(print);
  const printMaterial = ownMaterial(new MeshBasicMaterial({
    map: texture(print), toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  const shellFaceGeometry = ownGeometry(faceGeometry(shellShape, half));
  const face = new Mesh(shellFaceGeometry, printMaterial);
  face.name = 'center-artwork';
  face.position.y = MAT_SURFACE_Y + thickness + faceLift;
  group.add(face);

  const shadowMaterial = ownMaterial(new ShadowMaterial({
    opacity: 0.30, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }));
  const shadow = new Mesh(shellFaceGeometry, shadowMaterial);
  shadow.name = 'center-score-shadow';
  shadow.position.y = face.position.y;
  shadow.receiveShadow = true;
  group.add(shadow);

  const scores = createCenterScores({ anisotropy });
  group.add(scores.group);

  const frameGeometry = ownGeometry(createCenterFrameGeometry());
  const frameIdleTop = ownMaterial(new MeshStandardMaterial({
    color: PANEL_INK.rail, roughness: 0.72, metalness: 0,
  }));
  const frameIdleSide = ownMaterial(new MeshStandardMaterial({
    color: PANEL_INK.railSide,
    emissive: PANEL_INK.railSide,
    emissiveIntensity: 0.18,
    roughness: 0.78,
    metalness: 0,
  }));
  const frameGlowTop = ownMaterial(new MeshStandardMaterial({
    color: PANEL_INK.glowGold,
    emissive: PANEL_INK.glowGold,
    emissiveIntensity: 1.15,
    roughness: 0.58,
    metalness: 0.05,
  }));
  const frameGlowSide = ownMaterial(new MeshStandardMaterial({
    color: PANEL_INK.glowGold,
    emissive: PANEL_INK.glowGold,
    emissiveIntensity: 0.85,
    roughness: 0.66,
    metalness: 0.02,
  }));
  const frameIdleMaterials = [frameIdleTop, frameIdleSide];
  const frameGlowMaterials = [frameGlowTop, frameGlowSide];
  // 实体框几何按上、右、下、左排列；对应座位依次是对家、右家、自家、左家。
  const frameSeats = [2, 1, 0, 3];
  const frameSlots = [];
  for (let quarter = 0; quarter < 4; quarter++) {
    const frame = new Mesh(frameGeometry, frameIdleMaterials);
    frame.name = `center-frame-${quarter}`;
    frame.rotation.y = -quarter * Math.PI / 2;
    frame.position.y = face.position.y;
    // 框块紧贴盘面，1.4mm高度的投影会与暗侧壁叠成黑色描边；只保留实体侧面。
    frame.castShadow = false;
    frame.receiveShadow = true;
    group.add(frame);
    frameSlots.push({ mesh: frame, seat: frameSeats[quarter] });
  }

  const winds = createCenterWinds();
  group.add(winds.group);
  const display = createCenterWindow({ anisotropy });
  display.group.position.y = face.position.y;
  group.add(display.group);

  let lastState = null, fontsReady = false, disposed = false;
  function update(state) {
    if (disposed) return;
    lastState = state;
    const activeSeat = state.phase === 'ready' ? -1 : state.turn;
    for (const slot of frameSlots) {
      slot.mesh.material = slot.seat === activeSeat ? frameGlowMaterials : frameIdleMaterials;
    }
    scores.update(state);
    winds.update(state);
    display.update(state);
  }

  const fonts = globalThis.document?.fonts;
  if (fonts?.load) {
    fonts.load(PANEL_FONT_LOAD, '東南西北局余').then(() => {
      if (disposed) return;
      fontsReady = true;
      if (lastState) { display.update(lastState, true); onReady?.(); }
    }).catch(() => {});
  }

  return {
    group,
    update,
    animateScoreDeltas(state, options = {}) {
      return scores.animateDeltas(state, options);
    },
    getDiagnostics() {
      return {
        style: 'segmented-solid',
        fontsReady,
        windShape: 'leaf',
        windMount: 'recessed',
        windRecess: wind.recess * 1000,
        windGlyphDepth: wind.glyphDepth * 1000,
        scoreStyle: 'canvas-flat',
        score: scores.getDiagnostics(),
        frameStyle: 'rounded-solid',
        frameDepth: CENTER_PANEL.frame.depth * 1000,
        frameGlowSeat: lastState && lastState.phase !== 'ready' ? lastState.turn : null,
        windowStyle: 'ed-twin-solid',
        windowWallDepth: CENTER_PANEL.window.wallDepth * 1000,
        windowCellDepth: CENTER_PANEL.window.cellDepth * 1000,
        windowDivider: false,
        window: lastState ? windowLines(lastState) : null,
        winds: lastState
          ? windPlacements(lastState, wind.offset).map(({ seat, glyph, active }) => ({ seat, glyph, active }))
          : [],
        scores: lastState ? lastState.players.map(player => player.score) : [],
        layers: ['chassis', 'recess-shell', 'artwork', 'wind-recess', 'wind-glyphs',
          'scores', 'score-shadow', 'frame', 'window-wall', 'window-cells'],
        height: +(CENTER_PANEL.height * 1000).toFixed(2),
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      lastState = null;
      display.dispose();
      winds.dispose();
      scores.dispose();
      for (const textureValue of textures) textureValue.dispose();
      for (const material of materials) material.dispose();
      for (const geometry of geometries) geometry.dispose();
      group.removeFromParent();
    },
  };
}
