/**
 * 卡牌演员：几何、双面材质、飞行、翻面。
 *
 * 四个关键设计：
 *
 * 1. **嵌套坐标系**，避开欧拉角耦合
 *
 *      root   位置 + yaw（牌在桌面上的朝向，绕 Y）
 *        └ pitch  飞行中的抬头摆动（绕 X，小角度）
 *            └ flip   左右翻面（绕 Z，0 = 牌面向上，π = 牌背向上）
 *                └ 三个 mesh
 *
 *    把 yaw 与 flip 写在同一个 rotation 上会互相影响（欧拉角不可交换），
 *    发牌动画里就会出现“翻到一半牌自己扭了”。拆开就彻底没这个问题。
 *
 * 2. **本地原点在牌的中心平面**
 *    这样翻牌是绕自己翻，而不是绕一个偏轴翻。
 *
 * 3. **对象池**
 *    一局牌可能发几十张，每张都 new Mesh 会不断堆几何体与显存。
 *
 * 4. **牌体 + 两张皮**
 *    牌只有 0.55mm 厚，但侧面必须存在 —— 否则叠牌时看不出层数，
 *    而且斜视角下牌会薄得像贴纸。
 */

import {
  Object3D,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ShapeGeometry,
  ExtrudeGeometry,
  Color,
  DoubleSide,
} from 'three';

import { CARD, TABLE, SHOE, DEAL } from './layout.mjs';
import { roundedRectShape, layFlatWithNormalizedUv } from './geom.mjs';

