/**
 * LightsGauge — horizontal strip of warning indicator lights.
 *
 * Each light watches its own signal. A light can activate two ways:
 *   - "truthy": signal value is non-zero / non-false  (default)
 *   - threshold: { trigger: "above"|"below", threshold: N }
 *
 * Config shape:
 *   {
 *     lights: [
 *       { id, label, signal, color, trigger?, threshold? },
 *       ...
 *     ]
 *   }
 *
 * This is a multi-signal gauge: it registers itself for every signal in
 * the lights array. LayoutManager passes the full signal snapshot to draw().
 */
import { BaseGauge }   from './base.js';
import { LIGHT_ICONS } from './light_icons.js';

// Indicators that mean "something is actually wrong with the vehicle" get a
// distinct, more urgent treatment (bigger, thicker border, pulsing glow) so
// they can't visually blend in with routine status lights like turn signals
// or high beam. This is deliberately conservative — false negatives here
// (a real fault rendered as routine) matter more than false positives.
const CRITICAL_IDS = new Set(['mil', 'oil', 'coolant', 'battery', 'abs', 'boost_warn']);

export class LightsGauge extends BaseGauge {
  constructor(canvas, config) {
    super(canvas, config);
    this._isMultiSignal = true;
    this._snapshot = {};
    this._clickHandlerAttached = false;
    this._pulseRAF = null;
  }

  /** Called by LayoutManager to know which signals to subscribe to. */
  getSignals(def) {
    return (this._cfg.lights ?? []).map(l => l.signal).filter(Boolean);
  }

  draw(snapshot) {
    if (snapshot && typeof snapshot === 'object') {
      Object.assign(this._snapshot, snapshot);
    }
    this._lastValue = this._snapshot;
    this._render();
  }

  // ── rendering ──────────────────────────────────────────────

  _isActive(light) {
    const raw = this._snapshot[light.signal];
    const val = (raw && typeof raw === 'object') ? raw.value : raw;
    if (val === undefined || val === null) return false;
    if (light.trigger === 'above')  return Number(val) > light.threshold;
    if (light.trigger === 'below')  return Number(val) < light.threshold;
    return Boolean(val) && val !== 0;
  }

