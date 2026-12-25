/** Route Arc Studio — DOM Binder, Inspector Sync, Presets & Playback (Ring 2: 10-route-arc-studio) */
(function () {
  'use strict';

  const RouteDomBinder = {
    _cacheDom() {
      if (this._bound) return;
      const byId = id => (typeof document !== 'undefined' ? document.getElementById(id) : null);
      const overlay = byId('route-arc-modal');
      if (!overlay) return;

      this._elements = {
        overlay,
        title: byId('route-modal-title'),
        metricsBadge: byId('route-metrics-badge'),
        activeSelect: byId('route-active-select'),
        managerToggleBtn: byId('route-manager-toggle-btn'),
        managerCountLabel: byId('route-manager-count-label'),
        scanCompBtn: byId('route-scan-comp-btn'),
        importFileBtn: byId('route-import-file-btn'),
        importFileInput: byId('route-import-file-input'),
        flyCameraBtn: byId('route-fly-camera-btn'),
        managerDrawer: byId('route-manager-drawer'),
        managerList: byId('route-manager-list'),
        managerNewBtn: byId('route-manager-new-btn'),
        staggerBtn: byId('route-stagger-btn'),
        newBtn: byId('route-new-btn'),
        closeBtn: byId('route-modal-close'),
        cancelBtn: byId('route-modal-cancel'),
        createBtn: byId('route-modal-create'),
        footerSummary: byId('route-footer-summary'),

        mapPane: byId('route-modal-map-pane'),
        mapCanvas: byId('route-modal-map-canvas'),
        pickStartBtn: byId('route-mode-pick-start'),
        pickEndBtn: byId('route-mode-pick-end'),
        pickStopBtn: byId('route-mode-pick-stop'),
        pickFanBtn: byId('route-mode-pick-fan'),
        panBtn: byId('route-mode-pan'),
        swapBtn: byId('route-swap-btn'),
        fitBtn: byId('route-map-fit-btn'),
        toggleGhostsBtn: byId('route-toggle-ghosts-btn'),
        zoomInBtn: byId('route-map-zoom-in'),
        zoomOutBtn: byId('route-map-zoom-out'),
        playBtn: byId('route-play-btn'),
        scrubInput: byId('route-scrub-input'),
        scrubVal: byId('route-scrub-val'),
        hintBadge: byId('route-map-hint-badge'),
        searchInput: byId('route-map-search-input'),
        searchResults: byId('route-map-search-results'),

        presetsBar: byId('route-presets-bar'),
        inspectorTabs: byId('route-inspector-tabs'),
        extraNodesSection: byId('route-extra-nodes-section'),
        extraNodesTitle: byId('route-extra-nodes-title'),
        extraNodesList: byId('route-extra-nodes-list'),
        clearExtraNodesBtn: byId('route-clear-extra-nodes-btn'),

        routeName: byId('route-name-input'),
        useCenterStart: byId('route-use-center-start'),
        useCenterEnd: byId('route-use-center-end'),
        startColor: byId('route-start-color'),
        startName: byId('route-start-name'),
        startLat: byId('route-start-lat'),
        startLng: byId('route-start-lng'),
        startDiscStyle: byId('route-start-disc-style'),
        startDiscSize: byId('route-start-disc-size'),
        startLabelPos: byId('route-start-label-pos'),
        startLabelOx: byId('route-start-label-ox'),
        startLabelOy: byId('route-start-label-oy'),
        startShowDisc: byId('route-start-show-disc'),
        startShowLabel: byId('route-start-show-label'),

        endColor: byId('route-end-color'),
        endName: byId('route-end-name'),
        endLat: byId('route-end-lat'),
        endLng: byId('route-end-lng'),
        endDiscStyle: byId('route-end-disc-style'),
        endDiscSize: byId('route-end-disc-size'),
        endLabelPos: byId('route-end-label-pos'),
        endLabelOx: byId('route-end-label-ox'),
        endLabelOy: byId('route-end-label-oy'),
        endShowDisc: byId('route-end-show-disc'),
        endShowLabel: byId('route-end-show-label'),

        arcModePills: byId('route-arc-mode-pills'),
        archCurveRow: byId('route-arch-curve-row'),
        archCurveInput: byId('route-arch-curve-input'),
        archCurveVal: byId('route-arch-curve-val'),
        arch3dRow: byId('route-3d-controls-row'),
        bendRow: byId('route-bend-controls-row'),
        archHeight: byId('route-arch-input'),
        archTilt: byId('route-arch-tilt'),
        bendInput: byId('route-bend-input'),
        bendVal: byId('route-bend-val'),
        autoHeightCheck: byId('route-auto-height-check'),
        shadowCheck: byId('route-shadow-check'),
        uprightCheck: byId('route-upright-check'),

        strokeColor: byId('route-color-input'),
        strokeWidth: byId('route-width-input'),
        lineStyle: byId('route-line-style'),
        strokeCap: byId('route-stroke-cap'),
        strokeJoin: byId('route-stroke-join'),
        headStyle: byId('route-head-style'),
        headSize: byId('route-head-size'),
        labelStyle: byId('route-label-style'),
        labelRoundedCheck: byId('route-label-rounded-check'),
        labelRadiusInput: byId('route-label-radius-input'),
        labelRadiusVal: byId('route-label-radius-val'),
        labelPadX: byId('route-label-pad-x'),
        labelPadY: byId('route-label-pad-y'),
        labelBgOpacity: byId('route-label-bg-opacity'),
        labelRotationInput: byId('route-label-rotation-input'),
        labelAutoOrientCheck: byId('route-label-auto-orient-check'),
        revealInput: byId('route-reveal-input'),
        easingSelect: byId('route-easing-select'),
        trailSelect: byId('route-trail-select'),
        distUnitSelect: byId('route-dist-unit'),
        counterCheck: byId('route-counter-check'),
        gradientCheck: byId('route-gradient-check'),
        casingCheck: byId('route-casing-check'),
        glowCheck: byId('route-glow-check'),
        animateCheck: byId('route-animate-check'),
        animateEndpointsCheck: byId('route-animate-endpoints-check'),
        taperCheck: byId('route-taper-check'),
        trackerCheck: byId('route-tracker-check'),
        autoShyCheck: byId('route-auto-shy-check')
      };

      this._bindEvents();
      this._bound = true;
    },

    _bindEvents() {
      const el = this._elements;
      this._listen(el.closeBtn, 'click', () => this.close());
      this._listen(el.cancelBtn, 'click', () => this.close());
      this._listen(el.createBtn, 'click', () => this._handleSubmit());

      this._listen(el.pickStartBtn, 'click', () => this._setPickMode('pick-start'));
      this._listen(el.pickEndBtn, 'click', () => this._setPickMode('pick-end'));
      if (el.pickStopBtn) this._listen(el.pickStopBtn, 'click', () => this._setPickMode('pick-stop'));
      if (el.pickFanBtn) this._listen(el.pickFanBtn, 'click', () => this._setPickMode('pick-fan'));
      this._listen(el.panBtn, 'click', () => this._setPickMode('pan'));
      this._listen(el.swapBtn, 'click', () => this._swapEndpoints());
      this._listen(el.fitBtn, 'click', () => this._fitEndpoints());
      if (el.toggleGhostsBtn) {
        this._listen(el.toggleGhostsBtn, 'click', () => {
          const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
          if (scene && typeof scene.togglePopover === 'function') {
            scene.togglePopover(el.toggleGhostsBtn, {
              excludeFeatureId: this._editingFeatureId,
              onFitScene: () => this._fitProjectScene && this._fitProjectScene()
            });
            return;
          }
          this._showOtherRoutes = !this._showOtherRoutes;
          el.toggleGhostsBtn.classList.toggle('active-ghosts', this._showOtherRoutes);
          if (!this._showOtherRoutes) {
            this._ghostNodes = [];
            this._activeSnapNode = null;
          }
          this._scheduleMapRender();
        });
      }
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.on === 'function' && !this._scenePrefsUnsub) {
        this._scenePrefsUnsub = globalEventBus.on('studio:scenePrefsChanged', () => {
          if (this._syncSceneRefsBadge) this._syncSceneRefsBadge();
          if (this.isOpen) this._scheduleMapRender();
        });
      }
      this._listen(el.zoomInBtn, 'click', () => this._zoomBy(0.9));
      this._listen(el.zoomOutBtn, 'click', () => this._zoomBy(-0.9));

      // Playback Preview (D2)
      if (el.playBtn) {
        this._listen(el.playBtn, 'click', () => this._togglePreviewPlayback());
      }
      if (el.scrubInput) {
        this._listen(el.scrubInput, 'input', () => {
          this._stopPreviewPlayback();
          this._previewProgress = Math.max(0, Math.min(1, (Number(el.scrubInput.value) || 0) / 100));
          if (el.scrubVal) el.scrubVal.textContent = `${Math.round(this._previewProgress * 100)}%`;
          this._scheduleMapRender();
        });
      }

      // Broadcast Style Presets (D1)
      if (el.presetsBar) {
        this._listen(el.presetsBar, 'click', (e) => {
          const btn = e.target && e.target.closest ? e.target.closest('[data-preset]') : null;
          if (!btn) return;
          this.applyPreset(btn.getAttribute('data-preset'));
        });
      }

      // 3-Tab Studio Inspector Switching (Route / Style / Motion)
      if (el.inspectorTabs) {
        this._listen(el.inspectorTabs, 'click', (e) => {
          const btn = e.target && e.target.closest ? e.target.closest('[data-route-tab]') : null;
          if (!btn) return;
          this.setActiveInspectorTab(btn.getAttribute('data-route-tab'));
        });
      }

      // Clear Waypoints / Fan Targets (B1 / B2)
      if (el.clearExtraNodesBtn) {
        this._listen(el.clearExtraNodesBtn, 'click', () => {
          this._waypoints = [];
          this._fanTargets = [];
          this._renderExtraNodesUI();
          this._updateMetricsAndFooter();
          this._scheduleMapRender();
        });
      }

      // Import CSV / GPX (B3)
      if (el.importFileBtn && el.importFileInput) {
        this._listen(el.importFileBtn, 'click', () => {
          el.importFileInput.value = '';
          el.importFileInput.click();
        });
        this._listen(el.importFileInput, 'change', (e) => {
          const file = e && e.target && e.target.files && e.target.files[0];
          if (file) this._handleImportFile(file);
        });
      }

      // Auto-Fly Camera Along Route (C1)
      if (el.flyCameraBtn) {
        this._listen(el.flyCameraBtn, 'click', () => this._flyCameraForState(this.state));
      }

      const startNewRoute = () => {
        this._editingFeatureId = null;
        this._loadedEditSnapshot = null;
        this._userEditedRouteName = false;
        this._hasPickedStart = false;
        this._hasPickedEnd = false;
        this._waypoints = [];
        this._fanTargets = [];
        this._stopPreviewPlayback();
        this._previewProgress = 1;
        this._seedNewRouteFromMainViewport();
        this._syncSwitcherUI();
        this._syncDomFromState();
        this._renderExtraNodesUI();
        this._renderManagerList();
        this._setPickMode('pick-start');
        this._fitEndpoints();
      };
      if (el.newBtn) this._listen(el.newBtn, 'click', startNewRoute);
      if (el.managerNewBtn) this._listen(el.managerNewBtn, 'click', startNewRoute);

      if (el.managerToggleBtn && el.managerDrawer) {
        this._listen(el.managerToggleBtn, 'click', () => {
          this._managerOpen = !this._managerOpen;
          el.managerDrawer.classList.toggle('collapsed', !this._managerOpen);
          el.managerToggleBtn.classList.toggle('active', this._managerOpen);
          setTimeout(() => this._resizeModalCanvas(), 0);
        });
      }

      if (el.scanCompBtn) {
        this._listen(el.scanCompBtn, 'click', async () => {
          const fm = this.app && this.app.featureManager;
          if (fm && typeof fm.reconcileHost === 'function') {
            await fm.reconcileHost();
          }
          this._syncSwitcherUI();
          this._renderManagerList();
          if (typeof globalEventBus !== 'undefined') {
            const count = this._getExistingRouteFeatures().length;
            globalEventBus.emit('toast:show', {
              message: `Scanned composition: ${count} route${count === 1 ? '' : 's'} found.`,
              type: 'info'
            });
          }
        });
      }

      if (el.staggerBtn) {
        this._listen(el.staggerBtn, 'click', async () => {
          const fm = this.app && this.app.featureManager;
          const aeRoutes = this._getExistingRouteFeatures().filter(r => r.hostPresent);
          if (!fm || typeof fm.staggerRoutes !== 'function' || aeRoutes.length < 2) return;
          try {
            await fm.staggerRoutes(aeRoutes.map(r => r.id), 0.4);
            if (typeof globalEventBus !== 'undefined') {
              globalEventBus.emit('toast:show', {
                message: `Staggered ${aeRoutes.length} routes sequentially in After Effects.`,
                type: 'success'
              });
            }
          } catch (err) {
            if (typeof globalEventBus !== 'undefined') {
              globalEventBus.emit('toast:show', { message: 'Stagger failed: ' + err.message, type: 'error' });
            }
          }
        });
      }

      if (el.activeSelect) {
        this._listen(el.activeSelect, 'change', (e) => {
          const id = e && e.target ? String(e.target.value || '') : '';
          if (!id) { startNewRoute(); return; }
          const item = this._findRouteFeature(id);
          if (item) this._loadRouteFeatureForEdit(item);
        });
      }

      if (el.useCenterStart) {
        this._listen(el.useCenterStart, 'click', () => {
          if (this.app && this.app.mapState) {
            this._assignEndpoint('start', this.app.mapState.latitude, this.app.mapState.longitude);
          }
        });
      }
      if (el.useCenterEnd) {
        this._listen(el.useCenterEnd, 'click', () => {
          if (this.app && this.app.mapState) {
            this._assignEndpoint('end', this.app.mapState.latitude, this.app.mapState.longitude);
          }
        });
      }

      if (el.arcModePills) {
        this._listen(el.arcModePills, 'click', (e) => {
          const btn = e.target && e.target.closest ? e.target.closest('[data-arc-mode]') : null;
          if (!btn) return;
          const nextMode = btn.getAttribute('data-arc-mode') || 'arch3d';
          this.state.arcMode = nextMode;
          if (nextMode === 'line' || nextMode === 'geodesic') {
            this.state.curveBend = 0;
            if (el.bendInput) el.bendInput.value = 0;
          } else if (nextMode === 'curved2d' && Math.abs(Number(this.state.curveBend) || 0) < 1) {
            this.state.curveBend = 40;
            if (el.bendInput) el.bendInput.value = 40;
          } else if (nextMode === 'arch3d' && Number(this.state.archCurvature) === 0) {
            this.state.archCurvature = 100;
            if (el.archCurveInput) el.archCurveInput.value = 100;
          }
          this._syncArcModeUI();
          this._updateMetricsAndFooter();
          this._scheduleMapRender();
          if (typeof this._scheduleLivePatch === 'function') this._scheduleLivePatch({ immediate: true });
        });
      }

      if (el.routeName) {
        this._listen(el.routeName, 'input', () => {
          this._userEditedRouteName = true;
          this.state.name = el.routeName.value;
        });
      }

      const reactiveInputs = [
        el.startColor, el.startName, el.startLat, el.startLng, el.startDiscStyle, el.startDiscSize,
        el.startLabelPos, el.startLabelOx, el.startLabelOy, el.startShowDisc, el.startShowLabel,
        el.endColor, el.endName, el.endLat, el.endLng, el.endDiscStyle, el.endDiscSize,
        el.endLabelPos, el.endLabelOx, el.endLabelOy, el.endShowDisc, el.endShowLabel,
        el.archCurveInput, el.archHeight, el.archTilt, el.bendInput, el.autoHeightCheck, el.shadowCheck, el.uprightCheck,
        el.strokeColor, el.strokeWidth, el.lineStyle, el.strokeCap, el.strokeJoin, el.headStyle, el.headSize, el.labelStyle,
        el.labelRoundedCheck, el.labelRadiusInput, el.labelPadX, el.labelPadY, el.labelBgOpacity,
        el.labelRotationInput, el.labelAutoOrientCheck,
        el.revealInput, el.easingSelect, el.trailSelect, el.distUnitSelect, el.counterCheck,
        el.gradientCheck, el.casingCheck, el.glowCheck, el.animateCheck, el.animateEndpointsCheck,
        el.taperCheck, el.trackerCheck, el.autoShyCheck
      ];
      reactiveInputs.forEach(input => {
        if (!input) return;
        const ev = (input.type === 'checkbox' || input.tagName === 'SELECT') ? 'change' : 'input';
        this._listen(input, ev, () => {
          if (input === el.labelRoundedCheck) {
            this.state.labelRounded = el.labelRoundedCheck.checked;
            if (this.state.labelRounded && (!this.state.labelCornerRadius || this.state.labelCornerRadius <= 0)) {
              this.state.labelCornerRadius = 16;
              if (el.labelRadiusInput) el.labelRadiusInput.value = '16';
            }
          } else if (input === el.labelRadiusInput) {
            const rv = Number(el.labelRadiusInput.value) || 0;
            this.state.labelCornerRadius = rv;
            this.state.labelRounded = rv > 0;
            if (el.labelRoundedCheck) el.labelRoundedCheck.checked = rv > 0;
          }
          this._readStateFromDom();
          if (input === el.bendInput) {
            const val = Number(el.bendInput.value) || 0;
            if (this.state.arcMode === 'line' && Math.abs(val) > 0) {
              this.state.arcMode = 'curved2d';
              this._syncArcModeUI();
            } else if (this.state.arcMode === 'curved2d' && val === 0) {
              this.state.arcMode = 'line';
              this._syncArcModeUI();
            }
          }
          if ((input === el.startName || input === el.endName) && !this._userEditedRouteName) {
            this.state.name = `${this.state.startName || 'Origin'} → ${this.state.endName || 'Destination'}`;
            if (el.routeName) el.routeName.value = this.state.name;
          }
          this._updateMetricsAndFooter();
          this._scheduleMapRender();
          if (typeof this._scheduleLivePatch === 'function') this._scheduleLivePatch({ immediate: ev === 'change' });
        });
      });

      // Quick offline search / URL paste
      if (el.searchInput) {
        this._listen(el.searchInput, 'input', () => {
          if (this._searchDebounceTimer) clearTimeout(this._searchDebounceTimer);
          this._searchDebounceTimer = setTimeout(() => {
            this._searchDebounceTimer = null;
            this._runQuickSearch(el.searchInput.value);
          }, 110);
        });
        this._listen(el.searchInput, 'keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            this._runQuickSearch(el.searchInput.value, true);
          } else if (e.key === 'Escape') {
            this._closeSearchResults();
          }
        });
      }

      this._bindMapInteractions();

      const palSvc = this.app && this.app.systemContext && this.app.systemContext.palette;
      if (palSvc && typeof palSvc.onChange === 'function') {
        const unsubPal = palSvc.onChange((ev) => {
          if (ev && (ev.reason === 'favorite' || ev.reason === 'strict-toggle' || ev.reason === 'composition-restore')) return;
          const strict = typeof palSvc.isStrictEnforcement === 'function' ? palSvc.isStrictEnforcement() : true;
          const t = typeof palSvc.getTokens === 'function' ? palSvc.getTokens() : {};
          const dna = typeof palSvc.getStyleDna === 'function' ? palSvc.getStyleDna() : null;
          const curItem = this._editingFeatureId ? this._findRouteFeature(this._editingFeatureId) : null;
          if (curItem && (curItem.colorLocked === true || !strict)) return;
          if (t.secondary) this.state.color = t.secondary;
          if (t.origin) this.state.startDiscColor = t.origin;
          if (t.destination) this.state.endDiscColor = t.destination;
          if (t.actor) this.state.actorColor = t.actor;
          if (t.stroke) this.state.rimStrokeColor = t.stroke;
          if (t.plateBg) this.state.plateBg = t.plateBg;
          if (t.plateText) this.state.plateText = t.plateText;
          if (dna && typeof palSvc.isStrictEnforcement === 'function' && palSvc.isStrictEnforcement()) {
            if (Number.isFinite(dna.routeStrokeWidth)) this.state.strokeWidth = dna.routeStrokeWidth;
            this.state.glowEnabled = Boolean(dna.glowEnabled);
            this.state.casingEnabled = Boolean(dna.casingEnabled);
          }
          this._syncDomFromState();
          if (this.isOpen) this._scheduleMapRender();
        });
        if (typeof unsubPal === 'function' && Array.isArray(this._domCleanups)) this._domCleanups.push(unsubPal);
      }

      // Escape key closes studio
      if (typeof document !== 'undefined') {
        this._listen(document, 'keydown', (e) => {
          if (!this.isOpen || !e || e.key !== 'Escape') return;
          const openDialog = document.getElementById('opengeo-dialog');
          if (openDialog && openDialog.classList.contains('visible')) return;
          e.preventDefault();
          this.close();
        });
      }
    },

    _syncDomFromState() {
      const el = this._elements;
      const s = this.state;
      if (el.routeName) el.routeName.value = s.name;
      if (el.startColor) el.startColor.value = s.startDiscColor;
      if (el.startName) el.startName.value = s.startName;
      if (el.startLat) el.startLat.value = Number(s.startLat).toFixed(4);
      if (el.startLng) el.startLng.value = Number(s.startLng).toFixed(4);
      if (el.startDiscStyle) el.startDiscStyle.value = s.startDiscStyle;
      if (el.startDiscSize) el.startDiscSize.value = s.startDiscSize;
      if (el.startLabelPos) el.startLabelPos.value = s.startLabelPosition;
      if (el.startLabelOx) el.startLabelOx.value = Number(s.startLabelOffsetX) || 0;
      if (el.startLabelOy) el.startLabelOy.value = Number(s.startLabelOffsetY) || 0;
      if (el.startShowDisc) el.startShowDisc.checked = !!s.showStartDisc;
      if (el.startShowLabel) el.startShowLabel.checked = !!s.showStartLabel;

      if (el.endColor) el.endColor.value = s.endDiscColor;
      if (el.endName) el.endName.value = s.endName;
      if (el.endLat) el.endLat.value = Number(s.endLat).toFixed(4);
      if (el.endLng) el.endLng.value = Number(s.endLng).toFixed(4);
      if (el.endDiscStyle) el.endDiscStyle.value = s.endDiscStyle;
      if (el.endDiscSize) el.endDiscSize.value = s.endDiscSize;
      if (el.endLabelPos) el.endLabelPos.value = s.endLabelPosition;
      if (el.endLabelOx) el.endLabelOx.value = Number(s.endLabelOffsetX) || 0;
      if (el.endLabelOy) el.endLabelOy.value = Number(s.endLabelOffsetY) || 0;
      if (el.endShowDisc) el.endShowDisc.checked = !!s.showEndDisc;
      if (el.endShowLabel) el.endShowLabel.checked = !!s.showEndLabel;

      if (el.archCurveInput) el.archCurveInput.value = s.archCurvature !== undefined ? s.archCurvature : 100;
      if (el.archHeight) el.archHeight.value = s.zArchElevation;
      if (el.archTilt) el.archTilt.value = s.archTilt;
      if (el.bendInput) el.bendInput.value = s.curveBend;
      if (el.autoHeightCheck) el.autoHeightCheck.checked = s.autoArchHeight !== false;
      if (el.shadowCheck) el.shadowCheck.checked = !!s.groundShadow;
      if (el.uprightCheck) el.uprightCheck.checked = !!s.standUpright;

      if (el.strokeColor) el.strokeColor.value = s.color;
      if (el.strokeWidth) el.strokeWidth.value = s.strokeWidth;
      if (el.lineStyle) el.lineStyle.value = s.lineStyle;
      if (el.strokeCap) el.strokeCap.value = s.strokeCap || 'round';
      if (el.strokeJoin) el.strokeJoin.value = s.strokeJoin || 'round';
      if (el.headStyle) el.headStyle.value = s.headStyle || 'none';
      if (el.headSize) el.headSize.value = s.headSize || 22;
      if (el.labelStyle) el.labelStyle.value = s.labelStyle || 'plain';
      const isRounded = s.labelRounded !== false && (Number(s.labelCornerRadius) || 0) > 0;
      const effRadius = isRounded ? (Number(s.labelCornerRadius) || 0) : 0;
      if (el.labelRoundedCheck) el.labelRoundedCheck.checked = isRounded;
      if (el.labelRadiusInput) {
        el.labelRadiusInput.value = String(effRadius);
        el.labelRadiusInput.disabled = !isRounded;
      }
      if (el.labelRadiusVal) el.labelRadiusVal.textContent = isRounded ? `${effRadius}px` : '0px (Sharp)';
      if (el.labelPadX) el.labelPadX.value = s.labelPaddingX !== undefined ? s.labelPaddingX : 14;
      if (el.labelPadY) el.labelPadY.value = s.labelPaddingY !== undefined ? s.labelPaddingY : 8;
      if (el.labelBgOpacity) el.labelBgOpacity.value = s.labelBgOpacity !== undefined ? s.labelBgOpacity : 86;
      if (el.labelRotationInput) el.labelRotationInput.value = Number(s.labelRotation) || 0;
      if (el.labelAutoOrientCheck) el.labelAutoOrientCheck.checked = s.labelAutoOrient !== false;
      if (el.revealInput) el.revealInput.value = s.revealDuration;
      if (el.easingSelect) el.easingSelect.value = s.easing;
      if (el.trailSelect) el.trailSelect.value = s.trailMode;
      if (el.distUnitSelect) el.distUnitSelect.value = s.distanceUnit || 'km';
      if (el.counterCheck) el.counterCheck.checked = !!s.showDistanceCounter;
      if (el.gradientCheck) el.gradientCheck.checked = !!s.gradientStroke;
      if (el.casingCheck) el.casingCheck.checked = !!s.casingEnabled;
      if (el.glowCheck) el.glowCheck.checked = !!s.glowEnabled;
      if (el.animateCheck) el.animateCheck.checked = !!s.animateReveal;
      if (el.animateEndpointsCheck) el.animateEndpointsCheck.checked = !!s.animateEndpoints;
      if (el.taperCheck) el.taperCheck.checked = !!s.taperEnabled;
      if (el.trackerCheck) el.trackerCheck.checked = !!s.trackPathNull;
      if (el.autoShyCheck) el.autoShyCheck.checked = s.autoShy !== false;
      if (el.scrubInput) el.scrubInput.value = String(Math.round(this._previewProgress * 100));
      if (el.scrubVal) el.scrubVal.textContent = `${Math.round(this._previewProgress * 100)}%`;

      this._syncArcModeUI();
      this._updateMetricsAndFooter();
    },

    _readStateFromDom() {
      const el = this._elements;
      const num = (node, fb) => {
        const v = node ? Number(node.value) : NaN;
        return Number.isFinite(v) ? v : fb;
      };
      const s = this.state;
      if (el.routeName) s.name = el.routeName.value;
      if (el.startColor) s.startDiscColor = el.startColor.value;
      if (el.startName) s.startName = el.startName.value;
      s.startLat = Math.max(-85, Math.min(85, num(el.startLat, s.startLat)));
      s.startLng = Math.max(-180, Math.min(180, num(el.startLng, s.startLng)));
      if (el.startDiscStyle) s.startDiscStyle = el.startDiscStyle.value;
      s.startDiscSize = num(el.startDiscSize, s.startDiscSize);
      if (el.startLabelPos) s.startLabelPosition = el.startLabelPos.value;
      s.startLabelOffsetX = Math.max(-400, Math.min(400, num(el.startLabelOx, s.startLabelOffsetX || 0)));
      s.startLabelOffsetY = Math.max(-400, Math.min(400, num(el.startLabelOy, s.startLabelOffsetY || 0)));
      if (el.startShowDisc) s.showStartDisc = el.startShowDisc.checked;
      if (el.startShowLabel) s.showStartLabel = el.startShowLabel.checked;

      if (el.endColor) s.endDiscColor = el.endColor.value;
      if (el.endName) s.endName = el.endName.value;
      s.endLat = Math.max(-85, Math.min(85, num(el.endLat, s.endLat)));
      s.endLng = Math.max(-180, Math.min(180, num(el.endLng, s.endLng)));
      if (el.endDiscStyle) s.endDiscStyle = el.endDiscStyle.value;
      s.endDiscSize = num(el.endDiscSize, s.endDiscSize);
      if (el.endLabelPos) s.endLabelPosition = el.endLabelPos.value;
      s.endLabelOffsetX = Math.max(-400, Math.min(400, num(el.endLabelOx, s.endLabelOffsetX || 0)));
      s.endLabelOffsetY = Math.max(-400, Math.min(400, num(el.endLabelOy, s.endLabelOffsetY || 0)));
      if (el.endShowDisc) s.showEndDisc = el.endShowDisc.checked;
      if (el.endShowLabel) s.showEndLabel = el.endShowLabel.checked;

      s.archCurvature = num(el.archCurveInput, s.archCurvature !== undefined ? s.archCurvature : 100);
      if (el.archCurveVal) el.archCurveVal.textContent = `${s.archCurvature}%`;
      s.zArchElevation = num(el.archHeight, s.zArchElevation);
      s.archTilt = num(el.archTilt, s.archTilt);
      s.curveBend = num(el.bendInput, s.curveBend);
      if (el.bendVal) el.bendVal.textContent = `${s.curveBend > 0 ? '+' : ''}${s.curveBend}%`;
      if (el.autoHeightCheck) s.autoArchHeight = el.autoHeightCheck.checked;
      if (el.shadowCheck) s.groundShadow = el.shadowCheck.checked;
      if (el.uprightCheck) s.standUpright = el.uprightCheck.checked;

      if (el.strokeColor) s.color = el.strokeColor.value;
      s.strokeWidth = num(el.strokeWidth, s.strokeWidth);
      if (el.lineStyle) s.lineStyle = el.lineStyle.value;
      if (el.strokeCap) s.strokeCap = el.strokeCap.value;
      if (el.strokeJoin) s.strokeJoin = el.strokeJoin.value;
      if (el.headStyle) s.headStyle = el.headStyle.value;
      s.headSize = num(el.headSize, s.headSize || 22);
      if (el.labelStyle) s.labelStyle = el.labelStyle.value;
      if (el.labelRoundedCheck) s.labelRounded = el.labelRoundedCheck.checked;
      s.labelCornerRadius = s.labelRounded
        ? Math.max(0, Math.min(40, num(el.labelRadiusInput, s.labelCornerRadius !== undefined ? s.labelCornerRadius : 16)))
        : 0;
      if (el.labelRadiusInput) el.labelRadiusInput.disabled = !s.labelRounded;
      if (el.labelRadiusVal) el.labelRadiusVal.textContent = s.labelRounded ? `${s.labelCornerRadius}px` : '0px (Sharp)';
      s.labelPaddingX = Math.max(4, Math.min(48, num(el.labelPadX, s.labelPaddingX !== undefined ? s.labelPaddingX : 14)));
      s.labelPaddingY = Math.max(2, Math.min(32, num(el.labelPadY, s.labelPaddingY !== undefined ? s.labelPaddingY : 8)));
      s.labelBgOpacity = Math.max(0, Math.min(100, num(el.labelBgOpacity, s.labelBgOpacity !== undefined ? s.labelBgOpacity : 86)));
      s.labelRotation = Math.max(-180, Math.min(180, num(el.labelRotationInput, s.labelRotation || 0)));
      if (el.labelAutoOrientCheck) s.labelAutoOrient = el.labelAutoOrientCheck.checked;
      s.revealDuration = num(el.revealInput, s.revealDuration);
      if (el.easingSelect) s.easing = el.easingSelect.value;
      if (el.trailSelect) s.trailMode = el.trailSelect.value;
      if (el.distUnitSelect) s.distanceUnit = el.distUnitSelect.value;
      if (el.counterCheck) s.showDistanceCounter = el.counterCheck.checked;
      if (el.gradientCheck) s.gradientStroke = el.gradientCheck.checked;
      if (el.casingCheck) s.casingEnabled = el.casingCheck.checked;
      if (el.glowCheck) s.glowEnabled = el.glowCheck.checked;
      if (el.animateCheck) s.animateReveal = el.animateCheck.checked;
      if (el.animateEndpointsCheck) s.animateEndpoints = el.animateEndpointsCheck.checked;
      if (el.taperCheck) s.taperEnabled = el.taperCheck.checked;
      if (el.trackerCheck) s.trackPathNull = el.trackerCheck.checked;
      if (el.autoShyCheck) s.autoShy = el.autoShyCheck.checked;
    },

    _syncArcModeUI() {
      const el = this._elements;
      const mode = this.state.arcMode || 'arch3d';
      if (el.arcModePills) {
        const pills = el.arcModePills.querySelectorAll('[data-arc-mode]');
        pills.forEach(p => p.classList.toggle('active', p.getAttribute('data-arc-mode') === mode));
      }
      if (el.archCurveRow) el.archCurveRow.style.display = mode === 'arch3d' ? 'flex' : 'none';
      if (el.archCurveVal) el.archCurveVal.textContent = `${this.state.archCurvature !== undefined ? this.state.archCurvature : 100}%`;
      if (el.arch3dRow) el.arch3dRow.style.display = mode === 'arch3d' ? 'grid' : 'none';
      if (el.bendRow) el.bendRow.style.display = (mode === 'curved2d' || mode === 'line') ? 'flex' : 'none';
      if (el.bendVal) el.bendVal.textContent = `${this.state.curveBend > 0 ? '+' : ''}${this.state.curveBend}%`;
    },

    _setPickMode(mode) {
      this._pickMode = mode;
      const el = this._elements;
      if (el.pickStartBtn) el.pickStartBtn.classList.toggle('active-start', mode === 'pick-start');
      if (el.pickEndBtn) el.pickEndBtn.classList.toggle('active-end', mode === 'pick-end');
      if (el.pickStopBtn) el.pickStopBtn.classList.toggle('active-stop', mode === 'pick-stop');
      if (el.pickFanBtn) el.pickFanBtn.classList.toggle('active-fan', mode === 'pick-fan');
      if (el.panBtn) el.panBtn.classList.toggle('active-pan', mode === 'pan');
      if (el.mapCanvas) el.mapCanvas.classList.toggle('mode-pan', mode === 'pan');
      if (el.hintBadge) {
        if (mode === 'pick-start') el.hintBadge.textContent = 'Click map to set Start (A) • Drag discs or apex diamond anytime';
        else if (mode === 'pick-end') el.hintBadge.textContent = 'Click map to set End (B) • Drag discs or apex diamond anytime';
        else if (mode === 'pick-stop') el.hintBadge.textContent = 'Click map to append intermediate Multi-Stop Waypoints (A → W1 → B)';
        else if (mode === 'pick-fan') el.hintBadge.textContent = 'Click map to add radiating Hub & Spoke Fan Targets (A → B1, B2...)';
        else el.hintBadge.textContent = 'Drag map to pan • Drag discs A / B or apex handle • Scroll to zoom';
      }
    }

    /**
     * Switch active Inspector tab ('route' | 'style' | 'motion').
     */,

    setActiveInspectorTab(tabKey) {
      const target = (tabKey === 'style' || tabKey === 'motion') ? tabKey : 'route';
      this._activeInspectorTab = target;
      const overlay = this._elements && this._elements.overlay;
      if (!overlay) return;
      const tabs = overlay.querySelectorAll('[data-route-tab]');
      tabs.forEach(btn => {
        const active = btn.getAttribute('data-route-tab') === target;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      const panes = overlay.querySelectorAll('[data-route-pane]');
      panes.forEach(pane => {
        pane.classList.toggle('active', pane.getAttribute('data-route-pane') === target);
      });
    }

    /**
     * Apply a Broadcast Style Preset (D1).
     */,

    applyPreset(presetKey) {
      if (typeof GeoRouteMath === 'undefined' || !GeoRouteMath.PRESETS) return false;
      const preset = GeoRouteMath.PRESETS[presetKey];
      if (!preset) return false;
      this._activePreset = presetKey;
      const palSvc = this.app && this.app.systemContext && this.app.systemContext.palette;
      const strict = palSvc && typeof palSvc.isStrictEnforcement === 'function' ? palSvc.isStrictEnforcement() : false;
      const palT = strict && palSvc && typeof palSvc.getTokens === 'function' ? palSvc.getTokens() : null;
      const preserve = {
        name: this.state.name,
        startLat: this.state.startLat,
        startLng: this.state.startLng,
        startName: this.state.startName,
        endLat: this.state.endLat,
        endLng: this.state.endLng,
        endName: this.state.endName
      };
      if (palT) {
        if (palT.secondary) preserve.color = palT.secondary;
        if (palT.origin) preserve.startDiscColor = palT.origin;
        if (palT.destination) preserve.endDiscColor = palT.destination;
        if (palT.actor) preserve.actorColor = palT.actor;
        if (palT.stroke) preserve.rimStrokeColor = palT.stroke;
        if (palT.plateBg) preserve.plateBg = palT.plateBg;
        if (palT.plateText) preserve.plateText = palT.plateText;
      }
      Object.assign(this.state, preset, preserve);
      delete this.state.label;
      if (this._elements.presetsBar) {
        const btns = this._elements.presetsBar.querySelectorAll('[data-preset]');
        btns.forEach(b => b.classList.toggle('active', b.getAttribute('data-preset') === presetKey));
      }
      this._syncDomFromState();
      this._scheduleMapRender();
      if (typeof this._scheduleLivePatch === 'function') this._scheduleLivePatch({ immediate: true });
      return true;
    }

    /**
     * Interactive Playback Preview inside Studio Canvas (D2).
     */,

    _togglePreviewPlayback() {
      if (this._isPlayingPreview) {
        this._stopPreviewPlayback();
        return;
      }
      this._isPlayingPreview = true;
      if (this._previewProgress >= 0.99) this._previewProgress = 0;
      const durMs = Math.max(400, (Number(this.state.revealDuration) || 2.5) * 1000);
      this._playStartMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - this._previewProgress * durMs;
      if (this._elements.playBtn) {
        this._elements.playBtn.textContent = '❚❚';
        this._elements.playBtn.classList.add('playing');
      }
      const step = () => {
        if (!this._isPlayingPreview || !this.isOpen) return;
        const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        const dMs = Math.max(400, (Number(this.state.revealDuration) || 2.5) * 1000);
        const rawT = (now - this._playStartMs) / dMs;
        if (rawT >= 1) {
          this._previewProgress = 1;
          this._updateScrubUI();
          this._renderModalMap();
          this._stopPreviewPlayback();
          return;
        }
        this._previewProgress = Math.max(0, Math.min(1, rawT));
        this._updateScrubUI();
        this._renderModalMap();
        if (typeof requestAnimationFrame === 'function') {
          this._playRafId = requestAnimationFrame(step);
        }
      };
      if (typeof requestAnimationFrame === 'function') {
        this._playRafId = requestAnimationFrame(step);
      }
    },

    _stopPreviewPlayback() {
      this._isPlayingPreview = false;
      if (this._playRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._playRafId);
        this._playRafId = null;
      }
      if (this._elements.playBtn) {
        this._elements.playBtn.textContent = '▶';
        this._elements.playBtn.classList.remove('playing');
      }
    },

    _updateScrubUI() {
      const pct = Math.round(this._previewProgress * 100);
      if (this._elements.scrubInput) this._elements.scrubInput.value = String(pct);
      if (this._elements.scrubVal) this._elements.scrubVal.textContent = `${pct}%`;
    },

    _computeRoutePatchDiff(a, b) {
      if (!a || !b) return {};
      const sameNum = (x, y) => Math.abs((Number(x) || 0) - (Number(y) || 0)) < 1e-5;
      const geometryChanged = !(
        sameNum(a.startLat, b.startLat) &&
        sameNum(a.startLng, b.startLng) &&
        sameNum(a.endLat, b.endLat) &&
        sameNum(a.endLng, b.endLng) &&
        String(a.arcMode || '') === String(b.arcMode || '') &&
        Boolean(a.autoArchHeight) === Boolean(b.autoArchHeight) &&
        sameNum(a.zArchElevation, b.zArchElevation) &&
        String(a.startLabelPosition || 'auto') === String(b.startLabelPosition || 'auto') &&
        String(a.endLabelPosition || 'auto') === String(b.endLabelPosition || 'auto')
      );
      return {
        geometryChanged,
        startDiscStyleChanged: String(a.startDiscStyle || '') !== String(b.startDiscStyle || ''),
        endDiscStyleChanged: String(a.endDiscStyle || '') !== String(b.endDiscStyle || ''),
        animateRevealChanged: Boolean(a.animateReveal) !== Boolean(b.animateReveal) ||
          String(a.easing || '') !== String(b.easing || '') ||
          String(a.trailMode || '') !== String(b.trailMode || '') ||
          !sameNum(a.cometLength, b.cometLength)
      };
    }

    /**
     * Direct Apex Diamond Handle Dragging (D3).
     */
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { RouteDomBinder };
  }
  if (typeof window !== 'undefined') {
    window.RouteDomBinder = RouteDomBinder;
  }
})();
