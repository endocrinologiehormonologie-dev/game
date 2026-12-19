// Sahra City Driver — persistence helpers (safe in Node: no localStorage → defaults).

export const STORAGE_PREFIX = 'scd.v2.';

export function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (raw === null || raw === undefined) return fallback;
    const value = JSON.parse(raw);
    return value === null || value === undefined ? fallback : value;
  } catch (e) { return fallback; }
}

export function saveJSON(key, value) {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    return true;
  } catch (e) { return false; }
}

export const DEFAULT_SETTINGS = {
  lang: null,            // null → auto-detect from navigator
  muted: false,
  masterVol: 0.8,
  engineVol: 0.8,
  sfxVol: 0.8,
  quality: 'high',       // low | medium | high
  light: 'golden',       // noon | golden | night | auto
  camera: 0,             // 0 chase, 1 hood, 2 orbit, 3 bumper
  showFps: false,
  touch: null,           // null = auto-detect; true/false = forced
};

export function sanitizeSettings(raw) {
  const s = Object.assign({}, DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return s;
  if (raw.lang === 'en' || raw.lang === 'ar') s.lang = raw.lang;
  if (typeof raw.muted === 'boolean') s.muted = raw.muted;
  for (const k of ['masterVol', 'engineVol', 'sfxVol']) {
    if (typeof raw[k] === 'number' && isFinite(raw[k])) s[k] = Math.min(1, Math.max(0, raw[k]));
  }
  if (['low', 'medium', 'high'].includes(raw.quality)) s.quality = raw.quality;
  if (['noon', 'golden', 'night', 'auto'].includes(raw.light)) s.light = raw.light;
  if (Number.isInteger(raw.camera) && raw.camera >= 0 && raw.camera <= 3) s.camera = raw.camera;
  if (typeof raw.showFps === 'boolean') s.showFps = raw.showFps;
  if (raw.touch === null || typeof raw.touch === 'boolean') s.touch = raw.touch;
  return s;
}

export function loadSettings() { return sanitizeSettings(loadJSON('settings', null)); }
export function saveSettings(settings) { return saveJSON('settings', settings); }

export function loadBestLap() {
  const v = loadJSON('bestLap', null);
  return typeof v === 'number' && isFinite(v) && v > 0 ? v : null;
}
export function saveBestLap(seconds) { return saveJSON('bestLap', seconds); }

export function loadLanterns() {
  const v = loadJSON('lanterns', []);
  return Array.isArray(v) ? v.filter((n) => Number.isInteger(n) && n >= 0) : [];
}
export function saveLanterns(ids) { return saveJSON('lanterns', Array.from(new Set(ids))); }
