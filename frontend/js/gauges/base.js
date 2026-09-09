export class BaseGauge {
  constructor(canvas, config) {
    this._canvas = canvas;
    this._cfg    = config;
    this._lastValue = null;
  }

  get ctx() { return this._canvas.getContext('2d'); }
  get w()   { return this._canvas.width; }
  get h()   { return this._canvas.height; }

  // Return CSS color for value based on zones array [{min,max,color}]
  _zoneColor(value, zones, fallback = '#e0e0e0') {
    if (!zones) return fallback;
    for (const z of zones) {
      if (value >= z.min && value <= z.max) return z.color;
    }
    return fallback;
  }

  /**
   * Run drawFn with the canvas's global alpha temporarily set, then restore.
   * Use this instead of string-concatenating an alpha suffix onto a color
   * (e.g. color + 'cc') — that only produces a valid color when color is
   * exactly a 6-digit hex string. A layout author using "red", "rgb(...)",
   * or an 8-digit hex already is common enough that the concatenation trick
   * silently produces an invalid CSS color string, which canvas just ignores
   * — the zone/warning fill or stroke never draws, with no error anywhere.
   * globalAlpha works with any valid CSS color, so this can't fail that way.
   */
  _withAlpha(alpha, drawFn) {
    const ctx = this.ctx;
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = prev * alpha;
    try {
      drawFn();
    } finally {
      ctx.globalAlpha = prev;
    }
  }

  /**
   * Override in multi-signal gauges to declare all watched signals.
   * LayoutManager calls this during build() to register subscriptions.
   * @param {object} def — gauge definition from layout JSON
   * @returns {string[]}
   */
  getSignals(def) {
    return [def.signal].filter(Boolean);
  }

  draw(_value) { throw new Error('Not implemented'); }
}
