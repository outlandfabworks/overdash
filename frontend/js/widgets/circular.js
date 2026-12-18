import { CircularGauge } from '../gauges/circular.js';
import { rangeSection, zonesSection, FONT_OPTIONS } from './common.js';

export default {
  type: 'circular',
  name: 'Dial',
  icon: '◎',
  preview: '<svg viewBox="0 0 72 64" aria-hidden="true"><path d="M14 50a24 24 0 1 1 44 0" fill="none" stroke="#9aa1a9" stroke-width="2.5" stroke-linecap="round"/><path d="M14 50a24 24 0 0 1 6-18" fill="none" stroke="#a98bff" stroke-width="4" stroke-linecap="round"/><path d="M36 46l10-15" stroke="#e9ecef" stroke-width="2.5" stroke-linecap="round"/><circle cx="36" cy="46" r="3" fill="#e9ecef"/></svg>',
  description: 'Round gauge with a scale, color zones and a needle or marker.',
  addable: true,
  placement: 'grid',
  defaultSize: { colspan: 2, rowspan: 2 },
  gauge: CircularGauge,

  defaults: (T) => ({
    signal: 'engine_rpm',
    config: {
      label: 'RPM', unit: '', min: 0, max: 100,
      start_angle: 135, sweep_angle: 270,
      major_ticks: 5, minor_ticks: 5,
      zones: [
        { min: 0,  max: 70,  color: T.ok },
        { min: 70, max: 90,  color: T.warn },
        { min: 90, max: 100, color: T.crit },
      ],
    },
  }),

  settings: [
    rangeSection(),
    zonesSection(),
    { title: 'Dial Shape', fields: [
      { type: 'select', key: 'style', label: 'Style', emptyIsUnset: true, ui: 'tiles',
        options: [['', 'Theme'], ['instrument', 'Instrument'], ['oem', 'OEM'], ['minimal', 'Minimal'], ['retro', 'Retro']],
        hint: 'Overall look of this dial. "Theme" follows the active theme.' },
      { type: 'unit' },
      { type: 'number', key: 'decimals', label: 'Decimals', default: 0, min: 0, step: 1, round: true,
        hint: 'Decimal places in the center readout. Use 1 for scales like 0 to 5 (x1000).' },
      { type: 'number', key: 'start_angle', label: 'Start°', default: 135, min: 0, max: 360, step: 1,
        hint: "Where the scale begins, in degrees. 0° is 3 o'clock, 90° is 6 o'clock. 135° starts at bottom-left like a car speedo." },
      { type: 'number', key: 'sweep_angle', label: 'Sweep°', default: 270, min: 10, max: 360, step: 1,
        hint: 'How far the arc spans, in degrees. 270° is three quarters of a circle.' },
    ]},
    { title: 'Face Image', fields: [{ type: 'image', key: 'face_image' }] },
    { title: 'Tick Marks', fields: [
      { type: 'select', key: 'tick_style', label: 'Style', default: 'lines',
        options: [['lines', 'Lines'], ['dots', 'Dots'], ['major_only', 'Major only'], ['none', 'None']],
        hint: 'Lines: classic marks. Dots: round pips. Major only: skip the minor subdivisions. None: hide all ticks.' },
      { type: 'color_auto', key: 'tick_color', label: 'Color', fallback: '#e0e0e0',
        hint: 'Custom tick color. "Auto" uses the theme.' },
    ]},
    { title: 'Numbers', fields: [
      { type: 'select', key: 'label_style', label: 'Style', default: 'standard',
        options: [['standard', 'All'], ['ends_only', 'Min & max only'], ['none', 'None']],
        hint: '"All" prints every major interval. "Min & max only" keeps it clean.' },
      { type: 'color_auto', key: 'label_color', label: 'Color', fallback: '#e0e0e0',
        hint: 'Custom color for the numbers. "Auto" uses the theme.' },
    ]},
    { title: 'Needle', fields: [
      { type: 'select', key: 'needle_style', label: 'Style', default: 'classic',
        options: [['classic', 'Classic (line)'], ['thin', 'Thin (fine line)'], ['arrow', 'Arrow'], ['blade', 'Blade (tapered)']],
        hint: 'Only drawn by themes and styles that use a needle.' },
      { type: 'color_auto', key: 'needle_color', label: 'Color', fallback: '#f0f0f0',
        hint: 'Custom needle color. "Auto" uses the theme.' },
    ]},
  ],
};
