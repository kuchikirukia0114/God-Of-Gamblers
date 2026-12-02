/** 国士无双：和牌升空后，切入单聚光灯的 3D 牌列舞台。*/
import {
  SpotLight,
  Vector3,
} from 'three';
import { TILE } from '../layout.js';
import {
  createEffectRoot,
  createEffectStage,
  createEffectSceneBackground,
  createEffectTiles,
  effectFaces,
  EFFECT_TILE_SCALE,
} from './shared.js';
const FACES = ['1m', '9m', '1p', '9p', '1s', '9s', '1z', '2z', '3z', '4z', '5z', '6z', '7z', '7z'];
const TIMING = {
  handExit: 1400,
  postExit: 180,
  light: 900,
  lightDuration: 700,
  stand: 1850,
  stagger: 130,
  standDuration: 760,
  words: 4400,
};
const WORD_HIT_DURATION = 420;
const NORMAL_COMPLETE = TIMING.words + 450 + WORD_HIT_DURATION;
const THIRTEEN_COMPLETE = TIMING.words + 660 + WORD_HIT_DURATION;
const ROW_SCALE = EFFECT_TILE_SCALE;
const ROW_STEP = TILE.width * ROW_SCALE * 1.08;
const PAIR_GAP = TILE.width * ROW_SCALE * 0.52;
const ROW_LEFT = -(ROW_STEP * (FACES.length - 1) + PAIR_GAP) / 2;
const clamp01 = value => Math.max(0, Math.min(1, value));
const ease = value => value < 0.5
  ? 4 * value ** 3
  : 1 - ((-2 * value + 2) ** 3) / 2;