export function createCardFactory({
  scene, texture, textures, theme, timeline, perf, audio,
  tableHeight = TABLE.height,
}) {
  const group = new Object3D();
  group.name = 'cards';
  scene.add(group);

  const palette = () => theme.get().color;

  /* ═════ 几何体（所有牌共用一份） ═════ */

  const halfW = CARD.width / 2;
  const halfH = CARD.height / 2;
  const half = CARD.thickness / 2;

  /**
   * 牌体：圆角矩形拉伸体。
   * 不开 bevel —— 0.55mm 厚的东西再倒角只会产生垃圾三角面。
   */
  const bodyGeo = new ExtrudeGeometry(
    roundedRectShape(halfW, halfH, CARD.cornerRadius),
    { depth: CARD.thickness, bevelEnabled: false, curveSegments: 4 },
  );
  /**
   * ExtrudeGeometry 从本地 z=0 向 +Z 拉伸。绕 X 轴 -90° 后，
   * +Z 实际变成 +Y（旧注释误写成 -Y），所以范围是 y=0..thickness。
   * 必须向下平移半个厚度，才能让牌体中心落在 y=0。
   *
   * 旧代码向上平移了 half，牌体跑到 y=half..3*half，
   * 正面皮位于 y=half+skin，刚好陷在牌体里面，于是只看到空白纸体。
   */
  bodyGeo.rotateX(-Math.PI / 2);
  bodyGeo.translate(0, -half, 0);
  bodyGeo.computeVertexNormals();

  /** 面片：圆角矩形平面，UV 已归一到 0~1 */
  function skinGeometry() {
    const geo = new ShapeGeometry(roundedRectShape(halfW, halfH, CARD.cornerRadius), 4);
    return layFlatWithNormalizedUv(geo, halfW, halfH);
  }

  /** 正面：法线指 +Y */
  const faceGeo = skinGeometry();
  /**
   * 背面：法线指 -Y。
   *
   * 先绕 Z 翻 180°（左右镜像）再绕 X 翻 180°（上下翻），
   * 两次合起来等于“翻到背面且图案不逆”。
   * 只翻一次的话牌背图案会是镜像的 —— 对称花纹看不出来，
   * 但将来如果牌背带 logo 就现形了。
   */
  const backGeo = skinGeometry();
  backGeo.rotateZ(Math.PI);
  backGeo.rotateX(Math.PI);

  /* ═════ 材质 ═════ */

  /** 牌体（侧面）：微黄旧纸 */
  const initialSkin = texture.getCardSkin?.();
  const bodyMat = new MeshStandardMaterial({
    color: new Color(initialSkin?.face === 'vintage' ? '#b5a28c' : palette().card),
    roughness: 0.82,
    metalness: 0,
  });

  /** @type {Map<string, MeshBasicMaterial>} */
  const faceMats = new Map();
  /** @type {MeshBasicMaterial|null} 牌背材质，所有牌共用 */
  let backMat = null;
  /** @type {Promise<MeshBasicMaterial>|null} */
  let backPending = null;

  /**
   * 牌面材质。
   *
   * 使用 MeshBasicMaterial：点数与花色属于必须可读的信息，不能随房间灯光
   * 消失。牌体侧面仍用 StandardMaterial 接受明暗和阴影，立体感不会丢。
   * toneMapped=false 防止 ACES 再把白纸与浅色花色压成一片。
   */
  async function faceMaterial(id) {
    if (faceMats.has(id)) return faceMats.get(id);

    const result = await texture.cardFace(id);
    // 并发时可能已经有人建好了，再查一次避免重复上传显存
    if (faceMats.has(id)) return faceMats.get(id);

    const mat = new MeshBasicMaterial({
      map: textures.cardFace(result.canvas),
      color: 0xffffff,
      side: DoubleSide,
      toneMapped: false,
    });
    faceMats.set(id, mat);
    return mat;
  }

  function backMaterial() {
    if (backMat) return Promise.resolve(backMat);
    if (backPending) return backPending;

    backPending = texture.cardBack().then((result) => {
      backMat = new MeshBasicMaterial({
        map: textures.cardFace(result.canvas),
        color: 0xffffff,
        side: DoubleSide,
        toneMapped: false,
      });
      backPending = null;
      return backMat;
    });
    return backPending;
  }

  /* ═════ 对象池 ═════ */

  /** @type {object[]} */
  const pool = [];
  /** @type {Set<object>} 在场上的牌 */
  const live = new Set();

  function build() {
    const root = new Object3D();
    const pitch = new Object3D();
    const flip = new Object3D();
    root.add(pitch);
    pitch.add(flip);

    const body = new Mesh(bodyGeo, bodyMat);
    body.castShadow = perf.profile.shadow;
    body.receiveShadow = true;
    flip.add(body);

    const face = new Mesh(faceGeo, bodyMat);
    face.position.y = half + CARD.skin;
    flip.add(face);

    const back = new Mesh(backGeo, bodyMat);
    back.position.y = -half - CARD.skin;
    flip.add(back);

    return { root, pitch, flip, body, face, back, id: null, concealed: false, shadowEnabled: true };
  }

  function acquire() {
    const card = pool.pop() ?? build();
    card.shadowEnabled = true;
    card.body.castShadow = perf.profile.shadow;
    card.root.visible = true;
    live.add(card);
    group.add(card.root);
    return card;
  }

  function release(card) {
    if (!live.has(card)) return;
    live.delete(card);
    card.root.visible = false;
    group.remove(card.root);
    card.root.position.set(0, 0, 0);
    card.root.rotation.set(0, 0, 0);
    card.pitch.rotation.set(0, 0, 0);
    card.flip.rotation.set(0, 0, 0);
    card.concealed = false;
    card.id = null;
    pool.push(card);
  }

  /** 给牌换上对应的面/背材质 */
  async function dress(card, id, concealed = false) {
    const [fm, bm] = await Promise.all([faceMaterial(id), backMaterial()]);
    card.concealed = concealed;
    // 隐藏牌的上下两张贴片都使用牌背；即使双面材质或极端视角也绝不会泄露牌面。
    card.face.material = concealed ? bm : fm;
    card.back.material = bm;
    card.body.material = bodyMat;
  }

  /**
   * 将双面牌背的隐藏牌恢复为真实正面材质，但保持当前扣牌姿态。
   * 玩法层随后再调用 flip，才能既不提前泄露牌面，又完整播放翻牌动画。
   */
  async function reveal(card) {
    if (!card?.id) throw new Error('无法公开没有牌面 id 的扑克');
    card.face.material = await faceMaterial(card.id);
    card.concealed = false;
  }

  /** 牌的中心平面应该在多高（让牌底刚好贴在 lift 高处） */
  function centerY(lift) {
    return tableHeight + lift + half;
  }

  /* ═════ 放牌（无动画） ═════ */

  /**
   * @param {object} opts
   * @param {string} opts.id            牌 id，如 'SA'
   * @param {[number,number]} opts.at   绒布坐标 [x, z]
   * @param {number} [opts.lift]        离绒布高度（叠牌时用）
   * @param {number} [opts.yaw]
   * @param {boolean} [opts.faceUp]
   * @param {boolean} [opts.concealed]   正反两面均显示牌背
   */
  async function place({ id, at, lift = 0, yaw = 0, faceUp = true, concealed = false }) {
    const card = acquire();
    await dress(card, id, concealed);

    card.id = id;
    card.root.position.set(at[0], centerY(lift), at[1]);
    card.root.rotation.y = yaw;
    card.pitch.rotation.x = 0;
    card.flip.rotation.z = faceUp && !concealed ? 0 : Math.PI;
    return card;
  }

  /* ═════ 发牌 ═════ */

  /**
   * 从发牌靴飞一张牌到指定位置。
   *
   * 分两段：弧线飞行 → （若需要）翻面。
   * 不一边飞一边翻：那样很花但看不清牌面，真牌桌也是先发后翻。
   *
   * @returns {Promise} 完成时 resolve（兼容 timeline 句柄）
   */
  function deal({ id, at, lift = 0, yaw = 0, faceUp = true, concealed = false, delay = 0, from, fromY, fromYaw = 0 } = {}) {
    const start = from ?? SHOE.position;
    // 可视牌靴可传入真实顶牌高度；普通发牌仍使用默认牌靴出口高度。
    const startY = fromY ?? tableHeight + SHOE.exitY;
    const pickupY = startY + .016;
    const endY = centerY(lift);

    // 系统级“减少动画”：直接落位
    if (perf.profile.reducedMotion) {
      return place({ id, at, lift, yaw, faceUp, concealed });
    }

    return timeline.seq([
      () => (delay > 0 ? timeline.wait(delay) : null),

      async () => {
        const card = acquire();
        await dress(card, id, concealed);
        card.id = id;

        // 顶牌继承可视牌堆方向；常规发牌时牌堆已是纵向，这里主要表现先抬起再飞出。
        card.flip.rotation.z = Math.PI;
        card.pitch.rotation.x = 0;
        card.root.rotation.y = fromYaw;
        card.root.position.set(start[0], startY, start[1]);

        const pickup = { y: startY, yaw: fromYaw };
        await timeline.tween({
          target: pickup,
          to: { y: pickupY, yaw: 0 },
          duration: DEAL.pickupDuration,
          ease: 'inOutCubic',
          onUpdate: () => {
            card.root.position.y = pickup.y;
            card.root.rotation.y = pickup.yaw;
          },
        });

        // 飞行中 yaw 从“指向目标”转到“摆正”，像真牌那样滑过去
        const aimYaw = Math.atan2(at[0] - start[0], at[1] - start[1]);

        audio?.play('card.deal', {
          // 坐位在左就从左边响，空间感很便宜就能拿到
          pan: Math.max(-1, Math.min(1, at[0] / 0.86)),
        });

        await timeline.tween({
          duration: DEAL.flyDuration,
          ease: 'outCubic',
          onUpdate: (t) => {
            const x = start[0] + (at[0] - start[0]) * t;
            const z = start[1] + (at[1] - start[1]) * t;
            // 抛物线：4t(1-t) 在 t=0.5 时取最大值 1
            const arc = 4 * t * (1 - t) * DEAL.arcHeight;
            card.root.position.set(x, pickupY + (endY - pickupY) * t + arc, z);

            // 自旋：中段转得多，两头收住
            card.root.rotation.y = concealed
              ? yaw
              : aimYaw + (yaw - aimYaw) * t + Math.sin(t * Math.PI) * DEAL.spin * 0.35;

            // 隐藏牌全程平滑滑行，绝不抬头或做出类似翻面的动作。
            card.pitch.rotation.x = concealed ? 0 : Math.sin(t * Math.PI) * 0.20;
          },
          onComplete: () => {
            card.root.position.set(at[0], endY, at[1]);
            card.root.rotation.y = yaw;
            card.pitch.rotation.x = 0;
          },
        });

        audio?.play('card.place', { volume: 0.72 });

        if (faceUp && !concealed) await flipCard(card, true);

        // 【重要】不能 return card —— card 本身不是 thenable，没问题，
        // 但为了与 timeline.seq 的返回约定一致，这里只回普通值。
        return { card: card.id };
      },
    ]);
  }

  /**
   * 左右翻牌。
   *
   * 绕本地 Z 轴旋转，左右边缘依次抬起；同时把整张牌抬高再落回，
   * 避免翻转中的牌边穿过桌面。
   */
  function flipCard(card, faceUp = true) {
    if (card.concealed) {
      card.pitch.rotation.x = 0;
      card.flip.rotation.z = Math.PI;
      return Promise.resolve({ skipped: true, concealed: true });
    }
    const to = faceUp ? 0 : Math.PI;
    const fromZ = card.flip.rotation.z;
    if (Math.abs(fromZ - to) < 1e-4) return Promise.resolve({ skipped: true });

    if (perf.profile.reducedMotion) {
      card.flip.rotation.z = to;
      return Promise.resolve({ instant: true });
    }

    const baseY = card.root.position.y;
    const hop = CARD.width * 0.45;

    audio?.play('card.slide', { volume: 0.5 });

    const state = { p: 0 };
    return timeline.tween({
      target: state,
      to: { p: 1 },
      duration: DEAL.flipDuration,
      // 翻转保持匀角速度：260ms 内每帧转过近似相同角度。
      // 不能使用 outCubic——它会让第一帧猛转约 30°，前半段几乎翻完、后半段拖慢，
      // FPS 虽正常但肉眼会觉得“卡一下再慢慢归位”。抬升仍使用对称正弦曲线。
      ease: 'linear',
      onUpdate: () => {
        const p = state.p;
        card.flip.rotation.z = fromZ + (to - fromZ) * p;
        card.root.position.y = baseY + Math.sin(p * Math.PI) * hop;
      },
      onComplete: () => {
        card.flip.rotation.z = to;
        card.root.position.y = baseY;
      },
    });
  }

  /* ═════ 主题与画质 ═════ */

  const offTheme = theme.onChange(() => {
    bodyMat.color.set(palette().card);

    // 牌面来自图集，不受主题影响；牌背可能换颜色，丢掉重建。
    const stale = backMat;
    backMat = null;
    backPending = null;

    backMaterial().then((m) => {
      for (const card of [...live, ...pool]) {
        card.back.material = m;
        if (card.concealed) card.face.material = m;
      }
      // 等新材质都挂上去了再释放旧的，否则会有一帧白牌
      stale?.map?.dispose();
      stale?.dispose();
    });
  });

  const offPerf = perf.onChange((p) => {
    for (const card of live) card.body.castShadow = p.shadow && card.shadowEnabled;
    for (const card of pool) card.body.castShadow = p.shadow && card.shadowEnabled;
  });

  async function setCardSkin(rawSkin) {
    const skin = texture.setCardSkin ? texture.setCardSkin(rawSkin) : null;
    bodyMat.color.set(skin?.face === 'vintage' ? '#b5a28c' : palette().card);

    const oldFaceMats = [...faceMats.values()];
    const oldBackMat = backMat;
    faceMats.clear();
    backMat = null;
    backPending = null;

    const newBackMat = await backMaterial();
    const allCards = [...live, ...pool];
    await Promise.all(allCards.map(async (card) => {
      card.back.material = newBackMat;
      if (card.concealed || !card.id) {
        card.face.material = newBackMat;
      } else {
        card.face.material = await faceMaterial(card.id);
      }
    }));

    for (const m of oldFaceMats) {
      if (![...faceMats.values()].includes(m)) {
        m.map?.dispose();
        m.dispose();
      }
    }
    if (oldBackMat && oldBackMat !== newBackMat) {
      oldBackMat.map?.dispose();
      oldBackMat.dispose();
    }
    return skin;
  }

  return {
    group,

    place,
    deal,
    flip: flipCard,
    reveal,
    setCardSkin,
    getCardSkin: () => texture.getCardSkin?.() ?? null,

    setShadow(card, enabled = true) {
      card.shadowEnabled = Boolean(enabled);
      card.body.castShadow = perf.profile.shadow && card.shadowEnabled;
    },

    /** 空闲期牌面预热使用；只复用正式材质缓存，不创建场景对象。 */
    prepareFace: faceMaterial,

    /** 当前场上的牌 */
    cards: () => [...live],

    /** 回收一张 */
    remove: release,

    /** 清空牌面，重开一局时用 */
    clear() {
      const n = live.size;
      for (const card of [...live]) release(card);
      return n;
    },

    stats: () => ({
      live: live.size,
      pooled: pool.length,
      faceMats: faceMats.size,
    }),

    dispose() {
      offTheme();
      offPerf();
      scene.remove(group);
      bodyGeo.dispose();
      faceGeo.dispose();
      backGeo.dispose();
      for (const m of faceMats.values()) {
        m.map?.dispose();
        m.dispose();
      }
      faceMats.clear();
      backMat?.map?.dispose();
      backMat?.dispose();
      bodyMat.dispose();
      pool.length = 0;
      live.clear();
    },
  };
}
