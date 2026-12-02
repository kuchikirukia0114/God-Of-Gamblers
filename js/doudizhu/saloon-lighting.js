import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

// Saloon-only presentation. No changes to source GLB or other scene lighting.
export async function createSaloonLighting({ scene, room, renderer, worldPoint }) {
  const removed = [];
  const tableware = [];
  const wood = new Set();
  room.traverse(node => {
    if (!node.isMesh) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    if (materials.some(m => m.name === 'vedro')) removed.push(node);
    if (materials.some(m => ['clay', 'vase.1', 'vase.2', 'egg.1', 'steak'].includes(m.name))) tableware.push(node);
    node.receiveShadow = true;
    // Glass must not become an opaque sheet in the shadow pass. Tiny props
    // need not cast shadows across the whole building either.
    const box = new THREE.Box3().setFromObject(node);
    const size = box.getSize(new THREE.Vector3());
    node.castShadow = !materials.some(m => m.transparent || m.emissive?.getHex() > 0)
      && Math.max(size.x, size.y, size.z) > 0.14;
    for (const m of materials) {
      if (wood.has(m)) continue;
      wood.add(m);
      // Keep the original color maps, metalness and glass. Only balance lacquer
      // against the new HDR so broad tabletops aren't flat or mirror-like.
      if (m.name === 'dask' || m.name === 'ends') m.roughness = 0.52;
      if (m.name === 'wood.text.dark') m.roughness = 0.36;
    }
  });
  for (const node of removed) node.removeFromParent();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const hdr = await new RGBELoader().loadAsync('./assets/env/room.hdr');
  const environment = pmrem.fromEquirectangular(hdr);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.14;
  hdr.dispose();
  pmrem.dispose();

  scene.add(new THREE.HemisphereLight(0xc6d4e6, 0x3d281b, 0.18));
  const sunlight = new THREE.DirectionalLight(0xffe4bc, 2.3);
  sunlight.position.copy(worldPoint([-1500, 1550, 1150]));
  sunlight.target.position.copy(worldPoint([300, 0, -150]));
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.set(2048, 2048);
  Object.assign(sunlight.shadow.camera, { left: -9, right: 9, top: 11, bottom: -11, near: 0.5, far: 35 });
  sunlight.shadow.bias = -0.00015;
  sunlight.shadow.normalBias = 0.025;
  sunlight.shadow.camera.updateProjectionMatrix();
  scene.add(sunlight, sunlight.target);

  // Local warm fill near the actual room interior, not a point light above the camera/table.
  const barLight = new THREE.PointLight(0xffc17f, 3, 10, 2);
  barLight.position.copy(worldPoint([200, 400, -650]));
  scene.add(barLight);
  const roomFill = new THREE.PointLight(0xffd9a3, 2, 9, 2);
  roomFill.position.copy(worldPoint([350, 440, 450]));
  scene.add(roomFill);

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Static room: camera movement does not require redrawing shadow geometry.
  renderer.shadowMap.autoUpdate = false;
  let quality = '';
  function setQuality(next) {
    if (next === quality) return;
    quality = next;
    renderer.shadowMap.enabled = next !== 'low';
    renderer.shadowMap.needsUpdate = true;
    room.traverse(node => {
      if (!node.isMesh) return;
      for (const m of (Array.isArray(node.material) ? node.material : [node.material])) m.needsUpdate = true;
    });
  }
  return {
    setQuality,
    diagnostics: () => ({
      removed: removed.map(node => node.userData.name ?? node.name),
      remainingBuckets: (() => { let n=0; room.traverse(node=>{if(node.isMesh && (Array.isArray(node.material)?node.material:[node.material]).some(m=>m.name==='vedro'))n++;}); return n; })(),
      tablewareRemaining: tableware.filter(node => node.parent).length,
      environment: Boolean(scene.environment),
      shadows: renderer.shadowMap.enabled,
      shadowUpdatesAutomatic: renderer.shadowMap.autoUpdate,
    }),
  };
}
