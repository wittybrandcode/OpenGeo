/**
 * OpenGeo — PathStudioDomBinder (Ring 2: 11-path-studio)
 *
 * DOM caching, event wiring, inspector sync, tab switching, tool modes,
 * style presets, and preview playback mixin for PathStudioModal.
 */
(function () {
  'use strict';

  const PathStudioDomBinder = {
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
        strokeCap: byId('path-stroke-cap'),
        strokeJoin: byId('path-stroke-join'),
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
    },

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
          const dlg = document.getElementById('opengeo-dialog');
          if (dlg && (dlg.classList.contains('visible') || (dlg.style && dlg.style.display && dlg.style.display !== 'none'))) return;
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
      const palSvc = this.app && this.app.systemContext && this.app.systemContext.palette;
      if (palSvc && typeof palSvc.onChange === 'function') {
        const unsubPal = palSvc.onChange((ev) => {
          if (ev && (ev.reason === 'favorite' || ev.reason === 'strict-toggle' || ev.reason === 'composition-restore')) return;
          const strict = typeof palSvc.isStrictEnforcement === 'function' ? palSvc.isStrictEnforcement() : true;
          const curItem = this.editingFeatureId ? this._findPathFeature(this.editingFeatureId) : null;
          if (curItem && (curItem.colorLocked === true || !strict)) return;
          const t = typeof palSvc.getTokens === 'function' ? palSvc.getTokens() : {};
          const dna = typeof palSvc.getStyleDna === 'function' ? palSvc.getStyleDna() : null;
          if (t.secondary) this.state.color = t.secondary;
          if (t.actor) this.state.vehicleColor = t.actor;
          if (t.plateBg) this.state.plateBg = t.plateBg;
          if (t.plateText) this.state.plateText = t.plateText;
          if (dna && typeof palSvc.isStrictEnforcement === 'function' && palSvc.isStrictEnforcement()) {
            if (Number.isFinite(dna.routeStrokeWidth)) this.state.strokeWidth = dna.routeStrokeWidth;
            this.state.glowEnabled = Boolean(dna.glowEnabled);
            this.state.casingEnabled = Boolean(dna.casingEnabled);
          }
          if (Array.isArray(this.state.nodes)) {
            for (let ni = 0; ni < this.state.nodes.length; ni++) {
              this.state.nodes[ni].color = ni === 0 ? (t.origin || '#10b981') : (ni === this.state.nodes.length - 1 ? (t.destination || '#f59e0b') : (t.waypoint || '#38bdf8'));
            }
          }
          this._invalidateGeometry();
          this._syncDomFromState();
          if (this.isOpen) { this._renderStopList(); this._refreshSummaryAndCanvas(); }
        });
        if (typeof unsubPal === 'function' && Array.isArray(this._domCleanups)) this._domCleanups.push(unsubPal);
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
          if (typeof this._scheduleLivePatch === 'function') this._scheduleLivePatch({ immediate: ev === 'change' });
        });
      };

      bindVal(el.nameInput, 'name', e => { this._userEditedName = true; return e.value; });
      bindVal(el.smoothingInput, 'smoothing', e => Number(e.value) || 0, () => {
        if (el.smoothingVal) el.smoothingVal.textContent = `${Math.round(this.state.smoothing)}%`;
      });
      bindVal(el.routingProfile, 'routingProfile', e => e.value);
      bindVal(el.guideCheck, 'guideLineEnabled', e => Boolean(e.checked));

      bindVal(el.colorInput, 'color', e => e.value);
      bindVal(el.widthInput, 'strokeWidth', e => Math.max(0.25, Math.min(32, Number(e.value) || 6)));
      bindVal(el.lineStyle, 'lineStyle', e => e.value);
      bindVal(el.strokeCap, 'strokeCap', e => e.value);
      bindVal(el.strokeJoin, 'strokeJoin', e => e.value);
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
    },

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
    },

    applyPreset(presetId) {
      if (typeof GeoPathMath === 'undefined' || !GeoPathMath.PRESETS || !GeoPathMath.PRESETS[presetId]) return;
      this._activePreset = presetId;
      const preset = GeoPathMath.PRESETS[presetId];
      const palSvc = this.app && this.app.systemContext && this.app.systemContext.palette;
      const strict = palSvc && typeof palSvc.isStrictEnforcement === 'function' ? palSvc.isStrictEnforcement() : false;
      const palT = strict && palSvc && typeof palSvc.getTokens === 'function' ? palSvc.getTokens() : null;
      const keepColors = palT ? {
        color: palT.secondary || this.state.color,
        vehicleColor: palT.actor || this.state.vehicleColor,
        plateBg: palT.plateBg || this.state.plateBg,
        plateText: palT.plateText || this.state.plateText
      } : {};
      Object.assign(this.state, preset, keepColors);
      this._invalidateGeometry();
      this._syncDomFromState();
      this._refreshSummaryAndCanvas();
      if (typeof this._scheduleLivePatch === 'function') this._scheduleLivePatch({ immediate: true });
    },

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
    },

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
    },

    _stopPreviewPlayback() {
      this._isPlayingPreview = false;
      if (this._playRafId) {
        cancelAnimationFrame(this._playRafId);
        this._playRafId = null;
      }
      if (this._elements.playBtn) this._elements.playBtn.textContent = '▶';
    },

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
      if (el.strokeCap) el.strokeCap.value = s.strokeCap || 'round';
      if (el.strokeJoin) el.strokeJoin.value = s.strokeJoin || 'round';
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
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PathStudioDomBinder;
  }
  if (typeof window !== 'undefined') {
    window.PathStudioDomBinder = PathStudioDomBinder;
  }
})();

