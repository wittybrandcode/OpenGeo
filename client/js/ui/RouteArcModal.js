/**
 * OpenGeo — RouteArcModal (Route Arc Studio)
 *
 * Full-viewport interactive map studio (matching GeoJSON Studio) for crafting
 * broadcast-grade Start (A) -> Arc -> End (B) routes with live basemap tiles,
 * direct map click/drag placement, offline place & URL search, 3D Vertical Arch /
 * 2D Curved / Geodesic modes, Start & End discs + smart labels, and in-place Edit Mode.
 */
(function () {
  'use strict';

  const MAP_SIZE = 262144;

  function toWorldXY(lng, lat) {
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
    const sinLat = Math.sin(safeLat * (Math.PI / 180));
    const yNorm = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
    return [
      (((Number(lng) || 0) + 180) / 360) * MAP_SIZE,
      Math.max(0, Math.min(MAP_SIZE, yNorm * MAP_SIZE))
    ];
  }

  function worldToLatLng(wx, wy) {
    const wrappedX = ((wx % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
    const lng = (wrappedX / MAP_SIZE) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / MAP_SIZE;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return {
      lat: Math.max(-85.05, Math.min(85.05, lat)),
      lng
    };
  }

  class RouteArcModal {
    constructor(app) {
      this.app = app;
      this.isOpen = false;
      this._bound = false;
      this._elements = {};
      this._domCleanups = [];
      this._tileBusUnsub = null;
      this._resizeObserver = null;
      this._mapRenderRafId = null;
      this._tileRequestTimer = null;
      this._searchDebounceTimer = null;

      this._editingFeatureId = null;
      this._loadedEditSnapshot = null;
      this._managerOpen = true;
      this._pickMode = 'pick-start'; // 'pick-start' | 'pick-end' | 'pick-stop' | 'pick-fan' | 'pan'
      this._hasPickedStart = false;
      this._hasPickedEnd = false;
      this._userEditedRouteName = false;
      this._draggingEndpoint = null; // 'start' | 'end' | 'apex' | null
      this._isPanning = false;
      this._panStartX = 0;
      this._panStartY = 0;
      this._panMoved = false;

      // Batch 2 & 3 interactive states
      this._waypoints = [];
      this._fanTargets = [];
      this._activePreset = 'news3d';
      this._previewProgress = 1;
      this._isPlayingPreview = false;
      this._playRafId = null;
      this._playStartMs = 0;
      this._lastApexScreenPt = null;
      this._lastChordScreen = null;
      this._lastLabelBoxes = { start: null, end: null };
      this._showOtherRoutes = true;
      this._ghostNodes = [];
      this._activeSnapNode = null;
      this._lastLabelBoxes = { start: null, end: null };

      this._modalViewport = this._createModalViewport();
      this.state = this._defaultState();
    }

    _defaultState() {
      return {
        name: 'Paris → New York',
        startLat: 48.8566,
        startLng: 2.3522,
        startName: 'Paris',
        endLat: 40.7128,
        endLng: -74.006,
        endName: 'New York',
        arcMode: 'arch3d',
        curveBend: 40,
        archCurvature: 100,
        zArchElevation: 180,
        autoArchHeight: true,
        archTilt: 68,
        groundShadow: true,
        standUpright: false,
        color: '#f59e0b',
        strokeWidth: 4.5,
        lineStyle: 'solid',
        gradientStroke: true,
        casingEnabled: false,
        glowEnabled: true,
        headStyle: 'arrow',
        headSize: 22,
        showDistanceCounter: true,
        distanceUnit: 'km',
        labelStyle: 'pill',
        labelRounded: true,
        labelCornerRadius: 16,
        labelPaddingX: 14,
        labelPaddingY: 8,
        labelBgOpacity: 86,
        labelAutoOrient: true,
        labelRotation: 0,
        autoShy: true,
        revealDuration: 2.5,
        easing: 'easeInOut',
        trailMode: 'draw',
        animateReveal: true,
        animateEndpoints: true,
        taperEnabled: false,
        trackPathNull: true,
        showStartDisc: true,
        startDiscStyle: 'dot-ring',
        startDiscSize: 18,
        startDiscColor: '#10b981',
        showStartLabel: true,
        startLabelPosition: 'auto',
        startLabelOffsetX: 0,
        startLabelOffsetY: 0,
        showEndDisc: true,
        endDiscStyle: 'pulse',
        endDiscSize: 18,
        endDiscColor: '#f59e0b',
        showEndLabel: true,
        endLabelPosition: 'auto',
        endLabelOffsetX: 0,
        endLabelOffsetY: 0
      };
    }

    _listen(target, event, handler, options) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(event, handler, options);
      this._domCleanups.push(() => {
        try { target.removeEventListener(event, handler, options); } catch (_e) {}
      });
    }

    _createModalViewport() {
      const vp = {
        width: 560,
        height: 440,
        zoom: 3.2,
        centerLat: 42,
        centerLng: -30,
        tileSize: 256,
        pitch: 0,
        bearing: 0,
        mapState: {
          panelWidth: 560,
          panelHeight: 440,
          latitude: 42,
          longitude: -30,
          zoom: 3.2,
          pitch: 0,
          bearing: 0
        },
        latLngToScreen(lat, lng) {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          const p = toWorldXY(lng, lat);
          const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
          let dx = p[0] - c[0];
          if (dx > 131072) dx -= MAP_SIZE;
          else if (dx < -131072) dx += MAP_SIZE;
          return {
            x: vp.width / 2 + dx * scale,
            y: vp.height / 2 + (p[1] - c[1]) * scale
          };
        },
        screenToLatLng(x, y) {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
          const wx = c[0] + (x - vp.width / 2) / scale;
          const wy = Math.max(0, Math.min(MAP_SIZE, c[1] + (y - vp.height / 2) / scale));
          return worldToLatLng(wx, wy);
        }
      };
      return vp;
    }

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
    }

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
          this._showOtherRoutes = !this._showOtherRoutes;
          el.toggleGhostsBtn.classList.toggle('active-ghosts', this._showOtherRoutes);
          if (!this._showOtherRoutes) {
            this._ghostNodes = [];
            this._activeSnapNode = null;
          }
          this._scheduleMapRender();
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
          if (!id) return;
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
          if (nextMode === 'line') {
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
        el.strokeColor, el.strokeWidth, el.lineStyle, el.headStyle, el.headSize, el.labelStyle,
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
    }

    _bindMapInteractions() {
      const canvas = this._elements.mapCanvas;
      if (!canvas) return;

      const getLocalPoint = (e) => {
        const rect = canvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
      };

      const hitTestEndpoint = (pt) => {
        const pA = this._modalViewport.latLngToScreen(this.state.startLat, this.state.startLng);
        const pB = this._modalViewport.latLngToScreen(this.state.endLat, this.state.endLng);
        const dA = Math.hypot(pt.x - pA.x, pt.y - pA.y);
        const dB = Math.hypot(pt.x - pB.x, pt.y - pB.y);
        if (dA <= 18 && dA <= dB) return 'start';
        if (dB <= 18) return 'end';
        if (this._lastApexScreenPt && this._waypoints.length === 0 && this._fanTargets.length === 0) {
          const dApex = Math.hypot(pt.x - this._lastApexScreenPt.x, pt.y - this._lastApexScreenPt.y);
          if (dApex <= 15) return 'apex';
        }
        const lbStart = this._lastLabelBoxes && this._lastLabelBoxes.start;
        if (lbStart && Math.abs(pt.x - lbStart.x) <= lbStart.w / 2 + 4 && Math.abs(pt.y - lbStart.y) <= lbStart.h / 2 + 4) {
          return 'start-label';
        }
        const lbEnd = this._lastLabelBoxes && this._lastLabelBoxes.end;
        if (lbEnd && Math.abs(pt.x - lbEnd.x) <= lbEnd.w / 2 + 4 && Math.abs(pt.y - lbEnd.y) <= lbEnd.h / 2 + 4) {
          return 'end-label';
        }
        return null;
      };

      this._listen(canvas, 'mousedown', (e) => {
        if (e.button !== 0) return;
        this._closeSearchResults();
        const pt = getLocalPoint(e);
        const hit = hitTestEndpoint(pt);
        if (hit) {
          this._draggingEndpoint = hit;
          canvas.classList.add('mode-dragging');
          return;
        }
        this._isPanning = true;
        this._panStartX = e.clientX;
        this._panStartY = e.clientY;
        this._panMoved = false;
        canvas.classList.add('mode-dragging');
      });

      this._listen(window, 'mousemove', (e) => {
        if (!this.isOpen) return;
        if (this._draggingEndpoint === 'apex') {
          const pt = getLocalPoint(e);
          this._handleApexHandleDrag(pt);
          return;
        }
        if (this._draggingEndpoint === 'start-label' || this._draggingEndpoint === 'end-label') {
          const pt = getLocalPoint(e);
          const role = this._draggingEndpoint === 'start-label' ? 'start' : 'end';
          const box = this._lastLabelBoxes && this._lastLabelBoxes[role];
          if (box) {
            const nextOx = Math.max(-400, Math.min(400, Math.round(pt.x - box.anchorX - box.baseOffX)));
            const nextOy = Math.max(-400, Math.min(400, Math.round(pt.y - box.anchorY - box.baseOffY)));
            if (role === 'start') {
              this.state.startLabelOffsetX = nextOx;
              this.state.startLabelOffsetY = nextOy;
              if (this._elements.startLabelOx) this._elements.startLabelOx.value = String(nextOx);
              if (this._elements.startLabelOy) this._elements.startLabelOy.value = String(nextOy);
            } else {
              this.state.endLabelOffsetX = nextOx;
              this.state.endLabelOffsetY = nextOy;
              if (this._elements.endLabelOx) this._elements.endLabelOx.value = String(nextOx);
              if (this._elements.endLabelOy) this._elements.endLabelOy.value = String(nextOy);
            }
            this._scheduleMapRender();
          }
          return;
        }
        if (this._draggingEndpoint) {
          const pt = getLocalPoint(e);
          const snap = this._findSnapNode(pt, 18);
          this._activeSnapNode = snap;
          if (snap) {
            this._assignEndpoint(this._draggingEndpoint, snap.lat, snap.lng, { skipAutoName: true, keepMode: true });
          } else {
            const geo = this._modalViewport.screenToLatLng(pt.x, pt.y);
            this._assignEndpoint(this._draggingEndpoint, geo.lat, geo.lng, { skipAutoName: true, keepMode: true });
          }
          return;
        }
        if (this._isPanning) {
          const dx = e.clientX - this._panStartX;
          const dy = e.clientY - this._panStartY;
          if (Math.hypot(dx, dy) > 3) this._panMoved = true;
          this._panStartX = e.clientX;
          this._panStartY = e.clientY;
          this._panBy(dx, dy);
          return;
        }
        // Hover snap feedback over other comp routes' endpoints while in pick mode
        if (this._showOtherRoutes && this._ghostNodes.length > 0 && this._pickMode !== 'pan') {
          const rect = canvas.getBoundingClientRect();
          if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
            const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
            const snap = this._findSnapNode(pt, 18);
            const prev = this._activeSnapNode;
            const changed = (Boolean(snap) !== Boolean(prev)) || (snap && prev && (snap.lat !== prev.lat || snap.lng !== prev.lng));
            if (changed) {
              this._activeSnapNode = snap;
              this._scheduleMapRender();
            }
          } else if (this._activeSnapNode) {
            this._activeSnapNode = null;
            this._scheduleMapRender();
          }
        }
      });

      this._listen(window, 'mouseup', (e) => {
        if (!this.isOpen) return;
        if (this._draggingEndpoint) {
          const role = this._draggingEndpoint;
          const snap = this._activeSnapNode;
          this._draggingEndpoint = null;
          this._activeSnapNode = null;
          canvas.classList.remove('mode-dragging');
          if (role === 'start' || role === 'end') {
            if (snap && snap.name && snap.name !== 'Origin' && snap.name !== 'Destination') {
              this._applySuggestedName(role, snap.name);
            } else {
              const lat = role === 'start' ? this.state.startLat : this.state.endLat;
              const lng = role === 'start' ? this.state.startLng : this.state.endLng;
              this._trySuggestLocationName(role, lat, lng);
            }
          }
          this._scheduleMapRender();
          return;
        }
        if (this._isPanning) {
          this._isPanning = false;
          canvas.classList.remove('mode-dragging');
          if (this._panMoved) {
            this._scheduleTileRequests();
          } else if (this._pickMode === 'pick-start' || this._pickMode === 'pick-end') {
            const pt = getLocalPoint(e);
            const snap = this._findSnapNode(pt, 18);
            const geo = snap ? { lat: snap.lat, lng: snap.lng } : this._modalViewport.screenToLatLng(pt.x, pt.y);
            const role = this._pickMode === 'pick-start' ? 'start' : 'end';
            const snapLabel = snap && snap.name && snap.name !== 'Origin' && snap.name !== 'Destination' ? snap.name : undefined;
            this._assignEndpoint(role, geo.lat, geo.lng, snapLabel ? { labelName: snapLabel } : {});
            if (role === 'start') {
              this._hasPickedStart = true;
              if (!this._hasPickedEnd) this._setPickMode('pick-end');
            } else {
              this._hasPickedEnd = true;
            }
          } else if (this._pickMode === 'pick-stop') {
            const pt = getLocalPoint(e);
            const snap = this._findSnapNode(pt, 18);
            const geo = snap ? { lat: snap.lat, lng: snap.lng } : this._modalViewport.screenToLatLng(pt.x, pt.y);
            this._addWaypoint(geo.lat, geo.lng, snap ? snap.name : undefined);
          } else if (this._pickMode === 'pick-fan') {
            const pt = getLocalPoint(e);
            const snap = this._findSnapNode(pt, 18);
            const geo = snap ? { lat: snap.lat, lng: snap.lng } : this._modalViewport.screenToLatLng(pt.x, pt.y);
            this._addFanTarget(geo.lat, geo.lng, snap ? snap.name : undefined);
          }
        }
      });

      this._listen(canvas, 'wheel', (e) => {
        e.preventDefault();
        const pt = getLocalPoint(e);
        const delta = e.deltaY < 0 ? 0.65 : -0.65;
        this._zoomBy(delta, pt);
      }, { passive: false });
    }

    _getExistingRouteFeatures() {
      const reg = this.app && this.app.featureRegistry;
      if (!reg || typeof reg.list !== 'function') return [];
      return reg.list().filter(it => it && it.type === 'route');
    }

    _findRouteFeature(id) {
      const reg = this.app && this.app.featureRegistry;
      if (!reg || typeof reg.get !== 'function') return null;
      const item = reg.get(id);
      return (item && item.type === 'route') ? item : null;
    }

    _seedNewRouteFromMainViewport() {
      const base = this._defaultState();
      if (this.app && this.app.mapState && Number.isFinite(this.app.mapState.latitude) && Number.isFinite(this.app.mapState.longitude)) {
        const cLat = this.app.mapState.latitude;
        const cLng = this.app.mapState.longitude;
        const zoom = Number(this.app.mapState.zoom) || 4;
        const spanDeg = Math.max(0.5, Math.min(35, 110 / Math.pow(2, Math.max(1, zoom - 1))));
        base.startLat = Math.max(-80, Math.min(80, Number((cLat + spanDeg * 0.12).toFixed(4))));
        base.startLng = Number((cLng - spanDeg * 0.45).toFixed(4));
        base.endLat = Math.max(-80, Math.min(80, Number((cLat - spanDeg * 0.12).toFixed(4))));
        base.endLng = Number((cLng + spanDeg * 0.45).toFixed(4));
        base.startName = 'Origin';
        base.endName = 'Destination';
        base.name = 'Origin → Destination';
      }
      this.state = base;
    }

    open(options = {}) {
      this._cacheDom();
      const el = this._elements;
      if (!el.overlay) return;

      this._editingFeatureId = null;
      this._loadedEditSnapshot = null;
      this._userEditedRouteName = false;
      this._hasPickedStart = false;
      this._hasPickedEnd = false;
      this._waypoints = [];
      this._fanTargets = [];
      this._stopPreviewPlayback();
      this._previewProgress = 1;

      const existingRoutes = this._getExistingRouteFeatures();
      if (options.featureId) {
        const existing = this._findRouteFeature(options.featureId);
        if (existing) {
          this._loadRouteFeatureForEdit(existing, { skipOpenShow: true });
        } else {
          this._seedNewRouteFromMainViewport();
        }
      } else if (!options.createNew && existingRoutes.length > 0) {
        this._loadRouteFeatureForEdit(existingRoutes[0], { skipOpenShow: true });
      } else {
        this._seedNewRouteFromMainViewport();
      }

      // Ensure Comp Routes manager drawer is visible by default so existing routes are immediately accessible
      this._managerOpen = true;
      if (el.managerDrawer) el.managerDrawer.classList.remove('collapsed');
      if (el.managerToggleBtn) el.managerToggleBtn.classList.add('active');

      this._syncSwitcherUI();
      this._syncDomFromState();
      this._renderExtraNodesUI();
      this._renderManagerList();
      this.setActiveInspectorTab('route');
      this._setPickMode(this._editingFeatureId ? 'pan' : 'pick-start');

      el.overlay.style.display = 'flex';
      el.overlay.classList.add('visible');
      this.isOpen = true;

      if (typeof lucide !== 'undefined') {
        setTimeout(() => lucide.createIcons({ root: el.overlay }), 0);
      }

      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.on === 'function' && !this._tileBusUnsub) {
        this._tileBusUnsub = globalEventBus.on('tiles:loaded', () => {
          if (this.isOpen) this._scheduleMapRender();
        });
      }

      if (this.app && this.app.featureRegistry && typeof this.app.featureRegistry.onChange === 'function' && !this._registryUnsub) {
        this._registryUnsub = this.app.featureRegistry.onChange(() => {
          if (this.isOpen) {
            this._syncSwitcherUI();
            this._renderManagerList();
          }
        });
      }

      if (typeof ResizeObserver !== 'undefined' && el.mapPane && !this._resizeObserver) {
        this._resizeObserver = new ResizeObserver(() => {
          if (this.isOpen) this._resizeModalCanvas();
        });
        this._resizeObserver.observe(el.mapPane);
      }

      this._resizeModalCanvas();
      this._fitEndpoints();

      // Auto-discover any existing routes in the active AE composition
      const fm = this.app && this.app.featureManager;
      if (fm && typeof fm.reconcileHost === 'function' && this.app && this.app.activeCompId) {
        fm.reconcileHost().then(() => {
          if (!this.isOpen) return;
          const discovered = this._getExistingRouteFeatures();
          if (options.featureId && !this._editingFeatureId) {
            const match = this._findRouteFeature(options.featureId);
            if (match) this._loadRouteFeatureForEdit(match);
          } else if (!options.createNew && !this._editingFeatureId && discovered.length > 0) {
            this._loadRouteFeatureForEdit(discovered[0]);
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

    _loadRouteFeatureForEdit(item, opts = {}) {
      this._editingFeatureId = item.id;
      const saved = (item.previewPayload && item.previewPayload.routeState) || null;
      this.state = Object.assign(this._defaultState(), saved || {
        name: item.name || 'Flight Route'
      });
      this._loadedEditSnapshot = Object.assign({}, this.state);
      this._waypoints = [];
      this._fanTargets = [];
      this._stopPreviewPlayback();
      this._previewProgress = 1;
      this._userEditedRouteName = true;
      this._hasPickedStart = true;
      this._hasPickedEnd = true;
      if (!opts.skipOpenShow) {
        this._syncSwitcherUI();
        this._syncDomFromState();
        this._renderExtraNodesUI();
        this._renderManagerList();
        this._fitEndpoints();
      }
    }

    _canLivePatchExistingRoute(existingItem) {
      if (!existingItem || !existingItem.hostPresent || !this._loadedEditSnapshot) return false;
      const a = this._loadedEditSnapshot;
      const b = this.state;
      const sameNum = (x, y) => Math.abs((Number(x) || 0) - (Number(y) || 0)) < 1e-5;
      return (
        sameNum(a.startLat, b.startLat) &&
        sameNum(a.startLng, b.startLng) &&
        sameNum(a.endLat, b.endLat) &&
        sameNum(a.endLng, b.endLng) &&
        String(a.startName || '') === String(b.startName || '') &&
        String(a.endName || '') === String(b.endName || '') &&
        String(a.name || '') === String(b.name || '') &&
        String(a.arcMode || '') === String(b.arcMode || '') &&
        String(a.lineStyle || '') === String(b.lineStyle || '') &&
        Boolean(a.groundShadow) === Boolean(b.groundShadow) &&
        Boolean(a.taperEnabled) === Boolean(b.taperEnabled) &&
        Boolean(a.trackPathNull) === Boolean(b.trackPathNull) &&
        Boolean(a.animateReveal) === Boolean(b.animateReveal) &&
        Boolean(a.gradientStroke) === Boolean(b.gradientStroke) &&
        Boolean(a.casingEnabled) === Boolean(b.casingEnabled) &&
        Boolean(a.glowEnabled) === Boolean(b.glowEnabled) &&
        Boolean(a.showDistanceCounter) === Boolean(b.showDistanceCounter) &&
        Boolean(a.autoArchHeight) === Boolean(b.autoArchHeight) &&
        Boolean(a.autoShy) === Boolean(b.autoShy) &&
        String(a.headStyle || 'none') === String(b.headStyle || 'none') &&
        String(a.labelStyle || 'plain') === String(b.labelStyle || 'plain') &&
        String(a.startLabelPosition || 'auto') === String(b.startLabelPosition || 'auto') &&
        String(a.endLabelPosition || 'auto') === String(b.endLabelPosition || 'auto') &&
        String(a.distanceUnit || 'km') === String(b.distanceUnit || 'km') &&
        String(a.startDiscStyle || '') === String(b.startDiscStyle || '') &&
        String(a.endDiscStyle || '') === String(b.endDiscStyle || '')
      );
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
        addPath('M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6');
        addPath('M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2');
      }
      return svg;
    }

    _renderManagerList() {
      const el = this._elements;
      const routes = this._getExistingRouteFeatures();
      if (el.managerCountLabel) {
        el.managerCountLabel.textContent = `Routes (${routes.length})`;
      }
      if (el.staggerBtn) {
        const aeCount = routes.filter(r => r.hostPresent).length;
        el.staggerBtn.style.display = aeCount >= 2 ? 'inline-block' : 'none';
      }
      const listEl = el.managerList;
      if (!listEl) return;
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

      if (!routes.length) {
        const empty = document.createElement('div');
        empty.className = 'route-manager-empty';
        empty.textContent = 'No routes in this composition yet. Pick Start (A) and End (B) on the map or click Scan Comp.';
        listEl.appendChild(empty);
        return;
      }

      const fm = this.app && this.app.featureManager;
      routes.forEach(item => {
        const p = item.previewPayload || {};
        const rs = p.routeState || {};
        const meta = (item.ae && item.ae.routeMeta) || {};
        const startCol = rs.startDiscColor || '#10b981';
        const endCol = rs.endDiscColor || rs.color || '#f59e0b';
        const arcCol = rs.color || '#f59e0b';
        const modeText = rs.arcMode === 'arch3d'
          ? '3D Arch'
          : (rs.arcMode === 'curved2d' ? '2D Curve' : (rs.arcMode === 'line' ? 'Line' : 'Geodesic'));
        const distText = Number.isFinite(Number(p.distanceKm))
          ? `${Math.round(p.distanceKm).toLocaleString()} km`
          : '';
        const layersCount = (item.ae && item.ae.layerCount) ? `${item.ae.layerCount} layers` : (item.hostPresent ? 'In AE' : 'Preview');

        const card = document.createElement('div');
        card.className = 'route-card' + (item.id === this._editingFeatureId ? ' active' : '');
        card.setAttribute('data-route-id', item.id);

        const top = document.createElement('div');
        top.className = 'route-card-top';
        const title = document.createElement('span');
        title.className = 'route-card-title';
        title.textContent = item.name || rs.name || item.id;
        const badge = document.createElement('span');
        badge.className = 'route-card-badge';
        badge.textContent = modeText;
        top.appendChild(title);
        top.appendChild(badge);

        const visual = document.createElement('div');
        visual.className = 'route-card-visual';
        const dA = document.createElement('span');
        dA.className = 'route-card-dot';
        dA.style.backgroundColor = startCol;
        const nA = document.createElement('span');
        nA.className = 'route-card-endpoint';
        nA.textContent = rs.startName || 'A';
        const line = document.createElement('span');
        line.className = 'route-card-line';
        line.style.backgroundColor = arcCol;
        const nB = document.createElement('span');
        nB.className = 'route-card-endpoint';
        nB.textContent = rs.endName || 'B';
        const dB = document.createElement('span');
        dB.className = 'route-card-dot';
        dB.style.backgroundColor = endCol;
        visual.appendChild(dA);
        visual.appendChild(nA);
        visual.appendChild(line);
        visual.appendChild(nB);
        visual.appendChild(dB);

        const metaRow = document.createElement('div');
        metaRow.className = 'route-card-meta';
        const leftMeta = document.createElement('span');
        leftMeta.textContent = [distText, layersCount].filter(Boolean).join(' • ');
        const rightMeta = document.createElement('span');
        rightMeta.textContent = item.hostPresent ? (meta.routeState ? 'AE Synced' : 'In AE') : 'Preview';
        metaRow.appendChild(leftMeta);
        metaRow.appendChild(rightMeta);

        const actions = document.createElement('div');
        actions.className = 'route-card-actions';

        const makeBtn = (icon, label, titleTxt, isDanger, onClick) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'route-card-btn' + (isDanger ? ' danger' : '');
          b.title = titleTxt;
          b.setAttribute('aria-label', titleTxt);
          b.appendChild(this._createActionIconSvg(icon));
          if (label) {
            const sp = document.createElement('span');
            sp.textContent = label;
            b.appendChild(sp);
          }
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick();
          });
          return b;
        };

        actions.appendChild(makeBtn(item.visible ? 'eye' : 'eye-off', '', item.visible ? 'Hide route' : 'Show route', false, async () => {
          if (fm && typeof fm.setVisibility === 'function') {
            await fm.setVisibility(item.id, !item.visible);
            this._renderManagerList();
          }
        }));
        if (item.hostPresent) {
          actions.appendChild(makeBtn('crosshair', '', 'Select route layers in After Effects', false, async () => {
            if (fm && typeof fm.selectRouteInAE === 'function') {
              await fm.selectRouteInAE(item.id);
            }
          }));
          actions.appendChild(makeBtn('video', '', 'Auto-fly AE camera along this route', false, async () => {
            await this._flyCameraForState(rs.startLat !== undefined ? rs : this.state);
          }));
        }
        actions.appendChild(makeBtn('copy', '', 'Duplicate route', false, async () => {
          if (fm && typeof fm.duplicateRoute === 'function') {
            const dup = await fm.duplicateRoute(item.id);
            this._syncSwitcherUI();
            this._renderManagerList();
            if (dup && dup.featureId) {
              const created = this._findRouteFeature(dup.featureId);
              if (created) this._loadRouteFeatureForEdit(created);
            }
          }
        }));
        actions.appendChild(makeBtn('trash', '', 'Delete route from AE and OpenGeo', true, async () => {
          if (!fm || typeof fm.deleteFeature !== 'function') return;
          const ok = (this.app && this.app.dialog && typeof this.app.dialog.confirm === 'function')
            ? await this.app.dialog.confirm({
                title: 'Delete Route Arc',
                message: `Delete “${item.name}” from After Effects and OpenGeo?`,
                confirmLabel: 'Delete', cancelLabel: 'Cancel', danger: true
              })
            : true;
          if (!ok) return;
          await fm.deleteFeature(item.id);
          if (this._editingFeatureId === item.id) {
            this._editingFeatureId = null;
            this._loadedEditSnapshot = null;
          }
          this._syncSwitcherUI();
          this._renderManagerList();
        }));

        card.addEventListener('click', () => this._loadRouteFeatureForEdit(item));
        card.appendChild(top);
        card.appendChild(visual);
        card.appendChild(metaRow);
        card.appendChild(actions);
        listEl.appendChild(card);
      });
    }

    close() {
      this.isOpen = false;
      this._stopPreviewPlayback();
      this._draggingEndpoint = null;
      this._isPanning = false;
      this._closeSearchResults();
      if (this._mapRenderRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._mapRenderRafId);
        this._mapRenderRafId = null;
      }
      if (this._tileRequestTimer) {
        clearTimeout(this._tileRequestTimer);
        this._tileRequestTimer = null;
      }
      if (this._elements.overlay) {
        this._elements.overlay.style.display = 'none';
        this._elements.overlay.classList.remove('visible');
      }
    }

    _syncSwitcherUI() {
      const el = this._elements;
      const routes = this._getExistingRouteFeatures();
      if (el.activeSelect) {
        while (el.activeSelect.firstChild) el.activeSelect.removeChild(el.activeSelect.firstChild);
        if (routes.length > 0) {
          const newOpt = document.createElement('option');
          newOpt.value = '';
          newOpt.textContent = '+ New Route Arc';
          if (!this._editingFeatureId) newOpt.selected = true;
          el.activeSelect.appendChild(newOpt);
          routes.forEach(r => {
            const opt = document.createElement('option');
            opt.value = r.id;
            opt.textContent = r.name || r.id;
            if (r.id === this._editingFeatureId) opt.selected = true;
            el.activeSelect.appendChild(opt);
          });
          el.activeSelect.style.display = 'inline-block';
        } else {
          el.activeSelect.style.display = 'none';
        }
      }
      if (el.newBtn) {
        el.newBtn.style.display = this._editingFeatureId ? 'inline-block' : 'none';
      }
      if (el.createBtn) {
        el.createBtn.textContent = this._editingFeatureId ? 'Update Route Arc' : 'Draw Route Arc';
      }
    }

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
    }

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
    }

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
    }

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
     */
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
     */
    applyPreset(presetKey) {
      if (typeof GeoRouteMath === 'undefined' || !GeoRouteMath.PRESETS) return false;
      const preset = GeoRouteMath.PRESETS[presetKey];
      if (!preset) return false;
      this._activePreset = presetKey;
      const preserve = {
        name: this.state.name,
        startLat: this.state.startLat,
        startLng: this.state.startLng,
        startName: this.state.startName,
        endLat: this.state.endLat,
        endLng: this.state.endLng,
        endName: this.state.endName
      };
      Object.assign(this.state, preset, preserve);
      delete this.state.label;
      if (this._elements.presetsBar) {
        const btns = this._elements.presetsBar.querySelectorAll('[data-preset]');
        btns.forEach(b => b.classList.toggle('active', b.getAttribute('data-preset') === presetKey));
      }
      this._syncDomFromState();
      this._scheduleMapRender();
      return true;
    }

    /**
     * Interactive Playback Preview inside Studio Canvas (D2).
     */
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
    }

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
    }

    _updateScrubUI() {
      const pct = Math.round(this._previewProgress * 100);
      if (this._elements.scrubInput) this._elements.scrubInput.value = String(pct);
      if (this._elements.scrubVal) this._elements.scrubVal.textContent = `${pct}%`;
    }

    /**
     * Direct Apex Diamond Handle Dragging (D3).
     */
    _handleApexHandleDrag(pt) {
      const chord = this._lastChordScreen;
      if (!chord || chord.len < 8) return;
      const mode = this.state.arcMode || 'arch3d';
      if (mode === 'arch3d') {
        const baseLift = Math.min(Math.max(24, chord.len * 0.34), Math.max(18, (Number(this.state.zArchElevation) || 180) * 0.42));
        const dragLift = Math.max(0, chord.midY - pt.y);
        const nextCurv = Math.round(Math.max(0, Math.min(250, (dragLift / Math.max(12, baseLift)) * 100)) / 5) * 5;
        this.state.archCurvature = nextCurv;
        if (this._elements.archCurveInput) this._elements.archCurveInput.value = String(nextCurv);
        if (this._elements.archCurveVal) this._elements.archCurveVal.textContent = `${nextCurv}%`;
      } else {
        // Compute signed perpendicular distance from screen chord midpoint
        const dx = chord.endX - chord.startX;
        const dy = chord.endY - chord.startY;
        const len = Math.max(1, chord.len);
        const nx = -dy / len;
        const ny = dx / len;
        const relX = pt.x - chord.midX;
        const relY = pt.y - chord.midY;
        const signedPerp = relX * nx + relY * ny;
        // Quadratic Bezier midpoint offset = 0.5 * 0.45 * bendRatio * len
        const bendRatio = -signedPerp / Math.max(10, len * 0.225);
        const nextBend = Math.round(Math.max(-100, Math.min(100, bendRatio * 100)) / 5) * 5;
        this.state.curveBend = nextBend;
        if (mode === 'line' && Math.abs(nextBend) > 0) {
          this.state.arcMode = 'curved2d';
          this._syncArcModeUI();
        }
        if (this._elements.bendInput) this._elements.bendInput.value = String(nextBend);
        if (this._elements.bendVal) this._elements.bendVal.textContent = `${nextBend > 0 ? '+' : ''}${nextBend}%`;
      }
      this._updateMetricsAndFooter();
      this._scheduleMapRender();
    }

    /**
     * Multi-Stop Waypoint & Hub-and-Spoke Fan helpers (B1 / B2).
     */
    _resolveQuickPlaceName(lat, lng, fallback) {
      try {
        const repo = this.app && this.app.geoDataRepository;
        if (repo && typeof repo.findNearestCity === 'function') {
          const city = repo.findNearestCity(lat, lng, 1.2);
          if (city && city.name) return city.name;
        }
      } catch (_e) {}
      return fallback;
    }

    _addWaypoint(lat, lng, name) {
      this._fanTargets = []; // Mutually exclusive with Fan mode
      const safeLat = Number(Math.max(-85, Math.min(85, Number(lat) || 0)).toFixed(4));
      const safeLng = Number(((((Number(lng) || 0) + 180) % 360) + 360) % 360 - 180).toFixed(4);
      const label = name || this._resolveQuickPlaceName(safeLat, Number(safeLng), `Stop ${this._waypoints.length + 1}`);
      this._waypoints.push({ lat: safeLat, lng: Number(safeLng), name: label });
      this._renderExtraNodesUI();
      this._updateMetricsAndFooter();
      this._scheduleMapRender();
    }

    _addFanTarget(lat, lng, name) {
      this._waypoints = []; // Mutually exclusive with Multi-Stop mode
      const safeLat = Number(Math.max(-85, Math.min(85, Number(lat) || 0)).toFixed(4));
      const safeLng = Number(((((Number(lng) || 0) + 180) % 360) + 360) % 360 - 180).toFixed(4);
      const label = name || this._resolveQuickPlaceName(safeLat, Number(safeLng), `Target ${this._fanTargets.length + 1}`);
      this._fanTargets.push({ lat: safeLat, lng: Number(safeLng), name: label });
      this._renderExtraNodesUI();
      this._updateMetricsAndFooter();
      this._scheduleMapRender();
    }

    _renderExtraNodesUI() {
      const el = this._elements;
      if (!el.extraNodesSection || !el.extraNodesList) return;
      while (el.extraNodesList.firstChild) el.extraNodesList.removeChild(el.extraNodesList.firstChild);

      const isFan = this._fanTargets.length > 0;
      const items = isFan ? this._fanTargets : this._waypoints;
      if (!items.length) {
        el.extraNodesSection.style.display = 'none';
        if (el.createBtn) {
          el.createBtn.textContent = this._editingFeatureId ? 'Update Route Arc' : 'Draw Route Arc';
        }
        return;
      }

      el.extraNodesSection.style.display = 'block';
      if (el.extraNodesTitle) {
        el.extraNodesTitle.textContent = isFan
          ? `Hub & Spoke Targets (${items.length})`
          : `Multi-Stop Waypoints (${items.length})`;
      }
      if (el.createBtn) {
        el.createBtn.textContent = isFan
          ? `Draw ${items.length} Fan Arcs`
          : `Draw ${items.length + 1} Connected Legs`;
      }

      items.forEach((node, idx) => {
        const chip = document.createElement('span');
        chip.className = 'route-extra-chip' + (isFan ? ' fan' : '');
        const txt = document.createElement('span');
        txt.textContent = `${idx + 1}. ${node.name}`;
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'route-extra-chip-remove';
        rm.title = `Remove ${node.name}`;
        rm.textContent = '×';
        rm.addEventListener('click', () => {
          items.splice(idx, 1);
          this._renderExtraNodesUI();
          this._updateMetricsAndFooter();
          this._scheduleMapRender();
        });
        chip.appendChild(txt);
        chip.appendChild(rm);
        el.extraNodesList.appendChild(chip);
      });
    }

    /**
     * Local CSV / GPX File Importer (B3) via FileReader.
     */
    _handleImportFile(file) {
      if (!file || typeof FileReader === 'undefined' || typeof GeoRouteMath === 'undefined') return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = GeoRouteMath.parseRouteImportText(String(reader.result || ''), file.name || '');
          if (!parsed.routes || !parsed.routes.length) {
            if (typeof globalEventBus !== 'undefined') {
              globalEventBus.emit('toast:show', { message: 'No valid routes found in file. Expected CSV (startName,sLat,sLng,endName,eLat,eLng) or GPX.', type: 'warning' });
            }
            return;
          }
          if (parsed.format === 'gpx' || parsed.routes.length === 1) {
            const r0 = parsed.routes[0];
            this._editingFeatureId = null;
            this._loadedEditSnapshot = null;
            this.state.startName = r0.startName;
            this.state.startLat = r0.startLat;
            this.state.startLng = r0.startLng;
            this.state.endName = r0.endName;
            this.state.endLat = r0.endLat;
            this.state.endLng = r0.endLng;
            if (r0.color) this.state.color = r0.color;
            this.state.name = `${r0.startName} → ${r0.endName}`;
            this._waypoints = Array.isArray(parsed.waypoints) ? parsed.waypoints.slice() : [];
            this._fanTargets = [];
            this._syncSwitcherUI();
            this._syncDomFromState();
            this._renderExtraNodesUI();
            this._fitEndpoints();
            if (typeof globalEventBus !== 'undefined') {
              globalEventBus.emit('toast:show', {
                message: `Loaded ${parsed.format.toUpperCase()} route (${this._waypoints.length} intermediate stops).`,
                type: 'success'
              });
            }
            return;
          }
          // Multi-route CSV batch import!
          const payloads = parsed.routes.map((r, idx) => GeoRouteMath.buildRoutePayload(Object.assign({}, this.state, {
            featureId: `route-csv-${Date.now().toString(36)}-${idx + 1}`,
            name: `${r.startName} → ${r.endName}`,
            startName: r.startName,
            startLat: r.startLat,
            startLng: r.startLng,
            endName: r.endName,
            endLat: r.endLat,
            endLng: r.endLng,
            color: r.color || this.state.color,
            referenceZoom: this.app && this.app.mapState ? this.app.mapState.compZoom : 4
          })));
          const fm = this.app && this.app.featureManager;
          if (fm && typeof fm.drawBatchRoutes === 'function') {
            this.close();
            await fm.drawBatchRoutes(payloads, 0.35);
            if (typeof globalEventBus !== 'undefined') {
              globalEventBus.emit('toast:show', {
                message: `Imported ${payloads.length} CSV routes with auto-stagger!`,
                type: 'success'
              });
            }
          }
        } catch (err) {
          if (typeof globalEventBus !== 'undefined') {
            globalEventBus.emit('toast:show', { message: 'Import failed: ' + err.message, type: 'error' });
          }
        }
      };
      reader.readAsText(file);
    }

    /**
     * Trigger Auto-Fly Camera Along Route in AE (C1).
     */
    async _flyCameraForState(routeState) {
      this._readStateFromDom();
      const fm = this.app && this.app.featureManager;
      if (!fm || typeof fm.flyCameraAlongRoute !== 'function') {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: 'Auto-Fly Camera requires an active AE composition.', type: 'warning' });
        }
        return;
      }
      try {
        await fm.flyCameraAlongRoute(routeState || this.state);
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: 'Auto-Fly Camera keyframes added to OpenGeo Controller!', type: 'success' });
        }
      } catch (err) {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: 'Auto-Fly Camera failed: ' + err.message, type: 'error' });
        }
      }
    }

    _assignEndpoint(role, lat, lng, options = {}) {
      const safeLat = Math.max(-85, Math.min(85, Number(lat) || 0));
      const safeLng = ((((Number(lng) || 0) + 180) % 360) + 360) % 360 - 180;
      if (role === 'start') {
        this.state.startLat = Number(safeLat.toFixed(4));
        this.state.startLng = Number(safeLng.toFixed(4));
        if (this._elements.startLat) this._elements.startLat.value = this.state.startLat.toFixed(4);
        if (this._elements.startLng) this._elements.startLng.value = this.state.startLng.toFixed(4);
        if (options.labelName) {
          this.state.startName = options.labelName;
          if (this._elements.startName) this._elements.startName.value = options.labelName;
        }
      } else {
        this.state.endLat = Number(safeLat.toFixed(4));
        this.state.endLng = Number(safeLng.toFixed(4));
        if (this._elements.endLat) this._elements.endLat.value = this.state.endLat.toFixed(4);
        if (this._elements.endLng) this._elements.endLng.value = this.state.endLng.toFixed(4);
        if (options.labelName) {
          this.state.endName = options.labelName;
          if (this._elements.endName) this._elements.endName.value = options.labelName;
        }
      }
      if (!options.labelName && !options.skipAutoName) {
        this._trySuggestLocationName(role, safeLat, safeLng);
      }
      if (!this._userEditedRouteName) {
        this.state.name = `${this.state.startName || 'Origin'} → ${this.state.endName || 'Destination'}`;
        if (this._elements.routeName) this._elements.routeName.value = this.state.name;
      }
      this._updateMetricsAndFooter();
      this._scheduleMapRender();
    }

    _trySuggestLocationName(role, lat, lng) {
      const repo = this.app && this.app.geoDataRepository;
      if (!repo) return;
      try {
        // Prefer nearest offline city within ~1.2 deg, then fallback to country name
        if (typeof repo.findNearestCity === 'function') {
          const city = repo.findNearestCity(lat, lng, 1.2);
          if (city && city.name) {
            this._applySuggestedName(role, city.name);
            return;
          }
        }
        const locHud = this.app && this.app.locationHudController;
        if (locHud && typeof locHud._resolveOfflineCountry === 'function') {
          const c = locHud._resolveOfflineCountry(lat, lng);
          if (c && (c.name || c.NAME)) {
            this._applySuggestedName(role, c.name || c.NAME);
          }
        }
      } catch (_e) {}
    }

    _applySuggestedName(role, suggested) {
      const clean = String(suggested || '').trim();
      if (!clean) return;
      if (role === 'start') {
        this.state.startName = clean;
        if (this._elements.startName) this._elements.startName.value = clean;
      } else {
        this.state.endName = clean;
        if (this._elements.endName) this._elements.endName.value = clean;
      }
      if (!this._userEditedRouteName) {
        this.state.name = `${this.state.startName || 'Origin'} → ${this.state.endName || 'Destination'}`;
        if (this._elements.routeName) this._elements.routeName.value = this.state.name;
      }
      this._scheduleMapRender();
    }

    _swapEndpoints() {
      const s = this.state;
      [s.startLat, s.endLat] = [s.endLat, s.startLat];
      [s.startLng, s.endLng] = [s.endLng, s.startLng];
      [s.startName, s.endName] = [s.endName, s.startName];
      [s.startDiscColor, s.endDiscColor] = [s.endDiscColor, s.startDiscColor];
      if (!this._userEditedRouteName) {
        s.name = `${s.startName || 'Origin'} → ${s.endName || 'Destination'}`;
      }
      this._syncDomFromState();
      this._scheduleMapRender();
    }

    _runQuickSearch(rawQuery, pickFirstOnEnter = false) {
      const q = String(rawQuery || '').trim();
      const box = this._elements.searchResults;
      if (!q || q.length < 2) {
        this._closeSearchResults();
        return;
      }

      const matches = [];
      // 1. Check UniversalGeoParser (Google Maps URLs, decimal coords, DMS)
      if (typeof UniversalGeoParser !== 'undefined' && typeof UniversalGeoParser.parse === 'function') {
        const parsed = UniversalGeoParser.parse(q);
        if (parsed && Number.isFinite(parsed.lat) && Number.isFinite(parsed.lng)) {
          matches.push({
            name: parsed.label || `${parsed.lat.toFixed(3)}, ${parsed.lng.toFixed(3)}`,
            subtitle: 'Coordinates',
            lat: parsed.lat,
            lng: parsed.lng
          });
        }
      }

      // 2. Offline GeoDataRepository countries & cities
      const repo = this.app && this.app.geoDataRepository;
      if (repo && typeof repo.searchPlaces === 'function') {
        try {
          const found = repo.searchPlaces(q, 8) || [];
          for (let i = 0; i < found.length; i++) {
            const p = found[i];
            if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
              matches.push({
                name: p.name || p.nameEn || q,
                subtitle: p.country || p.type || 'Place',
                lat: p.lat,
                lng: p.lng
              });
            }
          }
        } catch (_e) {}
      } else if (repo && typeof repo.query === 'function') {
        try {
          const countries = repo.query({ dataset: 'countries_50m.json', searchTerm: q }) || [];
          for (let i = 0; i < Math.min(8, countries.length); i++) {
            const f = countries[i];
            const props = (f && f.properties) || {};
            const lp = f && f.labelPoint;
            if (lp && Number.isFinite(lp[0]) && Number.isFinite(lp[1])) {
              const ll = worldToLatLng(lp[0], lp[1]);
              matches.push({
                name: props.name || props.NAME || props.ADMIN || q,
                subtitle: props.iso_a2 || props.ISO_A2 || 'Country',
                lat: ll.lat,
                lng: ll.lng
              });
            }
          }
        } catch (_e) {}
      }

      if (pickFirstOnEnter && matches.length > 0) {
        this._selectSearchResult(matches[0]);
        return;
      }

      if (!box) return;
      while (box.firstChild) box.removeChild(box.firstChild);
      if (!matches.length) {
        box.classList.remove('open');
        return;
      }
      const targetRole = this._pickMode === 'pick-end' ? 'end' : 'start';
      const targetBadge = targetRole === 'end' ? 'Set B' : 'Set A';
      matches.slice(0, 8).forEach(m => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'route-search-item';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = m.name;
        const meta = document.createElement('small');
        meta.textContent = `${m.subtitle} • ${targetBadge}`;
        btn.appendChild(nameSpan);
        btn.appendChild(meta);
        btn.addEventListener('click', () => this._selectSearchResult(m));
        box.appendChild(btn);
      });
      box.classList.add('open');
    }

    _selectSearchResult(match) {
      const role = this._pickMode === 'pick-end' ? 'end' : 'start';
      this._assignEndpoint(role, match.lat, match.lng, { labelName: match.name });
      if (role === 'start') {
        this._hasPickedStart = true;
        if (!this._hasPickedEnd) this._setPickMode('pick-end');
      } else {
        this._hasPickedEnd = true;
      }
      if (this._elements.searchInput) this._elements.searchInput.value = '';
      this._closeSearchResults();
      this._fitEndpoints();
    }

    _closeSearchResults() {
      if (this._elements.searchResults) {
        this._elements.searchResults.classList.remove('open');
      }
    }

    _updateMetricsAndFooter() {
      if (typeof GeoRouteMath === 'undefined') return;
      const km = GeoRouteMath.haversineDistanceKm(
        this.state.startLat, this.state.startLng,
        this.state.endLat, this.state.endLng
      );
      const bearing = GeoRouteMath.initialBearingDeg(
        this.state.startLat, this.state.startLng,
        this.state.endLat, this.state.endLng
      );
      if (this._elements.metricsBadge) {
        const useMiles = this.state.distanceUnit === 'mi';
        const val = useMiles ? km * 0.621371 : km;
        const unit = useMiles ? 'mi' : 'km';
        const valStr = val >= 100 ? Math.round(val).toLocaleString() : val.toFixed(1);
        this._elements.metricsBadge.textContent = `${valStr} ${unit} • ${Math.round(bearing)}°`;
      }
      if (this._elements.footerSummary) {
        const modeLabel = this.state.arcMode === 'arch3d'
          ? `True 3D Arch (Curv=${this.state.archCurvature ?? 100}%${this.state.autoArchHeight ? ', Auto Z' : `, Z=${this.state.zArchElevation}`})`
          : (this.state.arcMode === 'curved2d'
            ? `2D Curve (${this.state.curveBend}%)`
            : (this.state.arcMode === 'line' ? 'Straight Line (0%)' : 'Geodesic SLERP'));
        const extraLabel = this._fanTargets.length > 0
          ? ` • ${this._fanTargets.length} Fan Targets`
          : (this._waypoints.length > 0 ? ` • ${this._waypoints.length + 1} Legs` : '');
        this._elements.footerSummary.textContent = `${modeLabel}${extraLabel} • ${this.state.startName || 'A'} → ${this.state.endName || 'B'}`;
      }
    }

    _resizeModalCanvas() {
      const canvas = this._elements.mapCanvas;
      const pane = this._elements.mapPane;
      if (!canvas || !pane) return;
      const w = Math.max(160, Math.round(pane.clientWidth || 520));
      const h = Math.max(160, Math.round(pane.clientHeight || 380));
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? Math.min(2, window.devicePixelRatio) : 1;
      if (this._modalViewport.width !== w || this._modalViewport.height !== h || canvas.width !== Math.round(w * dpr)) {
        this._modalViewport.width = w;
        this._modalViewport.height = h;
        this._modalViewport.mapState.panelWidth = w;
        this._modalViewport.mapState.panelHeight = h;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        const ctx = canvas.getContext('2d');
        if (ctx && typeof ctx.setTransform === 'function') {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      }
      this._scheduleMapRender();
    }

    _fitEndpoints() {
      const vp = this._modalViewport;
      const pA = toWorldXY(this.state.startLng, this.state.startLat);
      const pB = toWorldXY(this.state.endLng, this.state.endLat);
      let dx = pB[0] - pA[0];
      if (dx > MAP_SIZE / 2) dx -= MAP_SIZE;
      else if (dx < -MAP_SIZE / 2) dx += MAP_SIZE;
      const dy = pB[1] - pA[1];
      const midWx = ((pA[0] + dx * 0.5) % MAP_SIZE + MAP_SIZE) % MAP_SIZE;
      const midWy = Math.max(0, Math.min(MAP_SIZE, pA[1] + dy * 0.5));
      const midGeo = worldToLatLng(midWx, midWy);
      vp.centerLat = midGeo.lat;
      vp.centerLng = midGeo.lng;

      const spanX = Math.max(16, Math.abs(dx));
      const spanY = Math.max(16, Math.abs(dy));
      const usableW = Math.max(120, (vp.width || 520) * 0.68);
      const usableH = Math.max(120, (vp.height || 380) * 0.62);
      const scaleX = usableW / spanX;
      const scaleY = usableH / spanY;
      const targetScale = Math.min(scaleX, scaleY);
      const targetZoom = Math.log2((targetScale * MAP_SIZE) / vp.tileSize);
      vp.zoom = Math.max(1.2, Math.min(14, Number.isFinite(targetZoom) ? targetZoom : 3));

      this._scheduleMapRender();
      this._scheduleTileRequests();
    }

    _panBy(dx, dy) {
      const vp = this._modalViewport;
      const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
      const c = toWorldXY(vp.centerLng, vp.centerLat);
      const nextGeo = worldToLatLng(c[0] - dx / scale, Math.max(0, Math.min(MAP_SIZE, c[1] - dy / scale)));
      vp.centerLat = nextGeo.lat;
      vp.centerLng = nextGeo.lng;
      this._scheduleMapRender();
    }

    _zoomBy(deltaZoom, anchorPt) {
      const vp = this._modalViewport;
      const pt = anchorPt || { x: vp.width / 2, y: vp.height / 2 };
      const anchorGeo = vp.screenToLatLng(pt.x, pt.y);
      const nextZoom = Math.max(1, Math.min(18, vp.zoom + deltaZoom));
      if (nextZoom === vp.zoom) return;
      vp.zoom = nextZoom;
      const anchorW = toWorldXY(anchorGeo.lng, anchorGeo.lat);
      const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
      const nextCenter = worldToLatLng(
        anchorW[0] - (pt.x - vp.width / 2) / scale,
        Math.max(0, Math.min(MAP_SIZE, anchorW[1] - (pt.y - vp.height / 2) / scale))
      );
      vp.centerLat = nextCenter.lat;
      vp.centerLng = nextCenter.lng;
      this._scheduleMapRender();
      this._scheduleTileRequests();
    }

    _scheduleMapRender() {
      if (!this.isOpen) return;
      if (typeof requestAnimationFrame !== 'function') {
        this._renderModalMap();
        return;
      }
      if (this._mapRenderRafId !== null) return;
      this._mapRenderRafId = requestAnimationFrame(() => {
        this._mapRenderRafId = null;
        this._renderModalMap();
      });
    }

    _scheduleTileRequests() {
      if (!this.isOpen) return;
      if (this._tileRequestTimer) clearTimeout(this._tileRequestTimer);
      this._tileRequestTimer = setTimeout(() => {
        this._tileRequestTimer = null;
        if (!this.isOpen) return;
        const tm = this.app && this.app.tileManager;
        if (!tm || !tm.cache || !tm.downloader || typeof TileGrid === 'undefined' || typeof MemoryCache === 'undefined') return;
        if (typeof this.app._getTileUrls !== 'function') return;

        const visible = TileGrid.getVisibleTiles(this._modalViewport);
        const maxReq = Math.min(visible.length, 16);
        for (let i = 0; i < maxReq; i++) {
          const t = visible[i];
          const cacheKey = MemoryCache.computeKey(t.x, t.y, t.z, tm.sourceSignature);
          if (tm.cache.get(cacheKey)) continue;
          const urls = this.app._getTileUrls(tm.source, t.x, t.y, t.z);
          if (urls && urls.length > 0) {
            tm.downloader.addTile(cacheKey, urls, i < 6 ? 0 : 1, {
              x: t.x,
              y: t.y,
              z: t.z,
              sourceSignature: tm.sourceSignature
            });
          }
        }
      }, 90);
    }

    _renderModalMap() {
      const canvas = this._elements.mapCanvas;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const vp = this._modalViewport;
      const w = vp.width;
      const h = vp.height;

      ctx.fillStyle = '#0a1019';
      ctx.fillRect(0, 0, w, h);

      // Subtle engineering grid backdrop
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 48; x < w; x += 48) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 48; y < h; y += 48) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();

      // Basemap raster tiles from active TileManager cache
      const tm = this.app && this.app.tileManager;
      if (tm && tm.cache && typeof TileGrid !== 'undefined' && typeof MemoryCache !== 'undefined') {
        const visible = TileGrid.getVisibleTiles(vp);
        ctx.save();
        ctx.globalAlpha = 0.78;
        for (let i = 0; i < visible.length; i++) {
          const t = visible[i];
          const cacheKey = MemoryCache.computeKey(t.x, t.y, t.z, tm.sourceSignature);
          const bmp = tm.cache.get(cacheKey);
          const size = t.drawSize + 0.5;
          if (bmp) {
            try { ctx.drawImage(bmp, t.screenX, t.screenY, size, size); } catch (_e) {}
            continue;
          }
          for (let dz = 1; dz <= 3; dz++) {
            const pz = t.z - dz;
            if (pz < 0) break;
            const scale = Math.pow(2, dz);
            const px = Math.floor(t.x / scale);
            const py = Math.floor(t.y / scale);
            const pBmp = tm.cache.get(MemoryCache.computeKey(px, py, pz, tm.sourceSignature));
            if (pBmp && pBmp.width) {
              const qx = ((t.x % scale) + scale) % scale;
              const qy = ((t.y % scale) + scale) % scale;
              const crop = pBmp.width / scale;
              try {
                ctx.drawImage(pBmp, qx * crop, qy * crop, crop, crop, t.screenX, t.screenY, size, size);
              } catch (_pErr) {}
              break;
            }
          }
        }
        ctx.restore();
        ctx.fillStyle = 'rgba(7, 11, 18, 0.24)';
        ctx.fillRect(0, 0, w, h);
      }

      if (typeof GeoRouteMath === 'undefined') return;
      const s = this.state;
      const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
      const c = toWorldXY(vp.centerLng, vp.centerLat);
      const mercToScreen = (pt, prevScreenX, prevRawX) => {
        let dx;
        if (prevRawX === null) {
          dx = pt[0] - c[0];
          while (dx > 131072) dx -= MAP_SIZE;
          while (dx < -131072) dx += MAP_SIZE;
          return { x: vp.width / 2 + dx * scale, y: vp.height / 2 + (pt[1] - c[1]) * scale, rawX: pt[0] };
        }
        let step = pt[0] - prevRawX;
        while (step > 131072) step -= MAP_SIZE;
        while (step < -131072) step += MAP_SIZE;
        return { x: prevScreenX + step * scale, y: vp.height / 2 + (pt[1] - c[1]) * scale, rawX: pt[0] };
      };

      const easeVal = (t) => {
        const x = Math.max(0, Math.min(1, t));
        if (s.easing === 'linear') return x;
        if (s.easing === 'easeOut') return 1 - Math.pow(1 - x, 3);
        return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
      };
      const prog = easeVal(this._previewProgress);

      // Draw all other composition routes underneath as translucent ghost references + snap targets
      this._renderGhostCompRoutes(ctx, mercToScreen);

      // Build list of visual legs to render (single, multi-stop, or hub-fan)
      const legs = [];
      if (this._fanTargets.length > 0) {
        this._fanTargets.forEach((t, idx) => {
          legs.push({
            sLat: s.startLat, sLng: s.startLng, sName: s.startName,
            eLat: t.lat, eLng: t.lng, eName: t.name,
            showStart: idx === 0, showEnd: true, badgeB: `T${idx + 1}`
          });
        });
      } else if (this._waypoints.length > 0) {
        const chain = [
          { lat: s.startLat, lng: s.startLng, name: s.startName, isStart: true },
          ...this._waypoints.map((wp, idx) => ({ lat: wp.lat, lng: wp.lng, name: wp.name, badge: `W${idx + 1}` })),
          { lat: s.endLat, lng: s.endLng, name: s.endName, isEnd: true }
        ];
        for (let i = 0; i < chain.length - 1; i++) {
          legs.push({
            sLat: chain[i].lat, sLng: chain[i].lng, sName: chain[i].name,
            eLat: chain[i + 1].lat, eLng: chain[i + 1].lng, eName: chain[i + 1].name,
            showStart: i === 0, showEnd: true, badgeB: chain[i + 1].isEnd ? 'B' : chain[i + 1].badge
          });
        }
      } else {
        legs.push({
          sLat: s.startLat, sLng: s.startLng, sName: s.startName,
          eLat: s.endLat, eLng: s.endLng, eName: s.endName,
          showStart: true, showEnd: true, badgeB: 'B', isSingle: true
        });
      }

      this._lastApexScreenPt = null;
      this._lastChordScreen = null;
      this._lastLabelBoxes = { start: null, end: null };
      this._showOtherRoutes = true;
      this._ghostNodes = [];
      this._activeSnapNode = null;

      for (let li = 0; li < legs.length; li++) {
        const leg = legs[li];
        const built = GeoRouteMath.buildMercatorRing(leg.sLat, leg.sLng, leg.eLat, leg.eLng, {
          segments: 64,
          arcMode: s.arcMode,
          curveBend: s.curveBend
        });
        const groundScreen = [];
        let prevSx = null, prevRx = null;
        for (let i = 0; i < built.ring.length; i++) {
          const sp = mercToScreen(built.ring[i], prevSx, prevRx);
          prevSx = sp.x;
          prevRx = sp.rawX;
          groundScreen.push(sp);
        }
        if (groundScreen.length < 2) continue;

        const startPt = groundScreen[0];
        const endPt = groundScreen[groundScreen.length - 1];
        const chordScreenLen = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);

        let arcScreen = groundScreen;
        if (s.arcMode === 'arch3d') {
          const curvScale = (s.archCurvature !== undefined ? Number(s.archCurvature) : 100) / 100;
          const baseLift = Math.min(Math.max(24, chordScreenLen * 0.34), Math.max(18, (Number(s.zArchElevation) || 180) * 0.42));
          const liftPx = baseLift * curvScale;
          arcScreen = groundScreen.map((pt, idx) => {
            const t = idx / (groundScreen.length - 1);
            return { x: pt.x, y: pt.y - Math.sin(Math.PI * t) * liftPx };
          });
        }

        // Compute per-leg trim progress for staggered playback preview
        let legEndT = prog;
        if (legs.length > 1) {
          const legSpan = 1 / legs.length;
          legEndT = Math.max(0, Math.min(1, (prog - li * legSpan * 0.7) / (legSpan * 1.15)));
        }
        const legStartT = (s.trailMode === 'comet' && legEndT > 0 && legEndT < 0.995)
          ? Math.max(0, legEndT - 0.35)
          : 0;
        const maxIdx = arcScreen.length - 1;
        const startIdx = Math.floor(legStartT * maxIdx);
        const endIdx = Math.max(startIdx, Math.round(legEndT * maxIdx));

        // 1. Optional Ground Shadow
        if (s.groundShadow && endIdx > startIdx) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(groundScreen[startIdx].x, groundScreen[startIdx].y + (s.arcMode === 'arch3d' ? 0 : 5));
          for (let i = startIdx + 1; i <= endIdx; i++) {
            ctx.lineTo(groundScreen[i].x, groundScreen[i].y + (s.arcMode === 'arch3d' ? 0 : 5));
          }
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.48)';
          ctx.lineWidth = Math.max(2, (Number(s.strokeWidth) || 4) + 1);
          ctx.lineCap = 'round';
          ctx.setLineDash([4, 5]);
          ctx.stroke();
          ctx.restore();
        }

        const lineW = Math.max(1.5, Math.min(10, Number(s.strokeWidth) || 4));
        const dashPattern = s.lineStyle === 'dashed' ? [12, 8] : (s.lineStyle === 'dotted' ? [2, 8] : []);

        // 2a. Optional Dark High-Contrast Casing Stroke (A4)
        if (s.casingEnabled && endIdx > startIdx) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(arcScreen[startIdx].x, arcScreen[startIdx].y);
          for (let i = startIdx + 1; i <= endIdx; i++) ctx.lineTo(arcScreen[i].x, arcScreen[i].y);
          ctx.strokeStyle = 'rgba(10, 14, 22, 0.9)';
          ctx.lineWidth = lineW + 3.5;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (dashPattern.length) ctx.setLineDash(dashPattern);
          ctx.stroke();
          ctx.restore();
        }

        // 2b. Main Route Arc Stroke (with Gradient A->B & Glow)
        if (endIdx > startIdx) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(arcScreen[startIdx].x, arcScreen[startIdx].y);
          for (let i = startIdx + 1; i <= endIdx; i++) {
            ctx.lineTo(arcScreen[i].x, arcScreen[i].y);
          }
          if (s.gradientStroke && typeof ctx.createLinearGradient === 'function') {
            const grad = ctx.createLinearGradient(startPt.x, startPt.y, endPt.x, endPt.y);
            grad.addColorStop(0, s.startDiscColor || '#10b981');
            grad.addColorStop(0.5, s.color || '#f59e0b');
            grad.addColorStop(1, s.endDiscColor || s.color || '#f59e0b');
            ctx.strokeStyle = grad;
          } else {
            ctx.strokeStyle = s.color || '#f59e0b';
          }
          ctx.lineWidth = lineW;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (dashPattern.length) ctx.setLineDash(dashPattern);
          if (s.glowEnabled) {
            ctx.shadowColor = s.color || '#f59e0b';
            ctx.shadowBlur = 12;
          } else {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
            ctx.shadowBlur = 4;
          }
          ctx.stroke();
          ctx.restore();
        }

        // 2c. Head Marker at moving tip (A1)
        if (s.headStyle && s.headStyle !== 'none' && endIdx > startIdx) {
          const tip = arcScreen[endIdx];
          const prevTip = arcScreen[Math.max(0, endIdx - 1)];
          const angle = Math.atan2(tip.y - prevTip.y, tip.x - prevTip.x);
          this._drawHeadMarker(ctx, tip.x, tip.y, angle, s.headStyle, s.headSize || 22, s.endDiscColor || s.color || '#f59e0b');
        }

        // 3. Draggable Apex Handle & Live Distance Counter (A5 + D3)
        const midPt = arcScreen[Math.floor(arcScreen.length / 2)];
        if (leg.isSingle) {
          this._lastApexScreenPt = { x: midPt.x, y: midPt.y };
          this._lastChordScreen = {
            startX: startPt.x, startY: startPt.y,
            endX: endPt.x, endY: endPt.y,
            midX: (startPt.x + endPt.x) * 0.5, midY: (startPt.y + endPt.y) * 0.5,
            len: chordScreenLen
          };
          this._drawApexHandle(ctx, midPt.x, midPt.y, s.color || '#f59e0b');
        }

        if (s.showDistanceCounter || leg.isSingle) {
          const distKm = GeoRouteMath.haversineDistanceKm(leg.sLat, leg.sLng, leg.eLat, leg.eLng);
          const curDist = (s.distanceUnit === 'mi' ? distKm * 0.621371 : distKm) * legEndT;
          const unitStr = s.distanceUnit === 'mi' ? 'mi' : 'km';
          const distText = curDist >= 100 ? `${Math.round(curDist).toLocaleString()} ${unitStr}` : `${curDist.toFixed(1)} ${unitStr}`;
          const pillAnchor = (legEndT < 0.99 && endIdx > startIdx) ? arcScreen[endIdx] : midPt;
          ctx.save();
          ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          const tw = ctx.measureText(distText).width + 12;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
          ctx.strokeStyle = s.color || '#f59e0b';
          ctx.lineWidth = 1;
          ctx.fillRect(pillAnchor.x - tw / 2, pillAnchor.y - 26, tw, 17);
          ctx.strokeRect(pillAnchor.x - tw / 2, pillAnchor.y - 26, tw, 17);
          ctx.fillStyle = '#f8fafc';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(distText, pillAnchor.x, pillAnchor.y - 17.5);
          ctx.restore();
        }

        // 4. Start Disc A & Label
        const labelDrawOpts = {
          labelStyle: s.labelStyle,
          labelRounded: s.labelRounded !== false,
          labelCornerRadius: s.labelRounded !== false ? (Number(s.labelCornerRadius) || 0) : 0,
          labelPaddingX: s.labelPaddingX !== undefined ? Number(s.labelPaddingX) : 14,
          labelPaddingY: s.labelPaddingY !== undefined ? Number(s.labelPaddingY) : 8,
          labelBgOpacity: s.labelBgOpacity !== undefined ? Number(s.labelBgOpacity) : 86,
          labelRotation: Number(s.labelRotation) || 0
        };
        const startBaseOffset = GeoRouteMath.computeLabelOffset('start', s.startLabelPosition, built.chord, s.startDiscSize, {
          labelText: leg.sName,
          labelStyle: s.labelStyle,
          labelPaddingX: labelDrawOpts.labelPaddingX,
          labelPaddingY: labelDrawOpts.labelPaddingY
        });
        const endBaseOffset = GeoRouteMath.computeLabelOffset('end', s.endLabelPosition, built.chord, s.endDiscSize, {
          labelText: leg.eName,
          labelStyle: s.labelStyle,
          labelPaddingX: labelDrawOpts.labelPaddingX,
          labelPaddingY: labelDrawOpts.labelPaddingY
        });
        const startOffX = startBaseOffset[0] + (Number(s.startLabelOffsetX) || 0);
        const startOffY = startBaseOffset[1] + (Number(s.startLabelOffsetY) || 0);
        const endOffX = endBaseOffset[0] + (Number(s.endLabelOffsetX) || 0);
        const endOffY = endBaseOffset[1] + (Number(s.endLabelOffsetY) || 0);

        if (leg.showStart) {
          if (s.showStartDisc) {
            this._drawEndpointDisc(ctx, startPt.x, startPt.y, s.startDiscSize, s.startDiscColor, s.startDiscStyle, 'A');
          }
          if (s.showStartLabel && leg.sName) {
            const box = this._drawEndpointLabel(ctx, startPt.x + startOffX, startPt.y + startOffY, leg.sName, s.startDiscColor, labelDrawOpts);
            if (leg.isSingle && box) {
              this._lastLabelBoxes.start = Object.assign(box, {
                anchorX: startPt.x, anchorY: startPt.y,
                baseOffX: startBaseOffset[0], baseOffY: startBaseOffset[1]
              });
            }
          }
        }

        // 5. End Disc & Label
        if (leg.showEnd) {
          const isFinalB = leg.badgeB === 'B';
          const endCol = isFinalB ? s.endDiscColor : (this._fanTargets.length > 0 ? '#c084fc' : '#38bdf8');
          if (s.showEndDisc) {
            this._drawEndpointDisc(ctx, endPt.x, endPt.y, s.endDiscSize, endCol, isFinalB ? s.endDiscStyle : 'dot-ring', leg.badgeB);
          }
          if (s.showEndLabel && leg.eName) {
            const box = this._drawEndpointLabel(ctx, endPt.x + endOffX, endPt.y + endOffY, leg.eName, endCol, labelDrawOpts);
            if (leg.isSingle && box) {
              this._lastLabelBoxes.end = Object.assign(box, {
                anchorX: endPt.x, anchorY: endPt.y,
                baseOffX: endBaseOffset[0], baseOffY: endBaseOffset[1]
              });
            }
          }
        }
      }
    }

    _findSnapNode(pt, maxDistPx = 18) {
      if (!this._showOtherRoutes || !Array.isArray(this._ghostNodes) || !this._ghostNodes.length || !pt) return null;
      let best = null;
      let bestDist = maxDistPx;
      for (let i = 0; i < this._ghostNodes.length; i++) {
        const n = this._ghostNodes[i];
        const d = Math.hypot(pt.x - n.x, pt.y - n.y);
        if (d <= bestDist) {
          bestDist = d;
          best = n;
        }
      }
      return best;
    }

    _renderGhostCompRoutes(ctx, mercToScreen) {
      this._ghostNodes = [];
      if (!this._showOtherRoutes || typeof GeoRouteMath === 'undefined') return;
      const others = this._getExistingRouteFeatures().filter(
        it => it && it.visible !== false && it.id !== this._editingFeatureId
      );
      if (!others.length) return;

      for (let idx = 0; idx < others.length; idx++) {
        const item = others[idx];
        const rs = item && item.previewPayload && item.previewPayload.routeState;
        if (!rs || !Number.isFinite(Number(rs.startLat)) || !Number.isFinite(Number(rs.startLng)) ||
            !Number.isFinite(Number(rs.endLat)) || !Number.isFinite(Number(rs.endLng))) {
          continue;
        }
        const built = GeoRouteMath.buildMercatorRing(rs.startLat, rs.startLng, rs.endLat, rs.endLng, {
          segments: 40,
          arcMode: rs.arcMode || 'arch3d',
          curveBend: Number(rs.curveBend) || 0
        });
        const gScreen = [];
        let pSx = null;
        let pRx = null;
        for (let i = 0; i < built.ring.length; i++) {
          const sp = mercToScreen(built.ring[i], pSx, pRx);
          pSx = sp.x;
          pRx = sp.rawX;
          gScreen.push(sp);
        }
        if (gScreen.length < 2) continue;

        const gStart = gScreen[0];
        const gEnd = gScreen[gScreen.length - 1];
        let gArc = gScreen;
        if (rs.arcMode === 'arch3d') {
          const cLen = Math.hypot(gEnd.x - gStart.x, gEnd.y - gStart.y);
          const curv = (rs.archCurvature !== undefined ? Number(rs.archCurvature) : 100) / 100;
          const baseLift = Math.min(Math.max(20, cLen * 0.3), Math.max(16, (Number(rs.zArchElevation) || 180) * 0.36));
          const liftPx = baseLift * curv;
          gArc = gScreen.map((pt, j) => {
            const t = j / (gScreen.length - 1);
            return { x: pt.x, y: pt.y - Math.sin(Math.PI * t) * liftPx };
          });
        }

        // Translucent dashed reference arc
        ctx.save();
        ctx.globalAlpha = 0.44;
        ctx.beginPath();
        ctx.moveTo(gArc[0].x, gArc[0].y);
        for (let j = 1; j < gArc.length; j++) ctx.lineTo(gArc[j].x, gArc[j].y);
        ctx.strokeStyle = rs.color || '#38bdf8';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.setLineDash([5, 5]);
        ctx.stroke();
        ctx.restore();

        // Reference Start & End Nodes (also magnetic snap targets!)
        const refPair = [
          { pt: gStart, lat: Number(rs.startLat), lng: Number(rs.startLng), name: rs.startName || 'A', color: rs.startDiscColor || '#10b981', role: 'start', routeIdx: idx + 1 },
          { pt: gEnd, lat: Number(rs.endLat), lng: Number(rs.endLng), name: rs.endName || 'B', color: rs.endDiscColor || rs.color || '#f59e0b', role: 'end', routeIdx: idx + 1 }
        ];
        for (let r = 0; r < refPair.length; r++) {
          const n = refPair[r];
          this._ghostNodes.push({
            x: n.pt.x, y: n.pt.y,
            lat: n.lat, lng: n.lng,
            name: n.name, role: n.role,
            routeId: item.id, routeName: item.name || rs.name || ''
          });
          ctx.save();
          // Outer reference target ring
          ctx.beginPath();
          ctx.arc(n.pt.x, n.pt.y, 10, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.55)';
          ctx.lineWidth = 1.25;
          ctx.setLineDash([3, 2]);
          ctx.stroke();
          ctx.setLineDash([]);
          // Inner translucent node disc
          ctx.globalAlpha = 0.72;
          ctx.beginPath();
          ctx.arc(n.pt.x, n.pt.y, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = n.color;
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.25;
          ctx.stroke();
          // Compact muted reference tag
          ctx.globalAlpha = 0.78;
          const tagTxt = `#${n.routeIdx} ${n.name}`;
          ctx.font = '600 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          const tw = ctx.measureText(tagTxt).width + 8;
          ctx.fillStyle = 'rgba(11, 15, 23, 0.78)';
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.45)';
          ctx.lineWidth = 1;
          ctx.fillRect(n.pt.x - tw / 2, n.pt.y + 13, tw, 14);
          ctx.strokeRect(n.pt.x - tw / 2, n.pt.y + 13, tw, 14);
          ctx.fillStyle = '#cbd5e1';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tagTxt, n.pt.x, n.pt.y + 20);
          ctx.restore();
        }
      }

      // Magnetic SNAP visual highlight when cursor/drag is locked onto a reference node
      if (this._activeSnapNode) {
        const sn = this._activeSnapNode;
        ctx.save();
        ctx.beginPath();
        ctx.arc(sn.x, sn.y, 16, 0, Math.PI * 2);
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = '700 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        const txt = `SNAP: ${sn.name}`;
        const tw = ctx.measureText(txt).width + 10;
        ctx.fillStyle = 'rgba(6, 182, 212, 0.92)';
        ctx.fillRect(sn.x - tw / 2, sn.y - 32, tw, 15);
        ctx.fillStyle = '#082f49';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, sn.x, sn.y - 24.5);
        ctx.restore();
      }
    }

    _drawApexHandle(ctx, x, y, color) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = color || '#f59e0b';
      ctx.lineWidth = 2;
      ctx.fillRect(-5, -5, 10, 10);
      ctx.strokeRect(-5, -5, 10, 10);
      ctx.restore();
    }

    _drawHeadMarker(ctx, x, y, angleRad, style, size, color) {
      const sz = Math.max(7, Math.min(20, (Number(size) || 22) * 0.55));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angleRad);
      ctx.fillStyle = color || '#f59e0b';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      if (style === 'dot') {
        ctx.arc(0, 0, sz * 0.42, 0, Math.PI * 2);
      } else if (style === 'plane') {
        ctx.moveTo(sz, 0);
        ctx.lineTo(sz * 0.15, sz * 0.18);
        ctx.lineTo(-sz * 0.3, sz * 0.85);
        ctx.lineTo(-sz * 0.52, sz * 0.72);
        ctx.lineTo(-sz * 0.2, sz * 0.15);
        ctx.lineTo(-sz * 0.72, sz * 0.14);
        ctx.lineTo(-sz * 0.92, sz * 0.36);
        ctx.lineTo(-sz * 0.98, 0);
        ctx.lineTo(-sz * 0.92, -sz * 0.36);
        ctx.lineTo(-sz * 0.72, -sz * 0.14);
        ctx.lineTo(-sz * 0.2, -sz * 0.15);
        ctx.lineTo(-sz * 0.52, -sz * 0.72);
        ctx.lineTo(-sz * 0.3, -sz * 0.85);
        ctx.lineTo(sz * 0.15, -sz * 0.18);
        ctx.closePath();
      } else if (style === 'ship') {
        ctx.moveTo(sz * 0.95, 0);
        ctx.lineTo(sz * 0.35, sz * 0.42);
        ctx.lineTo(-sz * 0.75, sz * 0.42);
        ctx.lineTo(-sz * 0.9, 0);
        ctx.lineTo(-sz * 0.75, -sz * 0.42);
        ctx.lineTo(sz * 0.35, -sz * 0.42);
        ctx.closePath();
      } else {
        // arrow
        ctx.moveTo(sz * 0.95, 0);
        ctx.lineTo(-sz * 0.65, sz * 0.55);
        ctx.lineTo(-sz * 0.32, 0);
        ctx.lineTo(-sz * 0.65, -sz * 0.55);
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    _drawEndpointDisc(ctx, x, y, size, color, style, badgeLetter) {
      const r = Math.max(5, Math.min(18, (Number(size) || 18) * 0.45));
      ctx.save();
      if (style === 'pulse' || style === 'target') {
        ctx.beginPath();
        ctx.arc(x, y, r * 1.85, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.globalAlpha = style === 'pulse' ? 0.42 : 0.72;
        ctx.lineWidth = 1.75;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (style === 'ring') {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(10, 16, 25, 0.78)';
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (badgeLetter) {
        ctx.font = '700 8.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.fillStyle = style === 'ring' ? '#ffffff' : '#0b0f17';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeLetter, x, y + 0.5);
      }
      ctx.restore();
    }

    _drawEndpointLabel(ctx, x, y, text, accentColor, opts) {
      const cfg = (opts && typeof opts === 'object') ? opts : { labelStyle: opts || 'pill' };
      const style = cfg.labelStyle || 'pill';
      const padX = Math.max(4, Math.min(36, Math.round((Number(cfg.labelPaddingX) || 14) * 0.65)));
      const padY = Math.max(2, Math.min(20, Math.round((Number(cfg.labelPaddingY) || 8) * 0.55)));
      const bgAlpha = Math.max(0, Math.min(1, (cfg.labelBgOpacity !== undefined ? Number(cfg.labelBgOpacity) : 86) / 100));
      const rotDeg = Number(cfg.labelRotation) || 0;
      const isRounded = cfg.labelRounded !== false && (Number(cfg.labelCornerRadius) || 0) > 0;
      const radiusPx = isRounded ? Math.max(0, Math.min(24, (Number(cfg.labelCornerRadius) || 0) * 0.65)) : 0;

      ctx.save();
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const tw = ctx.measureText(text).width;
      const w = tw + padX * 2;
      const h = 14 + padY * 2;
      ctx.translate(x, y);
      if (Math.abs(rotDeg) > 0.1) {
        ctx.rotate((rotDeg * Math.PI) / 180);
      }

      if (style === 'plain') {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
        ctx.strokeText(text, 0, 0.5);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(text, 0, 0.5);
        ctx.restore();
        return { x, y, w: tw + 12, h: 18 };
      }

      const rx = -w / 2;
      const ry = -h / 2;
      ctx.fillStyle = style === 'tag'
        ? `rgba(9, 13, 21, ${bgAlpha.toFixed(2)})`
        : `rgba(11, 15, 23, ${bgAlpha.toFixed(2)})`;
      ctx.strokeStyle = accentColor || '#10b981';
      ctx.lineWidth = 1.25;
      if (radiusPx > 0.5 && typeof ctx.roundRect === 'function') {
        ctx.beginPath();
        ctx.roundRect(rx, ry, w, h, Math.min(radiusPx, h / 2));
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillRect(rx, ry, w, h);
        ctx.strokeRect(rx, ry, w, h);
      }
      if (style === 'tag') {
        ctx.fillStyle = accentColor || '#10b981';
        ctx.fillRect(rx, ry, 3, h);
      }
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, style === 'tag' ? 1 : 0, 0.5);
      ctx.restore();
      return { x, y, w, h };
    }

    async _handleSubmit() {
      const app = this.app;
      if (typeof GeoRouteMath === 'undefined' || typeof GeoRouteMath.buildRoutePayload !== 'function') {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: 'GeoRouteMath engine unavailable.', type: 'error' });
        }
        return;
      }
      this._readStateFromDom();
      const baseOpts = Object.assign({}, this.state, {
        referenceZoom: app && app.mapState ? app.mapState.compZoom : 4
      });
      try {
        // Batch Mode 1: Hub & Spoke Multi-Target Fan (B2)
        if (this._fanTargets.length > 0 && typeof GeoRouteMath.buildHubFanPayloads === 'function') {
          const payloads = GeoRouteMath.buildHubFanPayloads(baseOpts, this._fanTargets);
          this.close();
          if (app && app.featureManager && typeof app.featureManager.drawBatchRoutes === 'function') {
            await app.featureManager.drawBatchRoutes(payloads, 0.25);
          }
          if (typeof globalEventBus !== 'undefined') {
            globalEventBus.emit('toast:show', {
              message: `Created Hub & Spoke Fan (${payloads.length} arcs)!`,
              type: 'success'
            });
          }
          return;
        }

        // Batch Mode 2: Multi-Stop Journey A -> W1 -> ... -> B (B1)
        if (this._waypoints.length > 0 && typeof GeoRouteMath.buildMultiStopPayloads === 'function') {
          const payloads = GeoRouteMath.buildMultiStopPayloads(baseOpts, this._waypoints);
          this.close();
          if (app && app.featureManager && typeof app.featureManager.drawBatchRoutes === 'function') {
            await app.featureManager.drawBatchRoutes(payloads, 0.15);
          }
          if (typeof globalEventBus !== 'undefined') {
            globalEventBus.emit('toast:show', {
              message: `Created Multi-Stop Journey (${payloads.length} connected legs)!`,
              type: 'success'
            });
          }
          return;
        }

        const payload = GeoRouteMath.buildRoutePayload(Object.assign({}, baseOpts, {
          featureId: this._editingFeatureId || undefined
        }));
        const isEdit = Boolean(this._editingFeatureId);
        const existingItem = isEdit ? this._findRouteFeature(this._editingFeatureId) : null;
        const useLivePatch = isEdit && this._canLivePatchExistingRoute(existingItem) && app && app.featureManager && typeof app.featureManager.patchRouteLive === 'function';
        this.close();
        if (useLivePatch) {
          await app.featureManager.patchRouteLive(this._editingFeatureId, baseOpts);
          globalEventBus.emit('toast:show', {
            message: `Route arc "${payload.displayName}" live-patched in AE (keyframes preserved)!`,
            type: 'success'
          });
        } else if (app && app.activeCompId && app.featureManager) {
          await app.featureManager.drawPayloadInAE(payload, 'route');
          globalEventBus.emit('toast:show', {
            message: `Route arc "${payload.displayName}" ${isEdit ? 'updated' : 'created'} in AE!`,
            type: 'success'
          });
        } else if (app && app.featureManager) {
          await app.featureManager.registerPreview(payload, 'route');
          globalEventBus.emit('toast:show', {
            message: `Route arc "${payload.displayName}" ${isEdit ? 'updated in' : 'added to'} preview.`,
            type: 'info'
          });
        }
      } catch (err) {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: 'Route failed: ' + err.message, type: 'error' });
        }
      }
    }

    dispose() {
      this.close();
      if (this._tileBusUnsub) {
        try { this._tileBusUnsub(); } catch (_e) {}
        this._tileBusUnsub = null;
      }
      if (this._registryUnsub) {
        try { this._registryUnsub(); } catch (_e) {}
        this._registryUnsub = null;
      }
      if (this._resizeObserver) {
        try { this._resizeObserver.disconnect(); } catch (_e) {}
        this._resizeObserver = null;
      }
      while (this._domCleanups.length) {
        const fn = this._domCleanups.pop();
        try { fn(); } catch (_e) {}
      }
      this._bound = false;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = RouteArcModal;
  }
  if (typeof window !== 'undefined') {
    window.RouteArcModal = RouteArcModal;
  }
})();
