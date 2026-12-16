/**
 * OpenGeo — PathStudioModal (Ground Path & Vehicle Studio)
 *
 * Orchestrates multi-point ground path authoring, GeoJSON/GPX/KML import & export,
 * optional OSRM road snapping, live vehicle preview, Undo/Redo, Comp Paths manager,
 * and non-destructive After Effects Ground Path & Vehicle Rig creation / Live Patching.
 */
(function () {
  'use strict';

  const MAX_UNDO_STEPS = 40;

  function cloneNodes(nodes) {
    return (Array.isArray(nodes) ? nodes : []).map(n => {
      const copy = Object.assign({}, n);
      if (Array.isArray(n.inHandle)) copy.inHandle = n.inHandle.slice();
      if (Array.isArray(n.outHandle)) copy.outHandle = n.outHandle.slice();
      return copy;
    });
  }

  class PathStudioModal {
    constructor(app) {
      this.app = app;
      this.isOpen = false;
      this._bound = false;
      this._elements = {};
      this._domCleanups = [];
      this._tileBusUnsub = null;
      this._searchDebounceTimer = null;

      this.editingFeatureId = null;
      this._loadedEditSnapshot = null;
      this._managerOpen = true;
      this.toolMode = 'edit'; // 'edit' | 'draw' | 'stop' | 'pan'
      this.selectedNodeIndex = 0;
      this.showBezierHandles = true;
      this.showOtherRoutes = true;
      this._activePreset = 'roadTrip';
      this._userEditedName = false;

      // Live playback preview state
      this.previewProgress = 1;
      this._isPlayingPreview = false;
      this._playRafId = null;
      this._playStartMs = 0;

      // Undo / Redo stacks (stores node arrays)
      this._undoStack = [];
      this._redoStack = [];
      this._cachedGeometry = null;

      this.state = this._defaultState();
      this.canvasEditor = typeof PathCanvasEditor !== 'undefined' ? new PathCanvasEditor(this) : null;
      this.stopListView = typeof PathStopListView !== 'undefined' ? new PathStopListView(null, this._buildStopListCallbacks()) : null;
    }

    _defaultState(centerLat, centerLng, spanDeg) {
      const cLat = Number.isFinite(centerLat) ? centerLat : 36.2;
      const cLng = Number.isFinite(centerLng) ? centerLng : 1.5;
      const d = Number.isFinite(spanDeg) ? Math.max(0.02, Math.min(8, spanDeg)) : 1.4;
      return {
        name: 'Road Route',
        nodes: [
          { id: 'n-1', lat: Number((cLat + d * 0.25).toFixed(5)), lng: Number((cLng - d * 0.7).toFixed(5)), name: 'Start', pointType: 'stop', isStop: true, pauseSec: 0, color: '#10b981', discStyle: 'circle', discSize: 18, showDisc: true, showLabel: true, labelOffsetX: 0, labelOffsetY: 0 },
          { id: 'n-2', lat: Number((cLat - d * 0.1).toFixed(5)), lng: Number(cLng.toFixed(5)), name: 'Checkpoint', pointType: 'stop', isStop: true, pauseSec: 0.6, color: '#38bdf8', discStyle: 'square', discSize: 16, showDisc: true, showLabel: true, labelOffsetX: 0, labelOffsetY: 0 },
          { id: 'n-3', lat: Number((cLat - d * 0.25).toFixed(5)), lng: Number((cLng + d * 0.7).toFixed(5)), name: 'Destination', pointType: 'stop', isStop: true, pauseSec: 0, color: '#f59e0b', discStyle: 'location', discSize: 20, showDisc: true, showLabel: true, labelOffsetX: 0, labelOffsetY: 0 }
        ],
        smoothing: 35,
        routingProfile: 'driving',
        guideLineEnabled: true,
        color: '#f59e0b',
        strokeWidth: 6,
        lineStyle: 'double-road',
        casingEnabled: true,
        glowEnabled: false,
        gradientStroke: false,
        vehicleStyle: 'car',
        vehicleSize: 26,
        vehicleColor: '#ffffff',
        orientationMode: 'top-down',
        vehicleAngleOffset: 0,
        turnSmoothing: 60,
        labelStyle: 'pill',
        labelRounded: true,
        labelCornerRadius: 10,
        labelPaddingX: 14,
        labelPaddingY: 7,
        labelBgOpacity: 88,
        labelAutoOrient: true,
        labelRotation: 0,
        standUpright: false,
        revealDuration: 5.0,
        easing: 'easeInOut',
        trailMode: 'draw',
        animateReveal: true,
        animateStops: true,
        dwellAtStops: true,
        distanceUnit: 'km',
        showDistanceCounter: true,
        trackPathNull: true,
        autoShy: true
      };
    }

    _buildStopListCallbacks() {
      return {
        onSelectNode: (idx) => this.selectNode(idx),
        onFocusNode: (idx) => {
          const n = this.state.nodes[idx];
          if (n && this.canvasEditor) this.canvasEditor.focusLatLng(n.lat, n.lng);
        },
        onUpdateNode: (idx, patch, opts) => {
          const n = this.state.nodes[idx];
          if (!n) return;
          Object.assign(n, patch);
          this._autoSyncPathName();
          this.onNodesMutated({ skipUndo: true, skipListRebuild: !(opts && opts.rebuildList) });
        },
        onSetPointType: (idx, pointType) => this.setNodePointType(idx, pointType),
        onToggleStop: (idx) => this.toggleStopAt(idx),
        onMoveNode: (idx, dir) => this.moveNode(idx, dir),
        onDeleteNode: (idx) => this.deleteNodeAt(idx)
      };
    }

    _listen(target, event, handler, options) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(event, handler, options);
      this._domCleanups.push(() => {
        try { target.removeEventListener(event, handler, options); } catch (_e) {}
      });
    }

    _cacheDom() {
      if (typeof document === 'undefined') return;
      const byId = id => document.getElementById(id);
      this._elements = {
        modal: byId('path-studio-modal'),
        title: byId('path-modal-title'),
        metricsBadge: byId('path-metrics-badge'),
        activeSelect: byId('path-active-select'),
        managerToggleBtn: byId('path-manager-toggle-btn'),
        managerCountLabel: byId('path-manager-count-label'),
        managerDrawer: byId('path-manager-drawer'),
        managerList: byId('path-manager-list'),
        managerNewBtn: byId('path-manager-new-btn'),
        staggerBtn: byId('path-stagger-btn'),
        scanCompBtn: byId('path-scan-comp-btn'),
        importFileBtn: byId('path-import-file-btn'),
        importFileInput: byId('path-import-file-input'),
        exportGeoJsonBtn: byId('path-export-geojson-btn'),
        flyCameraBtn: byId('path-fly-camera-btn'),
        newBtn: byId('path-new-btn'),
        closeBtn: byId('path-modal-close'),
        cancelBtn: byId('path-modal-cancel'),
        createBtn: byId('path-modal-create'),
        footerSummary: byId('path-footer-summary'),

        // Map & tools
        mapPane: byId('path-modal-map-pane'),
        mapCanvas: byId('path-modal-map-canvas'),
        modeDraw: byId('path-mode-draw'),
        modeEdit: byId('path-mode-edit'),
        modeStop: byId('path-mode-stop'),
        modePan: byId('path-mode-pan'),
        undoBtn: byId('path-undo-btn'),
        redoBtn: byId('path-redo-btn'),
        reverseBtn: byId('path-reverse-btn'),
        snapRoadsBtn: byId('path-snap-roads-btn'),
        fitBtn: byId('path-fit-btn'),
        toggleBezierBtn: byId('path-toggle-bezier-btn'),
        toggleGhostsBtn: byId('path-toggle-ghosts-btn'),
        searchInput: byId('path-map-search-input'),
        searchResults: byId('path-map-search-results'),
        playBtn: byId('path-play-btn'),
        scrubInput: byId('path-scrub-input'),
        scrubVal: byId('path-scrub-val'),
        hintBadge: byId('path-map-hint-badge'),
        zoomInBtn: byId('path-map-zoom-in'),
        zoomOutBtn: byId('path-map-zoom-out'),

        // Presets & tabs
        presetsBar: byId('path-presets-bar'),
        tabsBar: byId('path-inspector-tabs'),

        // Tab 1: Path
        nameInput: byId('path-name-input'),
        stopsList: byId('path-stops-list'),
        addStopCenterBtn: byId('path-add-stop-center-btn'),
        clearNodesBtn: byId('path-clear-nodes-btn'),
        smoothingInput: byId('path-smoothing-input'),
        smoothingVal: byId('path-smoothing-val'),
        routingProfile: byId('path-routing-profile'),
        guideCheck: byId('path-guide-check'),

        // Tab 2: Style
        colorInput: byId('path-color-input'),
        widthInput: byId('path-width-input'),
        lineStyle: byId('path-line-style'),
        casingCheck: byId('path-casing-check'),
        glowCheck: byId('path-glow-check'),
        gradientCheck: byId('path-gradient-check'),
        vehicleColor: byId('path-vehicle-color'),
        vehicleStyle: byId('path-vehicle-style'),
        vehicleSize: byId('path-vehicle-size'),
        orientationMode: byId('path-orientation-mode'),
        vehicleAngle: byId('path-vehicle-angle'),
        turnSmoothInput: byId('path-turn-smooth-input'),
        turnSmoothVal: byId('path-turn-smooth-val'),
        labelStyle: byId('path-label-style'),
        labelRotationInput: byId('path-label-rotation-input'),
        labelRadiusInput: byId('path-label-radius-input'),
        labelRadiusVal: byId('path-label-radius-val'),
        labelRoundedCheck: byId('path-label-rounded-check'),
        labelPadX: byId('path-label-pad-x'),
        labelPadY: byId('path-label-pad-y'),
        labelBgOpacity: byId('path-label-bg-opacity'),
        labelAutoOrientCheck: byId('path-label-auto-orient-check'),
        uprightCheck: byId('path-upright-check'),

        // Tab 3: Motion
        revealInput: byId('path-reveal-input'),
        easingSelect: byId('path-easing-select'),
        trailSelect: byId('path-trail-select'),
        animateCheck: byId('path-animate-check'),
        animateStopsCheck: byId('path-animate-stops-check'),
        dwellCheck: byId('path-dwell-check'),
        distUnit: byId('path-dist-unit'),
        counterCheck: byId('path-counter-check'),
        trackerCheck: byId('path-tracker-check'),
        autoShyCheck: byId('path-auto-shy-check')
      };
    }

    _bindEvents() {
      if (this._bound) return;
      this._cacheDom();
      const el = this._elements;
      if (!el.modal) return;
      this._bound = true;

      if (this.canvasEditor) this.canvasEditor.attach(el.mapPane, el.mapCanvas);
      if (this.stopListView) this.stopListView.setContainer(el.stopsList);

      // Modal close/cancel/submit
      this._listen(el.closeBtn, 'click', () => this.close());
      this._listen(el.cancelBtn, 'click', () => this.close());
      this._listen(el.createBtn, 'click', () => this._handleSubmit());

      // Keyboard shortcuts (Esc, Ctrl+Z, Ctrl+Y)
      this._listen(window, 'keydown', (e) => {
        if (!this.isOpen) return;
        const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
        if (e.key === 'Escape') {
          e.preventDefault();
          this.close();
          return;
        }
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) this.redo();
          else this.undo();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          this.redo();
        } else if ((e.key === 'Delete' || e.key === 'Backspace') && this.state.nodes.length > 2) {
          e.preventDefault();
          this.deleteNodeAt(this.selectedNodeIndex);
        }
      });

      // Topbar actions
      this._listen(el.managerToggleBtn, 'click', () => {
        this._managerOpen = !this._managerOpen;
        if (el.managerDrawer) el.managerDrawer.classList.toggle('collapsed', !this._managerOpen);
        if (el.managerToggleBtn) el.managerToggleBtn.classList.toggle('active', this._managerOpen);
        if (this.canvasEditor) setTimeout(() => this.canvasEditor.resize(), 40);
      });
      this._listen(el.scanCompBtn, 'click', () => this._scanCompositionPaths());
      this._listen(el.managerNewBtn, 'click', () => this.startNewPath());
      this._listen(el.newBtn, 'click', () => this.startNewPath());
      this._listen(el.staggerBtn, 'click', () => this._staggerAllPaths());
      this._listen(el.flyCameraBtn, 'click', () => this._flyChaseCamera());
      this._listen(el.activeSelect, 'change', () => {
        const val = el.activeSelect.value;
        if (!val) this.startNewPath();
        else {
          const item = this._findPathFeature(val);
          if (item) this._loadPathFeatureForEdit(item);
        }
      });

      // Import / Export
      this._listen(el.importFileBtn, 'click', () => {
        if (el.importFileInput) {
          el.importFileInput.value = '';
          el.importFileInput.click();
        }
      });
      this._listen(el.importFileInput, 'change', (e) => {
        const file = e.target && e.target.files && e.target.files[0];
        if (file) this._handleImportFile(file);
      });
      this._listen(el.exportGeoJsonBtn, 'click', () => this._handleExportGeoJSON());

      // Map tool buttons
      this._listen(el.modeDraw, 'click', () => this.setToolMode('draw'));
      this._listen(el.modeEdit, 'click', () => this.setToolMode('edit'));
      this._listen(el.modeStop, 'click', () => this.setToolMode('stop'));
      this._listen(el.modePan, 'click', () => this.setToolMode('pan'));
      this._listen(el.undoBtn, 'click', () => this.undo());
      this._listen(el.redoBtn, 'click', () => this.redo());
      this._listen(el.reverseBtn, 'click', () => this.reversePath());
      this._listen(el.snapRoadsBtn, 'click', () => this._handleSnapToRoads());
      this._listen(el.fitBtn, 'click', () => {
        if (this.canvasEditor) this.canvasEditor.fitToNodes(this.state.nodes);
      });
      this._listen(el.toggleBezierBtn, 'click', () => {
        this.showBezierHandles = !this.showBezierHandles;
        if (el.toggleBezierBtn) el.toggleBezierBtn.classList.toggle('active-bezier', this.showBezierHandles);
        if (this.canvasEditor) this.canvasEditor.scheduleRender();
      });
      this._listen(el.toggleGhostsBtn, 'click', () => {
        const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
        if (scene && typeof scene.togglePopover === 'function') {
          scene.togglePopover(el.toggleGhostsBtn, { excludeFeatureId: this.editingFeatureId, onFitScene: () => this.canvasEditor && this.canvasEditor.fitProjectScene() });
          return;
        }
        this.showOtherRoutes = !this.showOtherRoutes;
        if (el.toggleGhostsBtn) el.toggleGhostsBtn.classList.toggle('active-ghosts', this.showOtherRoutes);
        if (this.canvasEditor) this.canvasEditor.scheduleRender();
      });
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.on === 'function' && !this._scenePrefsUnsub) {
        this._scenePrefsUnsub = globalEventBus.on('studio:scenePrefsChanged', () => { this._syncSceneRefsBadge(); if (this.isOpen && this.canvasEditor) this.canvasEditor.scheduleRender(); });
      }
      this._listen(el.zoomInBtn, 'click', () => { if (this.canvasEditor) this.canvasEditor.zoomBy(1); });
      this._listen(el.zoomOutBtn, 'click', () => { if (this.canvasEditor) this.canvasEditor.zoomBy(-1); });

      // Playback bar
      this._listen(el.playBtn, 'click', () => this._togglePreviewPlayback());
      this._listen(el.scrubInput, 'input', () => {
        this._stopPreviewPlayback();
        this.previewProgress = Math.max(0, Math.min(1, (Number(el.scrubInput.value) || 0) / 100));
        if (el.scrubVal) el.scrubVal.textContent = `${Math.round(this.previewProgress * 100)}%`;
        if (this.canvasEditor) this.canvasEditor.scheduleRender();
      });

      // Search input
      this._listen(el.searchInput, 'input', () => this._onSearchInput());
      this._listen(el.searchInput, 'keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this._onSearchInput(true);
        }
      });

      // Presets bar
      if (el.presetsBar) {
        const btns = el.presetsBar.querySelectorAll('[data-path-preset]');
        for (let i = 0; i < btns.length; i++) {
          const btn = btns[i];
          this._listen(btn, 'click', () => this.applyPreset(btn.getAttribute('data-path-preset')));
        }
      }

      // 3-Tab Switcher
      if (el.tabsBar) {
        const tabs = el.tabsBar.querySelectorAll('[data-path-tab]');
        for (let i = 0; i < tabs.length; i++) {
          const tab = tabs[i];
          this._listen(tab, 'click', () => this._switchTab(tab.getAttribute('data-path-tab')));
        }
      }

      // Stop quick buttons
      this._listen(el.addStopCenterBtn, 'click', () => {
        const vp = this.canvasEditor ? this.canvasEditor.viewport : null;
        if (!vp) return;
        this.appendNode(vp.centerLat, vp.centerLng, `Stop ${this.state.nodes.length}`, true);
      });
      this._listen(el.clearNodesBtn, 'click', () => {
        this.pushUndoSnapshot();
        const vp = this.canvasEditor ? this.canvasEditor.viewport : null;
        const fresh = this._defaultState(vp ? vp.centerLat : 36.2, vp ? vp.centerLng : 1.5, 1.0);
        this.state.nodes = [fresh.nodes[0], fresh.nodes[2]];
        this.selectedNodeIndex = 0;
        this.onNodesMutated({ skipUndo: true });
      });

      // Inspector inputs binding helper
      const bindVal = (inputEl, key, parseFn, onAfter) => {
        if (!inputEl) return;
        const ev = (inputEl.type === 'checkbox' || inputEl.tagName === 'SELECT') ? 'change' : 'input';
        this._listen(inputEl, ev, () => {
          this.state[key] = parseFn ? parseFn(inputEl) : inputEl.value;
          if (onAfter) onAfter();
          this._invalidateGeometry();
          this._refreshSummaryAndCanvas();
        });
      };

      bindVal(el.nameInput, 'name', e => { this._userEditedName = true; return e.value; });
      bindVal(el.smoothingInput, 'smoothing', e => Number(e.value) || 0, () => {
        if (el.smoothingVal) el.smoothingVal.textContent = `${Math.round(this.state.smoothing)}%`;
      });
      bindVal(el.routingProfile, 'routingProfile', e => e.value);
      bindVal(el.guideCheck, 'guideLineEnabled', e => Boolean(e.checked));

      bindVal(el.colorInput, 'color', e => e.value);
      bindVal(el.widthInput, 'strokeWidth', e => Math.max(1, Math.min(32, Number(e.value) || 6)));
      bindVal(el.lineStyle, 'lineStyle', e => e.value);
      bindVal(el.casingCheck, 'casingEnabled', e => Boolean(e.checked));
      bindVal(el.glowCheck, 'glowEnabled', e => Boolean(e.checked));
      bindVal(el.gradientCheck, 'gradientStroke', e => Boolean(e.checked));

      bindVal(el.vehicleColor, 'vehicleColor', e => e.value);
      bindVal(el.vehicleStyle, 'vehicleStyle', e => e.value);
      bindVal(el.vehicleSize, 'vehicleSize', e => Math.max(8, Math.min(96, Number(e.value) || 26)));
      bindVal(el.orientationMode, 'orientationMode', e => e.value);
      bindVal(el.vehicleAngle, 'vehicleAngleOffset', e => Number(e.value) || 0);
      bindVal(el.turnSmoothInput, 'turnSmoothing', e => Number(e.value) || 0, () => {
        if (el.turnSmoothVal) el.turnSmoothVal.textContent = `${Math.round(this.state.turnSmoothing)}%`;
      });

      bindVal(el.labelStyle, 'labelStyle', e => e.value);
      bindVal(el.labelRotationInput, 'labelRotation', e => Number(e.value) || 0);
      bindVal(el.labelRadiusInput, 'labelCornerRadius', e => Number(e.value) || 0, () => {
        if (el.labelRadiusVal) el.labelRadiusVal.textContent = `${Math.round(this.state.labelCornerRadius)}px`;
        if (this.state.labelCornerRadius > 0 && !this.state.labelRounded) {
          this.state.labelRounded = true;
          if (el.labelRoundedCheck) el.labelRoundedCheck.checked = true;
        }
      });
      bindVal(el.labelRoundedCheck, 'labelRounded', e => Boolean(e.checked), () => {
        if (!this.state.labelRounded) {
          if (el.labelRadiusVal) el.labelRadiusVal.textContent = '0px (Sharp)';
        } else {
          if (el.labelRadiusVal) el.labelRadiusVal.textContent = `${Math.round(this.state.labelCornerRadius)}px`;
        }
      });
      bindVal(el.labelPadX, 'labelPaddingX', e => Math.max(4, Math.min(48, Number(e.value) || 14)));
      bindVal(el.labelPadY, 'labelPaddingY', e => Math.max(2, Math.min(32, Number(e.value) || 7)));
      bindVal(el.labelBgOpacity, 'labelBgOpacity', e => Math.max(0, Math.min(100, Number(e.value) || 88)));
      bindVal(el.labelAutoOrientCheck, 'labelAutoOrient', e => Boolean(e.checked));
      bindVal(el.uprightCheck, 'standUpright', e => Boolean(e.checked));

      bindVal(el.revealInput, 'revealDuration', e => Math.max(0.5, Math.min(60, Number(e.value) || 5)));
      bindVal(el.easingSelect, 'easing', e => e.value);
      bindVal(el.trailSelect, 'trailMode', e => e.value);
      bindVal(el.animateCheck, 'animateReveal', e => Boolean(e.checked));
      bindVal(el.animateStopsCheck, 'animateStops', e => Boolean(e.checked));
      bindVal(el.dwellCheck, 'dwellAtStops', e => Boolean(e.checked));
      bindVal(el.distUnit, 'distanceUnit', e => e.value);
      bindVal(el.counterCheck, 'showDistanceCounter', e => Boolean(e.checked));
      bindVal(el.trackerCheck, 'trackPathNull', e => Boolean(e.checked));
      bindVal(el.autoShyCheck, 'autoShy', e => Boolean(e.checked));

      // Subscribe to tile updates and featureRegistry changes so Comp Paths drawer stays 100% live
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.on === 'function') {
        this._tileBusUnsub = globalEventBus.on('tiles:loaded', () => {
          if (this.isOpen && this.canvasEditor) this.canvasEditor.scheduleRender();
        });
      }
      const reg = this.app && this.app.featureManager && this.app.featureManager.registry;
      if (reg && typeof reg.onChange === 'function') {
        this._registryUnsub = reg.onChange(() => {
          if (!this.isOpen) return;
          this._syncSwitcherUI();
          this._renderManagerList();
          if (this.canvasEditor) this.canvasEditor.scheduleRender();
        });
      }
    }

    open(options = {}) {
      this._bindEvents();
      const el = this._elements;
      if (!el.modal) return;

      this.isOpen = true;
      this.editingFeatureId = null;
      this._loadedEditSnapshot = null;
      // Ensure Comp Paths manager drawer is visible by default on open (matching Route Arc Studio)
      this._managerOpen = true;
      if (el.managerDrawer) el.managerDrawer.classList.remove('collapsed');
      if (el.managerToggleBtn) el.managerToggleBtn.classList.add('active');

      el.modal.style.display = 'flex';
      el.modal.classList.add('visible');
      if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
        try { lucide.createIcons({ root: el.modal }); } catch (_e) {}
      }

      if (options.featureId) {
        const match = this._findPathFeature(options.featureId);
        if (match) this._loadPathFeatureForEdit(match, { skipFit: false });
        else this.startNewPath();
      } else if (options.createNew) {
        this.startNewPath();
      } else {
        const existing = this._getExistingPathFeatures();
        if (existing.length > 0 && !this.editingFeatureId) {
          this._loadPathFeatureForEdit(existing[0], { skipFit: false });
        } else if (!this.editingFeatureId) {
          this.startNewPath();
        }
      }

      this._syncDomFromState();
      this._syncSwitcherUI();
      this._renderManagerList();
      this._syncSceneRefsBadge();
      const ws = this.app && this.app.systemContext && this.app.systemContext.workspace;
      if (ws && typeof ws.refreshTabStrips === 'function') ws.refreshTabStrips();
      if (this.canvasEditor) {
        this.canvasEditor.resize();
        const keepCam = options && options.preserveCamera && options.camera && Number.isFinite(Number(options.camera.centerLat));
        if (keepCam) this.applyCamera(options.camera);
        else this.canvasEditor.fitToNodes(this.state.nodes);
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            if (!this.isOpen || !this.canvasEditor) return;
            this.canvasEditor.resize();
            if (keepCam) this.applyCamera(options.camera);
            else this.canvasEditor.fitToNodes(this.state.nodes);
          });
        }
      }

      // Auto-discover existing paths in active AE comp
      const fm = this.app && this.app.featureManager;
      if (fm && typeof fm.reconcileHost === 'function' && this.app && this.app.activeCompId) {
        fm.reconcileHost().then(() => {
          if (!this.isOpen) return;
          const discovered = this._getExistingPathFeatures();
          if (options.featureId && !this.editingFeatureId) {
            const m = this._findPathFeature(options.featureId);
            if (m) this._loadPathFeatureForEdit(m);
          } else if (!options.createNew && !this.editingFeatureId && discovered.length > 0) {
            this._loadPathFeatureForEdit(discovered[0]);
          } else {
            this._syncSwitcherUI();
            this._renderManagerList();
          }
        }).catch(() => {});
      }
    }

    openForEdit(featureId) {
      this.open({ featureId });
    }

    getCamera() {
      const vp = this.canvasEditor && this.canvasEditor.viewport;
      return (vp && Number.isFinite(Number(vp.centerLat))) ? { centerLat: Number(vp.centerLat), centerLng: Number(vp.centerLng), zoom: Number(vp.zoom) || 4 } : null;
    }

    applyCamera(cam) {
      const vp = this.canvasEditor && this.canvasEditor.viewport;
      if (!cam || !vp || !Number.isFinite(Number(cam.centerLat)) || !Number.isFinite(Number(cam.centerLng))) return;
      vp.centerLat = Math.max(-85, Math.min(85, Number(cam.centerLat)));
      vp.centerLng = Number(cam.centerLng);
      if (Number.isFinite(Number(cam.zoom))) vp.zoom = Math.max(1.0, Math.min(18, Number(cam.zoom)));
      if (typeof vp.syncMapState === 'function') vp.syncMapState();
      this.canvasEditor.scheduleTileRequests();
      this.canvasEditor.scheduleRender();
    }

    _syncSceneRefsBadge() {
      const btn = this._elements && this._elements.toggleGhostsBtn;
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (!btn || !scene) return;
      const prefs = scene.getPrefs();
      const summary = scene.getSummary(this.editingFeatureId);
      btn.classList.toggle('active-ghosts', prefs.enabled !== false);
      const lbl = btn.querySelector('span');
      if (lbl) lbl.textContent = summary.total > 0 ? `Scene (${summary.total})` : 'Scene';
    }

    close() {
      this._stopPreviewPlayback();
      this.isOpen = false;
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (scene && typeof scene.closePopover === 'function') scene.closePopover();
      if (this._elements.modal) {
        this._elements.modal.style.display = 'none';
        this._elements.modal.classList.remove('visible');
      }
      if (this._elements.searchResults) {
        this._elements.searchResults.style.display = 'none';
      }
    }

    startNewPath() {
      this.editingFeatureId = null;
      this._loadedEditSnapshot = null;
      this._userEditedName = false;
      this._undoStack = [];
      this._redoStack = [];
      const ms = this.app && this.app.mapState;
      const cLat = ms && Number.isFinite(ms.latitude) ? ms.latitude : 36.2;
      const cLng = ms && Number.isFinite(ms.longitude) ? ms.longitude : 1.5;
      const z = ms && Number.isFinite(ms.zoom) ? ms.zoom : 5;
      const span = 180 / Math.pow(2, Math.max(1, Math.min(14, z)));
      this.state = this._defaultState(cLat, cLng, span);
      this.selectedNodeIndex = 0;
      this.previewProgress = 1;
      this._invalidateGeometry();
      this._syncDomFromState();
      this._syncSwitcherUI();
      this._renderManagerList();
      this._syncSceneRefsBadge();
      this._renderStopList();
      this._updateUndoRedoButtons();
      if (this.canvasEditor) this.canvasEditor.fitToNodes(this.state.nodes);
    }

    // ------------------------------------------------------------------
    // Node & Stop Operations + Undo / Redo
    // ------------------------------------------------------------------
    pushUndoSnapshot() {
      this._undoStack.push(cloneNodes(this.state.nodes));
      if (this._undoStack.length > MAX_UNDO_STEPS) this._undoStack.shift();
      this._redoStack = [];
      this._updateUndoRedoButtons();
    }

    undo() {
      if (!this._undoStack.length) return;
      this._redoStack.push(cloneNodes(this.state.nodes));
      this.state.nodes = this._undoStack.pop();
      this.selectedNodeIndex = Math.min(this.selectedNodeIndex, Math.max(0, this.state.nodes.length - 1));
      this.onNodesMutated({ skipUndo: true });
    }

    redo() {
      if (!this._redoStack.length) return;
      this._undoStack.push(cloneNodes(this.state.nodes));
      this.state.nodes = this._redoStack.pop();
      this.selectedNodeIndex = Math.min(this.selectedNodeIndex, Math.max(0, this.state.nodes.length - 1));
      this.onNodesMutated({ skipUndo: true });
    }

    _updateUndoRedoButtons() {
      const el = this._elements;
      if (el.undoBtn) el.undoBtn.disabled = this._undoStack.length === 0;
      if (el.redoBtn) el.redoBtn.disabled = this._redoStack.length === 0;
    }

    appendNode(lat, lng, label, forceStop) {
      this.pushUndoSnapshot();
      const nodes = this.state.nodes;
      // Demote old last node to regular stop/via only if it was default "Destination" and we have >= 2 nodes
      const idx = nodes.length;
      nodes.push({
        id: `n-${Date.now().toString(36)}-${idx}`,
        lat: Number(Number(lat).toFixed(5)),
        lng: Number(Number(lng).toFixed(5)),
        name: label || `Stop ${idx}`,
        isStop: forceStop !== undefined ? Boolean(forceStop) : (idx <= 1 || Boolean(label)),
        pauseSec: 0,
        color: '#f59e0b',
        discStyle: 'pulse',
        discSize: 18,
        showDisc: true,
        showLabel: true,
        labelOffsetX: 0,
        labelOffsetY: 0
      });
      this._recolorEndpoints();
      this.selectedNodeIndex = nodes.length - 1;
      this._autoSyncPathName();
      this.onNodesMutated({ skipUndo: true });
    }

    insertNodeAfter(afterIdx, lat, lng, isStop) {
      this.pushUndoSnapshot();
      const idx = Math.max(0, Math.min(this.state.nodes.length - 1, afterIdx)) + 1;
      this.state.nodes.splice(idx, 0, {
        id: `n-${Date.now().toString(36)}-${idx}`,
        lat: Number(Number(lat).toFixed(5)),
        lng: Number(Number(lng).toFixed(5)),
        name: isStop ? `Stop ${idx}` : '',
        isStop: Boolean(isStop),
        pauseSec: isStop ? 0.5 : 0,
        color: '#38bdf8',
        discStyle: 'dot-ring',
        discSize: 16,
        showDisc: true,
        showLabel: true,
        labelOffsetX: 0,
        labelOffsetY: 0,
        handleMode: 'auto',
        inHandle: null,
        outHandle: null
      });
      this.selectedNodeIndex = idx;
      this.onNodesMutated({ skipUndo: true });
      return idx;
    }

    /**
     * Exact De Casteljau split at t = 0.5 preserving the Cubic Bezier curve shape.
     */
    splitSegmentAtMidpoint(afterIdx) {
      if (typeof GeoPathMath === 'undefined' || typeof GeoPathMath.splitBezierAtMidpoint !== 'function') {
        return -1;
      }
      const split = GeoPathMath.splitBezierAtMidpoint(this.state.nodes, afterIdx, this.state.smoothing);
      if (!split) return -1;
      this.pushUndoSnapshot();
      const prevNode = this.state.nodes[afterIdx];
      const nextNode = this.state.nodes[afterIdx + 1];
      if (split.hasCurve) {
        if (prevNode) {
          prevNode.outHandle = split.prevOutHandle;
          if (!prevNode.handleMode || prevNode.handleMode === 'auto') prevNode.handleMode = 'smooth';
        }
        if (nextNode) {
          nextNode.inHandle = split.nextInHandle;
          if (!nextNode.handleMode || nextNode.handleMode === 'auto') nextNode.handleMode = 'smooth';
        }
      }
      const idx = afterIdx + 1;
      this.state.nodes.splice(idx, 0, {
        id: `n-${Date.now().toString(36)}-${idx}`,
        lat: split.lat,
        lng: split.lng,
        name: '',
        isStop: false,
        pauseSec: 0,
        color: '#38bdf8',
        discStyle: 'dot-ring',
        discSize: 16,
        showDisc: true,
        showLabel: true,
        labelOffsetX: 0,
        labelOffsetY: 0,
        handleMode: split.hasCurve ? 'smooth' : 'auto',
        inHandle: split.midInHandle,
        outHandle: split.midOutHandle
      });
      this.selectedNodeIndex = idx;
      this.onNodesMutated({ skipUndo: true });
      return idx;
    }

    /**
     * Toggle a node between Smooth Cubic Bezier and Sharp Corner (Double-click node shortcut).
     */
    toggleNodeBezierMode(idx) {
      const node = this.state.nodes[idx];
      if (!node) return;
      this.pushUndoSnapshot();
      if (node.handleMode === 'corner') {
        node.handleMode = 'auto';
        node.inHandle = null;
        node.outHandle = null;
        if ((Number(this.state.smoothing) || 0) < 10) {
          this.state.smoothing = 35;
          if (this._elements.smoothingInput) this._elements.smoothingInput.value = '35';
          if (this._elements.smoothingVal) this._elements.smoothingVal.textContent = '35%';
        }
      } else {
        node.handleMode = 'corner';
        node.inHandle = [0, 0];
        node.outHandle = [0, 0];
      }
      this.selectedNodeIndex = idx;
      this.onNodesMutated({ skipUndo: true });
    }

    deleteNodeAt(idx) {
      if (this.state.nodes.length <= 2) return;
      if (idx < 0 || idx >= this.state.nodes.length) return;
      this.pushUndoSnapshot();
      this.state.nodes.splice(idx, 1);
      this._recolorEndpoints();
      this.selectedNodeIndex = Math.max(0, Math.min(this.state.nodes.length - 1, idx - 1));
      this._autoSyncPathName();
      this.onNodesMutated({ skipUndo: true });
    }

    moveNode(idx, dir) {
      const target = idx + dir;
      if (target < 0 || target >= this.state.nodes.length) return;
      this.pushUndoSnapshot();
      const tmp = this.state.nodes[idx];
      this.state.nodes[idx] = this.state.nodes[target];
      this.state.nodes[target] = tmp;
      this._recolorEndpoints();
      this.selectedNodeIndex = target;
      this._autoSyncPathName();
      this.onNodesMutated({ skipUndo: true });
    }

    setNodePointType(idx, pointType) {
      if (idx <= 0 || idx >= this.state.nodes.length - 1) return;
      const n = this.state.nodes[idx];
      if (!n) return;
      const nextType = ['via', 'pass', 'stop'].includes(pointType) ? pointType : 'via';
      this.pushUndoSnapshot();
      n.pointType = nextType;
      if (nextType === 'via') {
        n.isStop = false;
        n.pauseSec = 0;
      } else if (nextType === 'pass') {
        n.isStop = true;
        n.pauseSec = 0;
        if (!n.name) n.name = `Waypoint ${idx}`;
        if (!n.color) n.color = '#38bdf8';
        if (!n.discStyle) n.discStyle = 'circle';
      } else {
        n.isStop = true;
        if (!n.pauseSec || Number(n.pauseSec) <= 0) n.pauseSec = 0.8;
        if (!n.name) n.name = `Stop ${idx}`;
        if (!n.color) n.color = '#a78bfa';
        if (!n.discStyle) n.discStyle = 'location';
      }
      this.selectedNodeIndex = idx;
      this.onNodesMutated({ skipUndo: true });
    }

    toggleStopAt(idx) {
      if (idx <= 0 || idx >= this.state.nodes.length - 1) return;
      const n = this.state.nodes[idx];
      if (!n) return;
      const cur = n.pointType || (n.isStop ? ((Number(n.pauseSec) || 0) > 0 ? 'stop' : 'pass') : 'via');
      const next = cur === 'via' ? 'pass' : (cur === 'pass' ? 'stop' : 'via');
      this.setNodePointType(idx, next);
    }

    reversePath() {
      if (this.state.nodes.length < 2) return;
      this.pushUndoSnapshot();
      this.state.nodes.reverse();
      // Swap incoming and outgoing Bezier handles on every node so reversed curve preserves exact geometry
      for (let i = 0; i < this.state.nodes.length; i++) {
        const n = this.state.nodes[i];
        const prevIn = Array.isArray(n.inHandle) ? n.inHandle.slice() : null;
        const prevOut = Array.isArray(n.outHandle) ? n.outHandle.slice() : null;
        n.inHandle = prevOut;
        n.outHandle = prevIn;
      }
      this._recolorEndpoints();
      this._autoSyncPathName();
      this.onNodesMutated({ skipUndo: true });
    }

    selectNode(idx) {
      this.selectedNodeIndex = Math.max(0, Math.min(this.state.nodes.length - 1, idx));
      this._renderStopList();
      if (this.canvasEditor) this.canvasEditor.scheduleRender();
    }

    _recolorEndpoints() {
      const ns = this.state.nodes;
      if (!ns.length) return;
      ns[0].isStop = true;
      if (!ns[0].color || ns[0].color === '#f59e0b') ns[0].color = '#10b981';
      if (ns.length > 1) {
        const last = ns[ns.length - 1];
        last.isStop = true;
        if (!last.color || last.color === '#10b981') last.color = '#f59e0b';
      }
    }

    _autoSyncPathName() {
      if (this._userEditedName) return;
      const ns = this.state.nodes;
      if (ns.length >= 2) {
        const a = (ns[0].name || 'Start').trim();
        const b = (ns[ns.length - 1].name || 'End').trim();
        if (a && b) {
          this.state.name = `${a} → ${b}`;
          if (this._elements.nameInput) this._elements.nameInput.value = this.state.name;
        }
      }
    }

    onNodesMutated(opts = {}) {
      this._invalidateGeometry();
      this._updateUndoRedoButtons();
      if (!opts.skipListRebuild) this._renderStopList();
      this._refreshSummaryAndCanvas();
    }

    // ------------------------------------------------------------------
    // Geometry Cache & Presets & Tabs
    // ------------------------------------------------------------------
    _invalidateGeometry() {
      this._cachedGeometry = null;
    }

    getCurrentGeometry() {
      if (this._cachedGeometry) return this._cachedGeometry;
      if (typeof GeoPathMath === 'undefined') return null;
      this._cachedGeometry = GeoPathMath.buildPathGeometry(this.state.nodes, {
        smoothing: this.state.smoothing,
        maxPoints: 3500
      });
      return this._cachedGeometry;
    }

    setToolMode(mode) {
      this.toolMode = mode;
      const el = this._elements;
      if (el.modeDraw) el.modeDraw.classList.toggle('active-draw', mode === 'draw');
      if (el.modeEdit) el.modeEdit.classList.toggle('active-edit', mode === 'edit');
      if (el.modeStop) el.modeStop.classList.toggle('active-stop', mode === 'stop');
      if (el.modePan) el.modePan.classList.toggle('active-pan', mode === 'pan');
      if (el.mapCanvas) {
        el.mapCanvas.classList.toggle('mode-pan', mode === 'pan');
      }
      if (el.hintBadge) {
        const hints = {
          edit: 'Edit: Drag nodes or Bezier knobs (Alt=Break, Shift=15°) • Double-click node=Smooth/Sharp • Del=Remove',
          draw: 'Draw: Click map to add points • Drag Bezier knobs (Alt=Break) or + midpoints • Del=Remove',
          stop: 'Stop Mode: Click any node to toggle it as a labeled Stop checkpoint',
          pan: 'Pan Mode: Drag to move map • Scroll to zoom'
        };
        el.hintBadge.textContent = hints[mode] || hints.edit;
      }
      if (this.canvasEditor) {
        this.canvasEditor._updateCursor(null);
        this.canvasEditor.scheduleRender();
      }
    }

    applyPreset(presetId) {
      if (typeof GeoPathMath === 'undefined' || !GeoPathMath.PRESETS || !GeoPathMath.PRESETS[presetId]) return;
      this._activePreset = presetId;
      const preset = GeoPathMath.PRESETS[presetId];
      Object.assign(this.state, preset);
      this._invalidateGeometry();
      this._syncDomFromState();
      this._refreshSummaryAndCanvas();
    }

    _switchTab(tabId) {
      const modal = this._elements.modal;
      if (!modal) return;
      const btns = modal.querySelectorAll('[data-path-tab]');
      const panes = modal.querySelectorAll('[data-path-pane]');
      for (let i = 0; i < btns.length; i++) {
        const active = btns[i].getAttribute('data-path-tab') === tabId;
        btns[i].classList.toggle('active', active);
        btns[i].setAttribute('aria-selected', active ? 'true' : 'false');
      }
      for (let i = 0; i < panes.length; i++) {
        panes[i].classList.toggle('active', panes[i].getAttribute('data-path-pane') === tabId);
      }
    }

    // ------------------------------------------------------------------
    // Road Snapping (Optional OSRM HTTPS via RoadRoutingService)
    // ------------------------------------------------------------------
    async _handleSnapToRoads() {
      const btn = this._elements.snapRoadsBtn;
      const svc = this.app && this.app.roadRoutingService;
      if (!svc || typeof svc.snapPathToRoads !== 'function') {
        this._toast('Road routing service is unavailable.', 'warning');
        return;
      }
      if (this.state.nodes.length < 2) {
        this._toast('Add at least 2 points before snapping to roads.', 'warning');
        return;
      }
      if (btn) {
        btn.disabled = true;
        btn.classList.add('is-loading');
      }
      try {
        const res = await svc.snapPathToRoads(this.state.nodes, {
          profile: this.state.routingProfile || 'driving'
        });
        if (!res || !res.ok || !Array.isArray(res.nodes) || res.nodes.length < 2) {
          this._toast((res && res.error) || 'Road snap unavailable offline — keeping straight/smoothed path.', 'warning');
          return;
        }
        this.pushUndoSnapshot();
        this.state.nodes = res.nodes;
        this.selectedNodeIndex = 0;
        this.onNodesMutated({ skipUndo: true });
        if (this.canvasEditor) this.canvasEditor.fitToNodes(this.state.nodes);
        const kmStr = res.distanceKm ? ` (${Math.round(res.distanceKm)} km)` : '';
        this._toast(`Snapped route to real ${this.state.routingProfile} roads${kmStr}!`, 'success');
      } catch (err) {
        this._toast(`Road snap failed: ${(err && err.message) || err}`, 'warning');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.classList.remove('is-loading');
        }
      }
    }

    // ------------------------------------------------------------------
    // GeoJSON / GPX / KML File Import & GeoJSON Export
    // ------------------------------------------------------------------
    _handleImportFile(file) {
      if (!file || typeof FileReader === 'undefined' || typeof GeoPathMath === 'undefined') return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = GeoPathMath.parsePathImportText(String(reader.result || ''), file.name || '');
          if (!parsed || !Array.isArray(parsed.nodes) || parsed.nodes.length < 2) {
            this._toast('No valid line path found in file (supports GeoJSON LineString/MultiLineString, GPX, KML).', 'warning');
            return;
          }
          this.pushUndoSnapshot();
          this.state.nodes = parsed.nodes;
          if (parsed.name) {
            this.state.name = parsed.name;
            this._userEditedName = true;
            if (this._elements.nameInput) this._elements.nameInput.value = parsed.name;
          }
          this.selectedNodeIndex = 0;
          this.onNodesMutated({ skipUndo: true });
          if (this.canvasEditor) this.canvasEditor.fitToNodes(this.state.nodes);
          const stopCount = parsed.nodes.filter((n, i) => i === 0 || i === parsed.nodes.length - 1 || n.isStop).length;
          this._toast(`Imported ${parsed.format.toUpperCase()} path: ${parsed.nodes.length} vertices, ${stopCount} stops.`, 'success');
        } catch (err) {
          this._toast(`Import failed: ${(err && err.message) || err}`, 'error');
        }
      };
      reader.readAsText(file);
    }

    _handleExportGeoJSON() {
      if (typeof GeoPathMath === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return;
      const fc = GeoPathMath.exportPathToGeoJSON(this.state);
      const blob = new Blob([JSON.stringify(fc, null, 2)], { type: 'application/geo+json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = String(this.state.name || 'opengeo-path').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'opengeo-path';
      a.download = `${slug}.geojson`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this._toast(`Exported ${slug}.geojson`, 'success');
    }

    // ------------------------------------------------------------------
    // Search Bar (Offline Gazetteer + UniversalGeoParser URL/Coords)
    // ------------------------------------------------------------------
    _onSearchInput(immediate) {
      if (this._searchDebounceTimer) clearTimeout(this._searchDebounceTimer);
      const run = () => {
        const el = this._elements;
        if (!el.searchInput || !el.searchResults) return;
        const query = String(el.searchInput.value || '').trim();
        while (el.searchResults.firstChild) el.searchResults.removeChild(el.searchResults.firstChild);
        if (!query) {
          el.searchResults.style.display = 'none';
          return;
        }
        const matches = [];
        const searchCtx = this.app && this.app.systemContext && this.app.systemContext.search;
        if (searchCtx && typeof searchCtx.parseGeoInput === 'function') {
          try {
            const p = searchCtx.parseGeoInput(query);
            if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
              matches.push({ name: p.label || `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`, lat: p.lat, lng: p.lng, sub: p.source || 'Coordinates' });
            }
          } catch (_e) {}
        }
        if (searchCtx && typeof searchCtx.searchLocalPlaces === 'function') {
          try {
            const local = searchCtx.searchLocalPlaces(query, 6) || [];
            for (let i = 0; i < local.length; i++) {
              if (Number.isFinite(local[i].lat) && Number.isFinite(local[i].lng)) {
                matches.push({ name: local[i].name || local[i].display_name || query, lat: local[i].lat, lng: local[i].lng, sub: local[i].country || 'Place' });
              }
            }
          } catch (_e) {}
        } else {
          const sp = this.app && this.app.searchPanel;
          if (sp && typeof sp.searchLocal === 'function') {
            try {
              const local = sp.searchLocal(query, 6) || [];
              for (let i = 0; i < local.length; i++) {
                if (Number.isFinite(local[i].lat) && Number.isFinite(local[i].lng)) {
                  matches.push({ name: local[i].name || local[i].display_name || query, lat: local[i].lat, lng: local[i].lng, sub: local[i].country || 'Place' });
                }
              }
            } catch (_e) {}
          }
        }
        if (!matches.length) {
          el.searchResults.style.display = 'none';
          return;
        }
        el.searchResults.style.display = 'block';
        for (let i = 0; i < Math.min(6, matches.length); i++) {
          const item = matches[i];
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'og-studio-search-item';
          row.title = `Add ${item.name} to path`;
          const strong = document.createElement('strong');
          strong.textContent = item.name;
          const sub = document.createElement('span');
          sub.textContent = item.sub;
          row.appendChild(strong);
          row.appendChild(sub);
          row.addEventListener('click', () => {
            this.appendNode(item.lat, item.lng, item.name, true);
            if (this.canvasEditor) this.canvasEditor.focusLatLng(item.lat, item.lng, 6);
            el.searchInput.value = '';
            el.searchResults.style.display = 'none';
          });
          el.searchResults.appendChild(row);
        }
      };
      if (immediate) run();
      else this._searchDebounceTimer = setTimeout(run, 160);
    }

    // ------------------------------------------------------------------
    // Preview Playback
    // ------------------------------------------------------------------
    _togglePreviewPlayback() {
      if (this._isPlayingPreview) {
        this._stopPreviewPlayback();
        return;
      }
      this._isPlayingPreview = true;
      if (this.previewProgress >= 0.99) this.previewProgress = 0;
      const durMs = Math.max(800, (Number(this.state.revealDuration) || 5) * 1000);
      this._playStartMs = performance.now() - this.previewProgress * durMs;
      if (this._elements.playBtn) this._elements.playBtn.textContent = '❚❚';
      const tick = (now) => {
        if (!this._isPlayingPreview || !this.isOpen) return;
        const p = Math.min(1, (now - this._playStartMs) / durMs);
        this.previewProgress = p;
        if (this._elements.scrubInput) this._elements.scrubInput.value = String(Math.round(p * 100));
        if (this._elements.scrubVal) this._elements.scrubVal.textContent = `${Math.round(p * 100)}%`;
        if (this.canvasEditor) this.canvasEditor.scheduleRender();
        if (p >= 1) {
          this._stopPreviewPlayback();
        } else {
          this._playRafId = requestAnimationFrame(tick);
        }
      };
      this._playRafId = requestAnimationFrame(tick);
    }

    _stopPreviewPlayback() {
      this._isPlayingPreview = false;
      if (this._playRafId) {
        cancelAnimationFrame(this._playRafId);
        this._playRafId = null;
      }
      if (this._elements.playBtn) this._elements.playBtn.textContent = '▶';
    }

    // ------------------------------------------------------------------
    // DOM Sync & Comp Paths Manager
    // ------------------------------------------------------------------
    _syncDomFromState() {
      const el = this._elements;
      const s = this.state;
      if (!el.modal) return;
      if (el.nameInput) el.nameInput.value = s.name || '';
      if (el.smoothingInput) el.smoothingInput.value = String(Math.round(s.smoothing || 0));
      if (el.smoothingVal) el.smoothingVal.textContent = `${Math.round(s.smoothing || 0)}%`;
      if (el.routingProfile) el.routingProfile.value = s.routingProfile || 'driving';
      if (el.guideCheck) el.guideCheck.checked = Boolean(s.guideLineEnabled);

      if (el.colorInput) el.colorInput.value = s.color || '#f59e0b';
      if (el.widthInput) el.widthInput.value = String(s.strokeWidth || 6);
      if (el.lineStyle) el.lineStyle.value = s.lineStyle || 'double-road';
      if (el.casingCheck) el.casingCheck.checked = Boolean(s.casingEnabled);
      if (el.glowCheck) el.glowCheck.checked = Boolean(s.glowEnabled);
      if (el.gradientCheck) el.gradientCheck.checked = Boolean(s.gradientStroke);

      if (el.vehicleColor) el.vehicleColor.value = s.vehicleColor || '#ffffff';
      if (el.vehicleStyle) el.vehicleStyle.value = s.vehicleStyle || 'car';
      if (el.vehicleSize) el.vehicleSize.value = String(s.vehicleSize || 26);
      if (el.orientationMode) el.orientationMode.value = s.orientationMode || 'top-down';
      if (el.vehicleAngle) el.vehicleAngle.value = String(s.vehicleAngleOffset || 0);
      if (el.turnSmoothInput) el.turnSmoothInput.value = String(Math.round(s.turnSmoothing || 60));
      if (el.turnSmoothVal) el.turnSmoothVal.textContent = `${Math.round(s.turnSmoothing || 60)}%`;

      if (el.labelStyle) el.labelStyle.value = s.labelStyle || 'pill';
      if (el.labelRotationInput) el.labelRotationInput.value = String(s.labelRotation || 0);
      if (el.labelRadiusInput) el.labelRadiusInput.value = String(s.labelCornerRadius || 10);
      if (el.labelRoundedCheck) el.labelRoundedCheck.checked = s.labelRounded !== false;
      if (el.labelRadiusVal) el.labelRadiusVal.textContent = s.labelRounded === false ? '0px (Sharp)' : `${Math.round(s.labelCornerRadius || 0)}px`;
      if (el.labelPadX) el.labelPadX.value = String(s.labelPaddingX || 14);
      if (el.labelPadY) el.labelPadY.value = String(s.labelPaddingY || 7);
      if (el.labelBgOpacity) el.labelBgOpacity.value = String(s.labelBgOpacity !== undefined ? s.labelBgOpacity : 88);
      if (el.labelAutoOrientCheck) el.labelAutoOrientCheck.checked = s.labelAutoOrient !== false;
      if (el.uprightCheck) el.uprightCheck.checked = Boolean(s.standUpright);

      if (el.revealInput) el.revealInput.value = String(s.revealDuration || 5);
      if (el.easingSelect) el.easingSelect.value = s.easing || 'easeInOut';
      if (el.trailSelect) el.trailSelect.value = s.trailMode || 'draw';
      if (el.animateCheck) el.animateCheck.checked = s.animateReveal !== false;
      if (el.animateStopsCheck) el.animateStopsCheck.checked = s.animateStops !== false;
      if (el.dwellCheck) el.dwellCheck.checked = s.dwellAtStops !== false;
      if (el.distUnit) el.distUnit.value = s.distanceUnit || 'km';
      if (el.counterCheck) el.counterCheck.checked = s.showDistanceCounter !== false;
      if (el.trackerCheck) el.trackerCheck.checked = s.trackPathNull !== false;
      if (el.autoShyCheck) el.autoShyCheck.checked = s.autoShy !== false;

      if (el.presetsBar) {
        const btns = el.presetsBar.querySelectorAll('[data-path-preset]');
        for (let i = 0; i < btns.length; i++) {
          btns[i].classList.toggle('active', btns[i].getAttribute('data-path-preset') === this._activePreset);
        }
      }
      if (el.scrubInput) el.scrubInput.value = String(Math.round(this.previewProgress * 100));
      if (el.scrubVal) el.scrubVal.textContent = `${Math.round(this.previewProgress * 100)}%`;

      this.setToolMode(this.toolMode);
      this._renderStopList();
      this._refreshSummaryAndCanvas();
    }

    _renderStopList() {
      if (!this.stopListView) return;
      this.stopListView.render(this.state.nodes, this.selectedNodeIndex, this.getCurrentGeometry());
    }

    _refreshSummaryAndCanvas() {
      const geom = this.getCurrentGeometry();
      const el = this._elements;
      const distKm = geom ? geom.totalDistanceKm : 0;
      const unit = this.state.distanceUnit === 'mi' ? 'mi' : 'km';
      const distVal = unit === 'mi' ? Math.round(distKm * 0.621371) : Math.round(distKm);
      const stopCount = geom ? geom.stops.length : 0;

      if (el.metricsBadge) {
        el.metricsBadge.textContent = `${distVal.toLocaleString()} ${unit} • ${this.state.nodes.length} pts • ${stopCount} stops`;
      }
      if (el.footerSummary) {
        const styleName = String(this.state.lineStyle || 'double-road').replace('-', ' ');
        const vehName = this.state.vehicleStyle && this.state.vehicleStyle !== 'none' ? this.state.vehicleStyle : 'no vehicle';
        const modeTag = this.editingFeatureId ? 'Editing Existing Path' : 'New Ground Path';
        el.footerSummary.textContent = `${modeTag} • ${styleName} • ${vehName} • ${distVal.toLocaleString()} ${unit}`;
      }
      if (el.createBtn) {
        const lbl = el.createBtn.querySelector ? (el.createBtn.querySelector('span') || el.createBtn) : el.createBtn;
        lbl.textContent = 'Apply Ground Path';
      }
      if (this.canvasEditor) this.canvasEditor.scheduleRender();
    }

    _getExistingPathFeatures() {
      const fm = this.app && this.app.featureManager;
      const list = (fm && fm.registry && typeof fm.registry.list === 'function')
        ? fm.registry.list()
        : (fm && typeof fm.getFeatures === 'function' ? fm.getFeatures() : []);
      return list.filter(f => f && (
        f.type === 'path' ||
        (f.previewPayload && f.previewPayload.dataset === 'ground-path') ||
        String(f.id || '').indexOf('path-') === 0
      ));
    }

    _findPathFeature(featureId) {
      return this._getExistingPathFeatures().find(f => f.id === featureId) || null;
    }

    _loadPathFeatureForEdit(item, opts = {}) {
      if (!item) return;
      this.editingFeatureId = item.id;
      const saved = (item.previewPayload && item.previewPayload.pathState) || null;
      this.state = Object.assign(this._defaultState(), saved || { name: item.name || 'Road Route' });
      if (saved && Array.isArray(saved.nodes) && saved.nodes.length >= 2) {
        this.state.nodes = cloneNodes(saved.nodes);
      }
      this._loadedEditSnapshot = JSON.parse(JSON.stringify(this.state));
      this._undoStack = [];
      this._redoStack = [];
      this._userEditedName = true;
      this.selectedNodeIndex = 0;
      this.previewProgress = 1;
      this._invalidateGeometry();
      this._syncSwitcherUI();
      this._syncDomFromState();
      this._renderManagerList();
      if (!opts.skipFit && this.canvasEditor) this.canvasEditor.fitToNodes(this.state.nodes);
    }

    _syncSwitcherUI() {
      const el = this._elements;
      const items = this._getExistingPathFeatures();
      if (el.managerCountLabel) el.managerCountLabel.textContent = `Paths (${items.length})`;
      if (el.staggerBtn) el.staggerBtn.style.display = items.length >= 2 ? 'inline-flex' : 'none';
      if (el.newBtn) el.newBtn.style.display = this.editingFeatureId ? 'inline-flex' : 'none';
      if (el.activeSelect) {
        while (el.activeSelect.firstChild) el.activeSelect.removeChild(el.activeSelect.firstChild);
        if (items.length > 0) {
          el.activeSelect.style.display = 'inline-block';
          const newOpt = document.createElement('option');
          newOpt.value = '';
          newOpt.textContent = '+ New Ground Path';
          el.activeSelect.appendChild(newOpt);
          for (let i = 0; i < items.length; i++) {
            const opt = document.createElement('option');
            opt.value = items[i].id;
            opt.textContent = items[i].name || items[i].id;
            if (items[i].id === this.editingFeatureId) opt.selected = true;
            el.activeSelect.appendChild(opt);
          }
        } else {
          el.activeSelect.style.display = 'none';
        }
      }
    }

    _createActionIconSvg(kind) {
      if (typeof document === 'undefined' || typeof document.createElementNS !== 'function') {
        const s = document.createElement('span');
        s.textContent = kind;
        return s;
      }
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      const addPath = d => {
        const p = document.createElementNS(ns, 'path');
        p.setAttribute('d', d);
        svg.appendChild(p);
      };
      if (kind === 'eye') {
        addPath('M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z');
        const c = document.createElementNS(ns, 'circle');
        c.setAttribute('cx', '12'); c.setAttribute('cy', '12'); c.setAttribute('r', '3');
        svg.appendChild(c);
      } else if (kind === 'eye-off') {
        addPath('M9.88 9.88a3 3 0 1 0 4.24 4.24');
        addPath('M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68');
        addPath('M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61');
        addPath('m2 2 20 20');
      } else if (kind === 'copy') {
        addPath('M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2');
        addPath('M8 2h8v4H8z');
      } else if (kind === 'crosshair') {
        const c = document.createElementNS(ns, 'circle');
        c.setAttribute('cx', '12'); c.setAttribute('cy', '12'); c.setAttribute('r', '7');
        svg.appendChild(c);
        addPath('M12 2v3M12 19v3M2 12h3M19 12h3');
      } else if (kind === 'video') {
        addPath('m22 8-6 4 6 4V8Z');
        const r = document.createElementNS(ns, 'rect');
        r.setAttribute('x', '2'); r.setAttribute('y', '6'); r.setAttribute('width', '14'); r.setAttribute('height', '12'); r.setAttribute('rx', '2');
        svg.appendChild(r);
      } else if (kind === 'trash') {
        addPath('M3 6h18');
        addPath('M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6');
        addPath('M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2');
      }
      return svg;
    }

    _renderManagerList() {
      const listEl = this._elements.managerList;
      if (!listEl || typeof document === 'undefined') return;
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

      const items = this._getExistingPathFeatures();
      if (this._elements.managerCountLabel) {
        this._elements.managerCountLabel.textContent = `Paths (${items.length})`;
      }
      if (this._elements.staggerBtn) {
        const aeCount = items.filter(p => p.hostPresent).length;
        this._elements.staggerBtn.style.display = aeCount >= 2 ? 'inline-block' : 'none';
      }

      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'og-studio-manager-empty';
        empty.textContent = 'No ground paths in this composition yet. Edit or draw a path on the map, import GeoJSON / GPX, or click Scan Comp.';
        listEl.appendChild(empty);
        return;
      }

      const fm = this.app && this.app.featureManager;
      items.forEach(item => {
        const p = item.previewPayload || {};
        const ps = p.pathState || {};
        const nodes = Array.isArray(ps.nodes) ? ps.nodes : [];
        const stops = Array.isArray(p.pathStops) ? p.pathStops : [];
        const firstNode = nodes[0] || stops[0] || {};
        const lastNode = nodes[nodes.length - 1] || stops[stops.length - 1] || {};
        const startCol = firstNode.color || '#10b981';
        const endCol = lastNode.color || ps.color || '#f59e0b';
        const roadCol = ps.color || '#f59e0b';
        const vehLabel = (ps.vehicleStyle && ps.vehicleStyle !== 'none') ? String(ps.vehicleStyle).toUpperCase() : 'PATH';
        const distText = Number.isFinite(Number(p.distanceKm)) ? `${Math.round(p.distanceKm).toLocaleString()} km` : '';
        const stopsText = stops.length ? `${stops.length} stops` : '';
        const layersText = (item.ae && item.ae.layerCount) ? `${item.ae.layerCount} layers` : (item.hostPresent ? 'In AE' : 'Preview');

        const card = document.createElement('div');
        card.className = 'og-studio-card' + (item.id === this.editingFeatureId ? ' active' : '');
        card.setAttribute('data-path-id', item.id);

        // Top row: Name + Vehicle badge
        const top = document.createElement('div');
        top.className = 'og-studio-card-top';
        const title = document.createElement('span');
        title.className = 'og-studio-card-title';
        title.textContent = item.name || ps.name || item.id;
        const badge = document.createElement('span');
        badge.className = 'og-studio-card-badge';
        badge.textContent = vehLabel;
        top.appendChild(title);
        top.appendChild(badge);

        // Visual strip: Start dot + name -- road bar -- End name + dot
        const visual = document.createElement('div');
        visual.className = 'og-studio-card-visual';
        const dA = document.createElement('span');
        dA.className = 'og-studio-card-dot';
        dA.style.backgroundColor = startCol;
        const nA = document.createElement('span');
        nA.className = 'og-studio-card-endpoint';
        nA.textContent = firstNode.name || 'Start';
        const line = document.createElement('span');
        line.className = 'og-studio-card-line';
        line.style.backgroundColor = roadCol;
        const nB = document.createElement('span');
        nB.className = 'og-studio-card-endpoint';
        nB.textContent = lastNode.name || 'End';
        const dB = document.createElement('span');
        dB.className = 'og-studio-card-dot';
        dB.style.backgroundColor = endCol;
        visual.appendChild(dA);
        visual.appendChild(nA);
        visual.appendChild(line);
        visual.appendChild(nB);
        visual.appendChild(dB);

        // Meta row
        const metaRow = document.createElement('div');
        metaRow.className = 'og-studio-card-meta';
        const leftMeta = document.createElement('span');
        leftMeta.textContent = [distText, stopsText, layersText].filter(Boolean).join(' • ');
        const rightMeta = document.createElement('span');
        rightMeta.textContent = item.hostPresent ? ((item.ae && item.ae.pathMeta && item.ae.pathMeta.pathState) ? 'AE Synced' : 'In AE') : 'Preview';
        metaRow.appendChild(leftMeta);
        metaRow.appendChild(rightMeta);

        // Action buttons (shared Ring 0 studio card actions)
        const actions = document.createElement('div');
        actions.className = 'og-studio-card-actions';

        const makeBtn = (icon, titleTxt, isDanger, onClick) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'og-studio-card-btn' + (isDanger ? ' danger' : '');
          b.title = titleTxt;
          b.setAttribute('aria-label', titleTxt);
          b.appendChild(this._createActionIconSvg(icon));
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick();
          });
          return b;
        };

        actions.appendChild(makeBtn(item.visible !== false ? 'eye' : 'eye-off', item.visible !== false ? 'Hide path' : 'Show path', false, async () => {
          if (fm && typeof fm.setVisibility === 'function') {
            await fm.setVisibility(item.id, item.visible === false);
            this._renderManagerList();
            if (this.canvasEditor) this.canvasEditor.scheduleRender();
          }
        }));
        if (item.hostPresent) {
          actions.appendChild(makeBtn('crosshair', 'Select path layers in After Effects', false, async () => {
            if (fm && typeof fm.selectPathInAE === 'function') await fm.selectPathInAE(item.id);
          }));
          actions.appendChild(makeBtn('video', 'Auto-keyframe AE Chase Camera along this path', false, async () => {
            if (fm && typeof fm.flyCameraAlongPath === 'function' && typeof GeoPathMath !== 'undefined' && nodes.length >= 2) {
              const keys = GeoPathMath.computeChaseCameraKeyframes(ps, { duration: ps.revealDuration || 5 });
              if (keys.length) {
                await fm.flyCameraAlongPath(keys);
                this._toast(`Created ${keys.length} Chase Camera keyframes for "${item.name}"!`, 'success');
              }
            }
          }));
        }
        actions.appendChild(makeBtn('copy', 'Duplicate ground path', false, async () => {
          if (fm && typeof fm.duplicatePath === 'function') {
            const dup = await fm.duplicatePath(item.id);
            this._syncSwitcherUI();
            this._renderManagerList();
            if (dup && dup.featureId) {
              const created = this._findPathFeature(dup.featureId);
              if (created) this._loadPathFeatureForEdit(created);
            }
          }
        }));
        actions.appendChild(makeBtn('trash', 'Delete path from AE and OpenGeo', true, async () => {
          if (!fm || typeof fm.deleteFeature !== 'function') return;
          const ok = (this.app && this.app.dialog && typeof this.app.dialog.confirm === 'function')
            ? await this.app.dialog.confirm({
                title: 'Delete Ground Path',
                message: `Delete “${item.name}” from After Effects and OpenGeo?`,
                confirmLabel: 'Delete', cancelLabel: 'Cancel', danger: true
              })
            : true;
          if (!ok) return;
          await fm.deleteFeature(item.id);
          if (this.editingFeatureId === item.id) this.startNewPath();
          this._syncSwitcherUI();
          this._renderManagerList();
        }));

        card.appendChild(top);
        card.appendChild(visual);
        card.appendChild(metaRow);
        card.appendChild(actions);
        card.addEventListener('click', () => this._loadPathFeatureForEdit(item));
        listEl.appendChild(card);
      });
    }

    async _scanCompositionPaths() {
      const fm = this.app && this.app.featureManager;
      if (!fm || typeof fm.reconcileHost !== 'function') return;
      try {
        await fm.reconcileHost();
        this._syncSwitcherUI();
        this._renderManagerList();
        const count = this._getExistingPathFeatures().length;
        this._toast(`Found ${count} ground path${count === 1 ? '' : 's'} in active composition.`, 'info');
      } catch (err) {
        this._toast(`Scan failed: ${(err && err.message) || err}`, 'error');
      }
    }

    async _staggerAllPaths() {
      const fm = this.app && this.app.featureManager;
      if (!fm || typeof fm.staggerPaths !== 'function') return;
      const items = this._getExistingPathFeatures().filter(f => f.hostPresent);
      if (items.length < 2) {
        this._toast('Need at least 2 ground paths in AE to stagger.', 'warning');
        return;
      }
      await fm.staggerPaths(items.map(f => f.id), 0.5);
      this._toast(`Staggered ${items.length} ground paths sequentially in AE timeline!`, 'success');
    }

    async _flyChaseCamera() {
      const fm = this.app && this.app.featureManager;
      if (!fm || typeof fm.flyCameraAlongPath !== 'function' || typeof GeoPathMath === 'undefined') return;
      const keyframes = GeoPathMath.computeChaseCameraKeyframes(this.state, {
        duration: this.state.revealDuration
      });
      if (!keyframes.length) return;
      await fm.flyCameraAlongPath(keyframes);
      this._toast(`Created ${keyframes.length} Chase Camera keyframes along path!`, 'success');
    }

    // ------------------------------------------------------------------
    // Smart Submit (Live Patch vs Full Rebuild)
    // ------------------------------------------------------------------
    _canLivePatch(existingItem) {
      if (!existingItem || !existingItem.hostPresent || !this._loadedEditSnapshot) return false;
      const a = this._loadedEditSnapshot;
      const b = this.state;
      if (!Array.isArray(a.nodes) || !Array.isArray(b.nodes) || a.nodes.length !== b.nodes.length) return false;
      const sameHandle = (h1, h2) => {
        if (!h1 && !h2) return true;
        if (!h1 || !h2) return false;
        return Math.abs((Number(h1[0]) || 0) - (Number(h2[0]) || 0)) < 1e-3 &&
          Math.abs((Number(h1[1]) || 0) - (Number(h2[1]) || 0)) < 1e-3;
      };
      for (let i = 0; i < a.nodes.length; i++) {
        if (Math.abs((Number(a.nodes[i].lat) || 0) - (Number(b.nodes[i].lat) || 0)) > 1e-5) return false;
        if (Math.abs((Number(a.nodes[i].lng) || 0) - (Number(b.nodes[i].lng) || 0)) > 1e-5) return false;
        if (Boolean(a.nodes[i].isStop) !== Boolean(b.nodes[i].isStop)) return false;
        if (String(a.nodes[i].pointType || '') !== String(b.nodes[i].pointType || '')) return false;
        if (String(a.nodes[i].discStyle || '') !== String(b.nodes[i].discStyle || '')) return false;
        if (Number(a.nodes[i].discSize || 16) !== Number(b.nodes[i].discSize || 16)) return false;
        if (Boolean(a.nodes[i].showDisc !== false) !== Boolean(b.nodes[i].showDisc !== false)) return false;
        if (Boolean(a.nodes[i].showLabel !== false) !== Boolean(b.nodes[i].showLabel !== false)) return false;
        if (String(a.nodes[i].name || '') !== String(b.nodes[i].name || '')) return false;
        if (Math.abs((Number(a.nodes[i].pauseSec) || 0) - (Number(b.nodes[i].pauseSec) || 0)) > 1e-4) return false;
        if (String(a.nodes[i].handleMode || 'auto') !== String(b.nodes[i].handleMode || 'auto')) return false;
        if (!sameHandle(a.nodes[i].inHandle, b.nodes[i].inHandle)) return false;
        if (!sameHandle(a.nodes[i].outHandle, b.nodes[i].outHandle)) return false;
      }
      return (
        Math.abs((Number(a.smoothing) || 0) - (Number(b.smoothing) || 0)) < 1e-4 &&
        String(a.lineStyle || '') === String(b.lineStyle || '') &&
        Boolean(a.guideLineEnabled) === Boolean(b.guideLineEnabled) &&
        Boolean(a.casingEnabled) === Boolean(b.casingEnabled) &&
        Boolean(a.glowEnabled) === Boolean(b.glowEnabled) &&
        Boolean(a.gradientStroke) === Boolean(b.gradientStroke) &&
        String(a.vehicleStyle || '') === String(b.vehicleStyle || '') &&
        String(a.orientationMode || '') === String(b.orientationMode || '') &&
        Boolean(a.trackPathNull) === Boolean(b.trackPathNull) &&
        Boolean(a.showDistanceCounter) === Boolean(b.showDistanceCounter) &&
        String(a.labelStyle || '') === String(b.labelStyle || '') &&
        Boolean(a.animateReveal) === Boolean(b.animateReveal) &&
        Boolean(a.dwellAtStops) === Boolean(b.dwellAtStops) &&
        Boolean(a.autoShy) === Boolean(b.autoShy)
      );
    }

    async _handleSubmit() {
      if (typeof GeoPathMath === 'undefined' || this._submitting) return;
      if (!Array.isArray(this.state.nodes) || this.state.nodes.length < 2) {
        this._toast('Please place at least 2 points on the map.', 'warning');
        return;
      }
      this._submitting = true;
      const btn = this._elements && this._elements.createBtn;
      const btnLbl = btn && btn.querySelector ? (btn.querySelector('span') || btn) : btn;
      if (btn) btn.disabled = true;
      if (btnLbl) btnLbl.textContent = 'Applying...';
      const fm = this.app && this.app.featureManager;
      const existing = this.editingFeatureId ? this._findPathFeature(this.editingFeatureId) : null;
      const featureId = this.editingFeatureId || `path-${Date.now().toString(36)}`;
      const refZoom = (this.app && this.app.mapState && Number.isFinite(this.app.mapState.compZoom)) ? this.app.mapState.compZoom : 5;
      const payload = GeoPathMath.buildPathPayload(Object.assign({}, this.state, { featureId, referenceZoom: refZoom }));
      const refreshAfterApply = () => {
        this.editingFeatureId = featureId;
        this._loadedEditSnapshot = JSON.parse(JSON.stringify(this.state));
        this._syncSwitcherUI(); this._renderManagerList(); this._syncSceneRefsBadge();
        const ws = this.app && this.app.systemContext && this.app.systemContext.workspace;
        if (ws && typeof ws.refreshTabStrips === 'function') ws.refreshTabStrips();
        if (this.canvasEditor) this.canvasEditor.scheduleRender();
      };
      try {
        if (existing && this._canLivePatch(existing) && fm && typeof fm.patchPathLive === 'function') {
          if (await fm.patchPathLive(featureId, payload)) { refreshAfterApply(); this._toast('Applied Ground Path changes live in AE!', 'success'); return; }
        }
        if (fm && typeof fm.drawPayloadInAE === 'function' && this.app && this.app.activeCompId) {
          await fm.drawPayloadInAE(payload, 'path');
          this._toast(`Applied "${payload.displayName}" in AE!`, 'success');
        } else if (fm && typeof fm.registerPreview === 'function') {
          await fm.registerPreview(payload, 'path');
          this._toast(`Applied "${payload.displayName}" to map preview.`, 'info');
        }
        refreshAfterApply();
      } catch (err) {
        this._toast('Ground path apply failed: ' + (err && err.message ? err.message : err), 'error');
      } finally {
        this._submitting = false; if (btn) btn.disabled = false; if (btnLbl) btnLbl.textContent = 'Apply Ground Path';
      }
    }

    _toast(message, type) {
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
        globalEventBus.emit('toast:show', { message, type: type || 'info' });
      }
    }

    dispose() {
      this._stopPreviewPlayback();
      if (this._searchDebounceTimer) clearTimeout(this._searchDebounceTimer);
      if (this._tileBusUnsub) {
        try { this._tileBusUnsub(); } catch (_e) {}
        this._tileBusUnsub = null;
      }
      if (this._registryUnsub) {
        try { this._registryUnsub(); } catch (_e) {}
        this._registryUnsub = null;
      }
      if (this._scenePrefsUnsub) {
        try { this._scenePrefsUnsub(); } catch (_e) {}
        this._scenePrefsUnsub = null;
      }
      if (this.canvasEditor) this.canvasEditor.dispose();
      while (this._domCleanups.length) {
        const fn = this._domCleanups.pop();
        try { fn(); } catch (_e) {}
      }
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PathStudioModal;
  }
  if (typeof window !== 'undefined') {
    window.PathStudioModal = PathStudioModal;
  }
})();
