/**
 * 外观调节面板。
 *
 * 选项全部从 manifest 的 byUsage 动态生成，
 * 所以 manifest 里新增一套材质，这里自动多一个选项，不用改代码。
 *
 * 选定的组合存在 localStorage，刷新不丢；
 * “复制配置”把当前组合输出成 JSON，方便回头写固定值。
 */

import { LIGHT_MODES } from './layout.js';
import { LOOK_STORE_KEY as STORE_KEY } from './look-store.js';
export { loadSavedLook } from './look-store.js';
import {
  CHARACTER_OPTIONS,
  CHARACTER_SELECTION,
  DEFAULT_CHARACTER_SELECTION,
  saveCharacterSelection,
  skinLabel,
  skinsForCharacter,
} from './config.js';

/**
 * v6：新增「照明」互斥模式（天光 / 开灯）。
 *
 * 必须换 key：v5 的 envIntensity（0.45）是「只有一种照明」时定的，
 * 而现在这个值由照明模式决定（白天 0.65 / 夜晚 0.08）。
 * 沿用旧存档会让首屏加载出一个既不属于白天也不属于夜晚的中间态。
 *
 * v5：屋外天空（庭院 HDR）、天空方位、环境光强度。
 *
 * v4：桌垫定稿（Fabric030 + 墨绿实色），桌垫颜色移出面板；
 *     木材收敛为 wood-008 / wood-026。
 */

/**
 * 已从面板移除的固定项，见 stage.js 的 FIXED_LOOK：
 *   桌垫材质  mat-fabric-030
 *   桌垫颜色  #175c38 墨绿（实色基底 + 原图的 normal/ARM 织纹）
 * table.js 仍保留 setMatColor，只是不再有 UI 暴露它。
 */

/*
 * 镜头。
 *
 * 「对局」是固定机位，也是默认——四家的牌山、牌河要同时看得见，
 * 只有一个角度能同时满足，转开就会遮住一家。选它时拖动被禁用。
 * 其余三个是调场景用的自由机位，选中后才解锁拖动。
 */
const VIEW_OPTIONS = [
  { id: 'table', label: '对局（固定）' },
  { id: 'overhead', label: '俯视 · 自由' },
  { id: 'corner', label: '斜侧 · 自由' },
  { id: 'room', label: '房间全景 · 自由' },
];

/*
 * 天空。
 *
 * 「关闭」不是纯粹的关——它仍需要一张 HDR 当反射源，否则木头和翡翠
 * 会因为没有 environment 而显得像塑料。关掉的只是看得见的那个天空球，
 * 反射源退回室内的 hotel-room（见 stage 的 state.env）。
 *
 * 对局近景中障子在视野上方之外，看天空请用自由机位；
 * 对局机位仍会受到 HDR 环境反射变化的影响。
 */
const SKY_OPTIONS = [
  { id: 'ninomaru-teien', label: '二の丸庭园 · 屋外天光' },
  { id: 'off', label: '关闭（仅室内反射）' },
];

/*
 * 照明模式。
 *
 * 选项直接从 LIGHT_MODES 生成，所以 layout.js 里加一种照明
 * 这里自动多一个选项，不用改代码。
 *
 * 互斥而不是两个独立开关：白天靠障子采光不开灯，天黑才点灯
 * 而此时窗外是暗的。两个都开满等于「屋外大太阳同时屋里开着灯」，
 * 那是打光失误而不是一种风格。
 */
const LIGHT_MODE_OPTIONS = Object.entries(LIGHT_MODES)
  .map(([id, m]) => ({ id, label: m.label }));

const SEAT_LABELS = ['自家', '下家', '对家', '上家'];

/**
 * 牌面的中文名。
 *
 * 面板里直接列 `1m` `7z` 这种记法没法一眼认出来，
 * 但记法本身又要留着——它是核心层的主键，出问题时得对得上。
 * 所以两个都显示。
 */
const TILE_LABELS = {
  m: '萬', p: '筒', s: '索',
};

const HONOR_LABELS = ['東', '南', '西', '北', '白', '發', '中'];

