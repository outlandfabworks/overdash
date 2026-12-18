/**
 * Setup check: looks for layout mistakes the editor can spot before you drive.
 * Returns a list of { level: 'warn' | 'error', id, page, text }.
 */
import { GaugeRegistry } from '../js/gauge_registry.js';
import { getPages, pageIdOf, onPage } from '../js/pages.js';

function signalsOf(def) {
  if (def.type === 'lights') return (def.config?.lights ?? []).map(l => l.signal).filter(Boolean);
  if (def.type === 'indicator') return def.config?.signal ? [def.config.signal] : [];
  return def.signal ? [def.signal] : [];
}

const nameOf = (def) => def.config?.label || def.config?.id || def.signal || def.id;

export function runSetupCheck(layout, knownSignals = []) {
  const issues = [];
  const known = new Set(knownSignals);
  const pages = getPages(layout);
  const add = (level, def, text) =>
    issues.push({ level, id: def.id, page: def.page === '*' ? pages[0].id : pageIdOf(def, layout), text });

  for (const def of layout.gauges) {
    const widget = GaugeRegistry.get(def.type);
    const name = nameOf(def);

    if (!widget) { add('error', def, `${name}: unknown widget type "${def.type}".`); continue; }

    if (widget.usesSignal !== false && widget.type !== 'lights' && !def.signal) {
      add('error', def, `${name} has no signal, so it will never show a value.`);
    }
    if (known.size) {
      for (const s of signalsOf(def)) {
        if (!known.has(s)) add('warn', def, `${name} reads "${s}", which this vehicle is not sending right now.`);
      }
    }

    const cfg = def.config ?? {};
    if (typeof cfg.min === 'number' && typeof cfg.max === 'number' && cfg.min >= cfg.max) {
      add('error', def, `${name}: Min (${cfg.min}) must be below Max (${cfg.max}).`);
    }
    for (const z of cfg.zones ?? []) {
      if (z.min > z.max) { add('error', def, `${name}: a color zone runs backwards (${z.min} to ${z.max}).`); break; }
    }

    if (def.grid) {
      const { columns, rows } = layout.grid;
      const g = def.grid;
      if (g.col + (g.colspan || 1) > columns || g.row + (g.rowspan || 1) > rows) {
        add('warn', def, `${name} sticks out past the edge of the grid.`);
      }
    }
  }

  // Overlaps between grid widgets that appear on the same page.
  const grid = layout.gauges.filter(d => d.grid);
  for (let i = 0; i < grid.length; i++) {
    for (let j = i + 1; j < grid.length; j++) {
      const a = grid[i], b = grid[j];
      const shared = pages.some(p => onPage(a, layout, p.id) && onPage(b, layout, p.id));
      if (!shared) continue;
      const A = a.grid, B = b.grid;
      if (A.col < B.col + (B.colspan || 1) && B.col < A.col + (A.colspan || 1) &&
          A.row < B.row + (B.rowspan || 1) && B.row < A.row + (A.rowspan || 1)) {
        add('warn', a, `${nameOf(a)} overlaps ${nameOf(b)}.`);
      }
    }
  }
  return issues;
}
