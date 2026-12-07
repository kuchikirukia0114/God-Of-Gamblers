/** 正式日麻适配层。同步、无DOM/Three.js/定时器；完整暗牌留在私有引擎。
 * 固定版本库的下划线字段仅在本模块与notation.js中适配，不渗入HUD。
 */
import M from '../../../vendor/majiang-core/majiang.js';
import { RULE_OPTIONS, PARTICIPANTS } from '../config.js';
import { PhysicalWall } from './physical-wall.js';
import { concealedCodes, codeOf, faceOf, parseMeld, sortPhysical } from './notation.js';

const clone = (value) => structuredClone(value);
const WIND = ['东', '南', '西', '北'];
const LABEL = {
  chi: '吃',
  pon: '碰',
  kan: '杠',
  ankan: '暗杠',
  riichi: '立直',
  tsumo: '自摸',
  ron: '荣和',
  pass: '过',
  abort: '九种九牌流局',
};

const plainTile = ({ id, face, called = false }) => ({ id, face, called });

function cloneMeldForResult(meld) {
  return {
    code: meld.code,
    kind: meld.kind,
    direction: meld.direction,
    added: Boolean(meld.added),
    from: meld.from,
    tiles: meld.tiles.map(plainTile),
  };
}

/** 接管上游的异步运行机制：只走显式advance，不调用start/next/do_sync。 */
class SyncGame extends M.Game {
  constructor(owner, seed) {
    super([], () => {}, M.rule(RULE_OPTIONS), '四人东');
    this.owner = owner;
    this.seed = seed;
    this.handNumber = 0;
    this._sync = true;
    this._model.player = PARTICIPANTS.map((p) => p.name);
  }
  delay(callback) {
    return callback();
  }
  say() {
    /* 声音由提交后的事件触发，不能在预告阶段播放。 */
  }
  call_players(type, messages) {
    this._status = type;
    this._reply = Array.from({ length: 4 }, () => ({}));
    this.owner.changed(type, messages[0][type]);
  }
  notify_players(type, messages) {
    this.owner.notified(type, messages[0][type]);
  }
  qipai() {
    this.handNumber++;
    const dealer = (this._model.qijia + this._model.jushu) % 4;
    const wall = new PhysicalWall(
      this._rule,
      (this.seed + this.handNumber * 2654435761) >>> 0,
      this.handNumber,
      dealer,
    );
    super.qipai(wall);
  }
}

export class MahjongEngine {
  #game;
  #options = new Map();
  #hands = [];
  #drawn = [];
  #ponds = [];
  #melds = [];
  #result = null;
  #events = [];
  #eventId = 0;
  #revision = 0;
  #last = null;
  #status = 'ready';

