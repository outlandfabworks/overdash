/**
 * Editor — top-level controller for the no-code visual editor.
 * Activated by the floating pencil button; coordinates the toolbar,
 * gauge palette, drag-grid, and properties panel.
 */
import { DragGrid }       from './drag_grid.js';
import { PropertiesPanel } from './properties.js';
import { GaugePalette }    from './palette.js';
import { Theme }           from '../js/theme.js';
import { authFetch }       from '../js/auth.js';
import { getPages, stampPages, newPageId, onPage, ALL_PAGES } from '../js/pages.js';
import { PAGE_PRESETS }    from '../js/page_presets.js';
import { SignalHistory }   from './signal_picker.js';
import { runSetupCheck }   from './setup_check.js';
import { registerUserModule, loadedUserWidgets, forgetUserWidget } from '../js/user_widgets.js';
import { GaugeRegistry }   from '../js/gauge_registry.js';

// Above this, edit mode won't open — dragging/resizing/deleting gauges on a
// touchscreen is not something to do while actually driving.
const MOVING_THRESHOLD_KMH = 3;

export class Editor {
  /**
   * @param {object}        layout        — layout config object (mutated in-place)
   * @param {LayoutManager} manager       — dash layout manager
   * @param {string}        layoutName    — e.g. "tdi_discovery" (used for save URL)
   * @param {string}        apiBase       — e.g. "http://127.0.0.1:8080"
   */
  constructor(layout, manager, layoutName, apiBase) {
    this._layout     = layout;
    this._manager    = manager;
    this._layoutName = layoutName;
    this._apiBase    = apiBase;
    this._active     = false;
    this._selected   = null;

    this._props   = new PropertiesPanel(
      (def) => this._onGaugeChange(def),
      (id)  => this._onGaugeDelete(id),
    );

    this._palette = new GaugePalette((def) => this._onGaugeAdd(def), () => this._manager.page);
    this._palette.setLayout(layout);

    this._dragGrid = new DragGrid(
      document.getElementById('dash-root'),
      layout,
      (l, silent) => this._onLayoutUpdate(l, silent),
      (id) => this._onGaugeSelect(id),
      (id) => this._onGaugeDelete(id),
      (id) => this._onGaugeDuplicate(id),
      () => this._manager.page,
    );
    this._props.pageInfo = () => ({ pages: getPages(this._layout), current: this._manager.page });
    this._history = new SignalHistory((n) => this._manager.getSignalValue(n));
    this._props.signalHistory = this._history;
    try { this._locked = localStorage.getItem('overdash_editor_locked') === '1'; } catch { this._locked = false; }
    this._dirty = false;

    this._dragGrid.onInfo = (def, col, row, cs, rs) => this._updateCaption({ def, col, row, cs, rs });
    this._toggleBtn = this._buildToggleButton();
    document.body.appendChild(this._toggleBtn);
  }

  toggle() {
    this._active ? this.deactivate() : this.activate();
  }

  /** True if we have positive confirmation the vehicle is moving. An
   * unknown speed (signal never received — no speed source configured,
   * first boot, a static/bench install with no vehicle at all) does NOT
   * block: the interlock is meant to catch a confirmed-unsafe state, not
   * make the editor unusable on setups with no speed signal at all. */
  _isMoving() {
    const speed = this._manager.getSignalValue('vehicle_speed')
               ?? this._manager.getSignalValue('gps_speed_kmh');
    return typeof speed === 'number' && speed > MOVING_THRESHOLD_KMH;
  }

  activate() {
    if (this._isMoving()) {
      this._toast('Stop the vehicle to edit the layout', false);
      return;
    }
    this._active = true;
    this._toggleBtn.style.opacity     = '1';
    clearTimeout(this._dimTimer);
    this._toggleBtn.title = 'Exit edit mode';
    this._toggleBtn.style.background = 'rgba(0,230,118,0.15)';
    this._toggleBtn.style.borderColor = '#00e676';

    // Snapshot the layout at the moment edit mode opens so Reset can restore it
    this._snapshot = JSON.stringify(this._layout);
    // Undo/redo stacks
    this._undoStack = [];
    this._redoStack = [];
    this._pushUndo();

    this._toolbar = this._buildToolbar();
    document.body.appendChild(this._toolbar);
    document.body.classList.add('edit-mode');
    if (this._layout.pages?.length) stampPages(this._layout);

    // Workspace furniture: rulers, caption, status bar
    const mk = (id) => { const el = document.createElement('div'); el.id = id; document.body.appendChild(el); return el; };
    this._rulerX    = mk('edit-ruler-x');
    this._rulerY    = mk('edit-ruler-y');
    this._caption   = mk('edit-caption');
    this._statusBar = mk('edit-status');
    this._resizeHandler = () => this._fitWorkspace();
    window.addEventListener('resize', this._resizeHandler);

    this._dirty = false;
    this._props.hide();                  // empty-state inspector
    this._palette.show();
    this._fitWorkspace();
    this._renderPageBar();
    this._dragGrid.attach(this._manager.getWrappers());
    this._history.start();
    this._fetchSignals();
    this._updateStatus();
  }

  undo() {
    if (this._undoStack.length < 2) return;
    this._redoStack.push(this._undoStack.pop());
    const state = JSON.parse(this._undoStack[this._undoStack.length - 1]);
    Object.keys(this._layout).forEach(k => delete this._layout[k]);
    Object.assign(this._layout, state);
    this._props.hide(); this._selected = null;
    this._onLayoutUpdate(this._layout);
    this._updateUndoButtons();
  }

  redo() {
    if (!this._redoStack.length) return;
    const state = JSON.parse(this._redoStack.pop());
    Object.keys(this._layout).forEach(k => delete this._layout[k]);
    Object.assign(this._layout, state);
    this._undoStack.push(JSON.stringify(this._layout));
    this._props.hide(); this._selected = null;
    this._onLayoutUpdate(this._layout);
    this._updateUndoButtons();
  }

  _pushUndo() {
    const snap = JSON.stringify(this._layout);
    // Don't push duplicate states
    if (this._undoStack.length && this._undoStack[this._undoStack.length - 1] === snap) return;
    this._undoStack.push(snap);
    if (this._undoStack.length > 20) this._undoStack.shift();
    this._redoStack = [];
    this._updateUndoButtons();
  }

  _updateUndoButtons() {
    if (!this._undoBtn) return;
    this._undoBtn.disabled = this._undoStack.length < 2;
    this._redoBtn.disabled = !this._redoStack.length;
  }

  deactivate() {
    this._active = false;
    this._toggleBtn.title = 'Edit layout';
    this._toggleBtn.style.background  = '';
    this._toggleBtn.style.borderColor = '';
    this._resetDim?.(); // restart idle-dim countdown

    this._toolbar?.remove();
    this._toolbar = null;
    this._pageBar = null;
    for (const id of ['edit-page-menu', 'edit-popover', 'edit-ruler-x', 'edit-ruler-y', 'edit-caption', 'edit-status']) {
      document.getElementById(id)?.remove();
    }
    this._rulerX = this._rulerY = this._caption = this._statusBar = null;
    window.removeEventListener('resize', this._resizeHandler);
    this._history.stop();
    document.body.classList.remove('edit-locked');
    this._restoreRootBox();
    document.body.classList.remove('edit-mode');
    if (this._keyHandler) { document.removeEventListener('keydown', this._keyHandler); this._keyHandler = null; }
    this._undoBtn = null; this._redoBtn = null; this._saveBtn = null; this._lockBtn = null;

    clearTimeout(this._gaugeRebuildTimer);
    this._palette.hide();
    this._props.close();
    this._dragGrid.detach();
    this._selected = null;
  }

