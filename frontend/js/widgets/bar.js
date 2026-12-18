import { BarGauge } from '../gauges/bar.js';
import { rangeSection, zonesSection, FONT_OPTIONS } from './common.js';

export default {
  type: 'bar',
  name: 'Bar',
  icon: '▮',
  preview: '<svg viewBox="0 0 72 64" aria-hidden="true"><rect x="9" y="26" width="7" height="18" rx="1" fill="#a98bff"/><rect x="19" y="26" width="7" height="18" rx="1" fill="#a98bff"/><rect x="29" y="26" width="7" height="18" rx="1" fill="#a98bff"/><rect x="39" y="26" width="7" height="18" rx="1" fill="#a98bff"/><rect x="49" y="26" width="7" height="18" rx="1" fill="#2f353c"/><rect x="59" y="26" width="7" height="18" rx="1" fill="#2f353c"/></svg>',
  description: 'Filled bar with color zones. Vertical or horizontal.',
  addable: true,
  placement: 'grid',
  defaultSize: { colspan: 2, rowspan: 2 },
  gauge: BarGauge,

  defaults: (T) => ({
    signal: 'engine_rpm',
    config: {
      label: 'Value', unit: '', min: 0, max: 100,
      orientation: 'vertical',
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
    { title: 'Bar Options', fields: [
      { type: 'select', key: 'orientation', label: 'Orientation', default: 'vertical',
        options: [['vertical', 'Vertical'], ['horizontal', 'Horizontal']] },
      { type: 'unit' },
      { type: 'select', key: 'font_family', label: 'Font', default: 'rajdhani', options: FONT_OPTIONS },
    ]},
  ],
};
