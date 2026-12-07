import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// The existing cleaned private room and replacement table, shared by preview and UNO.
export async function createPrivateRoom({ gameplay = false, mount, qualityInput, exposureInput, viewButtons = [], cardQuality = false }) {
  const renderer = new THREE.WebGLRenderer({ antialias: cardQuality, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = gameplay ? 0.48 : 1.2;
  exposureInput.value = String(renderer.toneMappingExposure);
  mount.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#34383d');
  const camera = new THREE.PerspectiveCamera(55, 1, 0.02, 200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.minDistance = 0.15;
  controls.maxDistance = 25;
  controls.addEventListener('change', render);
  // Cheap fill lights; no realtime shadows or postprocessing in this first preview.
  {
    scene.add(new THREE.HemisphereLight(0xe5edff, 0x77644c, 1.15));
    const sun = new THREE.DirectionalLight(0xffe3bf, 1.4);
    sun.position.set(3, 7, 2);
    scene.add(sun);
  }
  const gltf = await new GLTFLoader().loadAsync('./assets/rooms/private-room.glb');
  const room = gltf.scene;
  const privateLayout = room.userData.doudizhuLayout;
  if (!privateLayout) throw new Error('小包间模型缺少清理后的布局基准');
  const boxFrom = bounds => new THREE.Box3(new THREE.Vector3(...bounds[0]), new THREE.Vector3(...bounds[1]));
  const fixedMaterials = new Set();
  room.traverse(node => {
    if (!node.isMesh) return;
    for (const material of (Array.isArray(node.material) ? node.material : [node.material])) {
      if (fixedMaterials.has(material)) continue;
      fixedMaterials.add(material);
      material.depthWrite = !material.transparent;
      material.alphaTest = 0;
      if ('transmission' in material) {
        material.transmission = 0;
        material.transmissionMap = null;
      }
      if ('clearcoat' in material) material.clearcoat = 0;
      material.needsUpdate = true;
    }
  });
  scene.add(room);
  room.updateMatrixWorld(true);
  const originalBox = privateLayout ? boxFrom(privateLayout.roomBounds) : new THREE.Box3().setFromObject(room);
  const originalSize = originalBox.getSize(new THREE.Vector3());
  // Imported FBX units vary. Normalize room height to a plausible residential scale.
  const scale = 2.8 / originalSize.y;
  room.scale.multiplyScalar(scale);
  room.updateMatrixWorld(true);
  const scaledBox = privateLayout
    ? new THREE.Box3(originalBox.min.clone().multiplyScalar(scale), originalBox.max.clone().multiplyScalar(scale))
    : new THREE.Box3().setFromObject(room);
  const center = scaledBox.getCenter(new THREE.Vector3());
  room.position.sub(new THREE.Vector3(center.x, scaledBox.min.y, center.z));
  room.updateMatrixWorld(true);

  let table;
  // Calibration lives in scene extras, not hidden old geometry.
  const privateTableBox = privateLayout ? new THREE.Box3(
    new THREE.Vector3(...privateLayout.tableBounds[0]).multiplyScalar(scale).add(room.position),
    new THREE.Vector3(...privateLayout.tableBounds[1]).multiplyScalar(scale).add(room.position),
  ) : null;
  const stools = ['Group1', 'Group15', 'Group8'].map(name => room.getObjectByName(name));
  if (stools.some(node => !node)) throw new Error('未找到原模型的三张凳子');
  const replacementState = { active: false };
  {
    const oldBox = privateTableBox;
    const oldSize = oldBox.getSize(new THREE.Vector3());
    const oldCenter = oldBox.getCenter(new THREE.Vector3());
    const replacement = await new GLTFLoader().loadAsync('./assets/rooms/private-table.glb');
    const fitted = new THREE.Group();
    fitted.name = 'replacement-table';
    fitted.add(replacement.scene);
    scene.add(fitted);
    fitted.updateMatrixWorld(true);
    const sourceSize = new THREE.Box3().setFromObject(fitted).getSize(new THREE.Vector3());
    // Fit to the existing seating footprint and original floor/top levels.
    // World-aligned wrapper keeps the imported OBJ axis correction intact.
    fitted.scale.set(oldSize.x / sourceSize.x, oldSize.y / sourceSize.y, oldSize.z / sourceSize.z);
    fitted.updateMatrixWorld(true);
    const fittedBox = new THREE.Box3().setFromObject(fitted);
    const fittedCenter = fittedBox.getCenter(new THREE.Vector3());
    fitted.position.set(oldCenter.x - fittedCenter.x, oldBox.min.y - fittedBox.min.y, oldCenter.z - fittedCenter.z);
    fitted.updateMatrixWorld(true);
    fitted.traverse(node => {
      if (!node.isMesh) return;
      for (const m of (Array.isArray(node.material) ? node.material : [node.material])) fixedMaterials.add(m);
    });
    table = fitted;
    replacementState.active = true;
    const removedNames = ['Group23', 'Group52', 'Object_140', 'Object_141', 'Object_142',
      ...Array.from({ length: 8 }, (_, i) => `Object_${123 + i}`)];
    replacementState.removed = removedNames.filter(name => !room.getObjectByName(name));
  }
  const tableBox = new THREE.Box3().setFromObject(table);
  const tableCenter = tableBox.getCenter(new THREE.Vector3());
  const tableSize = tableBox.getSize(new THREE.Vector3());
  const roomBox = privateLayout
    ? new THREE.Box3(originalBox.min.clone().multiplyScalar(scale).add(room.position), originalBox.max.clone().multiplyScalar(scale).add(room.position))
    : new THREE.Box3().setFromObject(room);
  const roomCenter = roomBox.getCenter(new THREE.Vector3());
  const stoolCenters = stools.map(node => new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3()));
  // stool: player; stool1/stool2: left/right opponents. Round seats have no backrest.
  // The cloth skirt and legs are asymmetric: measure only the actual top surface.
  const topBounds = new THREE.Box3();
  const vertex = new THREE.Vector3();
  const topBand = tableSize.y * .006;
  table.traverse(node => {
    if (!node.isMesh) return;
    const positions = node.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      vertex.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld);
      if (vertex.y >= tableBox.max.y - topBand) topBounds.expandByPoint(vertex);
    }
  });
  const surface = topBounds.getCenter(new THREE.Vector3());
  surface.y = tableBox.max.y;
  const surfaceSize = topBounds.getSize(new THREE.Vector3());
  const seat = stoolCenters[0]?.clone() ?? surface.clone().add(new THREE.Vector3(0,0,0.9));
  seat.y = tableBox.max.y + 0.48;
  const direction = seat.clone().sub(surface); direction.y = 0; direction.normalize();
  const opposite = surface.clone().addScaledVector(direction, -Math.max(tableSize.x, tableSize.z) * 0.85);
  opposite.y = seat.y;

  const light = new THREE.PointLight(0xffe6c7, 5, 8, 2);
  light.position.copy(surface).add(new THREE.Vector3(0, 1.3, 0));
  scene.add(light);
  controls.enabled = !gameplay;
  // 与 UNO 相同：玩家坐 +X 侧
  const playerDirection = gameplay ? new THREE.Vector3(1, 0, 0) : direction;
  const yaw = Math.atan2(playerDirection.x, playerDirection.z);
  // Keep the whole UNO layout within the existing tabletop footprint.
  const layoutScale = Math.min(surfaceSize.x, surfaceSize.z) / 2.05;
  // 按坐向投影桌面半宽，镜头距离 = 半个桌面 + 0.14m。
  const tableHalfSpan = Math.abs(playerDirection.x) * surfaceSize.x / 2 + Math.abs(playerDirection.z) * surfaceSize.z / 2;
  const homeEye = surface.clone().addScaledVector(playerDirection, tableHalfSpan + .14);
  homeEye.y = surface.y + .44;
  const homeTarget = surface.clone();
  function setView(view) {
    camera.fov = view === 'room' ? 55 : 65;
    camera.updateProjectionMatrix();
    if (gameplay && view === 'seat') {
      camera.position.copy(homeEye); controls.target.copy(homeTarget);
    } else if (view === 'room') {
      const size = roomBox.getSize(new THREE.Vector3());
      camera.position.copy(roomCenter).add(new THREE.Vector3(size.x * .7, size.y * 1.8, size.z * .85));
      controls.target.copy(roomCenter);
    } else if (view === 'table') {
      camera.position.copy(surface).add(new THREE.Vector3(0, 1.3, .7)); controls.target.copy(surface);
    } else {
      camera.position.copy(view === 'opposite' ? opposite : seat);
      controls.target.copy(surface).add(new THREE.Vector3(0, .08, 0));
    }
    camera.lookAt(controls.target); controls.update(); render();
  }
  let renderCount = 0;
  function render() { renderer.render(scene, camera); renderCount++; }
  let renderRaf = 0;
  let renderRequests = 0;
  let coalescedRequests = 0;
  function requestRender() {
    if (!cardQuality) { render(); return; }
    renderRequests++;
    if (renderRaf) { coalescedRequests++; return; }
    // 斗地主多个飞牌/照片牌动画共享一次帧绘制，不在每个补间回调里重画整个房间。
    renderRaf = requestAnimationFrame(() => {
      renderRaf = 0;
      render();
    });
  }
  function resize() {
    const q = qualityInput.value;
    const cap = q === 'low' ? 1100 : q === 'high' ? 2200 : 1600;
    const ratio = Math.min(1, cap / innerWidth, cap * .625 / innerHeight);
    if (cardQuality) {
      // 斗地主单独启用 MSAA，并避免均衡档先降采样再拉伸；UNO/预览保持原设置。
      const pixelCap = q === 'low' ? 1400 : q === 'high' ? 3200 : 2400;
      const dprCap = q === 'low' ? 1 : q === 'high' ? 2 : 1.5;
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, dprCap, pixelCap / innerWidth, pixelCap * 0.75 / innerHeight));
      renderer.setSize(innerWidth, innerHeight, false);
    } else {
      renderer.setSize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio), false);
    }
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); render();
  }
  window.addEventListener('resize', resize);
  qualityInput.addEventListener('change', resize);
  exposureInput.addEventListener('input', () => { renderer.toneMappingExposure = Number(exposureInput.value); render(); });
  viewButtons.forEach(button => {
    button.disabled = false;
    if (button.dataset.view === 'interior') button.hidden = true;
    button.addEventListener('click', () => setView(button.dataset.view));
  });
  resize(); setView('seat');
  let setPreviewView;
  if (gameplay) {
    const activeEye = homeEye.clone();
    const homeDirection = homeTarget.clone().sub(homeEye).normalize();
    const homeYaw = Math.atan2(-homeDirection.x, -homeDirection.z);
    const homePitch = Math.asin(homeDirection.y);
    let lookYaw = homeYaw, pitch = homePitch, drag = null;
    const canvas = renderer.domElement;
    canvas.addEventListener('pointerdown', e => { if(e.button!==0)return;drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      if(!drag)return;
      lookYaw -= (e.clientX-drag[0])*.004;
      pitch = THREE.MathUtils.clamp(pitch-(e.clientY-drag[1])*.004,-.85,.85);
      drag=[e.clientX,e.clientY];
      camera.position.copy(activeEye);
      camera.lookAt(activeEye.x-Math.sin(lookYaw)*Math.cos(pitch),activeEye.y+Math.sin(pitch),activeEye.z-Math.cos(lookYaw)*Math.cos(pitch));
      render();
    });
    const stop=()=>{drag=null;};
    canvas.addEventListener('pointerup',stop);canvas.addEventListener('pointercancel',stop);
    setPreviewView = (position, target) => {
      stop();
      if (!position) {
        activeEye.copy(homeEye); lookYaw = homeYaw; pitch = homePitch;
        return setView('seat');
      }
      activeEye.set(...position);
      camera.position.copy(activeEye);
      const direction = new THREE.Vector3(...target).sub(activeEye).normalize();
      lookYaw = Math.atan2(-direction.x, -direction.z);
      pitch = Math.asin(direction.y);
      camera.lookAt(...target);
      render();
    };
    viewButtons.find(button=>button.dataset.view==='seat')?.addEventListener('click',()=>setPreviewView());
  }
  return {
    sceneId: 'private', gameplayConnected: gameplay, scene, camera, renderer, requestRender, setView, setPreviewView,
    renderScheduling: () => ({ coalesced: cardQuality, requests: renderRequests, merged: coalescedRequests }),
    renderCount: () => renderCount,
    playerSeat: gameplay ? 'east' : null,
    seatLayout: { direction: playerDirection.toArray(), center: surface.toArray(), top: surface.y, size: [surfaceSize.x, surfaceSize.z], homeEye: homeEye.toArray(), homeTarget: homeTarget.toArray() },
    unoLayout: {sideForward: .14 * (surfaceSize.x / 2 + .14) / .44, handElevation: .14, center: surface.toArray(), yaw, scale: layoutScale, node: table.name, size: [tableSize.x, tableSize.z]},
    replacement: replacementState,
    table: {size: tableSize.toArray(), top: tableBox.max.y, center: tableCenter.toArray()},
    stools: stoolCenters.map(p => p.toArray()), roomSize: roomBox.getSize(new THREE.Vector3()).toArray(),
    furniture: [table, ...stools].map(node => {const b = new THREE.Box3().setFromObject(node); return {name: node.name, min: b.min.toArray(), max: b.max.toArray()};}),
    hiddenProps: [], materialChecks: [...fixedMaterials].map(m => ({name: m.name, transparent: m.transparent, transmission: m.transmission ?? 0})),
    lighting: () => ({environment: false, shadows: false}),
    stats: () => ({calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, width: renderer.domElement.width, height: renderer.domElement.height}),
  };
}