  // ── private ──────────────────────────────────────────────────

  _buildToggleButton() {
    const btn = document.createElement('button');
    btn.id    = 'edit-toggle-btn';
    btn.title = 'Edit layout';
    btn.textContent = '✏';
    btn.style.cssText = `
      position: fixed; bottom: 48px; right: 16px;
      z-index: 300;
      width: 60px; height: 60px;
      border-radius: 50%;
      background: rgba(20,20,30,0.9);
      border: 1px solid rgba(255,255,255,0.2);
      color: #aaa;
      font-size: 22px;
      cursor: pointer;
      display: flex; align-items: center; justify-content: center;
      backdrop-filter: blur(6px);
      transition: background 0.2s, border-color 0.2s;
      touch-action: manipulation;
      box-shadow: 0 2px 12px rgba(0,0,0,0.4);
    `;
    btn.addEventListener('click', () => this.toggle());

    // Fade to low opacity after 8 s of no touch/pointer activity
    const startDim = () => {
      clearTimeout(this._dimTimer);
      if (!this._active) {
        this._dimTimer = setTimeout(() => { btn.style.opacity = '0.2'; }, 8000);
      }
    };
    this._resetDim = () => { btn.style.opacity = '1'; startDim(); };
    document.addEventListener('pointermove', this._resetDim, { passive: true });
    document.addEventListener('pointerdown', this._resetDim, { passive: true });
    this._resetDim();

    return btn;
  }

  // ── Top bar ──────────────────────────────────────────────────────────────

