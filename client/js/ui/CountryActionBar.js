/**
 * OpenGeo — CountryActionBar (Ring 2: 06-search-atlas)
 *
 * Floating Fill-Only action bar rendered inside `.map-container` whenever one
 * or more offline countries are selected via map click or SearchPanel. Supports
 * instant 10m draw, high-resolution Studio 10m draw, batch multi-country draw,
 * zoom-to-selection, and Escape dismissal.
 */
(function () {
  'use strict';

  function hasOpenBlockingModal() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return false;
    const modals = document.querySelectorAll('.og-studio-overlay.visible, .geojson-modal-overlay.visible, #project-maps-modal.visible, #vector-style-modal.visible, #merge-vector-modal.visible, #opengeo-dialog.visible, .cm-overlay.visible');
    if (modals && modals.length > 0) return true;
    const ids = ['comp-settings-modal', 'provider-settings-modal', 'spatial-pin-modal', 'route-arc-modal', 'path-studio-modal', 'geojson-import-modal', 'og-color-palette-modal', 'og-label-studio-modal', 'opengeo-dialog'];
    for (let i = 0; i < ids.length; i++) {
      const el = document.getElementById(ids[i]);
      if (el && (el.classList.contains('visible') || (el.style && el.style.display && el.style.display !== 'none'))) {
        return true;
      }
    }
    return false;
  }

  class CountryActionBar {
    constructor(app) {
      this.app = app || {};
      this.barEl = null;
      this._selected = [];
      this._drawing = false;
      this._bound = false;
      this._cleanups = [];
      this._highlightUnsub = null;
    }

    _listen(target, eventName, handler, options) {
      if (!target || typeof target.addEventListener !== 'function') return;
      if (this.app.lifecycle && typeof this.app.lifecycle.listen === 'function') {
        const unsub = this.app.lifecycle.listen(target, eventName, handler, options);
        if (typeof unsub === 'function') this._cleanups.push(unsub);
        return;
      }
      target.addEventListener(eventName, handler, options);
      this._cleanups.push(() => target.removeEventListener(eventName, handler, options));
    }

    bind() {
      if (this._bound || typeof document === 'undefined') return;
      this.barEl = document.getElementById('search-country-bar');
      if (!this.barEl) return;
      this._bound = true;

      this._listen(this.barEl, 'click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('button[data-action]') : null;
        if (!btn || this._drawing) return;
        const action = btn.getAttribute('data-action');
        if (action === 'draw') this._handleDraw(false);
        else if (action === 'draw-studio') this._handleDraw(true);
        else if (action === 'regions') this._handleRegions();
        else if (action === 'draw-all') this._handleDrawAll();
        else if (action === 'zoom') this._handleZoom();
        else if (action === 'clear') this._handleClear();
      });

      this._listen(document, 'keydown', (e) => {
        if (!e || e.key !== 'Escape') return;
        if (!this._selected.length || this._drawing) return;
        if (hasOpenBlockingModal()) return;
        this._handleClear();
        e.preventDefault();
      });

      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.on === 'function') {
        this._highlightUnsub = globalEventBus.on('search:countryHighlight', () => {
          const hl = this.app.countryHighlightLayer;
          if (!hl || typeof hl.getSelectedCountries !== 'function') return;
          this.update(hl.getSelectedCountries());
        });
      }
    }

    _formatLabel(entry) {
      const c = (entry && entry.country) || {};
      const nameAr = (c.nameAr || '').trim();
      const nameEn = (c.name || entry.iso3 || '').trim();
      if (nameAr && nameEn && nameAr !== nameEn) return `${nameAr} · ${nameEn}`;
      return nameAr || nameEn || entry.iso3 || 'Country';
    }

    _makeButton(label, action, className, title) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = className;
      btn.setAttribute('data-action', action);
      btn.textContent = label;
      if (title) btn.title = title;
      if (this._drawing) btn.disabled = true;
      return btn;
    }

    update(selectedEntries) {
      if (!this.barEl && typeof document !== 'undefined') {
        this.barEl = document.getElementById('search-country-bar');
      }
      const list = Array.isArray(selectedEntries) ? selectedEntries.filter(Boolean) : [];
      this._selected = list;
      if (!this.barEl) return;

      while (this.barEl.firstChild) this.barEl.removeChild(this.barEl.firstChild);

      if (!list.length) {
        this.barEl.style.display = 'none';
        return;
      }

      const info = document.createElement('div');
      info.className = 'search-country-bar-info';

      const actions = document.createElement('div');
      actions.className = 'search-country-bar-actions';

      if (list.length === 1) {
        const entry = list[0];
        const titleEl = document.createElement('span');
        titleEl.className = 'search-country-bar-name';
        titleEl.textContent = this._formatLabel(entry);
        info.appendChild(titleEl);

        const isoEl = document.createElement('span');
        isoEl.className = 'search-country-bar-iso';
        isoEl.textContent = entry.iso3 || '';
        info.appendChild(isoEl);

        actions.appendChild(this._makeButton('+ Draw', 'draw', 'search-country-btn search-country-btn-primary', 'Draw local 10m country outline in After Effects'));
        actions.appendChild(this._makeButton('Studio 10m', 'draw-studio', 'search-country-btn', 'Draw high-resolution Studio 10m outline'));
        actions.appendChild(this._makeButton('Regions', 'regions', 'search-country-btn', 'Download states / provinces GeoJSON and open in GeoJSON Studio'));
        actions.appendChild(this._makeButton('Zoom', 'zoom', 'search-country-btn', 'Fit camera to country bounds'));
        actions.appendChild(this._makeButton('×', 'clear', 'search-country-btn search-country-btn-close', 'Clear selection (Esc)'));
      } else {
        const countEl = document.createElement('span');
        countEl.className = 'search-country-bar-name';
        countEl.textContent = `${list.length} Countries`;
        info.appendChild(countEl);

        const codes = list.slice(0, 4).map((e) => e.iso3).join(', ') + (list.length > 4 ? '…' : '');
        const isoEl = document.createElement('span');
        isoEl.className = 'search-country-bar-iso';
        isoEl.textContent = codes;
        info.appendChild(isoEl);

        actions.appendChild(this._makeButton(`+ Draw All (${list.length})`, 'draw-all', 'search-country-btn search-country-btn-primary', 'Draw all selected countries as AE layers'));
        actions.appendChild(this._makeButton('Zoom', 'zoom', 'search-country-btn', 'Fit camera to all selected countries'));
        actions.appendChild(this._makeButton('Clear', 'clear', 'search-country-btn', 'Clear selection (Esc)'));
      }

      this.barEl.appendChild(info);
      this.barEl.appendChild(actions);
      this.barEl.style.display = 'flex';
    }

    async _runWithBusy(label, taskFn) {
      const overlay = this.app && this.app.busyOverlay;
      if (overlay && typeof overlay.run === 'function') {
        return overlay.run(label, taskFn);
      }
      return taskFn({ update: () => {} });
    }

    async _handleDraw(useStudio10m) {
      if (this._drawing || !this._selected.length) return;
      const vm = this.app && this.app.vectorMapManager;
      if (!vm) return;
      const entry = this._selected[0];
      const label = this._formatLabel(entry);
      this._drawing = true;
      this.update(this._selected);
      try {
        await this._runWithBusy(
          useStudio10m ? `Drawing Studio 10m: ${label}...` : `Drawing country: ${label}...`,
          async () => {
            if (useStudio10m && typeof vm.drawStudioCountryOutlineFromSearch === 'function') {
              await vm.drawStudioCountryOutlineFromSearch({ countryCode: entry.iso3 });
            } else if (typeof vm.drawCountryOutlineFromSearch === 'function') {
              await vm.drawCountryOutlineFromSearch({ countryCode: entry.iso3 });
            }
          }
        );
      } catch (_err) {
        // Error toast already emitted by VectorMapManager
      } finally {
        this._drawing = false;
        this.update(this._selected);
      }
    }

    _handleRegions() {
      if (this._drawing || !this._selected.length) return;
      const entry = this._selected[0];
      if (!entry || !entry.iso3) return;
      const c = entry.country || {};
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
        globalEventBus.emit('geojson:loadCountryRegions', {
          iso3: entry.iso3,
          name: c.name || entry.iso3,
          nameAr: c.nameAr || '',
          level: 'ADM1'
        });
      }
    }

    async _handleDrawAll() {
      if (this._drawing || !this._selected.length) return;
      const vm = this.app && this.app.vectorMapManager;
      if (!vm || typeof vm.drawCountryOutlineFromSearch !== 'function') return;
      const snapshot = this._selected.slice();
      this._drawing = true;
      this.update(this._selected);
      let drawnCount = 0;
      try {
        await this._runWithBusy(`Drawing ${snapshot.length} countries...`, async (ctrl) => {
          for (let i = 0; i < snapshot.length; i++) {
            const entry = snapshot[i];
            const name = this._formatLabel(entry);
            if (ctrl && typeof ctrl.update === 'function') {
              ctrl.update(`Drawing ${i + 1}/${snapshot.length}: ${name}...`, Math.round(((i + 0.5) / snapshot.length) * 100));
            }
            try {
              await vm.drawCountryOutlineFromSearch({ countryCode: entry.iso3 });
              drawnCount++;
            } catch (_itemErr) {
              // Continue drawing remaining countries
            }
          }
        });
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', {
            message: `Finished drawing ${drawnCount}/${snapshot.length} selected countries.`,
            type: drawnCount === snapshot.length ? 'success' : 'info'
          });
        }
      } finally {
        this._drawing = false;
        this.update(this._selected);
      }
    }

    _handleZoom() {
      const hl = this.app && this.app.countryHighlightLayer;
      if (hl && typeof hl.zoomToSelection === 'function' && hl.zoomToSelection(48)) {
        if (this.app.previewController) this.app.previewController.scheduleRender();
      }
    }

    _handleClear() {
      const hl = this.app && this.app.countryHighlightLayer;
      if (hl && typeof hl.clearSelection === 'function') {
        hl.clearSelection();
      }
      this.update([]);
      if (this.app.previewController) this.app.previewController.scheduleRender();
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('ui:status', { message: 'Country selection cleared.', isError: false });
      }
    }

    dispose() {
      if (typeof this._highlightUnsub === 'function') {
        this._highlightUnsub();
        this._highlightUnsub = null;
      }
      while (this._cleanups.length) {
        try { this._cleanups.pop()(); } catch (_e) {}
      }
      this._selected = [];
      this._bound = false;
      this.barEl = null;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CountryActionBar;
  }
  if (typeof window !== 'undefined') {
    window.CountryActionBar = CountryActionBar;
  }
})();

