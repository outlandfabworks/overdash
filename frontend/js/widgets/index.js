/**
 * Built-in widgets. To add a widget: create js/widgets/<name>.js (copy a small
 * one such as numeric.js), import it here and add it to BUILTIN. The palette,
 * the properties panel and the renderer pick it up from the registry.
 */
import { GaugeRegistry } from '../gauge_registry.js';
import circular  from './circular.js';
import bar       from './bar.js';
import numeric   from './numeric.js';
import lights    from './lights.js';
import indicator from './indicator.js';

const BUILTIN = [circular, bar, numeric, indicator, lights];

export function registerBuiltinWidgets() {
  for (const w of BUILTIN) GaugeRegistry.registerWidget(w);
}
