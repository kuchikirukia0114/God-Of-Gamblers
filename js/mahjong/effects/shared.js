import {
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  TextureLoader,
} from 'three';

/**
 * 所有役满演出统一使用的真实麻将牌缩放。
 * 牌型模块只能调整布局与相机，不应再各自定义牌的基础尺寸。
 */
export const EFFECT_TILE_SCALE = 5.2;

export const YAKUMAN_BACKGROUND = Object.freeze({
  common: new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_beijing_xiugai01.png', import.meta.url).href,
  kokushi: new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_guoshi_beijing.png', import.meta.url).href,
  daisangen: new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_dasanyuan_beijing.png', import.meta.url).href,
  daisuushii: new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_dasixi_beijing.png', import.meta.url).href,
  shousuushii: new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_dasixi_beijing.png', import.meta.url).href,
  ryuuiisou: new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_lvyise_beijing.png', import.meta.url).href,
  suuankou: new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_sianke_beijing.png', import.meta.url).href,
  suuankouTanki: new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_sianke_beijing.png', import.meta.url).href,
  suukantsu: new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_sigangzi_beijing01.png', import.meta.url).href,
  tenhou: new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_tianhe_beijing.png', import.meta.url).href,
  tsuuiisou: new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_ziyise_beijing.png', import.meta.url).href,
});

/** 创建役满演出共用的透视相机、无边大地面和独立场景。 */
export function createEffectStage({ floorColor = null } = {}) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.05, 20);
  camera.position.set(0, 1.12, 2.45);
  camera.lookAt(0, 0.24, -0.08);

  let floorGeometry = null;
  let floorMaterial = null;
  if (floorColor != null) {
    floorGeometry = new PlaneGeometry(40, 40);
    floorMaterial = new MeshStandardMaterial({
      color: floorColor,
      roughness: 0.94,
      metalness: 0,
    });
    const floor = new Mesh(floorGeometry, floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -0.002, -8);
    scene.add(floor);
  }

  return {
    scene,
    camera,
    resize(width, height) {
      camera.aspect = Math.max(1, width) / Math.max(1, height);
      camera.updateProjectionMatrix();
    },
    dispose() {
      floorGeometry?.dispose();
      floorMaterial?.dispose();
    },
  };
}

/**
 * 创建仅供当前演出使用的真实牌件，并克隆材质以隔离正式牌桌。
 * configureMaterial 可按牌型关闭环境反射等，不会污染牌工厂共享材质。
 */
export function createEffectTiles({ stage, scene, faces, configureMaterial }) {
  const group = new Group();
  scene.add(group);
  const materials = new Set();
  const pool = [];
  const pieces = [];
  const addPiece = (face) => {
    const piece = stage.tiles.create(face);
    piece.group.visible = false;
    piece.group.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = false;
      node.receiveShadow = false;
      const source = Array.isArray(node.material) ? node.material : [node.material];
      const isolated = source.map((material) => {
        const copy = material.clone();
        configureMaterial?.(copy);
        materials.add(copy);
        return copy;
      });
      node.material = Array.isArray(node.material) ? isolated : isolated[0];
    });
    group.add(piece.group);
    pool.push(piece);
    return piece;
  };
  faces.forEach(face => addPiece(face));
  pieces.push(...pool);

  function setFaces(nextFaces) {
    const requested = Array.isArray(nextFaces) && nextFaces.length ? nextFaces : faces;
    while (pool.length < requested.length) addPiece(requested[pool.length] ?? faces[0]);
    pool.forEach((piece, index) => {
      piece.group.visible = false;
      if (index < requested.length) piece.setFace(requested[index]);
    });
    // 保持同一个数组对象，已有的 const { pieces } 解构仍能看到当前活动牌池。
    pieces.splice(0, pieces.length, ...pool.slice(0, requested.length));
    return pieces;
  }

  return {
    group,
    pieces,
    setFaces,
    dispose() {
      pool.forEach(piece => piece.dispose());
      materials.forEach(material => material.dispose());
    },
  };
}

/** 正式和牌传入物理牌时取真实牌面；测试面板未传时保留各动画示例。 */
export function effectFaces(options, fallbackFaces) {
  const faces = options?.tiles
    ?.map(tile => tile?.face)
    .filter(Boolean);
  return faces?.length ? faces : fallbackFaces;
}

/** 按相同牌面分组；对子可放最后，且可把真实和牌张放到组内最后。 */
export function groupPhysicalTiles(tiles, { pairLast = true, winningTileId = null } = {}) {
  if (!Array.isArray(tiles) || !tiles.length) return [];
  const groups = new Map();
  tiles.forEach((tile) => {
    if (!tile?.face) return;
    const key = tile.face[0] === '0' ? `5${tile.face[1]}` : tile.face;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tile);
  });
  const faceOrder = (group) => {
    const face = group[0]?.face ?? '9z';
    const suit = { m: 0, p: 1, s: 2, z: 3 }[face[1]] ?? 4;
    const rank = Number(face[0] === '0' ? 5 : face[0]);
    return suit * 10 + rank;
  };
  const list = [...groups.values()];
  list.sort((a, b) => {
    const pairOrder = pairLast ? Number(a.length === 2) - Number(b.length === 2) : 0;
    return pairOrder || faceOrder(a) - faceOrder(b);
  });
  list.forEach((group) => {
    const winning = group.findIndex(tile => tile.id === winningTileId);
    if (winning >= 0 && winning !== group.length - 1) group.push(group.splice(winning, 1)[0]);
  });
  return list;
}

