/** 九莲宝灯：十四张真实3D牌组成龙脊，沿四条固定路线穿行，最后由右向左定格。*/
import { AmbientLight, CatmullRomCurve3, Matrix4, SpotLight, Vector3 } from 'three';
import {
  createEffectRoot,
  createEffectStage,
  createEffectSceneBackground,
  YAKUMAN_BACKGROUND,
  createEffectTiles,
  effectFaces,
  EFFECT_TILE_SCALE,
} from './shared.js';

// 沿用空白画布示例111 2345678 999
const FACES = [
  '1p', '1p', '1p', '1p',
  '2p', '3p', '4p', '5p', '6p', '7p', '8p',
  '9p', '9p', '9p',
];
const SCALE = EFFECT_TILE_SCALE;
const CHAIN_STEP = 0.108;
const FINAL_CHAIN_STEP = 0.11;
const PASS_DURATION = 3000;
const PASS_GAP = 0;
const PASSES = 4;
const TRAVEL_START = 100;
const TRAVEL_END = TRAVEL_START + PASSES * PASS_DURATION + (PASSES - 1) * PASS_GAP;
const FREEZE_AT = TRAVEL_END;
const WORD_START = FREEZE_AT + 360;
const WORD_STAGGER = 180;
const WORD_DURATION = 320;
const WORD_COMPLETE = WORD_START + WORD_STAGGER * 3 + WORD_DURATION;
const TIMING = {
  leave: WORD_COMPLETE + 5000,
  end: WORD_COMPLETE + 5000,
};
const clamp01 = value => Math.max(0, Math.min(1, value));
const easeInOut = value => value < 0.5
  ? 4 * value ** 3
  : 1 - ((-2 * value + 2) ** 3) / 2;
const easeOut = value => 1 - (1 - value) ** 3;
function createCurve(points) {
  return new CatmullRomCurve3(
    points.map(([x, y, z]) => new Vector3(x, y, z)),
    false,
    'centripetal',
    0.5,
  );
}

/**
 * 四条固定龙脊路线。前三条终点延伸到屏幕外足够远，确保整条龙完全穿出；
 * 最后一条由右向左进入中央，末段保留非对称反向S形供最终定格 */
const PASS_CURVES = [
  // 第一趟：左下入场，经过中央下方后抬升，从右上完整穿出
  createCurve([
    [-3.2, 0.05, 0.08],
    [-2.25, 0.18, -0.16],
    [-1.3, 0.52, -0.3],
    [-0.2, 0.34, -0.06],
    [0.82, 0.48, 0.16],
    [1.72, 0.9, -0.12],
    [4.25, 1.55, -0.2],
  ]),
  // 第二趟：顶部偏右俯冲，绕过中央后从底部偏左穿出
  createCurve([
    [1.5, 3.0, -0.18],
    [1.35, 1.72, -0.34],
    [0.72, 1.03, -0.08],
    [-0.05, 0.76, 0.2],
    [-0.72, 0.42, -0.16],
    [-1.02, -0.28, -0.32],
    [-1.35, -2.15, -0.12],
  ]),
  // 第三趟：左下入场，盘过中央右侧后昂首从顶部穿出
  createCurve([
    [-2.4, -1.9, 0.02],
    [-1.72, -0.38, -0.28],
    [-0.92, 0.28, -0.1],
    [0.02, 0.2, 0.24],
    [0.88, 0.56, -0.2],
    [0.62, 1.3, -0.34],
    [0.35, 3.05, -0.1],
  ]),
  // 第四趟：右侧为入场段；最后约1.5m专供14张牌形成居中的标准S形  // 最终展示段是一整个宽而浅的横向S，较大的转弯半径避免牌竖直堆叠
  createCurve([
    [3.25, 0.62, -0.08],
    [2.6, 0.64, -0.1],
    [1.95, 0.61, -0.11],
    [1.3, 0.6, -0.09],
    [0.82, 0.62, -0.08],
    // 完整展示段：右端中线→圆润上弧→中线→圆润下弧→左端中线    [0.7, 0.62, -0.07],
    [0.58, 0.68, -0.065],
    [0.43, 0.74, -0.06],
    [0.26, 0.77, -0.055],
    [0.09, 0.73, -0.055],
    [-0.07, 0.64, -0.06],
    [-0.22, 0.55, -0.065],
    [-0.39, 0.49, -0.07],
    [-0.56, 0.48, -0.075],
    [-0.7, 0.54, -0.08],
    [-0.82, 0.62, -0.08],
  ]),
];
const PASS_LENGTHS = PASS_CURVES.map(curve => curve.getLength());

