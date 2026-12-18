import { GaugeRegistry } from '../js/gauge_registry.js';
import { Theme } from '../js/theme.js';
import { onPage, getPages } from '../js/pages.js';

/**
 * GaugePalette — left-side panel for adding new widgets.
 * The list of widgets, their icons, default settings and default size all come
 * from the widget registry. Clicking one finds the first free grid cell (or
 * floats it, for widgets that place freely) and calls onAdd with the new def.
 */
export class GaugePalette {
  /**
   * @param {function} onAdd    (gaugeDef) → called after the new widget is added
   * @param {function} getPage  () → id of the page being edited
   */
  constructor(onAdd, getPage) {
    this._onAdd   = onAdd;
    this._getPage = getPage;
    this._panel  = this._buildPanel();
    document.body.appendChild(this._panel);
  }

  show() { this._panel.style.display = 'flex'; }

  /** Rebuild the parts list (after a custom widget was added or removed). */
  refresh() {
    const old = this._panel;
    const visible = old.style.display !== 'none';
    this._panel = this._buildPanel();
    old.replaceWith(this._panel);
    if (visible) this.show();
  }
  hide() { this._panel.style.display = 'none'; }

  setLayout(layout) { this._layout = layout; }

  // ── private ──────────────────────────────────────────────────

  _buildPanel() {
    const el = document.createElement('div');
    el.id = 'edit-palette';
    el.style.display = 'none';

    const title = document.createElement('div');
    title.className = 'palette-title';
    title.textContent = 'Parts';
    el.appendChild(title);

    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'palette-search';
    search.placeholder = 'Search parts';
    search.setAttribute('aria-label', 'Search parts');
    el.appendChild(search);

    const grid = document.createElement('div');
    grid.className = 'palette-grid';
    const cards = [];
    for (const widget of GaugeRegistry.list().filter(w => w.addable)) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'palette-item' + (widget.custom ? ' custom' : '');
      card.innerHTML = `<span class="palette-art">${widget.preview ?? `<span style="font-size:26px">${widget.icon ?? '◻'}</span>`}</span><span></span>`;
      card.lastChild.textContent = widget.name;
      card.title = widget.description ?? `Add ${widget.name}`;
      card.addEventListener('click', () => this._add(widget));
      card._haystack = `${widget.name} ${widget.description ?? ''} ${widget.type}`.toLowerCase();
      cards.push(card);
      grid.appendChild(card);
    }
    search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      for (const c of cards) c.style.display = !q || c._haystack.includes(q) ? '' : 'none';
    });
    el.appendChild(grid);

    const note = document.createElement('div');
    note.className = 'palette-note';
    note.textContent = 'Tap a part to add it. Drag it on the page to move it.';
    el.appendChild(note);

    return el;
  }

  _add(widget) {
    if (!this._layout) return;
    const d    = widget.defaults(Theme.get());
    const size = widget.defaultSize ?? { colspan: 2, rowspan: 2 };
    const page = this._getPage?.() ?? getPages(this._layout)[0].id;
    const def  = {
      id:   `gauge_${Date.now()}`,
      type: widget.type,
      ...(d.signal !== undefined ? { signal: d.signal } : {}),
      config: structuredClone(d.config ?? {}),
    };
    if (this._layout.pages?.length) def.page = page;

    if (widget.placement === 'float') {
      def.pos = { x: size.x ?? 42, y: size.y ?? 4, w: size.w ?? 8, h: size.h ?? 10 };
    } else {
      const cell = this._findFreeCell(size.colspan ?? 2, size.rowspan ?? 2, page) ?? { col: 0, row: 0 };
      def.grid = { col: cell.col, row: cell.row, colspan: size.colspan ?? 2, rowspan: size.rowspan ?? 2 };
    }

    this._layout.gauges.push(def);
    this._onAdd(def);
  }

  _findFreeCell(colspan, rowspan, page) {
    const { columns, rows } = this._layout.grid;
    for (let r = 0; r <= rows - rowspan; r++) {
      for (let c = 0; c <= columns - colspan; c++) {
        const blocked = this._layout.gauges.some(g => {
          const gc = g.grid;
          if (!gc) return false;          // free-floating widgets don't occupy cells
          if (!onPage(g, this._layout, page)) return false;   // other pages don't block
          return c < gc.col + (gc.colspan || 1) &&
                 c + colspan > gc.col &&
                 r < gc.row + (gc.rowspan || 1) &&
                 r + rowspan > gc.row;
        });
        if (!blocked) return { col: c, row: r };
      }
    }
    return null;
  }
}
