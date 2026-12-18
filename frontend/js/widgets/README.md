# Widgets

A widget is one definition object. Registering it makes it drawable, addable
from the editor palette and editable in the properties panel, with no other
code changes.

## Add a widget

1. Write the drawing class in `js/gauges/` (extend `BaseGauge`, implement
   `draw(value)`; read colors from `Theme.get()`).
2. Copy a small definition such as `numeric.js` to `js/widgets/<name>.js`.
3. Import it in `js/widgets/index.js` and add it to `BUILTIN`.

## Definition

```js
export default {
  type: 'numeric',            // stored in layout JSON as "type"
  name: 'Readout',            // shown in the palette and Type list
  icon: '#',
  preview: '<svg viewBox="0 0 72 64">…</svg>',  // 72 x 64 art for the parts bin
  description: 'One line for the palette tooltip.',
  addable: true,              // false = not in the palette (e.g. lights)
  placement: 'grid',          // 'grid' or 'float' (percent position)
  defaultSize: { colspan: 2, rowspan: 2 },   // float: { x, y, w, h } in %
  usesSignal: true,           // false if the widget reads config.signal itself
  gauge: NumericGauge,        // the class
  defaults: (theme) => ({ signal: 'engine_rpm', config: { ... } }),
  settings: [ { title, fields: [ field, ... ] } ],
};
```

`defaults` receives the active theme tokens, so new widgets start with theme
colors. `settings` becomes the properties panel.

## Field types

Every field has `type`, and most have `key` (a property of `config`),
`label`, `default` and `hint` (tooltip). Extra options in brackets.

| type | control | options |
| --- | --- | --- |
| `text` | text box | |
| `number` | number box | `min`, `max`, `step`, `round` |
| `select` | dropdown | `options: [[value, label]]`, `emptyIsUnset`, `emptyIs` |
| `color` | color picker | |
| `color_auto` | picker with an Auto checkbox (unset = theme) | `fallback` |
| `bool` | two-way dropdown, stores true/false | `labels: [on, off]` |
| `signal` | searchable signal box | `alsoDef` (also set `def.key`) |
| `unit` | unit dropdown that rescales range and zones | |
| `zones` | editable min/max/color rows | |
| `thresholds` | editable max/color rows | |
| `image` | upload button, stores an asset URL | |
| `summary` | read-only line, `html(config)` | |

Any field can set `when: (config, def) => boolean` to show only sometimes, and
`rerender: true` to rebuild the panel after it changes.

## In the editor

The properties panel is generated from `settings`. Sections are numbered in
the order you list them. A `signal` field shows a searchable list with each
signal's live value and a sparkline. A `zones` field shows a bar with
draggable boundaries above the exact values. A `select` with `ui: 'tiles'`
shows picture tiles (used for dial styles).
