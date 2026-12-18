import { authFetch } from '../js/auth.js';
import { GaugeRegistry } from '../js/gauge_registry.js';
import { Theme } from '../js/theme.js';
import { CircularGauge } from '../js/gauges/circular.js';
import { buildSignalPicker } from './signal_picker.js';
import { backgroundSection } from '../js/widgets/common.js';

// "a.b" style paths so a field can edit def.background.image
const getPath = (o, path) => path.split('.').reduce((x, k) => x?.[k], o);
function setPath(o, path, v) {
  const keys = path.split('.');
  const last = keys.pop();
  let t = o;
  for (const k of keys) t = (t[k] ??= {});
  t[last] = v;
}
function delPath(o, path) {
  const keys = path.split('.');
  const chain = [o];
  for (const k of keys.slice(0, -1)) { if (!chain.at(-1)?.[k]) return; chain.push(chain.at(-1)[k]); }
  delete chain.at(-1)[keys.at(-1)];
  // prune parents that became empty
  for (let i = chain.length - 1; i > 0; i--) {
    if (Object.keys(chain[i]).length) break;
    delete chain[i - 1][keys[i - 1]];
  }
}

/**
 * PropertiesPanel — slide-in right panel for editing all gauge config
 * properties without writing code. Renders a dynamic form based on gauge
 * type and calls back immediately on every change so the live canvas updates.
 */
export class PropertiesPanel {
  /**
   * @param {function} onChange  (gaugeDef) → called on every field change
   * @param {function} onDelete  (gaugeId)  → called when delete is pressed
   */
  constructor(onChange, onDelete) {
    this._onChange = onChange;
    this._onDelete = onDelete;
    this._panel = this._buildShell();
    this._currentDef = null;
    document.body.appendChild(this._panel);
  }

  show(gaugeDef, signals = []) {
    this._currentDef = gaugeDef;
    this._signals    = signals;
    this._render();
    this._panel.classList.add('open');
  }

  /** Nothing selected: show the empty state (used while the editor is open). */
  hide() {
    this._currentDef = null;
    this._panel.classList.remove('open');
    this._renderEmpty();
  }

  /** Editor closed: clear the panel completely. */
  close() {
    this._currentDef = null;
    this._panel.classList.remove('open');
    this._panel.replaceChildren();
  }

  // ── private ──────────────────────────────────────────────────

  _buildShell() {
    const el = document.createElement('div');
    el.id = 'edit-properties';
    return el;
  }

  _renderEmpty() {
    this._panel.replaceChildren();
    const el = document.createElement('div');
    el.className = 'prop-empty';
    el.innerHTML = '<b>Nothing selected</b>Tap a widget on the page to edit its signal, range and colors. Tap a part on the left to add one.';
    this._panel.appendChild(el);
  }

  _render() {
    this._secN = 0;
    const def = this._currentDef;
    if (!def) return;

    this._panel.innerHTML = '';
    this._summaries = [];
    const widget = GaugeRegistry.get(def.type);

    // Header
    const hdr = document.createElement('div');
    hdr.className = 'prop-header';
    const ttl = document.createElement('span');
    ttl.className = 'prop-title';
    ttl.textContent = def.config?.label || def.config?.id || def.id;
    const sub = document.createElement('span');
    sub.className = 'prop-sub';
    sub.textContent = `${widget?.name ?? def.type} · ${def.id}`;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'prop-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Close inspector');
    closeBtn.addEventListener('click', () => this.hide());
    hdr.append(ttl, sub, closeBtn);
    this._panel.appendChild(hdr);

    this._panel.appendChild(this._sectionBasic(def, widget));
    this._panel.appendChild(this._sectionGrid(def));

    // Everything below is generated from the widget's declared settings.
    for (const section of [...(widget?.settings ?? []), backgroundSection()]) {
      const fields = section.fields.filter(f => !f.when || f.when(def.config, def));
      if (!fields.length) continue;
      const sec = this._section(section.title);
      for (const f of fields) {
        const node = this._field(f, def);
        if (node) sec.appendChild(node);
      }
      this._panel.appendChild(sec);
    }

