/**
 * Signal picker: a search box plus a short list of matching signals, each with
 * its live value and a sparkline, so you can see which signal is the real one.
 * History comes from SignalHistory, which the editor feeds while it is open.
 */

/** Rolling samples of numeric signals. */
export class SignalHistory {
  constructor(getValue, size = 30) {
    this._get   = getValue;
    this._size  = size;
    this._data  = new Map();
    this._names = [];
    this._timer = null;
  }
  setNames(names) { this._names = names; }
  start() {
    this.stop();
    this._timer = setInterval(() => this._sample(), 500);
    this._sample();
  }
  stop() { clearInterval(this._timer); this._timer = null; }
  _sample() {
    for (const n of this._names) {
      const v = this._get(n);
      if (typeof v !== 'number') continue;
      let a = this._data.get(n);
      if (!a) this._data.set(n, a = []);
      a.push(v);
      if (a.length > this._size) a.shift();
    }
  }
  samples(name) { return this._data.get(name) ?? []; }
  value(name)   { return this._get(name); }
}

export function formatValue(v) {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(1);
  return String(v);
}

function sparkline(samples) {
  if (samples.length < 2) return '<svg viewBox="0 0 54 18"><polyline points="0,9 54,9" opacity="0.35"/></svg>';
  const min = Math.min(...samples), max = Math.max(...samples), span = max - min || 1;
  const pts = samples.map((v, i) =>
    `${((i / (samples.length - 1)) * 54).toFixed(1)},${(16 - ((v - min) / span) * 14).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 54 18"><polyline points="${pts}"/></svg>`;
}

/**
 * @returns {{ input: HTMLInputElement, results: HTMLElement }}
 *   Put `input` in the form row and `results` under it.
 */
export function buildSignalPicker({ signals: allSignals, value, history, onPick }) {
  // Internal bookkeeping signals (_src_*, _sim_*) stay hidden unless you type an underscore.
  const signals = allSignals;
  const input = document.createElement('input');
  input.type = 'text';
  input.value = value ?? '';
  input.placeholder = signals.length ? 'Search signals' : 'Enter signal name';
  input.setAttribute('aria-label', 'Signal');
  input.autocomplete = 'off';

  const results = document.createElement('div');
  results.className = 'sig-results';
  let timer = null;

  const stop = () => { clearInterval(timer); timer = null; };

  const matches = () => {
    const q = input.value.trim().toLowerCase();
    const visible = q.startsWith('_') ? signals : signals.filter(s => !s.startsWith('_'));
    const list = q && q !== (value ?? '').toLowerCase()
      ? visible.filter(s => s.toLowerCase().includes(q))
      : visible.slice();
    list.sort((a, b) => {
      const ap = a.toLowerCase().startsWith(q) ? 0 : 1, bp = b.toLowerCase().startsWith(q) ? 0 : 1;
      return ap - bp || a.localeCompare(b);
    });
    return list.slice(0, 6);
  };

  const render = () => {
    results.replaceChildren();
    const list = matches();
    if (!signals.length) {
      results.innerHTML = '<div class="sig-none">No signal list yet. Type the name.</div>';
      return;
    }
    if (!list.length) {
      results.innerHTML = '<div class="sig-none">No match. The name you typed will be used as is.</div>';
      return;
    }
    for (const name of list) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'sig-row' + (name === input.value ? ' current' : '');
      row.dataset.signal = name;
      row.innerHTML = '<span></span><span class="sig-live"><span class="sig-val"></span><span class="sig-spark"></span></span>';
      row.firstChild.textContent = name;
      row.addEventListener('click', () => { input.value = name; onPick(name); stop(); results.replaceChildren(); });
      results.appendChild(row);
    }
    refresh();
  };

  const refresh = () => {
    if (!results.isConnected) { stop(); return; }
    for (const row of results.querySelectorAll('.sig-row')) {
      const n = row.dataset.signal;
      row.querySelector('.sig-val').textContent = formatValue(history?.value(n));
      row.querySelector('.sig-spark').innerHTML = sparkline(history?.samples(n) ?? []);
    }
  };

  const open = () => { render(); stop(); timer = setInterval(refresh, 500); };
  input.addEventListener('focus', open);
  input.addEventListener('input', () => { onPick(input.value); open(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { input.blur(); stop(); results.replaceChildren(); }
  });

  return { input, results };
}
