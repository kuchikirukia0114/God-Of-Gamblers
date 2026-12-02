import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Scene,
  TorusGeometry,
  WebGLRenderer,
} from 'three';

/**
 * 给金额 range 挂载一枚真正由 Three.js 几何体渲染的无数字筹码。
 * range 仍负责键盘、触控与可访问性；透明 WebGL 画布只负责视觉呈现。
 */
export function createAmountChip3D(range, {
  color = 0xc83f35,
  accent = 0xf5e4c5,
} = {}) {
  const host = range.closest('.amount-slider-3d');
  if (!host) throw new Error('3D 金额筹码需要 .amount-slider-3d 容器');

  const canvas = document.createElement('canvas');
  canvas.className = 'amount-slider-3d__chip';
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);

  let renderer;
  let geometry;
  let ringGeometry;
  let accentGeometry;
  let bodyMaterials;
  let accentMaterial;
  let scene;
  let chip;
  let camera;
  let rotation = 0;
  let previous = Number(range.value) || 0;

  try {
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
    renderer.setSize(40, 36, false);
    renderer.setClearColor(0x000000, 0);

    scene = new Scene();
    camera = new OrthographicCamera(-1.15, 1.15, 1, -1, 0.1, 10);
    camera.position.set(0, 0, 4);

    chip = new Group();
    chip.rotation.set(-0.12, 0.2, 0);
    scene.add(chip);

    geometry = new CylinderGeometry(0.72, 0.72, 0.18, 48, 1, false);
    const dark = new Color(color).multiplyScalar(0.58);
    const side = new MeshBasicMaterial({ color: dark });
    const face = new MeshBasicMaterial({ color });
    const back = face.clone();
    back.color.multiplyScalar(0.82);
    bodyMaterials = [side, face, back];
    const body = new Mesh(geometry, bodyMaterials);
    body.rotation.x = Math.PI / 2;
    chip.add(body);

    accentMaterial = new MeshBasicMaterial({ color: accent });
    ringGeometry = new TorusGeometry(0.47, 0.028, 10, 48);
    const ring = new Mesh(ringGeometry, accentMaterial);
    ring.position.z = 0.095;
    chip.add(ring);

    // 六枚真正有厚度的嵌条围在正面外圈；中心保持纯色，不绘制任何面额数字。
    accentGeometry = new BoxGeometry(0.19, 0.22, 0.035);
    for (let i = 0; i < 6; i += 1) {
      const angle = i * Math.PI / 3;
      const marker = new Mesh(accentGeometry, accentMaterial);
      marker.position.set(Math.sin(angle) * 0.59, Math.cos(angle) * 0.59, 0.105);
      marker.rotation.z = -angle;
      chip.add(marker);
    }

    render();
  } catch (error) {
    // WebGL 被浏览器策略禁用时仍保留完全可操作的原生 range。
    canvas.classList.add('is-unavailable');
    console.warn('金额滑块 3D 筹码不可用', error);
  }

  function render() {
    if (!renderer || !scene || !chip || !camera) return;
    chip.rotation.z = rotation;
    renderer.render(scene, camera);
  }

  function setValue(value, { roll = true } = {}) {
    const min = Number(range.min) || 0;
    const max = Number(range.max) || min;
    const next = Number(value) || min;
    const ratio = max > min ? Math.max(0, Math.min(1, (next - min) / (max - min))) : 0;
    host.style.setProperty('--amount-chip-progress', String(ratio));
    if (roll && next !== previous) {
      rotation += (next - previous) / Math.max(1, max - min) * Math.PI * 4;
    }
    previous = next;
    render();
  }

  function destroy() {
    geometry?.dispose();
    ringGeometry?.dispose();
    accentGeometry?.dispose();
    bodyMaterials?.forEach((material) => material.dispose());
    accentMaterial?.dispose();
    renderer?.dispose();
    canvas.remove();
  }

  setValue(range.value, { roll: false });
  return { canvas, setValue, destroy };
}
