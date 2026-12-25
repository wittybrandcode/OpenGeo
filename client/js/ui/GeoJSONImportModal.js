/**
 * OpenGeo GeoJSON Interactive Map Import Modal Controller (v2.0.0)
 * Self-contained Split-Pane Modal:
 * - Built-in Interactive Web Mercator Preview Map (<canvas id="geojson-modal-map-canvas">)
 * - Instant GeoJSONLayer Mercator LOD compilation, graticule & TileManager tile backdrop
 * - Click-to-select, Shift/Box-Select marquee, pan & cursor-anchored wheel zoom
 * - Virtualized component picker (handles 5,000+ features effortlessly)
 */

(function (root, factory) {
  const exported = factory();
  if (typeof window !== 'undefined' && window) {
    window.GeoJSONImportModal = exported;
    if (typeof root !== 'undefined' && root) root.GeoJSONImportModal = exported;
  } else if (typeof self !== 'undefined' && self) {
    self.GeoJSONImportModal = exported;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VIRTUAL_ROW_HEIGHT = 34;
  const VIRTUAL_BUFFER = 5;
  const VIRTUAL_MIN_WINDOW = 22;

  class GeoJSONImportModal {
    constructor(app) {
      this.app = app;
      this.engine = (typeof window !== 'undefined' && window.GeoJSONEngine) ||
        (typeof global !== 'undefined' && global.GeoJSONEngine) ||
        (typeof GeoJSONEngine !== 'undefined' ? GeoJSONEngine : null);

      this.isOpen = false;
      this.isListOpen = false;
      this.boxSelectMode = false;
      this.validation = null;
      this.fileInfo = null;
      this.features = [];
      this._filteredFeatures = [];
      this._rawFeatureCount = 0;
      this._activeTypeFilter = 'all';
      this._activeSelectionFilter = 'all';
      this._searchQuery = '';
      this._hoveredRawIndex = null;
      this._highlightedRawIndex = -1;
      this._userTouchedSimplify = false;
      this._filterDebounceTimer = null;
      this._scrollRafId = null;
      this._mapRenderRafId = null;
      this._hoverMapRafId = null;
      this._pendingHoverPt = null;
      this._tileRequestTimer = null;
      this._unsubscribeTileLoad = null;
      this._resizeObserver = null;
      this._modalDrag = null;
      this.activeMode = 'separate';
      this._editingFeatureId = null;
      this._availableMaps = [];
      this._pendingUploadAsNew = false;
      this._onConfirmPromise = null;
      this._resolveConfirm = null;
      this._rejectConfirm = null;

      this._modalViewport = this._createModalViewport();
      const LayerClass = (typeof window !== 'undefined' && window.GeoJSONLayer) ||
        (typeof global !== 'undefined' && global.GeoJSONLayer) ||
        (typeof GeoJSONLayer !== 'undefined' ? GeoJSONLayer : null);
      this._modalLayer = LayerClass ? new LayerClass(this._modalViewport, null, { silent: true }) : null;

      this._elements = {}; this._domCleanups = []; this._bound = false;
      if (typeof this._bindAdminRegionsBus === 'function') this._bindAdminRegionsBus();
    }

    _listen(target, event, handler, options) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(event, handler, options);
      this._domCleanups.push(() => {
        if (typeof target.removeEventListener === 'function') {
          target.removeEventListener(event, handler, options);
        }
      });
    }

    _cacheDom() {
      if (this._bound) return;
      this._elements.overlay = document.getElementById('geojson-import-modal');
      if (!this._elements.overlay) return;

      this._elements.panel = this._elements.overlay.querySelector('.geojson-modal-panel');
      this._elements.title = document.getElementById('geojson-modal-title');
      this._elements.subtitle = document.getElementById('geojson-modal-file-subtitle');
      this._elements.openFileBtn = document.getElementById('geojson-open-file-btn');
      this._elements.activeMapSelect = document.getElementById('geojson-active-map-select');
      this._elements.editModeBadge = document.getElementById('geojson-edit-mode-badge');
      this._elements.emptyDropzone = document.getElementById('geojson-empty-dropzone');
      this._elements.emptyTitle = document.getElementById('geojson-empty-title');
      this._elements.emptyDesc = document.getElementById('geojson-empty-desc');
      this._elements.dropzoneBrowseBtn = document.getElementById('geojson-dropzone-browse-btn');
      this._elements.peekBtn = document.getElementById('geojson-peek-btn');
      this._elements.closeBtn = document.getElementById('geojson-modal-close');
      this._elements.cancelBtn = document.getElementById('geojson-btn-cancel');
      this._elements.importBtn = document.getElementById('geojson-btn-import');
      this._elements.importBtnLabel = document.getElementById('geojson-import-btn-label');
      this._elements.statFeatures = document.getElementById('geojson-stat-features');
      this._elements.statPoints = document.getElementById('geojson-stat-points');
      this._elements.statSelected = document.getElementById('geojson-stat-selected');
      this._elements.lodContainer = document.getElementById('geojson-lod-badge-container');
      this._elements.filterInput = document.getElementById('geojson-filter-input');
      this._elements.typeFilter = document.getElementById('geojson-type-filter');
      this._elements.selectionFilter = document.getElementById('geojson-selection-filter');
      this._elements.selectAllBtn = document.getElementById('geojson-select-all');
      this._elements.deselectAllBtn = document.getElementById('geojson-deselect-all');
      this._elements.invertBtn = document.getElementById('geojson-invert-selection');
      this._elements.selectAlongSceneBtn = document.getElementById('geojson-select-along-scene-btn');
      this._elements.tableContainer = this._elements.overlay.querySelector('.geojson-table-container');
      this._elements.tbody = document.getElementById('geojson-features-tbody');
      this._elements.modeSeparate = document.getElementById('geojson-mode-opt-separate');
      this._elements.modeBloc = document.getElementById('geojson-mode-opt-bloc');
      this._elements.blocSettings = document.getElementById('geojson-bloc-settings');
      this._elements.blocName = document.getElementById('geojson-bloc-name');
      this._elements.blocColor = document.getElementById('geojson-bloc-color');
      this._elements.optShowExcluded = document.getElementById('geojson-opt-show-excluded');
      this._elements.optShowExcludedBtn = document.getElementById('geojson-opt-show-excluded-btn');
      this._elements.optLabels = document.getElementById('geojson-opt-labels');
      this._elements.optLabelsBtn = document.getElementById('geojson-opt-labels-btn');
      this._elements.optUpright = document.getElementById('geojson-opt-upright');
      this._elements.optUprightBtn = document.getElementById('geojson-opt-upright-btn');
      this._elements.optFitCamera = document.getElementById('geojson-opt-fit-camera');
      this._elements.optFitCameraBtn = document.getElementById('geojson-opt-fit-camera-btn');
      this._elements.optSimplify = document.getElementById('geojson-opt-simplify');
      this._elements.optSimplifyBtn = document.getElementById('geojson-opt-simplify-container');
      this._elements.selectedSidebar = document.getElementById('geojson-selected-sidebar');
      this._elements.selectedSidebarCount = document.getElementById('geojson-selected-sidebar-count');
      this._elements.selectedList = document.getElementById('geojson-selected-list');
      this._elements.selectedCollapseBtn = document.getElementById('geojson-selected-collapse-btn');
      this._elements.selectedClearBtn = document.getElementById('geojson-selected-clear-btn');
      this._elements.choroplethBar = document.getElementById('geojson-choropleth-bar');
      this._elements.choroplethProp = document.getElementById('geojson-choropleth-prop');
      this._elements.choroplethRamp = document.getElementById('geojson-choropleth-ramp');
      this._elements.choroplethMode = document.getElementById('geojson-choropleth-mode');
      this._elements.choroplethLegend = document.getElementById('geojson-choropleth-legend');
      this._elements.footerStatus = document.getElementById('geojson-footer-status');

      // Modal Interactive Map Elements
      this._elements.mapPane = document.getElementById('geojson-modal-map-pane');
      this._elements.mapCanvas = document.getElementById('geojson-modal-map-canvas');
      this._elements.selectBox = document.getElementById('geojson-modal-select-box');
      this._elements.mapFitBtn = document.getElementById('geojson-map-fit-btn');
      this._elements.mapBoxBtn = document.getElementById('geojson-map-box-btn');
      this._elements.mapZoomInBtn = document.getElementById('geojson-map-zoom-in');
      this._elements.mapZoomOutBtn = document.getElementById('geojson-map-zoom-out');
      this._elements.sceneRefsBtn = document.getElementById('geojson-scene-refs-btn');
      this._elements.mapHoverBadge = document.getElementById('geojson-map-hover-badge');

      this._bindEvents();
      this._bound = true;
    }

    _bindEvents() {
      const el = this._elements;
      this._listen(el.openFileBtn, 'click', () => {
        this._pendingUploadAsNew = true;
        this._triggerFileBrowse();
      });
      this._listen(el.dropzoneBrowseBtn, 'click', () => {
        // If empty dropzone is shown in legacy missing-source edit mode, keep editingFeatureId so re-uploading relinks it
        this._pendingUploadAsNew = !this._editingFeatureId;
        this._triggerFileBrowse();
      });
      if (el.activeMapSelect) {
        this._listen(el.activeMapSelect, 'change', (e) => {
          const nextId = e && e.target ? String(e.target.value || '') : '';
          if (nextId) this._switchActiveGeoJSONMap(nextId);
        });
      }
      this._listen(el.peekBtn, 'click', () => this.togglePeekMode());
      if (el.selectAlongSceneBtn) {
        this._listen(el.selectAlongSceneBtn, 'click', () => this.selectAlongScene && this.selectAlongScene());
      }
      if (el.sceneRefsBtn) {
        this._listen(el.sceneRefsBtn, 'click', () => {
          const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
          if (scene && typeof scene.togglePopover === 'function') {
            scene.togglePopover(el.sceneRefsBtn, {
              excludeFeatureId: this._editingFeatureId,
              onFitScene: () => this._fitProjectScene && this._fitProjectScene()
            });
          }
        });
      }
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.on === 'function' && !this._scenePrefsUnsub) {
        this._scenePrefsUnsub = globalEventBus.on('studio:scenePrefsChanged', () => {
          this._syncSceneRefsBadge();
          if (this.isOpen) this._scheduleMapRender();
        });
      }
      this._listen(el.closeBtn, 'click', () => this.cancel());
      this._listen(el.cancelBtn, 'click', () => this.cancel());
      this._listen(el.importBtn, 'click', () => this._handleImport());

      if (el.mapPane) {
        this._listen(el.mapPane, 'dragover', (e) => {
          e.preventDefault();
          el.mapPane.classList.add('geojson-drop-hover');
        });
        this._listen(el.mapPane, 'dragleave', () => {
          el.mapPane.classList.remove('geojson-drop-hover');
        });
        this._listen(el.mapPane, 'drop', (e) => {
          e.preventDefault();
          el.mapPane.classList.remove('geojson-drop-hover');
          const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (file && this.app && this.app.toolbarController && typeof this.app.toolbarController.readGeoJSONFile === 'function') {
            if (this.features.length > 0) this._pendingUploadAsNew = true;
            this.app.toolbarController.readGeoJSONFile(file);
          }
        });
      }

      if (el.overlay) {
        this._listen(el.overlay, 'click', (e) => {
          if (e.target === el.overlay) this.cancel();
        });
      }

      if (el.overlay) {
        const modeRadios = el.overlay.querySelectorAll('input[name="geojson-import-mode"]');
        modeRadios.forEach(radio => {
          this._listen(radio, 'change', (e) => {
            if (e && e.target && e.target.checked) {
              this.setMode(e.target.value === 'bloc' ? 'bloc' : 'separate');
            }
          });
        });
      }
      this._onModalKeyDown = (e) => {
        if (!this.isOpen || !e || e.key !== 'Escape') return;
        const openDialog = document.getElementById('opengeo-dialog');
        if (openDialog && openDialog.classList.contains('visible')) return;
        e.preventDefault();
        if (this._regionDrawerOpen && typeof this._toggleRegionSearchDrawer === 'function') return this._toggleRegionSearchDrawer(false);
        if (this._libOpen && typeof this._toggleLibraryDrawer === 'function') return this._toggleLibraryDrawer(false);
        if (this.isListOpen && typeof this.togglePeekMode === 'function') return this.togglePeekMode(false);
        this.cancel();
      };
      if (typeof document !== 'undefined') {
        this._listen(document, 'keydown', this._onModalKeyDown);
      }
      this._listen(el.selectAllBtn, 'click', () => this.selectAll(true));
      this._listen(el.deselectAllBtn, 'click', () => this.selectAll(false));
      this._listen(el.invertBtn, 'click', () => this.invertSelection());

      if (el.filterInput) {
        this._listen(el.filterInput, 'input', (e) => {
          this._searchQuery = e.target.value || '';
          if (this._filterDebounceTimer) clearTimeout(this._filterDebounceTimer);
          this._filterDebounceTimer = setTimeout(() => {
            this._filterDebounceTimer = null;
            this._filterFeatures(this._searchQuery);
          }, 50);
        });
      }

      if (el.typeFilter) {
        this._listen(el.typeFilter, 'click', (e) => {
          const pill = e.target && e.target.closest ? e.target.closest('[data-geom]') : null;
          if (!pill) return;
          this._setTypeFilter(pill.getAttribute('data-geom') || 'all');
        });
      }

      if (el.selectionFilter) {
        this._listen(el.selectionFilter, 'change', (e) => {
          this._activeSelectionFilter = e.target.value || 'all';
          this._applyFilters();
        });
      }

      if (el.optShowExcluded) {
        this._listen(el.optShowExcluded, 'change', () => {
          this._syncOptionChipStates();
          this._syncMapPreview();
        });
      }
      if (el.optLabels) this._listen(el.optLabels, 'change', () => { this._syncOptionChipStates(); this._scheduleMapRender(); this._scheduleGeoJSONLivePatch({ immediate: true }); });
      if (el.optUpright) this._listen(el.optUpright, 'change', () => { this._syncOptionChipStates(); this._scheduleGeoJSONLivePatch({ immediate: true }); });
      if (el.blocColor) this._listen(el.blocColor, 'input', () => { this._syncMapPreview(); this._scheduleGeoJSONLivePatch(); });
      if (el.blocName) this._listen(el.blocName, 'input', () => { this._scheduleGeoJSONLivePatch({ debounceMs: 250 }); });
      if (el.optFitCamera) {
        this._listen(el.optFitCamera, 'change', () => this._syncOptionChipStates());
      }
      if (el.optSimplify) {
        this._listen(el.optSimplify, 'change', () => {
          this._userTouchedSimplify = true;
          this._syncOptionChipStates();
        });
      }
      if (el.selectedCollapseBtn) {
        this._listen(el.selectedCollapseBtn, 'click', () => {
          if (el.selectedSidebar) {
            const collapsed = el.selectedSidebar.classList.toggle('geojson-selected-collapsed');
            el.selectedCollapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
          }
        });
      }
      if (el.selectedClearBtn) {
        this._listen(el.selectedClearBtn, 'click', () => this.selectAll(false));
      }
      if (el.selectedList) {
        this._bindSelectedSidebarDelegation(el.selectedList);
      }

      if (el.tableContainer) {
        this._listen(el.tableContainer, 'scroll', () => {
          if (this._scrollRafId !== null || typeof requestAnimationFrame !== 'function') return;
          this._scrollRafId = requestAnimationFrame(() => {
            this._scrollRafId = null;
            this._renderVisibleWindow();
          });
        });
      }

      if (el.tbody) {
        this._bindTableDelegation(el.tbody);
      }

      this._listen(el.choroplethProp, 'change', () => this._applyChoroplethRamp());
      this._listen(el.choroplethRamp, 'change', () => this._applyChoroplethRamp());
      this._listen(el.choroplethMode, 'change', () => this._applyChoroplethRamp());

      this._bindMapEvents();
      if (typeof this._initLibraryView === 'function') this._initLibraryView(); if (typeof this._initAdminRegionsView === 'function') this._initAdminRegionsView();
      const palSvc = this.app && this.app.systemContext && this.app.systemContext.palette;
      if (palSvc && typeof palSvc.onChange === 'function') {
        const unsubPal = palSvc.onChange((ev) => {
          if (ev && (ev.reason === 'favorite' || ev.reason === 'strict-toggle' || ev.reason === 'composition-restore')) return;
          const strict = typeof palSvc.isStrictEnforcement === 'function' ? palSvc.isStrictEnforcement() : true;
          const curItem = this._editingFeatureId && this.app && this.app.featureRegistry ? this.app.featureRegistry.get(this._editingFeatureId) : null;
          if (curItem && (curItem.colorLocked === true || !strict)) return;
          const t = typeof palSvc.getTokens === 'function' ? palSvc.getTokens() : {}, cat = typeof palSvc.getSwatches === 'function' ? palSvc.getSwatches() : null;
          if (this._elements && this._elements.blocColor && t.primary) this._elements.blocColor.value = t.primary;
          if (Array.isArray(this.features) && !this._choroplethSummary) {
            for (let i = 0; i < this.features.length; i++) {
              if (cat && cat.length) this.features[i].fillColor = cat[i % cat.length];
              if (t.stroke) this.features[i].strokeColor = t.stroke;
            }
          }
          if (this.isOpen) { this._renderVisibleWindow(); this._syncMapPreview(); }
        });
        if (typeof unsubPal === 'function' && Array.isArray(this._domCleanups)) this._domCleanups.push(unsubPal);
      }
    }

    openWorkspace(options = {}) {
      return this.open(null, { name: 'No file loaded', size: 0 }, Object.assign({ editingFeatureId: null }, options));
    }

    openForEdit(session, availableMaps = []) {
      const s = session || {};
      return this.open(s.validation || null, s.fileInfo || { name: (s.item && s.item.name) || 'GeoJSON', size: 0 }, {
        editingFeatureId: s.featureId || null,
        studioState: s.studioState || null,
        availableMaps: Array.isArray(availableMaps) ? availableMaps : [],
        missingSource: Boolean(s.missingSource),
        featureName: (s.item && s.item.name) || (s.fileInfo && s.fileInfo.name) || 'GeoJSON'
      });
    }

    async _switchActiveGeoJSONMap(featureId) {
      if (!featureId || !this.app || !this.app.featureManager || typeof this.app.featureManager.loadGeoJSONStudioSession !== 'function') return;
      this._pendingUploadAsNew = false;
      try {
        const session = await this.app.featureManager.loadGeoJSONStudioSession(featureId);
        if (!this.isOpen) return;
        this.loadValidatedDataset(session.validation || null, session.fileInfo, {
          uploadAsNew: false,
          editingFeatureId: session.featureId,
          studioState: session.studioState || null,
          availableMaps: this._availableMaps,
          missingSource: Boolean(session.missingSource),
          featureName: (session.item && session.item.name) || (session.fileInfo && session.fileInfo.name) || 'GeoJSON'
        });
      } catch (err) {
        console.warn('[GeoJSONImportModal] Could not switch active GeoJSON map:', err.message);
      }
    }

    _syncMapSwitcherUI() {
      const sel = this._elements.activeMapSelect;
      const badge = this._elements.editModeBadge;
      const maps = Array.isArray(this._availableMaps) ? this._availableMaps : [];
      if (sel) {
        if (maps.length > 0 && this._editingFeatureId) {
          while (sel.firstChild) sel.removeChild(sel.firstChild);
          for (let i = 0; i < maps.length; i++) {
            const m = maps[i];
            if (!m || !m.id) continue;
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = m.name || m.id;
            if (m.id === this._editingFeatureId) opt.selected = true;
            sel.appendChild(opt);
          }
          sel.style.display = 'inline-block';
        } else {
          sel.style.display = 'none';
        }
      }
      if (badge) {
        badge.style.display = this._editingFeatureId ? 'inline-flex' : 'none';
      }
    }

    loadValidatedDataset(validation, fileInfo, options = {}) {
      this._cacheDom();
      const opts = options || {};
      if (this._pendingUploadAsNew || opts.uploadAsNew === true) {
        this._editingFeatureId = null;
        this._pendingUploadAsNew = false;
      } else if (opts.editingFeatureId !== undefined) {
        this._editingFeatureId = opts.editingFeatureId || null;
      }
      if (Array.isArray(opts.availableMaps)) {
        this._availableMaps = opts.availableMaps.slice();
      }
      const studioState = opts.studioState && typeof opts.studioState === 'object' ? opts.studioState : null;

      this.validation = validation || null;
      this.fileInfo = fileInfo || { name: 'Uploaded GeoJSON', size: 0 };
      this._activeTypeFilter = 'all';
      this._activeSelectionFilter = 'all';
      this._searchQuery = '';
      this._hoveredRawIndex = null;
      this._highlightedRawIndex = -1;
      this._userTouchedSimplify = false;
      this.togglePeekMode(false);
      this._toggleBoxSelectMode(false);

      const rawFeatures = (validation && Array.isArray(validation.features)) ? validation.features : [];
      this._rawFeatureCount = rawFeatures.length;
      const rawSelectedList = (studioState && Array.isArray(studioState.selectedIndices))
        ? studioState.selectedIndices
        : (studioState && Array.isArray(studioState.selectedRawIndices) ? studioState.selectedRawIndices : null);
      const savedSelectedSet = rawSelectedList ? new Set(rawSelectedList.map(n => Number(n))) : null;
      let savedOverrides = (studioState && studioState.featureOverrides && typeof studioState.featureOverrides === 'object')
        ? studioState.featureOverrides
        : null;
      if (!savedOverrides && studioState && Array.isArray(studioState.featureMetas)) {
        savedOverrides = {};
        for (let mi = 0; mi < studioState.featureMetas.length; mi++) {
          const fm = studioState.featureMetas[mi];
          if (fm && Number.isInteger(fm.rawIndex)) {
            savedOverrides[fm.rawIndex] = { fillColor: fm.fillColor, fillOpacity: fm.fillOpacity };
          }
        }
      }
      const startSelected = rawFeatures.length === 1;

      const palSvc = this.app && this.app.systemContext && this.app.systemContext.palette;
      const palTokens = palSvc && typeof palSvc.getTokens === 'function' ? palSvc.getTokens() : {};
      const palCat = palSvc && typeof palSvc.getCategorical === 'function' ? palSvc.getCategorical() : null;
      const palMetaOpts = { palette: palCat, strokeColor: palTokens.stroke || '#ffffff' };
      this.features = rawFeatures.map((f, i) => {
        const meta = this.engine && this.engine.resolveFeatureMetadata
          ? this.engine.resolveFeatureMetadata(f, i, palMetaOpts)
          : {
              id: f.id || `feat_${i}`,
              index: i,
              name: (f.properties && (f.properties.name || f.properties.NAME)) || `Feature ${i + 1}`,
              geometryType: f.geometry ? f.geometry.type : 'Unknown',
              vertexCount: 0,
              selected: startSelected,
              fillColor: (palCat && palCat[i % palCat.length]) || palTokens.primary || '#10b981',
              strokeColor: palTokens.stroke || '#ffffff',
              fillOpacity: 65,
              strokeWidth: 2.5
            };
        const ov = savedOverrides && savedOverrides[i] ? savedOverrides[i] : null;
        const isSelected = savedSelectedSet ? savedSelectedSet.has(i) : startSelected;
        return Object.assign({}, meta, {
          selected: isSelected,
          fillColor: (ov && ov.fillColor) ? ov.fillColor : meta.fillColor,
          fillOpacity: (ov && ov.fillOpacity !== undefined) ? ov.fillOpacity : meta.fillOpacity,
          rawIndex: i,
          previewVisible: true,
          geomCategory: this._categoryForType(meta.geometryType),
          searchKey: `${String(meta.name || '').toLowerCase()} ${String(meta.isoCode || '').toLowerCase()} ${String(meta.geometryType || '').toLowerCase()}`,
          rawFeature: f
        });
      });

      const hasFeatures = this.features.length > 0;
      if (this._elements.emptyDropzone) {
        this._elements.emptyDropzone.classList.toggle('visible', !hasFeatures);
      }
      if (this._elements.emptyTitle && this._elements.emptyDesc) {
        if (!hasFeatures && this._editingFeatureId && opts.missingSource) {
          this._elements.emptyTitle.textContent = `Relink Source for "${opts.featureName || 'GeoJSON Map'}"`;
          this._elements.emptyDesc.textContent = 'This map was added before Studio session saving was enabled. Open its original .geojson file to edit regions in-place, or click "Upload New" in the top bar to add a separate map.';
        } else {
          this._elements.emptyTitle.textContent = 'GeoJSON Map Import Studio';
          this._elements.emptyDesc.textContent = 'Open a .geojson or .json file here (or drop it on the map), then click or box-select only the regions you want to send to After Effects.';
        }
      }
      if (this._elements.selectedSidebar) {
        this._elements.selectedSidebar.classList.toggle('empty-hidden', !hasFeatures);
      }

      const baseName = String(this.fileInfo.name || 'Unified Bloc')
        .replace(/\.(geojson|json)$/i, '')
        .replace(/[-_]+/g, ' ')
        .trim();
      if (this._elements.blocName) {
        this._elements.blocName.value = (studioState && studioState.blocName)
          ? studioState.blocName
          : (hasFeatures ? `Bloc — ${baseName}` : 'Unified Bloc');
      }
      if (this._elements.blocColor) {
        this._elements.blocColor.value = (studioState && studioState.blocColor) ? studioState.blocColor : (palTokens.primary || '#10b981');
      }
      if (this._elements.subtitle) {
        this._elements.subtitle.textContent = hasFeatures
          ? `${this.fileInfo.name} (${this._formatBytes(this.fileInfo.size)})`
          : (this._editingFeatureId ? (opts.featureName || 'Missing source file') : 'No file loaded');
      }
      if (this._elements.filterInput) this._elements.filterInput.value = '';
      if (this._elements.selectionFilter) this._elements.selectionFilter.value = 'all';
      if (this._elements.optShowExcluded) this._elements.optShowExcluded.checked = true;
      if (this._elements.optFitCamera) this._elements.optFitCamera.checked = Boolean(studioState && studioState.fitCamera);
      const resetFormDefaults = Boolean(studioState || opts.uploadAsNew === true || this._editingFeatureId);
      if (this._elements.optLabels) this._elements.optLabels.checked = (studioState && typeof studioState.createLabels === 'boolean') ? studioState.createLabels : (resetFormDefaults ? true : this._elements.optLabels.checked);
      if (this._elements.optUpright) this._elements.optUpright.checked = (studioState && typeof studioState.standUpright === 'boolean') ? studioState.standUpright : (resetFormDefaults ? false : this._elements.optUpright.checked);
      if (this._elements.optSimplify) this._elements.optSimplify.checked = (studioState && typeof studioState.autoSimplify === 'boolean') ? studioState.autoSimplify : (resetFormDefaults ? false : this._elements.optSimplify.checked);
      this._setTypeFilter('all', { skipApply: true });

      if (this._modalLayer) {
        if (validation && hasFeatures) {
          this._modalLayer.loadGeoJSON(validation);
        } else {
          this._modalLayer.clearGeoJSON();
        }
      }

      this._syncMapSwitcherUI();
      this.setMode(studioState && studioState.mode === 'bloc' ? 'bloc' : 'separate');
      this._loadedStructuralSig = this._editingFeatureId ? this._computeGeoJSONStructuralSig() : null;
      this._syncOptionChipStates();
      this._populateChoroplethControls(rawFeatures);
      this._applyFilters();
      this._updateStats();
      this.togglePeekMode(false);

      if (hasFeatures) {
        this._fitModalView();
      } else if (this.app && this.app.viewport) {
        this._modalViewport.centerLat = Number.isFinite(this.app.viewport.centerLat) ? this.app.viewport.centerLat : 20;
        this._modalViewport.centerLng = Number.isFinite(this.app.viewport.centerLng) ? this.app.viewport.centerLng : 0;
        this._modalViewport.zoom = Number.isFinite(this.app.viewport.zoom) ? Math.max(2, this.app.viewport.zoom) : 2.5;
        this._scheduleTileRequests();
      }
      this._syncMapPreview();
      if (typeof this._onLibraryDatasetChanged === 'function') this._onLibraryDatasetChanged(); if (typeof this._onAdminRegionsDatasetChanged === 'function') this._onAdminRegionsDatasetChanged();
      this._scheduleMapRender();
    }

    open(validation, fileInfo, options = {}) {
      this._cacheDom();
      if (!this._elements.overlay) {
        console.warn('[GeoJSONImportModal] Modal overlay not present in DOM');
        return Promise.reject(new Error('GeoJSON modal DOM not found'));
      }

      this.activeMode = 'separate';
      this.loadValidatedDataset(validation, fileInfo, options);

      this._elements.overlay.classList.add('visible');
      this.isOpen = true;

      if (!this._unsubscribeTileLoad && typeof globalEventBus !== 'undefined') {
        this._unsubscribeTileLoad = globalEventBus.on('tiles:loaded', () => {
          if (this.isOpen) this._scheduleMapRender();
        });
      }

      this._syncSceneRefsBadge();
      const ws = this.app && this.app.systemContext && this.app.systemContext.workspace;
      if (ws && typeof ws.refreshTabStrips === 'function') ws.refreshTabStrips();
      this._resizeModalCanvas();
      const keepCam = Boolean(options && options.preserveCamera && options.camera && Number.isFinite(Number(options.camera.centerLat)));
      if (keepCam && typeof this.applyCamera === 'function') this.applyCamera(options.camera);
      else if (this.features.length > 0) this._fitModalView();
      else this._scheduleTileRequests();
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          if (!this.isOpen) return;
          this._syncSceneRefsBadge();
          const wsI = this.app && this.app.systemContext && this.app.systemContext.workspace;
          if (wsI && typeof wsI.refreshTabStrips === 'function') wsI.refreshTabStrips();
          this._resizeModalCanvas();
          if (keepCam && typeof this.applyCamera === 'function') this.applyCamera(options.camera);
          else if (this.features.length > 0) this._fitModalView();
          this._renderModalMap();
        });
      }

      if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
        lucide.createIcons(this._elements.panel ? { root: this._elements.panel } : undefined);
      }

      if (this._rejectConfirm) {
        const prevReject = this._rejectConfirm;
        this._resolveConfirm = null;
        this._rejectConfirm = null;
        prevReject(new Error('GEOJSON_IMPORT_CANCELLED'));
      }

      return new Promise((resolve, reject) => {
        this._resolveConfirm = resolve;
        this._rejectConfirm = reject;
      });
    }

    _syncSceneRefsBadge() {
      const btn = this._elements && this._elements.sceneRefsBtn;
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (!btn || !scene) return;
      const prefs = scene.getPrefs();
      const summary = scene.getSummary(this._editingFeatureId);
      btn.classList.toggle('active', prefs.enabled !== false && summary.total > 0);
      const lbl = btn.querySelector('span');
      if (lbl) lbl.textContent = summary.total > 0 ? `Scene (${summary.total})` : 'Scene';
    }

    setOnApply(fn) {
      this._onApply = typeof fn === 'function' ? fn : null;
    }

    close(options = {}) {
      this._onApply = null;
      const lp = this.app && this.app.systemContext && this.app.systemContext.livePatch;
      if (lp && this._editingFeatureId) lp.cancel(`geojson:${this._editingFeatureId}`);
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (scene && typeof scene.closePopover === 'function') scene.closePopover();
      const cancelling = !options || options.cancelling !== false;
      if (cancelling && this._rejectConfirm) {
        const rej = this._rejectConfirm;
        this._resolveConfirm = null;
        this._rejectConfirm = null;
        try { rej(new Error('GEOJSON_IMPORT_CANCELLED')); } catch (_rErr) {}
      }
      if (cancelling && this.app && this.app.toolbarController && typeof this.app.toolbarController.cancelPendingGeoJSONRead === 'function') {
        this.app.toolbarController.cancelPendingGeoJSONRead();
      }
      if (cancelling && typeof this._abortAdminRegionLoad === 'function') this._abortAdminRegionLoad();
      if (this._filterDebounceTimer) { clearTimeout(this._filterDebounceTimer); this._filterDebounceTimer = null; }
      if (this._scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._scrollRafId);
        this._scrollRafId = null;
      }
      if (this._mapRenderRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._mapRenderRafId);
        this._mapRenderRafId = null;
      }
      if (this._hoverMapRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._hoverMapRafId);
        this._hoverMapRafId = null;
      }
      this._pendingHoverPt = null;
      if (this._tileRequestTimer) {
        clearTimeout(this._tileRequestTimer);
        this._tileRequestTimer = null;
      }
      if (this._unsubscribeTileLoad) {
        this._unsubscribeTileLoad();
        this._unsubscribeTileLoad = null;
      }
      if (this._modalLayer && typeof this._modalLayer.clearGeoJSON === 'function') {
        this._modalLayer.clearGeoJSON();
      }
      if (this._elements.overlay) {
        this._elements.overlay.classList.remove('visible');
        this._elements.overlay.classList.remove('geojson-list-open');
      }
      if (this._elements.selectedSidebar) {
        this._elements.selectedSidebar.classList.remove('geojson-selected-collapsed');
      }
      if (this._elements.selectedCollapseBtn) {
        this._elements.selectedCollapseBtn.setAttribute('aria-expanded', 'true');
      }
      if (this._elements.optLabels) this._elements.optLabels.checked = true;
      if (this._elements.optUpright) this._elements.optUpright.checked = false;
      if (this._elements.optSimplify) this._elements.optSimplify.checked = true;
      if (this._elements.selectBox) {
        this._elements.selectBox.style.display = 'none';
      }
      this._modalDrag = null;
      this.isOpen = false;
      this.isListOpen = false;
      this.boxSelectMode = false;
      this._hoveredRawIndex = null;
      this._highlightedRawIndex = -1;
      this._userTouchedSimplify = false;
      this._editingFeatureId = null;
      this._availableMaps = [];
      this._pendingUploadAsNew = false;
      if (this._elements.activeMapSelect) this._elements.activeMapSelect.style.display = 'none';
      if (this._elements.editModeBadge) this._elements.editModeBadge.style.display = 'none';
      this._clearMapHover();
      this.validation = null;
      this.fileInfo = null;
      this.features = [];
      this._filteredFeatures = [];
      this._rawFeatureCount = 0;
      this._choroplethSummary = null;
      if (this._elements.tbody) {
        while (this._elements.tbody.firstChild) this._elements.tbody.removeChild(this._elements.tbody.firstChild);
      }
      this._renderSelectedSidebar();
    }

    cancel() {
      this.close();
      if (this._rejectConfirm) {
        this._rejectConfirm(new Error('GEOJSON_IMPORT_CANCELLED'));
        this._rejectConfirm = null;
        this._resolveConfirm = null;
      }
    }

    _createRowIconSvg(kind) {
      if (typeof document === 'undefined' || typeof document.createElementNS !== 'function') {
        const fallback = document.createElement('span');
        fallback.className = `geojson-icon-fallback geojson-icon-${kind}`;
        return fallback;
      }
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', '12');
      svg.setAttribute('height', '12');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      const add = (tag, attrs) => {
        const el = document.createElementNS(svgNS, tag);
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
        svg.appendChild(el);
      };
      if (kind === 'eye') {
        add('path', { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z' });
        add('circle', { cx: '12', cy: '12', r: '3' });
      } else if (kind === 'eye-off') {
        add('path', { d: 'M9.88 9.88a3 3 0 1 0 4.24 4.24' });
        add('path', { d: 'M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68' });
        add('path', { d: 'M6.61 6.61A13.52 13.52 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61' });
        add('line', { x1: '2', y1: '2', x2: '22', y2: '22' });
      } else if (kind === 'crosshair') {
        add('circle', { cx: '12', cy: '12', r: '8' });
        add('line', { x1: '22', y1: '12', x2: '18', y2: '12' });
        add('line', { x1: '6', y1: '12', x2: '2', y2: '12' });
        add('line', { x1: '12', y1: '6', x2: '12', y2: '2' });
        add('line', { x1: '12', y1: '22', x2: '12', y2: '18' });
      } else if (kind === 'target') {
        add('circle', { cx: '12', cy: '12', r: '9' });
        add('circle', { cx: '12', cy: '12', r: '4' });
        add('circle', { cx: '12', cy: '12', r: '1' });
      } else if (kind === 'alert') {
        add('path', { d: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z' });
        add('line', { x1: '12', y1: '9', x2: '12', y2: '13' });
        add('line', { x1: '12', y1: '17', x2: '12.01', y2: '17' });
      } else if (kind === 'check') {
        add('polyline', { points: '20 6 9 17 4 12' });
      } else {
        add('line', { x1: '18', y1: '6', x2: '6', y2: '18' });
        add('line', { x1: '6', y1: '6', x2: '18', y2: '18' });
      }
      return svg;
    }

    _buildStudioState(selectedOverride) {
      const selected = Array.isArray(selectedOverride) ? selectedOverride : this.features.filter(f => f.selected);
      const createLabels = this._elements.optLabels ? this._elements.optLabels.checked : true;
      const standUpright = this._elements.optUpright ? Boolean(this._elements.optUpright.checked) : false;
      const fitCamera = this._elements.optFitCamera ? Boolean(this._elements.optFitCamera.checked) : false;
      const autoSimplify = this._elements.optSimplify ? this._elements.optSimplify.checked : true;
      const blocName = this._elements.blocName ? this._elements.blocName.value.trim() : 'Unified Bloc';
      const blocColor = this._elements.blocColor ? this._elements.blocColor.value : '#10b981';
      const featureOverrides = {};
      const selectedIndices = [];
      for (let i = 0; i < selected.length; i++) {
        const s = selected[i];
        const rIdx = Number.isInteger(s.rawIndex) ? s.rawIndex : i;
        selectedIndices.push(rIdx);
        featureOverrides[rIdx] = {
          fillColor: s.fillColor || '#10b981',
          fillOpacity: s.fillOpacity !== undefined ? s.fillOpacity : 65
        };
      }
      return {
        fileInfo: this.fileInfo ? { name: this.fileInfo.name || 'GeoJSON', size: Number(this.fileInfo.size) || 0 } : { name: 'GeoJSON', size: 0 },
        mode: this.activeMode,
        blocName,
        blocColor,
        createLabels,
        standUpright,
        fitCamera,
        autoSimplify,
        selectedIndices,
        featureOverrides,
        choropleth: this._choroplethSummary || null
      };
    }

    async _handleImport() {
      const selected = this.features.filter(f => f.selected);
      if (selected.length === 0) return;

      const studioState = this._buildStudioState(selected);
      const { createLabels, standUpright, fitCamera, autoSimplify, blocName, blocColor } = studioState;

      const importPayload = {
        mode: this.activeMode,
        editingFeatureId: this._editingFeatureId || null,
        fileInfo: this.fileInfo,
        validation: this.validation,
        selectedFeatures: selected.map(s => s.rawFeature),
        featureMetas: selected,
        studioState,
        choropleth: this._choroplethSummary || null,
        createLabels,
        standUpright,
        fitCamera,
        autoSimplify,
        blocName,
        blocColor,
        canLivePatch: this._canGeoJSONLivePatch()
      };

      if (typeof this._onApply === 'function') {
        if (this._applying) return;
        this._applying = true;
        const btn = this._elements.importBtn, lbl = this._elements.importBtnLabel, prevText = lbl ? lbl.textContent : '';
        if (btn) btn.disabled = true; if (lbl) lbl.textContent = 'Applying...';
        const lp = this.app && this.app.systemContext && this.app.systemContext.livePatch;
        if (lp && this._editingFeatureId) lp.cancel(`geojson:${this._editingFeatureId}`);
        const busy = !importPayload.canLivePatch && this.app && this.app.systemContext && this.app.systemContext.busy;
        const busyOpts = { title: this.activeMode === 'bloc' ? 'Merging & Applying GeoJSON in AE…' : 'Applying GeoJSON in After Effects…', detail: `${this.activeMode === 'bloc' ? blocName : ((this.fileInfo && this.fileInfo.name) || 'GeoJSON')} • ${selected.length} feature${selected.length === 1 ? '' : 's'}` };
        const execApply = () => Promise.resolve(this._onApply(importPayload));
        (busy ? busy.run(busyOpts, execApply) : execApply()).then((appliedId) => {
          if (appliedId) this._editingFeatureId = appliedId;
          this._loadedStructuralSig = this._editingFeatureId ? this._computeGeoJSONStructuralSig() : null;
          if (this.app && this.app.featureManager && typeof this.app.featureManager.getGeoJSONFeatures === 'function') this._availableMaps = this.app.featureManager.getGeoJSONFeatures();
          if (typeof this._syncMapSwitcherUI === 'function') this._syncMapSwitcherUI();
          this._syncSceneRefsBadge();
          const ws = this.app && this.app.systemContext && this.app.systemContext.workspace;
          if (ws && typeof ws.refreshTabStrips === 'function') ws.refreshTabStrips();
          this._scheduleMapRender();
        }).catch((err) => {
          if (typeof globalEventBus !== 'undefined') globalEventBus.emit('toast:show', { message: `GeoJSON apply failed: ${err && err.message || err}`, type: 'error' });
        }).finally(() => { this._applying = false; if (btn) btn.disabled = false; if (lbl) lbl.textContent = prevText || 'Apply GeoJSON'; });
        return;
      }
      this.close({ cancelling: false });
      if (this._resolveConfirm) {
        this._resolveConfirm(importPayload);
        this._resolveConfirm = null;
        this._rejectConfirm = null;
      }
    }

    dispose() {
      if (typeof this._disposeAdminRegionsView === 'function') this._disposeAdminRegionsView();
      this.close({ cancelling: true });
      if (this._rejectConfirm) { const prevReject = this._rejectConfirm; this._resolveConfirm = null; this._rejectConfirm = null; prevReject(new Error('GEOJSON_IMPORT_CANCELLED')); }
      if (Array.isArray(this._domCleanups)) { for (let i = 0; i < this._domCleanups.length; i++) { try { this._domCleanups[i](); } catch (_cErr) {} } this._domCleanups = []; }
      if (this._resizeObserver) { try { this._resizeObserver.disconnect(); } catch (_roErr) {} this._resizeObserver = null; }
      if (this._scenePrefsUnsub) { try { this._scenePrefsUnsub(); } catch (_spErr) {} this._scenePrefsUnsub = null; }
      this._onModalKeyDown = null; this._modalLayer = null; this._modalViewport = null; this._elements = {}; this._bound = false;
    }
  }

  if (typeof GeoJSONCanvasView !== 'undefined') Object.assign(GeoJSONImportModal.prototype, GeoJSONCanvasView);
  if (typeof GeoJSONTableView !== 'undefined') Object.assign(GeoJSONImportModal.prototype, GeoJSONTableView);
  if (typeof GeoJSONSidebarChoropleth !== 'undefined') Object.assign(GeoJSONImportModal.prototype, GeoJSONSidebarChoropleth);
  if (typeof GeoJSONLibraryView !== 'undefined') Object.assign(GeoJSONImportModal.prototype, GeoJSONLibraryView); if (typeof GeoJSONAdminRegionsView !== 'undefined') Object.assign(GeoJSONImportModal.prototype, GeoJSONAdminRegionsView);

  return GeoJSONImportModal;
});

