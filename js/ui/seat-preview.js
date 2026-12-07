// 只预览镜头；座位、回合、牌面和存档都保留本来的状态。
export function mountSeatPreview(anchor, seats, setView, initial = 0) {
  if (!anchor || typeof setView !== 'function') return;
  const button = document.createElement('button');
  button.type = 'button';
  const jelly = anchor.classList.contains('jelly-btn');
  button.className = jelly ? 'jelly-btn jelly-btn--icon jelly-blue jelly-no-gloss' : 'game-nav__icon';
  const icon = '<svg class="jelly-icon-svg" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="12" y="16" text-anchor="middle" font-size="12" fill="currentColor"></text></svg>';
  button.innerHTML = jelly
    ? `<span class="jelly-cap"><span class="jelly-icon-wrap">${icon}</span></span>` : icon;
  const number = button.querySelector('text');
  let index = Math.max(0, seats.findIndex(({ id }) => id === initial));
  function update() {
    const seat = seats[index];
    number.textContent = seat.badge ?? String(index);
    button.title = `机位：${seat.label}（点击切换）`;
    button.setAttribute('aria-label', button.title);
  }
  button.addEventListener('click', () => {
    index = (index + 1) % seats.length;
    setView(seats[index].id);
    update();
  });
  update();
  anchor.before(button);
  return button;
}

export function mountRoomSeatPreview(anchor, room, game) {
  const own = { id: 0, label: '默认（自己）' };
  const seats = game === 'doudizhu'
    ? [own, { id: 1, label: '对家', angle: Math.PI }, { id: 2, label: '右家', angle: Math.PI / 2 }]
    : [own, { id: 1, label: '左家', angle: -Math.PI / 2 }, { id: 2, label: '对家', angle: Math.PI }, { id: 3, label: '右家', angle: Math.PI / 2 }];
  const { center, direction, size, homeEye } = room.seatLayout ?? {
    center: [-.906, .45, .06], direction: [-1, 0, 0], size: [1.198, 1.798], homeEye: [-1.93, 1.05, .06],
  };
  // 尺寸为世界轴桌面宽度；从边沿向外留与默认座位相同的余量。
  const roomEdge = (x, z) => Math.abs(x) * size[0] / 2 + Math.abs(z) * size[1] / 2;
  const clearance = Math.max(.14, Math.hypot(homeEye[0] - center[0], homeEye[2] - center[2]) - roomEdge(direction[0], direction[2]));
  return mountSeatPreview(anchor, seats, (id) => {
    if (!id) return room.setPreviewView();
    const angle = seats.find((seat) => seat.id === id).angle;
    const x = direction[0] * Math.cos(angle) + direction[2] * Math.sin(angle);
    const z = direction[2] * Math.cos(angle) - direction[0] * Math.sin(angle);
    const distance = roomEdge(x, z) + clearance;
    room.setPreviewView([center[0] + x * distance, homeEye[1], center[2] + z * distance], center);
  });
}
