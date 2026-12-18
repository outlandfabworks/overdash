// Shift lights: a row of LEDs that fill as the signal climbs and flash at the limit.
// A complete custom widget in one file. No imports needed.
export default {
  type: 'shift_lights',
  name: 'Shift lights',
  description: 'LEDs that fill as RPM climbs and flash at the limit.',
  animated: true,                       // repaint ~30 times a second so the flash works
  placement: 'grid',
  defaultSize: { colspan: 6, rowspan: 1 },

  // Starting values for a newly added widget. `theme` holds the active theme's colors.
  defaults: () => ({
    signal: 'engine_rpm',
    config: { min: 2000, max: 4500, count: 10, flash: true },
  }),

  // Becomes the inspector panel. Field types are listed in docs/CUSTOM_WIDGETS.md.
  settings: [{
    title: 'Shift lights',
    fields: [
      { type: 'number', key: 'min', label: 'First LED', step: 'any', hint: 'The value where the first LED lights.' },
      { type: 'number', key: 'max', label: 'Limit', step: 'any', hint: 'The value where every LED is lit and they flash.' },
      { type: 'number', key: 'count', label: 'LEDs', default: 10, min: 3, max: 24, step: 1, round: true },
      { type: 'bool', key: 'flash', label: 'Flash', default: true, labels: ['Yes', 'No'] },
    ],
  }],

  // Called whenever the value changes (and every frame if `animated`).
  draw({ ctx, w, h, value, pct, theme, t, cfg }) {
    const n = cfg.count ?? 10;
    const lit = typeof value === 'number' ? Math.round(pct * n) : 0;
    const atLimit = typeof value === 'number' && pct >= 0.98;
    const blinkOff = atLimit && cfg.flash !== false && Math.floor(t / 150) % 2 === 0;

    const gap = Math.max(4, w * 0.012);
    const d = Math.min((w - gap * (n - 1)) / n, h * 0.8);
    const x0 = (w - (d * n + gap * (n - 1))) / 2, cy = h / 2;

    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const color = f < 0.6 ? theme.ok : f < 0.85 ? theme.warn : theme.crit;
      ctx.beginPath();
      ctx.arc(x0 + i * (d + gap) + d / 2, cy, d / 2, 0, Math.PI * 2);
      ctx.fillStyle = i < lit && !blinkOff ? color : theme.track;
      ctx.fill();
    }
  },
};
