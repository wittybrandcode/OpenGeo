/** GeoJSON Studio — Virtual Feature Table, Filters, Sidebar & Choropleth (Ring 2: 09-geojson-studio) */
(function () {
  'use strict';

  const VIRTUAL_ROW_HEIGHT = 34;
  const VIRTUAL_BUFFER = 5;
  const VIRTUAL_MIN_WINDOW = 22;

  const GeoJSONTableView = {
    _bindTableDelegation(tbody) {
      this._listen(tbody, 'change', (e) => {
        const target = e.target;
        if (!target || !target.classList || !target.classList.contains('geojson-feat-check')) return;
        const tr = target.closest('tr[data-raw-index]');
        if (!tr) return;
        const rawIndex = parseInt(tr.getAttribute('data-raw-index'), 10);
        const item = this._findFeatureByRawIndex(rawIndex);
        if (!item) return;
        item.selected = Boolean(target.checked);
        tr.classList.toggle('excluded', !item.selected);
        if (this._activeSelectionFilter !== 'all') {
          this._applyFilters({ preserveScroll: true });
        }
        this._updateStats();
        this._syncMapPreview();
        if (typeof this._scheduleGeoJSONLivePatch === 'function') this._scheduleGeoJSONLivePatch({ immediate: true });
      });

      this._listen(tbody, 'input', (e) => {
        const target = e.target;
        if (!target || !target.classList || !target.classList.contains('geojson-feat-color')) return;
        const tr = target.closest('tr[data-raw-index]');
        if (!tr) return;
        const rawIndex = parseInt(tr.getAttribute('data-raw-index'), 10);
        const item = this._findFeatureByRawIndex(rawIndex);
        if (!item) return;
        item.fillColor = target.value;
        delete item._preChoroplethFillColor;
        this._syncMapPreview();
        this._renderSelectedSidebar();
        this._scheduleGeoJSONLivePatch();
      });

      this._listen(tbody, 'click', (e) => {
        const target = e.target;
        const btn = target && target.closest ? target.closest('button') : null;
        const tr = target && target.closest ? target.closest('tr[data-raw-index]') : null;
        if (!btn || !tr) return;
        e.stopPropagation();
        const rawIndex = parseInt(tr.getAttribute('data-raw-index'), 10);
        if (btn.classList.contains('geojson-eye-btn')) {
          this._togglePreviewVisibility(rawIndex, tr, btn);
        } else if (btn.classList.contains('geojson-locate-btn')) {
          this._zoomToFeature(rawIndex, tr);
        } else if (btn.classList.contains('geojson-isolate-btn')) {
          this.isolateFeature(rawIndex);
        } else if (btn.classList.contains('geojson-del-btn')) {
          this._deleteFeatureByRawIndex(rawIndex);
        }
      });

      this._listen(tbody, 'mouseover', (e) => {
        const tr = e.target && e.target.closest ? e.target.closest('tr[data-raw-index]') : null;
        if (!tr) return;
        const rawIndex = parseInt(tr.getAttribute('data-raw-index'), 10);
        if (this._hoveredRawIndex === rawIndex) return;
        this._hoveredRawIndex = rawIndex;
        this._highlightFeatureOnMap(rawIndex);
      });

      this._listen(tbody, 'mouseleave', () => {
        this._hoveredRawIndex = null;
        this._highlightedRawIndex = -1;
        this._clearMapHover();
      });
    },

    _hasActiveFilter() {
      return this._activeTypeFilter !== 'all' ||
        this._activeSelectionFilter !== 'all' ||
        Boolean(String(this._searchQuery || '').trim());
    },

    _categoryForType(geometryType) {
      const t = String(geometryType || '').toLowerCase();
      if (t.includes('polygon')) return 'polygon';
      if (t.includes('line')) return 'line';
      if (t.includes('point')) return 'point';
      return 'other';
    },

    _findFeatureByRawIndex(rawIndex) {
      for (let i = 0; i < this.features.length; i++) {
        if (this.features[i].rawIndex === rawIndex) return this.features[i];
      }
      return null;
    },

    _matchesFilters(item, query, geomCat, selFilter) {
      if (geomCat && geomCat !== 'all' && item.geomCategory !== geomCat) return false;
      if (selFilter === 'selected' && !item.selected) return false;
      if (selFilter === 'excluded' && item.selected) return false;
      if (!query) return true;
      const haystack = item.searchKey || `${String(item.name || '').toLowerCase()} ${String(item.isoCode || '').toLowerCase()} ${String(item.geometryType || '').toLowerCase()}`;
      return haystack.includes(query);
    },

    _setTypeFilter(geomCat, options = {}) {
      this._activeTypeFilter = geomCat || 'all';
      if (this._elements.typeFilter) {
        const pills = this._elements.typeFilter.querySelectorAll('[data-geom]');
        pills.forEach((pill) => {
          pill.classList.toggle('active', pill.getAttribute('data-geom') === this._activeTypeFilter);
        });
      }
      if (!options.skipApply) {
        this._applyFilters();
      }
    },

    _filterFeatures(query) {
      this._searchQuery = String(query || '');
      this._applyFilters();
    },

    _applyFilters(options = {}) {
      const q = String(this._searchQuery || '').toLowerCase().trim();
      const cat = this._activeTypeFilter || 'all';
      const sel = this._activeSelectionFilter || 'all';
      const filtered = [];
      for (let i = 0; i < this.features.length; i++) {
        if (this._matchesFilters(this.features[i], q, cat, sel)) {
          filtered.push(this.features[i]);
        }
      }
      this._filteredFeatures = filtered;
      if (!options.preserveScroll && this._elements.tableContainer) {
        this._elements.tableContainer.scrollTop = 0;
      }
      this._renderRows();
    },

    _renderRows() {
      if (!this._filteredFeatures.length && !this._hasActiveFilter() && this.features.length) {
        this._filteredFeatures = this.features.slice();
      }
      this._renderVisibleWindow();
    },

    _renderVisibleWindow() {
      const tbody = this._elements.tbody;
      if (!tbody) return;
      while (tbody.firstChild) tbody.removeChild(tbody.firstChild);

      const list = this._filteredFeatures;
      if (!list.length) {
        const emptyTr = document.createElement('tr');
        const emptyTd = document.createElement('td');
        emptyTd.colSpan = 5;
        emptyTd.style.textAlign = 'center';
        emptyTd.style.color = '#9ca3af';
        emptyTd.style.padding = '16px 8px';
        emptyTd.textContent = 'No matching GeoJSON components.';
        emptyTr.appendChild(emptyTd);
        tbody.appendChild(emptyTr);
        return;
      }

      const tc = this._elements.tableContainer;
      const scrollTop = tc ? (tc.scrollTop || 0) : 0;
      const clientHeight = tc && tc.clientHeight ? tc.clientHeight : (VIRTUAL_MIN_WINDOW * VIRTUAL_ROW_HEIGHT);
      const visibleCount = Math.max(VIRTUAL_MIN_WINDOW, Math.ceil(clientHeight / VIRTUAL_ROW_HEIGHT));
      const start = Math.max(0, Math.floor(scrollTop / VIRTUAL_ROW_HEIGHT) - VIRTUAL_BUFFER);
      const end = Math.min(list.length, start + visibleCount + VIRTUAL_BUFFER * 2);

      const frag = document.createDocumentFragment();
      if (start > 0) {
        const topSpacer = document.createElement('tr');
        topSpacer.className = 'geojson-vscroll-spacer';
        const td = document.createElement('td');
        td.colSpan = 5;
        td.style.height = `${start * VIRTUAL_ROW_HEIGHT}px`;
        topSpacer.appendChild(td);
        frag.appendChild(topSpacer);
      }

      for (let i = start; i < end; i++) {
        frag.appendChild(this._createFeatureRow(list[i]));
      }

      const remaining = list.length - end;
      if (remaining > 0) {
        const bottomSpacer = document.createElement('tr');
        bottomSpacer.className = 'geojson-vscroll-spacer';
        const td = document.createElement('td');
        td.colSpan = 5;
        td.style.height = `${remaining * VIRTUAL_ROW_HEIGHT}px`;
        bottomSpacer.appendChild(td);
        frag.appendChild(bottomSpacer);
      }

      tbody.appendChild(frag);
    },

    _createFeatureRow(item) {
      const tr = document.createElement('tr');
      tr.setAttribute('data-raw-index', String(item.rawIndex));
      tr.setAttribute('data-geom', item.geomCategory || 'other');
      if (!item.selected) tr.classList.add('excluded');
      if (item.previewVisible === false) tr.classList.add('geojson-preview-hidden');
      if (item.rawIndex === this._highlightedRawIndex) tr.classList.add('geojson-row-highlighted');

      const tdCheck = document.createElement('td');
      tdCheck.className = 'geojson-cell-check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'geojson-feat-check';
      cb.checked = item.selected;
      cb.title = 'Include this component in import';
      tdCheck.appendChild(cb);

      const tdColor = document.createElement('td');
      tdColor.className = 'geojson-cell-color';
      const colorInput = document.createElement('input');
      colorInput.type = 'color';
      colorInput.className = 'geojson-feat-color';
      colorInput.value = item.fillColor;
      colorInput.title = 'Change component color';
      tdColor.appendChild(colorInput);

      const tdName = document.createElement('td');
      tdName.className = 'geojson-cell-name';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = item.name;
      tdName.appendChild(nameSpan);
      if (item.isoCode) {
        const isoSmall = document.createElement('small');
        isoSmall.textContent = `ISO: ${item.isoCode}`;
        tdName.appendChild(isoSmall);
      }

      const tdPts = document.createElement('td');
      tdPts.className = 'geojson-cell-pts';
      tdPts.textContent = `${item.geometryType} • ${item.vertexCount.toLocaleString()}`;

      const tdActions = document.createElement('td');
      tdActions.className = 'geojson-cell-actions';

      const eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.className = `geojson-row-btn geojson-eye-btn ${item.previewVisible !== false ? 'eye-active' : 'eye-off'}`;
      eyeBtn.title = item.previewVisible !== false ? 'Hide component on map preview' : 'Show component on map preview';
      eyeBtn.setAttribute('aria-label', eyeBtn.title);
      eyeBtn.appendChild(this._createRowIconSvg(item.previewVisible !== false ? 'eye' : 'eye-off'));

      const locateBtn = document.createElement('button');
      locateBtn.type = 'button';
      locateBtn.className = 'geojson-row-btn geojson-locate-btn';
      locateBtn.title = 'Zoom map to this component';
      locateBtn.setAttribute('aria-label', 'Zoom map to this component');
      locateBtn.appendChild(this._createRowIconSvg('crosshair'));

      const isolateBtn = document.createElement('button');
      isolateBtn.type = 'button';
      isolateBtn.className = 'geojson-row-btn geojson-isolate-btn';
      isolateBtn.title = 'Select ONLY this component';
      isolateBtn.setAttribute('aria-label', 'Select only this component');
      isolateBtn.appendChild(this._createRowIconSvg('target'));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'geojson-del-btn';
      delBtn.title = 'Remove this component from import list';
      delBtn.setAttribute('aria-label', 'Remove this component');
      delBtn.appendChild(this._createRowIconSvg('x'));

      tdActions.appendChild(eyeBtn);
      tdActions.appendChild(locateBtn);
      tdActions.appendChild(isolateBtn);
      tdActions.appendChild(delBtn);

      tr.appendChild(tdCheck);
      tr.appendChild(tdColor);
      tr.appendChild(tdName);
      tr.appendChild(tdPts);
      tr.appendChild(tdActions);
      return tr;
    },

    _togglePreviewVisibility(rawIndex, tr, btn) {
      const item = this._findFeatureByRawIndex(rawIndex);
      if (!item) return;
      item.previewVisible = item.previewVisible === false;
      tr.classList.toggle('geojson-preview-hidden', !item.previewVisible);
      btn.classList.toggle('eye-active', item.previewVisible);
      btn.classList.toggle('eye-off', !item.previewVisible);
      while (btn.firstChild) btn.removeChild(btn.firstChild);
      btn.appendChild(this._createRowIconSvg(item.previewVisible ? 'eye' : 'eye-off'));
      btn.title = item.previewVisible ? 'Hide component on map preview' : 'Show component on map preview';
      btn.setAttribute('aria-label', btn.title);
      this._syncMapPreview();
    },

    _zoomToFeature(rawIndex, tr) {
      const item = this._findFeatureByRawIndex(rawIndex);
      if (!item || !item.rawFeature) return;
      this._highlightedRawIndex = rawIndex;
      if (this.engine && typeof this.engine.computeCameraFramingForFeatures === 'function') {
        const framing = this.engine.computeCameraFramingForFeatures(
          [item.rawFeature],
          this._modalViewport.width || 480,
          this._modalViewport.height || 360
        );
        if (framing) {
          this._modalViewport.centerLat = framing.lat;
          this._modalViewport.centerLng = framing.lon;
          this._modalViewport.zoom = Math.max(1, Math.min(18, framing.zoom));
          this._scheduleMapRender();
          this._scheduleTileRequests();
        }
      }
      this._flashHighlightedRow(tr);
      this._highlightFeatureOnMap(rawIndex);
    },

    _flashHighlightedRow(tr) {
      if (!this._elements.tbody || !tr) return;
      const prev = this._elements.tbody.querySelectorAll('tr.geojson-row-highlighted');
      prev.forEach((row) => {
        if (row !== tr) row.classList.remove('geojson-row-highlighted');
      });
      tr.classList.add('geojson-row-highlighted');
    },

    _deleteFeatureByRawIndex(rawIndex) {
      const idx = this.features.findIndex((f) => f.rawIndex === rawIndex);
      if (idx < 0) return;
      this.features.splice(idx, 1);
      if (this._hoveredRawIndex === rawIndex) this._hoveredRawIndex = null;
      if (this._highlightedRawIndex === rawIndex) {
        this._highlightedRawIndex = -1;
        this._clearMapHover();
      }
      this._applyFilters({ preserveScroll: true });
      this._updateStats();
      this._syncMapPreview();
    },

    _deleteFeature(index) {
      if (index >= 0 && index < this.features.length) {
        this._deleteFeatureByRawIndex(this.features[index].rawIndex);
      }
    },

    _syncMapPreview() {
      const total = Math.max(this._rawFeatureCount, this.features.length);
      const states = new Array(total);
      for (let i = 0; i < total; i++) {
        states[i] = { selected: false, previewVisible: false, fillColor: '#10b981' };
      }
      for (let i = 0; i < this.features.length; i++) {
        const item = this.features[i];
        const rIdx = Number.isInteger(item.rawIndex) ? item.rawIndex : i;
        states[rIdx] = {
          selected: Boolean(item.selected),
          previewVisible: item.previewVisible !== false,
          fillColor: item.fillColor || '#10b981',
          strokeColor: item.strokeColor
        };
      }
      const showExcluded = !this._elements.optShowExcluded || this._elements.optShowExcluded.checked;
      if (this._modalLayer && typeof this._modalLayer.setFeatureStates === 'function') {
        this._modalLayer.setFeatureStates(states, { showExcluded });
        this._scheduleMapRender();
      } else if (this.app && this.app.geoJSONLayer && typeof this.app.geoJSONLayer.setFeatureStates === 'function') {
        this.app.geoJSONLayer.setFeatureStates(states, { showExcluded });
      }
    },

    _updateFooterSummary(selectedCount, totalCount) {
      if (!this._elements.footerStatus) return;
      const sel = selectedCount !== undefined ? selectedCount : this.features.filter(f => f.selected).length;
      const tot = totalCount !== undefined ? totalCount : this.features.length;
      this._elements.footerStatus.textContent = sel > 0
        ? `Selected ${sel}/${tot} • Click map to toggle`
        : `0/${tot} selected — Click components on the map to pick`;
    },

    _updateStats() {
      const totalFeats = this.features.length;
      let selectedCount = 0;
      let totalPts = 0;
      let selectedPts = 0;
      for (let i = 0; i < totalFeats; i++) {
        const f = this.features[i];
        totalPts += f.vertexCount;
        if (f.selected) {
          selectedCount++;
          selectedPts += f.vertexCount;
        }
      }

      if (this._elements.statFeatures) this._elements.statFeatures.textContent = totalFeats.toString();
      if (this._elements.statPoints) this._elements.statPoints.textContent = totalPts.toLocaleString();
      if (this._elements.statSelected) this._elements.statSelected.textContent = selectedCount.toString();

      if (this._elements.importBtnLabel) {
        if (this.activeMode === 'bloc') {
          this._elements.importBtnLabel.textContent = `Apply & Merge (${selectedCount})`;
        } else {
          this._elements.importBtnLabel.textContent = `Apply GeoJSON (${selectedCount})`;
        }
      }
      if (this._elements.importBtn) {
        this._elements.importBtn.disabled = selectedCount === 0;
      }
      this._updateFooterSummary(selectedCount, totalFeats);
      this._renderSelectedSidebar();

      if (this._elements.lodContainer) {
        while (this._elements.lodContainer.firstChild) {
          this._elements.lodContainer.removeChild(this._elements.lodContainer.firstChild);
        }
        const badge = document.createElement('span');
        if (selectedPts > 4000) {
          badge.className = 'geojson-lod-badge warning';
          badge.title = 'Over 4,000 points. Auto-simplification is recommended to prevent AE slowdown.';
          badge.appendChild(this._createRowIconSvg('alert'));
          badge.appendChild(document.createTextNode(` High Point Count: ${selectedPts.toLocaleString()} (Auto-LOD Recommended)`));
          if (this._elements.optSimplify && !this._userTouchedSimplify) {
            this._elements.optSimplify.checked = true;
          }
        } else {
          badge.className = 'geojson-lod-badge safe';
          badge.appendChild(this._createRowIconSvg('check'));
          badge.appendChild(document.createTextNode(` Safe Complexity: ${selectedPts.toLocaleString()} pts`));
        }
        this._elements.lodContainer.appendChild(badge);
      }
      this._syncOptionChipStates();
    },

    _highlightFeatureOnMap(rawIndexOrIndex) {
      const item = this._findFeatureByRawIndex(rawIndexOrIndex) || this.features[rawIndexOrIndex];
      if (!item || !item.rawFeature) return;
      const targetLayer = this._modalLayer || (this.app && this.app.geoJSONLayer);
      if (targetLayer && typeof targetLayer.highlightFeature === 'function') {
        const target = Number.isInteger(item.rawIndex) ? item.rawIndex : item.rawFeature;
        targetLayer.highlightFeature(target);
        if (this._modalLayer) this._scheduleMapRender();
      }
    },

    _clearMapHover() {
      const targetLayer = this._modalLayer || (this.app && this.app.geoJSONLayer);
      if (targetLayer && typeof targetLayer.clearHighlight === 'function') {
        targetLayer.clearHighlight();
        if (this._modalLayer) this._scheduleMapRender();
      }
    },


    setMode(mode) {
      this.activeMode = mode;
      const el = this._elements;
      if (el.modeSeparate && el.modeBloc) {
        if (mode === 'bloc') {
          el.modeBloc.classList.add('active');
          el.modeSeparate.classList.remove('active');
          const radioBloc = el.modeBloc.querySelector('input[type="radio"]');
          if (radioBloc) radioBloc.checked = true;
          if (el.blocSettings) el.blocSettings.classList.add('visible');
        } else {
          el.modeSeparate.classList.add('active');
          el.modeBloc.classList.remove('active');
          const radioSep = el.modeSeparate.querySelector('input[type="radio"]');
          if (radioSep) radioSep.checked = true;
          if (el.blocSettings) el.blocSettings.classList.remove('visible');
        }
      }
      this._updateStats();
    },

    _triggerFileBrowse() {
      if (this.app && this.app.toolbarController && typeof this.app.toolbarController.promptGeoJSONFile === 'function') {
        this.app.toolbarController.promptGeoJSONFile();
        return;
      }
      const input = typeof document !== 'undefined' ? document.getElementById('geojson-file-input') : null;
      if (input) input.click();
    },

    togglePeekMode(forceState) {
      this.isListOpen = typeof forceState === 'boolean' ? forceState : !this.isListOpen;
      if (this._elements.overlay) {
        this._elements.overlay.classList.toggle('geojson-list-open', this.isListOpen);
      }
      if (this._elements.peekBtn) {
        this._elements.peekBtn.classList.toggle('active', this.isListOpen);
        this._elements.peekBtn.title = this.isListOpen
          ? 'Hide all GeoJSON features catalog drawer'
          : `Browse & search all GeoJSON components (${this.features.length})`;
      }
      if (this.isListOpen) {
        if (this._libOpen && typeof this._toggleLibraryDrawer === 'function') this._toggleLibraryDrawer(false);
        if (this._regionDrawerOpen && typeof this._toggleRegionSearchDrawer === 'function') this._toggleRegionSearchDrawer(false);
        this._renderVisibleWindow();
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => this._resizeModalCanvas());
      }
    },

    _toggleBoxSelectMode(force) {
      this.boxSelectMode = typeof force === 'boolean' ? force : !this.boxSelectMode;
      if (this._elements.mapBoxBtn) {
        this._elements.mapBoxBtn.classList.toggle('active', this.boxSelectMode);
      }
      if (this._elements.mapCanvas) {
        this._elements.mapCanvas.style.cursor = this.boxSelectMode ? 'crosshair' : 'grab';
      }
    },

    selectAll(selected) {
      const next = Boolean(selected);
      const targets = this._filteredFeatures.length || this._hasActiveFilter() ? this._filteredFeatures : this.features;
      for (let i = 0; i < targets.length; i++) {
        targets[i].selected = next;
      }
      this._applyFilters({ preserveScroll: true });
      this._updateStats();
      this._syncMapPreview();
      if (typeof this._scheduleGeoJSONLivePatch === 'function') this._scheduleGeoJSONLivePatch({ immediate: true });
    },

    invertSelection() {
      const targets = this._filteredFeatures.length || this._hasActiveFilter() ? this._filteredFeatures : this.features;
      for (let i = 0; i < targets.length; i++) {
        targets[i].selected = !targets[i].selected;
      }
      this._applyFilters({ preserveScroll: true });
      this._updateStats();
      this._syncMapPreview();
      if (typeof this._scheduleGeoJSONLivePatch === 'function') this._scheduleGeoJSONLivePatch({ immediate: true });
    },

    isolateFeature(rawIndex) {
      const target = this._findFeatureByRawIndex(rawIndex);
      if (!target) return false;
      for (let i = 0; i < this.features.length; i++) {
        this.features[i].selected = (this.features[i].rawIndex === rawIndex);
      }
      this._highlightedRawIndex = rawIndex;
      this._applyFilters({ preserveScroll: true });
      this._updateStats();
      this._syncMapPreview();
      if (this.engine && typeof this.engine.computeCameraFramingForFeatures === 'function' && target.rawFeature) {
        const framing = this.engine.computeCameraFramingForFeatures(
          [target.rawFeature],
          this._modalViewport.width || 480,
          this._modalViewport.height || 400
        );
        if (framing) {
          this._modalViewport.centerLat = framing.lat;
          this._modalViewport.centerLng = framing.lon;
          this._modalViewport.zoom = framing.zoom;
          this._scheduleMapRender();
          this._scheduleTileRequests();
        }
      }
      this._highlightFeatureOnMap(rawIndex);
      if (typeof this._scheduleGeoJSONLivePatch === 'function') this._scheduleGeoJSONLivePatch({ immediate: true });
      return true;
    },

    highlightFromMap(rawIndex) {
      if (this._highlightedRawIndex === rawIndex) return;
      this._highlightedRawIndex = rawIndex;
      if (rawIndex < 0) {
        this._clearMapHover();
        this._updateFooterSummary();
        if (this._elements.mapHoverBadge) {
          this._elements.mapHoverBadge.textContent = 'Click component to select • Drag to pan • Shift+Drag box select';
        }
        return;
      }
      const item = this._findFeatureByRawIndex(rawIndex);
      this._highlightFeatureOnMap(rawIndex);
      if (item) {
        const text = `${item.name} (${item.geometryType}) — ${item.selected ? 'Selected (click to remove)' : 'Unselected (click to select)'}`;
        if (this._elements.footerStatus) this._elements.footerStatus.textContent = text;
        if (this._elements.mapHoverBadge) this._elements.mapHoverBadge.textContent = text;
      }
    },

    toggleFeatureByIndex(rawIndex) {
      const item = this._findFeatureByRawIndex(rawIndex);
      if (!item) return false;
      item.selected = !item.selected;
      this._highlightedRawIndex = rawIndex;

      if (this._activeSelectionFilter !== 'all') {
        this._applyFilters({ preserveScroll: true });
      } else {
        const filteredPos = this._filteredFeatures.indexOf(item);
        if (filteredPos >= 0 && this._elements.tableContainer) {
          const tc = this._elements.tableContainer;
          const rowTop = filteredPos * VIRTUAL_ROW_HEIGHT;
          const viewH = tc.clientHeight || 220;
          if (rowTop < tc.scrollTop || rowTop + VIRTUAL_ROW_HEIGHT > tc.scrollTop + viewH) {
            tc.scrollTop = Math.max(0, rowTop - viewH / 2 + VIRTUAL_ROW_HEIGHT / 2);
          }
        }
        this._renderVisibleWindow();
      }

      this._updateStats();
      this._syncMapPreview();
      this._highlightFeatureOnMap(rawIndex);
      if (this._elements.footerStatus) {
        this._elements.footerStatus.textContent = `${item.name} — ${item.selected ? 'Selected' : 'Removed'}`;
      }
      if (this._elements.mapHoverBadge) {
        this._elements.mapHoverBadge.textContent = `${item.name} (${item.geometryType}) — ${item.selected ? 'Selected' : 'Unselected'}`;
      }
      if (typeof this._scheduleGeoJSONLivePatch === 'function') this._scheduleGeoJSONLivePatch({ immediate: true });
      return item.selected;
    },

    _syncOptionChipStates() {
      const el = this._elements;
      if (el.optShowExcludedBtn && el.optShowExcluded) el.optShowExcludedBtn.classList.toggle('active', Boolean(el.optShowExcluded.checked));
      if (el.optLabelsBtn && el.optLabels) el.optLabelsBtn.classList.toggle('active', Boolean(el.optLabels.checked));
      if (el.optUprightBtn && el.optUpright) el.optUprightBtn.classList.toggle('active', Boolean(el.optUpright.checked));
      if (el.optFitCameraBtn && el.optFitCamera) el.optFitCameraBtn.classList.toggle('active', Boolean(el.optFitCamera.checked));
      if (el.optSimplifyBtn && el.optSimplify) el.optSimplifyBtn.classList.toggle('active', Boolean(el.optSimplify.checked));
    },

    _formatBytes(bytes) {
      if (!bytes || bytes <= 0) return '0 B';
      const k = 1024;
      const sizes = ['B', 'KB', 'MB'];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
    },


    _escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GeoJSONTableView };
  }
  if (typeof window !== 'undefined') {
    window.GeoJSONTableView = GeoJSONTableView;
  }
})();
