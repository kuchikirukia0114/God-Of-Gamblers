import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

// Shared room rendering; callers own page UI and game-specific diagnostics.
export async function createStrangerRoom({ gameplay = false, mount, qualityInput, exposureInput, viewButtons = [] }) {
  const sceneId = 'stranger-props';
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const defaultExposure = gameplay ? 0.48 : 1.1;
  renderer.toneMappingExposure = defaultExposure;
  mount.prepend(renderer.domElement);
  exposureInput.value = String(defaultExposure);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x24262d);
  const camera = new THREE.PerspectiveCamera(65, 1, 0.03, 100);
  let renderCount = 0;
  const controls = new OrbitControls(camera, renderer.domElement);
  if (gameplay) controls.enabled = false;
  controls.minDistance = 0.15;
  controls.maxDistance = 25;
  controls.addEventListener('change', render);
  const model = await new GLTFLoader().loadAsync('./assets/rooms/stranger-props.glb');
  const room = model.scene;
  scene.add(room);
  const materials = new Set();
  let meshes = 0;
  room.traverse(node => {
    if (!node.isMesh) return;
    meshes++;
    node.castShadow = true;
    node.receiveShadow = true;
    for (const m of Array.isArray(node.material) ? node.material : [node.material]) {
      materials.add(m);
      for (const value of Object.values(m)) if (value?.isTexture) value.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    }
  });
  const box = new THREE.Box3().setFromObject(room);
  const center = box.getCenter(new THREE.Vector3());
  const pmrem = new THREE.PMREMGenerator(renderer);
  const hdr = await new RGBELoader().loadAsync('./assets/env/room.hdr');
  scene.environment = pmrem.fromEquirectangular(hdr).texture;
  scene.environmentIntensity = 0.35;
  hdr.dispose();
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight(0xc5d5ed, 0x56402d, 0.65));
  const sun = new THREE.DirectionalLight(0xffe3ba, 2);
  sun.position.set(-5, 7, 2);
  sun.target.position.set(0, 0.8, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 0.5, far: 25 });
  sun.shadow.normalBias = 0.025;
  scene.add(sun, sun.target);
  for (const x of [-2, 2]) {
    const fill = new THREE.PointLight(0xffd6a3, 7, 8, 2);
    fill.position.set(x, 2.3, 0.6);
    scene.add(fill);
  }
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  let quality;
  function resize() {
    const next = qualityInput.value;
    if (quality !== next) {
      quality = next;
      renderer.shadowMap.enabled = gameplay ? next === 'high' : next !== 'low';
      renderer.shadowMap.needsUpdate = renderer.shadowMap.enabled;
      for (const m of materials) m.needsUpdate = true;
    }
    const cap = quality === 'low' ? 1100 : quality === 'high' ? 2200 : gameplay ? 1320 : 1600;
    const ratio = Math.min(gameplay && quality === 'high' ? 1.5 : 1, cap / innerWidth, cap * 0.625 / innerHeight);
    renderer.setSize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio), false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    render();
  }
  function setView(view) {
    camera.fov = view === 'room' ? 55 : 65;
    if (view === 'room') {
      camera.position.copy(center).add(new THREE.Vector3(8, 9, 10));
      controls.target.copy(center);
    } else if (view === 'table') {
      // Room overview, not a poker-table view: no gameplay furniture was added.
      camera.position.set(0, 2.65, 1.8);
      controls.target.set(0, 0.45, -0.2);
    } else if (view === 'opposite') {
      camera.position.set(0, 1.65, 0.6);
      controls.target.set(2.4, 1.3, 2.8);
    } else {
      camera.position.set(0, 1.65, 0.6);
      controls.target.set(-1.8, 1.3, -2.5);
    }
    camera.updateProjectionMatrix();
    controls.update();
    render();
  }
  function render() { renderer.render(scene, camera); renderCount++; }
  viewButtons.find(button => button.dataset.view === 'seat').textContent = gameplay ? '回正视角' : '室内视角';
  viewButtons.find(button => button.dataset.view === 'table').textContent = '室内俯视';
  viewButtons.find(button => button.dataset.view === 'interior').hidden = gameplay;
  viewButtons.forEach(button => {
    button.disabled = false;
    button.addEventListener('click', () => setView(button.dataset.view));
  });
  qualityInput.addEventListener('change', resize);
  exposureInput.addEventListener('input', event => {
    renderer.toneMappingExposure = Number(event.target.value);
    render();
  });
  window.addEventListener('resize', resize);
  resize();
  setView('seat');
  const api = {
    sceneId, setView, meshCount: meshes, gameplayConnected: gameplay,
    scene, camera, renderer, requestRender: render,
    setPlayerView(position, target) { camera.position.set(...position); camera.lookAt(...target); render(); },
    renderCount: () => renderCount,
    roomSize: box.getSize(new THREE.Vector3()).toArray(),
    lighting: () => ({ environment: Boolean(scene.environment), shadows: renderer.shadowMap.enabled, shadowUpdatesAutomatic: false }),
    stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, width: renderer.domElement.width, height: renderer.domElement.height }),
  };
  if (gameplay) {
    // Fixed eye position: dragging empty background turns the head, not the room.
    const eye = new THREE.Vector3(-1.93, 1.05, .06);
    const homeYaw = -Math.PI/2;
    let yaw = homeYaw, pitch = -0.54, drag = null, lastLookAt = 0, lookRaf = 0;
    function applyCameraLook() {
      camera.position.copy(eye);
      camera.lookAt(eye.x - Math.sin(yaw)*Math.cos(pitch), eye.y + Math.sin(pitch), eye.z - Math.cos(yaw)*Math.cos(pitch));
    }
    function look(immediate = false) {
      applyCameraLook();
      const now = performance.now();
      if (immediate || now - lastLookAt >= 14) {
        if (lookRaf) { cancelAnimationFrame(lookRaf); lookRaf = 0; }
        lastLookAt = now;
        render();
      } else if (!lookRaf) {
        lookRaf = requestAnimationFrame(t => { lookRaf = 0; lastLookAt = t; render(); });
      }
    }
    const canvas = renderer.domElement;
    canvas.addEventListener('pointerdown', e => { if(e.button!==0)return;drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      if(!drag)return;
      yaw -= (e.clientX-drag[0])*0.004;
      pitch = THREE.MathUtils.clamp(pitch-(e.clientY-drag[1])*0.004,-0.85,0.85);
      drag=[e.clientX,e.clientY];look(false);
    });
    const stop=()=>{drag=null;};
    canvas.addEventListener('pointerup',stop);canvas.addEventListener('pointercancel',stop);
    api.setPreviewView = (position, target) => {
      stop();
      if (!position) {
        eye.set(-1.93, 1.05, .06); yaw = homeYaw; pitch = -.54;
      } else {
        eye.set(...position);
        const direction = new THREE.Vector3(...target).sub(eye).normalize();
        yaw = Math.atan2(-direction.x, -direction.z);
        pitch = Math.asin(direction.y);
      }
      look(true);
    };
    viewButtons.find(button => button.dataset.view === 'seat')?.addEventListener('click', () => api.setPreviewView());
    look(true);
  }
  return api;
}
