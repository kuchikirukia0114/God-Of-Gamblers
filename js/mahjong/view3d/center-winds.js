/** 四角风位：真实凹槽地面 + 从槽底凸起的東南西北实体字。 */
import {
  BufferGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape, ShapeGeometry, ShapePath,
} from '../../../vendor/three/three.module.js';
import { CENTER_PANEL, MAT_SURFACE_Y, SEAT_ANGLES } from '../layout.js';
import { WIND_OUTLINE, PANEL_INK } from './center-art.js';
import { windPlacements } from './center-text.js';
import { WIND_FONT } from './wind-font-data.js';

function leafShape(half) {
  const shape = new Shape();
  WIND_OUTLINE.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x * half, -y * half);
    else shape.lineTo(x * half, -y * half);
  });
  shape.closePath();
  return shape;
}

function glyphShapes(glyph) {
  const path = new ShapePath();
  for (const command of glyph.commands) {
    const [op, ...n] = command;
    if (op === 'm') path.moveTo(n[0], n[1]);
    else if (op === 'l') path.lineTo(n[0], n[1]);
    else if (op === 'q') path.quadraticCurveTo(n[0], n[1], n[2], n[3]);
    else if (op === 'b') path.bezierCurveTo(n[0], n[1], n[2], n[3], n[4], n[5]);
    else if (op === 'z') path.currentPath?.closePath();
    else throw new Error(`不支持的风字轮廓指令：${op}`);
  }
  // 外轮廓方向决定字孔归属：写错的话内框会变成漂浮凸块，而外形被拆成好几块。
  // CFF 的外轮廓与 Three 默认假设相反，TrueType 又与 CFF 相反，所以看源字体格式。
  return path.toShapes(WIND_FONT.outlineFormat !== 'truetype');
}

export function createWindGlyphGeometry(char) {
  const glyph = WIND_FONT.glyphs[char];
  if (!glyph) throw new Error(`没有实体风字轮廓：${char}`);
  const { wind } = CENTER_PANEL;
  const shapes = glyphShapes(glyph);
  const holeCount = shapes.reduce((sum, shape) => sum + shape.holes.length, 0);
  const geometry = new ExtrudeGeometry(shapes, {
    depth: wind.glyphDepth - wind.glyphBevel * 2,
    bevelEnabled: true,
    bevelThickness: wind.glyphBevel,
    bevelSize: wind.glyphBevel,
    bevelSegments: 2,
    curveSegments: 3,
    steps: 1,
  });
  geometry.translate(0, 0, wind.glyphBevel);
  geometry.rotateX(-Math.PI / 2);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const width = box.max.x - box.min.x, height = box.max.z - box.min.z;
  const scale = Math.min(wind.glyphSize / Math.max(width, 1e-9), wind.glyphSize / Math.max(height, 1e-9));
  geometry.scale(scale, 1, scale);
  geometry.computeBoundingBox();
  const scaled = geometry.boundingBox;
  geometry.translate(-(scaled.min.x + scaled.max.x) / 2, 0, -(scaled.min.z + scaled.max.z) / 2);
  geometry.userData.glyphShapeCount = shapes.length;
  geometry.userData.glyphHoleCount = holeCount;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export function createCenterWinds() {
  const { wind, thickness, faceLift } = CENTER_PANEL;
  const group = new Group();
  group.name = 'center-winds';
  const innerHalf = wind.size * wind.faceScale / 2;
  const floorGeometry = new ShapeGeometry(leafShape(innerHalf), 8);
  floorGeometry.rotateX(-Math.PI / 2);
  const glyphGeometries = new Map(Array.from('東南西北', char => [char, createWindGlyphGeometry(char)]));
  const floorIdle = new MeshStandardMaterial({ color: PANEL_INK.wind, roughness: 0.88, metalness: 0 });
  const floorActive = new MeshStandardMaterial({ color: PANEL_INK.active, roughness: 0.84, metalness: 0 });
  const glyphIdle = new MeshStandardMaterial({ color: PANEL_INK.windGlyph, roughness: 0.55, metalness: 0 });
  const glyphActive = new MeshStandardMaterial({ color: PANEL_INK.activeGlyph, roughness: 0.60, metalness: 0 });
  const floorY = MAT_SURFACE_Y + thickness - wind.recess + faceLift;
  const slots = SEAT_ANGLES.map((angle, seat) => {
    const holder = new Group();
    holder.name = `center-wind-${seat}`;
    holder.rotation.y = angle;
    group.add(holder);
    const floor = new Mesh(floorGeometry, floorIdle);
    floor.name = `center-wind-artwork-${seat}`;
    floor.position.set(-wind.offset, floorY, wind.offset);
    floor.receiveShadow = true;
    holder.add(floor);
    const glyph = new Mesh(new BufferGeometry(), glyphIdle);
    glyph.name = `center-wind-glyph-${seat}`;
    glyph.position.set(-wind.offset, floorY + faceLift, wind.offset);
    glyph.castShadow = glyph.receiveShadow = true;
    glyph.visible = false;
    holder.add(glyph);
    return { floor, glyph, signature: '' };
  });
  let disposed = false;
  return {
    group,
    update(state) {
      if (disposed) return;
      for (const placement of windPlacements(state, wind.offset)) {
        const slot = slots[placement.seat];
        const signature = `${placement.glyph}:${placement.active}`;
        if (slot.signature === signature) continue;
        slot.floor.material = placement.active ? floorActive : floorIdle;
        slot.glyph.material = placement.active ? glyphActive : glyphIdle;
        slot.glyph.geometry = glyphGeometries.get(placement.glyph);
        slot.glyph.userData.glyph = placement.glyph;
        slot.glyph.visible = true;
        slot.signature = signature;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      floorGeometry.dispose();
      for (const geometry of glyphGeometries.values()) geometry.dispose();
      for (const material of [floorIdle, floorActive, glyphIdle, glyphActive]) material.dispose();
      group.removeFromParent();
    },
  };
}
