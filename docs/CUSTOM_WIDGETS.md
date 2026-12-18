# Custom widgets

Overdash can load widgets you write yourself or import from someone else. A
custom widget is one JavaScript file. It shows up in the editor's parts bin
next to Dial, Bar and Readout, with its own settings panel.

## Safety

A custom widget is code. It runs inside the dashboard with the same access as
the dashboard itself. Only add widgets you wrote or trust. Only the Pi's own
touchscreen can add or remove them; other devices on the network cannot.

## Add one

- **In the editor:** More, Add custom widget, choose the `.js` file. Confirm
  the warning. It appears in the parts bin straight away.
- **By file:** copy the file into `configs/widgets/` on the Pi and reload the
  dashboard.

Remove one with More, Custom widgets. A try-it example is in
`docs/examples/shift_lights.js`.

## Smallest possible widget

```js
export default {
  type: 'big_number',            // lowercase letters, digits, underscores
  name: 'Big number',            // shown in the parts bin
  defaults: () => ({ signal: 'coolant_temp', config: { decimals: 0 } }),
  draw({ ctx, w, h, value, theme, format }) {
    ctx.fillStyle = theme.fg;
    ctx.font = `700 ${h * 0.6}px ${theme.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(format(value), w / 2, h / 2);
  },
};
```

## The definition

| Key | Meaning |
| --- | --- |
| `type` | Unique id stored in layouts. Cannot match a built-in widget. |
| `name` | Name in the parts bin. |
| `draw(g)` | Paints the widget. See below. |
| `defaults(theme)` | Returns `{ signal, config }` for a newly added widget. |
| `settings` | Sections of fields that become the inspector panel. |
| `description` | Tooltip in the parts bin. |
| `preview` | Optional 72 x 64 SVG string for the parts bin tile. |
| `placement` | `'grid'` (default) or `'float'` (percent position, like indicators). |
| `defaultSize` | `{ colspan, rowspan }`, or `{ x, y, w, h }` in percent for `'float'`. |
| `animated` | `true` to repaint about 30 times a second (flashing, sweeping). |
| `signals(cfg, def)` | Optional. Returns several signal names. Set `multiSignal: true` to get them in `g.values`. |

Every widget also gets a Background section (image, fit, opacity, fill) from
the editor. You do not need to add it.

## What `draw(g)` receives

| Field | Meaning |
| --- | --- |
| `ctx` | The canvas 2D context. Cleared before each call. |
| `w`, `h` | Canvas size in pixels. |
| `value` | The signal value, already multiplied by `cfg.unit_conversion`. `null` before data arrives. |
| `raw` | The signal value before conversion. |
| `pct` | `value` as 0 to 1 between `cfg.min` and `cfg.max`. |
| `cfg` | This widget's settings, merged with your defaults. |
| `theme` | Colors: `bg panel line fg fgDim accent ok warn crit track tickMajor tickMinor label needle`, plus `font`. Use these so the widget follows the active theme. |
| `values` | Every signal, when `multiSignal` is set. |
| `t` | Time in milliseconds, for animation. |
| `zoneColor(v?)` | Color for `v` from `cfg.zones`, else the accent. |
| `format(v?, decimals?)` | Number to text, `--` when there is no value. |

If `draw` throws, the widget shows WIDGET ERROR and the rest of the dash keeps
running. Details are in the browser console.

## Settings fields

Each field has `type`, `key` (a property of `cfg`), `label`, optional `default`
and `hint`.

| `type` | Control | Options |
| --- | --- | --- |
| `text` | text box | |
| `number` | number box | `min`, `max`, `step`, `round` |
| `select` | dropdown | `options: [[value, label]]` |
| `color`, `color_auto` | color picker (auto = unset) | `fallback` |
| `bool` | two-way dropdown | `labels: [on, off]` |
| `signal` | signal search with live values | |
| `unit` | unit dropdown that rescales range and zones | |
| `zones` | draggable color zones | |
| `thresholds` | list of max and color | |
| `image` | image upload | |

A field can hide itself with `when: (cfg) => boolean` and rebuild the panel
with `rerender: true`.

## Writing a class instead

If you need more control, export `gauge` (a class extending `BaseGauge`)
instead of `draw`. Class-based widgets can import from
`/js/gauges/base.js` and `/js/theme.js`. Copy `js/widgets/numeric.js` as a
starting point.

## When a file is rejected

The editor reports the reason and leaves everything as it was. Common ones:
the `type` is not lowercase letters, digits and underscores; `name` is
missing; there is no `draw` function; a settings field uses an unknown `type`.
