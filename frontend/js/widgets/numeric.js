import { NumericGauge } from '../gauges/numeric.js';
import { FONT_OPTIONS } from './common.js';

export default {
  type: 'numeric',
  name: 'Readout',
  icon: '#',
  preview: '<svg viewBox="0 0 72 64" aria-hidden="true"><text x="36" y="46" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="34" fill="#e9ecef">14.4</text></svg>',
  description: 'A number with a label. Can change color at thresholds.',
  addable: true,
  placement: 'grid',
  defaultSize: { colspan: 2, rowspan: 2 },
  gauge: NumericGauge,

  defaults: () => ({
    signal: 'engine_rpm',
    config: { label: 'Value', unit: '', decimals: 0, font_size_ratio: 0.4 },
  }),

  settings: [
    { title: 'Readout Options', fields: [
      { type: 'unit' },
      { type: 'select', key: 'font_family', label: 'Font', default: 'rajdhani', options: FONT_OPTIONS },
      { type: 'number', key: 'decimals', label: 'Decimals', default: 0, min: 0, step: 1, round: true,
        hint: 'How many decimal places to show. 1 gives 14.4.' },
      { type: 'number', key: 'font_size_ratio', label: 'Size', default: 0.4, step: 0.05,
        hint: 'Font size relative to the box height. 0.4 is 40%.' },
      { type: 'color_auto', key: 'color', label: 'Color', fallback: '#e0e0e0',
        hint: 'Number color. "Auto" uses the theme text color.' },
      { type: 'bool', key: 'panel_bg', label: 'BG Box', default: true, labels: ['Show', 'Hide'],
        hint: 'Show or hide the panel behind the number.' },
      { type: 'thresholds', key: 'thresholds' },
    ]},
  ],
};
