/**
 * Turns a plain `draw(g)` function into a gauge class, so a custom widget can
 * be a single file with no imports. See docs/CUSTOM_WIDGETS.md.
 */
import { BaseGauge } from './base.js';
import { Theme } from '../theme.js';

const REDUCED_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)');

export function makeFunctionGauge(widget) {
  return class FunctionGauge extends BaseGauge {
    constructor(canvas, config) {
      const base = widget.defaults?.(Theme.get())?.config ?? {};
      super(canvas, { ...base, ...config });
      this._isMultiSignal = !!widget.multiSignal;
      this._snapshot = {};
      this._warned = false;
      this._last = 0;
      if (widget.animated && !REDUCED_MOTION?.matches) this._loop();
    }

    getSignals(def) {
      if (typeof widget.signals === 'function') return widget.signals(this._cfg, def) ?? [];
      return [def.signal].filter(Boolean);
    }

    draw(value) {
      if (this._isMultiSignal) {
        if (value && typeof value === 'object') Object.assign(this._snapshot, value);
        this._lastValue = this._snapshot;
      } else {
        this._lastValue = value;
      }
      this._render();
    }

    /** Animated widgets repaint about 30 times a second until removed from the page. */
    _loop() {
      requestAnimationFrame((now) => {
        if (!this._canvas.isConnected) return;
        if (now - this._last > 33) { this._last = now; this._render(); }
        this._loop();
      });
    }

    _render() {
      const ctx = this.ctx, W = this.w, H = this.h;
      if (!W || !H) return;
      ctx.clearRect(0, 0, W, H);

      const cfg = this._cfg, theme = Theme.get();
      const raw = this._isMultiSignal ? null : this._lastValue;
      const conv = cfg.unit_conversion ?? 1;
      const value = typeof raw === 'number' ? raw * conv : raw;
      const min = cfg.min ?? 0, max = cfg.max ?? 100;
      const pct = typeof value === 'number'
        ? Math.max(0, Math.min(1, (value - min) / ((max - min) || 1))) : 0;

      ctx.save();
      try {
        widget.draw({
          ctx, w: W, h: H, cfg, theme, value, raw, pct,
          values: this._snapshot,
          t: performance.now(),
          font: theme.font,
          zoneColor: (v = value, fallback) => this._zoneColor(v, cfg.zones, fallback ?? theme.accent),
          format: (v = value, d = cfg.decimals ?? 0) => (typeof v === 'number' ? v.toFixed(d) : '--'),
        });
      } catch (err) {
        if (!this._warned) { console.warn(`Custom widget "${widget.type}" failed to draw:`, err); this._warned = true; }
        ctx.restore();
        ctx.save();
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = theme.crit;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `600 ${Math.max(11, Math.min(W, H) * 0.1)}px ${theme.font}`;
        ctx.fillText('WIDGET ERROR', W / 2, H / 2);
      } finally {
        ctx.restore();
      }
    }
  };
}
