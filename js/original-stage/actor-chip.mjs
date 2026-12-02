/**
 * 筹码演员：单枚、叠堆、推入。
 *
 * 两个关键设计：
 *
 * 1. **三段材质**
 *    CylinderGeometry 默认把侧面、顶面、底面分成三组 group，
 *    可以直接传一个材质数组 [侧, 顶, 底]。
 *    这正好对应筹码的 edge 贴图与 face 贴图。
 *
 * 2. **叠堆时每枚随机微旋**
 *    真筹码堆不可能对得整齐。每枚绕 Y 轴随机转一点、
 *    水平方向偏一点，一下子就从“3D 渲染”变成“真东西”。
 *    用 rng 子流而不是 Math.random，保证同种子下番堆形状一致。
 */

import {
  Object3D,
  Mesh,
  MeshStandardMaterial,
  CylinderGeometry,
  Color,
} from 'three';

import { CHIP, TABLE } from './layout.mjs';

export function createChipFactory({
  scene, texture, textures, theme, timeline, perf, rng, audio,
  tableHeight = TABLE.height,
}) {
  const group = new Object3D();
  group.name = 'chips';
  scene.add(group);

  // 独立子流：筹码摆放取多少随机数都不会影响牌序
  const chipRng = rng.fork('stage3d.chips');

  /* ═════ 几何体 ═════ */

  /**
   * 圆柱体。
   *
   * radialSegments 按画质分档：
   *   筹码只有 39mm，屏幕上就几十像素。24 边已经看不出棱角，
   *   而一局牌可能同时存在上百枚，边数直接乘上去。
   */
  const SEG = perf.tier === 'low' ? 14 : perf.tier === 'medium' ? 20 : 26;

  const geo = new CylinderGeometry(CHIP.radius, CHIP.radius, CHIP.thickness, SEG, 1, false);

  /* ═════ 材质 ═════ */

  /** @type {Map<number, MeshStandardMaterial[]>} 面额 → [侧, 顶, 底] */
  const mats = new Map();

  /**
   * 筹码材质。
   *
   * 为什么 roughness 给 0.44：
   *   真筹码是复合黏土压的，表面有一点缎光 ——
   *   既不是塑料那种硬高光，也不是纸片那种完全漫反射。
   */
  async function materialsFor(value) {
    if (mats.has(value)) return mats.get(value);

    const [face, edge] = await Promise.all([
      texture.chipFace(value),
      texture.chipEdge(value),
    ]);

    if (mats.has(value)) return mats.get(value);

    const edgeTex = textures.color(edge.canvas, { repeat: [CHIP.edgeRepeat, 1] });
    const faceTex = textures.color(face.canvas);
    const isDealer = value === 'D';

    const side = new MeshStandardMaterial({
      map: edgeTex,
      roughness: isDealer ? 0.34 : 0.52,
      metalness: isDealer ? 0.68 : 0,
      emissive: new Color(isDealer ? 0x302000 : 0x000000),
      emissiveIntensity: isDealer ? 0.14 : 0,
    });
    const top = new MeshStandardMaterial({
      map: faceTex,
      roughness: isDealer ? 0.27 : 0.44,
      metalness: isDealer ? 0.72 : 0,
      emissive: new Color(isDealer ? 0x3a2803 : 0x000000),
      emissiveIntensity: isDealer ? 0.17 : 0,
    });
    // 底面用同一张图，但单独一个材质实例 ——
    // 以后想给底面压暗（真筹码底面在阴影里）不用改结构
    const bottom = new MeshStandardMaterial({
      map: faceTex,
      roughness: isDealer ? 0.36 : 0.44,
      metalness: isDealer ? 0.62 : 0,
      color: new Color(isDealer ? 0xffffff : 0xd0d0d0),
      emissive: new Color(isDealer ? 0x1d1100 : 0x000000),
      emissiveIntensity: isDealer ? 0.10 : 0,
    });

    const set = [side, top, bottom];
    mats.set(value, set);
    return set;
  }

  /* ═════ 对象池 ═════ */

  const pool = [];
  const live = new Set();

  function acquire() {
    const chip = pool.pop() ?? {
      mesh: new Mesh(geo, null),
      value: 0,
    };
    chip.mesh.castShadow = perf.profile.shadow;
    chip.mesh.receiveShadow = true;
    chip.mesh.visible = true;
    live.add(chip);
    group.add(chip.mesh);
    return chip;
  }

  function release(chip) {
    if (!live.has(chip)) return;
    live.delete(chip);
    chip.mesh.visible = false;
    group.remove(chip.mesh);
    chip.mesh.position.set(0, 0, 0);
    chip.mesh.rotation.set(0, 0, 0);
    pool.push(chip);
  }

  /* ═════ 对外 ═════ */

  /**
   * 放一枚筹码。
   *
   * @param {object} opts
   * @param {number|string} opts.value
   * @param {[number,number]} opts.at  绒布坐标
   * @param {number} [opts.level]      叠堆层索引（0 = 最底层）
   * @param {number} [opts.jitter]     水平抖动幅度（米）
   * @param {number} [opts.rotation]   指定正面朝向；省略时才使用普通筹码的随机微旋
   */
  async function place({ value, at, level = 0, jitter = 0.0016, rotation }) {
    const chip = acquire();
    chip.value = value;
    chip.mesh.material = await materialsFor(value);

    const jx = (chipRng.next() - 0.5) * jitter * 2;
    const jz = (chipRng.next() - 0.5) * jitter * 2;

    chip.mesh.position.set(
      at[0] + jx,
      tableHeight + CHIP.thickness / 2 + level * CHIP.stackStep,
      at[1] + jz,
    );
    // 普通筹码随机微旋；带字符方向要求的庄家筹码由调用方明确指定朝向。
    chip.mesh.rotation.y = Number.isFinite(rotation)
      ? rotation : chipRng.next() * Math.PI * 2;

    return chip;
  }

  /**
   * 堆一摧筹码。
   *
   * @param {object} opts
   * @param {number} opts.value
   * @param {number} opts.count
   * @param {[number,number]} opts.at
   * @param {boolean} [opts.animate] 逐枚落下（带声）
   */
  async function stack({ value, count, at, animate = false }) {
    const chips = [];

    if (!animate || perf.profile.reducedMotion) {
      for (let i = 0; i < count; i += 1) {
        // eslint-disable-next-line no-await-in-loop -- 串行保证层序
        chips.push(await place({ value, at, level: i }));
      }
      return chips;
    }

    for (let i = 0; i < count; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const chip = await place({ value, at, level: i });
      chips.push(chip);

      const targetY = chip.mesh.position.y;
      chip.mesh.position.y = targetY + 0.055;

      audio?.play('chip.lay', {
        volume: 0.5,
        pan: Math.max(-1, Math.min(1, at[0] / 0.86)),
      });

      // eslint-disable-next-line no-await-in-loop
      await timeline.tween({
        target: chip.mesh.position,
        to: { y: targetY },
        duration: 110,
        // outBounce 会弹两下，像真筹码落在布面上
        ease: 'outBounce',
      });
    }

    audio?.play('chip.stack', { volume: 0.6 });
    return chips;
  }

  const offPerf = perf.onChange((p) => {
    for (const chip of live) chip.mesh.castShadow = p.shadow;
    for (const chip of pool) chip.mesh.castShadow = p.shadow;
  });

  const offTheme = theme.onChange(() => {
    // 筹码颜色按国际惯例，不跟主题变 —— 但贴图里的黄铜内环用了主题色，
    // 所以主题变了还是得重建。
    for (const set of mats.values()) {
      for (const m of set) {
        m.map?.dispose();
        m.dispose();
      }
    }
    mats.clear();
    // 场上已有的筹码重新上材质
    for (const chip of live) {
      materialsFor(chip.value).then((set) => {
        chip.mesh.material = set;
      });
    }
  });

  return {
    group,

    place,
    stack,
    remove: release,

    chips: () => [...live],

    clear() {
      const n = live.size;
      for (const chip of [...live]) release(chip);
      return n;
    },

    stats: () => ({ live: live.size, pooled: pool.length, mats: mats.size, segments: SEG }),

    dispose() {
      offPerf();
      offTheme();
      scene.remove(group);
      geo.dispose();
      for (const set of mats.values()) {
        for (const m of set) {
          m.map?.dispose();
          m.dispose();
        }
      }
      mats.clear();
      pool.length = 0;
      live.clear();
    },
  };
}
