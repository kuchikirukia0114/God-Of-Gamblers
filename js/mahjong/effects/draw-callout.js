const TILE_DIR = './assets/mahjong/tiles/hud/';
const DEFAULT_WAIT_FACES = ['3m'];
const SEAT_NAMES = ['自家', '右家', '对家', '左家'];

/**
 * 荒牌流局提示组件。
 * 当前先服务 hudTest：展示 4 家听牌组件，便于调位置；正式流局接入可复用 play()。
 */
export function createDrawCallout(host) {
  const root = document.createElement('div');
  root.className = 'mj-draw-callout';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-live', 'assertive');
  root.setAttribute('aria-label', '荒牌流局');
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <div class="mj-draw-callout__shade" aria-hidden="true"></div>
    <svg class="mj-draw-callout__title" viewBox="0 0 520 118" aria-label="荒牌流局" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="mj-draw-title-gradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#b490b8" />
          <stop offset=".3" stop-color="#cdb0ce" />
          <stop offset=".65" stop-color="#e2cfe2" />
          <stop offset="1" stop-color="#f4eef4" />
        </linearGradient>
      </defs>
      <text class="mj-draw-callout__title-text" x="260" y="62">荒牌流局</text>
    </svg>
    <div class="mj-draw-callout__tenpai-layer"></div>
    <button class="mj-draw-callout__confirm" type="button">下一场</button>
  `;
  host.appendChild(root);

  const layer = root.querySelector('.mj-draw-callout__tenpai-layer');
  const confirm = root.querySelector('.mj-draw-callout__confirm');
  const titleText = root.querySelector('.mj-draw-callout__title-text');
  let disposed = false;
  let finish = null;

  function renderTenpai(entries) {
    layer.replaceChildren();
    entries.forEach((entry) => {
      const seat = Math.max(0, Math.min(3, Number(entry.seat) || 0));
      const faces = Array.isArray(entry.faces) && entry.faces.length ? entry.faces : DEFAULT_WAIT_FACES;
      const item = document.createElement('div');
      item.className = `mj-draw-tenpai mj-draw-tenpai--seat-${seat}`;
      item.setAttribute('aria-label', `${SEAT_NAMES[seat]}听牌`);
      item.innerHTML = `
        <div class="mj-draw-tenpai__banner"><span class="mj-draw-tenpai__text">听牌</span></div>
        <div class="mj-draw-tenpai__frame">
          <div class="mj-draw-tenpai__tiles">
            ${faces.map(face => `<img class="mj-draw-tenpai__tile" src="${TILE_DIR}${escapeAttribute(face)}.png" alt="${escapeAttribute(face)}">`).join('')}
          </div>
        </div>
      `;
      layer.appendChild(item);
    });
  }

  function stop() {
    root.classList.remove('is-active');
    root.setAttribute('aria-hidden', 'true');
    finish?.();
    finish = null;
  }

  function play({ title = '荒牌流局', tenpaiSeats = [0, 1, 2, 3], waitsBySeat = null } = {}) {
    if (disposed) return Promise.resolve();
    stop();
    const entries = tenpaiSeats.map(seat => ({
      seat,
      faces: waitsBySeat?.[seat] ?? DEFAULT_WAIT_FACES,
    }));
    titleText.textContent = title;
    root.setAttribute('aria-label', title);
    renderTenpai(entries);
    root.setAttribute('aria-hidden', 'false');
    void root.offsetWidth;
    root.classList.add('is-active');
    return new Promise((resolve) => {
      finish = resolve;
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stop();
    root.remove();
  }

  confirm.addEventListener('click', stop);
  root.addEventListener('click', (event) => {
    if (event.target === root || event.target.classList.contains('mj-draw-callout__shade')) event.stopPropagation();
  });

  return { root, play, stop, dispose };
}

function escapeAttribute(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}
