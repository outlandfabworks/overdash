/**
 * Settings sections shared by several widgets. A "section" is
 * { title, fields: [field, ...] }; see js/widgets/README.md for field types.
 */
export const FONT_OPTIONS = [
  ['rajdhani', 'Rajdhani'], ['arial', 'Arial'], ['impact', 'Impact'], ['mono', 'Monospace'],
];

export const rangeSection = () => ({
  title: 'Range',
  fields: [
    { type: 'number', key: 'min', label: 'Min', step: 'any',
      hint: 'The lowest value on the scale.' },
    { type: 'number', key: 'max', label: 'Max', step: 'any',
      hint: 'The highest value on the scale. Anything above it pegs at the end.' },
  ],
});

export const zonesSection = () => ({
  title: 'Color Zones',
  fields: [{ type: 'zones', key: 'zones' }],
});

/** Appended to every widget's settings by the properties panel. */
export const backgroundSection = () => {
  const hasImage = (cfg, def) => !!def.background?.image;
  return {
    title: 'Background',
    fields: [
      { type: 'image', key: 'background.image', target: 'def', label: 'Image', rerender: true },
      { type: 'select', key: 'background.fit', target: 'def', label: 'Fit', default: 'cover', when: hasImage,
        options: [['cover', 'Fill'], ['contain', 'Fit inside'], ['stretch', 'Stretch']] },
      { type: 'number', key: 'background.opacity', target: 'def', label: 'Opacity %', default: 100,
        min: 0, max: 100, step: 5, round: true, when: hasImage },
      { type: 'color_auto', key: 'background.color', target: 'def', label: 'Fill', fallback: '#000000',
        hint: 'A solid color behind the widget. Auto means none.' },
    ],
  };
};
