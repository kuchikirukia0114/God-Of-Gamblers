/**
 * 麻将舞台总装。
 *
 * 独立于扑克的 original-runtime：
 *   扑克那套带着 perf / theme / bus / texture 一整套 core 服务，
 *   引进来会把麻将和扑克耦死，改一边影响另一边。
 *   麻将自己建 WebGLRenderer 只多几十行，但彻底独立。
 *   21 点和德州的房间、桌子、镜头一行不动。
 *
 * 渲染策略：按需渲染（on-demand）。
 *   麻将是回合制，静止时画面不变，没必要 60fps 空转。
 *   只在相机动、换材质、窗口缩放时重画，风扇不会吹。
 */

import {
  Scene,
  PerspectiveCamera,
  OrthographicCamera,
  WebGLRenderer,
  WebGLRenderTarget,
  ACESFilmicToneMapping,
  SRGBColorSpace,
  PCFSoftShadowMap,
  Color,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import {
  VIEWS, TABLE, SKY, LIGHT_MODES, DEFAULT_LIGHT_MODE, tableCamera, SEAT_ANGLES,
} from './layout.js';
import { createSkinLibrary } from './skin.js';
import { createRoom } from './room.js';
import { createProps } from './props.js';
import { createMahjongTable } from './table.js';
import { createLighting } from './lighting.js';
import { createSky } from './sky.js';
import { createTileFactory } from './view3d/tile-mesh.js';
import { createBoard } from './view3d/board.js';
import { createHandHud } from './view3d/hand-hud.js';
import { createLiveBoard } from './view3d/live-board.js';
import { createFpsMeter } from './hud/fps-meter.js';

/**
 * 房间背景使用独立的低分辨率缓冲；麻将桌、牌和 HUD 始终保持全分辨率。
 * 0.35 表示宽高为原来的 35%，背景片元量约为全分辨率的 12%。
 */
const BACKGROUND_SCALE = 0.35;
const FOREGROUND_LAYER = 0;
const BACKGROUND_LAYER = 1;

/**
 * 默认外观。
 *
 * 房间已定稿，材质全部由 GLB 模型自己提供，不再出现在外观里。
 * 这里只剩桌子和镜头/亮度。
 */
export const DEFAULT_LOOK = {
  wood: 'wood-008',
  mat: 'mat-fabric-030',
  matColor: '#175c38',
  /**
   * 屋外天空。
   *
   * env 那一项留着当「关掉天空时的纯反射源」，两者不是一回事：
   * sky 会同时决定天空球和 scene.environment，env 只在 sky='off' 时生效。
   */
  sky: SKY.source,
  skyRotation: SKY.rotationDeg,

  /**
   * 照明模式：daylight（屋外天光）/ lamp（关窗开灯）。
   *
   * 两者互斥，因为物理上不共存——白天靠障子采光不开灯，
   * 天黑才点灯而此时窗外是暗的。参数表在 layout.js 的 LIGHT_MODES。
   */
  lightMode: DEFAULT_LIGHT_MODE,

  /**
   * 环境反射强度。
   *
   * 初值取自照明模式（白天 0.65 / 夜晚 0.08），之后可用面板滑块微调。
   * SKY.envIntensity 只是模式表缺失时的兜底。
   */
  envIntensity: LIGHT_MODES[DEFAULT_LIGHT_MODE]?.envIntensity ?? SKY.envIntensity,
  env: SKY.fallbackEnv,
  brightness: 1,
  view: 'table',
  tileFace: '1s',
  tileBack: 'amber',
};

/**
 * 不允许 localStorage 旧值覆盖的最终固定项。
 *
 * mat / matColor 已定稿：桌垫恒为 Fabric030 的织纹配墨绿实色。
 * 写在这里而不是只改默认值，是因为浏览器里可能存着旧的选择，
 * 只改默认值的话老用户刷新后仍是旧颜色。
 *
 * 木材未固定：候选收敛为 wood-008 / wood-026 两套，仍可在面板切换。
 */
export const FIXED_LOOK = Object.freeze({
  mat: 'mat-fabric-030',
  matColor: '#175c38',
  tileBack: 'amber',
});

export async function createMahjongStage(host, look = {}, { live = false } = {}) {
  const state = { ...DEFAULT_LOOK, ...look };

  /* ═════ 容器 ═════ */

  const container = document.createElement('div');
  container.className = 'mj-stage';
  host.appendChild(container);
  const doraFx = document.createElement('div');
  doraFx.className = 'mj-dora-fx';
  container.appendChild(doraFx);
  let doraFxCount = 0;

  /* ═════ 渲染器 ═════ */

  /** 全分辨率时的像素比。封顶 2：再高画质提升看不出，开销却接着涨 */
  const basePixelRatio = Math.min(window.devicePixelRatio || 1, 2);

  const renderer = new WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(basePixelRatio);
  /*
   * 关掉自动清屏：手牌 HUD 要在牌桌之上再画一遍，
   * 自动清屏会把第一遍的结果抹掉。清屏改由 requestRender 手动做。
   */
  renderer.autoClear = false;
  renderer.outputColorSpace = SRGBColorSpace;
  // ACES 能把高光压住，不然吊灯下的桌面容易一块惨白
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  container.appendChild(renderer.domElement);

  /* ═════ 场景与相机 ═════ */

  const scene = new Scene();
  scene.background = new Color(0x14110d);

  const camera = new PerspectiveCamera(46, 1, 0.05, 40);

  /* ═════ 按需渲染状态 ═════ */

  // 必须在 loadEnv / applyView 之前初始化：两者成功后都会 requestRender。
  // let 有暂时性死区，晚声明会在首屏触发 ReferenceError。
  let pending = false;
  let disposed = false;

  let shadowDirty = true;
  const savedClearColor = new Color();


  /*
   * 手牌 HUD 层。
   *
   * 提前用 let 声明、稍后再赋值：它要等牌工厂 await 完才能建，
   * 而材质库和首个视角在那之前就会触发渲染。
   * 所以 requestRender 里必须容忍它还不存在。
   */
  let handHud = null;
  let board = null;
  let effectLayer = null;

  /*
   * 背景先画进低分辨率纹理，再由全屏四边形铺到最终画布；随后清深度，
   * 以全分辨率叠加麻将桌。这样牌面、桌心文字与自家手牌不会被降采样。
   */
  const backgroundTarget = new WebGLRenderTarget(1, 1, { depthBuffer: true });
  backgroundTarget.texture.colorSpace = SRGBColorSpace;
  backgroundTarget.texture.name = 'mahjong-room-low-resolution';
  const compositeScene = new Scene();
  const compositeCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const compositeGeometry = new PlaneGeometry(2, 2);
  const compositeMaterial = new MeshBasicMaterial({
    map: backgroundTarget.texture,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const compositeQuad = new Mesh(compositeGeometry, compositeMaterial);
  compositeQuad.frustumCulled = false;
  compositeScene.add(compositeQuad);


  function syncDoraFx() {
    if (!live || !board?.getDoraScreenQuads) return;
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const quads = board.getDoraScreenQuads(camera, width, height);
    while (doraFxCount < quads.length) {
      const fx = document.createElement('i');
      doraFx.appendChild(fx);
      doraFxCount++;
    }
    [...doraFx.children].forEach((fx, index) => {
      const quad = quads[index];
      if (!quad) return void (fx.hidden = true);
      fx.hidden = false;
      const xs = quad.map(p => p.x), ys = quad.map(p => p.y);
      const left = Math.min(...xs), top = Math.min(...ys);
      const width = Math.max(...xs) - left, height = Math.max(...ys) - top;
      if (width < 2 || height < 2) return void (fx.hidden = true);
      fx.style.left = `${left}px`;
      fx.style.top = `${top}px`;
      fx.style.width = `${width}px`;
      fx.style.height = `${height}px`;
      fx.style.clipPath = `polygon(${quad.map(p =>
        `${((p.x - left) / width) * 100}% ${((p.y - top) / height) * 100}%`).join(',')})`;
    });
  }

  function requestRender() {
    if (pending || disposed) return;
    pending = true;
    requestAnimationFrame((now) => {
      pending = false;
      if (disposed) return;
      fps.begin();
      const boardAnimating = board?.tick?.(now) ?? false;
      const effectAnimating = effectLayer?.tick?.(now) ?? false;
      const animating = boardAnimating || effectAnimating;
      // 动画期间复用上一张阴影贴图；全部停止后只重算一次。
      if (animating) shadowDirty = true;
      else if (shadowDirty) {
        renderer.shadowMap.needsUpdate = true;
        shadowDirty = false;
      }
      /*
       * 不透明演出可见时只画演出层。
       *
       * 不能先画完整和室再清屏：虽然 renderer.info 最后只显示演出层的
       * 43 calls，但 GPU 已经白画了一遍房间、桌子和全部麻将牌，
       * 帧成本仍包含那一遍。国士舞台完全遮住背景时直接短路主场景。
       */
      const effectVisible = effectLayer && effectLayer.visible !== false;
      const opaqueEffect = effectVisible && effectLayer.opaque;
      if (opaqueEffect) {
        renderer.getClearColor(savedClearColor);
        const previousAlpha = renderer.getClearAlpha();
        renderer.setClearColor(effectLayer.clearColor ?? 0x07080a, 1);
        renderer.clear(true, true, true);
        renderer.render(effectLayer.scene, effectLayer.camera);
        renderer.setClearColor(savedClearColor, previousAlpha);
      } else {
        /* 低分辨率房间层：天空、和室和装饰摆件。 */
        const previousBackground = scene.background;
        camera.layers.set(BACKGROUND_LAYER);
        renderer.setRenderTarget(backgroundTarget);
        renderer.clear();
        renderer.render(scene, camera);

        /* 把低分辨率背景放大到全尺寸画布。 */
        renderer.setRenderTarget(null);
        renderer.clear(true, true, true);
        renderer.render(compositeScene, compositeCamera);

        /*
         * 全分辨率麻将桌层。scene.background 必须暂时清掉，否则第二遍 render
         * 会用纯色覆盖刚合成的房间；深度清掉后桌子正常盖在背景上。
         */
        renderer.clearDepth();
        scene.background = null;
        camera.layers.set(FOREGROUND_LAYER);
        renderer.render(scene, camera);
        scene.background = previousBackground;
        if (handHud) {
          renderer.clearDepth();
          renderer.render(handHud.scene, handHud.camera);
        }
        if (effectVisible) {
          renderer.clearDepth();
          renderer.render(effectLayer.scene, effectLayer.camera);
        }
      }
      // 对外暴露的相机保持默认前景层，避免拾取和诊断看到临时背景层状态。
      camera.layers.set(FOREGROUND_LAYER);
      // 不透明舞台覆盖期间无需继续计算被遮住的宝牌DOM投影。
      if (!opaqueEffect) syncDoraFx();
      fps.end();
      if (animating) requestRender();
    });
  }

  /* ═════ 帧率仪表 ═════ */

  /*
   * 位置有讲究：必须在**第一次调用** requestRender 之前建好。
   *
   * requestRender 是函数声明，可以先引用后定义；但 fps 是 const，
   * 有暂时性死区。下面的材质库和首个视角都会触发渲染，
   * 所以仪表得在它们之前就位。
   */
  const fps = createFpsMeter({
    renderer,
    container,
    getExtra: () => {
      const px = renderer.getPixelRatio();
      return `牌底 ${state.tileBack}\n桌牌全分辨率 ${px}×\n房间背景 ${BACKGROUND_SCALE}×`;
    },
  });

  /* ═════ 材质库 ═════ */

  const skin = await createSkinLibrary({
    renderer,
    onTextureReady: requestRender,
  });

  /* ═════ 内容 ═════ */

  const anisotropy = renderer.capabilities.getMaxAnisotropy();

  /*
   * 和室与摆件都是外部 GLB，加起来近 30MB。
   *
   * 不串行等：摆件的下载与房间无关，只有「贴墙定位」那一步需要房间到位。
   * 所以把房间的 Promise 交给 createProps，让它自己在内部等。
   */
  const roomReady = createRoom({ scene, anisotropy });
  const props = await createProps({ scene, roomReady, anisotropy });
  const room = await roomReady;

  /** 根节点本身的 layer 不会自动覆盖所有子网格，因此整棵子树都要设置。 */
  function setObjectLayer(root, layer) {
    root.traverse(object => object.layers.set(layer));
  }

  setObjectLayer(room.group, BACKGROUND_LAYER);
  setObjectLayer(props.group, BACKGROUND_LAYER);

  const table = createMahjongTable({ scene, skin, state });
  // renderer 是为了换投影灯之后推一次 shadowMap.needsUpdate
  const lighting = createLighting({ scene, renderer, state });
  // 同一组灯同时照亮低分辨率房间和全分辨率麻将桌。
  lighting.group.traverse((object) => {
    object.layers.enable(BACKGROUND_LAYER);
    // 阴影相机不在灯光的 children 树中，要单独开放背景层，否则摆件不投影。
    object.shadow?.camera?.layers.enable(BACKGROUND_LAYER);
  });

  /* ═════ 摆盘 ═════ */

  /**
   * 一局静态牌面：四道牌山、四家手牌、四家牌河。
   *
   * 牌数严格是 136 张，由 core/wall.js 自己校验。
   * 「牌面」下拉框改的是自家摸上来那一张（摆在手牌右侧、留了空隙那张）。
   */
  const tiles = await createTileFactory({ anisotropy, back: state.tileBack });
  board = (live ? createLiveBoard : createBoard)({
    tiles,
    anisotropy,
    invalidateShadow: () => { shadowDirty = true; },
    // 桌心计分盘的字体加载完会重画贴图，按需渲染得补一帧
    onReady: requestRender,
    // 头像牌边框与桌子共用同一套木材。
    skin,
    wood: state.wood,
  });
  scene.add(board.group);

  if (live) {
    board.bindInteraction({
      canvas: renderer.domElement,
      camera,
      requestRender,
    });
  } else {
    // 静态外观预览保留原来的底部放大手牌；正式对局直接操作桌面实体牌。
    handHud = createHandHud({ tiles });
    const displayedTsumo = state.tileFace ?? board.deal.tsumo;
    board.setTsumoFace(displayedTsumo);
    handHud.setHand(board.deal.hands[0], displayedTsumo);
    handHud.resize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );
  }

  /**
   * 把桌垫的实际渲染模式写到容器 dataset。
   * 这既方便自动验收，也方便浏览器开发者工具快速确认：
   * 预设色必须是 solid + 无 color map；原色必须是 original + 有 map。
   */
  function syncMatDiagnostics() {
    const appearance = table.getMatAppearance();
    container.dataset.matColorMode = appearance.mode;
    container.dataset.matColor = appearance.color;
    container.dataset.matColorMap = String(appearance.hasColorMap);
    container.dataset.matNormalMap = String(appearance.hasNormalMap);
    container.dataset.matArmMap = String(appearance.hasArmMap);
  }

  syncMatDiagnostics();
  container.dataset.tableWood = state.wood;
  container.dataset.fixedMat = state.mat;
  container.dataset.tileFace = state.tileFace;
  container.dataset.tileBack = state.tileBack;
  container.dataset.tile = JSON.stringify(tiles.getDiagnostics());
  container.dataset.board = JSON.stringify(board.getDiagnostics());
  container.dataset.woodUv = JSON.stringify(table.getWoodUvDiagnostics());
  container.dataset.tableShape = JSON.stringify(table.getShapeDiagnostics());
  // 房间是静态的，一次写入即可
  container.dataset.roomModel = JSON.stringify(room.getDiagnostics());
  // 摆件同样是静态的
  container.dataset.roomProps = JSON.stringify(props.getDiagnostics());
  /*
   * 四个预设机位各能看到哪些摆件。
   *
   * 只核对坐标不够：坐标算得再对，也可能整件陷进墙里或跑到镜头背后。
   * 拿每个预设机位的视锥去框一遍，才知道截图里究竟该看到什么。
   */
  container.dataset.propVisibility = JSON.stringify(
    Object.fromEntries(Object.entries(VIEWS).map(([name, view]) => {
      const probe = new PerspectiveCamera(view.fov, camera.aspect, 0.05, 60);
      probe.position.set(...view.position);
      probe.lookAt(...view.target);
      probe.updateProjectionMatrix();
      return [name, props.inFrustum(probe)];
    })),
  );
  // 吊灯已删除，这里应恒为 0
  container.dataset.lampMeshes = String(lighting.countMeshes());

  /* ═════ 屋外天空与环境反射 ═════ */

  /**
   * 天空球 + scene.environment，两者共用同一张 HDR。
   *
   * 上一版这里是「HDR 只作 environment、绝不当背景」，理由是当背景会
   * 看到酒店房间的全景图、和自己搭的和室打架。那个理由对**室内** HDR
   * 成立，但现在换成了屋外的庭院实拍：房间已转半圈让障子朝向玩家对面
   * （见 ROOM_MODEL.rotationY），从障子看出去正该是庭院。
   *
   * 为什么用天空球而不是 scene.background，见 sky.js 顶部注释：
   * background 是无限远的，地平线永远卡在相机高度、且没有视差，
   * 做不到「庭院地面接着榻榻米往外延伸」。
   */
  const sky = createSky({
    scene,
    renderer,
    skin,
    // HDR 解码要几百毫秒，按需渲染此时早已停住，必须补一帧
    onReady: requestRender,
  });
  setObjectLayer(sky.mesh, BACKGROUND_LAYER);

  /**
   * 换天空。
   *
   * 顺序有讲究：先把强度和方位设好、再 load。
   * 反过来的话贴图已经挂上而强度还是上一次的值，会闪一帧过亮或过暗——
   * 按需渲染下这一帧可能就那么停住了。
   */
  async function loadSky(id) {
    sky.setEnvIntensity(state.envIntensity);
    sky.setRotation(state.skyRotation);
    sky.setTint(LIGHT_MODES[state.lightMode]?.skyTint ?? 0xffffff);
    await sky.load(id, state.env);
    syncSkyDiagnostics();
  }

  function syncSkyDiagnostics() {
    container.dataset.sky = JSON.stringify(sky.getDiagnostics());
  }

  function syncLightingDiagnostics() {
    container.dataset.lighting = JSON.stringify(lighting.getDiagnostics());
  }

  /**
   * 切换照明模式。
   *
   * 一次动三样东西，缺一样就会自相矛盾：
   *   1. 屋内四盏灯的强度、颜色、由谁投影  → lighting.setMode
   *   2. 屋外环境反射的强度               → 白天 0.65、夜晚 0.08
   *   3. 天空球的染色                     → 夜晚压暗压蓝
   *
   * 第 2、3 项必须跟着走，否则会出现「屋里点着灯、窗外大白天」，
   * 或者「天黑了但木头和翡翠还在反射正午的天光」。
   *
   * envIntensity 会被**重置**为模式的推荐值而不是保留用户上次拖的值：
   * 那个值是为另一种光照定的，跨模式沿用一定不合适。
   * 重置之后用户仍可继续微调，面板滑块会同步到新值（见 skin-panel）。
   */
  function applyLightMode(id, { resetEnv = true } = {}) {
    const preset = lighting.setMode(id);

    state.lightMode = id;

    /*
     * 用户主动**切模式**时必须重置：另一个模式的环境光强度不适用。
     * 但首屏从 localStorage 恢复同一模式时不能重置——
     * 用户可能在该模式下把 0.65 微调成 0.55 并保存，刷新后理应保留。
     */
    if (resetEnv) state.envIntensity = preset.envIntensity;

    sky.setEnvIntensity(state.envIntensity);
    sky.setTint(preset.skyTint);

    syncLightingDiagnostics();
    syncSkyDiagnostics();
  }

  await loadSky(state.sky);

  /*
   * 首屏也要走一遍模式应用。
   *
   * lighting 构造时已按 state.lightMode 设好了灯，但**天空那两项没设**——
   * 天空模块是在 lighting 之后才建的，构造时拿不到它。
   * 不补这一步，夜晚模式刷新页面后会是「灯亮着但窗外还是白天」。
   * resetEnv=false 保留 localStorage 里属于这个模式的手动微调值。
   */
  applyLightMode(state.lightMode, { resetEnv: false });

  /*
   * 照明诊断。
   *
   * 天光方向和房间朝向是一对绑定关系：房间转了而光没转，
   * 画面仍然「正常」只是不对——开着窗却背光。所以要能被验收断言。
   */
  syncLightingDiagnostics();


  /* ═════ 镜头 ═════ */

  /**
   * 自由视角控制。
   *
   * 操作保持 Three.js 的通用习惯：
   *   左键拖动 / 单指拖动：围绕桌心旋转
   *   滚轮 / 双指捏合：缩放
   *   右键拖动 / 双指平移：平移观察中心
   *
   * enableDamping 关闭：开启后相机会在松手后继续惯性移动，
   * 按需渲染就必须额外跑一段连续动画。这里选择精确跟手，
   * 每次 change 只画一帧，静止时仍是零空转。
   */
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.enableRotate = true;
  controls.enableZoom = true;
  controls.enablePan = true;
  /*
   * 默认关掉。
   *
   * 对局是固定机位的：四家的牌山、牌河、弃牌要同时看得见，
   * 只有一个角度能同时满足，转开一点就会有一家被遮住。
   * 自由镜头只在调场景时有用，所以收进面板的「镜头」里当调试项。
   */
  controls.enabled = false;
  controls.screenSpacePanning = true;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.85;
  controls.panSpeed = 0.72;

  /*
   * 不允许钻进桌板或飞出房间。
   *
   * minDistance 跟着桌子走：桌垫从 91cm 缩到 70.6cm 之后，
   * 原来的 0.34m 会挡住「凑近看牌」，而它本来只是想防止钻进桌板。
   */
  controls.minDistance = TABLE.mat.openingHalf * 0.7;
  // 房间是 6×6m：从桌心到墙 3m、到墙角 4.24m。
  // 留一点余量能退到障子外往里看，但不至于飞得离房子太远。
  controls.maxDistance = 6;
  // 极角 0 是正上方，π/2 是地平线；限制在天花下、地面上。
  controls.minPolarAngle = 0.08;
  controls.maxPolarAngle = Math.PI / 2 - 0.035;

  function onControlsChange() {
    requestRender();
  }

  controls.addEventListener('change', onControlsChange);

  /** 阻止浏览器右键菜单，否则右键平移会被菜单打断 */
  function preventContextMenu(event) {
    event.preventDefault();
  }
  renderer.domElement.addEventListener('contextmenu', preventContextMenu);

  /**
   * 摆好相机。
   *
   * `table` 是对局机位，位置由画幅算出来（窄屏要后退，否则左右两家被裁），
   * 所以它不能像调试机位那样写死一组坐标——每次 resize 都要重算。
   */
  let previewSeat = 0;
  function applyView(name) {
    const free = name !== 'table';
    const v = free
      ? (VIEWS[name] ?? VIEWS.overhead)
      : tableCamera(camera.aspect);

    const angle = name === 'table' ? SEAT_ANGLES[previewSeat] : 0;
    const rotate = ([x, y, z]) => angle ? [x * Math.cos(angle) + z * Math.sin(angle), y, z * Math.cos(angle) - x * Math.sin(angle)] : [x, y, z];
    camera.position.set(...rotate(v.position));
    controls.target.set(...rotate(v.target));
    camera.fov = v.fov;
    camera.updateProjectionMatrix();

    /*
     * 只有调试机位才解锁拖动。
     *
     * 对局机位如果允许转，玩家一拖就会转到看不见自家牌河的角度，
     * 而且再也回不到那个精确的构图。
     */
    controls.enabled = free;
    controls.update();

    state.view = name;
    container.dataset.cameraLocked = free ? 'false' : 'true';
    requestRender();
  }

  applyView(state.view);

  /* ═════ 尺寸 ═════ */

  function resize() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    backgroundTarget.setSize(
      Math.max(1, Math.round(w * basePixelRatio * BACKGROUND_SCALE)),
      Math.max(1, Math.round(h * basePixelRatio * BACKGROUND_SCALE)),
    );
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();

    // 手牌按屏幕像素排，画幅一变就得重排
    handHud?.resize(w, h);
    effectLayer?.resize?.(w, h);

    /*
     * 对局机位的距离依赖 aspect，所以 resize 之后要重新摆一次。
     * 调试机位是写死的坐标，不能动——那会把用户拖到的角度顶回去。
     */
    if (state.view === 'table') applyView('table');

    requestRender();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  /* ═════ 对外接口 ═════ */

  return {
    scene,
    camera,
    controls,
    renderer,
    container,
    skin,
    room,
    table,
    tiles,
    board,
    handHud,
    lighting,
    sky,
    state,

    requestRender,
    applyView,
    setSeatPreview(seat) {
      previewSeat = SEAT_ANGLES[seat] == null ? 0 : seat;
      applyView('table');
    },

    /** 挂载一个临时屏幕空间3D演出层；未挂载时没有额外绘制。 */
    setEffectLayer(layer) {
      effectLayer = layer;
      if (layer) {
        layer.resize?.(
          container.clientWidth || window.innerWidth,
          container.clientHeight || window.innerHeight,
        );
      }
      requestRender();
    },

    /** 切换单项外观。面板里每个下拉框都调这个 */
    async set(key, value) {
      state[key] = value;
      switch (key) {
        case 'wood':
          await table.setWood(value);
          // 头像牌边框用的是同一套木材，必须一起换，否则框和桌沿会对不上。
          await board.setWood?.(value);
          container.dataset.tableWood = value;
          break;
        case 'mat':
          await table.setMat(value);
          syncMatDiagnostics();
          break;
        case 'matColor':
          table.setMatColor(value);
          syncMatDiagnostics();
          break;
        case 'tileFace':
          if (live) break; // 正式牌局不允许调试面板更换牌面。
          // 同一张摸牌的桌面/HUD显示同步；不改变静态发牌数据。
          board.setTsumoFace(value);
          handHud?.setTsumoFace(value);
          container.dataset.board = JSON.stringify(board.getDiagnostics());
          container.dataset.tileFace = value;
          break;
        case 'tileBack':
          tiles.setBack(value);
          container.dataset.tileBack = value;
          // 牌底诊断里带着透射参数，换预设后要重新写一遍
          container.dataset.tile = JSON.stringify(tiles.getDiagnostics());
          break;
        case 'brightness':
          lighting.setBrightness(value);
          syncLightingDiagnostics();
          break;
        case 'lightMode': applyLightMode(value); break;
        case 'view': applyView(value); break;
        case 'sky': await loadSky(value); break;
        case 'skyRotation':
          sky.setRotation(value);
          syncSkyDiagnostics();
          break;
        case 'envIntensity':
          sky.setEnvIntensity(value);
          syncSkyDiagnostics();
          break;
        /*
         * env 只是「关掉天空时的纯反射源」。
         * 天空开着时改它不该有任何效果，所以要重走一遍 loadSky
         * 由后者决定当前到底该用哪张图，而不是在这里自行判断。
         */
        case 'env': await loadSky(state.sky); break;
        default: break;
      }
      requestRender();
    },

    /** 切换帧率仪表，返回切换后的可见性 */
    toggleFps() {
      const on = fps.toggle();
      container.dataset.fps = on ? 'on' : 'off';
      // 打开时先画一帧，否则静止状态下面板一直是「测量中」
      if (on) requestRender();
      return on;
    },

    dispose() {
      disposed = true;
      effectLayer?.dispose?.();
      effectLayer = null;
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('contextmenu', preventContextMenu);
      observer.disconnect();
      fps.dispose();
      handHud?.dispose();
      board.dispose();
      tiles.dispose();
      table.dispose();
      props.dispose();
      room.dispose();
      lighting.dispose();
      sky.dispose();
      skin.dispose();
      backgroundTarget.dispose();
      compositeGeometry.dispose();
      compositeMaterial.dispose();
      renderer.dispose();
      container.remove();
    },
  };
}
