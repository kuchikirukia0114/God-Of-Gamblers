/** 动态桌面：实体牌差量复用、整排补位动画，以及直接点击桌面手牌。 */
import {
  Box3, BoxGeometry, DoubleSide, Euler, Frustum, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Ray, Raycaster, Shape, ShapeGeometry, Vector2, Vector3,
} from 'three';
import { BOARD, CENTER_PANEL, SEAT_ANGLES, MAT_SURFACE_Y, TILE } from '../layout.js';
import { handSlots, WIN_TABLE_TIMING } from './hand.js';
import { pondSlots } from './pond.js';
import { meldSlots } from './melds.js';
import { wallSlots } from './wall-view.js';
import { createCenterPanel } from './center-panel.js';
import { createSeatPlates } from './seat-plate.js';

const MOVE_MS = 360;
const SHIFT_MS = 240;
const HOVER_LIFT = 0.012;
// 悬停上浮的收敛速度，越大越干脆；弃牌为跨区移动，缩短其时长。
const HOVER_SPEED = 34;
const DISCARD_MS = 240;
const ease = t => 1 - (1 - t) ** 3;

/** 红五与普通五在牌河提示中视为同一种牌。 */
const comparableFace = face => face?.[0] === '0' ? `5${face[1]}` : face;

export function createLiveBoard({
  tiles, anisotropy = 1, onReady = null, skin = null, wood = null, invalidateShadow = null,
}) {
  const group = new Group();
  group.name = 'mahjong-live-board';
  const seats = SEAT_ANGLES.map((angle) => {
    const g = new Group();
    g.rotation.y = angle;
    group.add(g);
    return g;
  });

  // 有物理ID的牌始终复用同一个对象，因此手牌→牌河、牌河→副露不会闪烁重建。
  const pieces = new Map();
  let batch = null, hiddenRecords = [], lastState = null, lastTick = 0;
  let legalTiles = new Set(), hovered = null, inputLocked = false, layoutMoving = false,
    onDiscard = null, onHover = null, playSfx = null, lastHoverSfxTileId = null, lastHoverSfxAt = 0;

  let dimIllegal = false, doraKey = '', doraSet = new Set();
  const winningTileEffects = new Map();
  let inputCanvas = null, inputCamera = null;
  const raycaster = new Raycaster(), pointer = new Vector2();
  const effectFrustum = new Frustum(), effectViewProjection = new Matrix4(), effectBox = new Box3();
  /*
   * 手牌抬起后，鼠标仍停在牌原位置时不能立刻失去悬停，否则牌会在
   * “抬起→离开命中区→落下→重新命中”之间抖动。这个局部包围盒覆盖
   * 牌从原位到最高点扫过的完整区域，而不只覆盖当前时刻的实体网格。
   * 手牌绕 X 轴立起后，局部 +Z 对应屏幕下方，因此在 +Z 侧补 HOVER_LIFT。
   */
  const hoverSweepBox = new Box3(
    new Vector3(-TILE.width / 2, -TILE.depth / 2, -TILE.height / 2 - HOVER_LIFT),
    new Vector3(TILE.width / 2, TILE.depth / 2, TILE.height / 2),
  );
  const localPickRay = new Ray(), inverseWorld = new Matrix4(), localHit = new Vector3();

  const center = createCenterPanel({ anisotropy, onReady });
  group.add(center.group);
  // 四方扑克牌式照片牌，与手牌左侧桌沿对齐。
  const plates = createSeatPlates({ anisotropy, onReady });
  group.add(plates.group);
  const stickGeo = new BoxGeometry(0.055, 0.0015, 0.003);
  const dotGeo = new BoxGeometry(0.003, 0.0004, 0.0024);
  const stickMat = new MeshStandardMaterial({ color: 0xeee9d8 });
  const dotMat = new MeshStandardMaterial({ color: 0xb92828 });
  const sticks = seats.map((seat) => {
    const mark = new Group(), stick = new Mesh(stickGeo, stickMat), dot = new Mesh(dotGeo, dotMat);
    dot.position.y = 0.001;
    mark.add(stick, dot);
    // 放在中央盘底座上：凸起的金框（0.85）与底座外沿（0.98）之间的平面带。
    mark.position.set(0, MAT_SURFACE_Y + CENTER_PANEL.thickness + 0.00075, CENTER_PANEL.half * 0.915);
    mark.visible = false;
    seat.add(mark);
    return mark;
  });

  // 吃/碰目标提示：被叫的那张弃牌中部四角各一个绿色L形角标（互不相连）。
  // 镜像角标的三角形绕向相反，必须双面渲染。
  const callMat = new MeshBasicMaterial({ color: 0x35e05a, side: DoubleSide });
  const frameGeo = (() => {
    const m = 0.0018; // 框条宽
    const len = 0.006; // 角标每条边的长度
    const w = TILE.width / 2 + m, h = TILE.height / 2 + m;
    // 单个 L 形角标（左下角），再镜像出其余三个
    const corner = (sx, sy) => {
      const s = new Shape();
      const p = (x, y) => [x * sx, y * sy];
      s.moveTo(...p(-w, -h));
      s.lineTo(...p(-w + len, -h));
      s.lineTo(...p(-w + len, -h + m));
      s.lineTo(...p(-w + m, -h + m));
      s.lineTo(...p(-w + m, -h + len));
      s.lineTo(...p(-w, -h + len));
      s.closePath();
      return s;
    };
    const geo = new ShapeGeometry([corner(1, 1), corner(-1, 1), corner(1, -1), corner(-1, -1)]);
    geo.rotateX(-Math.PI / 2);
    return geo;
  })();
  const callMarker = new Group();
  callMarker.name = 'call-target-marker';
  const callFrame = new Mesh(frameGeo, callMat);
  callFrame.position.y = 0;
  callMarker.add(callFrame);
  callMarker.visible = false;
  let callTarget = null;

  const matrix = new Matrix4(), rotation = new Quaternion(), pos = new Vector3(), scale = new Vector3();
  const targetQuaternion = new Quaternion();

  function descriptorKey(d) {
    return d.tileId ? `tile/${d.tileId}` : `${d.seat}/${d.key}`;
  }

  function setTarget(record, d, now, immediate = false) {
    // 被鸣的牌会从弃牌者坐标组转挂到鸣牌者坐标组；attach 保持转挂瞬间世界位置不跳。
    if (record.seat !== d.seat) {
      group.updateMatrixWorld(true);
      seats[d.seat].attach(record.piece.group);
      record.seat = d.seat;
      record.base.copy(record.piece.group.position).setY(record.piece.group.position.y - record.hover);
      record.quaternion.copy(record.piece.group.quaternion);
    }
    record.from.copy(record.base);
    record.to.set(d.x, d.y, d.z);
    record.contactSfx = !immediate && d.region === 'pond' && record.region !== 'pond';
    record.fromQuaternion.copy(record.quaternion);
    targetQuaternion.setFromEuler(new Euler(d.rx, d.ry, d.rz ?? 0));
    record.toQuaternion.copy(targetQuaternion);
    record.fromScale = record.currentScale;
    record.toScale = d.scale;
    // 自摸演出：摊牌等甩牌落地后再动（d.delay）。
    record.startedAt = now + (immediate ? 0 : (d.delay ?? 0));
    // 弃牌（进入牌河）用更短时长，出牌更利落；其余跨区移动仍用 MOVE_MS。
    const crossDuration = d.durationMs ?? (d.region === 'pond' ? DISCARD_MS : MOVE_MS);
    record.duration = immediate ? 0 : (record.region === d.region ? SHIFT_MS : crossDuration);
    record.finished = immediate;
    record.arc = !immediate && record.region !== d.region ? (d.arc ?? 0.045) : 0;
    record.region = d.region;
    record.descriptor = d;
    record.piece.setFace(d.face);
    record.piece.group.userData.tileRecord = record;
    if (immediate) finishRecord(record);
  }

  function finishRecord(record) {
    record.base.copy(record.to);
    record.quaternion.copy(record.toQuaternion);
    record.currentScale = record.toScale;
    record.piece.group.quaternion.copy(record.quaternion);
    record.piece.group.scale.setScalar(record.currentScale);
    record.piece.group.position.copy(record.base);
    record.piece.group.position.y += record.hover;
    record.finished = true;
  }

  function createRecord(d, now, immediate) {
    const piece = tiles.create(d.face);
    seats[d.seat].add(piece.group);
    const drawnFromWall = !immediate && d.region === 'hand' && d.spawnFromWall;
    const opponentDiscard = !immediate && d.region === 'pond' && d.seat !== 0;
    const slamThrow = !immediate && d.region === 'slam' && d.spawn;
    const origin = drawnFromWall
      ? d.spawnFromWall.p.clone().applyAxisAngle(new Vector3(0, 1, 0), -SEAT_ANGLES[d.seat])
      : opponentDiscard
      ? new Vector3(
        // 暗手牌没有公开物理ID，无法知道究竟抽走哪一张；从最靠近目标列的
        // 手牌位置出发，至少保证视觉上真的是从该玩家牌列里打出来。
        Math.max(-0.13, Math.min(0.13, d.x)),
        MAT_SURFACE_Y + TILE.height / 2,
        BOARD.hand.forward,
      )
      : slamThrow
      ? new Vector3(d.spawn.x, d.spawn.y, d.spawn.z)
      : new Vector3(d.x, d.y, d.z);
    if (!immediate && !opponentDiscard && !drawnFromWall && !slamThrow) {
      // 新出现的牌从其来源区域上方下；已有物理牌的跨区移动则由复用对象完成。
      origin.y += d.region === 'hand' ? 0.055 : 0.035;
      if (d.region === 'pond') origin.z += 0.075;
    }
    piece.group.position.copy(origin);
    if (drawnFromWall) {
      // 暗牌实例使用世界坐标；转回目标席位的局部旋转，牌便从原牌山姿态起飞。
      const seatInverse = new Quaternion().setFromEuler(new Euler(0, -SEAT_ANGLES[d.seat], 0));
      piece.group.quaternion.copy(seatInverse).multiply(d.spawnFromWall.q);
    } else {
      // 电脑弃牌先保持手牌的竖立姿态，再在飞向牌河时完整翻倒并转正。
      const upright = opponentDiscard || slamThrow;
      piece.group.rotation.set(upright ? Math.PI / 2 : d.rx, upright ? 0 : d.ry, 0);
    }
    const originScale = drawnFromWall ? d.spawnFromWall.scale : d.scale;
    piece.group.scale.setScalar(originScale);
    const record = {
      piece, seat: d.seat,
      region: drawnFromWall ? 'wall' : opponentDiscard || slamThrow ? 'hand' : d.region,
      descriptor: d,
      base: origin.clone(), from: origin.clone(), to: origin.clone(),
      quaternion: piece.group.quaternion.clone(), fromQuaternion: piece.group.quaternion.clone(),
      toQuaternion: piece.group.quaternion.clone(), currentScale: originScale, fromScale: originScale, toScale: d.scale,
      startedAt: now, duration: 0, arc: 0, hover: 0, hoverTarget: 0, finished: immediate,
    };
    setTarget(record, d, now, immediate);
    return record;
  }

  function hiddenTarget(d) {
    const local = new Matrix4();
    rotation.setFromEuler(new Euler(d.rx, d.ry, d.rz ?? 0));
    local.compose(pos.set(d.x, d.y, d.z), rotation, scale.setScalar(d.scale));
    const world = new Matrix4().makeRotationY(SEAT_ANGLES[d.seat]).multiply(local);
    const p = new Vector3(), q = new Quaternion(), s = new Vector3();
    world.decompose(p, q, s);
    return { p, q, scale: s.x };
  }

  /** 暗牌仍为一个 InstancedMesh，但每个实例保留身份并逐帧补位。 */
  function updateHidden(descriptors, now, immediate) {
    if (!batch) {
      batch = tiles.createBatch({ count: 136, name: 'live-hidden-tiles' });
      group.add(batch.group);
    }
    const targetKeys = new Set(descriptors.map(descriptorKey));
    const byKey = new Map(hiddenRecords.map(record => [record.key, record]));
    const spare = hiddenRecords.filter(record => !targetKeys.has(record.key));
    hiddenRecords = descriptors.map((d) => {
      const key = descriptorKey(d), target = hiddenTarget(d);
      let record = byKey.get(key);
      if (!record) {
        record = spare.shift() ?? {
          p: target.p.clone(), q: target.q.clone(), scale: target.scale,
          fromP: target.p.clone(), toP: target.p.clone(),
          fromQ: target.q.clone(), toQ: target.q.clone(),
          fromScale: target.scale, toScale: target.scale,
          finished: false,
        };
      }
      record.key = key;
      record.fromP.copy(record.p);
      record.toP.copy(target.p);
      record.fromQ.copy(record.q);
      record.toQ.copy(target.q);
      record.fromScale = record.scale;
      record.toScale = target.scale;
      record.startedAt = now;
      record.duration = immediate ? 0 : (record.region === d.region ? SHIFT_MS : MOVE_MS);
      record.arc = !immediate && record.region && record.region !== d.region ? 0.035 : 0;
      record.region = d.region;
      record.descriptor = d;
      // 即时布局也要上传一次实例矩阵，上传后才可进入静止快路径。
      record.finished = false;
      if (immediate) {
        record.p.copy(record.toP);
        record.q.copy(record.toQ);
        record.scale = record.toScale;
      }
      return record;
    });
    batch.setCount(hiddenRecords.length);
    updateHiddenMatrices(now);
  }

  function updateHiddenMatrices(now) {
    if (hiddenRecords.length && hiddenRecords.every(record => record.finished)) return false;
    let moving = false;
    hiddenRecords.forEach((record, i) => {
      const t = record.duration ? Math.min(1, Math.max(0, (now - record.startedAt) / record.duration)) : 1;
      const k = ease(t);
      record.p.lerpVectors(record.fromP, record.toP, k);
      if (record.arc) record.p.y += Math.sin(Math.PI * t) * record.arc;
      record.q.slerpQuaternions(record.fromQ, record.toQ, k);
      record.scale = record.fromScale + (record.toScale - record.fromScale) * k;
      matrix.compose(record.p, record.q, scale.setScalar(record.scale));
      batch.setAt(i, matrix);
      if (t < 1) moving = true;
      else record.finished = true;
    });
    if (hiddenRecords.length) batch.commit();
    return moving;
  }

  function update(state) {
    const now = performance.now();
    tick(now);
    const firstLayout = !lastState;
    lastState = state;
    center.update(state);
    plates.update(state);
    state.players.forEach((p) => { sticks[p.id].visible = p.riichi; });

    const winningSeat = state.result?.kind === 'win' ? state.result.winner : null;
    const drawTenpai = new Set(state.result?.kind === 'draw' ? (state.result.tenpai ?? []) : []);
    const drawReveal = player => drawTenpai.has(player.id);
    const tsumoWin = winningSeat !== null && state.result.from === null;
    const nextDoraKey = (state.doraFaces ?? []).join(',');
    if (nextDoraKey !== doraKey) {
      doraKey = nextDoraKey;
      doraSet = new Set((state.doraFaces ?? []).map(f => (f[0] === '0' ? '5' + f[1] : f)));
    }
    // 仅可见的实际宝牌显示流光：其他玩家未摊开的暗手牌不能泄露信息。
    const isDora = d => Boolean(d.face) && d.region !== 'wall'
      && (d.region !== 'hand' || d.seat === 0 || d.seat === winningSeat)
      && doraSet.has(d.face[0] === '0' ? '5' + d.face[1] : d.face);
    const winnerRevealDelay = tsumoWin ? WIN_TABLE_TIMING.revealDelayAfterSlam : 0;
    const opponentFoldDelay = winningSeat === null ? 0
      : WIN_TABLE_TIMING.calloutDuration + winnerRevealDelay + WIN_TABLE_TIMING.handDuration + WIN_TABLE_TIMING.opponentFoldDelayAfterReveal;
    const descriptors = state.players.flatMap((p) =>
      [
        ...handSlots({
          ...p,
          laidDown: drawReveal(p) || p.id === winningSeat,
          tsumoSlam: tsumoWin && p.id === winningSeat,
          // 和牌前置演出：赢家先推倒摊牌，其余三家盖牌；流局只让听牌者正面摊牌。
          faceDown: state.result?.kind !== 'draw' && winningSeat !== null && p.id !== winningSeat,
          faceDownDelay: opponentFoldDelay,
        }),
        ...pondSlots(p), ...meldSlots(p), ...wallSlots(state.wall, p.id),
      ].map(d => ({ ...d, seat: p.id })),
    );
    const anonymousHidden = [], keep = new Set();
    for (const d of descriptors) {
      if (!d.face && !d.tileId) anonymousHidden.push(d);
    }
    if (!firstLayout) {
      const nextHiddenKeys = new Set(anonymousHidden.map(descriptorKey));
      const departedWall = hiddenRecords.find(record =>
        record.descriptor?.region === 'wall' && !nextHiddenKeys.has(record.key));
      const newDraw = descriptors.find(d =>
        d.region === 'hand' && d.face && d.tileId && !pieces.has(descriptorKey(d)));
      if (departedWall && newDraw) {
        newDraw.spawnFromWall = {
          p: departedWall.p.clone(),
          q: departedWall.q.clone(),
          scale: departedWall.scale,
        };
      }
    }
    for (const d of descriptors) {
      // 无ID的暗牌无法在观察快照间追踪，继续合批；有ID的暗杠牌仍独立动画。
      if (!d.face && !d.tileId) {
        continue;
      }
      const key = descriptorKey(d);
      keep.add(key);
      let record = pieces.get(key);
      if (!record) {
        record = createRecord(d, now, firstLayout);
        pieces.set(key, record);
      } else {
        setTarget(record, d, now, firstLayout);
      }
      record.isDora = isDora(d);
    }
    for (const [key, record] of pieces) {
      if (keep.has(key)) continue;
      if (hovered === record) hovered = null;
      if (callTarget === record) setCallTarget(null);
      record.piece.dispose();
      pieces.delete(key);
    }
    syncPondDim();
    updateHidden(anonymousHidden, now, firstLayout);
    invalidateShadow?.();
    inputLocked = false;
    layoutMoving = !firstLayout;
    syncCursor();
  }

  /**
   * 找到参与和牌飞出演出的唯一实体牌。传入 tileId 时按全桌物理牌查找，
   * 因为荣和牌仍属于放铳者的牌河，而不是赢家座位。
   */
  function winningEffectTarget(seat) {
    const effect = winningTileEffects.get(seat);
    if (!effect) return null;
    const all = [...pieces.values()];
    if (effect.tileId != null) {
      return all.find(record => record.descriptor.tileId === effect.tileId) ?? null;
    }
    const candidates = all.filter(record => record.seat === seat);
    return candidates.find(record => record.descriptor.isDrawn)
        ?? candidates.filter(record => record.region === 'hand').sort((a, b) => b.base.x - a.base.x)[0]
        ?? null;
  }


  function tick(now = performance.now()) {
    const dt = lastTick ? Math.min(0.05, (now - lastTick) / 1000) : 0;
    lastTick = now;
    let animating = plates.tick(now);
    let moving = false;
    const effectTargets = new Map();
    for (const [seat, effect] of winningTileEffects) {
      const target = winningEffectTarget(seat);
      if (target) effectTargets.set(target, effect.progress);
    }
    for (const record of pieces.values()) {
      const exit = effectTargets.get(record);
      if (record.finished && record.hover === record.hoverTarget && exit == null) continue;
      const t = record.duration ? Math.min(1, Math.max(0, (now - record.startedAt) / record.duration)) : 1;
      const k = ease(t);
      record.base.lerpVectors(record.from, record.to, k);
      if (record.arc) record.base.y += Math.sin(Math.PI * t) * record.arc;
      record.quaternion.slerpQuaternions(record.fromQuaternion, record.toQuaternion, k);
      record.currentScale = record.fromScale + (record.toScale - record.fromScale) * k;
      const hoverK = 1 - Math.exp(-HOVER_SPEED * dt);
      record.hover += (record.hoverTarget - record.hover) * hoverK;
      if (Math.abs(record.hover - record.hoverTarget) < 0.00005) record.hover = record.hoverTarget;
      record.piece.group.position.copy(record.base);
      record.piece.group.position.y += record.hover;
      record.piece.group.quaternion.copy(record.quaternion);
      record.piece.group.scale.setScalar(record.currentScale);
      if (exit != null) {
        /*
         * 只让最终和牌／自摸牌飞走。以垂直升空为主、向镜头为辅：
         * 上一版 +Z 太大，看起来只是扑向镜头变大，没有明显飞高。
         * 现在持续增加 Y，直到完整包围盒越过画面上缘。
         */
        const lift = ease(Math.min(1, exit / 0.34));
        const flightT = Math.max(0, (exit - 0.18) / 0.82);
        const flight = flightT <= 1 ? ease(flightT) : 1 + (flightT - 1) * 2.4;
        record.piece.group.position.y += 0.20 * lift + 1.45 * flight;
        record.piece.group.position.z += 0.55 * flight;
        record.piece.group.rotation.x -= 0.16 * flight;
        record.piece.group.scale.multiplyScalar(1 + 0.18 * flight);
        record.piece.group.visible = true;
        animating = true;
      }
      if (t < 1) moving = true;
      else {
        if (!record.finished && record.contactSfx) {
          playSfx?.('tile-place', record.descriptor.tileId ?? 0);
          record.contactSfx = false;
        }
        record.finished = true;
      }
      if (t < 1 || record.hover !== record.hoverTarget) animating = true;
    }
    const hiddenMoving = batch ? updateHiddenMatrices(now) : false;
    moving ||= hiddenMoving;
    animating ||= hiddenMoving;
    layoutMoving = moving;
    if (!moving && inputLocked) inputLocked = false;
    syncCursor();
    return animating;
  }

  function ownHandRecords(legalOnly = false) {
    return [...pieces.values()].filter(r => r.seat === 0 && r.region === 'hand'
      && (!legalOnly || legalTiles.has(r.descriptor.tileId)));
  }

  /** 悬停手牌时，把全桌牌河中同牌面的弃牌调暗；移开后全部恢复。 */
  function syncPondDim() {
    const face = hovered?.region === 'hand'
      ? comparableFace(hovered.descriptor.face)
      : null;
    for (const record of pieces.values()) {
      if (record.region === 'pond') {
        record.piece.setDimmed(Boolean(face) && comparableFace(record.descriptor.face) === face);
      } else if (record.seat !== 0 || record.region !== 'hand') {
        // 牌河牌被吃/碰后会复用同一实体进入副露，不能把暗色状态带过去。
        // 自家手牌除外，其亮暗仍由立直选牌逻辑独立控制。
        record.piece.setDimmed(false);
      }
    }
  }

  function setHovered(record) {
    if (hovered === record) return;
    if (hovered) hovered.hoverTarget = 0;
    hovered = record;
    if (hovered) hovered.hoverTarget = HOVER_LIFT;
    if (hovered && hovered.seat === 0 && hovered.region === 'hand') {
      const now = performance.now();
      if (hovered.descriptor.tileId !== lastHoverSfxTileId || now - lastHoverSfxAt > 90) {
        playSfx?.('tile-click', hovered.descriptor.tileId ?? 0);
        lastHoverSfxTileId = hovered.descriptor.tileId;
        lastHoverSfxAt = now;
      }
    } else if (!hovered) {
      lastHoverSfxTileId = null;
    }
    syncPondDim();
    // 只报告可打出的牌；其余（含移开）报 null
    syncHoverCallback();
    syncCursor();
    requestAnimationFrameLoop?.();
  }

  function setCallTarget(record) {
    if (callTarget === record) return;
    callTarget = record;
    if (callTarget) {
      callTarget.piece.group.add(callMarker);
      callMarker.visible = true;
      requestAnimationFrameLoop?.();
    } else {
      callMarker.visible = false;
      callMarker.removeFromParent();
    }
  }

  function pick(event, legalOnly = false) {
    if (!inputCanvas || !inputCamera || inputLocked || layoutMoving) return null;
    const rect = inputCanvas.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, inputCamera);
    const candidates = ownHandRecords(legalOnly);
    let picked = null, nearest = Infinity;
    for (const record of candidates) {
      const root = record.piece.group;
      root.updateWorldMatrix(true, false);
      /* 保持命中盒固定在“原位底边→抬起后顶边”的世界区间。 */
      hoverSweepBox.min.z = -TILE.height / 2 - HOVER_LIFT + record.hover;
      hoverSweepBox.max.z = TILE.height / 2 + record.hover;
      inverseWorld.copy(root.matrixWorld).invert();
      localPickRay.copy(raycaster.ray).applyMatrix4(inverseWorld);
      if (!localPickRay.intersectBox(hoverSweepBox, localHit)) continue;
      const distance = raycaster.ray.origin.distanceTo(localHit.applyMatrix4(root.matrixWorld));
      if (distance < nearest) {
        nearest = distance;
        picked = record;
      }
    }
    return picked;
  }

  let requestAnimationFrameLoop = null;
  const onPointerMove = (event) => {
    // 其他玩家出牌、牌河/手牌补位等布局动画期间，pick() 会因为 layoutMoving
    // 暂时不可用。此时不能把当前悬停清掉，否则鼠标没离开自家手牌，牌却会
    // 在对手动作刷新时落回去，同牌牌河变暗也会中断。
    if (!inputCanvas || !inputCamera || inputLocked || layoutMoving) return;
    setHovered(pick(event));
  };
  const onPointerLeave = () => setHovered(null);
  const onClick = event => {
    const record = pick(event, true);
    if (!record || !onDiscard) return;
    inputLocked = true;
    setHovered(null);
    onDiscard(record.descriptor.tileId);
  };
  function syncCursor() {
    if (inputCanvas)
      inputCanvas.style.cursor = hovered && legalTiles.has(hovered.descriptor.tileId)
        && !inputLocked && !layoutMoving ? 'pointer' : '';
  }

  function syncHoverCallback() {
    onHover?.(
      hovered && hovered.seat === 0 && hovered.region === 'hand' && legalTiles.has(hovered.descriptor.tileId)
        ? hovered.descriptor.tileId
        : null,
    );
  }

  return {
    group,
    update,
    tick,
    resetSeatPlates: () => plates.reset(),
    /** 把可见宝牌牌面的四角投影到舞台像素坐标，供独立DOM流光层使用。 */
    getDoraScreenQuads(camera, width, height) {
      group.updateMatrixWorld(true);
      const corners = [
        [-TILE.width / 2, TILE.depth / 2 + 0.0002, -TILE.height / 2],
        [TILE.width / 2, TILE.depth / 2 + 0.0002, -TILE.height / 2],
        [TILE.width / 2, TILE.depth / 2 + 0.0002, TILE.height / 2],
        [-TILE.width / 2, TILE.depth / 2 + 0.0002, TILE.height / 2],
      ];
      const point = new Vector3();
      return [...pieces.values()]
        .filter(record => record.isDora && record.descriptor.face)
        .map((record) => {
          record.piece.group.updateWorldMatrix(true, false);
          return corners.map(([x, y, z]) => {
            point.set(x, y, z).applyMatrix4(record.piece.group.matrixWorld).project(camera);
            return {
              x: (point.x * 0.5 + 0.5) * width,
              y: (-point.y * 0.5 + 0.5) * height,
              visible: point.z >= -1 && point.z <= 1,
            };
          });
        })
        .filter(quad => quad.every(point => point.visible));
    },
    bindInteraction({ canvas, camera, requestRender }) {
      inputCanvas = canvas;
      inputCamera = camera;
      requestAnimationFrameLoop = requestRender;
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerleave', onPointerLeave);
      canvas.addEventListener('click', onClick);
    },
    setInput({ legalTileIds = [], discard = null, dimOthers = false, hover = null, callTileId = null, sfx = null }) {
      legalTiles = new Set(legalTileIds);
      onDiscard = discard;
      onHover = hover;
      playSfx = sfx;
      setCallTarget(callTileId != null ? pieces.get(`tile/${callTileId}`) ?? null : null);
      // 立直选牌：自家手牌里不能打出的牌变暗；退出选牌时全部恢复。
      if (dimOthers || dimIllegal) {
        for (const record of pieces.values()) {
          const d = record.descriptor;
          if (d.seat !== 0 || d.region !== 'hand') continue;
          record.piece.setDimmed(dimOthers && !legalTiles.has(d.tileId));
        }
        dimIllegal = dimOthers;
      }
      // 悬停高亮/牌河同牌变暗不等同于“当前可出牌”。对手动作导致legalTiles
      // 暂时为空时，不应清掉仍在鼠标下的手牌悬停；只在该实体离开自家手牌
      // 或已被移除时取消。
      if (hovered && (hovered.seat !== 0 || hovered.region !== 'hand')) setHovered(null);
      syncHoverCallback();
      syncCursor();
    },
    /**
     * 驱动最终和牌／自摸牌飞出。progress 为 0~1；null 恢复原位。
     * tileId 在全桌范围精确查找，因此可抽出仍属于放铳者牌河的荣和牌；
     * 省略时才按 seat 优先取 isDrawn 的自摸牌，并退到最右侧手牌供
     * 独立 HUD 测试使用。
     * 只改最终渲染位移，不改规则快照、record.base 或物理牌归属。
     */
    setWinningTileEffect(seat, progress, tileId = null) {
      if (progress == null) {
        const target = winningEffectTarget(seat);
        winningTileEffects.delete(seat);
        if (target) {
          finishRecord(target);
          target.piece.group.position.y += target.hover;
          target.piece.group.visible = true;
        }
        requestAnimationFrameLoop?.();
        return Boolean(target);
      } else {
        winningTileEffects.set(seat, {
          progress: Math.max(0, Math.min(3, progress)), tileId,
        });
        if (hovered?.seat === seat) setHovered(null);
        const available = Boolean(winningEffectTarget(seat));
        if (!available) winningTileEffects.delete(seat);
        requestAnimationFrameLoop?.();
        return available;
      }
    },
    animateScoreDeltas(state, options = {}) {
      return center.animateScoreDeltas?.(state, {
        requestRender: requestAnimationFrameLoop,
        ...options,
      }) ?? Promise.resolve(false);
    },
    /** 只有整张飞牌的世界包围盒完全离开主相机视锥才返回 true。 */
    isWinningTileOffscreen(seat, camera) {
      const target = winningEffectTarget(seat);
      if (!target || !camera) return false;
      group.updateMatrixWorld(true);
      target.piece.group.updateWorldMatrix(true, true);
      effectBox.setFromObject(target.piece.group);
      camera.updateMatrixWorld(true);
      effectViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      effectFrustum.setFromProjectionMatrix(effectViewProjection);
      return !effectFrustum.intersectsBox(effectBox);
    },
    getDiagnostics: () => ({
      live: true,
      pieces: pieces.size,
      animating: tick(performance.now()),
      phase: lastState?.phase ?? 'ready',
      animationMs: { move: MOVE_MS, shift: SHIFT_MS, discard: DISCARD_MS },
      hoverLiftMm: HOVER_LIFT * 1000,
      hoverSpeed: HOVER_SPEED,
      pondHoverDimFace: hovered?.region === 'hand' ? comparableFace(hovered.descriptor.face) : null,
      hoverSweep: true,
      opponentDiscardFromHand: true,
      ownDrawFromWall: true,
      revealedHands: lastState?.players?.filter(p => p.revealed).length ?? 0,
      laidDownSeat: lastState?.result?.kind === 'win' ? lastState.result.winner : null,
      center: center.getDiagnostics(),
      seatPlates: plates.getDiagnostics(),
    }),
    setTsumoFace() { /* 正对局禁止外观面板改牌。 */ },
    /** 兼容桌面外观接口；薄照片牌不再使用木框。 */
    setWood: (id) => plates.setWood(id),
    dispose() {
      if (inputCanvas) {
        inputCanvas.removeEventListener('pointermove', onPointerMove);
        inputCanvas.removeEventListener('pointerleave', onPointerLeave);
        inputCanvas.removeEventListener('click', onClick);
        inputCanvas.style.cursor = '';
      }
      for (const record of pieces.values()) record.piece.dispose();
      pieces.clear();
      batch?.dispose();
      hiddenRecords = [];
      callMarker.removeFromParent();
      frameGeo.dispose();
      callMat.dispose();
      center.dispose();
      plates.dispose();
      stickGeo.dispose();
      dotGeo.dispose();
      stickMat.dispose();
      dotMat.dispose();
      group.removeFromParent();
    },
  };
}
