import { GaugeRegistry } from './gauge_registry.js';
import { getPages, onPage } from './pages.js';

export class LayoutManager {
  constructor(root, layoutCfg) {
    this._root    = root;
    this._layout  = layoutCfg;
    this._gauges  = new Map(); // signal -> [gauge, ...]
    this._wrappers = new Map(); // gaugeId -> wrapper HTMLElement
    this._ro      = null;
    this._signals = {};
    // Signals that have actually delivered at least one real reading.
    // WSClient's own staleness tracking only covers signals it has already
    // seen at least once — a signal that's wired up but has NEVER been
    // published (dead sensor since boot, a typo'd signal name in a gauge's
    // config) never enters WSClient's tracking at all, so it would silently
    // sit there looking like "condition false" forever with no indication
    // anything's wrong. _armNeverSeenCheck() below closes that gap.
    this._everSeen = new Set();
    this._neverSeenTimer = null;
    this._page = null;          // id of the page being shown
    this.onPageChange = null;   // (pageId) => void
  }

  build() {
    this._ensurePage();
    const { columns, rows, gap_px } = this._layout.grid;
    const g = gap_px ?? 8;

    this._root.style.cssText = [
      'display: grid',
      `grid-template-columns: repeat(${columns}, 1fr)`,
      `grid-template-rows: repeat(${rows}, 1fr)`,
      `gap: ${g}px`,
      'width: 100%',
      'height: 100%',
      `padding: ${g}px`,
      'box-sizing: border-box',
      'position: relative',
    ].join('; ');

    const visible = this._layout.gauges.filter(d => onPage(d, this._layout, this._page));
    for (const def of visible) {
      const wrapper = document.createElement('div');

      if (def.pos) {
        // Free-float overlay — positioned as % of dash-root
        const { x = 0, y = 0, w = 8, h = 8 } = def.pos;
        wrapper.style.cssText = [
          'position: absolute',
          `left: ${x}%`, `top: ${y}%`,
          `width: ${w}%`, `height: ${h}%`,
          'overflow: hidden',
          'z-index: 10',
        ].join('; ');
      } else {
        const { col, row, colspan = 1, rowspan = 1 } = def.grid;
        wrapper.style.cssText = [
          `grid-column: ${col + 1} / span ${colspan}`,
          `grid-row: ${row + 1} / span ${rowspan}`,
          'position: relative',
          'overflow: hidden',
        ].join('; ');
      }
      wrapper.dataset.gaugeId = def.id;

      this._applyWidgetBackground(wrapper, def);
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:relative; z-index:1; width:100%; height:100%;';
      wrapper.appendChild(canvas);
      this._root.appendChild(wrapper);
      this._wrappers.set(def.id, wrapper);

      let gauge;
      try {
        gauge = GaugeRegistry.create(def.type, canvas, def.config ?? {});
      } catch (e) {
        console.warn('Gauge create failed:', def.id, e);
        continue;
      }

      // Register for every signal this gauge cares about
      const signalKeys = gauge.getSignals(def);
      for (const key of signalKeys) {
        if (!this._gauges.has(key)) this._gauges.set(key, []);
        this._gauges.get(key).push(gauge);
      }

      // Initial draw — multi-signal gauges get the full snapshot
      if (gauge._isMultiSignal) {
        gauge.draw(this._flatSnapshot());
      } else {
        gauge.draw(this._signals[def.signal]?.value ?? null);
      }
    }

    this._applyBackground();

    if (!this._ro) {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this._root);
    }
    this._resize();
    this._armNeverSeenCheck();
  }

  /**
   * A grace period after (re)build, flag as stale any signal a gauge on
   * this layout is watching that has never delivered a single reading —
   * same "⚠ NO SIGNAL" treatment WSClient's staleness tracking gives a
   * signal that stops updating, just covering the "never started" case too.
   * Grace period is a bit longer than WSClient's own STALE_AFTER_MS (5s) so
   * the two mechanisms don't disagree on a slow-but-fine startup.
   */
  _armNeverSeenCheck() {
    if (this._neverSeenTimer) clearTimeout(this._neverSeenTimer);
    this._neverSeenTimer = setTimeout(() => {
      for (const signal of this._gauges.keys()) {
        if (!this._everSeen.has(signal)) this.markStale(signal, true);
      }
    }, 6000);
  }

  /** Tear down and rebuild — used by the editor after layout changes. */
  rebuild(newLayout) {
    this._layout = newLayout;
    this._teardown();
    this._everSeen.clear();
    this.build();
    this.onPageChange?.(this._page);   // page list may have changed
  }

  /**
   * Cluster background. A page can override the layout-wide one:
   *   layout.meta { bg_color, bg_image, bg_dim }  and  page { bg_color, bg_image, bg_dim }
   */
  _applyBackground() {
    const meta = this._layout.meta ?? {};
    const page = getPages(this._layout).find(p => p.id === this._page);
    const color = page?.bg_color ?? meta.bg_color;
    const image = page?.bg_image ?? meta.bg_image;
    const dim   = page?.bg_dim ?? meta.bg_dim ?? 0.3;
    const html  = document.documentElement;
    if (color) html.style.setProperty('--bg', color); else html.style.removeProperty('--bg');

    if (image) {
      this._root.style.backgroundImage    = `url("${String(image).replace(/"/g, '%22')}")`;
      this._root.style.backgroundSize     = 'cover';
      this._root.style.backgroundPosition = 'center';
      this._root.classList.add('has-bg-image');
      this._root.style.setProperty('--bg-dim', dim);
    } else {
      this._root.style.backgroundImage = '';
      this._root.classList.remove('has-bg-image');
    }
  }

  /** Optional per-widget backdrop: def.background { image, fit, opacity, color }. */
  _applyWidgetBackground(wrapper, def) {
    const bg = def.background;
    if (!bg || (!bg.image && !bg.color)) return;
    const layer = document.createElement('div');
    layer.className = 'widget-bg';
    layer.style.cssText = 'position:absolute; inset:0; z-index:0; pointer-events:none;';
    if (bg.color) layer.style.backgroundColor = bg.color;
    if (bg.image) {
      layer.style.backgroundImage    = `url("${String(bg.image).replace(/"/g, '%22')}")`;
      layer.style.backgroundRepeat   = 'no-repeat';
      layer.style.backgroundPosition = 'center';
      layer.style.backgroundSize     = bg.fit === 'contain' ? 'contain' : bg.fit === 'stretch' ? '100% 100%' : 'cover';
    }
    if (typeof bg.opacity === 'number') layer.style.opacity = String(Math.max(0, Math.min(100, bg.opacity)) / 100);
    wrapper.appendChild(layer);
  }

  _teardown() {
    if (this._neverSeenTimer) clearTimeout(this._neverSeenTimer);
    this._root.innerHTML = '';
    this._gauges.clear();
    this._wrappers.clear();
  }

  // ── Pages ─────────────────────────────────────────────────────────────────

  get pages() { return getPages(this._layout); }

  /** Id of the page being shown. */
  get page() { this._ensurePage(); return this._page; }

  /** Keep the current page valid (it may have been deleted or renamed). */
  _ensurePage() {
    const pages = getPages(this._layout);
    if (!pages.some(p => p.id === this._page)) this._page = pages[0].id;
  }

  /**
   * Show another page. Only that page's widgets exist while it is shown, and
   * they start with the latest known signal values. Signals already seen stay
   * "seen" so the no-signal check does not restart on every swipe.
   */
  setPage(id) {
    const pages = getPages(this._layout);
    if (!pages.some(p => p.id === id) || id === this._page) return;
    this._page = id;
    this._teardown();
    this.build();
    // Fade the new page in; editor rebuilds (which also call build) stay instant.
    this._root.classList.add('page-enter');
    clearTimeout(this._enterTimer);
    this._enterTimer = setTimeout(() => this._root.classList.remove('page-enter'), 300);
    this.onPageChange?.(id);
  }

  /** Step to the next or previous page (no wrap-around). */
  stepPage(delta) {
    const pages = this.pages;
    const i = pages.findIndex(p => p.id === this.page) + delta;
    if (i >= 0 && i < pages.length) this.setPage(pages[i].id);
  }

  /** Returns a Map<gaugeId, wrapperEl> — consumed by DragGrid. */
  getWrappers() {
    return this._wrappers;
  }

  /**
   * Called by WSClient.onStale / onFresh to dim a gauge and show a STALE badge.
   * Works for both single-signal and multi-signal gauges.
   */
  markStale(signal, isStale) {
    // Find every gauge def that cares about this signal
    for (const def of this._layout.gauges) {
      // Signal is at def.signal (top-level) for all types.
      // Lights gauges also watch individual light signals from def.config.lights.
      const signals = def.type === 'lights'
        ? (def.config?.lights ?? []).map(l => l.signal).concat([def.signal])
        : [def.signal];

      if (!signals.includes(signal)) continue;

      const wrapper = this._wrappers.get(def.id);
      if (!wrapper) continue;

      // Dim the canvas
      wrapper.querySelector('canvas').style.opacity = isStale ? '0.35' : '';

      // Add/remove STALE badge
      let badge = wrapper.querySelector('.stale-badge');
      if (isStale) {
        if (!badge) {
          badge = document.createElement('div');
          badge.className = 'stale-badge';
          badge.textContent = '⚠ NO SIGNAL';
          wrapper.appendChild(badge);
        }
      } else {
        badge?.remove();
      }
    }
  }

  _resize() {
    this._root.querySelectorAll('canvas').forEach(c => {
      c.width  = c.offsetWidth;
      c.height = c.offsetHeight;
    });
    this._gauges.forEach(list => list.forEach(g => g.draw(g._lastValue)));
  }

  update(signals) {
    Object.assign(this._signals, signals);

    // Rebuild flat snapshot lazily — shared across all multi-signal gauge draws this tick
    let flatCache = null;
    const flat = () => flatCache ?? (flatCache = this._flatSnapshot());

    for (const [signal, entry] of Object.entries(signals)) {
      if (!this._everSeen.has(signal)) {
        this._everSeen.add(signal);
        // Clears the "⚠ NO SIGNAL" badge if _armNeverSeenCheck() already
        // fired for this one before its first real reading came in.
        this.markStale(signal, false);
      }
      const list = this._gauges.get(signal);
      if (!list) continue;
      const value = typeof entry === 'object' ? entry.value : entry;
      list.forEach(g => {
        g._isMultiSignal ? g.draw(flat()) : g.draw(value);
      });
    }
  }

  /** Current value of a single signal, or null if never received. Used by
   * the editor to check vehicle_speed before allowing edit mode to open. */
  getSignalValue(name) {
    const entry = this._signals[name];
    if (entry === undefined) return null;
    return typeof entry === 'object' ? entry.value : entry;
  }

  _flatSnapshot() {
    return Object.fromEntries(
      Object.entries(this._signals).map(([k, v]) => [k, typeof v === 'object' ? v.value : v])
    );
  }

}