  _render() {
    const ctx = this.ctx;
    const W = this.w, H = this.h;
    if (!W || !H) return;

    ctx.clearRect(0, 0, W, H);
    const lights = this._cfg.lights ?? [];
    if (!lights.length) return;

    const pad = 4;
    const gap = 4;
    const n   = lights.length;

    // Wrap to multiple rows if individual cells would be narrower than 44px
    const minCell = 44;
    const cols    = Math.max(1, Math.min(n, Math.floor((W - pad * 2 + gap) / (minCell + gap))));
    const rows    = Math.ceil(n / cols);
    const lw      = (W - pad * 2 - gap * (cols - 1)) / cols;
    const lh      = (H - pad * 2 - gap * (rows - 1)) / rows;
    const r       = Math.min(lw, lh) * 0.15;

    // Pulse phase for critical lights — 0..1..0 triangle wave, ~1.1s period.
    // Only ever runs while at least one critical light is actually active,
    // so idle gauges don't burn cycles on an animation nobody sees.
    const pulseT = (performance.now() % 1100) / 1100;
    const pulse  = pulseT < 0.5 ? pulseT * 2 : (1 - pulseT) * 2; // 0..1..0

    let anyCriticalActive = false;

    lights.forEach((light, i) => {
      const active   = this._isActive(light);
      const critical = active && CRITICAL_IDS.has(light.id);
      if (critical) anyCriticalActive = true;

      const col = i % cols;
      const row = Math.floor(i / cols);
      const x   = pad + col * (lw + gap);
      const y   = pad + row * (lh + gap);
      const color = light.color ?? '#ffa726';

      // Critical + active cells get a bit of breathing room to read bigger
      const growth = critical ? 0.06 : 0;
      const cx0 = x - lw * growth / 2, cy0 = y - lh * growth / 2;
      const cw  = lw * (1 + growth),   ch  = lh * (1 + growth);

      // Background
      ctx.beginPath();
      ctx.roundRect(cx0, cy0, cw, ch, r);
      if (active) {
        ctx.fillStyle = color;
        this._withAlpha(critical ? 0.133 + 0.15 * pulse : 0.133, () => ctx.fill());
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.04)';
        ctx.fill();
      }

      // Border — critical lights get a visibly thicker, pulsing border so
      // they can't be mistaken for a routine status light at a glance.
      ctx.strokeStyle = active ? color : 'rgba(255,255,255,0.1)';
      ctx.lineWidth   = critical ? 2 + 1.5 * pulse : (active ? 1.5 : 1);
      ctx.stroke();

      // Glow when active
      if (active) {
        ctx.shadowColor  = color;
        ctx.shadowBlur   = critical ? 10 + 8 * pulse : 8;
        ctx.beginPath();
        ctx.roundRect(cx0, cy0, cw, ch, r);
        ctx.strokeStyle = color;
        ctx.lineWidth   = critical ? 2 + 1.5 * pulse : 1.5;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // Icon or fallback text label
      const iconColor = active ? color : 'rgba(255,255,255,0.2)';
      const iconFn    = LIGHT_ICONS[light.id];
      const iconSize  = Math.min(cw, ch) * (critical ? 0.8 : 0.72);
      if (iconFn) {
        if (active) { ctx.shadowColor = color; ctx.shadowBlur = critical ? 9 : 6; }
        iconFn(ctx, cx0 + cw / 2, cy0 + ch / 2, iconSize, iconColor);
        ctx.shadowBlur = 0;
      } else {
        const fontSize = Math.min(ch * 0.44, cw * 0.52, critical ? 18 : 16);
        ctx.font         = `700 ${fontSize}px var(--font-mono)`;
        ctx.textAlign    = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle    = iconColor;
        ctx.fillText(light.label ?? light.id, cx0 + cw / 2, cy0 + ch / 2);
      }
    });

    // Keep animating only while something critical is actually lit.
    if (anyCriticalActive) {
      if (this._pulseRAF === null) {
        const loop = () => {
          this._pulseRAF = requestAnimationFrame(loop);
          this._render();
        };
        this._pulseRAF = requestAnimationFrame(loop);
      }
    } else if (this._pulseRAF !== null) {
      cancelAnimationFrame(this._pulseRAF);
      this._pulseRAF = null;
    }

    // Attach click handler once (to open DTC panel)
    if (!this._clickHandlerAttached) {
      this._canvas.addEventListener('click', (e) => this._onClick(e, lights));
      this._clickHandlerAttached = true;
    }
  }

  _onClick(e, lights) {
    const W = this.w, H = this.h;
    const pad = 4, gap = 4, n = lights.length;
    const minCell = 44;
    const cols = Math.max(1, Math.min(n, Math.floor((W - pad * 2 + gap) / (minCell + gap))));
    const lw   = (W - pad * 2 - gap * (cols - 1)) / cols;
    const lh   = (H - pad * 2 - gap * (Math.ceil(n / cols) - 1)) / Math.ceil(n / cols);

    const rect = this._canvas.getBoundingClientRect();
    const mx   = (e.clientX - rect.left) * (W / rect.width);
    const my   = (e.clientY - rect.top)  * (H / rect.height);
    const col  = Math.floor((mx - pad) / (lw + gap));
    const row  = Math.floor((my - pad) / (lh + gap));
    const i    = row * cols + col;

    if (i >= 0 && i < lights.length && this._isActive(lights[i])) {
      document.dispatchEvent(new CustomEvent('overdash:show-dtcs', {
        detail: { trigger: lights[i].id },
      }));
    }
  }
}