    // Delete
    const actions = document.createElement('div');
    actions.className = 'prop-actions';
    const delBtn = document.createElement('button');
    delBtn.className = 'tb-btn danger';
    delBtn.textContent = 'Delete Gauge';
    delBtn.addEventListener('click', () => this._onDelete(def.id));
    actions.appendChild(delBtn);
    this._panel.appendChild(actions);
  }

  _section(title) {
    const sec = document.createElement('div');
    sec.className = 'prop-section';
    const t = document.createElement('div');
    t.className = 'prop-section-title';
    const n = document.createElement('i');
    n.textContent = String(++this._secN).padStart(2, '0');
    const label = document.createElement('span');
    label.textContent = title;
    t.append(n, label);
    sec.appendChild(t);
    return sec;
  }

  _row(labelText, inputEl, hint) {
    const row = document.createElement('div');
    row.className = 'prop-row';
    const lbl = document.createElement('label');
    lbl.textContent = labelText;
    if (hint) {
      const icon = document.createElement('span');
      icon.className = 'prop-hint';
      icon.textContent = 'ⓘ';
      icon.addEventListener('mouseenter', (e) => PropertiesPanel._tipShow(hint, e));
      icon.addEventListener('mousemove',  (e) => PropertiesPanel._tipMove(e));
      icon.addEventListener('mouseleave', ()  => PropertiesPanel._tipHide());
      // Touch: tap to toggle tooltip
      icon.addEventListener('touchstart', (e) => {
        e.preventDefault();
        const el = PropertiesPanel._tipEl;
        if (el && el.style.display !== 'none' && el._hint === hint) {
          PropertiesPanel._tipHide();
        } else {
          PropertiesPanel._tipShow(hint, { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY });
          if (PropertiesPanel._tipEl) PropertiesPanel._tipEl._hint = hint;
          // Auto-hide after 4s on touch
          clearTimeout(PropertiesPanel._tipTimer);
          PropertiesPanel._tipTimer = setTimeout(() => PropertiesPanel._tipHide(), 4000);
        }
      }, { passive: false });
      lbl.appendChild(icon);
    }
    row.appendChild(lbl);
    row.appendChild(inputEl);
    return row;
  }

  // ── Shared fixed-position tooltip (never clipped by panel overflow) ──────
  static _tipEl = null;

  static _ensureTip() {
    if (PropertiesPanel._tipEl) return;
    const el = document.createElement('div');
    el.id = 'prop-tooltip';
    el.style.cssText = `
      position: fixed;
      z-index: 99999;
      max-width: 240px;
      background: #1e2030;
      color: #ccc;
      font-size: 11px;
      font-family: sans-serif;
      line-height: 1.5;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid rgba(255,255,255,0.12);
      box-shadow: 0 4px 16px rgba(0,0,0,0.6);
      pointer-events: none;
      display: none;
      white-space: normal;
    `;
    document.body.appendChild(el);
    PropertiesPanel._tipEl = el;
  }

  static _tipShow(text, e) {
    PropertiesPanel._ensureTip();
    const el = PropertiesPanel._tipEl;
    el.textContent = text;
    el.style.display = 'block';
    PropertiesPanel._tipMove(e);
  }

  static _tipMove(e) {
    const el = PropertiesPanel._tipEl;
    if (!el || el.style.display === 'none') return;
    const pad = 12;
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = el.offsetWidth, h = el.offsetHeight;
    // Try left of cursor, fall back to right
    let x = e.clientX - w - pad;
    if (x < 4) x = e.clientX + pad;
    let y = e.clientY - h / 2;
    y = Math.max(4, Math.min(vh - h - 4, y));
    el.style.left = `${x}px`;
    el.style.top  = `${y}px`;
  }

  static _tipHide() {
    if (PropertiesPanel._tipEl) PropertiesPanel._tipEl.style.display = 'none';
  }

  _textInput(value, onchange) {
    const el = document.createElement('input');
    el.type = 'text';
    el.value = value ?? '';
    el.addEventListener('input', () => { onchange(el.value); this._emit(); });
    return el;
  }

  _numberInput(value, onchange, opts = {}) {
    const el = document.createElement('input');
    el.type = 'number';
    el.value = value ?? '';
    if (opts.step !== undefined) el.step = opts.step;
    if (opts.min  !== undefined) el.min  = opts.min;
    el.addEventListener('input', () => { onchange(parseFloat(el.value)); this._emit(); });
    return el;
  }

  _selectInput(options, value, onchange) {
    const el = document.createElement('select');
    for (const [v, label] of options) {
      const opt = document.createElement('option');
      opt.value   = v;
      opt.textContent = label;
      opt.selected    = v === value;
      el.appendChild(opt);
    }
    el.addEventListener('change', () => { onchange(el.value); this._emit(); });
    return el;
  }

  _colorInput(value, onchange) {
    const el = document.createElement('input');
    el.type  = 'color';
    el.value = value ?? '#ffffff';
    el.addEventListener('input', () => { onchange(el.value); this._emit(); });
    return el;
  }

  // Color picker with "Auto" checkbox. When unchecked → null (style default).
  _colorOrAutoRow(labelText, value, hint, fallback, onchange) {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'flex:1; display:flex; align-items:center; gap:8px;';

    const chk = document.createElement('input');
    chk.type    = 'checkbox';
    chk.checked = value != null;
    chk.title   = 'Enable custom colour';
    chk.style.cursor = 'pointer';

    const swatch = document.createElement('input');
    swatch.type  = 'color';
    swatch.value = value ?? fallback;
    swatch.style.opacity        = value != null ? '1' : '0.30';
    swatch.style.pointerEvents  = value != null ? '' : 'none';

    const autoLbl = document.createElement('span');
    autoLbl.textContent = value != null ? '' : 'Auto';
    autoLbl.style.cssText = 'font-size:11px; color:rgba(255,255,255,0.35); white-space:nowrap;';

    chk.addEventListener('change', () => {
      if (chk.checked) {
        swatch.style.opacity       = '1';
        swatch.style.pointerEvents = '';
        autoLbl.textContent        = '';
        onchange(swatch.value); this._emit();
      } else {
        swatch.style.opacity       = '0.30';
        swatch.style.pointerEvents = 'none';
        autoLbl.textContent        = 'Auto';
        onchange(null); this._emit();
      }
    });
    swatch.addEventListener('input', () => { if (chk.checked) { onchange(swatch.value); this._emit(); } });

    wrap.append(chk, swatch, autoLbl);
    return this._row(labelText, wrap, hint);
  }

  /** Row with a search box plus live-value matches under it. Returns a fragment. */
  _signalRow(labelText, value, onchange, hint) {
    const { input, results } = buildSignalPicker({
      signals: this._signals ?? [],
      value,
      history: this.signalHistory,
      onPick: (v) => { onchange(v); this._emit(); },
    });
    const wrap = document.createElement('div');
    wrap.className = 'sig-field';
    wrap.appendChild(input);
    const frag = document.createDocumentFragment();
    frag.append(this._row(labelText, wrap, hint), results);
    return frag;
  }

  /** Row of picture tiles (used for dial styles). Each tile is a live mini dial. */
  _tileSelect(f, current, onchange) {
    const row = document.createElement('div');
    row.className = 'tile-row';
    const T = Theme.get();
    for (const [value, label] of f.options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tile-opt' + ((current ?? '') === value ? ' on' : '');
      const cv = document.createElement('canvas');
      cv.width = cv.height = 112;
      const span = document.createElement('span');
      span.textContent = label;
      b.append(cv, span);
      try {
        const style = value || T.gaugeStyle;
        const g = new CircularGauge(cv, {
          style, min: 0, max: 100, major_ticks: 4, minor_ticks: 2, label: '',
          zones: [{ min: 0, max: 70, color: T.ok }, { min: 70, max: 100, color: T.crit }],
          label_style: 'none',
        });
        g.draw(62);
      } catch { /* preview is decoration only */ }
      b.addEventListener('click', () => { onchange(value); this._render(); });
      row.appendChild(b);
    }
    return row;
  }

  _emit() {
    for (const [el, f] of this._summaries ?? []) el.innerHTML = f.html(this._currentDef.config);
    this._onChange(this._currentDef);
  }

  // ── sections ─────────────────────────────────────────────────

  _sectionBasic(def, widget) {
    const sec = this._section('Identity');
    const cfg = def.config;

    if (widget?.usesSignal !== false) {
      sec.appendChild(this._signalRow('Signal', def.signal, v => { def.signal = v; },
        'The data bus signal this widget reads. Pick from the list of values your vehicle is currently sending.'));
    }

    // Type list comes from the registry, so new widgets show up here by themselves.
    const types = GaugeRegistry.list().filter(w => w.addable || w.type === def.type)
                                      .map(w => [w.type, w.name]);
    if (!types.some(([t]) => t === def.type)) types.push([def.type, def.type]);
    sec.appendChild(this._row('Type',
      this._selectInput(types, def.type, v => { def.type = v; this._render(); }),
      'The kind of widget. Settings that do not apply to the new type are ignored.'));

    sec.appendChild(this._row('Label',
      this._textInput(cfg.label, v => { cfg.label = v; }),
      'Text shown on the widget (for example "RPM" or "COOLANT"). Leave blank to hide it.'));

    // Only meaningful when the layout has more than one page.
    const info = this.pageInfo?.();
    if (info && info.pages.length > 1) {
      sec.appendChild(this._row('Show on',
        this._selectInput([['page', 'This page only'], ['*', 'Every page']],
          def.page === '*' ? '*' : 'page',
          v => { def.page = v === '*' ? '*' : info.current; }),
        'Show this widget on every page (good for a warning-light strip) or only on the page it was added to.'));
    }

    return sec;
  }

  _sectionGrid(def) {
    const sec = this._section('Position & Size');
    sec.classList.add('prop-geometry');

    if (def.pos) {
      // Free-float gauge — show % position/size controls
      const p = def.pos;
      const prow = (lbl, key, min, max, hint) => this._row(lbl,
        this._numberInput(p[key], v => { p[key] = Math.max(min, Math.min(max, Math.round(v * 10) / 10)); },
          { min, max, step: 0.5 }), hint);
      sec.appendChild(prow('Left %',   'x', 0,  95, 'Horizontal position — 0% is the left edge, 100% is the right edge of the dashboard.'));
      sec.appendChild(prow('Top %',    'y', 0,  95, 'Vertical position — 0% is the top edge, 100% is the bottom edge of the dashboard.'));
      sec.appendChild(prow('Width %',  'w', 1, 100, 'Width of the indicator as a percentage of the total dashboard width.'));
      sec.appendChild(prow('Height %', 'h', 1, 100, 'Height of the indicator as a percentage of the total dashboard height.'));
      return sec;
    }

    const g   = def.grid;
    const row = (lbl, key, min, hint) => this._row(lbl,
      this._numberInput(g[key], v => { g[key] = Math.max(min, Math.round(v)); }, { min, step: 1 }), hint);
    sec.appendChild(row('Column',  'col',     0, 'Which grid column this gauge starts in (0 = leftmost).'));
    sec.appendChild(row('Row',     'row',     0, 'Which grid row this gauge starts in (0 = topmost).'));
    sec.appendChild(row('Width',   'colspan', 1, 'How many columns wide this gauge spans.'));
    sec.appendChild(row('Height',  'rowspan', 1, 'How many rows tall this gauge spans.'));
    return sec;
  }

  _rowUnit(def) {
    const cfg    = def.config;
    const signal = (def.signal ?? '').toLowerCase();

    // Infer signal domain from name, show only relevant units
    // Each entry: [display_label, conversion_factor_from_SI_base_unit]
    let units;
    if (/speed|velocity/.test(signal)) {
      units = [['km/h', 1], ['mph', 0.62137]];
    } else if (/temp|coolant|iat|egt|oil_t/.test(signal)) {
      units = [['°C', 1], ['°F', 1.8]];
    } else if (/rpm|revs|engine_speed/.test(signal)) {
      units = [['RPM', 1]];
    } else if (/boost|pressure|map\b|baro|vacuum/.test(signal)) {
      units = [['kPa', 1], ['psi', 0.14504], ['bar', 0.01]];
    } else if (/volt|battery|batt/.test(signal)) {
      units = [['V', 1]];
    } else if (/fuel_rate|consumption|flow/.test(signal)) {
      units = [['L/h', 1], ['gal/h', 0.26417]];
    } else if (/current|amps/.test(signal)) {
      units = [['A', 1]];
    } else if (/fuel|level|load|throttle|percent/.test(signal)) {
      units = [['%', 1]];
    } else if (/odo|odometer|trip|dist/.test(signal)) {
      units = [['km', 1], ['mi', 0.62137]];
    } else {
      units = [['kPa',1],['psi',0.14504],['bar',0.01],
               ['km/h',1],['mph',0.62137],['°C',1],['°F',1.8],
               ['RPM',1],['V',1],['%',1],['A',1],['L/h',1]];
    }

    const current = (cfg.unit && cfg.unit !== '') ? cfg.unit : units[0][0];
    return this._row('Unit', this._selectInput(
      units.map(([u]) => [u, u]),
      current,
      v => {
        const oldConv = cfg.unit_conversion ?? 1;
        const entry   = units.find(([u]) => u === v);
        const newConv = entry ? entry[1] : 1;
        cfg.unit            = v;
        cfg.unit_conversion = newConv;
        // Auto-scale range and zones to match the new unit
        if (Math.abs(oldConv - newConv) > 0.0001) {
          const scale = newConv / oldConv;
          if (cfg.min !== undefined) cfg.min = Math.round(cfg.min * scale * 10) / 10;
          if (cfg.max !== undefined) cfg.max = Math.round(cfg.max * scale * 10) / 10;
          if (cfg.zones) cfg.zones = cfg.zones.map(z => ({
            ...z,
            min: Math.round(z.min * scale * 10) / 10,
            max: Math.round(z.max * scale * 10) / 10,
          }));
        }
        this._render(); // refresh panel so range fields show updated values
      }
    ));
  }

  // ── schema-driven fields ─────────────────────────────────────
  // Each widget declares `settings` (see js/widgets/README.md). This turns one
  // field description into a control and wires it to def.config (or def).

  _field(f, def) {
    const cfg = def.config;
    const store = f.target === 'def' ? def : cfg;
    const get = () => getPath(store, f.key);
    const set = (v) => {
      if (v === undefined || v === null || (v === '' && f.emptyIsUnset) || v === f.emptyIs) delPath(store, f.key);
      else setPath(store, f.key, v);
      if (f.alsoDef) def[f.key] = v;
      if (f.rerender) this._render();
    };
    const val = () => get() ?? f.default;

    switch (f.type) {
      case 'text':
        return this._row(f.label, this._textInput(val(), set), f.hint);
      case 'number': {
        const opts = {};
        for (const k of ['step', 'min']) if (f[k] !== undefined) opts[k] = f[k];
        return this._row(f.label, this._numberInput(val(), v => {
          if (Number.isNaN(v)) return;
          if (f.round) v = Math.round(v);
          if (f.min !== undefined) v = Math.max(f.min, v);
          if (f.max !== undefined) v = Math.min(f.max, v);
          set(v);
        }, opts), f.hint);
      }
      case 'select':
        if (f.ui === 'tiles') return this._tileSelect(f, val(), (v) => { set(v); this._emit(); });
        return this._row(f.label, this._selectInput(f.options, val() ?? '', set), f.hint);
      case 'color':
        return this._row(f.label, this._colorInput(val() ?? Theme.get().fg, set), f.hint);
      case 'color_auto':
        return this._colorOrAutoRow(f.label, get() ?? null, f.hint, f.fallback ?? '#e0e0e0', v => set(v || undefined));
      case 'bool': {
        const [on, off] = f.labels ?? ['On', 'Off'];
        return this._row(f.label, this._selectInput([['on', on], ['off', off]],
          (val() === false) ? 'off' : 'on', v => set(v === 'on')), f.hint);
      }
      case 'signal':
        return this._signalRow(f.label, get(), set, f.hint);
      case 'unit':
        return this._rowUnit(def);
      case 'zones':
        return this._zones(cfg, f.key ?? 'zones', {
          addLabel: '+ Add Zone',
          blank: (last) => ({ min: last?.max ?? 0, max: (last?.max ?? 0) + 10, color: Theme.get().ok }),
          fields: ['min', 'max'],
        });
      case 'thresholds':
        return this._listEditor(cfg, f.key ?? 'thresholds', {
          title: 'Thresholds (≤ max → color)',
          addLabel: '+ Add Threshold',
          blank: () => ({ max: 100, color: Theme.get().ok }),
          fields: ['max'],
        });
      case 'image':
        return this._imageField(get, (v) => set(v), f.label);
      case 'summary': {
        const el = document.createElement('div');
        el.className = 'indicator-summary';
        el.innerHTML = f.html(cfg);
        this._summaries.push([el, f]);
        return el;
      }
      default:
        console.warn('Unknown settings field type:', f.type);
        return null;
    }
  }

  /** Zones: a bar with draggable boundaries above the precise list. */
  _zones(cfg, key, opts) {
    if (!cfg[key]) cfg[key] = [];
    const box = document.createElement('div');
    const barHost = document.createElement('div');
    box.appendChild(barHost);
    const list = this._listEditor(cfg, key, { ...opts, onChange: () => drawBar() });
    box.appendChild(list);

    const drawBar = () => {
      barHost.replaceChildren();
      const zones = cfg[key];
      const lo = cfg.min ?? Math.min(0, ...zones.map(z => z.min));
      const hi = cfg.max ?? Math.max(100, ...zones.map(z => z.max));
      const span = (hi - lo) || 1;
      const pct = (v) => Math.max(0, Math.min(100, ((v - lo) / span) * 100));

      const bar = document.createElement('div');
      bar.className = 'zone-bar';
      const track = document.createElement('div');
      track.className = 'zone-track';
      track.style.background = 'var(--ed-line)';
      for (const z of zones) {
        const seg = document.createElement('div');
        seg.style.cssText = `position:absolute;top:0;bottom:0;left:${pct(z.min)}%;width:${Math.max(0, pct(z.max) - pct(z.min))}%;background:${z.color}`;
        track.appendChild(seg);
      }
      track.style.position = 'absolute';
      bar.appendChild(track);

      // One handle per boundary where two zones meet
      zones.forEach((z, i) => {
        const next = zones[i + 1];
        if (!next || Math.abs(next.min - z.max) > span * 0.0005) return;
        const h = document.createElement('div');
        h.className = 'zone-handle';
        h.style.left = `${pct(z.max)}%`;
        h.title = `${z.max}`;
        h.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          h.setPointerCapture(e.pointerId);
          h.classList.add('drag');
          const rect = bar.getBoundingClientRect();
          const move = (ev) => {
            const raw = lo + ((ev.clientX - rect.left) / rect.width) * span;
            const step = span > 50 ? 1 : span > 5 ? 0.5 : 0.1;
            let v = Math.round(raw / step) * step;
            v = Math.max(z.min + step, Math.min(next.max - step, v));
            z.max = next.min = Math.round(v * 100) / 100;
            h.style.left = `${pct(z.max)}%`;
            h.title = `${z.max}`;
          };
          const up = () => {
            h.classList.remove('drag');
            h.removeEventListener('pointermove', move);
            h.removeEventListener('pointerup', up);
            this._emit();
            drawBar();
            list.redraw?.();
          };
          h.addEventListener('pointermove', move);
          h.addEventListener('pointerup', up);
        });
        bar.appendChild(h);
      });
      barHost.appendChild(bar);

      const scale = document.createElement('div');
      scale.className = 'zone-scale';
      scale.innerHTML = `<span>${lo}</span><span>${hi}</span>`;
      barHost.appendChild(scale);
    };
    drawBar();
    return box;
  }

  /** Editable list of { color, ...numeric fields } rows: zones and thresholds. */
  _listEditor(cfg, key, { title, addLabel, blank, fields, onChange }) {
    if (!cfg[key]) cfg[key] = [];
    const box = document.createElement('div');
    if (title) {
      const t = document.createElement('div');
      t.className = 'prop-section-title';
      t.style.marginTop = '6px';
      t.textContent = title;
      box.appendChild(t);
    }
    const rows = document.createElement('div');
    box.appendChild(rows);

    const draw = () => {
      rows.innerHTML = '';
      cfg[key].forEach((item, i) => {
        const row = document.createElement('div');
        row.className = 'zone-row';
        row.appendChild(this._colorInput(item.color, v => { item.color = v; onChange?.(); }));
        fields.forEach((k, n) => {
          if (n > 0) {
            const dash = document.createElement('span');
            dash.textContent = '–';
            dash.style.color = 'var(--fg-dim)';
            row.appendChild(dash);
          }
          const inp = document.createElement('input');
          inp.type = 'number'; inp.value = item[k];
          inp.className = 'zone-num';
          inp.addEventListener('input', () => { item[k] = parseFloat(inp.value); this._emit(); onChange?.(); });
          row.appendChild(inp);
        });
        const del = document.createElement('button');
        del.className = 'zone-del';
        del.textContent = '×';
        del.addEventListener('click', () => { cfg[key].splice(i, 1); this._emit(); draw(); onChange?.(); });
        row.appendChild(del);
        rows.appendChild(row);
      });
    };
    draw();

    const add = document.createElement('button');
    add.className = 'btn-add-zone';
    add.textContent = addLabel;
    add.addEventListener('click', () => {
      cfg[key].push(blank(cfg[key][cfg[key].length - 1]));
      this._emit(); draw(); onChange?.();
    });
    box.appendChild(add);
    box.redraw = draw;
    return box;
  }

  /** Image upload row. get() reads the stored asset URL; set(url | undefined) stores or clears it. */
  _imageField(get, set, labelText) {
    const row = document.createElement('div');
    row.className = 'prop-row';
    row.style.alignItems = 'center';

    const name = document.createElement('label');
    name.textContent = get() ? get().split('/').pop() : 'None';
    name.className = 'prop-filename';

    const upload = document.createElement('button');
    upload.className = 'tb-btn';
    upload.textContent = 'Upload';
    upload.style.cssText = 'padding:3px 10px; font-size:11px;';

    const remove = document.createElement('button');
    remove.className = 'tb-btn danger';
    remove.textContent = '✕';
    remove.title = 'Remove image';
    remove.style.cssText = 'padding:3px 8px; font-size:11px;';
    remove.style.display = get() ? '' : 'none';

    const file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/jpeg,image/png,image/webp,image/gif,image/svg+xml';
    file.style.display = 'none';

    upload.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const picked = file.files[0];
      if (!picked) return;
      upload.textContent = 'Uploading…';
      upload.disabled = true;
      try {
        const fd = new FormData();
        fd.append('file', picked);
        const res = await authFetch('/api/assets', { method: 'POST', body: fd });
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();
        set(data.url);
        name.textContent = data.name;
        remove.style.display = '';
        this._emit();
      } catch (err) {
        alert(`Upload failed: ${err.message}`);
      } finally {
        upload.textContent = 'Upload';
        upload.disabled = false;
        file.value = '';
      }
    });
    remove.addEventListener('click', () => {
      set(undefined);
      name.textContent = 'None';
      remove.style.display = 'none';
      this._emit();
    });

    if (labelText) {
      const lbl = document.createElement('label');
      lbl.textContent = labelText;
      row.append(lbl, name, upload, remove, file);
      return row;
    }
    row.append(name, upload, remove, file);
    return row;
  }
}
