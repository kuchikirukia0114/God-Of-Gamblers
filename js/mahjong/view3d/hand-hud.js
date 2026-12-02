/**
 * 自家手牌放大视图：单独一层正交场景。
 *
 * 为什么桌面实体手牌之外仍然保留HUD
 * ──────────────────────────────────
 * 牌只有 2cm 宽。镜头要同时拍到四家牌山（跨度 37cm），
 * 就必须退到一定距离；这个距离下一张牌在屏幕上就只有那么大。
 * 想把手牌拍大，就得推近镜头，但那样牌山就出画了。
 * 因此桌上保留实体摆盘，底部再用独立相机放大同一副手牌。
 *
 * 正交场景的牌按**屏幕像素**摆，
 * 画完透视场景后 clearDepth 再叠上去。
 *
 * 注意牌仍然是真的 3D 网格，不是图片：
 * 同一套几何体、同一张图集、同一份翡翠牌底材质，
 * 所以牌面倒角、侧面白橙分层、玉的透光全都在。
 */

import { Scene, OrthographicCamera, Group, DirectionalLight, HemisphereLight } from 'three';

import { TILE } from '../layout.js';

/**
 * 手牌区的屏幕布局。
 *
 * 全部用比例而不是像素：窗口从 1280 拉到 2560 时，
 * 写死的像素值会让手牌相对画面缩成一条。
 */
const HUD = {
  /**
   * 一张牌占画面高的多少。
   *
   * 雀魂里一张手牌大约占屏高的 12%，14 张并排占满底部。
   * 这个值直接决定「手牌大不大」，是整个文件里最该调的一个。
   */
  tileHeightRatio: 0.125,

  /** 牌底距画面底边，按画面高比例 */
  bottomRatio: 0.035,

  /**
   * 牌与牌的水平间隙，按牌宽比例。
   *
   * 旧版桌面手牌用的是 0.113 / 0.105 = 1.076，也就是 7.6% 的缝。
   * 这里取同一个值，让 HUD 手牌和桌上别家手牌看着是同一副牌。
   */
  gapRatio: 0.076,

  /** 摸牌那张跟手牌的额外间隙，按牌宽比例 */
  tsumoGapRatio: 0.55,

  /**
   * 牌往后仰的角度（弧度）。
   *
   * 正交相机下完全正对镜头的牌是完全扁的，看不出厚度，
   * 像贴纸。往后仰一点就能看到牌的上沿和一点侧面，立刻有实体感。
   * 旧版用的是 -0.10，这里略大一点。
   */
  tiltX: -0.16,

  /** 选中（将来用）时往上抬多少，按牌高比例 */
  liftRatio: 0.16,
};

/**
 * 建手牌 HUD 层。
 *
 * @param {object} opts.tiles  createTileFactory() 的返回值
 */
