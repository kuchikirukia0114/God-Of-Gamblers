/**
 * 把主题对象写入 CSS 自定义属性。
 *
 * 命名规则：theme.color.feltDark → --cs-color-felt-dark
 * 只下发 color 分组；灯光/材质那些是给 three.js 用的，CSS 用不着。
 */

export function applyCssVariables(theme) {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme.color ?? {})) {
    root.style.setProperty(`--cs-color-${kebab(key)}`, value);
  }
  root.dataset.csTheme = theme.id;
}

function kebab(str) {
  return str.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}
