/**
 * 资源兜底。
 *
 * 原则：**缺素材绝不白屏，也绝不静默**。
 * 生成一张一看就知道「这里本来应该有东西」的占位图，
 * 同时在控制台报 warn，而不是默默地给一个透明图让人找半天。
 */

/**
 * 生成棋盘格占位图。
 * 用主题色而不是品红色 —— 即使真的上线了也不至于刺眼。
 */
export function makePlaceholderCanvas(width = 256, height = 256, label = '?') {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const cell = Math.max(8, Math.floor(Math.min(width, height) / 8));
  for (let y = 0; y < height; y += cell) {
    for (let x = 0; x < width; x += cell) {
      const odd = ((x / cell) + (y / cell)) % 2 === 0;
      ctx.fillStyle = odd ? '#2a2420' : '#1a1613';
      ctx.fillRect(x, y, cell, cell);
    }
  }

  ctx.strokeStyle = '#c8722e';
  ctx.lineWidth = Math.max(2, cell / 6);
  ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, width - ctx.lineWidth, height - ctx.lineWidth);

  ctx.fillStyle = '#e6dcc8';
  ctx.font = `600 ${Math.floor(Math.min(width, height) / 6)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(label).slice(0, 12), width / 2, height / 2);

  return canvas;
}

/** 纯色图，给法线/ARM 这类非颜色贴图做兜底 */
export function makeSolidCanvas(color, size = 4) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

/**
 * 按贴图用途选合适的兜底色。
 *
 * 法线贴图必须是 #8080ff（相当于法线 0,0,1 = 不扰动），
 * 随便给个黑图会让整个表面法线朝向错乱，比没有法线还难看。
 * ARM = AO(1) / Roughness(0.8) / Metalness(0) → #ffcc00
 */
export function fallbackTextureColor(kind) {
  switch (kind) {
    case 'normal':
      return '#8080ff';
    case 'arm':
      return '#ffcc00';
    default:
      return '#3a3128';
  }
}