  constructor({ seed = 1 } = {}) {
    this.#game = new SyncGame(this, seed);
  }
  get revision() {
    return this.#revision;
  }
  get phase() {
    return this.#status;
  }
  get pendingSeats() {
    return [...this.#options.keys()];
  }
  start() {
    if (this.#status !== 'ready') return false;
    this.#game.kaiju(0);
    return true;
  }
  #event(type, data = {}) {
    this.#events.push({ id: ++this.#eventId, type, ...data });
    if (this.#events.length > 32) this.#events.shift();
  }
  notified(type) {
    if (type === 'kaigang') this.#event('dora');
  }
  #take(seat, face, preferDrawn = false) {
    const hand = this.#hands[seat];
    let i = preferDrawn ? hand.findIndex((t) => t.id === this.#drawn[seat] && t.face === face) : -1;
    if (i < 0) i = hand.findIndex((t) => t.face === face && t.id !== this.#drawn[seat]);
    if (i < 0) i = hand.findIndex((t) => t.face === face);
    if (i < 0) throw new Error(`物理手牌中找不到 ${seat}:${face}`);
    return hand.splice(i, 1)[0];
  }
  changed(type, data) {
    const g = this.#game,
      model = g.model;
    this.#status = type;
    this.#revision++;
    this.#options.clear();
    const pid = (seat) => model.player_id[seat];
    if (type === 'qipai') {
      const dealt = model.shan.takeDrawn();
      this.#hands = Array.from({ length: 4 }, (_, l) => dealt.slice(l * 13, l * 13 + 13));
      this.#drawn = [null, null, null, null];
      this.#ponds = [[], [], [], []];
      this.#melds = [[], [], [], []];
      this.#result = null;
      this.#last = null;
      this.#event('start', { dice: model.shan.dice });
    } else if (type === 'zimo' || type === 'gangzimo') {
      const [tile] = model.shan.takeDrawn();
      this.#hands[model.lunban].push(tile);
      this.#drawn[model.lunban] = tile.id;
      this.#event('draw', { player: pid(model.lunban) }); // 不含摸牌内容
    } else if (type === 'dapai') {
      const seat = data.l,
        tile = this.#take(seat, faceOf(data.p), data.p.includes('_'));
      this.#drawn[seat] = null;
      const discard = { ...tile, riichi: data.p.includes('*'), called: false };
      this.#ponds[seat].push(discard);
      this.#last = { seat, discard };
      this.#event('discard', { player: pid(seat), face: tile.face, riichi: discard.riichi });
      if (discard.riichi)
        this.#event(g._lizhi[seat] === 2 ? 'double-riichi' : 'riichi', { player: pid(seat) });
    } else if (type === 'fulou') {
      const meld = parseMeld(data.m),
        seat = data.l;
      const claimed = this.#last.discard;
      claimed.called = true;
      claimed.calledBy = pid(seat);
      claimed.callKind = meld.kind === 'kan' ? 'daiminkan' : meld.kind;
      const tiles = meld.tiles.map((t) =>
        t.called ? { id: claimed.id, face: claimed.face } : this.#take(seat, t.face),
      );
      this.#melds[seat].push({
        ...meld,
        tiles: tiles.map((t, i) => ({ ...t, called: meld.tiles[i].called })),
        from: pid(this.#last.seat),
      });
      this.#drawn[seat] = null;
      this.#event(meld.kind, { player: pid(seat), action: claimed.callKind, claimed: claimed.face, faces: meld.tiles.filter((tile) => !tile.called).map((tile) => tile.face) });
    } else if (type === 'gang') {
      const meld = parseMeld(data.m),
        seat = data.l;
      if (meld.added) {
        const index = this.#melds[seat].findIndex((m) => m.code === data.m.slice(0, -1));
        if (index < 0) throw new Error('加杠未找到原碰');
        const tile = this.#take(seat, data.m.at(-1) + data.m[0]);
        this.#melds[seat][index] = {
          ...this.#melds[seat][index],
          ...meld,
          tiles: [...this.#melds[seat][index].tiles, { ...tile, called: false }],
        };
      } else {
        const tiles = meld.tiles.map((t) => ({ ...this.#take(seat, t.face), called: false }));
        this.#melds[seat].push({ ...meld, tiles, from: pid(seat) });
      }
      this.#drawn[seat] = null;
      this.#event('kan', { player: pid(seat), action: meld.added ? 'kakan' : 'ankan', faces: meld.added ? [data.m.at(-1) + data.m[0]] : meld.tiles.map((tile) => tile.face) });
    } else if (type === 'hule') {
      const deltas = Array(4).fill(0);
      data.fenpei.forEach((v, l) => {
        deltas[pid(l)] = v;
      });
      const winnerSeat = data.l;
      const ronTile = data.baojia != null && this.#last?.discard ? plainTile(this.#last.discard) : null;
      const tsumoId = data.baojia == null ? this.#drawn[winnerSeat] : null;
      const tsumoTile = tsumoId
        ? this.#hands[winnerSeat].find((tile) => tile.id === tsumoId) ?? null
        : null;
      const winningTile = ronTile ?? (tsumoTile ? plainTile(tsumoTile) : null);
      const displayConcealed = sortPhysical(
        this.#hands[winnerSeat].filter((tile) => tile.id !== winningTile?.id),
      ).map(plainTile);
      // 荣和牌仍在放铳者牌河中，需显式补入赢家动画牌组；自摸牌已在手牌中。
      const animationConcealed = [
        ...displayConcealed,
        ...(winningTile ? [winningTile] : []),
      ];
      const exposed = this.#melds[winnerSeat].flatMap(meld => (
        meld.tiles.map(({ id, face }) => ({ id, face }))
      ));
      this.#result = {
        kind: 'win',
        winner: pid(data.l),
        from: data.baojia == null ? null : pid(data.baojia),
        fu: data.fu ?? 0,
        han: data.fanshu ?? 0,
        yakuman: data.damanguan ?? 0,
        yaku: (data.hupai ?? []).map((y) => ({ name: y.name, han: y.fanshu })),
        deltas,
        ura: (data.fubaopai ?? []).map(faceOf),
        faces: concealedCodes(M.Shoupai.fromString(data.shoupai)).map(faceOf),
        hand: {
          concealed: displayConcealed,
          winning: winningTile,
          melds: this.#melds[winnerSeat].map(cloneMeldForResult),
        },
        animationTiles: [...animationConcealed, ...exposed],
      };
      this.#event(data.baojia == null ? 'tsumo' : 'ron', { player: pid(data.l) });
    } else if (type === 'pingju') {
      const deltas = Array(4).fill(0);
      data.fenpei.forEach((v, l) => {
        deltas[pid(l)] = v;
      });
      const tenpai = [];
      const waits = {};
      const drawHands = Array.isArray(data.shoupai) ? data.shoupai : [];
      drawHands.forEach((s, l) => {
        if (!s) return;
        const player = pid(l);
        tenpai.push(player);
        try {
          waits[player] = (M.Util.tingpai(M.Shoupai.fromString(s)) ?? []).map(faceOf);
        } catch {
          waits[player] = [];
        }
      });
      this.#result = {
        kind: 'draw',
        name: data.name,
        deltas,
        tenpai,
        waits,
      };
      this.#event('draw-end', { action: data.name === '九種九牌' ? 'abort_kyuushu' : null, player: pid(model.lunban) });
    } else if (type === 'jieju') {
      this.#result = {
        kind: 'match',
        scores: [...data.defen],
        ranks: [...data.rank],
        points: [...data.point],
      };
      this.#event('match-end');
    }
    this.#buildOptions();
  }
  #buildOptions() {
    const g = this.#game,
      m = g.model,
      type = this.#status;
    const put = (seat, options) => {
      if (!options.length) return;
      const player = m.player_id[seat];
      this.#options.set(
        player,
        options.map((o, i) => ({ ...o, id: `${this.#revision}:${player}:${i}` })),
      );
    };
    const discardOptions = (seat) => {
      const options = [];
      for (const p of g.get_dapai() ?? []) {
        const face = faceOf(p),
          isDrawn = p.includes('_');
        const candidates = this.#hands[seat].filter(
          (t) => t.face === face && (!isDrawn || t.id === this.#drawn[seat]),
        );
        for (const tile of candidates) {
          const raw =
            tile.id === this.#drawn[seat] && g.model.shoupai[seat]._zimo?.length === 2
              ? codeOf(face) + '_'
              : codeOf(face);
          if (!(g.get_dapai() ?? []).includes(raw)) continue;
          if (options.some((o) => o.type === 'discard' && o.tileId === tile.id)) continue;
          options.push({
            type: 'discard',
            tileId: tile.id,
            face,
            code: raw,
            reply: { dapai: raw },
          });
          if (['zimo', 'gangzimo'].includes(type) && g.allow_lizhi(raw)) {
            options.push({
              type: 'riichi',
              label: LABEL.riichi,
              tileId: tile.id,
              face,
              code: raw,
              reply: { dapai: raw + '*' },
            });
          }
        }
      }
      return options;
    };
    if (['zimo', 'gangzimo'].includes(type)) {
      const l = m.lunban,
        opts = discardOptions(l);
      if (g.allow_hule()) opts.push({ type: 'tsumo', label: LABEL.tsumo, reply: { hule: '-' } });
      if (g.allow_pingju())
        opts.push({ type: 'abort', label: LABEL.abort, reply: { daopai: '-' } });
      for (const code of g.get_gang_mianzi() ?? []) {
        const meld = parseMeld(code);
        opts.push({
          type: 'kan',
          label: meld.kind === 'ankan' ? '暗杠' : '加杠',
          code,
          faces: meld.tiles.map((t) => t.face),
          reply: { gang: code },
        });
      }
      put(l, opts);
    } else if (type === 'fulou' && !g._gang) put(m.lunban, discardOptions(m.lunban));
    else if (type === 'dapai' || (type === 'gang' && !/^[mpsz]\d{4}$/.test(g._gang))) {
      for (let step = 1; step < 4; step++) {
        const l = (m.lunban + step) % 4,
          opts = [];
        if (g.allow_hule(l)) opts.push({ type: 'ron', label: LABEL.ron, reply: { hule: '-' } });
        if (type === 'dapai') {
          for (const code of [
            ...(g.get_chi_mianzi(l) ?? []),
            ...(g.get_peng_mianzi(l) ?? []),
            ...(g.get_gang_mianzi(l) ?? []),
          ]) {
            const meld = parseMeld(code);
            opts.push({
              type: meld.kind,
              label: LABEL[meld.kind],
              code,
              // 候选框只展示自己需要拿出的牌；牌河里被叫的那张不重复显示。
              faces: meld.tiles.filter((t) => !t.called).map((t) => t.face),
              reply: { fulou: code },
            });
          }
        }
        if (opts.length) {
          opts.push({ type: 'pass', label: LABEL.pass, reply: {} });
          put(l, opts);
        }
      }
    }
  }
  submit(player, actionId) {
    const option = this.#options.get(player)?.find((o) => o.id === actionId);
    if (!option) return false;
    // 同牌面不同物理副本时，将选中的副本放在查找优先位；不影响牌形。
    if (option.tileId) {
      const l = this.#game.model.player_id.indexOf(player),
        hand = this.#hands[l];
      const i = hand.findIndex((t) => t.id === option.tileId);
      if (i > 0) hand.unshift(hand.splice(i, 1)[0]);
    }
    this.#game._reply[player] = clone(option.reply);
    this.#options.delete(player);
    return true;
  }
  advance() {
    if (this.#options.size || ['ready', 'jieju'].includes(this.#status)) return false;
    const methods = {
      kaiju: 'reply_kaiju',
      qipai: 'reply_qipai',
      zimo: 'reply_zimo',
      gangzimo: 'reply_zimo',
      dapai: 'reply_dapai',
      fulou: 'reply_fulou',
      gang: 'reply_gang',
      hule: 'reply_hule',
      pingju: 'reply_pingju',
    };
    this.#game[methods[this.#status]]();
    return true;
  }
  /**
   * 立直选牌辅助：打出 code 后听哪些牌。
   * count 为观察者视角的剩余张数（4 - 自家手牌/全部牌河/副露/宝牌指示牌中可见的）；
   * furiten 标记该待张已在自家牌河（舍张振听）；
   * noYaku 标记即使摸/荣到这张，也因为没有役而不能和。
   */
  waitsAfterDiscard(player, code) {
    const m = this.#game.model;
    const l = m.player_id.indexOf(player);
    let shoupai;
    try {
      shoupai = m.shoupai[l].clone().dapai(code.replace('*', ''));
    } catch {
      return [];
    }
    if (M.Util.xiangting(shoupai) !== 0) return [];
    const norm = (face) => (face[0] === '0' ? '5' + face[1] : face);
    const seen = new Map();
    const add = (face) => face && seen.set(norm(face), (seen.get(norm(face)) ?? 0) + 1);
    for (const t of this.#hands[l]) add(t.face);
    for (const pond of this.#ponds) for (const t of pond) add(t.face);
    for (const melds of this.#melds) for (const meld of melds) for (const t of meld.tiles) add(t.face);
    for (const face of m.shan?.baopai.map(faceOf) ?? []) add(face);
    // 预览的是“打出之后”的状态：候选弃牌本身也会进入自家牌河。
    const own = new Set(this.#ponds[l].map((t) => norm(t.face)));
    own.add(norm(faceOf(code)));
    // 立直宣言牌本身即可成役；其余情况需要逐张确认真的存在役。
    const lizhi = Boolean(m.shoupai[l].lizhi) || code.includes('*');
    return (M.Util.tingpai(shoupai) ?? []).map((c) => {
      const face = faceOf(c);
      return {
        face,
        count: Math.max(0, 4 - (seen.get(norm(face)) ?? 0)),
        furiten: own.has(norm(face)),
        // 副露后只剩客风刻等情况：牌型成立却没有役，不能和。必须显式提示，
        // 否则玩家会误以为“听牌=一定能和”。
        noYaku: !lizhi && !this.#hasYaku(l, shoupai, c),
      };
    });
  }

  /** 这张牌进张时是否至少成立一个役；立直等场况役由调用方单独处理。 */
  #hasYaku(seat, shoupai, code) {
    const m = this.#game.model;
    const context = {
      rule: this.#game._rule,
      zhuangfeng: m.zhuangfeng,
      menfeng: seat,
      // hupai 传 {} 表示“无立直/一发/海底等场况役”，只看牌型本身的役。
      hupai: {},
      baopai: m.shan?.baopai ?? [],
      jicun: { changbang: 0, lizhibang: 0 },
    };
    // 自摸先摸进手牌再判；荣和按三家方向各试一次。
    try {
      const zimo = M.Util.hule(shoupai.clone().zimo(code), null, context);
      if (zimo?.hupai?.length) return true;
    } catch { /* 该进张不合法时继续判荣和 */ }
    for (const incoming of [`${code}+`, `${code}=`, `${code}-`]) {
      try {
        const rong = M.Util.hule(shoupai.clone(), incoming, context);
        if (rong?.hupai?.length) return true;
      } catch { /* 该进张方向不合法时继续尝试其余方向 */ }
    }
    return false;
  }
  snapshot(observer = 0, { revealHands = false } = {}) {
    const g = this.#game,
      m = g.model;
    const hasBoard = this.#hands.length === 4;
    const result = this.#result;
    const scores = [...m.defen];
    if (result && result.kind !== 'match')
      result.deltas.forEach((v, i) => {
        scores[i] += v;
      });
    const players = PARTICIPANTS.map((profile) => {
      const l = m.player_id.indexOf(profile.id),
        own = profile.id === observer,
        visible = own || revealHands;
      const hand = hasBoard ? sortPhysical(this.#hands[l]) : [];
      const drawn = hasBoard ? this.#drawn[l] : null;
      return {
        ...profile,
        wind: WIND[l],
        dealer: l === 0,
        score: scores[profile.id],
        riichi: hasBoard && Boolean(m.shoupai[l].lizhi),
        hand: visible ? hand.filter((t) => t.id !== drawn).map(({ id, face }) => ({ id, face })) : [],
        drawn:
          visible && drawn
            ? (hand.filter((t) => t.id === drawn).map(({ id, face }) => ({ id, face }))[0] ?? null)
            : null,
        revealed: revealHands && !own,
        handCount: hand.length,
        drawnVisible: Boolean(drawn),
        pond: hasBoard
          ? this.#ponds[l].map(({ id, face, riichi, called, calledBy, callKind }) => ({ id, face, riichi, called, calledBy, callKind }))
          : [],
        melds: hasBoard
          ? this.#melds[l].map((meld) => ({
              ...meld,
              tiles: meld.tiles.map(({ id, face, called }) => ({ id, face, called })),
            }))
          : [],
      };
    });
    const ownSeat = m.player_id.indexOf(observer);
    return clone({
      revision: this.#revision,
      handId: g.handNumber,
      phase: this.#status,
      round: `${WIND[m.zhuangfeng] ?? '东'}${m.jushu + 1}局`,
      honba: m.changbang,
      sticks: result?.kind === 'win' || result?.kind === 'match' ? 0 : m.lizhibang,
      turn: m.lunban >= 0 ? m.player_id[m.lunban] : null,
      remaining: m.shan?.paishu ?? 0,
      dora: m.shan?.baopai.map(faceOf) ?? [],
      // 实际宝牌（指示牌的下一张），供3D牌面加闪卡材质
      doraFaces: m.shan?.baopai.map((p) => faceOf(M.Shan.zhenbaopai(p))) ?? [],
      lastDiscardId: this.#last?.discard.id ?? null,
      wall: m.shan?.visibleSlots() ?? [],
      players,
      result,
      notation: hasBoard ? m.shoupai[ownSeat].toString() : '',
      legalActions: (this.#options.get(observer) ?? []).map(({ reply, ...option }) => option),
      events: this.#events,
    });
  }
  /** 测试仅输出守恒结果，不暴露牌山顺序。 */
  audit() {
    if (!this.#hands.length) return { count: 0, unique: 0, points: 100000 };
    const m = this.#game.model;
    const all = [
      ...m.shan.tiles,
      ...this.#hands.flat(),
      ...this.#melds.flatMap((ms) => ms.flatMap((x) => x.tiles)),
      ...this.#ponds.flat().filter((t) => !t.called),
    ];
    for (let l = 0; l < 4; l++) {
      const expected = concealedCodes(m.shoupai[l]).sort();
      const actual = this.#hands[l].map((t) => codeOf(t.face)).sort();
      if (JSON.stringify(expected) !== JSON.stringify(actual))
        throw new Error('物理手牌与规则牌形不一致');
    }
    return {
      count: all.length,
      unique: new Set(all.map((t) => t.id)).size,
      points:
        m.defen.reduce((a, b) => a + b, 0) + (this.#status === 'jieju' ? 0 : m.lizhibang * 1000),
    };
  }
}
