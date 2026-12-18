/**
 * Custom widgets: JavaScript files in configs/widgets/ on the Pi.
 * Each file's default export is a widget definition (see docs/CUSTOM_WIDGETS.md).
 * Loading is forgiving: a broken file is skipped and reported, never fatal.
 */
import { GaugeRegistry } from './gauge_registry.js';

const TYPE_RE = /^[a-z][a-z0-9_]{1,31}$/;
const FIELD_TYPES = new Set(['text', 'number', 'select', 'color', 'color_auto', 'bool', 'signal',
                             'unit', 'zones', 'thresholds', 'image', 'summary']);

const BUILTIN_TYPES = new Set();      // filled by markBuiltins()
const loaded = new Map();             // file name -> widget type

/** Call once after the built-in widgets are registered. */
export function markBuiltins() {
  for (const w of GaugeRegistry.list()) BUILTIN_TYPES.add(w.type);
}

/** Returns an error message, or null when the definition is usable. */
export function validateWidget(def) {
  if (!def || typeof def !== 'object') return 'The file must export a widget definition as its default export.';
  if (!TYPE_RE.test(def.type ?? '')) return '"type" must be 2 to 32 characters: lowercase letters, digits and underscores, starting with a letter.';
  if (BUILTIN_TYPES.has(def.type)) return `"${def.type}" is already a built-in widget. Pick another type name.`;
  if (typeof def.name !== 'string' || !def.name.trim()) return '"name" is required (it is shown in the parts bin).';
  const hasClass = typeof def.gauge === 'function' && typeof def.gauge.prototype?.draw === 'function';
  if (!hasClass && typeof def.draw !== 'function') return 'Provide a draw(g) function (or a gauge class with a draw method).';
  if (def.settings !== undefined) {
    if (!Array.isArray(def.settings)) return '"settings" must be a list of sections.';
    for (const sec of def.settings) {
      if (!sec || typeof sec.title !== 'string' || !Array.isArray(sec.fields)) return 'Each settings section needs a "title" and a "fields" list.';
      for (const f of sec.fields) {
        if (!FIELD_TYPES.has(f?.type)) return `Unknown settings field type "${f?.type}".`;
      }
    }
  }
  if (def.defaults !== undefined && typeof def.defaults !== 'function') return '"defaults" must be a function that returns { signal, config }.';
  if (def.placement !== undefined && !['grid', 'float'].includes(def.placement)) return '"placement" must be "grid" or "float".';
  return null;
}

const GENERIC_PREVIEW = '<svg viewBox="0 0 72 64" aria-hidden="true"><rect x="16" y="14" width="40" height="36" fill="none" stroke="#9aa1a9" stroke-width="2.5"/><path d="M26 40l7-9 6 6 4-5 5 8" fill="none" stroke="#a98bff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function normalize(def, file) {
  const w = { ...def };
  w.addable     ??= true;
  w.placement   ??= 'grid';
  w.defaultSize ??= { colspan: 2, rowspan: 2 };
  w.settings    ??= [];
  w.preview     ??= GENERIC_PREVIEW;
  w.description ??= 'Custom widget';
  w.defaults    ??= () => ({ signal: 'engine_rpm', config: { label: w.name } });
  w.custom = true;
  w.file = file;
  return w;
}

/** Register one imported module. Returns { type } or { error }. */
export function registerUserModule(file, mod) {
  const def = mod?.default;
  const err = validateWidget(def);
  if (err) return { error: err };
  // Re-importing the same file replaces its earlier registration.
  const prev = loaded.get(file);
  if (prev && prev !== def.type) GaugeRegistry.unregister(prev);
  try {
    GaugeRegistry.registerWidget(normalize(def, file));
  } catch (e) {
    return { error: String(e.message ?? e) };
  }
  loaded.set(file, def.type);
  return { type: def.type };
}

/** Import every file in configs/widgets/. Never throws. */
export async function loadUserWidgets(apiBase) {
  const results = [];
  let list = [];
  try {
    const res = await fetch(`${apiBase}/api/widgets`);
    if (res.ok) list = await res.json();
  } catch { return results; }

  for (const f of list) {
    try {
      const mod = await import(/* webpackIgnore: true */ `${apiBase}${f.url}?v=${f.mtime}`);
      const r = registerUserModule(f.name, mod);
      results.push({ file: f.name, ...r });
      if (r.error) console.warn(`Custom widget "${f.name}" skipped: ${r.error}`);
    } catch (e) {
      results.push({ file: f.name, error: String(e.message ?? e) });
      console.warn(`Custom widget "${f.name}" failed to load:`, e);
    }
  }
  return results;
}

export function loadedUserWidgets() { return [...loaded].map(([file, type]) => ({ file, type })); }

export function forgetUserWidget(file) {
  const type = loaded.get(file);
  if (type) GaugeRegistry.unregister(type);
  loaded.delete(file);
  return type;
}
