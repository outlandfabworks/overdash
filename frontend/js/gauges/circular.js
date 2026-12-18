import { BaseGauge } from './base.js';
import { Theme } from '../theme.js';

const DEG = Math.PI / 180;

export class CircularGauge extends BaseGauge {

  // ── Image loading / caching ───────────────────────────────────────────────

  _getImg(url) {
    if (!url) return null;
    if (!this._imgs) this._imgs = {};
    if (url in this._imgs) return this._imgs[url]; // null=loading, false=error, Image=ready
    this._imgs[url] = null;
    const img = new Image();
    img.onload  = () => { this._imgs[url] = img; if (this._lastValue !== undefined) this.draw(this._lastValue); };
    img.onerror = () => { this._imgs[url] = false; };
    img.src = url;
    return null;
  }

  _paintFaceImg(ctx, url, cx, cy, r) {
    const img = this._getImg(url);
    if (!img) return;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
  }

  // ── Shared helpers ────────────────────────────────────────────────────────

  // tickStyle: 'lines' | 'dots' | 'major_only' | 'none'
  // maj/min: { color, width, cap }
  _paintTicks(ctx, p, tickOutR, majLen, minLen, maj, min, tickStyle) {
    if (tickStyle === 'none') return;
    const { cx, cy, startDeg, sweepDeg, majorTicks, minorTicks } = p;
    const total = majorTicks * minorTicks;
    for (let i = 0; i <= total; i++) {
      const isMaj = i % minorTicks === 0;
      if (tickStyle === 'major_only' && !isMaj) continue;
      const ang = (startDeg + (i / total) * sweepDeg) * DEG;
      const cos = Math.cos(ang), sin = Math.sin(ang);
      const st  = isMaj ? maj : min;
      if (tickStyle === 'dots') {
        const dr = isMaj ? minLen * 0.55 : minLen * 0.30;
        const d  = tickOutR - (isMaj ? majLen : minLen) * 0.5;
        ctx.beginPath();
        ctx.arc(cx + cos * d, cy + sin * d, dr, 0, Math.PI * 2);
        ctx.fillStyle = st.color;
        ctx.fill();
      } else {
        const len = isMaj ? majLen : minLen;
        ctx.beginPath();
        ctx.moveTo(cx + cos * tickOutR,         cy + sin * tickOutR);
        ctx.lineTo(cx + cos * (tickOutR - len), cy + sin * (tickOutR - len));
        ctx.strokeStyle = st.color;
        ctx.lineWidth   = st.width;
        ctx.lineCap     = st.cap ?? 'round';
        ctx.stroke();
      }
    }
  }

  // labelStyle: 'standard' | 'ends_only' | 'none'
  _paintLabels(ctx, p, lblR, font, color, labelStyle) {
    if (labelStyle === 'none') return;
    const { cx, cy, startDeg, sweepDeg, majorTicks, min, max } = p;
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.font         = font;
    ctx.fillStyle    = color;
    for (let i = 0; i <= majorTicks; i++) {
      if (labelStyle === 'ends_only' && i > 0 && i < majorTicks) continue;
      const ang = (startDeg + (i / majorTicks) * sweepDeg) * DEG;
      const lv  = Math.round(min + (i / majorTicks) * (max - min));
      ctx.fillText(lv, cx + Math.cos(ang) * lblR, cy + Math.sin(ang) * lblR);
    }
  }