// 根据最4节龙脊的实际位置自动居中，避免人工调整曲线后构图偏向一侧
const finalCurve = PASS_CURVES.at(-1);
const finalLength = PASS_LENGTHS.at(-1);
const finalCenter = FACES.reduce((sum, _, index) => {
  const progress = clamp01((finalLength - index * FINAL_CHAIN_STEP) / finalLength);
return sum.add(finalCurve.getPointAt(progress));
}, new Vector3()).multiplyScalar(1 / FACES.length);
const FINAL_CENTER_OFFSET = new Vector3(0, 0.62, -0.08).sub(finalCenter);
function sampleCurve(curve, distance) {
  const length = curve.getLength();
const progress = clamp01(distance / length);
return {
    position: curve.getPointAt(progress),
    tangent: curve.getTangentAt(progress).normalize(),
  };
}

/**
 * 用牌中心前后各半张位置的弦方向代替单点切线 * 让转角均匀分摊到连续多张牌，避免个别牌突然接近竖直 */
function sampleSmoothedTangent(curve, distance, spacing) {
  const length = curve.getLength();
const halfWindow = spacing * 0.52;
const before = curve.getPointAt(clamp01((distance - halfWindow) / length));
const after = curve.getPointAt(clamp01((distance + halfWindow) / length));
return after.sub(before).normalize();
}


const SPINE_TWISTS = [-.3, -.22, -.1, .08, .25, .34, .2, .02, -.18, -.32, -.24, -.05, .16, .28];
const frameMatrix = new Matrix4();
const axisX = new Vector3();
const axisY = new Vector3();
const axisZ = new Vector3();
const cameraNormal = new Vector3(0, 0, 1);

/**
 * 让牌的本地X轴沿龙脊切线，并让牌面绕该轴产生扭转 * 这样每节会自然露出牌面、侧边和厚度，而不是全部正对屏幕 */
function applySpineRotation(group, tangent, index, travelProgress, finalPass) {
  axisX.copy(tangent).normalize();
  // 曲线最后由右向左，但牌的“顶部”不能跟着横轴翻转180°  // 龙脊轴没有头尾方向，因此翻回正X半球，保持所有牌面文字正立
  if (finalPass && axisX.x < 0) axisX.negate();
axisY.copy(cameraNormal).addScaledVector(axisX, -cameraNormal.dot(axisX));
if (axisY.lengthSq() < 0.0001) axisY.set(0, 1, 0);
axisY.normalize();
const twistScale = finalPass ? 0 : 1;
const movingTwist = finalPass
    ? 0
    : Math.sin(travelProgress * Math.PI * 2.2 + index * 0.37) * 0.1;
axisY.applyAxisAngle(axisX, SPINE_TWISTS[index] * twistScale + movingTwist).normalize();
  axisZ.crossVectors(axisX, axisY).normalize();
  frameMatrix.makeBasis(axisX, axisY, axisZ);
  group.quaternion.setFromRotationMatrix(frameMatrix);
}

export function createChuurenCallout({ host, stage }) {
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene, YAKUMAN_BACKGROUND.common);
  camera.position.set(0, 0.82, 2.35);
  camera.lookAt(0, 0.5, -0.08);

  // 空白画布的荷花米金与淡荷叶绿；仅照亮牌，不绘制体积光柱
  const ambient = new AmbientLight(0xfaffed, 0.7);
const lotusLight = new SpotLight(0xffe58d, 14);
  lotusLight.position.set(-0.75, 2.15, 1.2);
  lotusLight.target.position.set(0, 0.55, -0.08);
  lotusLight.angle = 0.62;
  lotusLight.penumbra = 0.78;
  lotusLight.decay = 1.2;
  lotusLight.distance = 7;
  lotusLight.castShadow = false;
const leafLight = new SpotLight(0xbbe8ce, 7);
  leafLight.position.set(1.05, 1.65, 0.9);
  leafLight.target.position.set(0, 0.55, -0.08);
  leafLight.angle = 0.72;
  leafLight.penumbra = 0.84;
  leafLight.decay = 1.25;
  leafLight.distance = 6;
  leafLight.castShadow = false;
  scene.add(ambient, lotusLight, lotusLight.target, leafLight, leafLight.target);
const tileLayer = createEffectTiles({
    stage,
    scene,
    faces: FACES,
    configureMaterial(material) {
      if ('envMapIntensity' in material) material.envMapIntensity = 0.12;
    },
  });
