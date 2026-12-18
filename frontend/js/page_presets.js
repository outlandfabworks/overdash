/**
 * Starter pages. Each preset builds widget definitions for a 12 x 8 grid and
 * scales them to the layout's actual grid. Signal names are the common ones;
 * point any widget at a different signal in the properties panel.
 */
let _n = 0;
const uid = (type) => `${type}_${Date.now().toString(36)}${(_n++).toString(36)}`;

function scaler(layout) {
  const sx = layout.grid.columns / 12, sy = layout.grid.rows / 8;
  return (col, row, cs, rs) => ({
    col:     Math.min(layout.grid.columns - 1, Math.round(col * sx)),
    row:     Math.min(layout.grid.rows - 1, Math.round(row * sy)),
    colspan: Math.max(1, Math.round(cs * sx)),
    rowspan: Math.max(1, Math.round(rs * sy)),
  });
}

const zones = (T, spans) => spans.map(([min, max, key]) => ({ min, max, color: T[key] }));

const dial = (g, page, id, signal, label, cfg) => ({
  id: uid('dial'), type: 'circular', signal, page, grid: g(...id),
  config: { label, start_angle: 135, sweep_angle: 270, major_ticks: 5, minor_ticks: 5, ...cfg },
});
const bar = (g, page, pos, signal, label, cfg) => ({
  id: uid('bar'), type: 'bar', signal, page, grid: g(...pos), config: { label, ...cfg },
});
const readout = (g, page, pos, signal, label, cfg = {}) => ({
  id: uid('num'), type: 'numeric', signal, page, grid: g(...pos), config: { label, ...cfg },
});

export const PAGE_PRESETS = [
  { id: 'blank', name: 'Blank', description: 'An empty page.', build: () => [] },

  { id: 'drive', name: 'Drive', description: 'Tach, speedo, gear and key readouts.',
    build(T, page, layout) {
      const g = scaler(layout);
      return [
        dial(g, page, [0, 0, 4, 8], 'engine_rpm', 'RPM x1000', {
          min: 0, max: 5, unit_conversion: 0.001, decimals: 1,
          zones: zones(T, [[0, 3.5, 'ok'], [3.5, 4.5, 'warn'], [4.5, 5, 'crit']]) }),
        dial(g, page, [8, 0, 4, 8], 'vehicle_speed', 'MPH', {
          min: 0, max: 120, major_ticks: 6, minor_ticks: 4, unit_conversion: 0.621371,
          zones: zones(T, [[0, 80, 'ok'], [80, 100, 'warn'], [100, 120, 'crit']]) }),
        readout(g, page, [4, 0, 4, 2], 'trans_current_gear_label', 'GEAR'),
        readout(g, page, [4, 2, 4, 2], 'coolant_temp', 'COOLANT', { unit: '°C' }),
        readout(g, page, [4, 4, 4, 2], 'intake_map', 'MAP', { unit: 'kPa' }),
        readout(g, page, [4, 6, 4, 2], 'battery_voltage', 'BATTERY', { unit: 'V', decimals: 1 }),
      ];
    } },

  { id: 'engine', name: 'Engine', description: 'Coolant, oil, boost, battery and fuel.',
    build(T, page, layout) {
      const g = scaler(layout);
      return [
        dial(g, page, [0, 0, 4, 5], 'coolant_temp', 'COOLANT °C', {
          min: 40, max: 120, major_ticks: 4, minor_ticks: 4,
          zones: zones(T, [[40, 100, 'ok'], [100, 110, 'warn'], [110, 120, 'crit']]) }),
        dial(g, page, [4, 0, 4, 5], 'oil_pressure', 'OIL kPa', {
          min: 0, max: 700, major_ticks: 7, minor_ticks: 2,
          zones: zones(T, [[0, 100, 'crit'], [100, 200, 'warn'], [200, 700, 'ok']]) }),
        dial(g, page, [8, 0, 4, 5], 'intake_map', 'BOOST kPa', {
          min: 0, max: 250, major_ticks: 5, minor_ticks: 5,
          zones: zones(T, [[0, 200, 'ok'], [200, 230, 'warn'], [230, 250, 'crit']]) }),
        readout(g, page, [0, 5, 3, 3], 'battery_voltage', 'BATTERY', { unit: 'V', decimals: 1 }),
        bar(g, page, [3, 5, 6, 3], 'fuel_level', 'FUEL', {
          min: 0, max: 100, unit: '%', orientation: 'horizontal',
          zones: zones(T, [[0, 15, 'crit'], [15, 30, 'warn'], [30, 100, 'ok']]) }),
        readout(g, page, [9, 5, 3, 3], 'engine_rpm', 'RPM'),
      ];
    } },

  { id: 'trans', name: 'Transmission', description: 'Gear, mode, temperature and lockup.',
    build(T, page, layout) {
      const g = scaler(layout);
      return [
        readout(g, page, [0, 0, 6, 5], 'trans_current_gear_label', 'GEAR', { font_size_ratio: 0.6 }),
        readout(g, page, [6, 0, 6, 5], 'trans_shift_mode_label', 'MODE', { font_size_ratio: 0.6 }),
        bar(g, page, [0, 5, 8, 3], 'trans_temp', 'TRANS TEMP', {
          min: 20, max: 150, unit: '°C', orientation: 'horizontal',
          zones: zones(T, [[20, 110, 'ok'], [110, 130, 'warn'], [130, 150, 'crit']]) }),
        readout(g, page, [8, 5, 4, 3], 'trans_tcc_lockup', 'LOCKUP', {
          value_map: { 0: 'OPEN', 1: 'LOCKED' } }),
      ];
    } },
];
