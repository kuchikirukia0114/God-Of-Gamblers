/** 中央双行显示窗：实体护壁 + 两块独立凸起显示格；没有绘制式中间隔线。 */
import {
  CanvasTexture, ExtrudeGeometry, Group, LinearFilter, LinearMipmapLinearFilter, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Path, Shape, ShapeGeometry, SRGBColorSpace,
} from '../../../vendor/three/three.module.js';
import { CENTER_PANEL } from '../layout.js';
import { PANEL_FONT, PANEL_INK } from './center-art.js';
import { windowLines } from './center-text.js';

function cutCornerPoints(halfW, halfH, cut) {
  return [
    [-halfW + cut, -halfH], [halfW - cut, -halfH], [halfW, -halfH + cut],
    [halfW, halfH - cut], [halfW - cut, halfH], [-halfW + cut, halfH],
    [-halfW, halfH - cut], [-halfW, -halfH + cut],
  ];
}

function pathFrom(points, PathType = Shape) {
  const path = new PathType();
  points.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y));
  path.closePath();
  return path;
}

function ringShape(outerHalf, innerHalf, outerCut, innerCut) {
  const shape = pathFrom(cutCornerPoints(outerHalf, outerHalf, outerCut));
  const hole = pathFrom(cutCornerPoints(innerHalf, innerHalf, innerCut).reverse(), Path);
  shape.holes.push(hole);
  return shape;
}

function roundedRectShape(halfW, halfH, radius) {
  const r = Math.min(radius, halfW, halfH);
  const shape = new Shape();
  shape.moveTo(-halfW + r, -halfH);
  shape.lineTo(halfW - r, -halfH);
  shape.quadraticCurveTo(halfW, -halfH, halfW, -halfH + r);
  shape.lineTo(halfW, halfH - r);
  shape.quadraticCurveTo(halfW, halfH, halfW - r, halfH);
  shape.lineTo(-halfW + r, halfH);
  shape.quadraticCurveTo(-halfW, halfH, -halfW, halfH - r);
  shape.lineTo(-halfW, -halfH + r);
  shape.quadraticCurveTo(-halfW, -halfH, -halfW + r, -halfH);
  shape.closePath();
  return shape;
}

function raisedGeometry(shape, depth, bevel) {
  const geometry = new ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
    curveSegments: 6,
    steps: 1,
  });
  geometry.translate(0, 0, bevel);
  geometry.rotateX(-Math.PI / 2);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function topGeometry(shape, halfW, halfH) {
  const geometry = new ShapeGeometry(shape, 8);
  const position = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / (halfW * 2) + 0.5, position.getY(i) / (halfH * 2) + 0.5);
  }
  uv.needsUpdate = true;
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

function makeCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  return canvas;
}

// 两行共用同一字号：最宽的一行是待机时的「四人東」（3 个全宽汉字），
// 按它留出边距把字号定死，两行就不会因为字数不同被压成不一样大。
const CELL_FONT_SIZE = 146;
const CELL_LETTER_SPACING = 7;

function drawCell(canvas, text, background) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = PANEL_INK.cyan;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `400 ${CELL_FONT_SIZE}px ${PANEL_FONT}`;
  const chars = Array.from(text);
  const widths = chars.map(char => ctx.measureText(char).width);
  const total = widths.reduce((sum, width) => sum + width, 0)
    + CELL_LETTER_SPACING * Math.max(0, chars.length - 1);
  let x = canvas.width / 2 - total / 2;
  const baseline = canvas.height / 2 + 3;
  chars.forEach((char, i) => {
    ctx.fillText(char, x + widths[i] / 2, baseline);
    x += widths[i] + CELL_LETTER_SPACING;
  });
}

export function createCenterWindow({ anisotropy = 1 } = {}) {
  const { windowHalf: half, windowFrame: frameWidth, window: spec, faceLift } = CENTER_PANEL;
  const group = new Group();
  group.name = 'center-window';
  const geometries = [], materials = [], textures = [];
  const outer = half + frameWidth;
  const outerCut = CENTER_PANEL.half * 0.085;
  const innerCut = CENTER_PANEL.half * 0.062;
  const wallShape = ringShape(outer, half, outerCut, innerCut);
  const wallGeometry = raisedGeometry(wallShape, spec.wallDepth, spec.wallBevel);
  geometries.push(wallGeometry);
  const wallMaterial = new MeshStandardMaterial({ color: PANEL_INK.screenFrame, roughness: 0.70, metalness: 0 });
  materials.push(wallMaterial);
  const wall = new Mesh(wallGeometry, wallMaterial);
  wall.name = 'center-window-wall';
  wall.castShadow = wall.receiveShadow = true;
  group.add(wall);

  const cellHalfW = half - spec.cellInset;
  const cellHalfH = (half - spec.cellGap / 2 - spec.cellInset) / 2;
  const cellCenter = spec.cellGap / 2 + cellHalfH;
  const cellShape = roundedRectShape(cellHalfW, cellHalfH, spec.cellCorner);
  const cellGeometry = raisedGeometry(cellShape, spec.cellDepth, spec.cellBevel);
  const cellTopGeometry = topGeometry(cellShape, cellHalfW, cellHalfH);
  geometries.push(cellGeometry, cellTopGeometry);
  const sideMaterial = new MeshStandardMaterial({ color: PANEL_INK.screenBottom, roughness: 0.84, metalness: 0 });
  materials.push(sideMaterial);
  const cells = [
    { key: 'line1', y: cellCenter, background: PANEL_INK.screen },
    { key: 'line2', y: -cellCenter, background: PANEL_INK.screenBottom },
  ].map((entry, index) => {
    const body = new Mesh(cellGeometry, sideMaterial);
    body.name = `center-window-cell-${index}`;
    body.position.z = -entry.y;
    body.castShadow = body.receiveShadow = true;
    group.add(body);
    const canvas = makeCanvas();
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = anisotropy;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    textures.push(texture);
    const topMaterial = new MeshBasicMaterial({ map: texture, toneMapped: false });
    materials.push(topMaterial);
    const top = new Mesh(cellTopGeometry, topMaterial);
    top.name = `center-window-cell-artwork-${index}`;
    top.position.set(0, spec.cellDepth + faceLift, -entry.y);
    group.add(top);
    return { ...entry, canvas, texture, signature: '' };
  });
  let disposed = false;
  return {
    group,
    update(state, force = false) {
      if (disposed) return;
      const lines = windowLines(state);
      for (const cell of cells) {
        const text = lines[cell.key];
        if (!force && cell.signature === text) continue;
        drawCell(cell.canvas, text, cell.background);
        cell.texture.needsUpdate = true;
        cell.signature = text;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const texture of textures) texture.dispose();
      for (const material of materials) material.dispose();
      for (const geometry of geometries) geometry.dispose();
      group.removeFromParent();
    },
  };
}
