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
      const pal = this.app && this.app.systemContext && this.app.systemContext.palette;
      const t = pal && typeof pal.getTokens === 'function' ? pal.getTokens() : {};
      const dna = pal && typeof pal.getStyleDna === 'function' ? pal.getStyleDna() : {};
      const cLat = Number.isFinite(centerLat) ? centerLat : 36.2;
      const cLng = Number.isFinite(centerLng) ? centerLng : 1.5;
      const d = Number.isFinite(spanDeg) ? Math.max(0.02, Math.min(8, spanDeg)) : 1.4;
      return {
        name: 'Road Route',
        nodes: [
          { id: 'n-1', lat: Number((cLat + d * 0.25).toFixed(5)), lng: Number((cLng - d * 0.7).toFixed(5)), name: 'Start', pointType: 'stop', isStop: true, pauseSec: 0, color: t.origin || '#10b981', discStyle: 'circle', discSize: 18, showDisc: true, showLabel: true, labelOffsetX: 0, labelOffsetY: 0 },
          { id: 'n-2', lat: Number((cLat - d * 0.1).toFixed(5)), lng: Number(cLng.toFixed(5)), name: 'Checkpoint', pointType: 'stop', isStop: true, pauseSec: 0.6, color: t.waypoint || '#38bdf8', discStyle: 'square', discSize: 16, showDisc: true, showLabel: true, labelOffsetX: 0, labelOffsetY: 0 },
          { id: 'n-3', lat: Number((cLat - d * 0.25).toFixed(5)), lng: Number((cLng + d * 0.7).toFixed(5)), name: 'Destination', pointType: 'stop', isStop: true, pauseSec: 0, color: t.destination || t.secondary || '#f59e0b', discStyle: 'location', discSize: 20, showDisc: true, showLabel: true, labelOffsetX: 0, labelOffsetY: 0 }
        ],
        smoothing: 35,
        routingProfile: 'driving',
        guideLineEnabled: true,
        color: t.secondary || '#f59e0b',
        strokeWidth: Number.isFinite(dna.routeStrokeWidth) ? dna.routeStrokeWidth : 6,
        lineStyle: 'double-road', strokeCap: 'round', strokeJoin: 'round',
        casingEnabled: dna.casingEnabled !== undefined ? Boolean(dna.casingEnabled) : true,
        glowEnabled: Boolean(dna.glowEnabled),
        gradientStroke: false,
        vehicleStyle: 'car',
        vehicleSize: 26,
        vehicleColor: t.actor || '#ffffff',
        plateBg: t.plateBg || '#0b0f17',
        plateText: t.plateText || '#ffffff',
        orientationMode: 'top-down',
        vehicleAngleOffset: 0,
        turnSmoothing: 60,
        labelStyle: dna.labelStyle || 'pill',
        labelRounded: dna.labelCornerRadius !== undefined ? dna.labelCornerRadius > 0 : true,
        labelCornerRadius: Number.isFinite(dna.labelCornerRadius) ? dna.labelCornerRadius : 10,
        labelPaddingX: 14,
        labelPaddingY: 7,
        labelBgOpacity: Number.isFinite(dna.labelBgOpacity) ? dna.labelBgOpacity : 88,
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
          this._scheduleLivePatch();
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

    // DOM caching, event wiring, tool modes, presets, playback & sync live in PathStudioDomBinder.js
    // Search dropdown, Comp Paths Manager drawer & stagger/camera actions live in PathManagerView.js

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
      const lp = this.app && this.app.systemContext && this.app.systemContext.livePatch;
      if (lp && this.editingFeatureId) lp.cancel(`path:${this.editingFeatureId}`);
      if (this._searchDebounceTimer) {
        clearTimeout(this._searchDebounceTimer);
        this._searchDebounceTimer = null;
      }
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

    _getPalTok() {
      const p = this.app && this.app.systemContext && this.app.systemContext.palette;
      return p && typeof p.getTokens === 'function' ? p.getTokens() : {};
    }

    appendNode(lat, lng, label, forceStop) {
      this.pushUndoSnapshot();
      const nodes = this.state.nodes;
      const t = this._getPalTok();
      const idx = nodes.length;
      nodes.push({
        id: `n-${Date.now().toString(36)}-${idx}`,
        lat: Number(Number(lat).toFixed(5)),
        lng: Number(Number(lng).toFixed(5)),
        name: label || `Stop ${idx}`,
        isStop: forceStop !== undefined ? Boolean(forceStop) : (idx <= 1 || Boolean(label)),
        pauseSec: 0,
        color: t.destination || '#f59e0b',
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
      const t = this._getPalTok();
      const idx = Math.max(0, Math.min(this.state.nodes.length - 1, afterIdx)) + 1;
      this.state.nodes.splice(idx, 0, {
        id: `n-${Date.now().toString(36)}-${idx}`,
        lat: Number(Number(lat).toFixed(5)),
        lng: Number(Number(lng).toFixed(5)),
        name: isStop ? `Stop ${idx}` : '',
        isStop: Boolean(isStop),
        pauseSec: isStop ? 0.5 : 0,
        color: t.waypoint || '#38bdf8',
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
      const t = this._getPalTok();
      this.state.nodes.splice(idx, 0, {
        id: `n-${Date.now().toString(36)}-${idx}`,
        lat: split.lat,
        lng: split.lng,
        name: '',
        isStop: false,
        pauseSec: 0,
        color: t.waypoint || '#38bdf8',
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
      const t = this._getPalTok();
      if (nextType === 'via') {
        n.isStop = false;
        n.pauseSec = 0;
      } else if (nextType === 'pass') {
        n.isStop = true;
        n.pauseSec = 0;
        if (!n.name) n.name = `Waypoint ${idx}`;
        if (!n.color) n.color = t.waypoint || '#38bdf8';
        if (!n.discStyle) n.discStyle = 'circle';
      } else {
        n.isStop = true;
        if (!n.pauseSec || Number(n.pauseSec) <= 0) n.pauseSec = 0.8;
        if (!n.name) n.name = `Stop ${idx}`;
        if (!n.color) n.color = t.waypoint || t.primary || '#38bdf8';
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
      const t = this._getPalTok();
      const orig = t.origin || '#10b981';
      const dest = t.destination || '#f59e0b';
      ns[0].isStop = true;
      if (!ns[0].color || ns[0].color === '#f59e0b' || ns[0].color === dest) ns[0].color = orig;
      if (ns.length > 1) {
        const last = ns[ns.length - 1];
        last.isStop = true;
        if (!last.color || last.color === '#10b981' || last.color === orig) last.color = dest;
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
      if (!opts.skipListRebuild && typeof this._scheduleLivePatch === 'function') this._scheduleLivePatch({ debounceMs: 220 });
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
        maxVertices: 3500
      });
      return this._cachedGeometry;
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
      if (this._snapAbortController) {
        try { this._snapAbortController.abort(); } catch (_abErr) {}
      }
      const abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      this._snapAbortController = abortCtrl;
      const targetFid = this.editingFeatureId || null;
      if (btn) {
        btn.disabled = true;
        btn.classList.add('is-loading');
      }
      try {
        const res = await svc.snapPathToRoads(this.state.nodes, {
          profile: this.state.routingProfile || 'driving',
          signal: abortCtrl ? abortCtrl.signal : undefined
        });
        if (!this.isOpen || (this.editingFeatureId || null) !== targetFid || (abortCtrl && abortCtrl.signal.aborted)) {
          return;
        }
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
      if (Number(file.size) > 10 * 1024 * 1024) {
        this._toast('Path file exceeds the 10 MB safety limit.', 'error');
        return;
      }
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

    // ------------------------------------------------------------------
    // Smart Submit (Live Patch vs Full Rebuild)
    // ------------------------------------------------------------------
    _extractStops(nodes) {
      if (!Array.isArray(nodes)) return [];
      return nodes.filter((n, i) => i === 0 || i === nodes.length - 1 || Boolean(n && n.isStop));
    }

    _computePathPatchDiff(a, b) {
      if (!a || !b) return {};
      const sameHandle = (h1, h2) => (!h1 && !h2) || (Boolean(h1 && h2) && Math.abs((Number(h1[0]) || 0) - (Number(h2[0]) || 0)) < 1e-3 && Math.abs((Number(h1[1]) || 0) - (Number(h2[1]) || 0)) < 1e-3);
      let geometryChanged = Math.abs((Number(a.smoothing) || 0) - (Number(b.smoothing) || 0)) >= 1e-4 || !Array.isArray(a.nodes) || !Array.isArray(b.nodes) || a.nodes.length !== b.nodes.length;
      if (!geometryChanged) {
        for (let i = 0; i < a.nodes.length; i++) {
          const n1 = a.nodes[i], n2 = b.nodes[i];
          if (Math.abs((Number(n1.lat) || 0) - (Number(n2.lat) || 0)) > 1e-5 || Math.abs((Number(n1.lng) || 0) - (Number(n2.lng) || 0)) > 1e-5 ||
            String(n1.handleMode || 'auto') !== String(n2.handleMode || 'auto') || !sameHandle(n1.inHandle, n2.inHandle) || !sameHandle(n1.outHandle, n2.outHandle) ||
            Number(n1.labelOffsetX || 0) !== Number(n2.labelOffsetX || 0) || Number(n1.labelOffsetY || 0) !== Number(n2.labelOffsetY || 0)) { geometryChanged = true; break; }
        }
      }
      const sa = this._extractStops(a.nodes), sb = this._extractStops(b.nodes);
      const discStyleChangedFlags = sb.map((st, i) => Boolean(sa[i] && String(sa[i].discStyle || '') !== String(st.discStyle || '')));
      const pauseChanged = sa.length === sb.length && sb.some((st, i) => Math.abs((Number(sa[i].pauseSec) || 0) - (Number(st.pauseSec) || 0)) > 1e-4);
      const timingChanged = geometryChanged || pauseChanged || Boolean(a.animateReveal) !== Boolean(b.animateReveal) ||
        Boolean(a.animateStops) !== Boolean(b.animateStops) || Boolean(a.dwellAtStops) !== Boolean(b.dwellAtStops) ||
        Math.abs((Number(a.revealDuration) || 0) - (Number(b.revealDuration) || 0)) > 1e-4 ||
        String(a.easing || '') !== String(b.easing || '') || String(a.trailMode || '') !== String(b.trailMode || '');
      return {
        geometryChanged, timingChanged, discStyleChangedFlags,
        vehicleStyleChanged: String(a.vehicleStyle || 'none') !== String(b.vehicleStyle || 'none'),
        orientationModeChanged: String(a.orientationMode || 'top-down') !== String(b.orientationMode || 'top-down')
      };
    }

    _canLivePatch(existingItem) {
      if (!existingItem || !existingItem.hostPresent || !this._loadedEditSnapshot) return false;
      const a = this._loadedEditSnapshot, b = this.state;
      const stopsA = this._extractStops(a.nodes), stopsB = this._extractStops(b.nodes);
      if (stopsA.length !== stopsB.length) return false;
      for (let i = 0; i < stopsA.length; i++) {
        if (stopsA[i].showDisc === false && stopsB[i].showDisc !== false) return false;
        if (stopsA[i].showLabel === false && stopsB[i].showLabel !== false) return false;
      }
      if ((String(a.labelStyle || 'pill') === 'plain') !== (String(b.labelStyle || 'pill') === 'plain')) return false;
      const hasVehicleLayer = this._loadedHasVehicleLayer !== undefined ? this._loadedHasVehicleLayer : (String(a.vehicleStyle || 'none') !== 'none');
      if (!hasVehicleLayer && (String(b.vehicleStyle || 'none') !== 'none')) return false;
      const needsTracker = (s) => Boolean(s.trackPathNull !== false || (s.vehicleStyle && s.vehicleStyle !== 'none') || s.showDistanceCounter);
      const hasTrackerLayer = this._loadedHasTrackerLayer !== undefined ? this._loadedHasTrackerLayer : needsTracker(a);
      if (needsTracker(b) && !hasTrackerLayer) return false;
      return true;
    }

    _scheduleLivePatch(opts = {}) {
      const app = this.app, fid = this.editingFeatureId;
      const lp = app && app.systemContext && app.systemContext.livePatch, fm = app && app.featureManager;
      if (!fid || !this.isOpen || !lp || !lp.isEnabled() || !app.activeCompId || !fm || typeof fm.patchPathLive !== 'function' || typeof GeoPathMath === 'undefined') return;
      const canPatch = this._canLivePatch(this._findPathFeature(fid));
      if (lp.setRebuildNeeded) lp.setRebuildNeeded(`path:${fid}`, !canPatch);
      if (!canPatch) return;
      lp.schedule(`path:${fid}`, async () => {
        if (this.editingFeatureId !== fid || !this._canLivePatch(this._findPathFeature(fid))) return false;
        const refZoom = (app.mapState && Number.isFinite(app.mapState.compZoom)) ? app.mapState.compZoom : 5;
        const payload = GeoPathMath.buildPathPayload(Object.assign({}, this.state, { featureId: fid, referenceZoom: refZoom }));
        const diffOpts = this._computePathPatchDiff(this._loadedEditSnapshot, this.state);
        const ok = await fm.patchPathLive(fid, payload, diffOpts);
        if (ok) {
          if (this._loadedHasVehicleLayer === undefined) this._loadedHasVehicleLayer = String(this._loadedEditSnapshot.vehicleStyle || 'none') !== 'none';
          if (this._loadedHasTrackerLayer === undefined) this._loadedHasTrackerLayer = Boolean(this._loadedEditSnapshot.trackPathNull !== false || (this._loadedEditSnapshot.vehicleStyle && this._loadedEditSnapshot.vehicleStyle !== 'none') || this._loadedEditSnapshot.showDistanceCounter);
          this._loadedEditSnapshot = JSON.parse(JSON.stringify(this.state));
          if (lp.setRebuildNeeded) lp.setRebuildNeeded(`path:${fid}`, false);
        }
        return ok;
      }, opts);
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
      const lp = this.app && this.app.systemContext && this.app.systemContext.livePatch;
      if (lp && this.editingFeatureId) lp.cancel(`path:${this.editingFeatureId}`);
      const isLivePatch = Boolean(existing && this._canLivePatch(existing) && fm && typeof fm.patchPathLive === 'function');
      const busy = !isLivePatch && this.app && this.app.systemContext && this.app.systemContext.busy;
      const busyOpts = {
        title: isLivePatch ? 'Updating Ground Path in AE…' : 'Applying Ground Path in After Effects…',
        detail: `${payload.displayName || 'Ground Path'} • ${this.state.nodes.length} points`
      };
      const execSubmit = async () => {
        if (isLivePatch) {
          const diffOpts = this._computePathPatchDiff(this._loadedEditSnapshot, this.state);
          if (await fm.patchPathLive(featureId, payload, diffOpts)) {
            if (lp && lp.setRebuildNeeded) lp.setRebuildNeeded(`path:${featureId}`, false);
            refreshAfterApply(); this._toast('Applied Ground Path changes live in AE!', 'success'); return;
          }
        }
        if (fm && typeof fm.drawPayloadInAE === 'function' && this.app && this.app.activeCompId) {
          await fm.drawPayloadInAE(payload, 'path');
          if (lp && lp.setRebuildNeeded) lp.setRebuildNeeded(`path:${featureId}`, false);
          this._toast(`Applied "${payload.displayName}" in AE!`, 'success');
        } else if (fm && typeof fm.registerPreview === 'function') {
          await fm.registerPreview(payload, 'path');
          this._toast(`Applied "${payload.displayName}" to map preview.`, 'info');
        }
        refreshAfterApply();
      };
      try {
        await (busy ? busy.run(busyOpts, execSubmit) : execSubmit());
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
      this.close();
      this._stopPreviewPlayback();
      if (typeof this._disposeManagerView === 'function') this._disposeManagerView();
      if (this._searchDebounceTimer) { clearTimeout(this._searchDebounceTimer); this._searchDebounceTimer = null; }
      for (const k of ['_tileBusUnsub', '_registryUnsub', '_scenePrefsUnsub']) {
        if (this[k]) { try { this[k](); } catch (_e) {} this[k] = null; }
      }
      if (this.stopListView && typeof this.stopListView.dispose === 'function') this.stopListView.dispose();
      if (this.canvasEditor) this.canvasEditor.dispose();
      while (this._domCleanups.length) { try { this._domCleanups.pop()(); } catch (_e) {} }
      this._bound = false;
    }
  }

  if (typeof PathStudioDomBinder !== 'undefined') Object.assign(PathStudioModal.prototype, PathStudioDomBinder);
  if (typeof PathManagerView !== 'undefined') Object.assign(PathStudioModal.prototype, PathManagerView);

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PathStudioModal;
  }
  if (typeof window !== 'undefined') {
    window.PathStudioModal = PathStudioModal;
  }
})();
