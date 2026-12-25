/** GeoJSON Studio — Selected Sidebar, Choropleth & Live-Patch (Ring 2: 09-geojson-studio) */
(function () {
  'use strict';

  const GeoJSONSidebarChoropleth = {
    _bindSelectedSidebarDelegation(listEl) {
      this._listen(listEl, 'click', (e) => {
        const target = e.target;
        const removeBtn = target && target.closest ? target.closest('.geojson-sel-remove') : null;
        const row = target && target.closest ? target.closest('[data-raw-index]') : null;
        if (!row) return;
        const rawIndex = parseInt(row.getAttribute('data-raw-index'), 10);
        if (removeBtn) {
          e.stopPropagation();
          const item = this._findFeatureByRawIndex(rawIndex);
          if (item && item.selected) {
            item.selected = false;
            if (this._highlightedRawIndex === rawIndex) this._highlightedRawIndex = -1;
            this._applyFilters({ preserveScroll: true });
            this._updateStats();
            this._syncMapPreview();
            if (typeof this._scheduleGeoJSONLivePatch === 'function') this._scheduleGeoJSONLivePatch({ immediate: true });
          }
          return;
        }
        if (target && target.closest && target.closest('.geojson-sel-info')) {
          this._zoomToFeature(rawIndex, null);
        }
      });

      this._listen(listEl, 'input', (e) => {
        const target = e.target;
        if (!target || !target.classList || !target.classList.contains('geojson-sel-color')) return;
        const row = target.closest('[data-raw-index]');
        if (!row) return;
        const rawIndex = parseInt(row.getAttribute('data-raw-index'), 10);
        const item = this._findFeatureByRawIndex(rawIndex);
        if (!item) return;
        item.fillColor = target.value;
        delete item._preChoroplethFillColor;
        this._syncMapPreview();
        this._renderVisibleWindow();
        this._scheduleGeoJSONLivePatch();
      });
    },

    _createTrashSvg() {
      if (typeof document.createElementNS !== 'function') return null;
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      const p1 = document.createElementNS(ns, 'path'); p1.setAttribute('d', 'M3 6h18');
      const p2 = document.createElementNS(ns, 'path'); p2.setAttribute('d', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6');
      const p3 = document.createElementNS(ns, 'path'); p3.setAttribute('d', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2');
      svg.appendChild(p1);
      svg.appendChild(p2);
      svg.appendChild(p3);
      return svg;
    },

    _renderSelectedSidebar() {
      const listEl = this._elements.selectedList;
      if (!listEl) return;
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

      const selected = [];
      for (let i = 0; i < this.features.length; i++) {
        if (this.features[i].selected) selected.push(this.features[i]);
      }

      if (this._elements.selectedSidebarCount) {
        this._elements.selectedSidebarCount.textContent = String(selected.length);
      }
      if (this._elements.selectedClearBtn) {
        this._elements.selectedClearBtn.disabled = selected.length === 0;
      }

      if (!selected.length) {
        const empty = document.createElement('div');
        empty.className = 'geojson-selected-empty';
        empty.textContent = 'Click regions on the map to select them for import.';
        listEl.appendChild(empty);
        return;
      }

      const frag = document.createDocumentFragment();
      for (let i = 0; i < selected.length; i++) {
        const item = selected[i];
        const row = document.createElement('div');
        row.className = 'geojson-sel-row';
        row.setAttribute('data-raw-index', String(item.rawIndex));

        const colorInput = document.createElement('input');
        colorInput.type = 'color';
        colorInput.className = 'geojson-sel-color';
        colorInput.value = item.fillColor || '#10b981';
        colorInput.title = 'Change region color';

        const info = document.createElement('div');
        info.className = 'geojson-sel-info';
        info.title = `${item.name} (${item.geometryType} • ${item.vertexCount} pts) — Click to zoom`;

        const nameEl = document.createElement('span');
        nameEl.className = 'geojson-sel-name';
        nameEl.textContent = item.name;

        const metaEl = document.createElement('span');
        metaEl.className = 'geojson-sel-meta';
        metaEl.textContent = `${item.geometryType} • ${item.vertexCount.toLocaleString()} pts`;

        info.appendChild(nameEl);
        info.appendChild(metaEl);

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'geojson-sel-remove';
        removeBtn.title = `Remove ${item.name} from selection`;
        removeBtn.setAttribute('aria-label', `Remove ${item.name}`);
        const svg = this._createTrashSvg();
        if (svg) removeBtn.appendChild(svg);
        else removeBtn.textContent = 'Remove';

        row.appendChild(colorInput);
        row.appendChild(info);
        row.appendChild(removeBtn);
        frag.appendChild(row);
      }
      listEl.appendChild(frag);
    },


    _populateChoroplethControls(rawFeatures) {
      const bar = this._elements.choroplethBar;
      const propSel = this._elements.choroplethProp;
      const legendEl = this._elements.choroplethLegend;
      this._choroplethSummary = null;
      if (!bar || !propSel) return;
      while (propSel.firstChild) propSel.removeChild(propSel.firstChild);
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = 'None (Custom Colors)';
      propSel.appendChild(noneOpt);
      const numericProps = (this.engine && typeof this.engine.detectNumericProperties === 'function')
        ? this.engine.detectNumericProperties(rawFeatures)
        : [];
      if (!numericProps.length) {
        bar.style.display = 'none';
        if (legendEl) legendEl.textContent = '';
        return;
      }
      numericProps.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.key;
        opt.textContent = `${p.key} (${p.min}..${p.max})`;
        propSel.appendChild(opt);
      });
      bar.style.display = 'flex';
      if (legendEl) legendEl.textContent = 'Select numeric property to shade';
    },

    _applyChoroplethRamp() {
      const propSel = this._elements.choroplethProp;
      const rampSel = this._elements.choroplethRamp;
      const modeSel = this._elements.choroplethMode;
      const legendEl = this._elements.choroplethLegend;
      const propKey = propSel ? propSel.value : '';
      if (!propKey || !this.engine || typeof this.engine.computeChoroplethColors !== 'function') {
        this._choroplethSummary = null;
        if (legendEl) legendEl.textContent = '';
        let restored = false;
        for (let i = 0; i < this.features.length; i++) {
          if (this.features[i]._preChoroplethFillColor) {
            this.features[i].fillColor = this.features[i]._preChoroplethFillColor;
            delete this.features[i]._preChoroplethFillColor;
            restored = true;
          }
        }
        if (restored) {
          this._renderRows();
          this._syncMapPreview();
          this._renderSelectedSidebar();
          this._scheduleGeoJSONLivePatch({ immediate: true });
        }
        return;
      }
      const rawFeatures = this.features.map(f => f.rawFeature);
      const rampId = (rampSel && rampSel.value) || 'emerald';
      const mode = (modeSel && modeSel.value) || 'linear';
      const customRamp = rampId === 'active-palette' && this.app && this.app.systemContext && this.app.systemContext.palette && typeof this.app.systemContext.palette.getChoropleth === 'function' ? this.app.systemContext.palette.getChoropleth() : null;
      const result = this.engine.computeChoroplethColors(rawFeatures, propKey, rampId, mode, customRamp);
      for (let i = 0; i < this.features.length && i < result.colors.length; i++) {
        if (!this.features[i]._preChoroplethFillColor) {
          this.features[i]._preChoroplethFillColor = this.features[i].fillColor;
        }
        this.features[i].fillColor = result.colors[i];
      }
      this._choroplethSummary = result;
      if (legendEl) legendEl.textContent = `${result.min.toLocaleString()} -> ${result.max.toLocaleString()}`;
      this._renderRows();
      this._syncMapPreview();
      this._scheduleGeoJSONLivePatch({ immediate: true });
      this._renderSelectedSidebar();
    },

    selectAlongScene() {
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (!scene || typeof GeoJSONSceneMatcher === 'undefined' || !this.features.length) return 0;
      const prims = scene.getActiveSceneGeoPrimitives(this._editingFeatureId);
      const hits = GeoJSONSceneMatcher.findMatchingFeatures(this.features, prims);
      if (!hits.length) {
        if (typeof globalEventBus !== 'undefined') globalEventBus.emit('toast:show', { message: 'No GeoJSON regions intersect active project Arcs, Paths, or Pins.', type: 'info' });
        return 0;
      }
      const hitSet = new Set(hits);
      this.features.forEach((f, idx) => { f.selected = hitSet.has(idx); });
      this._applyFilters({ preserveScroll: true });
      this._updateStats();
      this._syncMapPreview();
      if (typeof this._scheduleGeoJSONLivePatch === 'function') this._scheduleGeoJSONLivePatch({ immediate: true });
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', { message: `Selected ${hits.length} region${hits.length === 1 ? '' : 's'} along active project routes & pins.`, type: 'success' });
      }
      return hits.length;
    },


    _computeGeoJSONStructuralSig() {
      const selIdx = [];
      for (let i = 0; i < this.features.length; i++) if (this.features[i].selected) selIdx.push(Number.isInteger(this.features[i].rawIndex) ? this.features[i].rawIndex : i);
      return `${this.activeMode}|${this._elements && this._elements.optSimplify && !this._elements.optSimplify.checked ? 0 : 1}|${selIdx.join(',')}`;
    },
    _canGeoJSONLivePatch() {
      const item = this._editingFeatureId && this._loadedStructuralSig && this.app && this.app.featureRegistry ? this.app.featureRegistry.get(this._editingFeatureId) : null;
      if (!item || !item.hostPresent) return false;
      const curSig = this._computeGeoJSONStructuralSig();
      if (curSig === this._loadedStructuralSig) return true;
      const lp = String(this._loadedStructuralSig).split('|');
      const cp = curSig.split('|');
      if (lp.length < 3 || cp.length < 3 || lp[0] !== cp[0] || lp[1] !== cp[1]) return false;
      if (lp[0] === 'separate' && lp[2]) {
        const layers = item.previewPayload && Array.isArray(item.previewPayload.layers) ? item.previewPayload.layers : [];
        if (layers.length > 0 && !layers.some(l => l && l.perFeatureStyle === true)) return false;
        const importedSet = new Set(lp[2].split(',').filter(Boolean));
        const curSel = cp[2].split(',').filter(Boolean);
        return curSel.length > 0 && curSel.every(id => importedSet.has(id));
      }
      return false;
    },
    _scheduleGeoJSONLivePatch(opts = {}) {
      const app = this.app, fid = this._editingFeatureId, lp = app && app.systemContext && app.systemContext.livePatch;
      if (!fid || !this.isOpen || !lp || !lp.isEnabled() || !app.activeCompId) return;
      const canPatch = this._canGeoJSONLivePatch();
      if (lp.setRebuildNeeded) lp.setRebuildNeeded(`geojson:${fid}`, !canPatch);
      if (!canPatch) return;
      lp.schedule(`geojson:${fid}`, async () => {
        if (this._editingFeatureId !== fid || !this._canGeoJSONLivePatch() || !app.featureManager) return false;
        const selected = this.features.filter(f => f.selected);
        if (!selected.length) return false;
        const loadedParts = String(this._loadedStructuralSig || '').split('|');
        const loadedIds = loadedParts[2] ? loadedParts[2].split(',').filter(Boolean).map(Number) : [];
        const isSubsetSeparate = this.activeMode === 'separate' && loadedIds.length > 0;
        const patchMetas = isSubsetSeparate
          ? loadedIds.map(rIdx => this._findFeatureByRawIndex(rIdx)).filter(Boolean)
          : selected;
        const createLabels = this._elements.optLabels ? this._elements.optLabels.checked : true, standUpright = this._elements.optUpright ? Boolean(this._elements.optUpright.checked) : false;
        const blocName = this._elements.blocName ? this._elements.blocName.value.trim() : 'Unified Bloc', blocColor = this._elements.blocColor ? this._elements.blocColor.value : '#10b981';
        const importConfig = { mode: this.activeMode, editingFeatureId: fid, selectedFeatures: patchMetas.map(s => s.rawFeature), featureMetas: patchMetas, createLabels, standUpright, blocName, blocColor, autoSimplify: this._elements.optSimplify ? this._elements.optSimplify.checked : true };
        const featCtx = app && app.systemContext && app.systemContext.features;
        const previewPayload = featCtx && typeof featCtx.buildGeoJSONPreviewPayload === 'function'
          ? featCtx.buildGeoJSONPreviewPayload(this.validation, (this.fileInfo && this.fileInfo.name) || 'GeoJSON', { importConfig })
          : null;
        if (!previewPayload) return false;
        if (isSubsetSeparate && Array.isArray(previewPayload.layers)) {
          const selSet = new Set(selected.map(s => Number.isInteger(s.rawIndex) ? s.rawIndex : -1));
          const visByMeta = patchMetas.map(m => selSet.has(Number.isInteger(m.rawIndex) ? m.rawIndex : -1));
          for (const l of previewPayload.layers) {
            if (l && l.perFeatureStyle === true && Array.isArray(l.features)) {
              for (let fi = 0; fi < l.features.length && fi < visByMeta.length; fi++) {
                l.features[fi].visible = visByMeta[fi];
              }
            }
          }
        }
        const ok = await app.featureManager.patchGeoJSONStylesLive(fid, previewPayload, { showLabel: createLabels, standUpright });
        if (ok && lp.setRebuildNeeded) lp.setRebuildNeeded(`geojson:${fid}`, false);
        if (ok && typeof app.featureManager.saveGeoJSONStudioSource === 'function') {
          try {
            const nextState = typeof this._buildStudioState === 'function'
              ? this._buildStudioState(selected)
              : { mode: this.activeMode, selectedIndices: selected.map(s => s.rawIndex), createLabels, standUpright, blocName, blocColor };
            await app.featureManager.saveGeoJSONStudioSource(fid, this.validation, this.fileInfo, nextState);
          } catch (_psErr) {}
        }
        return ok;
      }, opts);
    },
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GeoJSONSidebarChoropleth };
  }
  if (typeof window !== 'undefined') {
    window.GeoJSONSidebarChoropleth = GeoJSONSidebarChoropleth;
  }
})();
