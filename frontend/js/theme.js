/**
 * Theme tokens for canvas drawing.
 *
 * Canvas can't read CSS variables inside fillStyle, so gauges call
 * Theme.get() to receive the current theme's tokens as plain values.
 * The active theme stylesheet defines the tokens (css/themes/*.css).
 * Call Theme.refresh() after the stylesheet changes.
 */
const FALLBACK = {
  bg: '#0b0d10', panel: '#12161b', panel2: '#181d24', line: '#262d36',
  fg: '#eef1f4', fgDim: '#98a3b0',
  accent: '#4cc3ff', ok: '#3ddc97', warn: '#ffb02e', crit: '#ff5d4f',
  track: '#1c2229', tickMajor: '#cfd6dd', tickMinor: '#56626f',
  label: '#98a3b0', needle: '#eef1f4',
  gaugeStyle: 'instrument', gaugeNeedle: false, gaugeGlow: 0,
  font: "Rajdhani, 'Courier New', monospace",
};

const VARS = {
  bg: '--bg', panel: '--panel', panel2: '--panel-2', line: '--line',
  fg: '--fg', fgDim: '--fg-dim',
  accent: '--accent', ok: '--ok', warn: '--warn', crit: '--crit',
  track: '--track', tickMajor: '--tick-major', tickMinor: '--tick-minor',
  label: '--label', needle: '--needle',
  gaugeStyle: '--gauge-style', font: '--font-ui',
};

let cache = null;

function read() {
  const cs = getComputedStyle(document.documentElement);
  const t = { ...FALLBACK };
  for (const [key, name] of Object.entries(VARS)) {
    const v = cs.getPropertyValue(name).trim();
    if (v) t[key] = v;
  }
  const needle = cs.getPropertyValue('--gauge-needle').trim();
  if (needle) t.gaugeNeedle = needle === '1';
  const glow = parseFloat(cs.getPropertyValue('--gauge-glow'));
  if (Number.isFinite(glow)) t.gaugeGlow = glow;
  return t;
}

export const Theme = {
  get() { return cache ?? (cache = read()); },
  refresh() { cache = read(); return cache; },
};
