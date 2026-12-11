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
      this._pickMode = 'pick-start'; // 'pick-start' | 'pick-end' | 'pan'
      this._hasPickedStart = false;
      this._hasPickedEnd = false;
      this._userEditedRouteName = false;
      this._draggingEndpoint = null; // 'start' | 'end' | null
      this._isPanning = false;
      this._panStartX = 0;
      this._panStartY = 0;
      this._panMoved = false;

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
        archTilt: 68,
        groundShadow: true,
        standUpright: false,
        color: '#f59e0b',
        strokeWidth: 4,
        lineStyle: 'solid',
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
        showEndDisc: true,
        endDiscStyle: 'pulse',
        endDiscSize: 18,
        endDiscColor: '#f59e0b',
        showEndLabel: true,
        endLabelPosition: 'auto'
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
        panBtn: byId('route-mode-pan'),
        swapBtn: byId('route-swap-btn'),
        fitBtn: byId('route-map-fit-btn'),
        zoomInBtn: byId('route-map-zoom-in'),
        zoomOutBtn: byId('route-map-zoom-out'),
        hintBadge: byId('route-map-hint-badge'),
        searchInput: byId('route-map-search-input'),
        searchResults: byId('route-map-search-results'),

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
        startShowDisc: byId('route-start-show-disc'),
        startShowLabel: byId('route-start-show-label'),

        endColor: byId('route-end-color'),
        endName: byId('route-end-name'),
        endLat: byId('route-end-lat'),
        endLng: byId('route-end-lng'),
        endDiscStyle: byId('route-end-disc-style'),
        endDiscSize: byId('route-end-disc-size'),
        endLabelPos: byId('route-end-label-pos'),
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
        shadowCheck: byId('route-shadow-check'),
        uprightCheck: byId('route-upright-check'),

        strokeColor: byId('route-color-input'),
        strokeWidth: byId('route-width-input'),
        lineStyle: byId('route-line-style'),
        revealInput: byId('route-reveal-input'),
        easingSelect: byId('route-easing-select'),
        trailSelect: byId('route-trail-select'),
        animateCheck: byId('route-animate-check'),
        animateEndpointsCheck: byId('route-animate-endpoints-check'),
        taperCheck: byId('route-taper-check'),
        trackerCheck: byId('route-tracker-check')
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
      this._listen(el.panBtn, 'click', () => this._setPickMode('pan'));
      this._listen(el.swapBtn, 'click', () => this._swapEndpoints());
      this._listen(el.fitBtn, 'click', () => this._fitEndpoints());
      this._listen(el.zoomInBtn, 'click', () => this._zoomBy(0.9));
      this._listen(el.zoomOutBtn, 'click', () => this._zoomBy(-0.9));

      const startNewRoute = () => {
        this._editingFeatureId = null;
        this._loadedEditSnapshot = null;
        this._userEditedRouteName = false;
        this._hasPickedStart = false;
        this._hasPickedEnd = false;
        this._seedNewRouteFromMainViewport();
        this._syncSwitcherUI();
        this._syncDomFromState();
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
        el.startLabelPos, el.startShowDisc, el.startShowLabel,
        el.endColor, el.endName, el.endLat, el.endLng, el.endDiscStyle, el.endDiscSize,
        el.endLabelPos, el.endShowDisc, el.endShowLabel,
        el.archCurveInput, el.archHeight, el.archTilt, el.bendInput, el.shadowCheck, el.uprightCheck,
        el.strokeColor, el.strokeWidth, el.lineStyle, el.revealInput, el.easingSelect,
        el.trailSelect, el.animateCheck, el.animateEndpointsCheck, el.taperCheck, el.trackerCheck
      ];
      reactiveInputs.forEach(input => {
        if (!input) return;
        const ev = (input.type === 'checkbox' || input.tagName === 'SELECT') ? 'change' : 'input';
        this._listen(input, ev, () => {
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
        if (this._draggingEndpoint) {
          const pt = getLocalPoint(e);
          const geo = this._modalViewport.screenToLatLng(pt.x, pt.y);
          this._assignEndpoint(this._draggingEndpoint, geo.lat, geo.lng, { skipAutoName: true, keepMode: true });
          return;
        }
        if (this._isPanning) {
          const dx = e.clientX - this._panStartX;
          const dy = e.clientY - this._panStartY;
          if (Math.hypot(dx, dy) > 3) this._panMoved = true;
          this._panStartX = e.clientX;
          this._panStartY = e.clientY;
          this._panBy(dx, dy);
        }
      });

      this._listen(window, 'mouseup', (e) => {
        if (!this.isOpen) return;
        if (this._draggingEndpoint) {
          const role = this._draggingEndpoint;
          this._draggingEndpoint = null;
          canvas.classList.remove('mode-dragging');
          const lat = role === 'start' ? this.state.startLat : this.state.endLat;
          const lng = role === 'start' ? this.state.startLng : this.state.endLng;
          this._trySuggestLocationName(role, lat, lng);
          return;
        }
        if (this._isPanning) {
          this._isPanning = false;
          canvas.classList.remove('mode-dragging');
          if (this._panMoved) {
            this._scheduleTileRequests();
          } else if (this._pickMode === 'pick-start' || this._pickMode === 'pick-end') {
            const pt = getLocalPoint(e);
            const geo = this._modalViewport.screenToLatLng(pt.x, pt.y);
            const role = this._pickMode === 'pick-start' ? 'start' : 'end';
            this._assignEndpoint(role, geo.lat, geo.lng);
            if (role === 'start') {
              this._hasPickedStart = true;
              if (!this._hasPickedEnd) this._setPickMode('pick-end');
            } else {
              this._hasPickedEnd = true;
            }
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
      this._renderManagerList();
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
      this._userEditedRouteName = true;
      this._hasPickedStart = true;
      this._hasPickedEnd = true;
      if (!opts.skipOpenShow) {
        this._syncSwitcherUI();
        this._syncDomFromState();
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
      if (el.startShowDisc) el.startShowDisc.checked = !!s.showStartDisc;
      if (el.startShowLabel) el.startShowLabel.checked = !!s.showStartLabel;

      if (el.endColor) el.endColor.value = s.endDiscColor;
      if (el.endName) el.endName.value = s.endName;
      if (el.endLat) el.endLat.value = Number(s.endLat).toFixed(4);
      if (el.endLng) el.endLng.value = Number(s.endLng).toFixed(4);
      if (el.endDiscStyle) el.endDiscStyle.value = s.endDiscStyle;
      if (el.endDiscSize) el.endDiscSize.value = s.endDiscSize;
      if (el.endLabelPos) el.endLabelPos.value = s.endLabelPosition;
      if (el.endShowDisc) el.endShowDisc.checked = !!s.showEndDisc;
      if (el.endShowLabel) el.endShowLabel.checked = !!s.showEndLabel;

      if (el.archCurveInput) el.archCurveInput.value = s.archCurvature !== undefined ? s.archCurvature : 100;
      if (el.archHeight) el.archHeight.value = s.zArchElevation;
      if (el.archTilt) el.archTilt.value = s.archTilt;
      if (el.bendInput) el.bendInput.value = s.curveBend;
      if (el.shadowCheck) el.shadowCheck.checked = !!s.groundShadow;
      if (el.uprightCheck) el.uprightCheck.checked = !!s.standUpright;

      if (el.strokeColor) el.strokeColor.value = s.color;
      if (el.strokeWidth) el.strokeWidth.value = s.strokeWidth;
      if (el.lineStyle) el.lineStyle.value = s.lineStyle;
      if (el.revealInput) el.revealInput.value = s.revealDuration;
      if (el.easingSelect) el.easingSelect.value = s.easing;
      if (el.trailSelect) el.trailSelect.value = s.trailMode;
      if (el.animateCheck) el.animateCheck.checked = !!s.animateReveal;
      if (el.animateEndpointsCheck) el.animateEndpointsCheck.checked = !!s.animateEndpoints;
      if (el.taperCheck) el.taperCheck.checked = !!s.taperEnabled;
      if (el.trackerCheck) el.trackerCheck.checked = !!s.trackPathNull;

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
      if (el.startShowDisc) s.showStartDisc = el.startShowDisc.checked;
      if (el.startShowLabel) s.showStartLabel = el.startShowLabel.checked;

      if (el.endColor) s.endDiscColor = el.endColor.value;
      if (el.endName) s.endName = el.endName.value;
      s.endLat = Math.max(-85, Math.min(85, num(el.endLat, s.endLat)));
      s.endLng = Math.max(-180, Math.min(180, num(el.endLng, s.endLng)));
      if (el.endDiscStyle) s.endDiscStyle = el.endDiscStyle.value;
      s.endDiscSize = num(el.endDiscSize, s.endDiscSize);
      if (el.endLabelPos) s.endLabelPosition = el.endLabelPos.value;
      if (el.endShowDisc) s.showEndDisc = el.endShowDisc.checked;
      if (el.endShowLabel) s.showEndLabel = el.endShowLabel.checked;

      s.archCurvature = num(el.archCurveInput, s.archCurvature !== undefined ? s.archCurvature : 100);
      if (el.archCurveVal) el.archCurveVal.textContent = `${s.archCurvature}%`;
      s.zArchElevation = num(el.archHeight, s.zArchElevation);
      s.archTilt = num(el.archTilt, s.archTilt);
      s.curveBend = num(el.bendInput, s.curveBend);
      if (el.bendVal) el.bendVal.textContent = `${s.curveBend > 0 ? '+' : ''}${s.curveBend}%`;
      if (el.shadowCheck) s.groundShadow = el.shadowCheck.checked;
      if (el.uprightCheck) s.standUpright = el.uprightCheck.checked;

      if (el.strokeColor) s.color = el.strokeColor.value;
      s.strokeWidth = num(el.strokeWidth, s.strokeWidth);
      if (el.lineStyle) s.lineStyle = el.lineStyle.value;
      s.revealDuration = num(el.revealInput, s.revealDuration);
      if (el.easingSelect) s.easing = el.easingSelect.value;
      if (el.trailSelect) s.trailMode = el.trailSelect.value;
      if (el.animateCheck) s.animateReveal = el.animateCheck.checked;
      if (el.animateEndpointsCheck) s.animateEndpoints = el.animateEndpointsCheck.checked;
      if (el.taperCheck) s.taperEnabled = el.taperCheck.checked;
      if (el.trackerCheck) s.trackPathNull = el.trackerCheck.checked;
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
      if (el.panBtn) el.panBtn.classList.toggle('active-pan', mode === 'pan');
      if (el.mapCanvas) el.mapCanvas.classList.toggle('mode-pan', mode === 'pan');
      if (el.hintBadge) {
        if (mode === 'pick-start') el.hintBadge.textContent = 'Click map to set Start Point (A) • Drag discs A / B anytime';
        else if (mode === 'pick-end') el.hintBadge.textContent = 'Click map to set End Point (B) • Drag discs A / B anytime';
        else el.hintBadge.textContent = 'Drag map to pan • Drag discs A / B to adjust • Scroll to zoom';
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
        const kmStr = km >= 100 ? Math.round(km).toLocaleString() : km.toFixed(1);
        this._elements.metricsBadge.textContent = `${kmStr} km • ${Math.round(bearing)}°`;
      }
      if (this._elements.footerSummary) {
        const modeLabel = this.state.arcMode === 'arch3d'
          ? `True 3D Arch (Curv=${this.state.archCurvature ?? 100}%, Z=${this.state.zArchElevation})`
          : (this.state.arcMode === 'curved2d'
            ? `2D Curve (${this.state.curveBend}%)`
            : (this.state.arcMode === 'line' ? 'Straight Line (0%)' : 'Geodesic SLERP'));
        this._elements.footerSummary.textContent = `${modeLabel} • ${this.state.startName || 'A'} → ${this.state.endName || 'B'}`;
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
      const built = GeoRouteMath.buildMercatorRing(s.startLat, s.startLng, s.endLat, s.endLng, {
        segments: 64,
        arcMode: s.arcMode,
        curveBend: s.curveBend
      });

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

      const groundScreen = [];
      let prevSx = null, prevRx = null;
      for (let i = 0; i < built.ring.length; i++) {
        const sp = mercToScreen(built.ring[i], prevSx, prevRx);
        prevSx = sp.x;
        prevRx = sp.rawX;
        groundScreen.push(sp);
      }
      if (groundScreen.length < 2) return;

      const startPt = groundScreen[0];
      const endPt = groundScreen[groundScreen.length - 1];

      // For True 3D Arch mode, show a clean perspective upward arch preview + ground shadow chord
      let arcScreen = groundScreen;
      if (s.arcMode === 'arch3d') {
        const chordScreenLen = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);
        const curvScale = (s.archCurvature !== undefined ? Number(s.archCurvature) : 100) / 100;
        const baseLift = Math.min(Math.max(24, chordScreenLen * 0.34), Math.max(18, (Number(s.zArchElevation) || 180) * 0.42));
        const liftPx = baseLift * curvScale;
        arcScreen = groundScreen.map((pt, idx) => {
          const t = idx / (groundScreen.length - 1);
          return { x: pt.x, y: pt.y - Math.sin(Math.PI * t) * liftPx };
        });
      }

      // 1. Optional Ground Shadow
      if (s.groundShadow) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(groundScreen[0].x, groundScreen[0].y + (s.arcMode === 'arch3d' ? 0 : 5));
        for (let i = 1; i < groundScreen.length; i++) {
          ctx.lineTo(groundScreen[i].x, groundScreen[i].y + (s.arcMode === 'arch3d' ? 0 : 5));
        }
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.48)';
        ctx.lineWidth = Math.max(2, (Number(s.strokeWidth) || 4) + 1);
        ctx.lineCap = 'round';
        ctx.setLineDash([4, 5]);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Main Route Arc Stroke
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(arcScreen[0].x, arcScreen[0].y);
      for (let i = 1; i < arcScreen.length; i++) {
        ctx.lineTo(arcScreen[i].x, arcScreen[i].y);
      }
      ctx.strokeStyle = s.color || '#f59e0b';
      ctx.lineWidth = Math.max(1.5, Math.min(10, Number(s.strokeWidth) || 4));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (s.lineStyle === 'dashed') ctx.setLineDash([12, 8]);
      else if (s.lineStyle === 'dotted') ctx.setLineDash([2, 8]);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 4;
      ctx.stroke();
      ctx.restore();

      // 3. Midpoint Distance Pill
      const midPt = arcScreen[Math.floor(arcScreen.length / 2)];
      const distKm = GeoRouteMath.haversineDistanceKm(s.startLat, s.startLng, s.endLat, s.endLng);
      const distText = distKm >= 100 ? `${Math.round(distKm).toLocaleString()} km` : `${distKm.toFixed(1)} km`;
      ctx.save();
      ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const tw = ctx.measureText(distText).width + 12;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.strokeStyle = s.color || '#f59e0b';
      ctx.lineWidth = 1;
      ctx.fillRect(midPt.x - tw / 2, midPt.y - 22, tw, 17);
      ctx.strokeRect(midPt.x - tw / 2, midPt.y - 22, tw, 17);
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(distText, midPt.x, midPt.y - 13.5);
      ctx.restore();

      // 4. Start Disc A & Label
      const startOffset = GeoRouteMath.computeLabelOffset('start', s.startLabelPosition, built.chord, s.startDiscSize);
      const endOffset = GeoRouteMath.computeLabelOffset('end', s.endLabelPosition, built.chord, s.endDiscSize);
      if (s.showStartDisc) {
        this._drawEndpointDisc(ctx, startPt.x, startPt.y, s.startDiscSize, s.startDiscColor, s.startDiscStyle, 'A');
      }
      if (s.showStartLabel && s.startName) {
        this._drawEndpointLabel(ctx, startPt.x + startOffset[0], startPt.y + startOffset[1], s.startName, s.startDiscColor);
      }

      // 5. End Disc B & Label
      if (s.showEndDisc) {
        this._drawEndpointDisc(ctx, endPt.x, endPt.y, s.endDiscSize, s.endDiscColor, s.endDiscStyle, 'B');
      }
      if (s.showEndLabel && s.endName) {
        this._drawEndpointLabel(ctx, endPt.x + endOffset[0], endPt.y + endOffset[1], s.endName, s.endDiscColor);
      }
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

    _drawEndpointLabel(ctx, x, y, text, accentColor) {
      ctx.save();
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const w = ctx.measureText(text).width + 14;
      const h = 20;
      ctx.fillStyle = 'rgba(11, 15, 23, 0.9)';
      ctx.strokeStyle = accentColor || '#10b981';
      ctx.lineWidth = 1;
      ctx.fillRect(x - w / 2, y - h / 2, w, h);
      ctx.strokeRect(x - w / 2, y - h / 2, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y + 0.5);
      ctx.restore();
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
      try {
        const payload = GeoRouteMath.buildRoutePayload(Object.assign({}, this.state, {
          featureId: this._editingFeatureId || undefined,
          referenceZoom: app && app.mapState ? app.mapState.compZoom : 4
        }));
        const isEdit = Boolean(this._editingFeatureId);
        const existingItem = isEdit ? this._findRouteFeature(this._editingFeatureId) : null;
        const useLivePatch = isEdit && this._canLivePatchExistingRoute(existingItem) && app && app.featureManager && typeof app.featureManager.patchRouteLive === 'function';
        this.close();
        if (useLivePatch) {
          await app.featureManager.patchRouteLive(this._editingFeatureId, Object.assign({}, this.state, {
            referenceZoom: app && app.mapState ? app.mapState.compZoom : 4
          }));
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
