/**
 * OpenGeo — PathCanvasEditor
 *
 * Interactive 2D canvas map renderer and pointer controller for Ground Path Studio.
 * Supports:
 *   - Basemap tile rendering from active TileManager cache
 *   - Ghost reference routes/paths + Magnetic Snap (14px threshold)
 *   - Pen Draw (click to append), Edit Nodes (drag vertex, drag translucent + midpoint to insert, right-click to delete), Stop toggle, Pan
 *   - Draggable stop callout labels with live box styling
 *   - Live moving Vehicle preview with Look-Ahead smoothed heading & Side-Flip / Upright modes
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

  class PathCanvasEditor {
    constructor(modal) {
      this.modal = modal;
      this.canvas = null;
      this.pane = null;
      this._rafId = null;
      this._tileTimer = null;
      this._resizeObserver = null;
      this._cleanups = [];

      // Interaction state
      this._draggingNodeIdx = -1;
      this._draggingBezier = null; // { nodeIndex, side: 'in' | 'out' }
      this._draggingLabelIdx = -1;
      this._dragStartScreen = null;
      this._dragLabelInitOffset = null;
      this._isPanning = false;
      this._panMoved = false;
      this._panStart = { x: 0, y: 0, lat: 0, lng: 0 };
      this._hoverNodeIdx = -1;
      this._hoverMidIdx = -1;
      this._hoverBezier = null;
      this._activeSnapNode = null;

      // Hit caches populated each render
      this._screenNodes = [];
      this._bezierKnobs = [];
      this._midpointHandles = [];
      this._labelBoxes = [];
      this._ghostNodes = [];

      this.viewport = this._createViewport();
    }

    _createViewport() {
      const vp = {
        width: 560,
        height: 440,
        zoom: 5.0,
        centerLat: 36.2,
        centerLng: 1.5,
        tileSize: 256,
        pitch: 0,
        bearing: 0,
        mapState: {
          panelWidth: 560,
          panelHeight: 440,
          latitude: 36.2,
          longitude: 1.5,
          zoom: 5.0,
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
        screenToLatLng(sx, sy) {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
          const wx = c[0] + (sx - vp.width / 2) / scale;
          const wy = Math.max(0, Math.min(MAP_SIZE, c[1] + (sy - vp.height / 2) / scale));
          return worldToLatLng(wx, wy);
        },
        worldToScreen(wx, wy) {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
          let dx = wx - c[0];
          if (dx > 131072) dx -= MAP_SIZE;
          else if (dx < -131072) dx += MAP_SIZE;
          return {
            x: vp.width / 2 + dx * scale,
            y: vp.height / 2 + (wy - c[1]) * scale
          };
        },
        getCenterMercator() {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          return { x: c[0], y: c[1] };
        },
        getCenterWorld() {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          return { x: c[0], y: c[1] };
        },
        syncMapState() {
          vp.mapState.panelWidth = vp.width;
          vp.mapState.panelHeight = vp.height;
          vp.mapState.latitude = vp.centerLat;
          vp.mapState.longitude = vp.centerLng;
          vp.mapState.zoom = vp.zoom;
        }
      };
      return vp;
    }

    attach(paneEl, canvasEl) {
      this.pane = paneEl;
      this.canvas = canvasEl;
      if (!canvasEl) return;

      const listen = (el, ev, fn, opt) => {
        el.addEventListener(ev, fn, opt);
        this._cleanups.push(() => {
          try { el.removeEventListener(ev, fn, opt); } catch (_e) {}
        });
      };

      listen(canvasEl, 'mousedown', (e) => this._onMouseDown(e));
      listen(canvasEl, 'dblclick', (e) => this._onDoubleClick(e));
      listen(window, 'mousemove', (e) => this._onMouseMove(e));
      listen(window, 'mouseup', (e) => this._onMouseUp(e));
      listen(canvasEl, 'wheel', (e) => this._onWheel(e), { passive: false });
      listen(canvasEl, 'contextmenu', (e) => this._onContextMenu(e));

      if (typeof ResizeObserver !== 'undefined' && paneEl) {
        this._resizeObserver = new ResizeObserver(() => this.resize());
        this._resizeObserver.observe(paneEl);
      }
    }

    _syncCanvasDimensions() {
      if (!this.canvas) return false;
      const rect = this.canvas.getBoundingClientRect();
      const paneRect = this.pane ? this.pane.getBoundingClientRect() : rect;
      const w = Math.max(240, Math.round(rect.width || paneRect.width || this.viewport.width || 560));
      const h = Math.max(220, Math.round(rect.height || paneRect.height || this.viewport.height || 440));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      const changed = (
        this.viewport.width !== w ||
        this.viewport.height !== h ||
        this.canvas.width !== targetW ||
        this.canvas.height !== targetH
      );
      if (changed) {
        this.viewport.width = w;
        this.viewport.height = h;
        this.viewport.syncMapState();
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
      return changed;
    }

    resize() {
      if (!this.pane || !this.canvas) return;
      this._syncCanvasDimensions();
      this.scheduleRender();
    }

    fitToNodes(nodes) {
      const list = Array.isArray(nodes) ? nodes : [];
      if (!list.length) return;
      let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
      let minWrapLng = 360, maxWrapLng = 0;
      for (let i = 0; i < list.length; i++) {
        const lat = Number(list[i].lat);
        const lng = Number(list[i].lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        const wLng = lng < 0 ? lng + 360 : lng;
        if (wLng < minWrapLng) minWrapLng = wLng;
        if (wLng > maxWrapLng) maxWrapLng = wLng;
      }
      if (minLat > maxLat) return;
      const directSpan = maxLng - minLng;
      const wrapSpan = maxWrapLng - minWrapLng;
      const useWrap = wrapSpan < directSpan;
      const spanLng = useWrap ? wrapSpan : directSpan;
      let cLng = useWrap ? (minWrapLng + maxWrapLng) / 2 : (minLng + maxLng) / 2;
      if (cLng > 180) cLng -= 360;
      this.viewport.centerLat = (minLat + maxLat) / 2;
      this.viewport.centerLng = cLng;
      const pMin = toWorldXY(0, maxLat);
      const pMax = toWorldXY(0, minLat);
      const dx = Math.max(24, (spanLng / 360) * MAP_SIZE);
      const dy = Math.max(24, Math.abs(pMax[1] - pMin[1]));
      const padW = Math.max(120, this.viewport.width * 0.68);
      const padH = Math.max(120, this.viewport.height * 0.64);
      const scaleX = (padW * MAP_SIZE) / (dx * this.viewport.tileSize);
      const scaleY = (padH * MAP_SIZE) / (dy * this.viewport.tileSize);
      const z = Math.log2(Math.max(1, Math.min(scaleX, scaleY)));
      this.viewport.zoom = Math.max(1.2, Math.min(15.5, Number.isFinite(z) ? z : 4.5));
      this.viewport.syncMapState();
      this.scheduleRender();
      this.scheduleTileRequests();
    }

    zoomBy(delta) {
      this.viewport.zoom = Math.max(1.0, Math.min(17.0, this.viewport.zoom + delta));
      this.viewport.syncMapState();
      this.scheduleRender();
      this.scheduleTileRequests();
    }

    focusLatLng(lat, lng, minZoom) {
      this.viewport.centerLat = Math.max(-85, Math.min(85, Number(lat) || 0));
      this.viewport.centerLng = Number(lng) || 0;
      if (Number.isFinite(minZoom) && this.viewport.zoom < minZoom) {
        this.viewport.zoom = minZoom;
      }
      this.viewport.syncMapState();
      this.scheduleRender();
      this.scheduleTileRequests();
    }

    scheduleRender() {
      if (!this.modal.isOpen) return;
      if (this._rafId) return;
      this._rafId = requestAnimationFrame(() => {
        this._rafId = null;
        this.render();
      });
    }

    scheduleTileRequests() {
      if (!this.modal.isOpen) return;
      if (this._tileTimer) clearTimeout(this._tileTimer);
      this._tileTimer = setTimeout(() => {
        this._tileTimer = null;
        if (!this.modal.isOpen) return;
        const app = this.modal.app;
        const tm = app && app.tileManager;
        if (!tm || !tm.cache || !tm.downloader || typeof TileGrid === 'undefined' || typeof MemoryCache === 'undefined') return;
        const getTileUrls = (app && app.systemContext && app.systemContext.camera && app.systemContext.camera.getTileUrls)
          || (app && typeof app.getTileUrls === 'function' ? app.getTileUrls.bind(app) : null);
        if (!getTileUrls) return;

        const visible = TileGrid.getVisibleTiles(this.viewport);
        const maxReq = Math.min(visible.length, 16);
        for (let i = 0; i < maxReq; i++) {
          const t = visible[i];
          const cacheKey = MemoryCache.computeKey(t.x, t.y, t.z, tm.sourceSignature);
          if (tm.cache.get(cacheKey)) continue;
          const urls = getTileUrls(tm.source, t.x, t.y, t.z);
          if (urls && urls.length > 0) {
            tm.downloader.addTile(cacheKey, urls, i < 6 ? 0 : 1, {
              x: t.x, y: t.y, z: t.z, sourceSignature: tm.sourceSignature
            });
          }
        }
      }, 90);
    }

    _getPointerCoords(e) {
      if (!this.canvas) return { x: 0, y: 0 };
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
    }

    _findGhostSnap(sx, sy) {
      const scene = this.modal && this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;
      if (scene && typeof scene.findSnapNode === 'function') {
        return scene.findSnapNode(this._ghostNodes, { x: sx, y: sy }, 18);
      }
      if (!this.modal.showOtherRoutes || !this._ghostNodes.length) return null;
      let best = null;
      let bestDist = 18;
      for (let i = 0; i < this._ghostNodes.length; i++) {
        const g = this._ghostNodes[i];
        const d = Math.hypot(g.x - sx, g.y - sy);
        if (d < bestDist) {
          bestDist = d;
          best = g;
        }
      }
      return best;
    }

    fitProjectScene() {
      const scene = this.modal && this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;
      const b = scene && typeof scene.getSceneBounds === 'function' ? scene.getSceneBounds(null) : null;
      if (!b || !this.viewport) {
        if (this.modal && this.modal.state && Array.isArray(this.modal.state.nodes)) this.fitToNodes(this.modal.state.nodes);
        return;
      }
      const cLat = (b.minLat + b.maxLat) / 2;
      const cLng = (b.minLng + b.maxLng) / 2;
      const span = Math.max(0.12, b.maxLat - b.minLat, b.maxLng - b.minLng);
      this.viewport.centerLat = Math.max(-80, Math.min(80, cLat));
      this.viewport.centerLng = cLng;
      this.viewport.zoom = Math.max(1.2, Math.min(14, Math.log2(180 / span)));
      this.viewport.syncMapState();
      this.scheduleTileRequests();
      this.scheduleRender();
    }

    _hitTestNode(sx, sy) {
      const nodes = this.modal && this.modal.state && Array.isArray(this.modal.state.nodes)
        ? this.modal.state.nodes
        : [];
      let bestIdx = -1;
      let bestDist = 22;
      for (let i = 0; i < nodes.length; i++) {
        const pt = this.viewport.latLngToScreen(nodes[i].lat, nodes[i].lng);
        const d = Math.hypot(pt.x - sx, pt.y - sy);
        if (d <= bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    }

    _hitTestMidpoint(sx, sy) {
      let bestInsert = -1;
      let bestDist = 18;
      for (let i = 0; i < this._midpointHandles.length; i++) {
        const mh = this._midpointHandles[i];
        const d = Math.hypot(mh.x - sx, mh.y - sy);
        if (d <= bestDist) {
          bestDist = d;
          bestInsert = mh.insertAfterIndex;
        }
      }
      return bestInsert;
    }

    _findClosestSegment(sx, sy, maxDistPx = 18) {
      const nodes = this.modal && this.modal.state && Array.isArray(this.modal.state.nodes)
        ? this.modal.state.nodes
        : [];
      if (nodes.length < 2) return -1;
      let bestIdx = -1;
      let bestDist = maxDistPx;
      for (let i = 0; i < nodes.length - 1; i++) {
        const a = this.viewport.latLngToScreen(nodes[i].lat, nodes[i].lng);
        const b = this.viewport.latLngToScreen(nodes[i + 1].lat, nodes[i + 1].lng);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len2 = dx * dx + dy * dy;
        let t = 0;
        if (len2 > 1e-6) t = Math.max(0, Math.min(1, ((sx - a.x) * dx + (sy - a.y) * dy) / len2));
        const px = a.x + t * dx;
        const py = a.y + t * dy;
        const d = Math.hypot(sx - px, sy - py);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    }

    _hitTestBezierHandle(sx, sy) {
      if (!this.modal.showBezierHandles || !this._bezierKnobs.length) return null;
      let best = null;
      let bestDist = 16;
      for (let i = this._bezierKnobs.length - 1; i >= 0; i--) {
        const k = this._bezierKnobs[i];
        const d = Math.hypot(k.x - sx, k.y - sy);
        if (d <= bestDist) {
          bestDist = d;
          best = k;
        }
      }
      return best;
    }

    _applyBezierDrag(pt, breakSymmetry, snapAngle) {
      const drag = this._draggingBezier;
      if (!drag) return;
      const nodes = this.modal.state.nodes;
      const node = nodes[drag.nodeIndex];
      if (!node) return;

      const anchor = this.viewport.latLngToScreen(node.lat, node.lng);
      const scale = (this.viewport.tileSize * Math.pow(2, this.viewport.zoom)) / MAP_SIZE;
      if (scale <= 1e-9) return;

      let sdx = pt.x - anchor.x;
      let sdy = pt.y - anchor.y;
      const sLen = Math.hypot(sdx, sdy);
      if (snapAngle && sLen > 1) {
        const step = Math.PI / 12; // 15 deg snap
        const snapped = Math.round(Math.atan2(sdy, sdx) / step) * step;
        sdx = Math.cos(snapped) * sLen;
        sdy = Math.sin(snapped) * sLen;
      }

      const wdx = Math.round((sdx / scale) * 100) / 100;
      const wdy = Math.round((sdy / scale) * 100) / 100;
      const isFirst = drag.nodeIndex === 0;
      const isLast = drag.nodeIndex === nodes.length - 1;

      // Materialize existing resolved handles on first pull so opposite handle stays stable
      const geom = this.modal.getCurrentGeometry();
      const resolved = geom && geom.handles && geom.handles[drag.nodeIndex];
      if (!node.inHandle && resolved) node.inHandle = resolved.inHandle.slice();
      if (!node.outHandle && resolved) node.outHandle = resolved.outHandle.slice();

      if (drag.side === 'in') {
        node.inHandle = [wdx, wdy];
        if (!isLast && !breakSymmetry && node.handleMode !== 'broken') {
          const oppLen = node.outHandle ? Math.hypot(node.outHandle[0], node.outHandle[1]) : 0;
          const myLen = Math.hypot(wdx, wdy);
          if (myLen > 1e-4) {
            const targetLen = oppLen > 1e-4 ? oppLen : myLen;
            node.outHandle = [
              Math.round((-wdx / myLen) * targetLen * 100) / 100,
              Math.round((-wdy / myLen) * targetLen * 100) / 100
            ];
          }
          node.handleMode = 'smooth';
        } else if (breakSymmetry) {
          node.handleMode = 'broken';
        }
      } else {
        node.outHandle = [wdx, wdy];
        if (!isFirst && !breakSymmetry && node.handleMode !== 'broken') {
          const oppLen = node.inHandle ? Math.hypot(node.inHandle[0], node.inHandle[1]) : 0;
          const myLen = Math.hypot(wdx, wdy);
          if (myLen > 1e-4) {
            const targetLen = oppLen > 1e-4 ? oppLen : myLen;
            node.inHandle = [
              Math.round((-wdx / myLen) * targetLen * 100) / 100,
              Math.round((-wdy / myLen) * targetLen * 100) / 100
            ];
          }
          node.handleMode = 'smooth';
        } else if (breakSymmetry) {
          node.handleMode = 'broken';
        }
      }

      if (!breakSymmetry && (isFirst || isLast)) {
        node.handleMode = 'smooth';
      }

      this.modal.onNodesMutated({ skipUndo: true, skipListRebuild: true });
    }

    _onDoubleClick(e) {
      if (!this.modal.isOpen) return;
      const pt = this._getPointerCoords(e);
      if (e && e.altKey) {
        const scene = this.modal && this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;
        const ws = this.modal && this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.workspace;
        const hit = scene && ws && Array.isArray(this._sceneHitTargets) ? scene.hitTestFeature(this._sceneHitTargets, pt, 16) : null;
        if (hit && hit.featureId) { e.preventDefault(); ws.jumpToFeature(hit.featureId); return; }
      }
      if (this.modal.toolMode === 'pan') return;
      e.preventDefault();

      // 1. Double-click a Bezier knob -> retract that handle to sharp [0, 0]
      const bezHit = this._hitTestBezierHandle(pt.x, pt.y);
      if (bezHit) {
        const node = this.modal.state.nodes[bezHit.nodeIndex];
        if (node) {
          this.modal.pushUndoSnapshot();
          if (bezHit.side === 'in') node.inHandle = [0, 0];
          else node.outHandle = [0, 0];
          node.handleMode = 'broken';
          this.modal.onNodesMutated({ skipUndo: true });
        }
        return;
      }

      // 2. Double-click an anchor node -> toggle Smooth Bezier <-> Sharp Corner
      const nodeIdx = this._hitTestNode(pt.x, pt.y);
      if (nodeIdx >= 0) {
        if (typeof this.modal.toggleNodeBezierMode === 'function') {
          this.modal.toggleNodeBezierMode(nodeIdx);
        }
        return;
      }

      // 3. Double-click along a road segment -> insert new smooth node via De Casteljau split
      const segIdx = this._findClosestSegment(pt.x, pt.y, 26);
      if (segIdx >= 0 && typeof this.modal.splitSegmentAtMidpoint === 'function') {
        const ll = this.viewport.screenToLatLng(pt.x, pt.y);
        this.modal.insertNodeAfter(segIdx, ll.lat, ll.lng, false);
      } else {
        const ll = this.viewport.screenToLatLng(pt.x, pt.y);
        this.modal.appendNode(ll.lat, ll.lng, '', false);
      }
    }

    _hitTestLabel(sx, sy) {
      for (let i = this._labelBoxes.length - 1; i >= 0; i--) {
        const lb = this._labelBoxes[i];
        if (sx >= lb.x - 4 && sx <= lb.x + lb.w + 4 && sy >= lb.y - 4 && sy <= lb.y + lb.h + 4) {
          return lb.nodeIndex;
        }
      }
      return -1;
    }

    _updateCursor(pt) {
      if (!this.canvas) return;
      if (this._draggingBezier || this._draggingNodeIdx >= 0 || this._draggingLabelIdx >= 0 || this._isPanning) {
        this.canvas.style.cursor = 'grabbing';
        return;
      }
      const mode = this.modal.toolMode;
      if (mode === 'pan') {
        this.canvas.style.cursor = 'grab';
        return;
      }
      if (this._hoverBezier) {
        this.canvas.style.cursor = 'crosshair';
        return;
      }
      if (this._hoverNodeIdx >= 0) {
        this.canvas.style.cursor = mode === 'stop' ? 'pointer' : 'move';
        return;
      }
      if (this._hoverMidIdx >= 0) {
        this.canvas.style.cursor = 'copy';
        return;
      }
      if (pt && mode !== 'draw' && this._hitTestLabel(pt.x, pt.y) >= 0) {
        this.canvas.style.cursor = 'grab';
        return;
      }
      this.canvas.style.cursor = mode === 'draw' ? 'crosshair' : 'default';
    }

    _onMouseDown(e) {
      if (!this.modal.isOpen) return;
      if (e.button === 2) return; // handled by contextmenu
      e.preventDefault();
      const pt = this._getPointerCoords(e);
      const mode = this.modal.toolMode;

      // Middle click or pan mode always pans
      if (e.button === 1 || mode === 'pan') {
        this._startPan(e);
        this._updateCursor(pt);
        return;
      }

      // 0. Bezier tangent handle knob hit (HIGHEST priority so handles are effortless to sculpt!)
      if (mode === 'edit' || mode === 'draw') {
        const bezHit = this._hitTestBezierHandle(pt.x, pt.y);
        if (bezHit) {
          this.modal.pushUndoSnapshot();
          this._draggingBezier = { nodeIndex: bezHit.nodeIndex, side: bezHit.side };
          this.modal.selectNode(bezHit.nodeIndex);
          this._updateCursor(pt);
          return;
        }
      }

      // 1. Existing vertex hit (effortlessly draggable in Edit & Draw modes)
      const nodeIdx = this._hitTestNode(pt.x, pt.y);
      if (nodeIdx >= 0) {
        if (mode === 'stop') {
          this.modal.toggleStopAt(nodeIdx);
          return;
        }
        this.modal.pushUndoSnapshot();
        this._draggingNodeIdx = nodeIdx;
        this._dragStartScreen = pt;
        this.modal.selectNode(nodeIdx);
        this._updateCursor(pt);
        return;
      }

      // 2. Label drag check
      const labelNodeIdx = this._hitTestLabel(pt.x, pt.y);
      if (labelNodeIdx >= 0 && mode !== 'draw') {
        const node = this.modal.state.nodes[labelNodeIdx];
        if (node) {
          this.modal.pushUndoSnapshot();
          this._draggingLabelIdx = labelNodeIdx;
          this._dragStartScreen = pt;
          this._dragLabelInitOffset = {
            x: Number(node.labelOffsetX) || 0,
            y: Number(node.labelOffsetY) || 0
          };
          this.modal.selectNode(labelNodeIdx);
          this._updateCursor(pt);
          return;
        }
      }

      // 3. Midpoint '+' handle hit -> De Casteljau curve-preserving split & immediate drag!
      if (mode === 'edit' || mode === 'draw') {
        const insertAfter = this._hitTestMidpoint(pt.x, pt.y);
        if (insertAfter >= 0) {
          const newIdx = typeof this.modal.splitSegmentAtMidpoint === 'function'
            ? this.modal.splitSegmentAtMidpoint(insertAfter)
            : this.modal.insertNodeAfter(insertAfter, this.viewport.screenToLatLng(pt.x, pt.y).lat, this.viewport.screenToLatLng(pt.x, pt.y).lng, false);
          if (newIdx >= 0) {
            this._draggingNodeIdx = newIdx;
            this._dragStartScreen = pt;
            this._updateCursor(pt);
          }
          return;
        }
      }

      // 4. Draw mode: click empty map -> append new point (or start pan if dragged)
      if (mode === 'draw') {
        this._startPan(e);
        this._panMoved = false;
        this._pendingDrawClick = pt;
        return;
      }

      // 5. Default fallback: pan map
      this._startPan(e);
      this._updateCursor(pt);
    }

    _startPan(e) {
      this._isPanning = true;
      this._panMoved = false;
      this._panStart = {
        x: e.clientX,
        y: e.clientY,
        lat: this.viewport.centerLat,
        lng: this.viewport.centerLng
      };
      if (this.canvas) this.canvas.classList.add('mode-dragging');
    }

    _onMouseMove(e) {
      if (!this.modal.isOpen) return;
      const pt = this._getPointerCoords(e);

      if (this._draggingBezier) {
        this._applyBezierDrag(pt, Boolean(e.altKey), Boolean(e.shiftKey));
        return;
      }

      if (this._draggingLabelIdx >= 0) {
        const node = this.modal.state.nodes[this._draggingLabelIdx];
        if (node) {
          node.labelOffsetX = Math.round(this._dragLabelInitOffset.x + (pt.x - this._dragStartScreen.x));
          node.labelOffsetY = Math.round(this._dragLabelInitOffset.y + (pt.y - this._dragStartScreen.y));
          this.scheduleRender();
        }
        return;
      }

      if (this._draggingNodeIdx >= 0) {
        const node = this.modal.state.nodes[this._draggingNodeIdx];
        if (node) {
          const snap = this._findGhostSnap(pt.x, pt.y);
          this._activeSnapNode = snap;
          if (snap) {
            node.lat = snap.lat;
            node.lng = snap.lng;
          } else {
            const ll = this.viewport.screenToLatLng(pt.x, pt.y);
            node.lat = Number(ll.lat.toFixed(5));
            node.lng = Number(ll.lng.toFixed(5));
          }
          // Skip sidebar DOM rebuild during high-frequency drag for silky 60fps interaction
          this.modal.onNodesMutated({ skipUndo: true, skipListRebuild: true });
        }
        return;
      }

      if (this._isPanning) {
        const dx = e.clientX - this._panStart.x;
        const dy = e.clientY - this._panStart.y;
        if (Math.hypot(dx, dy) > 4) this._panMoved = true;
        if (this._panMoved) {
          const c0 = toWorldXY(this._panStart.lng, this._panStart.lat);
          const scale = (this.viewport.tileSize * Math.pow(2, this.viewport.zoom)) / MAP_SIZE;
          const wx = c0[0] - dx / scale;
          const wy = Math.max(0, Math.min(MAP_SIZE, c0[1] - dy / scale));
          const ll = worldToLatLng(wx, wy);
          this.viewport.centerLat = ll.lat;
          this.viewport.centerLng = ll.lng;
          this.viewport.syncMapState();
          this.scheduleRender();
          this.scheduleTileRequests();
        }
        return;
      }

      // Hover state update + dynamic cursor feedback (only when pointer is inside canvas)
      const rect = this.canvas ? this.canvas.getBoundingClientRect() : null;
      const inside = rect && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
      const prevNode = this._hoverNodeIdx;
      const prevMid = this._hoverMidIdx;
      const prevBezKey = this._hoverBezier ? `${this._hoverBezier.nodeIndex}:${this._hoverBezier.side}` : '';
      if (inside) {
        this._hoverBezier = (this.modal.toolMode === 'edit' || this.modal.toolMode === 'draw')
          ? this._hitTestBezierHandle(pt.x, pt.y)
          : null;
        this._hoverNodeIdx = this._hoverBezier ? -1 : this._hitTestNode(pt.x, pt.y);
        this._hoverMidIdx = (this._hoverBezier || this._hoverNodeIdx >= 0) ? -1 : this._hitTestMidpoint(pt.x, pt.y);
        this._activeSnapNode = this.modal.toolMode === 'draw' ? this._findGhostSnap(pt.x, pt.y) : null;
        this._updateCursor(pt);
      } else {
        this._hoverBezier = null;
        this._hoverNodeIdx = -1;
        this._hoverMidIdx = -1;
        this._activeSnapNode = null;
      }
      const nextBezKey = this._hoverBezier ? `${this._hoverBezier.nodeIndex}:${this._hoverBezier.side}` : '';
      if (prevNode !== this._hoverNodeIdx || prevMid !== this._hoverMidIdx || prevBezKey !== nextBezKey || this._activeSnapNode) {
        this.scheduleRender();
      }
    }

    _onMouseUp(e) {
      if (!this.modal.isOpen) return;
      if (this._draggingBezier) {
        this._draggingBezier = null;
        this._updateCursor(e ? this._getPointerCoords(e) : null);
        this.modal.onNodesMutated({ skipUndo: true });
        return;
      }

      if (this._draggingLabelIdx >= 0) {
        this._draggingLabelIdx = -1;
        this._updateCursor(e ? this._getPointerCoords(e) : null);
        this.modal.onNodesMutated({ skipUndo: true });
        return;
      }
      if (this._draggingNodeIdx >= 0) {
        this._draggingNodeIdx = -1;
        this._activeSnapNode = null;
        this._updateCursor(e ? this._getPointerCoords(e) : null);
        this.modal.onNodesMutated({ skipUndo: true });
        return;
      }
      if (this._isPanning) {
        this._isPanning = false;
        if (this.canvas) this.canvas.classList.remove('mode-dragging');
        if (!this._panMoved && this._pendingDrawClick && this.modal.toolMode === 'draw') {
          const pt = this._pendingDrawClick;
          const snap = this._findGhostSnap(pt.x, pt.y);
          const ll = snap ? { lat: snap.lat, lng: snap.lng } : this.viewport.screenToLatLng(pt.x, pt.y);
          this.modal.appendNode(ll.lat, ll.lng, snap ? (snap.name || snap.label || '') : '');
        }
        this._pendingDrawClick = null;
        this._updateCursor(e ? this._getPointerCoords(e) : null);
      }
    }

    _onContextMenu(e) {
      if (!this.modal.isOpen) return;
      e.preventDefault();
      const pt = this._getPointerCoords(e);
      const nodeIdx = this._hitTestNode(pt.x, pt.y);
      if (nodeIdx >= 0 && this.modal.state.nodes.length > 2) {
        this.modal.deleteNodeAt(nodeIdx);
      }
    }

    _onWheel(e) {
      if (!this.modal.isOpen) return;
      e.preventDefault();
      const pt = this._getPointerCoords(e);
      const before = this.viewport.screenToLatLng(pt.x, pt.y);
      const delta = e.deltaY < 0 ? 0.55 : -0.55;
      this.viewport.zoom = Math.max(1.0, Math.min(17.0, this.viewport.zoom + delta));
      this.viewport.syncMapState();
      const after = this.viewport.screenToLatLng(pt.x, pt.y);
      this.viewport.centerLat = Math.max(-85, Math.min(85, this.viewport.centerLat + (before.lat - after.lat)));
      this.viewport.centerLng += (before.lng - after.lng);
      this.viewport.syncMapState();
      this.scheduleRender();
      this.scheduleTileRequests();
    }

    // Canvas rendering methods live in PathCanvasRenderer.js (mixed onto prototype below)

    dispose() {
      if (this._rafId) cancelAnimationFrame(this._rafId);
      if (this._tileTimer) clearTimeout(this._tileTimer);
      if (this._resizeObserver) {
        try { this._resizeObserver.disconnect(); } catch (_e) {}
      }
      while (this._cleanups.length) {
        const fn = this._cleanups.pop();
        try { fn(); } catch (_e) {}
      }
    }
  }

  if (typeof PathCanvasRenderer !== 'undefined') {
    Object.assign(PathCanvasEditor.prototype, PathCanvasRenderer);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PathCanvasEditor;
  }
  if (typeof window !== 'undefined') {
    window.PathCanvasEditor = PathCanvasEditor;
  }
})();