const { pieces } = tileLayer;
  const root = createEffectRoot(host, 'mj-chuuren-fx', `
    <span class="mj-chuuren-fx__word is-normal is-nine">九</span>
    <span class="mj-chuuren-fx__word is-normal is-lotus">莲</span>
    <span class="mj-chuuren-fx__word is-normal is-treasure">宝</span>
    <span class="mj-chuuren-fx__word is-normal is-lamp">灯</span>
    <span class="mj-chuuren-fx__word is-pure is-pure-one">纯</span>
    <span class="mj-chuuren-fx__word is-pure is-pure-two">正</span>
    <span class="mj-chuuren-fx__word is-pure is-pure-nine">九</span>
    <span class="mj-chuuren-fx__word is-pure is-pure-lotus">莲</span>
    <span class="mj-chuuren-fx__word is-pure is-pure-treasure">宝</span>
    <span class="mj-chuuren-fx__word is-pure is-pure-lamp">灯</span>
  `);
let active = false;
let startedAt = 0;
let resolvePlay = null;
let disposed = false;
let leaving = false;
function passState(elapsed) {
    const relative = Math.max(0, elapsed - TRAVEL_START);
const cycle = PASS_DURATION + PASS_GAP;
const passIndex = Math.min(PASSES - 1, Math.floor(relative / cycle));
const within = relative - passIndex * cycle;
const progress = passIndex === PASSES - 1 && elapsed >= TRAVEL_END
      ? 1
      : easeInOut(clamp01(within / PASS_DURATION));
return { passIndex, within, progress };
  }

  function layout(elapsed) {
    const { passIndex, within, progress } = passState(elapsed);
const curve = PASS_CURVES[passIndex];
const curveLength = PASS_LENGTHS[passIndex];
const headDistance = progress * curveLength;
const inGap = passIndex < PASSES - 1 && within > PASS_DURATION;
const frozen = elapsed >= FREEZE_AT;
const leave = 0;

    pieces.forEach((piece, index) => {
      const spacing = passIndex === PASSES - 1 ? FINAL_CHAIN_STEP : CHAIN_STEP;
const tileDistance = headDistance - index * spacing;
const sampled = sampleCurve(curve, Math.max(0, tileDistance));
const rotationTangent = sampleSmoothedTangent(curve, Math.max(0, tileDistance), spacing);
if (passIndex === PASSES - 1) sampled.position.add(FINAL_CENTER_OFFSET);
piece.group.position.copy(sampled.position);
piece.group.position.x += leave * 0.48;
      applySpineRotation(piece.group, rotationTangent, index, progress, passIndex === PASSES - 1);
piece.group.scale.setScalar(SCALE);
      // 前三趟完整穿出后，在屏幕外换入口；最后一趟到终点后保持原曲线形状
      piece.group.visible = active
        && !inGap
        && tileDistance >= 0
        && elapsed >= TRAVEL_START
        && elapsed < TIMING.end;
if (frozen) {
        // 明确保持最终帧，不再加入任何时间相关位移或旋转
        piece.group.matrixWorldNeedsUpdate = true;
      }
    });

    lotusLight.intensity = 14 * (1 - leave);
    leafLight.intensity = 7 * (1 - leave);
ambient.intensity = 0.7 * (1 - leave * 0.7);
  }

  function tick(now) {
    if (!active) return false;
const elapsed = now - startedAt;
    layout(elapsed);
if (elapsed >= TIMING.end) {
      finish();
return false;
    }
    return true;
  }

  function play({ pure = false, tiles = null } = {}) {
    if (disposed) return Promise.resolve();
    finish();
    tileLayer.setFaces(effectFaces({ tiles }, FACES));
active = true;
background.setVisible(true);
    leaving = false;
    startedAt = performance.now();
    lotusLight.intensity = 14;
    leafLight.intensity = 7;
ambient.intensity = 0.7;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-leaving', 'is-pure');
    root.classList.toggle('is-pure', Boolean(pure));
    void root.offsetWidth;
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    host.classList.add('mj-chuuren-stage-visible');
    stage.requestRender();
return new Promise((resolve) => { resolvePlay = resolve; });
  }

  function finish() {
    if (!active) return;
active = false;
background.setVisible(false);
    leaving = false;
    lotusLight.intensity = 0;
    leafLight.intensity = 0;
ambient.intensity = 0;
    pieces.forEach(piece => { piece.group.visible = false; });
    root.classList.remove('is-active', 'is-leaving', 'is-pure');
    root.setAttribute('aria-hidden', 'true');
    host.classList.remove('mj-chuuren-stage-visible');
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 4.1 : 2.35;
    camera.lookAt(0, 0.5, -0.08);
  }

  function dispose() {
    if (disposed) return;
    finish();
    disposed = true;
    tileLayer.dispose();
    effectStage.dispose();
background.dispose();
ambient.dispose();
    lotusLight.dispose();
    leafLight.dispose();
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x030706,
    get visible() { return active; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
