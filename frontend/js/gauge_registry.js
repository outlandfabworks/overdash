/**
 * Widget registry.
 *
 * A widget is one definition object (see js/widgets/README.md). Registering it
 * makes it drawable (LayoutManager), addable (editor palette) and editable
 * (properties panel, generated from its `settings`). Nothing else needs to
 * know a widget's type name.
 *
 * `register(type, cls)` is kept for older code that registers a bare class.
 */
import { makeFunctionGauge } from './gauges/function_gauge.js';

const _classes = new Map();
const _widgets = new Map();

export const GaugeRegistry = {
  /** Register a full widget definition. */
  registerWidget(widget) {
    // A widget supplies either a gauge class or a plain draw() function.
    const gauge = widget?.gauge ?? (typeof widget?.draw === 'function' ? makeFunctionGauge(widget) : null);
    if (!widget?.type || !gauge) {
      throw new Error('Widget needs a type and either a gauge class or a draw function');
    }
    _widgets.set(widget.type, widget);
    _classes.set(widget.type, gauge);
  },

  /** Remove a widget (used when a custom widget file is deleted). */
  unregister(type) {
    _widgets.delete(type);
    _classes.delete(type);
  },

  /** Register a bare gauge class with no editor metadata. */
  register(type, cls) {
    _classes.set(type, cls);
  },

  create(type, canvas, config) {
    const cls = _classes.get(type);
    if (!cls) throw new Error(`Unknown gauge type: ${type}`);
    return new cls(canvas, config);
  },

  /** The widget definition for a type, or undefined for a bare class. */
  get(type) { return _widgets.get(type); },

  /** All widget definitions, in registration order. */
  list() { return [..._widgets.values()]; },
};
