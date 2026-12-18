import { LightsGauge } from '../gauges/lights.js';

export default {
  type: 'lights',
  name: 'Warning lights',
  icon: '⚠',
  preview: '<svg viewBox="0 0 72 64" aria-hidden="true"><circle cx="14" cy="32" r="7" fill="none" stroke="#9aa1a9" stroke-width="2"/><circle cx="36" cy="32" r="7" fill="#a98bff"/><circle cx="58" cy="32" r="7" fill="none" stroke="#9aa1a9" stroke-width="2"/></svg>',
  description: 'Strip of warning lights. Tap an active light to see its codes.',
  addable: false,            // edited in the layout file for now
  placement: 'grid',
  defaultSize: { colspan: 12, rowspan: 1 },
  gauge: LightsGauge,
  multiSignal: true,
  defaults: () => ({ config: { lights: [] } }),
  settings: [],
};
