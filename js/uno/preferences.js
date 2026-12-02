const KEY = 'Casino2d.uno.display';
export const UNO_DEFAULTS = Object.freeze({ scene: 'stranger-props', mode: 'standard', theme: 'modern', quality: 'balanced', exposure: 0.48 });
export function normalizeUnoPreferences(value = {}) {
  value = value && typeof value === 'object' ? value : {};
  const exposure = value.exposure == null ? NaN : Number(value.exposure);
  return {
    scene: ['stranger-props', 'private'].includes(value.scene) ? value.scene : UNO_DEFAULTS.scene,
    mode: ['standard', 'nomercy'].includes(value.mode) ? value.mode : UNO_DEFAULTS.mode,
    theme: ['classic', 'modern'].includes(value.theme) ? value.theme : UNO_DEFAULTS.theme,
    quality: ['low', 'balanced', 'high'].includes(value.quality) ? value.quality : UNO_DEFAULTS.quality,
    exposure: Number.isFinite(exposure) ? Math.round(Math.max(0.25, Math.min(1, exposure)) * 100) / 100 : UNO_DEFAULTS.exposure,
  };
}
export function getUnoPreferences() {
  try { return normalizeUnoPreferences(JSON.parse(localStorage.getItem(KEY)) || {}); }
  catch { return { ...UNO_DEFAULTS }; }
}
export function saveUnoPreferences(patch) {
  const value = normalizeUnoPreferences({ ...getUnoPreferences(), ...patch });
  try { localStorage.setItem(KEY, JSON.stringify(value)); } catch {}
  window.dispatchEvent(new CustomEvent('casino2d-uno-display-changed', { detail: value }));
  return value;
}
