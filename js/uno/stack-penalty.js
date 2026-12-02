import * as THREE from 'three';
import { BUFF_COLOR_STOPS, lerpBuffColor, CUE_ACTION_DELAY_MS } from './cues.js';

// A world-space billboard, not an HTML overlay: perspective, depth and camera motion
// are shared with the discard pile. Keep it alive for the unresolved penalty chain.
export function createStackPenalty(root, room, discardAnchor) {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = room.renderer.capabilities.getMaxAnisotropy();
  const material = new THREE.SpriteMaterial({ map: texture, depthTest: true, depthWrite: false, toneMapped: false });
  const sprite = new THREE.Sprite(material);
  sprite.name = 'uno-stack-penalty';
  sprite.visible = false;
  root.add(sprite);
  let total = 0, changedAt = 0;

  function paint() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!total) return;
    ctx.font = '156px BubbleJelly, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const text = `STACK +${total}`;
    // Leave generous padding for the jelly font's lower glyph bounds.
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#593020';
    ctx.strokeText(text, 768, 180, 1420);
    ctx.fillStyle = lerpBuffColor(BUFF_COLOR_STOPS, total);
    ctx.fillText(text, 768, 180, 1420);
    texture.needsUpdate = true;
  }
  function setTotal(value) {
    const next = Math.max(0, Math.floor(Number(value) || 0));
    if (next === total) return;
    total = next;
    changedAt = performance.now();
    sprite.visible = total > 0;
    paint();
    room.requestRender();
  }
  function tick(now) {
    if (!total) return;
    sprite.position.copy(discardAnchor);
    sprite.position.y += .15 + Math.sin(now * .0025) * .006;
    const elapsed = now - changedAt - CUE_ACTION_DELAY_MS;
    const bump = elapsed >= 0 && elapsed < 450 ? Math.sin(elapsed / 450 * Math.PI) * .13 : 0;
    sprite.scale.set(.585 * (1 + bump), .14625 * (1 - bump * .35), 1);
  }
  document.fonts.load('156px BubbleJelly').then(() => { paint(); room.requestRender(); });
  return { setTotal, tick, diagnostics: () => ({ total, visible: sprite.visible, space: 'world', anchor: 'discard', anchorPosition: discardAnchor.toArray(), scale: sprite.scale.toArray(), position: sprite.position.toArray() }) };
}