export function createKokushiCallout({ host, stage }) {
  const effectStage = createEffectStage();
const { scene, camera } = effectStage;
const background = createEffectSceneBackground(scene,
    new URL('../../../assets/mahjong/effects/yakuman-bg/dapai_guoshi_beijing.png', import.meta.url).href);

  // 唯一光源：略带暖黄的自然日光，落地范围覆盖整排牌及少量周边
  const spot = new SpotLight(0xffedc2, 0);
const faceTarget = new Vector3(0, TILE.height * ROW_SCALE / 2, -0.05);
  spot.position.set(0, 1.72, 1.0);
  spot.target.position.copy(faceTarget);
  spot.angle = 0.44;
  spot.penumbra = 0.55;
  spot.decay = 1.15;
  spot.distance = 8;
  spot.castShadow = false;
  scene.add(spot, spot.target);
const tileLayer = createEffectTiles({
    stage, scene, faces: FACES,
    configureMaterial(material) {
      if ('envMapIntensity' in material) material.envMapIntensity = 0;
if (material.emissive) {
        material.emissive.set(0x000000);
        material.emissiveIntensity = 0;
      }
    },
  });
const { pieces } = tileLayer;
  const root = createEffectRoot(host, 'mj-kokushi-fx', `
    <div class="mj-kokushi-fx__word mj-kokushi-fx__word--guo">国</div>
    <div class="mj-kokushi-fx__word mj-kokushi-fx__word--shi">士</div>
    <div class="mj-kokushi-fx__word mj-kokushi-fx__word--wu">无</div>
    <div class="mj-kokushi-fx__word mj-kokushi-fx__word--shuang">双</div>
    <div class="mj-kokushi-fx__word mj-kokushi-fx__word--ju">十</div>
    <div class="mj-kokushi-fx__word mj-kokushi-fx__word--san">三</div>
    <div class="mj-kokushi-fx__word mj-kokushi-fx__word--men">面</div>
  `);
let active = false;
let stageVisible = false;
let startedAt = 0;
let exitedAt = null;
let stageStartedAt = null;
let resolvePlay = null;
let disposed = false;
let wordsShown = false;
let winningSeat = 0;
let endAt = NORMAL_COMPLETE + 5000;
function layout(elapsed) {
    pieces.forEach((piece, index) => {
      const stand = ease(clamp01(
        (elapsed - TIMING.stand - index * TIMING.stagger) / TIMING.standDuration,
      ));
const angle = (Math.PI / 2 - 0.055) * stand;
const x = ROW_LEFT + index * ROW_STEP + (index === FACES.length - 1 ? PAIR_GAP : 0);
const y = (
        TILE.depth * Math.cos(angle) + TILE.height * Math.sin(angle)
      ) * ROW_SCALE / 2;
piece.group.position.set(x, y, -0.05 - Math.abs(index - 6.5) * 0.004);
piece.group.rotation.set(angle, 0, (index - 6.5) * 0.003 * stand);
piece.group.scale.setScalar(ROW_SCALE);
piece.group.visible = stageVisible && elapsed < endAt;
    });
  }

  function tick(now) {
    if (!active) return false;
const elapsed = now - startedAt;

    stage.board.setWinningTileEffect?.(winningSeat, Math.min(3, elapsed / TIMING.handExit));
if (exitedAt === null && stage.board.isWinningTileOffscreen?.(winningSeat, stage.camera)) exitedAt = now;
if (!stageVisible && exitedAt !== null && now - exitedAt >= TIMING.postExit) {
      stageVisible = true;
      stageStartedAt = exitedAt + TIMING.postExit;
      spot.intensity = 0;
      host.classList.add('mj-kokushi-stage-visible');
    }

    background.setVisible(stageVisible && elapsed < endAt);
const stageElapsed = stageStartedAt === null ? -1 : now - stageStartedAt;
    layout(stageElapsed);
if (stageElapsed >= 0) {
      const lightIn = ease(clamp01((stageElapsed - TIMING.light) / TIMING.lightDuration));
      spot.intensity = 26 * lightIn;
    }
    if (!wordsShown && stageElapsed >= TIMING.words) {
      wordsShown = true;
      root.classList.add('has-words');
    }
    if (stageElapsed >= endAt) {
      finish();
return false;
    }
    return true;
  }

  function play({ seat = 0, tileId = null, thirteenSided = false, tiles = null } = {}) {
    if (disposed) return null;
    stop();
    winningSeat = Math.max(0, Math.min(3, Number(seat) || 0));
const targetAvailable = stage.board.setWinningTileEffect?.(winningSeat, 0, tileId);
if (!targetAvailable) {
      stage.board.setWinningTileEffect?.(winningSeat, null);
return null;
    }
    tileLayer.setFaces(effectFaces({ tiles }, FACES));
active = true;
background.setVisible(true);
    stageVisible = false;
    startedAt = performance.now();
    exitedAt = null;
    stageStartedAt = null;
    wordsShown = false;
    endAt = (thirteenSided ? THIRTEEN_COMPLETE : NORMAL_COMPLETE) + 5000;
    spot.intensity = 0;
    root.classList.remove('has-words', 'is-thirteen-sided');
    root.classList.toggle('is-thirteen-sided', Boolean(thirteenSided));
    root.classList.add('is-active');
    root.setAttribute('aria-hidden', 'false');
    stage.requestRender();
return new Promise((resolve) => { resolvePlay = resolve; });
  }

  function finish() {
    if (!active) return;
active = false;
    stageVisible = false;
    spot.intensity = 0;
    host.classList.remove('mj-kokushi-stage-visible');
    pieces.forEach(piece => { piece.group.visible = false; });
background.setVisible(false);
    root.classList.remove('is-active', 'has-words', 'is-thirteen-sided');
    root.setAttribute('aria-hidden', 'true');
    stage.board.setWinningTileEffect?.(winningSeat, null);
    resolvePlay?.();
    resolvePlay = null;
    stage.requestRender();
  }

  function resize(width, height) {
    effectStage.resize(width, height);
const aspect = Math.max(1, width) / Math.max(1, height);
    camera.position.z = aspect < 0.78 ? 4.2 : 2.45;
    camera.lookAt(0, 0.24, -0.08);
  }

  function dispose() {
    if (disposed) return;
    finish();
    disposed = true;
    tileLayer.dispose();
    effectStage.dispose();
background.dispose();
    spot.dispose();
    root.remove();
  }

  return {
    scene,
    camera,
    opaque: true,
    clearColor: 0x000000,
    get visible() { return active && stageVisible; },
    resize,
    tick,
    play,
    stop: finish,
    dispose,
  };
}
