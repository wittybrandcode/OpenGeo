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
      const pal = this.app && this.app.systemContext && this.app.systemContext.palette;
      const t = pal && typeof pal.getTokens === 'function' ? pal.getTokens() : {};
      const dna = pal && typeof pal.getStyleDna === 'function' ? pal.getStyleDna() : {};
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
        color: t.secondary || '#f59e0b',
        strokeWidth: Number.isFinite(dna.routeStrokeWidth) ? dna.routeStrokeWidth : 4.5,
        lineStyle: 'solid', strokeCap: 'round', strokeJoin: 'round',
        gradientStroke: true,
        casingEnabled: Boolean(dna.casingEnabled),
        glowEnabled: dna.glowEnabled !== undefined ? Boolean(dna.glowEnabled) : true,
        headStyle: 'arrow',
        headSize: 22,
        showDistanceCounter: true,
        distanceUnit: 'km',
        labelStyle: dna.labelStyle || 'pill',
        labelRounded: dna.labelCornerRadius !== undefined ? dna.labelCornerRadius > 0 : true,
        labelCornerRadius: Number.isFinite(dna.labelCornerRadius) ? dna.labelCornerRadius : 16,
        labelPaddingX: 14,
        labelPaddingY: 8,
        labelBgOpacity: Number.isFinite(dna.labelBgOpacity) ? dna.labelBgOpacity : 86,
        labelAutoOrient: true,
        labelRotation: 0,
        actorColor: t.actor || t.secondary || '#f59e0b',
        rimStrokeColor: t.stroke || '#ffffff',
        plateBg: t.plateBg || '#0b0f17',
        plateText: t.plateText || '#ffffff',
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
        startDiscColor: t.origin || '#10b981',
        showStartLabel: true,
        startLabelPosition: 'auto',
        startLabelOffsetX: 0,
        startLabelOffsetY: 0,
        showEndDisc: true,
        endDiscStyle: 'pulse',
        endDiscSize: 18,
        endDiscColor: t.destination || t.secondary || '#f59e0b',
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
            this._scheduleLivePatch();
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
            if (typeof this._scheduleLivePatch === 'function') this._scheduleLivePatch({ debounceMs: 80 });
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

      this._listen(canvas, 'dblclick', (e) => {
        if (!e || !e.altKey) return;
        const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
        const ws = this.app && this.app.systemContext && this.app.systemContext.workspace;
        if (!scene || !ws || !Array.isArray(this._sceneHitTargets)) return;
        const hit = scene.hitTestFeature(this._sceneHitTargets, getLocalPoint(e), 16);
        if (hit && hit.featureId) {
          e.preventDefault();
          ws.jumpToFeature(hit.featureId);
        }
      });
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
      this._syncSceneRefsBadge();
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
            this._syncSceneRefsBadge();
            this._scheduleMapRender();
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
      if (options && options.preserveCamera && options.camera && Number.isFinite(Number(options.camera.centerLat))) {
        this.applyCamera(options.camera);
      } else {
        this._fitEndpoints();
      }
      if (this.app && this.app.systemContext && this.app.systemContext.palette && !this._editingFeatureId) {
        const pt = this.app.systemContext.palette.getTokens();
        if (pt) {
          this.state.color = pt.secondary || this.state.color;
          this.state.startDiscColor = pt.origin || this.state.startDiscColor;
          this.state.endDiscColor = pt.destination || pt.secondary || this.state.endDiscColor;
          this.state.plateBg = pt.plateBg || this.state.plateBg;
          this.state.plateText = pt.plateText || this.state.plateText;
          if (typeof this._syncDomFromState === 'function') this._syncDomFromState();
        }
      }
      const ws = this.app && this.app.systemContext && this.app.systemContext.workspace;
      if (ws && typeof ws.refreshTabStrips === 'function') ws.refreshTabStrips();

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
      const a = this._loadedEditSnapshot, b = this.state;
      const needsTracker = (s) => Boolean(s.trackPathNull || (s.headStyle && s.headStyle !== 'none') || s.showDistanceCounter);
      if ((String(a.arcMode || '') === 'arch3d') !== (String(b.arcMode || '') === 'arch3d')) return false;
      if ((String(a.labelStyle || 'plain') === 'plain') !== (String(b.labelStyle || 'plain') === 'plain')) return false;
      if (needsTracker(b) && !needsTracker(a)) return false;
      if ((!a.showStartDisc && b.showStartDisc) || (!a.showEndDisc && b.showEndDisc)) return false;
      if ((!a.showStartLabel && b.showStartLabel) || (!a.showEndLabel && b.showEndLabel)) return false;
      return true;
    }

    getCamera() {
      const vp = this._modalViewport;
      if (!vp || !Number.isFinite(Number(vp.centerLat))) return null;
      return { centerLat: Number(vp.centerLat), centerLng: Number(vp.centerLng), zoom: Number(vp.zoom) || 4 };
    }

    applyCamera(cam) {
      if (!cam || !this._modalViewport || !Number.isFinite(Number(cam.centerLat)) || !Number.isFinite(Number(cam.centerLng))) return;
      this._modalViewport.centerLat = Math.max(-85, Math.min(85, Number(cam.centerLat)));
      this._modalViewport.centerLng = Number(cam.centerLng);
      if (Number.isFinite(Number(cam.zoom))) {
        this._modalViewport.zoom = Math.max(1.0, Math.min(18, Number(cam.zoom)));
      }
      this._scheduleTileRequests();
      this._scheduleMapRender();
    }

    _syncSceneRefsBadge() {
      const btn = this._elements && this._elements.toggleGhostsBtn;
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (!btn || !scene) return;
      const prefs = scene.getPrefs();
      const summary = scene.getSummary(this._editingFeatureId);
      btn.classList.toggle('active-ghosts', prefs.enabled !== false);
      const lbl = btn.querySelector('span');
      if (lbl) lbl.textContent = summary.total > 0 ? `Scene (${summary.total})` : 'Scene';
    }

    close() {
      const lp = this.app && this.app.systemContext && this.app.systemContext.livePatch;
      if (lp && this._editingFeatureId) lp.cancel(`route:${this._editingFeatureId}`);
      if (this._searchDebounceTimer) {
        clearTimeout(this._searchDebounceTimer);
        this._searchDebounceTimer = null;
      }
      this.isOpen = false;
      this._stopPreviewPlayback();
      this._draggingEndpoint = null;
      this._isPanning = false;
      this._closeSearchResults();
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (scene && typeof scene.closePopover === 'function') scene.closePopover();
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
      this._scheduleLivePatch();
    }

    _scheduleLivePatch(opts = {}) {
      const app = this.app, fid = this._editingFeatureId, lp = app && app.systemContext && app.systemContext.livePatch;
      if (!fid || !this.isOpen || !lp || !lp.isEnabled() || !app.activeCompId) return;
      if (this._fanTargets.length > 0 || this._waypoints.length > 0) { if (lp.setRebuildNeeded) lp.setRebuildNeeded(`route:${fid}`, true); return; }
      const canPatch = this._canLivePatchExistingRoute(this._findRouteFeature(fid));
      if (lp.setRebuildNeeded) lp.setRebuildNeeded(`route:${fid}`, !canPatch);
      if (!canPatch || !app.featureManager || typeof app.featureManager.patchRouteLive !== 'function') return;
      lp.schedule(`route:${fid}`, async () => {
        if (this._editingFeatureId !== fid || !this._canLivePatchExistingRoute(this._findRouteFeature(fid))) return false;
        const baseOpts = Object.assign({}, this.state, { referenceZoom: app && app.mapState ? app.mapState.compZoom : 4 });
        const diffOpts = typeof this._computeRoutePatchDiff === 'function' ? this._computeRoutePatchDiff(this._loadedEditSnapshot, this.state) : {};
        const ok = await app.featureManager.patchRouteLive(fid, baseOpts, diffOpts);
        if (ok) { this._loadedEditSnapshot = JSON.parse(JSON.stringify(this.state)); if (lp.setRebuildNeeded) lp.setRebuildNeeded(`route:${fid}`, false); }
        return ok;
      }, opts);
    }

    /**
     * Multi-Stop Waypoint & Hub-and-Spoke Fan helpers (B1 / B2).
     */
    _resolveQuickPlaceName(lat, lng, fallback) {
      try {
        const searchCtx = this.app && this.app.systemContext && this.app.systemContext.search;
        if (searchCtx && typeof searchCtx.findNearestCity === 'function') {
          const city = searchCtx.findNearestCity(lat, lng, 1.2);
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
      if (!this._draggingEndpoint) this._scheduleLivePatch({ debounceMs: 220 });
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
      if (!this._draggingEndpoint) this._scheduleLivePatch({ debounceMs: 220 });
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
      if (!this._draggingEndpoint) this._scheduleLivePatch({ debounceMs: 220 });
    }

    _trySuggestLocationName(role, lat, lng) {
      const searchCtx = this.app && this.app.systemContext && this.app.systemContext.search;
      if (!searchCtx) return;
      try {
        if (typeof searchCtx.findNearestCity === 'function') {
          const city = searchCtx.findNearestCity(lat, lng, 1.2);
          if (city && city.name) {
            this._applySuggestedName(role, city.name);
            return;
          }
        }
        if (typeof searchCtx.resolveOfflineCountry === 'function') {
          const c = searchCtx.resolveOfflineCountry(lat, lng);
          const cName = typeof c === 'string' ? c : (c && (c.name || c.NAME));
          if (cName) {
            this._applySuggestedName(role, cName);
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
      this._scheduleLivePatch({ immediate: true });
    }

    async _handleSubmit() {
      const app = this.app;
      if (typeof GeoRouteMath === 'undefined' || typeof GeoRouteMath.buildRoutePayload !== 'function') {
        if (typeof globalEventBus !== 'undefined') globalEventBus.emit('toast:show', { message: 'GeoRouteMath engine unavailable.', type: 'error' });
        return;
      }
      if (this._submitting) return;
      this._submitting = true;
      const btn = this._elements && this._elements.createBtn;
      const btnLbl = btn ? (btn.querySelector('span') || btn) : null;
      const prevBtnText = btnLbl ? btnLbl.textContent : '';
      if (btn) btn.disabled = true;
      if (btnLbl) btnLbl.textContent = 'Applying...';
      this._readStateFromDom();
      const palT = app && app.systemContext && app.systemContext.palette && typeof app.systemContext.palette.getTokens === 'function' ? app.systemContext.palette.getTokens() : {};
      const baseOpts = Object.assign({ plateBg: palT.plateBg, plateText: palT.plateText, actorColor: palT.actor, rimStrokeColor: palT.stroke }, this.state, { referenceZoom: app && app.mapState ? app.mapState.compZoom : 4 });
      const refreshAfterApply = () => {
        this._syncSwitcherUI();
        this._renderManagerList();
        this._syncSceneRefsBadge();
        this._updateMetricsAndFooter();
        const ws = app && app.systemContext && app.systemContext.workspace;
        if (ws && typeof ws.refreshTabStrips === 'function') ws.refreshTabStrips();
        this._scheduleMapRender();
      };
      const lp = app && app.systemContext && app.systemContext.livePatch;
      if (lp && this._editingFeatureId) lp.cancel(`route:${this._editingFeatureId}`);
      const existingNow = this._editingFeatureId ? this._findRouteFeature(this._editingFeatureId) : null;
      const willLivePatch = this._fanTargets.length === 0 && this._waypoints.length === 0 &&
        Boolean(this._editingFeatureId && this._canLivePatchExistingRoute(existingNow) && app && app.featureManager && typeof app.featureManager.patchRouteLive === 'function');
      const busy = !willLivePatch && app && app.systemContext && app.systemContext.busy;
      const busyOpts = this._fanTargets.length > 0
        ? { title: 'Applying Hub & Spoke Fan in AE…', detail: `${this._fanTargets.length} routes from ${this.state.startName || 'Origin'}` }
        : (this._waypoints.length > 0
          ? { title: 'Applying Multi-Stop Route in AE…', detail: `${this._waypoints.length + 1} legs • ${this.state.name || 'Route'}` }
          : { title: this._editingFeatureId ? 'Updating Route Arc in AE…' : 'Applying Route Arc in After Effects…', detail: this.state.name || `${this.state.startName || 'Origin'} → ${this.state.endName || 'Destination'}` });
      const execSubmit = async () => {
        if (this._fanTargets.length > 0 && typeof GeoRouteMath.buildHubFanPayloads === 'function') {
          const payloads = GeoRouteMath.buildHubFanPayloads(baseOpts, this._fanTargets);
          if (app && app.featureManager && typeof app.featureManager.drawBatchRoutes === 'function') await app.featureManager.drawBatchRoutes(payloads, 0.25);
          this._fanTargets = [];
          this._renderExtraNodesUI();
          refreshAfterApply();
          if (typeof globalEventBus !== 'undefined') globalEventBus.emit('toast:show', { message: `Applied Hub & Spoke Fan (${payloads.length} arcs)!`, type: 'success' });
          return;
        }
        if (this._waypoints.length > 0 && typeof GeoRouteMath.buildMultiStopPayloads === 'function') {
          const payloads = GeoRouteMath.buildMultiStopPayloads(baseOpts, this._waypoints);
          if (app && app.featureManager && typeof app.featureManager.drawBatchRoutes === 'function') await app.featureManager.drawBatchRoutes(payloads, 0.15);
          this._waypoints = [];
          this._renderExtraNodesUI();
          refreshAfterApply();
          if (typeof globalEventBus !== 'undefined') globalEventBus.emit('toast:show', { message: `Applied Multi-Stop Journey (${payloads.length} legs)!`, type: 'success' });
          return;
        }
        const payload = GeoRouteMath.buildRoutePayload(Object.assign({}, baseOpts, { featureId: this._editingFeatureId || undefined }));
        const isEdit = Boolean(this._editingFeatureId);
        const existingItem = isEdit ? this._findRouteFeature(this._editingFeatureId) : null;
        const useLivePatch = isEdit && this._canLivePatchExistingRoute(existingItem) && app && app.featureManager && typeof app.featureManager.patchRouteLive === 'function';
        if (useLivePatch) {
          const diffOpts = typeof this._computeRoutePatchDiff === 'function' ? this._computeRoutePatchDiff(this._loadedEditSnapshot, this.state) : {};
          await app.featureManager.patchRouteLive(this._editingFeatureId, baseOpts, diffOpts);
          if (typeof globalEventBus !== 'undefined') globalEventBus.emit('toast:show', { message: `Applied "${payload.displayName}" live in AE!`, type: 'success' });
        } else if (app && app.activeCompId && app.featureManager) {
          await app.featureManager.drawPayloadInAE(payload, 'route');
          if (typeof globalEventBus !== 'undefined') globalEventBus.emit('toast:show', { message: `Applied "${payload.displayName}" in AE!`, type: 'success' });
        } else if (app && app.featureManager) {
          await app.featureManager.registerPreview(payload, 'route');
          if (typeof globalEventBus !== 'undefined') globalEventBus.emit('toast:show', { message: `Applied "${payload.displayName}" to map preview.`, type: 'info' });
        }
        this._editingFeatureId = payload.featureId;
        this._loadedEditSnapshot = JSON.parse(JSON.stringify(this.state));
        if (lp && lp.setRebuildNeeded) lp.setRebuildNeeded(`route:${payload.featureId}`, false);
        refreshAfterApply();
      };
      try {
        await (busy ? busy.run(busyOpts, execSubmit) : execSubmit());
      } catch (err) {
        if (typeof globalEventBus !== 'undefined') globalEventBus.emit('toast:show', { message: 'Route apply failed: ' + err.message, type: 'error' });
      } finally {
        this._submitting = false;
        if (btn) btn.disabled = false;
        if (btnLbl) btnLbl.textContent = this._editingFeatureId ? 'Apply Route Arc' : (prevBtnText || 'Apply Route Arc');
      }
    }

    dispose() {
      this.close();
      if (typeof this._disposeManagerView === 'function') this._disposeManagerView();
      if (this._searchDebounceTimer) { clearTimeout(this._searchDebounceTimer); this._searchDebounceTimer = null; }
      for (const k of ['_tileBusUnsub', '_registryUnsub', '_scenePrefsUnsub']) {
        if (this[k]) { try { this[k](); } catch (_e) {} this[k] = null; }
      }
      if (this._resizeObserver) { try { this._resizeObserver.disconnect(); } catch (_e) {} this._resizeObserver = null; }
      while (this._domCleanups.length) { try { this._domCleanups.pop()(); } catch (_e) {} }
      this._bound = false;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = RouteArcModal;
  }
  if (typeof window !== 'undefined') {
    window.RouteArcModal = RouteArcModal;
  }

  if (typeof RouteDomBinder !== 'undefined') Object.assign(RouteArcModal.prototype, RouteDomBinder);
  if (typeof RouteManagerView !== 'undefined') Object.assign(RouteArcModal.prototype, RouteManagerView);
  if (typeof RouteCanvasRenderer !== 'undefined') Object.assign(RouteArcModal.prototype, RouteCanvasRenderer);
})();