  // needleStyle: 'classic' | 'thin' | 'arrow' | 'blade'
  _paintNeedle(ctx, cx, cy, ang, faceR, tipR, tailLen, color, style, lw) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);

    if (style === 'thin') {
      ctx.beginPath();
      ctx.moveTo(-tailLen, 0);
      ctx.lineTo(tipR, 0);
      ctx.strokeStyle   = color;
      ctx.lineWidth     = Math.max(1, lw * 0.45);
      ctx.lineCap       = 'round';
      ctx.shadowColor   = 'rgba(0,0,0,0.50)';
      ctx.shadowBlur    = 4;
      ctx.shadowOffsetX = 1;
      ctx.shadowOffsetY = 1;
      ctx.stroke();

    } else if (style === 'arrow') {
      const ah = faceR * 0.055;
      ctx.shadowColor   = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur    = 5;
      ctx.shadowOffsetX = 2;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.moveTo(-tailLen, 0);
      ctx.lineTo(tipR - ah, 0);
      ctx.strokeStyle = color;
      ctx.lineWidth   = lw;
      ctx.lineCap     = 'round';
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.moveTo(tipR, 0);
      ctx.lineTo(tipR - ah, -ah * 0.52);
      ctx.lineTo(tipR - ah,  ah * 0.52);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();

    } else if (style === 'blade') {
      const hw = faceR * 0.028;
      ctx.shadowColor   = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur    = 6;
      ctx.shadowOffsetX = 2;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.moveTo(tipR, 0);
      ctx.quadraticCurveTo(tipR * 0.4,  hw * 0.7, -tailLen * 0.3,  hw * 0.3);
      ctx.lineTo(-tailLen, 0);
      ctx.lineTo(-tailLen * 0.3, -hw * 0.3);
      ctx.quadraticCurveTo(tipR * 0.4, -hw * 0.7, tipR, 0);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();

    } else {
      // classic (default)
      ctx.beginPath();
      ctx.moveTo(-tailLen, 0);
      ctx.lineTo(tipR, 0);
      ctx.strokeStyle   = color;
      ctx.lineWidth     = lw;
      ctx.lineCap       = 'round';
      ctx.shadowColor   = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur    = 8;
      ctx.shadowOffsetX = 3;
      ctx.shadowOffsetY = 3;
      ctx.stroke();
    }

    ctx.restore();
  }

  // ── Main draw ─────────────────────────────────────────────────────────────

  draw(value) {
    this._lastValue = value;
    const ctx = this.ctx;
    const W = this.w, H = this.h;
    if (!W || !H) return;

    ctx.clearRect(0, 0, W, H);

    const cfg        = this._cfg;
    const min        = cfg.min ?? 0;
    const max        = cfg.max ?? 100;
    const startDeg   = cfg.start_angle  ?? 135;
    const sweepDeg   = cfg.sweep_angle  ?? 270;
    const majorTicks = cfg.major_ticks  ?? 10;
    const minorTicks = cfg.minor_ticks  ?? 5;
    const zones      = cfg.zones ?? [];
    const label      = cfg.label ?? '';
    const conv       = cfg.unit_conversion ?? 1;
    const style      = cfg.style ?? Theme.get().gaugeStyle ?? 'instrument';

    // Appearance overrides (null = use style default)
    const tickStyle   = cfg.tick_style   ?? 'lines';
    const tickColor   = cfg.tick_color   ?? null;
    const labelStyle  = cfg.label_style  ?? 'standard';
    const labelColor  = cfg.label_color  ?? null;
    const needleStyle = cfg.needle_style ?? 'classic';
    const needleColor = cfg.needle_color ?? null;
    const faceImage   = cfg.face_image   ?? null;

    const cx = W / 2, cy = H / 2;
    const pad    = Math.min(W, H) * 0.03;
    const outerR = Math.min(W, H) / 2 - pad;
    const bezelW = outerR * 0.055;
    const faceR  = outerR - bezelW;

    const dispVal    = value === null ? null : value * conv;
    const valClamped = dispVal === null ? min : Math.max(min, Math.min(max, dispVal));
    const pct        = (valClamped - min) / (max - min);
    const needleDeg  = startDeg + pct * sweepDeg;

    const zoneColor  = dispVal === null
      ? 'rgba(255,255,255,0.25)'
      : this._zoneColor(valClamped, zones, '#ffffff');
    const displayStr = dispVal === null ? '--' : valClamped.toFixed(cfg.decimals ?? 0);

    const p = { cx, cy, outerR, bezelW, faceR,
                min, max, startDeg, sweepDeg, majorTicks, minorTicks,
                zones, label, pct, needleAng: needleDeg * DEG,
                zoneColor, displayStr, hasValue: dispVal !== null,
                tickStyle, tickColor, labelStyle, labelColor,
                needleStyle, needleColor, faceImage };

    if      (style === 'instrument') this._drawInstrument(ctx, p);
    else if (style === 'minimal') this._drawMinimal(ctx, p);
    else if (style === 'retro')   this._drawRetro(ctx, p);
    else                          this._drawOem(ctx, p);
  }

  // ── Instrument — theme-driven arc gauge (the default) ────────────────────
  // Colours, glow and needle-or-marker all come from the active theme tokens.

  _drawInstrument(ctx, p) {
    const { cx, cy, faceR, min, max, startDeg, sweepDeg, zones, label, pct,
            needleAng, displayStr, hasValue,
            tickStyle, tickColor, labelStyle, labelColor,
            needleStyle, needleColor, faceImage } = p;
    const T = Theme.get();

    const startRad = startDeg * DEG;
    const endRad   = (startDeg + sweepDeg) * DEG;
    const value    = min + pct * (max - min);
    const arcColor = hasValue ? this._zoneColor(value, zones, T.accent) : T.track;

    if (faceImage) this._paintFaceImg(ctx, faceImage, cx, cy, faceR);

    const trackR = faceR * 0.85;
    const trackW = faceR * 0.062;

    // Track
    ctx.beginPath(); ctx.arc(cx, cy, trackR, startRad, endRad);
    ctx.strokeStyle = T.track; ctx.lineWidth = trackW; ctx.lineCap = 'round'; ctx.stroke();

    // Zone ring, just outside the track
    const ringR = trackR + faceR * 0.075;
    for (const z of zones) {
      const a0 = (startDeg + ((z.min - min) / (max - min)) * sweepDeg) * DEG;
      const a1 = (startDeg + ((z.max - min) / (max - min)) * sweepDeg) * DEG;
      ctx.beginPath(); ctx.arc(cx, cy, ringR, a0, a1);
      ctx.strokeStyle = z.color; ctx.lineWidth = Math.max(2, faceR * 0.013); ctx.lineCap = 'butt';
      ctx.stroke();
    }

    // Value arc
    const glow = T.gaugeGlow * faceR;
    if (hasValue && pct > 0.003) {
      ctx.beginPath(); ctx.arc(cx, cy, trackR, startRad, startRad + pct * sweepDeg * DEG);
      ctx.strokeStyle = arcColor; ctx.lineWidth = trackW; ctx.lineCap = 'round';
      if (glow) { ctx.shadowColor = arcColor; ctx.shadowBlur = glow; }
      ctx.stroke(); ctx.shadowBlur = 0;
    }

    // Ticks and numerals
    const tickOutR = trackR - faceR * 0.087;
    const majLen   = faceR * 0.062;
    const minLen   = faceR * 0.030;
    this._paintTicks(ctx, p, tickOutR, majLen, minLen,
      { color: tickColor ?? T.tickMajor, width: Math.max(1.5, faceR * 0.009) },
      { color: tickColor ?? T.tickMinor, width: Math.max(1, faceR * 0.0065) },
      tickStyle);
    this._paintLabels(ctx, p, trackR - faceR * 0.20,
      `600 ${faceR * 0.085}px ${T.font}`, labelColor ?? T.label, labelStyle);

    // Needle (some themes) or marker dot at the arc tip
    if (T.gaugeNeedle) {
      const nc = needleColor ?? (hasValue ? T.needle : T.track);
      if (glow && hasValue) { ctx.shadowColor = nc; ctx.shadowBlur = glow * 0.8; }
      this._paintNeedle(ctx, cx, cy, needleAng, faceR, trackR - trackW, faceR * 0.10,
        nc, needleStyle === 'classic' ? 'thin' : needleStyle, faceR * 0.012 * 2.2);
      ctx.shadowBlur = 0;
      ctx.beginPath(); ctx.arc(cx, cy, faceR * 0.035, 0, Math.PI * 2);
      ctx.fillStyle = nc; ctx.fill();
    } else if (hasValue) {
      const tx = cx + Math.cos(needleAng) * trackR;
      const ty = cy + Math.sin(needleAng) * trackR;
      ctx.beginPath(); ctx.arc(tx, ty, faceR * 0.026, 0, Math.PI * 2);
      ctx.fillStyle = T.fg; ctx.fill();
      ctx.strokeStyle = T.bg; ctx.lineWidth = 2; ctx.stroke();
    }

    // Value and label
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font      = `600 ${faceR * 0.34}px ${T.font}`;
    ctx.fillStyle = hasValue ? T.fg : T.fgDim;
    const vy = T.gaugeNeedle ? cy + faceR * 0.36 : cy + faceR * 0.06;
    ctx.fillText(displayStr, cx, vy);
    ctx.font      = `600 ${faceR * 0.075}px ${T.font}`;
    ctx.fillStyle = T.fgDim;
    if (label) ctx.fillText(label.toUpperCase().split('').join('\u200A'), cx, vy + faceR * (T.gaugeNeedle ? 0.20 : 0.24));
  }

  // ── OEM — dark navy face, chrome bezel ───────────────────────────────────

  _drawOem(ctx, p) {
    const { cx, cy, outerR, bezelW, faceR, min, max, startDeg, sweepDeg,
            zones, label, needleAng, zoneColor, displayStr, hasValue,
            tickStyle, tickColor, labelStyle, labelColor,
            needleStyle, needleColor, faceImage } = p;

    // Chrome bezel
    const bevelGrad = ctx.createLinearGradient(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
    bevelGrad.addColorStop(0.00, '#707070');
    bevelGrad.addColorStop(0.25, '#d8d8d8');
    bevelGrad.addColorStop(0.50, '#a0a0a0');
    bevelGrad.addColorStop(0.75, '#585858');
    bevelGrad.addColorStop(1.00, '#404040');
    ctx.beginPath();
    ctx.arc(cx, cy, outerR - bezelW / 2, 0, Math.PI * 2);
    ctx.strokeStyle = bevelGrad;
    ctx.lineWidth   = bezelW;
    ctx.stroke();

    // Dark navy face (always drawn — shows while image loads)
    const faceGrad = ctx.createRadialGradient(cx, cy - faceR * 0.2, faceR * 0.05, cx, cy, faceR);
    faceGrad.addColorStop(0, '#2a3050');
    faceGrad.addColorStop(0.6, '#161a28');
    faceGrad.addColorStop(1, '#0a0c12');
    ctx.beginPath();
    ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
    ctx.fillStyle = faceGrad;
    ctx.fill();

    if (faceImage) this._paintFaceImg(ctx, faceImage, cx, cy, faceR);

    // Inner shadow vignette (depth even with custom image)
    const shadowGrad = ctx.createRadialGradient(cx, cy, faceR * 0.80, cx, cy, faceR);
    shadowGrad.addColorStop(0, 'rgba(0,0,0,0)');
    shadowGrad.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.beginPath();
    ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
    ctx.fillStyle = shadowGrad;
    ctx.fill();

    // Zone arcs
    const zoneR = faceR * 0.91;
    const zoneW = faceR * 0.055;
    for (const z of zones) {
      const a0 = (startDeg + ((z.min - min) / (max - min)) * sweepDeg) * DEG;
      const a1 = (startDeg + ((z.max - min) / (max - min)) * sweepDeg) * DEG;
      ctx.beginPath(); ctx.arc(cx, cy, zoneR, a0, a1);
      ctx.strokeStyle = z.color; ctx.lineWidth = zoneW;
      this._withAlpha(0.8, () => ctx.stroke());
    }

    // Tick marks
    const tickOutR = faceR * 0.83;
    const majLen   = faceR * 0.12;
    const minLen   = faceR * 0.065;
    const majC     = tickColor ?? 'rgba(255,255,255,0.90)';
    const minC     = tickColor ? tickColor + '66' : 'rgba(255,255,255,0.40)';
    this._paintTicks(ctx, p, tickOutR, majLen, minLen,
      { color: majC, width: 2.5 },
      { color: minC, width: 1.2 },
      tickStyle);

    // Tick labels
    const lblR = tickOutR - majLen - faceR * 0.10;
    this._paintLabels(ctx, p, lblR,
      `600 ${faceR * 0.125}px var(--font-mono)`,
      labelColor ?? 'rgba(255,255,255,0.72)', labelStyle);

    // Needle
    const nc = needleColor ?? (hasValue ? '#f0f0f0' : 'rgba(255,255,255,0.25)');
    this._paintNeedle(ctx, cx, cy, needleAng, faceR,
      tickOutR - majLen * 0.4, faceR * 0.20, nc, needleStyle, 2.5);

    // Hub
    const hubR    = faceR * 0.07;
    const hubGrad = ctx.createRadialGradient(cx - hubR * 0.3, cy - hubR * 0.3, 0, cx, cy, hubR);
    hubGrad.addColorStop(0, '#c0c0c0');
    hubGrad.addColorStop(0.5, '#606060');
    hubGrad.addColorStop(1, '#202020');
    ctx.beginPath();
    ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
    ctx.fillStyle = hubGrad;
    ctx.fill();

    // Label + value
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font      = `600 ${faceR * 0.13}px var(--font-mono)`;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(label, cx, cy + faceR * 0.28);
    ctx.font      = `700 ${faceR * 0.32}px var(--font-mono)`;
    ctx.fillStyle = zoneColor;
    ctx.fillText(displayStr, cx, cy + faceR * 0.52);
  }

  // ── Minimal — flat, modern, arc track + colored fill ─────────────────────

  _drawMinimal(ctx, p) {
    const { cx, cy, faceR, min, max, startDeg, sweepDeg,
            zones, label, pct, needleAng, zoneColor, displayStr, hasValue,
            tickStyle, tickColor, labelStyle, labelColor,
            needleStyle, needleColor, faceImage } = p;

    const startRad = startDeg * DEG;
    const endRad   = (startDeg + sweepDeg) * DEG;

    // Face
    ctx.beginPath();
    ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
    ctx.fillStyle = '#0d0f14';
    ctx.fill();
    if (faceImage) this._paintFaceImg(ctx, faceImage, cx, cy, faceR);

    // Ghost track arc
    const trackR = faceR * 0.80;
    const trackW = faceR * 0.065;
    ctx.beginPath(); ctx.arc(cx, cy, trackR, startRad, endRad);
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = trackW; ctx.lineCap = 'butt'; ctx.stroke();

    // Zone tints on track
    for (const z of zones) {
      const a0 = (startDeg + ((z.min - min) / (max - min)) * sweepDeg) * DEG;
      const a1 = (startDeg + ((z.max - min) / (max - min)) * sweepDeg) * DEG;
      ctx.beginPath(); ctx.arc(cx, cy, trackR, a0, a1);
      ctx.strokeStyle = z.color; ctx.lineWidth = trackW; ctx.lineCap = 'butt';
      this._withAlpha(0.267, () => ctx.stroke());
    }

    // Fill arc (value)
    if (hasValue && pct > 0.005) {
      ctx.beginPath();
      ctx.arc(cx, cy, trackR, startRad, startRad + pct * sweepDeg * DEG);
      ctx.strokeStyle = zoneColor; ctx.lineWidth = trackW; ctx.lineCap = 'round';
      ctx.shadowColor = zoneColor; ctx.shadowBlur = 8; ctx.stroke(); ctx.shadowBlur = 0;
    }

    // Ticks
    const tickOutR = faceR * 0.69;
    const majLen   = faceR * 0.085;
    const minLen   = faceR * 0.045;
    const majC     = tickColor ?? 'rgba(255,255,255,0.60)';
    const minC     = tickColor ? tickColor + '55' : 'rgba(255,255,255,0.22)';
    this._paintTicks(ctx, p, tickOutR, majLen, minLen,
      { color: majC, width: 1.5 },
      { color: minC, width: 0.8 },
      tickStyle);

    // Labels
    const lblR = tickOutR - majLen - faceR * 0.085;
    this._paintLabels(ctx, p, lblR,
      `500 ${faceR * 0.10}px var(--font-mono)`,
      labelColor ?? 'rgba(255,255,255,0.62)', labelStyle);

    // Needle
    const nc   = needleColor ?? (hasValue ? zoneColor : 'rgba(255,255,255,0.18)');
    const tipR = faceR * 0.58;
    const tail = faceR * 0.14;
    if (hasValue && !needleColor) { ctx.shadowColor = nc; ctx.shadowBlur = 6; }
    this._paintNeedle(ctx, cx, cy, needleAng, faceR, tipR, tail, nc, needleStyle, 1.8);
    ctx.shadowBlur = 0;

    // Hub dot
    ctx.beginPath();
    ctx.arc(cx, cy, faceR * 0.038, 0, Math.PI * 2);
    ctx.fillStyle = hasValue ? (needleColor ?? zoneColor) : 'rgba(255,255,255,0.25)';
    if (hasValue) { ctx.shadowColor = needleColor ?? zoneColor; ctx.shadowBlur = 8; }
    ctx.fill(); ctx.shadowBlur = 0;

    // Value + label
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font      = `700 ${faceR * 0.30}px var(--font-mono)`;
    ctx.fillStyle = zoneColor;
    ctx.fillText(displayStr, cx, cy + faceR * 0.36);
    ctx.font      = `500 ${faceR * 0.11}px var(--font-mono)`;
    ctx.fillStyle = 'rgba(255,255,255,0.58)';
    ctx.fillText(label, cx, cy + faceR * 0.54);
  }

  // ── Retro — classic analog, bold ticks, red needle ───────────────────────

  _drawRetro(ctx, p) {
    const { cx, cy, outerR, faceR, min, max, startDeg, sweepDeg,
            zones, label, needleAng, zoneColor, displayStr, hasValue,
            tickStyle, tickColor, labelStyle, labelColor,
            needleStyle, needleColor, faceImage } = p;

    // Face
    const faceGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, outerR);
    faceGrad.addColorStop(0, '#1c1e1c');
    faceGrad.addColorStop(1, '#080a08');
    ctx.beginPath(); ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.fillStyle = faceGrad; ctx.fill();
    if (faceImage) this._paintFaceImg(ctx, faceImage, cx, cy, faceR);

    // Outer rim ring
    ctx.beginPath(); ctx.arc(cx, cy, outerR - 1, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 2.5; ctx.stroke();

    // Zone arcs
    const zoneR = faceR * 0.92;
    const zoneW = faceR * 0.042;
    for (const z of zones) {
      const a0 = (startDeg + ((z.min - min) / (max - min)) * sweepDeg) * DEG;
      const a1 = (startDeg + ((z.max - min) / (max - min)) * sweepDeg) * DEG;
      ctx.beginPath(); ctx.arc(cx, cy, zoneR, a0, a1);
      ctx.strokeStyle = z.color; ctx.lineWidth = zoneW; ctx.lineCap = 'butt';
      this._withAlpha(0.867, () => ctx.stroke());
    }

    // Ticks
    const tickOutR = faceR * 0.86;
    const majLen   = faceR * 0.17;
    const minLen   = faceR * 0.085;
    const majC     = tickColor ?? 'rgba(255,255,255,0.95)';
    const minC     = tickColor ? tickColor + '88' : 'rgba(255,255,255,0.48)';
    this._paintTicks(ctx, p, tickOutR, majLen, minLen,
      { color: majC, width: 3, cap: 'square' },
      { color: minC, width: 1.5, cap: 'square' },
      tickStyle);

    // Labels
    const lblR = tickOutR - majLen - faceR * 0.115;
    this._paintLabels(ctx, p, lblR,
      `700 ${faceR * 0.135}px var(--font-mono)`,
      labelColor ?? 'rgba(255,255,255,0.88)', labelStyle);

    // Needle — retro default is red
    const defaultNc = hasValue ? '#e82010' : 'rgba(200,60,60,0.3)';
    const nc        = needleColor ?? defaultNc;
    const needleLen = tickOutR - majLen * 0.5;
    const tailLen   = faceR * 0.22;

    // Drop-shadow pass for line-based styles
    if (!needleStyle || needleStyle === 'classic' || needleStyle === 'thin') {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(needleAng);
      ctx.beginPath();
      ctx.moveTo(-tailLen + 2, 2);
      ctx.lineTo(needleLen + 2, 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.stroke();
      ctx.restore();
    }
    this._paintNeedle(ctx, cx, cy, needleAng, faceR, needleLen, tailLen, nc, needleStyle, 3);

    // Hub — chrome ring + black fill + color pip
    const hubR = faceR * 0.065;
    ctx.beginPath(); ctx.arc(cx, cy, hubR + 2.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(210,210,210,0.85)'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
    ctx.fillStyle = '#090909'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, hubR * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = nc; ctx.fill();

    // Value box + label
    const boxW = faceR * 0.54, boxH = faceR * 0.22;
    const boxY = cy + faceR * 0.40;
    ctx.beginPath();
    ctx.roundRect(cx - boxW / 2, boxY - boxH / 2, boxW, boxH, 4);
    ctx.fillStyle = 'rgba(0,0,0,0.60)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1; ctx.stroke();

    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font      = `700 ${faceR * 0.22}px var(--font-mono)`;
    ctx.fillStyle = hasValue ? '#ffffff' : 'rgba(255,255,255,0.22)';
    ctx.fillText(displayStr, cx, boxY);

    ctx.font      = `600 ${faceR * 0.12}px var(--font-mono)`;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(label, cx, cy + faceR * 0.20);
  }
}
