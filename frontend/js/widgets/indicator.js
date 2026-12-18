import { IndicatorGauge } from '../gauges/indicator.js';

const ICONS = [
  ['left_turn', 'Left Turn'],    ['right_turn', 'Right Turn'],
  ['high_beam', 'High Beam'],    ['low_beam', 'Low Beam'],
  ['mil', 'Check Engine'],       ['oil', 'Oil Pressure'],
  ['coolant', 'Coolant Temp'],   ['abs', 'ABS'],
  ['battery', 'Battery'],        ['glow', 'Glow Plug'],
  ['reverse', 'Reverse'],        ['boost_warn', 'Boost Warning'],
  ['body', 'Body DTC'],          ['network', 'Network DTC'],
  ['trans', 'Transmission'],
];

export default {
  type: 'indicator',
  name: 'Indicator',
  icon: '⚠',
  preview: '<svg viewBox="0 0 72 64" aria-hidden="true"><circle cx="36" cy="32" r="14" fill="none" stroke="#a98bff" stroke-width="3"/><path d="M36 24v10M36 39v2" stroke="#a98bff" stroke-width="3" stroke-linecap="round"/></svg>',
  description: 'One warning light that glows when its signal is active.',
  addable: true,
  placement: 'float',
  defaultSize: { w: 8, h: 10, x: 42, y: 4 },
  usesSignal: false,          // reads config.signal, not the top-level signal
  gauge: IndicatorGauge,

  defaults: (T) => ({
    config: { id: 'left_turn', label: 'Left Turn', signal: 'left_turn', color: T.warn },
  }),

  settings: [
    { title: 'Indicator', fields: [
      { type: 'select', key: 'id', label: 'Icon', default: 'mil', options: ICONS,
        hint: 'The warning symbol to display.' },
      { type: 'signal', key: 'signal', label: 'Signal', alsoDef: true,
        hint: 'The signal to watch. The indicator lights when it meets the trigger.' },
      { type: 'color', key: 'color', label: 'Color', default: '#ffa726',
        hint: 'Color when active. Red for critical, amber for caution, green for status.' },
      { type: 'select', key: 'trigger', label: 'Trigger', default: 'truthy', emptyIs: 'truthy', rerender: true,
        options: [['truthy', 'Non-zero'], ['above', 'Above threshold'], ['below', 'Below threshold']],
        hint: '"Non-zero" lights on any active signal. Above or below uses a number you set.' },
      { type: 'number', key: 'threshold', label: 'Threshold', default: 0, step: 1,
        when: (cfg) => cfg.trigger === 'above' || cfg.trigger === 'below',
        hint: 'The value the signal must cross, for example 10 for "below 10V".' },
      { type: 'summary', html: (cfg) => {
          const sig = cfg.signal || '?', thr = cfg.threshold ?? 0;
          if (cfg.trigger === 'above') return `Lights up when <b>${sig}</b> &gt; <b>${thr}</b>`;
          if (cfg.trigger === 'below') return `Lights up when <b>${sig}</b> &lt; <b>${thr}</b>`;
          return `Lights up when <b>${sig}</b> is active (non-zero)`;
      }},
    ]},
  ],
};