const CN_DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

function tileLabel(id) {
  const n = Number(id[0]);
  const suit = id[1];

  if (suit === 'z') return `${HONOR_LABELS[n - 1]}  ${id}`;
  // 0 是赤五：一副牌里各色各一张，牌面印成红的
  if (n === 0) return `赤五${TILE_LABELS[suit]}  ${id}`;
  return `${CN_DIGITS[n]}${TILE_LABELS[suit]}  ${id}`;
}


export function createSkinPanel(host, stage, { live = false } = {}) {
  const { skin, state } = stage;

  const panel = document.createElement('aside');
  // 近景对局中右侧也有手牌；默认收起调试面板，点击「外观」仍可展开。
  panel.className = state.view === 'table' ? 'mj-panel is-folded' : 'mj-panel';
  panel.classList.toggle('mj-panel--live', live);

  panel.innerHTML = `
    <button class="mj-panel__toggle" type="button" title="材质与外观调节" aria-expanded="${state.view !== 'table'}">外观</button>
    <div class="mj-panel__body">
      <h2 class="mj-panel__title">外观调节</h2>
      <div class="mj-panel__rows"></div>
      <div class="mj-panel__foot">
        <button class="mj-panel__btn" data-act="reset" type="button">恢复默认</button>
        <button class="mj-panel__btn" data-act="copy" type="button">复制配置</button>
      </div>
      <p class="mj-panel__hint"></p>
    </div>
  `;

  const rows = panel.querySelector('.mj-panel__rows');
  const hint = panel.querySelector('.mj-panel__hint');

  /* ═════ 下拉框 ═════ */

  /**
   * 构造一行下拉选择。
   *
   * 选项文本带上平均色和尺寸，这样不看 3D 也能大致判断深浅。
   *
   * @param {Function} [opts.afterChange] 切换生效后的回调。
   *   给「照明」用：它会连带改掉 envIntensity，滑块的显示得跟着刷。
   *   在 save() 之前调用，这样被连带改掉的值也能一起存进去。
   * @param {boolean} [opts.skipStageSet] 不经过 stage.set，给刷新后才生效的角色选择用。
   */
  function addSelect({ key, label, options, value, afterChange = null, skipStageSet = false }) {
    const row = document.createElement('label');
    row.className = 'mj-row';
    row.innerHTML = `
      <span class="mj-row__label">${label}</span>
      <select class="mj-row__select"></select>
    `;
    const select = row.querySelector('select');
    select.dataset.lookKey = key;

    for (const opt of options) {
      const el = document.createElement('option');
      el.value = opt.id;
      el.textContent = opt.label;
      if (opt.id === value) el.selected = true;
      select.appendChild(el);
    }

    select.addEventListener('change', async () => {
      select.disabled = true;
      try {
        if (!skipStageSet) await stage.set(key, select.value);
        afterChange?.();
        save();
        /*
         * 用 selectedOptions 而不是 options[selectedIndex]。
         *
         * 后者在 selectedIndex 为 -1 时会抛 TypeError——
         * 而"存档里有个已删除的选项"就会造成 -1。
         * 这里退回显示原始值，至少不让整个面板挂掉。
         */
        const picked = select.selectedOptions[0]?.textContent ?? select.value;
        flash(`${label} → ${picked}`);
        // 自动验收与后续 UI 都可以据此判断“贴图已解码且已挂到材质”，
        // 不再靠猜一个固定等待时间。
        panel.dispatchEvent(new CustomEvent('mj:look-changed', {
          detail: { key, value: select.value },
        }));
      } finally {
        select.disabled = false;
      }
    });

    rows.appendChild(row);
    return select;
  }

  /** 把 manifest 条目转成下拉选项 */
  const toOptions = (usage) =>
    skin.listFor(usage).map((t) => ({
      id: t.id,
      label: `${t.label}  ${t.size}²  ${t.averageColor}`,
    }));

  const controls = {};

  controls.wood = addSelect({
    key: 'wood',
    label: '桌子木材',
    options: toOptions('table'),
    value: state.wood,
  });

  // 预览可指定展示牌；正式对局的牌面只能由规则引擎决定。
  if (!live) {
    controls.tileFace = addSelect({
      key: 'tileFace',
      label: '牌面',
      options: stage.tiles.faces.map((id) => ({ id, label: tileLabel(id) })),
      value: state.tileFace,
    });
  }

  controls.view = addSelect({
    key: 'view',
    label: '镜头',
    options: VIEW_OPTIONS,
    value: state.view,
  });

  /*
   * 照明放在天空之前：它是「主开关」，会连带改掉环境光强度与天空染色。
   * 先选照明、再微调天空，符合从粗到细的顺序。
   */
  controls.lightMode = addSelect({
    key: 'lightMode',
    label: '照明',
    options: LIGHT_MODE_OPTIONS,
    value: state.lightMode,
    /*
     * 切模式会重置 envIntensity（白天 0.65 / 夜晚 0.08），
     * 所以要把滑块的显示同步过去，否则滑块停在旧位置、
     * 看起来像「没生效」，而一碰它又会把模式的推荐值覆盖掉。
     */
    afterChange: syncRangesFromState,
  });

  controls.sky = addSelect({
    key: 'sky',
    label: '屋外天空',
    options: SKY_OPTIONS,
    value: state.sky,
  });

  if (live) {
    const characterOptions = CHARACTER_OPTIONS.map((c) => ({
      id: c.id,
      label: `${c.work} · ${c.name}`,
    }));
    const pendingCharacters = CHARACTER_SELECTION.map((entry, seat) => ({
      id: entry?.id ?? DEFAULT_CHARACTER_SELECTION[seat],
      skin: entry?.skin ?? 'default',
    }));
    const skinOptionsFor = (characterId) => skinsForCharacter(characterId).map((id) => ({
      id,
      label: skinLabel(id),
    }));
    const setOptions = (select, options, value) => {
      select.replaceChildren();
      for (const opt of options) {
        const el = document.createElement('option');
        el.value = opt.id;
        el.textContent = opt.label;
        if (opt.id === value) el.selected = true;
        select.appendChild(el);
      }
      select.value = value;
    };
    const markCharacterDirty = () => {
      flash('角色/皮肤已修改，点击「确认角色」后才会应用');
    };
    for (let seat = 0; seat < 4; seat += 1) {
      const current = pendingCharacters[seat];
      controls[`character${seat}`] = addSelect({
        key: `character${seat}`,
        label: `${SEAT_LABELS[seat]}角色`,
        options: characterOptions,
        value: current.id,
        skipStageSet: true,
        afterChange: () => {
          const nextId = controls[`character${seat}`].value;
          pendingCharacters[seat].id = nextId;
          const skins = skinsForCharacter(nextId);
          pendingCharacters[seat].skin = skins.includes(pendingCharacters[seat].skin) ? pendingCharacters[seat].skin : 'default';
          setOptions(controls[`characterSkin${seat}`], skinOptionsFor(nextId), pendingCharacters[seat].skin);
          markCharacterDirty();
        },
      });
      controls[`characterSkin${seat}`] = addSelect({
        key: `characterSkin${seat}`,
        label: `${SEAT_LABELS[seat]}皮肤`,
        options: skinOptionsFor(current.id),
        value: current.skin,
        skipStageSet: true,
        afterChange: () => {
          pendingCharacters[seat].skin = controls[`characterSkin${seat}`].value;
          markCharacterDirty();
        },
      });
    }
    const row = document.createElement('div');
    row.className = 'mj-row mj-row--buttons';
    row.innerHTML = `
      <span class="mj-row__label">角色应用</span>
      <span class="mj-row__actions">
        <button class="mj-panel__btn" data-character-act="cancel" type="button">取消</button>
        <button class="mj-panel__btn" data-character-act="confirm" type="button">确认角色</button>
      </span>
    `;
    rows.appendChild(row);
    row.querySelector('[data-character-act="confirm"]').addEventListener('click', () => applyCharacterSelection(pendingCharacters));
    row.querySelector('[data-character-act="cancel"]').addEventListener('click', () => cancelCharacterSelection(pendingCharacters, controls));
  }

  /* ═════ 滑块 ═════ */

  /**
   * 构造一行滑块。
   *
   * 三个滑块的行为完全一致（拖动时实时生效、松手才存盘），
   * 各写一遍很容易出现「有的存了有的没存」。
   *
   * 为什么 input 时不存盘：拖一次会触发几十上百次 input，
   * 每次都写 localStorage 是无谓的同步 IO。change 只在松手时发一次。
   */
  function addRange({ key, label, min, max, step, value, format }) {
    const row = document.createElement('label');
    row.className = 'mj-row';
    row.innerHTML = `
      <span class="mj-row__label">${label}</span>
      <input class="mj-row__range" type="range">
    `;
    const input = row.querySelector('input');
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);

    input.addEventListener('input', () => {
      const v = Number(input.value);
      stage.set(key, v);
      flash(`${label} ${format ? format(v) : v}`);
    });
    input.addEventListener('change', save);

    rows.appendChild(row);
    return input;
  }

  controls.brightness = addRange({
    key: 'brightness',
    label: '亮度',
    min: 0.4,
    max: 2,
    step: 0.05,
    value: state.brightness,
    format: (v) => v.toFixed(2),
  });

  /*
   * 环境光强度（scene.environmentIntensity）。
   *
   * 和「亮度」是两件事，所以给两个旋钮：
   *   亮度      当前模式的直接光/填充光倍率（白天也会缩方向天光）
   *   环境光    PBR 环境反射强度，决定木头/翡翠反射屋外有多亮
   * 房间偏亮时通常该先降这一项，因为它是无方向的、最容易把层次洗平。
   */
  controls.envIntensity = addRange({
    key: 'envIntensity',
    label: '环境光',
    min: 0,
    max: 1.2,
    /*
     * 必须是 0.01，不能沿用亮度滑块的 0.05。
     *
     * 夜晚模式的推荐值是 0.08；step=0.05 时它不是合法刻度，
     * 浏览器会把 input.value 的位置吸附到 0.10。
     * 于是底层 state 真的是 0.08，滑块却显示 0.10——UI 与画面说两套话。
     */
    step: 0.01,
    value: state.envIntensity,
    format: (v) => v.toFixed(2),
  });

  /*
   * 天空方位。
   *
   * 需要它是因为「HDR 的 u 坐标 → 世界方位角」这条链上挂着三个
   * 各自都可能差 90° 或反向的约定（贴图 flipY、球面经度起点、
   * BackSide 水平翻转）。拨一下看太阳落在哪，比推公式可靠。
   */
  controls.skyRotation = addRange({
    key: 'skyRotation',
    label: '天空方位',
    min: 0,
    max: 360,
    step: 5,
    value: state.skyRotation,
    format: (v) => `${v}°`,
  });
  /**
   * 把 state 里的值回写到滑块。
   *
   * 给「照明」切换用：它会连带重置 envIntensity（白天 0.65 / 夜晚 0.08），
   * 不同步的话滑块会停在旧位置——既让人以为「没生效」，
   * 而一碰它又会把模式的推荐值覆盖掉。
   *
   * 它必须定义在所有 addRange 之后（controls.* 才有值），
   * 但被 addSelect 的 afterChange 引用在之前——
   * 函数声明会提升，而回调只在用户点击时才跑，那时早已就位。
   * （如果写成 const 的箭头函数就会撞暂时性死区，所以这里用 function）
   */
  function syncRangesFromState() {
    if (controls.envIntensity) {
      controls.envIntensity.value = String(state.envIntensity);
    }
    if (controls.brightness) {
      controls.brightness.value = String(state.brightness);
    }
  }

  /** 把 state 回写到下拉框。给键盘快捷键用——它绕过了面板直接改 stage */
  function syncSelectsFromState() {
    for (const [key, el] of Object.entries(controls)) {
      if (el?.tagName === 'SELECT' && state[key] !== undefined && !key.startsWith('character')) {
        el.value = String(state[key]);
      }
    }
  }



  /* ═════ 按钮 ═════ */

  panel.querySelector('[data-act="reset"]').addEventListener('click', () => {
    if (live && !window.confirm('恢复默认外观会刷新页面，当前对局不保存。继续？')) return;
    localStorage.removeItem(STORE_KEY);
    location.reload();
  });

  panel.querySelector('[data-act="copy"]').addEventListener('click', async () => {
    const text = JSON.stringify(currentLook(), null, 2);
    try {
      await navigator.clipboard.writeText(text);
      flash('已复制到剪贴板');
    } catch {
      // 剪贴板在非 HTTPS 下可能被拦，退回打到控制台
      console.log(text);
      flash('剪贴板不可用，已输出到控制台');
    }
  });

  const toggle = panel.querySelector('.mj-panel__toggle');
  toggle.addEventListener('click', () => {
    const folded = panel.classList.toggle('is-folded');
    toggle.setAttribute('aria-expanded', String(!folded));
  });

  host.appendChild(panel);

  /* ═════ 内部 ═════ */

  function currentLook() {
    /*
     * 只输出真正可调的项。
     * mat / matColor 已由 FIXED_LOOK 固定，存进去只会变成将来的脏数据。
     */
    return {
      wood: state.wood,
      env: state.env,
      lightMode: state.lightMode,
      sky: state.sky,
      skyRotation: state.skyRotation,
      envIntensity: state.envIntensity,
      brightness: state.brightness,
      view: state.view,
      tileFace: state.tileFace,
    };
  }

  function currentCharacterSelection(controlsMap = controls) {
    return DEFAULT_CHARACTER_SELECTION.map((fallback, seat) => ({
      id: controlsMap[`character${seat}`]?.value || CHARACTER_SELECTION[seat]?.id || fallback,
      skin: controlsMap[`characterSkin${seat}`]?.value || CHARACTER_SELECTION[seat]?.skin || 'default',
    }));
  }

  function applyCharacterSelection(nextSelection = currentCharacterSelection()) {
    saveCharacterSelection(nextSelection);
    flash('角色/皮肤已确认，正在刷新');
    setTimeout(() => location.reload(), 180);
  }

  function cancelCharacterSelection(pendingCharacters, controlsMap = controls) {
    CHARACTER_SELECTION.forEach((entry, seat) => {
      const id = entry?.id ?? DEFAULT_CHARACTER_SELECTION[seat];
      const skinId = entry?.skin ?? 'default';
      pendingCharacters[seat].id = id;
      pendingCharacters[seat].skin = skinId;
      const characterSelect = controlsMap[`character${seat}`];
      const skinSelect = controlsMap[`characterSkin${seat}`];
      if (characterSelect) characterSelect.value = id;
      if (skinSelect) {
        skinSelect.replaceChildren();
        for (const option of skinsForCharacter(id)) {
          const el = document.createElement('option');
          el.value = option;
          el.textContent = skinLabel(option);
          el.selected = option === skinId;
          skinSelect.appendChild(el);
        }
        skinSelect.value = skinId;
      }
    });
    flash('已取消角色/皮肤修改');
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(currentLook()));
    } catch {
      /* 隐私模式下存不了，不影响使用 */
    }
  }

  let flashTimer = 0;
  function flash(text) {
    hint.textContent = text;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { hint.textContent = ''; }, 2400);
  }

  return {
    element: panel,

    /**
     * 把面板控件刷成 state 的当前值，并存盘。
     *
     * 给键盘快捷键用：按 L 是直接调 stage.set，绕过了面板，
     * 不同步的话下拉框会停在上一个模式上，和画面对不上。
     */
    syncFromState() {
      syncSelectsFromState();
      syncRangesFromState();
      save();
    },

    /** 提示条，给快捷键复用同一套反馈 */
    flash,

    dispose() {
      clearTimeout(flashTimer);
      panel.remove();
    },
  };
}
