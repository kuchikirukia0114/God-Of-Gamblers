import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Standalone inspection scene: do not import poker/mahjong runtimes.
const status = document.querySelector('#status');
boot().catch(error => {
  console.error(error);
  status.textContent = `环境加载失败：${error.message}。请通过进场.bat启动的本地服务访问此页。`;
  window.__doudizhuError = error.message;
});

async function boot() {
  const sceneId = new URLSearchParams(location.search).get('scene');
  if (sceneId === 'stranger-props') {
    const { createStrangerPreview } = await import('./stranger-preview.js');
    return createStrangerPreview(sceneId);
  }
  if (sceneId === 'private') {
    const { createPrivateRoom } = await import('../rooms/private-room.js');
    document.title = '斗地主 · 小包间预览';
    document.querySelector('#credit').innerHTML = '<a href="https://sketchfab.com/3d-models/small-private-rooms-ffd3aa5676de41bd95d9f02de06f5d37" target="_blank" rel="noopener">小包间: MrdT</a> · <a href="https://sketchfab.com/3d-models/table-a28843f21d784fe98cc220ef0d1df478" target="_blank" rel="noopener">Table: Silver10211</a> · CC BY 4.0';
    window.__doudizhuPreview = await createPrivateRoom({mount: document.body, qualityInput: document.querySelector('#quality'), exposureInput: document.querySelector('#exposure'), viewButtons: [...document.querySelectorAll('[data-view]')]});
    status.textContent = '原桌椅环境预览 · 左键旋转 / 右键平移 / 滚轮缩放';
    window.__doudizhuReady = true;
    return;
  }
  const privateRoom = false;
  // Removed/unknown candidates fall back to the retained western saloon.
  const saloon = !privateRoom;
  if (saloon) {
    document.title = '斗地主 · 西部酒馆预览';
    document.querySelector('#credit').innerHTML = '<a href="https://sketchfab.com/3d-models/day-5-finalthe-western-saloon-eae41b9840fd4b60b6dbc64c77cb4caf" target="_blank" rel="noopener">Saloon: Olyona Kuznetsova</a> · CC BY 4.0';
  }
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = saloon ? 0.95 : 1.2;
  document.querySelector('#exposure').value = String(renderer.toneMappingExposure);
  document.body.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#34383d');
  const camera = new THREE.PerspectiveCamera(55, 1, 0.02, 200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.minDistance = 0.15;
  controls.maxDistance = 25;
  controls.addEventListener('change', render);
  // Cheap fill lights; no realtime shadows or postprocessing in this first preview.
  if (!saloon) {
    scene.add(new THREE.HemisphereLight(0xe5edff, 0x77644c, 1.15));
    const sun = new THREE.DirectionalLight(0xffe3bf, 1.4);
    sun.position.set(3, 7, 2);
    scene.add(sun);
  }
  const gltf = await new GLTFLoader().loadAsync(saloon ? './assets/doudizhu/saloon.glb' : './assets/rooms/private-room.glb', progress => {
    if (progress.total) status.textContent = `正在加载原房间…${Math.round(progress.loaded / progress.total * 100)}%`;
  });
  const room = gltf.scene;
  const privateLayout = privateRoom ? room.userData.doudizhuLayout : null;
  if (privateRoom && !privateLayout) throw new Error('小包间模型缺少清理后的布局基准');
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
  const scale = (saloon ? 6.2 : 2.8) / originalSize.y;
  room.scale.multiplyScalar(scale);
  room.updateMatrixWorld(true);
  const scaledBox = privateLayout
    ? new THREE.Box3(originalBox.min.clone().multiplyScalar(scale), originalBox.max.clone().multiplyScalar(scale))
    : new THREE.Box3().setFromObject(room);
  const center = scaledBox.getCenter(new THREE.Vector3());
  room.position.sub(new THREE.Vector3(center.x, scaledBox.min.y, center.z));
  room.updateMatrixWorld(true);

  const sourceNode = name => {
    let result;
    room.traverse(node => { if (node.name === name || node.userData.name === name) result = node; });
    return result;
  };
  let table = privateRoom ? null : sourceNode('Plane.104_dask_0');
  if (!privateRoom && !table) throw new Error('未找到原模型的 table 节点');
  // Calibration lives in scene extras, not hidden old geometry.
  const privateTableBox = privateLayout ? new THREE.Box3(
    new THREE.Vector3(...privateLayout.tableBounds[0]).multiplyScalar(scale).add(room.position),
    new THREE.Vector3(...privateLayout.tableBounds[1]).multiplyScalar(scale).add(room.position),
  ) : null;
  const stools = saloon
    ? ['Plane.014_sit_0', 'Plane.061_sit_0', 'Plane.092_sit_0'].map(sourceNode)
    : (privateRoom ? ['Group1', 'Group15', 'Group8'] : ['stool', 'stool1', 'stool2']).map(name => room.getObjectByName(name));
  if (stools.some(node => !node)) throw new Error('未找到原模型的三张凳子');
  const replacementState = { active: false };
  const tableBox = new THREE.Box3().setFromObject(table);
  const tableCenter = tableBox.getCenter(new THREE.Vector3());
  const tableSize = tableBox.getSize(new THREE.Vector3());
  const roomBox = privateLayout
    ? new THREE.Box3(originalBox.min.clone().multiplyScalar(scale).add(room.position), originalBox.max.clone().multiplyScalar(scale).add(room.position))
    : new THREE.Box3().setFromObject(room);
  const roomCenter = roomBox.getCenter(new THREE.Vector3());
  const stoolCenters = stools.map(node => new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3()));
  // stool: player; stool1/stool2: left/right opponents. Round seats have no backrest.
  const surface = new THREE.Vector3(tableCenter.x, tableBox.max.y, tableCenter.z);
  const seat = stoolCenters[0]?.clone() ?? surface.clone().add(new THREE.Vector3(0,0,0.9));
  seat.y = tableBox.max.y + 0.48;
  const direction = seat.clone().sub(surface); direction.y = 0; direction.normalize();
  const opposite = surface.clone().addScaledVector(direction, -Math.max(tableSize.x, tableSize.z) * 0.85);
  opposite.y = seat.y;
  const worldPoint = xyz => new THREE.Vector3(...xyz).multiplyScalar(scale).add(room.position);
  let saloonLighting;
  if (saloon) {
    const { createSaloonLighting } = await import('./saloon-lighting.js');
    saloonLighting = await createSaloonLighting({ scene, room, renderer, worldPoint });
  } else {
    const light = new THREE.PointLight(0xffe6c7, 5, 8, 2);
    light.position.copy(surface).add(new THREE.Vector3(0, 1.3, 0));
    scene.add(light);
  }
  document.querySelector('[data-view="interior"]').hidden = !saloon;

  function setView(view) {
    camera.fov = view === 'room' ? 55 : 65;
    camera.updateProjectionMatrix();
    if (view === 'interior' && saloon) {
      camera.fov = 52;
      camera.updateProjectionMatrix();
      camera.position.copy(worldPoint([300, 280, 500]));
      controls.target.copy(worldPoint([100, 170, -400]));
    } else if (view === 'room') {
      const size = roomBox.getSize(new THREE.Vector3());
      camera.position.copy(roomCenter).add(new THREE.Vector3(size.x * 0.7, size.y * 1.8, size.z * 0.85));
      controls.target.copy(roomCenter);
    } else if (view === 'table') {
      camera.position.copy(surface).add(new THREE.Vector3(0, 1.3, 0.7));
      controls.target.copy(surface);
    } else {
      camera.position.copy(view === 'opposite' ? opposite : seat);
      controls.target.copy(surface).add(new THREE.Vector3(0, 0.08, 0));
    }
    controls.update();
    render();
  }
  function render() { renderer.render(scene, camera); }
  function resize() {
    // Balanced defaults cap raster work even on a 4K/high-DPI display.
    const quality = document.querySelector('#quality').value;
    saloonLighting?.setQuality(quality);
    const cap = quality === 'low' ? 1100 : quality === 'high' ? 2200 : 1600;
    const ratio = Math.min(1, cap / innerWidth, cap * 0.625 / innerHeight);
    renderer.setSize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio), false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    render();
  }
  window.addEventListener('resize', resize);
  document.querySelector('#quality').addEventListener('change', resize);
  document.querySelectorAll('[data-view]').forEach(button => {
    button.disabled = false;
    button.addEventListener('click', () => setView(button.dataset.view));
  });
  document.querySelector('#exposure').addEventListener('input', event => {
    renderer.toneMappingExposure = Number(event.target.value);
    render();
  });
  resize();
  setView('seat');
  status.textContent = '原桌椅环境预览 · 左键旋转 / 右键平移 / 滚轮缩放';
  window.__doudizhuPreview = {
    setView,
    sceneId: saloon ? 'saloon' : 'private',
    replacement: replacementState,
    lighting: () => saloonLighting?.diagnostics() ?? null,
    stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, width: renderer.domElement.width, height: renderer.domElement.height }),
    table: { size: tableSize.toArray(), top: tableBox.max.y, center: tableCenter.toArray() },
    furniture: [table, ...stools].map(node => {
      const box = new THREE.Box3().setFromObject(node);
      return { name: node.name, min: box.min.toArray(), max: box.max.toArray() };
    }),
    hiddenProps: [],
    materialChecks: [...fixedMaterials].map(m => ({ name: m.name, transparent: m.transparent, transmission: m.transmission ?? 0 })),
    stools: stoolCenters.map(p => p.toArray()),
    roomSize: roomBox.getSize(new THREE.Vector3()).toArray(),
  };
  window.__doudizhuReady = true;
}
