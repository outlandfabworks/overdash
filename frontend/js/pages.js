/**
 * Pages: several screens in one layout.
 *
 * Layout shape:
 *   pages:  [{ id, name }, ...]        optional; no list means one implicit page
 *   gauges: [{ ..., page: <id|'*'> }]  'page' is optional; missing means the
 *                                      first page, '*' means shown on every page
 *
 * Old single-screen layouts need no changes.
 */
export const ALL_PAGES = '*';

const DEFAULT_PAGE = { id: 'main', name: 'Main' };

export function getPages(layout) {
  return layout.pages?.length ? layout.pages : [DEFAULT_PAGE];
}

export function pageIdOf(def, layout) {
  return def.page ?? getPages(layout)[0].id;
}

/** True when the widget is drawn on the given page. */
export function onPage(def, layout, pageId) {
  return def.page === ALL_PAGES || pageIdOf(def, layout) === pageId;
}

/** Make the page list explicit and give every widget an explicit page, so
 *  reordering or deleting pages can never move widgets to another page. */
export function stampPages(layout) {
  if (!layout.pages?.length) layout.pages = [{ ...DEFAULT_PAGE }];
  const first = layout.pages[0].id;
  for (const g of layout.gauges) if (!g.page) g.page = first;
  return layout.pages;
}

export function newPageId(layout, name) {
  const base = (name || 'page').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'page';
  const taken = new Set(getPages(layout).map(p => p.id));
  let id = base, n = 2;
  while (taken.has(id)) id = `${base}_${n++}`;
  return id;
}
