/**
 * OpenGeo — GeoJSONLibraryView (Ring 2: 09-geojson-studio)
 *
 * Mixin providing the Local GeoJSON Library UI inside GeoJSON Studio:
 * - 1-click Save Full File with sha256 deduplication & emerald Saved state
 * - Save Selected Regions Only as a clean reusable preset
 * - Searchable slide-over Library drawer with Favorites, Rename, Delete & Stats
 * - Quick-Load favorite/recent cards inside the empty GeoJSON dropzone
 * Pure DOM creation (ZERO innerHTML).
 */
(function () {
  'use strict';

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function makeBtn(label, className, title, ariaLabel, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = label;
    if (title) btn.title = title;
    if (ariaLabel || title) btn.setAttribute('aria-label', ariaLabel || title);
    if (typeof onClick === 'function') btn.addEventListener('click', onClick);
    return btn;
  }

  const GeoJSONLibraryView = {
    _initLibraryView() {
      if (this._libInitialized) return;
      this._libInitialized = true;
      this._libEntries = [];
      this._libOpen = false;
      this._libFavOnly = false;
      this._libSearch = '';
      this._libCachedValidation = null;
      this._libCachedHash = '';

      const SvcClass = (typeof window !== 'undefined' && window.GeoJSONLibraryService) ||
        (typeof GeoJSONLibraryService !== 'undefined' ? GeoJSONLibraryService : null);
      this._libraryService = SvcClass ? new SvcClass() : null;

      this._libEls = {
        saveBtn: document.getElementById('geojson-save-library-btn'),
        saveLabel: document.getElementById('geojson-save-lib-label'),
        openBtn: document.getElementById('geojson-library-btn'),
        badge: document.getElementById('geojson-library-count-badge'),
        drawer: document.getElementById('geojson-library-drawer'),
        closeBtn: document.getElementById('geojson-lib-close-btn'),
        stats: document.getElementById('geojson-lib-stats'),
        search: document.getElementById('geojson-lib-search'),
        favFilter: document.getElementById('geojson-lib-fav-filter'),
        saveSelectedBtn: document.getElementById('geojson-lib-save-selected-btn'),
        list: document.getElementById('geojson-lib-list'),
        emptyQuick: document.getElementById('geojson-empty-library-quick')
      };

      const el = this._libEls;
      if (el.saveBtn) this._listen(el.saveBtn, 'click', () => this._saveCurrentToLibrary({ selectedOnly: false }));
      if (el.openBtn) this._listen(el.openBtn, 'click', () => this._toggleLibraryDrawer());
      if (el.closeBtn) this._listen(el.closeBtn, 'click', () => this._toggleLibraryDrawer(false));
      if (el.saveSelectedBtn) this._listen(el.saveSelectedBtn, 'click', () => this._saveCurrentToLibrary({ selectedOnly: true }));
      if (el.search) {
        this._listen(el.search, 'input', () => {
          this._libSearch = String(el.search.value || '').trim().toLowerCase();
          this._renderLibraryList();
        });
      }
      if (el.favFilter) {
        this._listen(el.favFilter, 'click', () => {
          this._libFavOnly = !this._libFavOnly;
          el.favFilter.classList.toggle('active', this._libFavOnly);
          el.favFilter.setAttribute('aria-pressed', this._libFavOnly ? 'true' : 'false');
          this._renderLibraryList();
        });
      }

      this._refreshLibrary();
    },

    _buildCurrentGeoJSONObject(selectedOnly) {
      if (!selectedOnly) {
        const raw = (this.validation && Array.isArray(this.validation.features)) ? this.validation.features : [];
        if (!raw.length) return null;
        return { type: 'FeatureCollection', features: raw };
      }
      const list = Array.isArray(this.features) ? this.features : [];
      const selectedRaw = [];
      for (let i = 0; i < list.length; i++) {
        if (list[i] && list[i].selected && list[i].rawFeature) {
          selectedRaw.push(list[i].rawFeature);
        }
      }
      if (!selectedRaw.length) return null;
      return { type: 'FeatureCollection', features: selectedRaw };
    },

    _getCurrentDatasetHash() {
      if (!this.validation || !Array.isArray(this.validation.features) || !this.validation.features.length) {
        this._libCachedValidation = null;
        this._libCachedHash = '';
        return '';
      }
      if (this._libCachedValidation === this.validation && this._libCachedHash) {
        return this._libCachedHash;
      }
      if (!this._libraryService || typeof this._libraryService.computeHash !== 'function') return '';
      const obj = this._buildCurrentGeoJSONObject(false);
      this._libCachedValidation = this.validation;
      this._libCachedHash = obj ? this._libraryService.computeHash(obj) : '';
      return this._libCachedHash;
    },

    _onLibraryDatasetChanged() {
      if (!this._libInitialized) this._initLibraryView();
      this._libCachedValidation = null;
      this._libCachedHash = '';
      this._syncLibrarySaveState();
      this._renderEmptyLibraryQuick();
    },

    async _refreshLibrary() {
      if (!this._libraryService || !this._libraryService.isAvailable()) return;
      try {
        this._libEntries = await this._libraryService.listEntries();
      } catch (_err) {
        this._libEntries = [];
      }
      this._syncLibraryBadge();
      this._syncLibrarySaveState();
      this._renderLibraryList();
      this._renderEmptyLibraryQuick();
    },

    _syncLibraryBadge() {
      const el = this._libEls;
      if (!el) return;
      const count = Array.isArray(this._libEntries) ? this._libEntries.length : 0;
      if (el.badge) {
        el.badge.textContent = String(count);
        el.badge.style.display = count > 0 ? 'inline-flex' : 'none';
      }
      if (el.stats) {
        let totalGz = 0;
        for (let i = 0; i < count; i++) totalGz += Number(this._libEntries[i].compressedBytes) || 0;
        el.stats.textContent = `${count} file${count === 1 ? '' : 's'} · ${formatBytes(totalGz)}`;
      }
    },

    _syncLibrarySaveState() {
      const el = this._libEls;
      if (!el) return;
      const total = (this.validation && Array.isArray(this.validation.features)) ? this.validation.features.length : 0;
      const hasData = total > 0 && Boolean(this._libraryService && this._libraryService.isAvailable());
      if (el.saveBtn) {
        el.saveBtn.style.display = hasData ? 'inline-flex' : 'none';
        if (hasData) {
          const hash = this._getCurrentDatasetHash();
          const saved = Boolean(hash && this._libEntries.some((e) => e && e.sha256 === hash));
          el.saveBtn.classList.toggle('is-saved', saved);
          el.saveBtn.title = saved
            ? 'Already saved in your Local GeoJSON Library'
            : 'Save current GeoJSON to your local reusable library';
          if (el.saveLabel) el.saveLabel.textContent = saved ? 'Saved' : 'Save';
        }
      }
      if (el.saveSelectedBtn) {
        const selCount = Array.isArray(this.features) ? this.features.filter((f) => f && f.selected).length : 0;
        const showSubset = hasData && selCount > 0 && selCount < total;
        el.saveSelectedBtn.style.display = showSubset ? 'inline-flex' : 'none';
        if (showSubset) {
          el.saveSelectedBtn.textContent = `Save Selected (${selCount})`;
        }
      }
    },

    _toggleLibraryDrawer(forceState) {
      const el = this._libEls;
      if (!el || !el.drawer) return;
      const next = typeof forceState === 'boolean' ? forceState : !this._libOpen;
      this._libOpen = next;
      el.drawer.style.display = next ? 'flex' : 'none';
      if (el.openBtn) el.openBtn.classList.toggle('active', next);
      if (next) {
        if (this.isListOpen && typeof this.togglePeekMode === 'function') this.togglePeekMode(false);
        if (this._regionDrawerOpen && typeof this._toggleRegionSearchDrawer === 'function') this._toggleRegionSearchDrawer(false);
        this._refreshLibrary();
      }
    },

    _emitToast(message, type = 'info') {
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
        globalEventBus.emit('toast:show', { message, type });
      }
    },

    async _saveCurrentToLibrary(options = {}) {
      if (!this._libraryService || !this._libraryService.isAvailable()) {
        this._emitToast('Local GeoJSON Library storage is unavailable.', 'error');
        return false;
      }
      const selectedOnly = Boolean(options && options.selectedOnly);
      const geojsonObj = this._buildCurrentGeoJSONObject(selectedOnly);
      if (!geojsonObj) {
        this._emitToast(selectedOnly ? 'Select at least one region first.' : 'No GeoJSON file loaded.', 'info');
        return false;
      }

      const rawBase = String((this.fileInfo && this.fileInfo.name) || 'GeoJSON').replace(/\.(geojson|json)$/i, '').trim() || 'GeoJSON';
      let chosenName = selectedOnly ? `${rawBase} (Selected)` : rawBase;
      const dialog = this.app && this.app.systemContext && this.app.systemContext.dialog;
      if (selectedOnly && dialog && typeof dialog.prompt === 'function') {
        const entered = await dialog.prompt({
          title: 'Save Selected Regions Preset',
          message: 'Name this reusable GeoJSON preset:',
          defaultValue: chosenName,
          confirmLabel: 'Save Preset',
          cancelLabel: 'Cancel'
        });
        if (!entered) return false;
        chosenName = entered;
      }

      try {
        const res = await this._libraryService.saveEntry(geojsonObj, {
          name: chosenName,
          explicitName: selectedOnly ? chosenName : undefined,
          originalFileName: (this.fileInfo && this.fileInfo.name) || `${chosenName}.geojson`,
          isSubset: selectedOnly
        });
        await this._refreshLibrary();
        if (res.deduplicated) {
          this._emitToast(`Already in Library: ${res.entry.name}`, 'info');
        } else {
          this._emitToast(`Saved to Library: ${res.entry.name} (${formatBytes(res.entry.compressedBytes)})`, 'success');
        }
        return true;
      } catch (err) {
        this._emitToast(`Could not save to Library: ${err && err.message ? err.message : err}`, 'error');
        return false;
      }
    },

    async _loadFromLibrary(entryId) {
      if (!this._libraryService || !entryId) return false;
      try {
        const loaded = await this._libraryService.loadEntry(entryId);
        const validator = this.app && this.app.geoJSONValidator;
        const validation = validator
          ? validator.parse(loaded.data, { sourceBytes: loaded.rawBytes })
          : { ok: true, data: loaded.data, features: loaded.data.features || [loaded.data], stats: {} };
        if (!validation.ok) {
          this._emitToast(validation.error && validation.error.message || 'Invalid saved GeoJSON.', 'error');
          return false;
        }
        this.loadValidatedDataset(
          validation,
          { name: `${loaded.entry.name}.geojson`, size: loaded.rawBytes },
          { uploadAsNew: true }
        );
        this._toggleLibraryDrawer(false);
        this._emitToast(`Loaded from Library: ${loaded.entry.name}`, 'success');
        await this._refreshLibrary();
        return true;
      } catch (err) {
        this._emitToast(`Failed to load from Library: ${err && err.message ? err.message : err}`, 'error');
        return false;
      }
    },

    async _renameLibraryEntry(entry) {
      const dialog = this.app && this.app.systemContext && this.app.systemContext.dialog;
      if (!dialog || typeof dialog.prompt !== 'function') return;
      const next = await dialog.prompt({
        title: 'Rename Library GeoJSON',
        message: 'Enter a new name:',
        defaultValue: entry.name || '',
        confirmLabel: 'Rename',
        cancelLabel: 'Cancel'
      });
      if (!next || next.trim() === entry.name) return;
      try {
        await this._libraryService.renameEntry(entry.id, next);
        await this._refreshLibrary();
      } catch (err) {
        this._emitToast(`Rename failed: ${err && err.message ? err.message : err}`, 'error');
      }
    },

    async _deleteLibraryEntry(entry) {
      const dialog = this.app && this.app.systemContext && this.app.systemContext.dialog;
      if (dialog && typeof dialog.confirm === 'function') {
        const ok = await dialog.confirm({
          title: 'Delete Saved GeoJSON',
          message: `Remove "${entry.name}" from your Local GeoJSON Library? Existing After Effects layers will not be affected.`,
          confirmLabel: 'Delete',
          cancelLabel: 'Cancel',
          danger: true
        });
        if (!ok) return;
      }
      try {
        await this._libraryService.deleteEntry(entry.id);
        await this._refreshLibrary();
        this._emitToast(`Removed from Library: ${entry.name}`, 'info');
      } catch (err) {
        this._emitToast(`Delete failed: ${err && err.message ? err.message : err}`, 'error');
      }
    },

    _renderLibraryList() {
      const container = this._libEls && this._libEls.list;
      if (!container) return;
      while (container.firstChild) container.removeChild(container.firstChild);

      const q = this._libSearch;
      const filtered = (this._libEntries || []).filter((e) => {
        if (!e) return false;
        if (this._libFavOnly && !e.favorite) return false;
        if (!q) return true;
        return String(e.name || '').toLowerCase().indexOf(q) !== -1 ||
          String(e.originalFileName || '').toLowerCase().indexOf(q) !== -1 ||
          String(e.geometrySummary || '').toLowerCase().indexOf(q) !== -1;
      });

      if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'geojson-lib-empty';
        empty.textContent = (this._libEntries || []).length
          ? 'No saved GeoJSON matches your filter.'
          : 'Your library is empty. Upload a GeoJSON file and click "Save".';
        container.appendChild(empty);
        return;
      }

      for (let i = 0; i < filtered.length; i++) {
        const entry = filtered[i];
        const card = document.createElement('div');
        card.className = 'geojson-lib-card';

        const top = document.createElement('div');
        top.className = 'geojson-lib-card-top';
        const title = document.createElement('span');
        title.className = 'geojson-lib-card-name';
        title.textContent = entry.name || 'Saved GeoJSON';
        title.title = entry.originalFileName || entry.name || '';
        top.appendChild(title);

        const meta = document.createElement('div');
        meta.className = 'geojson-lib-card-meta';
        meta.textContent = `${entry.featureCount || 0} ${entry.geometrySummary || 'features'} · ${formatBytes(entry.compressedBytes)}`;

        const actions = document.createElement('div');
        actions.className = 'geojson-lib-card-actions';
        actions.appendChild(makeBtn('Load', 'geojson-lib-action-btn geojson-lib-btn-primary', 'Load this GeoJSON into Studio', 'Load GeoJSON', () => this._loadFromLibrary(entry.id)));
        actions.appendChild(makeBtn(entry.favorite ? '★' : '☆', `geojson-lib-action-btn${entry.favorite ? ' is-fav' : ''}`, entry.favorite ? 'Remove favorite' : 'Pin as favorite', 'Toggle favorite', async () => {
          await this._libraryService.toggleFavorite(entry.id);
          await this._refreshLibrary();
        }));
        actions.appendChild(makeBtn('✎', 'geojson-lib-action-btn', 'Rename saved GeoJSON', 'Rename GeoJSON', () => this._renameLibraryEntry(entry)));
        actions.appendChild(makeBtn('×', 'geojson-lib-action-btn geojson-lib-btn-danger', 'Delete from library', 'Delete GeoJSON', () => this._deleteLibraryEntry(entry)));

        card.appendChild(top);
        card.appendChild(meta);
        card.appendChild(actions);
        container.appendChild(card);
      }
    },

    _renderEmptyLibraryQuick() {
      const wrap = this._libEls && this._libEls.emptyQuick;
      if (!wrap) return;
      while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
      const entries = (this._libEntries || []).slice(0, 6);
      if (!entries.length || (this.features && this.features.length > 0)) {
        wrap.style.display = 'none';
        return;
      }
      const label = document.createElement('div');
      label.className = 'geojson-empty-lib-title';
      label.textContent = 'Or load from your Local Library:';
      wrap.appendChild(label);

      const grid = document.createElement('div');
      grid.className = 'geojson-empty-lib-grid';
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const chip = makeBtn(
          `${entry.favorite ? '★ ' : ''}${entry.name}`,
          'geojson-empty-lib-chip',
          `${entry.featureCount || 0} ${entry.geometrySummary || 'features'} · ${formatBytes(entry.compressedBytes)}`,
          `Load ${entry.name}`,
          () => this._loadFromLibrary(entry.id)
        );
        grid.appendChild(chip);
      }
      wrap.appendChild(grid);
      wrap.style.display = 'flex';
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = GeoJSONLibraryView;
  }
  if (typeof window !== 'undefined') {
    window.GeoJSONLibraryView = GeoJSONLibraryView;
  }
})();