export function createHandHud({ tiles, bottomRatio = HUD.bottomRatio }) {
  const scene = new Scene();

  /*
   * 正交相机的可视范围每次 resize 重算，这里先给个占位。
   * near 要给负值：牌往后仰以后上沿会跑到 z>0 一侧，
   * near=0 会把牌的上半截掉。
   */
  const camera = new OrthographicCamera(-1, 1, 1, -1, -1000, 1000);
  camera.position.z = 10;

  /*
   * HUD 层自己的灯。
   *
   * 不能沿用主场景的灯：那批灯是按和室屋顶摄影杆摆的，
   * 而这一层的牌在屏幕坐标里、离原点几百个单位，
   * 拿那些灯来照只会得到一片死黑。
   *
   * 光从左上方来，跟主场景的主光方向保持一致，
   * 否则手牌的高光会跟桌上的牌明显不是一个光源。
   */
  scene.add(new HemisphereLight(0xffffff, 0x9a8f7a, 2.0));
  const key = new DirectionalLight(0xfff4e0, 2.4);
  key.position.set(-320, 520, 780);
  scene.add(key);

  const group = new Group();
  group.name = 'hand-hud';
  scene.add(group);

  /** 当前摆着的牌件，与 hand 数组一一对应 */
  let pieces = [];
  /** 最后一张是不是摸上来的（要单独留缝）*/
  let hasTsumo = false;

  let width = 1;
  let height = 1;

  /** 自动验收用：每张牌在屏幕上的位置与尺寸 */
  let metrics = null;

  /**
   * 重排。
   *
   * 屏幕坐标系：原点在画面中心，+X 向右，+Y 向上（跟 DOM 相反）。
   */
  function layout() {
    if (!pieces.length) {
      metrics = null;
      return;
    }

    /*
     * 缩放系数。
     *
     * 牌的几何体是按真实尺寸（米）建的，而这一层的单位是像素。
     * 把「牌高」映射到「画面高的百分之几」就得到缩放系数。
     */
    const targetH = height * HUD.tileHeightRatio;
    let scale = targetH / TILE.height;

    const step = TILE.width * (1 + HUD.gapRatio) * scale;
    const tsumoGap = hasTsumo ? TILE.width * HUD.tsumoGapRatio * scale : 0;

    /*
     * 窄屏保底：摆不下就整体缩。
     *
     * 不能只靠 tileHeightRatio 定死——竖屏或窄窗口下
     * 14 张牌会直接溢出屏幕两侧。
     */
    const spanWanted = step * pieces.length + tsumoGap;
    const spanAllowed = width * 0.94;
    if (spanWanted > spanAllowed) scale *= spanAllowed / spanWanted;

    const stepFinal = TILE.width * (1 + HUD.gapRatio) * scale;
    const tsumoGapFinal = hasTsumo ? TILE.width * HUD.tsumoGapRatio * scale : 0;
    const span = stepFinal * pieces.length + tsumoGapFinal;

    // 站立的牌：屏幕上的高度就是牌的长边
    const tileH = TILE.height * scale;
    const y = -height / 2 + height * bottomRatio + tileH / 2;
    const left = -span / 2 + stepFinal / 2;

    // 后仰会把牌厚投到屏幕高度；HUD边界不能只按牌长，否则会漏报遮挡。
    const projectedH = (TILE.height * Math.cos(HUD.tiltX)
      + TILE.depth * Math.abs(Math.sin(HUD.tiltX))) * scale;
    const rects = [];
    pieces.forEach((piece, i) => {
      // 摸牌那张在自己前面多让一个缝
      const extra = hasTsumo && i === pieces.length - 1 ? tsumoGapFinal : 0;
      const x = left + stepFinal * i + extra;

      piece.group.position.set(x, y, 0);
      piece.group.scale.setScalar(scale);
      /*
       * 只绕 X 仰，不绕 Y。
       *
       * 牌件自身牌面朝 +Y，要转到朝向镜头（+Z）得绕 X 转 90°；
       * 再往回括一点就是后仰。
       */
      piece.group.rotation.set(Math.PI / 2 + HUD.tiltX, 0, 0);

      rects.push({
        // 转成「画面左上角为原点」的比例坐标，验收时好写断言
        cx: (x + width / 2) / width,
        cy: (height / 2 - y) / height,
        w: (TILE.width * scale) / width,
        h: projectedH / height,
      });
    });

    metrics = {
      count: pieces.length,
      hasTsumo,
      scale,
      spanRatio: span / width,
      tileHeightRatio: tileH / height,
      rects,
    };
  }

  return {
    scene,
    camera,

    get metrics() { return metrics; },
    /** 返回当前显示牌面，供双视图一致性检查；不暴露内部牌件数组。 */
    get faces() { return pieces.map((piece) => piece.face); },

    /**
     * 换一副手牌。
     *
     * @param {string[]} hand   13 张手牌，已排序
     * @param {string=}  tsumo  摸上来那张，摆在最右侧并留缝
     */
    setHand(hand, tsumo) {
      for (const piece of pieces) piece.dispose();
      pieces = [];

      const all = tsumo ? [...hand, tsumo] : [...hand];
      hasTsumo = Boolean(tsumo);

      for (const face of all) {
        const piece = tiles.create(face);
        group.add(piece.group);
        pieces.push(piece);
      }
      layout();
    },

    /** 只换摸牌那张的牌面，不重建整副手牌 */
    setTsumoFace(face) {
      if (!hasTsumo || !pieces.length) return;
      pieces[pieces.length - 1].setFace(face);
    },

    /** 画布尺寸变了要调。单位是 CSS 像素 */
    resize(w, h) {
      width = Math.max(1, w);
      height = Math.max(1, h);
      camera.left = -width / 2;
      camera.right = width / 2;
      camera.top = height / 2;
      camera.bottom = -height / 2;
      camera.updateProjectionMatrix();
      layout();
    },

    dispose() {
      for (const piece of pieces) piece.dispose();
      pieces = [];
      group.removeFromParent();
    },
  };
}