/** 根据动态分组生成一排牌所需的组起点。 */
export function groupStarts(groups) {
  const starts = [];
  let offset = 0;
  groups.forEach((group, index) => {
    if (index > 0) starts.push(offset);
    offset += group.length;
  });
  return starts;
}

/**
 * 创建役满演出场景背景图。
 *
 * 使用 scene.background 而不是 DOM 或 3D 平面：它永远在所有牌件后面，
 * 不参与深度测试，也不会被地面平面遮挡。
 */
export function createEffectSceneBackground(scene, src) {
  const fallback = scene.background;
  let visible = false;
  const texture = new TextureLoader().load(src, (loaded) => {
    loaded.colorSpace = SRGBColorSpace;
    if (visible) scene.background = loaded;
  });
  texture.colorSpace = SRGBColorSpace;

  function setVisible(nextVisible) {
    const show = Boolean(nextVisible);
    if (show === visible) return;
    visible = show;
    scene.background = show ? texture : fallback;
  }

  return {
    texture,
    setVisible,
    dispose() {
      setVisible(false);
      texture.dispose();
    },
  };
}

/** 创建牌型自己的DOM标题层。 */
export function createEffectRoot(host, className, html) {
  const root = document.createElement('div');
  root.className = className;
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = html;
  host.appendChild(root);
  return root;
}

/**
 * 给任意役满效果增加统一的“真实和牌飞出牌桌”前奏。
 * 包装器只驱动 live-board 的展示位移，不改牌的归属、规则快照或牌型数据。
 */
export function createWinningTileFlightEffect(effect, {
  stage,
  host,
  flightDuration = 1400,
  postExitDelay = 180,
} = {}) {
  let flightActive = false;
  let innerActive = false;
  let startedAt = 0;
  let exitedAt = null;
  let winningSeat = 0;
  let winningTileId = null;
  let resolvePlay = null;
  let playToken = 0;
  let activeToken = 0;
  const blocker = document.createElement('div');
  blocker.className = 'mj-effect-flight-blocker';
  blocker.setAttribute('aria-hidden', 'true');
  host?.appendChild(blocker);

  function restoreWinningTile() {
    stage.board.setWinningTileEffect?.(winningSeat, null);
  }

  function stop() {
    playToken += 1;
    flightActive = false;
    innerActive = false;
    effect.stop();
    restoreWinningTile();
    blocker.classList.remove('is-active');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function play(options = {}) {
    stop();
    winningSeat = Math.max(0, Math.min(3, Number(options.seat) || 0));
    winningTileId = options.tileId ?? null;
    const available = stage.board.setWinningTileEffect?.(
      winningSeat,
      0,
      winningTileId,
    );
    if (!available) {
      restoreWinningTile();
      return null;
    }
    activeToken = playToken;
    flightActive = true;
    blocker.classList.add('is-active');
    startedAt = performance.now();
    exitedAt = null;
    stage.requestRender();
    return new Promise((resolve) => {
      resolvePlay = resolve;
    });
  }

  function tick(now) {
    if (flightActive) {
      const elapsed = now - startedAt;
      stage.board.setWinningTileEffect?.(
        winningSeat,
        Math.min(3, elapsed / flightDuration),
        winningTileId,
      );
      if (exitedAt === null && stage.board.isWinningTileOffscreen?.(winningSeat, stage.camera)) {
        exitedAt = now;
      }
      if (exitedAt !== null && now - exitedAt >= postExitDelay) {
        flightActive = false;
        innerActive = true;
        blocker.classList.remove('is-active');
        const token = activeToken;
        const playback = effect.play(pendingOptions);
        Promise.resolve(playback).then(() => {
          if (!innerActive || token !== activeToken || token !== playToken) return;
          innerActive = false;
          restoreWinningTile();
          resolvePlay?.();
          resolvePlay = null;
        });
      }
      return true;
    }
    return innerActive ? effect.tick(now) : false;
  }

  let pendingOptions = {};
  const start = (options = {}) => {
    pendingOptions = options;
    return play(options);
  };

  return {
    scene: effect.scene,
    camera: effect.camera,
    opaque: effect.opaque,
    clearColor: effect.clearColor,
    get visible() { return innerActive && effect.visible !== false; },
    resize: effect.resize,
    tick,
    play: start,
    stop,
    dispose() { stop(); effect.dispose(); blocker.remove(); },
  };
}