  _icon(path) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
  }

  _buildToolbar() {
    const bar = document.createElement('div');
    bar.id = 'edit-toolbar';

    const iconBtn = (title, path, onClick) => {
      const b = document.createElement('button');
      b.className = 'tb-btn icon';
      b.title = title;
      b.setAttribute('aria-label', title);
      b.innerHTML = this._icon(path);
      b.addEventListener('click', onClick);
      return b;
    };

    // Left: brand, undo, redo, lock
    const left = document.createElement('div');
    left.className = 'tb-group tb-left';
    const brand = document.createElement('div');
    brand.className = 'tb-brand';
    brand.innerHTML = '<span>OVERDASH</span>';
    this._undoBtn = iconBtn('Undo (Ctrl+Z)', '<path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>', () => this.undo());
    this._redoBtn = iconBtn('Redo (Ctrl+Y)', '<path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3"/>', () => this.redo());
    this._undoBtn.disabled = this._redoBtn.disabled = true;
    this._lockBtn = iconBtn('', '', () => this._setLocked(!this._locked));
    left.append(brand, this._undoBtn, this._redoBtn, this._lockBtn);

    // Centre: page tabs
    this._pageBar = document.createElement('div');
    this._pageBar.id = 'edit-pages';

    // Right: layout settings, more, save, done
    const right = document.createElement('div');
    right.className = 'tb-group tb-right';

    const layoutBtn = document.createElement('button');
    layoutBtn.className = 'tb-btn';
    layoutBtn.textContent = 'Layout';
    layoutBtn.title = 'Theme, background and grid size';
    layoutBtn.addEventListener('click', () => this._openPopover(layoutBtn, this._buildLayoutForm(), 'Layout'));

    const moreBtn = document.createElement('button');
    moreBtn.className = 'tb-btn';
    moreBtn.textContent = 'More';
    moreBtn.addEventListener('click', () => this._openMoreMenu(moreBtn));

    const saveBtn = document.createElement('button');
    saveBtn.className = 'tb-btn primary';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', () => this._save(saveBtn));
    this._saveBtn = saveBtn;

    const doneBtn = document.createElement('button');
    doneBtn.className = 'tb-btn';
    doneBtn.textContent = 'Done';
    doneBtn.addEventListener('click', () => this.deactivate());

    right.append(layoutBtn, moreBtn, saveBtn, doneBtn);
    bar.append(left, this._pageBar, right);

    // Keyboard shortcuts
    this._keyHandler = (e) => {
      if (!this._active) return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) { e.preventDefault(); this.undo(); }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); this.redo(); }
    };
    document.addEventListener('keydown', this._keyHandler);

    this._paintLock();
    return bar;
  }

  _openPopover(anchor, content, title) {
    document.getElementById('edit-popover')?.remove();
    const pop = document.createElement('div');
    pop.id = 'edit-popover';
    pop.className = 'ed-pop';
    if (title) {
      const t = document.createElement('div');
      t.className = 'ed-pop-title';
      t.textContent = title;
      pop.appendChild(t);
    }
    pop.appendChild(content);
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.top = `${r.bottom + 6}px`;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.right - pop.offsetWidth))}px`;
    const close = (e) => {
      if (!pop.contains(e.target) && !anchor.contains(e.target)) {
        pop.remove();
        document.removeEventListener('pointerdown', close);
      }
    };
    setTimeout(() => document.addEventListener('pointerdown', close), 0);
    return pop;
  }

  _openMoreMenu(anchor) {
    const box = document.createElement('div');
    const item = (label, hint, onPick, danger) => {
      const b = document.createElement('button');
      b.className = 'ed-item' + (danger ? ' danger' : '');
      b.innerHTML = '<span></span><small></small>';
      b.firstChild.textContent = label;
      b.lastChild.textContent = hint ?? '';
      b.addEventListener('click', () => { document.getElementById('edit-popover')?.remove(); onPick(); });
      box.appendChild(b);
    };
    const importInput = document.createElement('input');
    importInput.type = 'file';
    importInput.accept = '.json,application/json';
    importInput.style.display = 'none';
    importInput.addEventListener('change', () => this._importLayout(importInput));
    document.body.appendChild(importInput);
    importInput.addEventListener('change', () => importInput.remove());

    item('Save as…', 'Save a copy under a new name', () => this._saveAs(anchor));
    item('Layouts', 'Browse layouts saved on this device', () => this._showLayoutPicker(anchor));
    const widgetInput = document.createElement('input');
    widgetInput.type = 'file';
    widgetInput.accept = '.js,text/javascript,application/javascript';
    widgetInput.style.display = 'none';
    widgetInput.addEventListener('change', () => { this._importWidget(widgetInput); widgetInput.remove(); });
    document.body.appendChild(widgetInput);

    item('Add custom widget', 'Import a widget from a .js file', () => widgetInput.click());
    item('Custom widgets', 'See or remove the widgets you added', () => this._showWidgetList(anchor));
    item('Export', 'Download this layout as a JSON file', () => this._exportLayout());
    item('Import', 'Load a layout from a JSON file', () => importInput.click());
    item('Reset', 'Discard changes since the editor opened', async () => {
      if (!await this._confirm('Reset layout to the state it was in when you opened the editor?')) return;
      const restored = JSON.parse(this._snapshot);
      Object.keys(this._layout).forEach(k => delete this._layout[k]);
      Object.assign(this._layout, restored);
      this._props.hide();
      this._selected = null;
      this._onLayoutUpdate(this._layout);
    }, true);
    this._openPopover(anchor, box);
  }

  /** Theme, background and grid size, as labelled rows. */
  _buildLayoutForm() {
    const form = document.createElement('div');
    form.className = 'ed-form';
    const field = (text, control) => {
      const row = document.createElement('div');
      row.className = 'ed-field';
      const l = document.createElement('label');
      l.textContent = text;
      row.append(l, control);
      form.appendChild(row);
      return row;
    };
    const meta = () => (this._layout.meta ??= {});

    // Theme ('dark' is an alias of Instrument kept for older layouts)
    const themeSelect = document.createElement('select');
    const curTheme = this._layout.meta?.theme === 'dark' ? 'instrument' : this._layout.meta?.theme;
    for (const [v, l] of [['instrument', 'Instrument'], ['motorsport', 'Motorsport'], ['analog', 'Analog'], ['light', 'Day']]) {
      const opt = document.createElement('option');
      opt.value = v; opt.textContent = l; opt.selected = curTheme === v;
      themeSelect.appendChild(opt);
    }
    themeSelect.addEventListener('change', () => {
      meta().theme = themeSelect.value;
      const link = document.getElementById('theme-stylesheet');
      // Gauges read theme colors at draw time, so redraw once the new sheet is in.
      link.addEventListener('load', () => {
        Theme.refresh();
        this._manager.rebuild(this._layout);
        this._fitWorkspace();
        this._dragGrid.detach();
        this._dragGrid.attach(this._manager.getWrappers());
      }, { once: true });
      link.href = `css/themes/${themeSelect.value}.css`;
      this._markUnsaved();
    });
    field('Theme', themeSelect);

    // Background color
    const bgPicker = document.createElement('input');
    bgPicker.type = 'color';
    bgPicker.value = this._currentBgColor();
    bgPicker.addEventListener('input', () => {
      document.documentElement.style.setProperty('--bg', bgPicker.value);
      meta().bg_color = bgPicker.value;
      this._markUnsaved();
    });
    field('Cluster color', bgPicker);

    // Background image and dim
    const imgBox = document.createElement('div');
    imgBox.style.cssText = 'display:flex;gap:6px;';
    const imgBtn = document.createElement('button');
    imgBtn.className = 'tb-btn';
    const clearBtn = document.createElement('button');
    clearBtn.className = 'tb-btn danger';
    clearBtn.textContent = 'Clear';
    const file = document.createElement('input');
    file.type = 'file'; file.accept = 'image/*'; file.style.display = 'none';
    imgBox.append(clearBtn, imgBtn, file);
    field('Cluster image', imgBox);

    const dim = document.createElement('input');
    dim.type = 'range'; dim.min = 0; dim.max = 80; dim.step = 5;
    dim.value = Math.round((this._layout.meta?.bg_dim ?? 0.3) * 100);
    dim.addEventListener('input', () => {
      meta().bg_dim = dim.value / 100;
      document.getElementById('dash-root').style.setProperty('--bg-dim', dim.value / 100);
    });
    const dimRow = field('Cluster dim', dim);

    const syncImg = () => {
      const has = !!this._layout.meta?.bg_image;
      imgBtn.textContent = has ? 'Change' : 'Add image';
      clearBtn.style.display = has ? '' : 'none';
      dimRow.style.display = has ? '' : 'none';
    };
    syncImg();

    clearBtn.addEventListener('click', () => {
      delete this._layout.meta.bg_image;
      this._applyBgImage(null);
      this._markUnsaved();
      syncImg();
    });
    imgBtn.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      imgBtn.textContent = 'Uploading…';
      imgBtn.disabled = true;
      try {
        const fd = new FormData();
        fd.append('file', f);
        const res = await authFetch(`${this._apiBase}/api/assets`, { method: 'POST', body: fd });
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();
        meta().bg_image = data.url;
        this._applyBgImage(data.url);
        this._markUnsaved();
      } catch (err) {
        this._toast(`✗ Upload failed: ${err.message}`, false);
      } finally {
        imgBtn.disabled = false;
        file.value = '';
        syncImg();
      }
    });

    // Grid size
    field('Columns', this._stepper(this._layout.grid.columns, 1, 24,
      v => { this._layout.grid.columns = v; this._onLayoutUpdate(this._layout); }));
    field('Rows', this._stepper(this._layout.grid.rows, 1, 16,
      v => { this._layout.grid.rows = v; this._onLayoutUpdate(this._layout); }));
    return form;
  }

  // ── Custom widgets ───────────────────────────────────────────────────────

  async _importWidget(input) {
    const file = input.files[0];
    if (!file) return;
    const name = file.name.replace(/\.js$/i, '').replace(/[^\w\-]/g, '_').slice(0, 64);
    if (!name) { this._toast('✗ That file name is not usable', false); return; }
    if (file.size > 200 * 1024) { this._toast('✗ Widget files must be under 200 KB', false); return; }
    const text = await file.text();

    if (!await this._confirm(
      `"${file.name}" is code that will run inside this dashboard. Only add it if you trust where it came from. Add it?`)) return;

    const base = this._apiBase;
    const put = (body) => authFetch(`${base}/api/widgets/${name}`, {
      method: 'PUT', headers: { 'Content-Type': 'text/javascript' }, body,
    });

    // Keep the old file so a bad replacement can be rolled back.
    let previous = null;
    try {
      const r = await fetch(`${base}/user-widgets/${name}.js`, { cache: 'no-store' });
      if (r.ok) previous = await r.text();
    } catch {}

    try {
      const res = await put(text);
      if (!res.ok) throw new Error(res.status === 401 ? 'only the Pi touchscreen can add widgets' : await res.text());
      const mod = await import(/* webpackIgnore: true */ `${base}/user-widgets/${name}.js?v=${Date.now()}`);
      const r = registerUserModule(name, mod);
      if (r.error) throw new Error(r.error);
      this._palette.refresh();
      this._toast(`✓ Added "${GaugeRegistry.get(r.type)?.name ?? r.type}" to the parts bin`);
    } catch (err) {
      // Roll back
      try {
        if (previous !== null) await put(previous);
        else await authFetch(`${base}/api/widgets/${name}`, { method: 'DELETE' });
      } catch {}
      this._toast(`✗ Widget not added: ${err.message}`, false);
    }
  }

  _showWidgetList(anchor) {
    const box = document.createElement('div');
    const items = loadedUserWidgets();
    if (!items.length) {
      const hint = document.createElement('div');
      hint.className = 'ed-pop-title';
      hint.style.lineHeight = '1.6';
      hint.textContent = 'No custom widgets yet. Add one with More, Add custom widget. The guide is docs/CUSTOM_WIDGETS.md.';
      box.appendChild(hint);
    }
    for (const { file, type } of items) {
      const w = GaugeRegistry.get(type);
      const inUse = this._layout.gauges.filter(g => g.type === type).length;
      const b = document.createElement('button');
      b.className = 'ed-item';
      b.innerHTML = '<span></span><small></small>';
      b.firstChild.textContent = `${w?.name ?? type}  ·  Remove`;
      b.lastChild.textContent = `${file}.js${inUse ? `, used by ${inUse} widget${inUse === 1 ? '' : 's'} here` : ''}`;
      b.addEventListener('click', async () => {
        document.getElementById('edit-popover')?.remove();
        const msg = inUse
          ? `Remove "${w?.name ?? type}"? ${inUse} widget${inUse === 1 ? '' : 's'} in this layout will stop drawing until you add it again.`
          : `Remove "${w?.name ?? type}"?`;
        if (!await this._confirm(msg)) return;
        try {
          const res = await authFetch(`${this._apiBase}/api/widgets/${file}`, { method: 'DELETE' });
          if (!res.ok) throw new Error(await res.text());
          forgetUserWidget(file);
          this._palette.refresh();
          this._onLayoutUpdate(this._layout);
          this._toast(`✓ Removed "${w?.name ?? type}"`);
        } catch (err) {
          this._toast(`✗ Could not remove it: ${err.message}`, false);
        }
      });
      box.appendChild(b);
    }
    this._openPopover(anchor, box, 'Custom widgets');
  }

  // ── Lock ─────────────────────────────────────────────────────────────────

  _setLocked(v) {
    this._locked = !!v;
    try { localStorage.setItem('overdash_editor_locked', this._locked ? '1' : '0'); } catch {}
    this._paintLock();
    this._updateStatus();
  }

  _paintLock() {
    document.body.classList.toggle('edit-locked', this._locked);
    this._dragGrid.setLocked(this._locked);
    const b = this._lockBtn;
    if (!b) return;
    b.classList.toggle('on', this._locked);
    b.title = this._locked ? 'Layout locked. Tap to unlock.' : 'Lock the layout so widgets cannot move';
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-pressed', String(this._locked));
    b.innerHTML = this._icon(this._locked
      ? '<rect x="5" y="11" width="14" height="9"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'
      : '<rect x="5" y="11" width="14" height="9"/><path d="M8 11V8a4 4 0 0 1 7-2.6"/>');
  }

  // ── Workspace: the dash fitted between the panels, with rulers ───────────

  _insets() {
    const cs = getComputedStyle(document.body);
    const px = (n) => parseFloat(cs.getPropertyValue(n)) || 0;
    return { top: px('--ed-top'), left: px('--ed-left'), right: px('--ed-right'), bottom: px('--ed-bottom') };
  }

  /** Size and place #dash-root so it keeps the screen's proportions. */
  _fitWorkspace() {
    if (!this._active) return;
    const root = document.getElementById('dash-root');
    const { top, left, right, bottom } = this._insets();
    const RULER = 22, CAPTION = 24, PAD = 16;
    const x0 = left + RULER + PAD, y0 = top + RULER + PAD;
    const availW = Math.max(120, window.innerWidth - x0 - right - PAD);
    const availH = Math.max(80, window.innerHeight - y0 - bottom - CAPTION - PAD);
    const vw = window.innerWidth, vh = window.innerHeight - 40;   // 40 = the dash status bar
    const scale = Math.min(availW / vw, availH / vh, 1);
    const w = Math.floor(vw * scale), h = Math.floor(vh * scale);
    const x = Math.round(x0 + (availW - w) / 2), y = Math.round(y0 + (availH - h) / 2);
    Object.assign(root.style, {
      position: 'fixed', left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`,
    });
    this._frame = { x, y, w, h, vw, vh };
    this._renderRulers();
    this._updateCaption();
    this._dragGrid.redrawGrid();
  }

  _restoreRootBox() {
    const root = document.getElementById('dash-root');
    Object.assign(root.style, { position: 'relative', left: '', top: '', width: '100%', height: '100%' });
  }

  /** Column numbers along the top and row numbers down the left edge. */
  _renderRulers() {
    const f = this._frame;
    if (!f || !this._rulerX) return;
    const { columns: cols, rows, gap_px: gap = 8 } = this._layout.grid;
    const cellW = (f.w - (cols + 1) * gap) / cols, cellH = (f.h - (rows + 1) * gap) / rows;
    const place = (el, x, y, w, h) => Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    place(this._rulerX, f.x, f.y - 22, f.w, 22);
    place(this._rulerY, f.x - 22, f.y, 22, f.h);
    this._rulerX.replaceChildren();
    this._rulerY.replaceChildren();
    for (let c = 0; c < cols; c++) {
      const t = document.createElement('span');
      t.className = 'ruler-tick';
      t.textContent = c;
      Object.assign(t.style, { left: `${gap + c * (cellW + gap) - gap / 2}px`, width: `${cellW + gap}px` });
      this._rulerX.appendChild(t);
    }
    for (let r = 0; r < rows; r++) {
      const t = document.createElement('span');
      t.className = 'ruler-tick';
      t.textContent = r;
      Object.assign(t.style, { top: `${gap + r * (cellH + gap) - gap / 2}px`, height: `${cellH + gap}px` });
      this._rulerY.appendChild(t);
    }
    place(this._caption, f.x, f.y + f.h + 6, f.w, 18);
  }

  /** Caption under the page: which page, and the selected widget's cell. */
  _updateCaption(info) {
    if (!this._caption || !this._frame) return;
    const pages = getPages(this._layout);
    const cur = this._manager.page;
    const idx = pages.findIndex(p => p.id === cur);
    const left = `Page ${String(idx + 1).padStart(2, '0')} · ${pages[idx]?.name ?? ''} · ${this._frame.vw} × ${this._frame.vh}`;
    let right = '';
    const def = info?.def ?? this._layout.gauges.find(g => g.id === this._selected);
    if (def) {
      const name = def.config?.label || def.signal || def.id;
      if (info) right = `<b>${name}</b> · X${info.col} Y${info.row} · W${info.cs} H${info.rs}`;
      else if (def.grid) right = `<b>${name}</b> · X${def.grid.col} Y${def.grid.row} · W${def.grid.colspan || 1} H${def.grid.rowspan || 1}`;
      else if (def.pos) right = `<b>${name}</b> · X${def.pos.x}% Y${def.pos.y}% · W${def.pos.w}% H${def.pos.h}%`;
    }
    this._caption.innerHTML = '<span></span><span></span>';
    this._caption.firstChild.textContent = left;
    this._caption.lastChild.innerHTML = right;
  }

  // ── Status bar and setup check ───────────────────────────────────────────

  _updateStatus() {
    if (!this._statusBar) return;
    const { columns, rows } = this._layout.grid;
    this._issues = runSetupCheck(this._layout, this._cachedSignals ?? []);
    const errors = this._issues.filter(i => i.level === 'error').length;
    const warns  = this._issues.length - errors;
    const label = !this._issues.length ? 'Setup check: all good'
      : errors ? `${errors} problem${errors === 1 ? '' : 's'}${warns ? `, ${warns} warning${warns === 1 ? '' : 's'}` : ''}`
      : `${warns} warning${warns === 1 ? '' : 's'}`;

    this._statusBar.replaceChildren();
    const l = document.createElement('div');
    l.className = 'status-gap';
    l.innerHTML = `<span>Grid ${columns} × ${rows}</span><span class="on">Snap on</span><span class="on">Guides on</span>${this._locked ? '<span class="on">Locked</span>' : ''}`;

    const check = document.createElement('button');
    check.className = 'check-btn' + (errors ? ' error' : warns ? ' warn' : '');
    check.innerHTML = '<span class="check-dot"></span><span></span>';
    check.lastChild.textContent = label;
    check.addEventListener('click', () => this._openCheckList(check));

    const r = document.createElement('span');
    r.textContent = this._dirty ? 'Unsaved' : 'Saved';
    if (this._dirty) r.className = 'on';
    this._statusBar.append(l, check, r);
  }

  _openCheckList(anchor) {
    const box = document.createElement('div');
    box.className = 'check-list';
    if (!this._issues.length) {
      box.innerHTML = '<div class="ed-pop-title">Nothing to fix.</div>';
    }
    for (const issue of this._issues) {
      const b = document.createElement('button');
      b.className = 'ed-item check-item';
      b.innerHTML = '<span class="sev"></span><span></span>';
      b.firstChild.textContent = issue.level === 'error' ? 'Problem' : 'Warning';
      b.firstChild.className = `sev ${issue.level}`;
      b.lastChild.textContent = issue.text;
      b.addEventListener('click', () => {
        document.getElementById('edit-popover')?.remove();
        if (issue.page !== this._manager.page) this._switchPage(issue.page);
        this._onGaugeSelect(issue.id);
      });
      box.appendChild(b);
    }
    const pop = this._openPopover(anchor, box, 'Setup check');
    // Opened from the bottom bar, so lift it above the button
    pop.style.top = '';
    pop.style.bottom = `${window.innerHeight - anchor.getBoundingClientRect().top + 6}px`;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, anchor.getBoundingClientRect().left - 60))}px`;
  }

  _sep() {
    const s = document.createElement('div');
    s.className = 'tb-sep';
    return s;
  }

  _stepper(value, min, max, onchange) {
    const wrap = document.createElement('div');
    wrap.className = 'ed-stepper';
    let current = value;
    const display = document.createElement('span');
    display.textContent = current;
    const btn = (label, delta, aria) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.setAttribute('aria-label', aria);
      b.addEventListener('click', () => {
        current = Math.max(min, Math.min(max, current + delta));
        display.textContent = current;
        onchange(current);
      });
      return b;
    };
    wrap.append(btn('−', -1, 'Decrease'), display, btn('+', 1, 'Increase'));
    return wrap;
  }

  _smallNumber(value, min, max, onchange) {
    const el = document.createElement('input');
    el.type  = 'number';
    el.value = value;
    el.min   = min; el.max = max; el.step = 1;
    el.style.cssText = 'width:42px;background:#1a1a2a;color:#e0e0e0;border:1px solid rgba(255,255,255,0.18);border-radius:4px;padding:2px 5px;font-family:var(--font-mono);font-size:11px;';
    el.addEventListener('change', () => onchange(Math.round(parseFloat(el.value))));
    return el;
  }

  _applyBgImage(dataUrl) {
    const root = document.getElementById('dash-root');
    if (dataUrl) {
      root.style.backgroundImage    = `url(${dataUrl})`;
      root.style.backgroundSize     = 'cover';
      root.style.backgroundPosition = 'center';
      root.classList.add('has-bg-image');
    } else {
      root.style.backgroundImage = '';
      root.classList.remove('has-bg-image');
    }
  }

  _currentBgColor() {
    return this._layout.meta?.bg_color ??
           getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() ??
           '#0d0d0d';
  }

  _onLayoutUpdate(layout, silent = false) {
    this._manager.rebuild(layout);
    this._fitWorkspace();
    this._renderPageBar();
    if (!silent) {
      this._dragGrid.detach();
      this._dragGrid.attach(this._manager.getWrappers());
      if (this._selected) this._dragGrid.updateSelected(this._selected);
    }
    this._palette.setLayout(layout);
    this._markUnsaved();
  }

  _markUnsaved() {
    if (!this._saveBtn) return;
    this._dirty = true;
    if (!this._saveBtn.textContent.startsWith('●')) {
      this._saveBtn.textContent = '● Save';
    }
    this._pushUndo();
    this._updateStatus();
  }

  _onGaugeSelect(id) {
    this._selected = id;
    this._dragGrid.updateSelected(id);
    const def = this._layout.gauges.find(g => g.id === id);
    if (!def) return;
    this._updateCaption();
    // Re-fetch signals if cache is empty, then show panel
    if (!this._cachedSignals?.length) {
      this._fetchSignals().then(() =>
        this._props.show(def, this._cachedSignals ?? []));
    } else {
      this._props.show(def, this._cachedSignals);
    }
  }

  _onGaugeChange(def) {
    this._markUnsaved();
    clearTimeout(this._gaugeRebuildTimer);
    this._gaugeRebuildTimer = setTimeout(() => {
      this._manager.rebuild(this._layout);
      this._fitWorkspace();
      this._dragGrid.detach();
      this._dragGrid.attach(this._manager.getWrappers());
      this._dragGrid.updateSelected(def.id);
    }, 150);
  }

  async _onGaugeDelete(id) {
    // Every other destructive action in the editor (reset, import, reload,
    // delete-saved-layout) goes through _confirm() — this one didn't, even
    // though it's the single-tap action most likely to get fat-fingered on
    // a small touchscreen, and undo isn't obvious/discoverable enough to
    // rely on as the only safety net.
    const def = this._layout.gauges.find(g => g.id === id);
    const label = def?.config?.label || def?.type || id;
    if (!await this._confirm(`Delete "${label}"?`)) return;

    this._layout.gauges = this._layout.gauges.filter(g => g.id !== id);
    this._props.hide();
    this._selected = null;
    this._onLayoutUpdate(this._layout);
  }

  _onGaugeDuplicate(id) {
    const orig = this._layout.gauges.find(g => g.id === id);
    if (!orig) return;
    const clone = JSON.parse(JSON.stringify(orig));
    clone.id = `${orig.type}_${Date.now()}`;
    if (clone.grid) {
      const cols   = this._layout.grid.columns;
      const span   = clone.grid.colspan || 1;
      clone.grid   = { ...clone.grid, col: Math.min(clone.grid.col + span, cols - span) };
    } else if (clone.pos) {
      clone.pos = { ...clone.pos, x: Math.min(clone.pos.x + 2, 90), y: Math.min(clone.pos.y + 2, 90) };
    }
    this._layout.gauges.push(clone);
    this._onLayoutUpdate(this._layout);
    this._onGaugeSelect(clone.id);
  }

  _onGaugeAdd(def) {
    this._onLayoutUpdate(this._layout);
    // Select the new gauge so its properties open immediately
    this._onGaugeSelect(def.id);
  }

  async _fetchSignals() {
    const CACHE_KEY = 'overdash_signals';
    try {
      const res = await fetch(`${this._apiBase}/api/signals`);
      if (!res.ok) throw new Error('bad response');
      const data = await res.json();
      this._cachedSignals = Object.keys(data);
      this._history.setNames(this._cachedSignals);
      this._updateStatus();
      // Persist to localStorage so the editor still works when offline
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(this._cachedSignals)); } catch {}
    } catch {
      // Fall back to cached list from last online session
      if (!this._cachedSignals?.length) {
        try {
          const stored = localStorage.getItem(CACHE_KEY);
          if (stored) this._cachedSignals = JSON.parse(stored);
        } catch {}
      }
      this._cachedSignals = this._cachedSignals ?? [];
      // Show a non-blocking banner so the user knows they're working offline
      if (!this._offlineBanner) this._showOfflineBanner();
    }
  }

  _showOfflineBanner() {
    if (this._offlineBanner) return;
    const b = document.createElement('div');
    b.style.cssText = `
      position: fixed; bottom: 48px; left: 50%; transform: translateX(-50%);
      z-index: 9998; background: #111316;
      color: #ffb02e; border: 1px solid #ffb02e44;
      padding: 8px 16px; border-radius: 8px;
      font-family: var(--font-mono); font-size: 12px;
      pointer-events: none;
    `;
    b.textContent = '⚠ Server offline — using cached signal list';
    document.body.appendChild(b);
    this._offlineBanner = b;
    setTimeout(() => { b.remove(); this._offlineBanner = null; }, 5000);
  }

  async _save(btn) {
    const json = JSON.stringify(this._layout, null, 2);
    const url  = `${this._apiBase}/api/layout/${this._layoutName}`;
    btn.textContent = '…';
    btn.disabled    = true;

    let toastMsg, toastOk;
    try {
      const res = await authFetch(url, {
        method: 'PUT',
        body: json,
      });
      if (res.ok) {
        toastMsg = '✓ Layout saved to server';
        toastOk  = true;
        btn.textContent = 'Save';
        this._dirty = false; this._updateStatus();
      } else {
        toastMsg = '✗ Save failed — server returned an error';
        toastOk  = false;
        btn.textContent = '● Save';
      }
    } catch {
      const blob = new Blob([json], { type: 'application/json' });
      const a    = document.createElement('a');
      a.href     = URL.createObjectURL(blob);
      a.download = `${this._layoutName}.json`;
      a.click();
      toastMsg = '↓ Server offline — layout downloaded as file';
      toastOk  = true;
      btn.textContent = 'Save';
      this._dirty = false; this._updateStatus();
    }

    btn.disabled = false;
    this._toast(toastMsg, toastOk);
  }

  _saveAs(anchor) {
    document.getElementById('save-as-popup')?.remove();

    const popup = document.createElement('div');
    popup.id = 'save-as-popup';
    popup.style.cssText = `
      position:fixed; z-index:9999;
      background:#111316; border:1px solid rgba(255,255,255,0.18);
      border-radius:8px; padding:14px; min-width:220px;
      box-shadow:0 6px 24px rgba(0,0,0,0.6);
      font-family:var(--font-mono); font-size:13px; color:#ccc;
      display:flex; flex-direction:column; gap:8px;
    `;
    const rect = anchor.getBoundingClientRect();
    popup.style.top  = `${rect.bottom + 6}px`;
    popup.style.left = `${Math.max(4, rect.left)}px`;

    const input = document.createElement('input');
    input.type        = 'text';
    input.value       = this._layoutName;
    input.placeholder = 'layout-name';
    input.style.cssText = 'background:#12141e;color:#e0e0e0;border:1px solid rgba(255,255,255,0.2);border-radius:6px;padding:8px 10px;font-family:var(--font-mono);font-size:13px;width:100%;box-sizing:border-box;';

    const okBtn = document.createElement('button');
    okBtn.className   = 'tb-btn primary';
    okBtn.textContent = 'Save copy';
    okBtn.style.width = '100%';

    const doSave = async () => {
      const raw  = input.value.trim();
      const name = raw.replace(/[^\w\-]/g, '_').slice(0, 64);
      if (!name) { input.focus(); return; }
      popup.remove();
      const prev = this._layoutName;
      this._layoutName = name;
      await this._save(this._saveBtn);
      // Don't switch away from the current layout name after saving a copy
      if (name !== prev) this._layoutName = prev;
    };

    okBtn.addEventListener('click', doSave);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter')  doSave();
      if (e.key === 'Escape') popup.remove();
    });

    popup.append(input, okBtn);
    document.body.appendChild(popup);
    input.select();
    input.focus();

    const close = (e) => {
      if (!popup.contains(e.target) && e.target !== anchor) {
        popup.remove();
        document.removeEventListener('pointerdown', close);
      }
    };
    setTimeout(() => document.addEventListener('pointerdown', close), 0);
  }

  // ── Pages ────────────────────────────────────────────────────────────────

  /** Switch the page being edited. */
  _switchPage(id) {
    this._props.hide();
    this._selected = null;
    this._manager.setPage(id);
    this._fitWorkspace();
    this._dragGrid.detach();
    this._dragGrid.attach(this._manager.getWrappers());
    this._renderPageBar();
  }

  _renderPageBar() {
    const bar = this._pageBar;
    if (!bar) return;
    bar.replaceChildren();
    const cur = this._manager.page;

    getPages(this._layout).forEach((p, i) => {
      const tab = document.createElement('button');
      tab.className = 'page-tab' + (p.id === cur ? ' active' : '');
      const num = document.createElement('b');
      num.textContent = String(i + 1).padStart(2, '0');
      tab.append(num, document.createTextNode(p.name));
      tab.title = p.id === cur ? 'Page options' : `Edit ${p.name}`;
      tab.addEventListener('click', () => {
        if (p.id !== cur) this._switchPage(p.id);
        else this._showPageMenu(tab, p);
      });
      bar.appendChild(tab);
    });

    const add = document.createElement('button');
    add.className = 'page-tab page-add';
    add.textContent = '+';
    add.title = 'Add page';
    add.addEventListener('click', () => this._showPresetMenu(add));
    bar.appendChild(add);
  }

  /** Menu opened under an anchor button. items: [{ label, hint?, danger?, disabled?, onPick }] */
  _openMenu(anchor, items) {
    document.getElementById('edit-page-menu')?.remove();
    const box = document.createElement('div');
    for (const it of items) {
      const b = document.createElement('button');
      b.className = 'ed-item' + (it.danger ? ' danger' : '');
      b.disabled = !!it.disabled;
      b.innerHTML = '<span></span><small></small>';
      b.firstChild.textContent = it.label;
      b.lastChild.textContent = it.hint ?? '';
      b.addEventListener('click', () => { document.getElementById('edit-popover')?.remove(); it.onPick(); });
      box.appendChild(b);
    }
    const pop = this._openPopover(anchor, box);
    const r = anchor.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.left))}px`;
  }

  _showPresetMenu(anchor) {
    if (this._locked) { this._toast('Unlock the layout to add pages', false); return; }
    this._openMenu(anchor, PAGE_PRESETS.map(p => ({
      label: p.name, hint: p.description, onPick: () => this._addPage(p),
    })));
  }

  _showPageMenu(anchor, page) {
    const pages = getPages(this._layout);
    const i = pages.findIndex(p => p.id === page.id);
    if (this._locked) {
      this._openMenu(anchor, [{ label: 'Rename', onPick: () => this._renamePage(anchor, page) }]);
      return;
    }
    this._openMenu(anchor, [
      { label: 'Rename', onPick: () => this._renamePage(anchor, page) },
      { label: 'Page background', hint: 'Image or color for this page only', onPick: () => this._openPageBackground(anchor, page) },
      { label: 'Duplicate page', onPick: () => this._duplicatePage(page) },
      { label: 'Move left',  disabled: i <= 0,                onPick: () => this._movePage(page, -1) },
      { label: 'Move right', disabled: i >= pages.length - 1, onPick: () => this._movePage(page, 1) },
      { label: 'Delete page', danger: true, disabled: pages.length < 2, onPick: () => this._deletePage(page) },
    ]);
  }

  /** Background image and fill for one page. Without one, the page uses the cluster background. */
  _openPageBackground(anchor, page) {
    const pg = () => stampPages(this._layout).find(p => p.id === page.id);
    const form = document.createElement('div');
    form.className = 'ed-form';
    const field = (text, control) => {
      const row = document.createElement('div');
      row.className = 'ed-field';
      const l = document.createElement('label');
      l.textContent = text;
      row.append(l, control);
      form.appendChild(row);
      return row;
    };
    const apply = () => { this._onLayoutUpdate(this._layout); };

    const color = document.createElement('input');
    color.type = 'color';
    color.value = pg().bg_color ?? this._currentBgColor();
    color.addEventListener('input', () => { pg().bg_color = color.value; apply(); });
    field('Color', color);

    const imgBox = document.createElement('div');
    imgBox.style.cssText = 'display:flex;gap:6px;';
    const imgBtn = document.createElement('button');
    imgBtn.className = 'tb-btn';
    const clearImg = document.createElement('button');
    clearImg.className = 'tb-btn danger';
    clearImg.textContent = 'Clear';
    const file = document.createElement('input');
    file.type = 'file'; file.accept = 'image/*'; file.style.display = 'none';
    imgBox.append(clearImg, imgBtn, file);
    field('Image', imgBox);

    const dim = document.createElement('input');
    dim.type = 'range'; dim.min = 0; dim.max = 80; dim.step = 5;
    dim.value = Math.round((pg().bg_dim ?? this._layout.meta?.bg_dim ?? 0.3) * 100);
    dim.addEventListener('input', () => { pg().bg_dim = dim.value / 100; document.getElementById('dash-root').style.setProperty('--bg-dim', dim.value / 100); this._markUnsaved(); });
    const dimRow = field('Dim', dim);

    const sync = () => {
      const has = !!pg().bg_image;
      imgBtn.textContent = has ? 'Change' : 'Add image';
      clearImg.style.display = has ? '' : 'none';
      dimRow.style.display = has ? '' : 'none';
    };
    sync();
    clearImg.addEventListener('click', () => { delete pg().bg_image; sync(); apply(); });
    imgBtn.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      imgBtn.textContent = 'Uploading…'; imgBtn.disabled = true;
      try {
        const fd = new FormData();
        fd.append('file', f);
        const res = await authFetch(`${this._apiBase}/api/assets`, { method: 'POST', body: fd });
        if (!res.ok) throw new Error(await res.text());
        pg().bg_image = (await res.json()).url;
        apply();
      } catch (err) {
        this._toast(`✗ Upload failed: ${err.message}`, false);
      } finally {
        imgBtn.disabled = false; file.value = ''; sync();
      }
    });

    const reset = document.createElement('button');
    reset.className = 'ed-item';
    reset.innerHTML = '<span>Use the cluster background</span><small>Remove this page\'s own color and image</small>';
    reset.addEventListener('click', () => {
      const p = pg();
      delete p.bg_color; delete p.bg_image; delete p.bg_dim;
      document.getElementById('edit-popover')?.remove();
      apply();
    });
    form.appendChild(reset);
    this._openPopover(anchor, form, `Page background: ${page.name}`);
  }

  _uniquePageName(base) {
    const names = new Set(getPages(this._layout).map(p => p.name));
    let name = base, n = 2;
    while (names.has(name)) name = `${base} ${n++}`;
    return name;
  }

  _addPage(preset) {
    const layout = this._layout;
    stampPages(layout);
    const name = this._uniquePageName(preset.id === 'blank' ? 'Page' : preset.name);
    const id   = newPageId(layout, name);
    layout.pages.push({ id, name });
    layout.gauges.push(...preset.build(Theme.get(), id, layout));
    this._markUnsaved();
    this._switchPage(id);
  }

  _duplicatePage(page) {
    const layout = this._layout;
    stampPages(layout);
    const name = this._uniquePageName(`${page.name} copy`);
    const id   = newPageId(layout, name);
    const stamp = Date.now().toString(36);
    const copies = layout.gauges
      .filter(g => g.page === page.id)
      .map((g, i) => ({ ...JSON.parse(JSON.stringify(g)), id: `${g.type}_${stamp}${i}`, page: id }));
    layout.pages.push({ id, name });
    layout.gauges.push(...copies);
    this._markUnsaved();
    this._switchPage(id);
  }

  _movePage(page, delta) {
    const pages = stampPages(this._layout);
    const i = pages.findIndex(p => p.id === page.id), j = i + delta;
    if (i < 0 || j < 0 || j >= pages.length) return;
    [pages[i], pages[j]] = [pages[j], pages[i]];
    this._markUnsaved();
    this._renderPageBar();
  }

  async _deletePage(page) {
    const layout = this._layout;
    stampPages(layout);
    if (layout.pages.length < 2) return;
    const count = layout.gauges.filter(g => g.page === page.id).length;
    const msg = count
      ? `Delete page "${page.name}" and its ${count} widget${count === 1 ? '' : 's'}?`
      : `Delete page "${page.name}"?`;
    if (!await this._confirm(msg)) return;
    const idx = layout.pages.findIndex(p => p.id === page.id);
    layout.gauges = layout.gauges.filter(g => g.page !== page.id);
    layout.pages.splice(idx, 1);
    this._props.hide();
    this._selected = null;
    // The manager falls back to the first page if the current one is gone.
    this._onLayoutUpdate(layout);
  }

  _renamePage(anchor, page) {
    const input = document.createElement('input');
    input.className = 'page-tab-input';
    input.value = page.name;
    input.maxLength = 24;
    anchor.replaceWith(input);
    input.select();
    input.focus();
    let done = false;
    const finish = (commit) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      if (commit && v && v !== page.name) {
        stampPages(this._layout).find(p => p.id === page.id).name = v;
        this._markUnsaved();
      }
      this._renderPageBar();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  }

  _toast(msg, ok = true) {
    const t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = `
      position: fixed; top: 52px; left: 50%; transform: translateX(-50%);
      z-index: 9999;
      background: ${ok ? '#1a2e1a' : '#2e1a1a'};
      color: ${ok ? '#00e676' : '#ef5350'};
      border: 1px solid ${ok ? '#00e676' : '#ef5350'}44;
      padding: 10px 20px;
      border-radius: 8px;
      font-family: var(--font-mono);
      font-size: 14px;
      box-shadow: 0 4px 16px rgba(0,0,0,0.5);
      pointer-events: none;
      transition: opacity 0.4s;
    `;
    document.body.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; }, 2200);
    setTimeout(() => t.remove(), 2600);
  }

  _confirm(msg) {
    return new Promise(resolve => {
      document.getElementById('editor-confirm-modal')?.remove();
      const overlay = document.createElement('div');
      overlay.id = 'editor-confirm-modal';
      overlay.style.cssText = `
        position:fixed;inset:0;z-index:99999;
        background:rgba(0,0,0,0.55);
        display:flex;align-items:center;justify-content:center;
      `;
      const box = document.createElement('div');
      box.style.cssText = `
        background:#111316;border:1px solid rgba(255,255,255,0.18);
        border-radius:10px;padding:22px 24px;max-width:300px;width:90%;
        box-shadow:0 8px 32px rgba(0,0,0,0.7);
        font-family:var(--font-mono);color:#ccc;font-size:13px;
        line-height:1.5;display:flex;flex-direction:column;gap:16px;
      `;
      const msgEl = document.createElement('p');
      msgEl.style.margin = '0';
      msgEl.textContent = msg;
      const btnRow = document.createElement('div');
      btnRow.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';
      const cancelBtn = document.createElement('button');
      cancelBtn.className = 'tb-btn'; cancelBtn.textContent = 'Cancel';
      const okBtn = document.createElement('button');
      okBtn.className = 'tb-btn danger'; okBtn.textContent = 'Confirm';
      const done = (v) => { overlay.remove(); document.removeEventListener('keydown', keyH); resolve(v); };
      cancelBtn.addEventListener('click', () => done(false));
      okBtn.addEventListener('click',     () => done(true));
      const keyH = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); done(false); }
        if (e.key === 'Enter')  { e.preventDefault(); done(true); }
      };
      document.addEventListener('keydown', keyH);
      btnRow.append(cancelBtn, okBtn);
      box.append(msgEl, btnRow);
      overlay.appendChild(box);
      document.body.appendChild(overlay);
      okBtn.focus();
    });
  }

  // ── Export / Import / Load ─────────────────────────────────────────────────

  _exportLayout() {
    const name = this._layoutName ?? 'layout';
    const json = JSON.stringify(this._layout, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const a    = document.createElement('a');
    a.href     = URL.createObjectURL(blob);
    a.download = `${name}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    this._toast(`↓ Exported as ${name}.json`, true);
  }

  _importLayout(input) {
    const file = input.files[0];
    if (!file) return;
    input.value = '';   // reset so the same file can be re-imported
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const imported = JSON.parse(e.target.result);
        // Basic sanity check
        if (!imported.gauges || !imported.grid) {
          throw new Error('Missing required fields (gauges, grid)');
        }
        if (!await this._confirm(`Load layout "${imported.meta?.name ?? file.name}"? This will replace the current layout.`)) return;
        Object.keys(this._layout).forEach(k => delete this._layout[k]);
        Object.assign(this._layout, imported);
        this._props.hide();
        this._selected = null;
        this._snapshot = JSON.stringify(this._layout);
        this._onLayoutUpdate(this._layout);
        this._toast(`✓ Loaded "${file.name}"`, true);
      } catch (err) {
        this._toast(`✗ Invalid layout file: ${err.message}`, false);
      }
    };
    reader.readAsText(file);
  }

  async _showLayoutPicker(anchorBtn) {
    // Remove any existing picker
    document.getElementById('layout-picker-popup')?.remove();

    let layouts = [];
    try {
      const res = await fetch(`${this._apiBase}/api/layouts`);
      layouts   = await res.json();
    } catch {
      this._toast('✗ Could not reach server', false);
      return;
    }

    if (!layouts.length) {
      this._toast('No saved layouts found on server', true);
      return;
    }

    // Build a small popup positioned below the button
    const popup = document.createElement('div');
    popup.id = 'layout-picker-popup';
    popup.style.cssText = `
      position: fixed;
      z-index: 9999;
      background: #111316;
      border: 1px solid rgba(255,255,255,0.18);
      border-radius: 8px;
      padding: 6px 0;
      min-width: 180px;
      box-shadow: 0 6px 24px rgba(0,0,0,0.6);
      font-family: var(--font-mono);
      font-size: 13px;
    `;

    const rect = anchorBtn.getBoundingClientRect();
    popup.style.top  = `${rect.bottom + 6}px`;
    popup.style.left = `${rect.left}px`;

    const heading = document.createElement('div');
    heading.textContent = 'SAVED LAYOUTS';
    heading.style.cssText = 'padding:6px 14px 8px;font-size:10px;letter-spacing:.1em;color:#555;border-bottom:1px solid rgba(255,255,255,0.08);';
    popup.appendChild(heading);

    for (const name of layouts) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;';

      const item = document.createElement('div');
      item.textContent = name;
      item.style.cssText = `
        flex: 1; padding: 10px 16px;
        cursor: pointer;
        color: ${name === this._layoutName ? '#a98bff' : '#ccc'};
        background: ${name === this._layoutName ? 'rgba(0,230,118,0.06)' : 'transparent'};
      `;
      item.addEventListener('mouseenter', () => { item.style.background = 'rgba(255,255,255,0.06)'; });
      item.addEventListener('mouseleave', () => { item.style.background = name === this._layoutName ? 'rgba(0,230,118,0.06)' : 'transparent'; });
      item.addEventListener('click', async () => {
        popup.remove(); closeEsc();
        if (name === this._layoutName &&
            !await this._confirm(`Reload "${name}" from the server? Unsaved changes will be lost.`)) return;
        try {
          const res     = await fetch(`${this._apiBase}/api/layout/${name}`);
          const fetched = await res.json();
          Object.keys(this._layout).forEach(k => delete this._layout[k]);
          Object.assign(this._layout, fetched);
          this._props.hide();
          this._selected   = null;
          this._layoutName = name;
          this._snapshot   = JSON.stringify(this._layout);
          this._onLayoutUpdate(this._layout);
          this._toast(`✓ Loaded "${name}"`, true);
        } catch {
          this._toast(`✗ Failed to load "${name}"`, false);
        }
      });

      const delBtn = document.createElement('button');
      delBtn.textContent  = '✕';
      delBtn.title        = `Delete "${name}"`;
      delBtn.style.cssText = 'background:none;border:none;color:#555;font-size:14px;cursor:pointer;padding:4px 12px;line-height:1;flex-shrink:0;';
      delBtn.addEventListener('mouseenter', () => { delBtn.style.color = '#ef5350'; });
      delBtn.addEventListener('mouseleave', () => { delBtn.style.color = '#555'; });
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (name === this._layoutName) {
          this._toast('Cannot delete the currently loaded layout', false); return;
        }
        if (!await this._confirm(`Delete layout "${name}"? This cannot be undone.`)) return;
        try {
          await authFetch(`${this._apiBase}/api/layout/${name}`, { method: 'DELETE' });
          row.remove();
          this._toast(`✓ Deleted "${name}"`, true);
        } catch {
          this._toast(`✗ Failed to delete "${name}"`, false);
        }
      });

      row.append(item, delBtn);
      popup.appendChild(row);
    }

    // Close on click-outside or Escape
    const closePopup = () => { popup.remove(); document.removeEventListener('pointerdown', outsideClose); document.removeEventListener('keydown', escClose); };
    const outsideClose = (e) => { if (!popup.contains(e.target) && e.target !== anchorBtn) closePopup(); };
    const escClose     = (e) => { if (e.key === 'Escape') closePopup(); };
    const closeEsc = closePopup; // alias used inside click handlers above
    document.addEventListener('pointerdown', outsideClose);
    document.addEventListener('keydown', escClose);
    document.body.appendChild(popup);
  }
}
