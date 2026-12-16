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

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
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
      for (let i = 0; i < list.length; i++) {
        const lat = Number(list[i].lat);
        const lng = Number(list[i].lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
      }
      if (minLat > maxLat) return;
      this.viewport.centerLat = (minLat + maxLat) / 2;
      this.viewport.centerLng = (minLng + maxLng) / 2;
      const pMin = toWorldXY(minLng, maxLat);
      const pMax = toWorldXY(maxLng, minLat);
      const dx = Math.max(24, Math.abs(pMax[0] - pMin[0]));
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
      if (!b || !this.viewport) { this.fitPath(); return; }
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
      if (this._draggingBezier) {
        this._applyBezierDrag(pt, Boolean(e.altKey), Boolean(e.shiftKey));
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

    render() {
      const canvas = this.canvas;
      if (!canvas) return;
      this._syncCanvasDimensions();
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const vp = this.viewport;
      const w = vp.width;
      const h = vp.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.fillStyle = '#0a1019';
      ctx.fillRect(0, 0, w, h);

      // Subtle engineering grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 48; x < w; x += 48) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 48; y < h; y += 48) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();

      // Basemap tiles
      this._drawTiles(ctx);

      // Ghost reference routes & paths
      this._drawGhostReferences(ctx);

      // Main ground path geometry
      const state = this.modal.state;
      const geometry = this.modal.getCurrentGeometry();
      this._screenNodes = [];
      this._bezierKnobs = [];
      this._midpointHandles = [];
      this._labelBoxes = [];

      if (geometry && geometry.ring && geometry.ring.length >= 2) {
        this._drawPathAndVehicle(ctx, state, geometry);
      }

      // Interactive control nodes, Bezier handles & midpoint '+' handles
      this._drawControlNodes(ctx, state, geometry);

      // Snap crosshair / universal scene snap indicator
      if (this._activeSnapNode) {
        const scene = this.modal && this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;
        if (scene && typeof scene.renderSnapIndicator === 'function') {
          scene.renderSnapIndicator(ctx, this._activeSnapNode);
        } else {
          ctx.save();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(this._activeSnapNode.x, this._activeSnapNode.y, 11, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    _drawTiles(ctx) {
      const app = this.modal.app;
      const tm = app && app.tileManager;
      if (!tm || !tm.cache || typeof TileGrid === 'undefined' || typeof MemoryCache === 'undefined') return;
      const visible = TileGrid.getVisibleTiles(this.viewport);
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
            } catch (_e) {}
            break;
          }
        }
      }
      ctx.restore();
    }

    _drawGhostReferences(ctx) {
      this._ghostNodes = [];
      this._sceneHitTargets = [];
      const scene = this.modal && this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;
      if (scene && typeof scene.renderBackdrop === 'function' && this.viewport) {
        const res = scene.renderBackdrop(ctx, this.viewport, { excludeFeatureId: this.modal.editingFeatureId });
        this._ghostNodes = (res && res.snapNodes) || [];
        this._sceneHitTargets = (res && res.hitTargets) || [];
        return;
      }
      if (!this.modal.showOtherRoutes) return;
      const fm = this.modal.app && this.modal.app.featureManager;
      const features = (fm && fm.registry && typeof fm.registry.list === 'function')
        ? fm.registry.list()
        : (fm && typeof fm.getFeatures === 'function' ? fm.getFeatures() : []);
      const editingId = this.modal.editingFeatureId;

      ctx.save();
      for (let i = 0; i < features.length; i++) {
        const f = features[i];
        if (!f || f.id === editingId || f.visible === false) continue;
        if (f.type !== 'route' && f.type !== 'path') continue;
        const payload = f.previewPayload;
        if (!payload) continue;

        const firstLayer = Array.isArray(payload.layers) ? payload.layers[0] : null;
        const firstFeat = firstLayer && Array.isArray(firstLayer.features) ? firstLayer.features[0] : null;
        const rings = (firstFeat && Array.isArray(firstFeat.rings)) ? firstFeat.rings : (Array.isArray(payload.rings) ? payload.rings : []);
        if (rings.length && rings[0].length >= 2) {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          for (let k = 0; k < rings[0].length; k++) {
            const sp = this.viewport.worldToScreen(rings[0][k][0], rings[0][k][1]);
            if (k === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Collect ghost snap points (endpoints/stops)
        const addGhost = (lat, lng, label) => {
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
          const sp = this.viewport.latLngToScreen(lat, lng);
          this._ghostNodes.push({ x: sp.x, y: sp.y, lat, lng, label: label || '' });
          ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
          ctx.fill();
        };
        if (payload.routeState) {
          addGhost(payload.routeState.startLat, payload.routeState.startLng, payload.routeState.startName);
          addGhost(payload.routeState.endLat, payload.routeState.endLng, payload.routeState.endName);
        } else if (payload.pathState && Array.isArray(payload.pathState.nodes)) {
          const ns = payload.pathState.nodes;
          for (let j = 0; j < ns.length; j++) {
            if (j === 0 || j === ns.length - 1 || ns[j].isStop) {
              addGhost(ns[j].lat, ns[j].lng, ns[j].name);
            }
          }
        }
      }
      ctx.restore();
    }

    _drawPathAndVehicle(ctx, state, geometry) {
      const ring = geometry.ring;
      const screenPts = new Array(ring.length);
      for (let i = 0; i < ring.length; i++) {
        screenPts[i] = this.viewport.worldToScreen(ring[i][0], ring[i][1]);
      }

      const progress = Math.max(0, Math.min(1, Number(this.modal.previewProgress)));
      const strokeW = Math.max(1.5, Number(state.strokeWidth) || 6);

      // 1. Optional faint Base Guide across entire path
      if (state.guideLineEnabled) {
        ctx.save();
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
        ctx.lineWidth = Math.max(2, strokeW * 0.72);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < screenPts.length; i++) {
          if (i === 0) ctx.moveTo(screenPts[i].x, screenPts[i].y);
          else ctx.lineTo(screenPts[i].x, screenPts[i].y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Compute visible prefix of path up to progress
      const totalArc = geometry.totalArc || 1;
      const targetArc = totalArc * progress;
      const visPts = [];
      if (progress > 0.001) {
        visPts.push(screenPts[0]);
        for (let i = 1; i < screenPts.length; i++) {
          const prevArc = geometry.cumArc[i - 1];
          const curArc = geometry.cumArc[i];
          if (curArc <= targetArc) {
            visPts.push(screenPts[i]);
          } else {
            const seg = Math.max(1e-6, curArc - prevArc);
            const f = Math.max(0, Math.min(1, (targetArc - prevArc) / seg));
            visPts.push({
              x: screenPts[i - 1].x + (screenPts[i].x - screenPts[i - 1].x) * f,
              y: screenPts[i - 1].y + (screenPts[i].y - screenPts[i - 1].y) * f
            });
            break;
          }
        }
      }

      const traceVis = () => {
        ctx.beginPath();
        for (let i = 0; i < visPts.length; i++) {
          if (i === 0) ctx.moveTo(visPts[i].x, visPts[i].y);
          else ctx.lineTo(visPts[i].x, visPts[i].y);
        }
      };

      if (visPts.length >= 2) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Casing or double-road outer asphalt border
        if (state.casingEnabled || state.lineStyle === 'double-road') {
          traceVis();
          ctx.strokeStyle = state.lineStyle === 'double-road' ? '#1e293b' : '#0f172a';
          ctx.lineWidth = strokeW + 4.5;
          ctx.stroke();
        }

        // Glow
        if (state.glowEnabled) {
          ctx.shadowColor = state.color || '#f59e0b';
          ctx.shadowBlur = 12;
        }

        // Main stroke (solid / gradient / dashed / dotted / double-road fill)
        let strokeStyle = state.color || '#f59e0b';
        if (state.gradientStroke && visPts.length >= 2) {
          const p0 = visPts[0];
          const p1 = visPts[visPts.length - 1];
          const grad = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
          const firstStop = geometry.stops[0];
          const lastStop = geometry.stops[geometry.stops.length - 1];
          grad.addColorStop(0, (firstStop && firstStop.color) || '#10b981');
          grad.addColorStop(1, (lastStop && lastStop.color) || state.color || '#f59e0b');
          strokeStyle = grad;
        }
        traceVis();
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = strokeW;
        if (state.lineStyle === 'dashed') ctx.setLineDash([12, 8]);
        else if (state.lineStyle === 'dotted') ctx.setLineDash([2, 8]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.shadowBlur = 0;

        // Center white dashed road divider for double-road
        if (state.lineStyle === 'double-road') {
          traceVis();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
          ctx.lineWidth = Math.max(1.2, strokeW * 0.24);
          ctx.setLineDash([8, 8]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      // Draw Stop callout labels (only when reached if animateStops, or always when editing)
      for (let i = 0; i < geometry.stops.length; i++) {
        const st = geometry.stops[i];
        const wx = Number.isFinite(st.worldX) ? st.worldX : (Array.isArray(st.point) ? st.point[0] : NaN);
        const wy = Number.isFinite(st.worldY) ? st.worldY : (Array.isArray(st.point) ? st.point[1] : NaN);
        if (!Number.isFinite(wx) || !Number.isFinite(wy)) continue;
        const sp = this.viewport.worldToScreen(wx, wy);
        const reached = !state.animateStops || progress >= Math.max(0, st.pct - 0.015);
        this._drawStopLabel(ctx, state, st, sp, reached);
      }

      // Draw Moving Vehicle at progress with Look-Ahead smoothed tangent
      if (state.vehicleStyle && state.vehicleStyle !== 'none' && typeof GeoPathMath !== 'undefined') {
        const sample = GeoPathMath.sampleRingAtProgress(ring, geometry.cumArc, progress, state.turnSmoothing);
        const sp = this.viewport.worldToScreen(sample.x, sample.y);
        const pAhead = this.viewport.worldToScreen(sample.x + Math.cos(sample.angleRad) * 10, sample.y + Math.sin(sample.angleRad) * 10);
        const screenAngle = Math.atan2(pAhead.y - sp.y, pAhead.x - sp.x);
        this._drawVehicleIcon(ctx, sp.x, sp.y, screenAngle, state);
      }
    }

    _drawStopLabel(ctx, state, stop, sp, reached) {
      if (!stop.showLabel || !stop.name) return;
      const text = String(stop.name);
      ctx.save();
      ctx.globalAlpha = reached ? 1 : 0.35;
      ctx.font = '600 11px Inter, "Segoe UI", sans-serif';
      const tw = ctx.measureText(text).width;
      const padX = Math.max(4, Math.min(24, Number(state.labelPaddingX) || 12)) * 0.7;
      const padY = Math.max(2, Math.min(16, Number(state.labelPaddingY) || 6)) * 0.65;
      const bw = tw + padX * 2;
      const bh = 14 + padY * 2;
      const ox = Number(stop.labelOffsetX) || 0;
      const baseLift = stop.discStyle === 'location' ? -44 : -30;
      const oy = (Number(stop.labelOffsetY) || 0) + baseLift;
      const bx = sp.x + ox - bw / 2;
      const by = sp.y + oy - bh / 2;

      this._labelBoxes.push({ nodeIndex: stop.nodeIndex, x: bx, y: by, w: bw, h: bh });

      const style = state.labelStyle || 'pill';
      if (style !== 'plain') {
        const alpha = Math.max(0, Math.min(1, (Number(state.labelBgOpacity) || 88) / 100));
        const radius = state.labelRounded === false ? 0 : Math.max(0, Math.min(20, Number(state.labelCornerRadius) || 10));
        drawRoundedRectPath(ctx, bx, by, bw, bh, style === 'tag' ? Math.min(radius, 4) : radius);
        ctx.fillStyle = `rgba(15, 23, 42, ${alpha})`;
        ctx.fill();
        ctx.strokeStyle = stop.color || '#38bdf8';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
      ctx.restore();
    }

    _drawVehicleIcon(ctx, x, y, screenAngleRad, state) {
      const style = state.vehicleStyle || 'car';
      const sz = Math.max(10, Math.min(48, Number(state.vehicleSize) || 26));
      const mode = state.orientationMode || 'top-down';
      const extraRad = ((Number(state.vehicleAngleOffset) || 0) * Math.PI) / 180;

      ctx.save();
      ctx.translate(x, y);
      if (mode === 'top-down') {
        ctx.rotate(screenAngleRad + extraRad);
      } else if (mode === 'side-flip') {
        const flip = Math.cos(screenAngleRad) < 0 ? -1 : 1;
        ctx.scale(flip, 1);
        ctx.rotate(extraRad);
      } else {
        ctx.rotate(extraRad);
      }

      const color = state.vehicleColor || '#ffffff';
      const half = sz * 0.5;
      ctx.fillStyle = color;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.8;

      if (style === 'car' || style === 'bus' || style === 'truck' || style === 'train') {
        const rw = style === 'car' ? sz * 1.15 : sz * 1.5;
        const rh = sz * 0.58;
        drawRoundedRectPath(ctx, -rw / 2, -rh / 2, rw, rh, style === 'car' ? 5 : 3);
        ctx.fill();
        ctx.stroke();
        // Windshield toward +X (nose)
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(rw * 0.08, -rh * 0.34, rw * 0.24, rh * 0.68);
        // Headlights
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(rw * 0.44, -rh * 0.36, 2.5, rh * 0.22);
        ctx.fillRect(rw * 0.44, rh * 0.14, 2.5, rh * 0.22);
      } else if (style === 'ship') {
        ctx.beginPath();
        ctx.moveTo(half * 1.2, 0);
        ctx.lineTo(half * 0.3, -half * 0.52);
        ctx.lineTo(-half, -half * 0.42);
        ctx.lineTo(-half, half * 0.42);
        ctx.lineTo(half * 0.3, half * 0.52);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (style === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(half * 1.15, 0);
        ctx.lineTo(-half * 0.8, -half * 0.72);
        ctx.lineTo(-half * 0.35, 0);
        ctx.lineTo(-half * 0.8, half * 0.72);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (style === 'pin') {
        ctx.beginPath();
        ctx.arc(0, -half * 0.3, half * 0.48, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-half * 0.26, 0);
        ctx.lineTo(0, half * 0.65);
        ctx.lineTo(half * 0.26, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, half * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawControlNodes(ctx, state, geometry) {
      const nodes = Array.isArray(state.nodes) ? state.nodes : [];
      for (let i = 0; i < nodes.length; i++) {
        const sp = this.viewport.latLngToScreen(nodes[i].lat, nodes[i].lng);
        this._screenNodes.push(sp);
      }

      // Draw crisp '+' midpoint handles right ON the Cubic Bezier curve (geometry.segmentMidpoints)
      if (nodes.length >= 2 && nodes.length <= 40 && (this.modal.toolMode === 'edit' || this.modal.toolMode === 'draw')) {
        const segMids = geometry && Array.isArray(geometry.segmentMidpoints) ? geometry.segmentMidpoints : null;
        for (let i = 0; i < nodes.length - 1; i++) {
          const a = this._screenNodes[i];
          const b = this._screenNodes[i + 1];
          if (Math.hypot(b.x - a.x, b.y - a.y) < 38) continue;
          const midPt = (segMids && segMids[i])
            ? this.viewport.worldToScreen(segMids[i][0], segMids[i][1])
            : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const mx = midPt.x;
          const my = midPt.y;
          this._midpointHandles.push({ insertAfterIndex: i, x: mx, y: my });
          const hovered = this._hoverMidIdx === i;
          ctx.save();
          if (hovered) {
            ctx.beginPath();
            ctx.arc(mx, my, 13, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
            ctx.fill();
          }
          ctx.fillStyle = hovered ? '#0ea5e9' : 'rgba(15, 23, 42, 0.88)';
          ctx.strokeStyle = hovered ? '#ffffff' : '#7dd3fc';
          ctx.lineWidth = hovered ? 2 : 1.5;
          ctx.beginPath();
          ctx.arc(mx, my, hovered ? 9 : 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(mx - 3.5, my); ctx.lineTo(mx + 3.5, my);
          ctx.moveTo(mx, my - 3.5); ctx.lineTo(mx, my + 3.5);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Draw interactive Cubic Bezier tangent handles (stems + diamond knobs)
      if (this.modal.showBezierHandles && nodes.length >= 2 && nodes.length <= 40 && (this.modal.toolMode === 'edit' || this.modal.toolMode === 'draw')) {
        const resolvedHandles = geometry && Array.isArray(geometry.handles) ? geometry.handles : null;
        if (resolvedHandles) {
          const scale = (this.viewport.tileSize * Math.pow(2, this.viewport.zoom)) / MAP_SIZE;
          const sel = this.modal.selectedNodeIndex;
          const hov = this._hoverNodeIdx;
          const dragNode = this._draggingBezier ? this._draggingBezier.nodeIndex : -1;
          const showAllFaint = nodes.length <= 14;

          for (let i = 0; i < nodes.length; i++) {
            const hInfo = resolvedHandles[i];
            if (!hInfo) continue;
            const sp = this._screenNodes[i];
            const isPrimary = (i === sel || i === hov || i === dragNode);
            const isBroken = nodes[i].handleMode === 'broken';
            const showIn = i > 0 && (isPrimary || i === sel + 1 || showAllFaint);
            const showOut = i < nodes.length - 1 && (isPrimary || i === sel - 1 || showAllFaint);

            const drawOneHandle = (side, vec, emphasize) => {
              if (!vec) return;
              const vLenPx = Math.hypot(vec[0] * scale, vec[1] * scale);
              if (vLenPx < 2) return;
              const kx = sp.x + vec[0] * scale;
              const ky = sp.y + vec[1] * scale;
              this._bezierKnobs.push({
                nodeIndex: i,
                side,
                x: kx,
                y: ky,
                anchorX: sp.x,
                anchorY: sp.y,
                broken: isBroken
              });

              const isKnobDrag = this._draggingBezier && this._draggingBezier.nodeIndex === i && this._draggingBezier.side === side;
              const isKnobHover = this._hoverBezier && this._hoverBezier.nodeIndex === i && this._hoverBezier.side === side;
              const active = emphasize || isKnobDrag || isKnobHover;
              const accent = isBroken ? '#fbbf24' : '#38bdf8';

              ctx.save();
              ctx.globalAlpha = active ? 0.96 : 0.45;
              // Tangent arm stem
              ctx.strokeStyle = accent;
              ctx.lineWidth = (isKnobDrag || isKnobHover) ? 2.2 : 1.5;
              ctx.beginPath();
              ctx.moveTo(sp.x, sp.y);
              ctx.lineTo(kx, ky);
              ctx.stroke();

              // Hover/drag halo
              if (isKnobDrag || isKnobHover) {
                ctx.beginPath();
                ctx.arc(kx, ky, 11, 0, Math.PI * 2);
                ctx.fillStyle = isBroken ? 'rgba(251, 191, 36, 0.28)' : 'rgba(56, 189, 248, 0.28)';
                ctx.fill();
              }

              // Crisp Bezier handle knob (circle with bright core, Illustrator/AE style)
              const kr = (isKnobDrag || isKnobHover) ? 6.5 : (active ? 5.2 : 4.2);
              ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
              ctx.shadowBlur = 4;
              ctx.fillStyle = (isKnobDrag || isKnobHover) ? accent : '#ffffff';
              ctx.strokeStyle = (isKnobDrag || isKnobHover) ? '#ffffff' : accent;
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(kx, ky, kr, 0, Math.PI * 2);
              ctx.fill();
              ctx.shadowBlur = 0;
              ctx.stroke();
              ctx.restore();
            };

            if (showIn) drawOneHandle('in', hInfo.inHandle, isPrimary || i === sel + 1);
            if (showOut) drawOneHandle('out', hInfo.outHandle, isPrimary || i === sel - 1);
          }
        }
      }

      // Draw vertices (always show endpoints, pass/stop markers in their exact chosen shape; show via handles cleanly)
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const sp = this._screenNodes[i];
        const isFirst = i === 0;
        const isLast = i === nodes.length - 1;
        const isStop = isFirst || isLast || n.isStop;
        const isSelected = i === this.modal.selectedNodeIndex;
        const isHover = i === this._hoverNodeIdx;
        const isDragging = i === this._draggingNodeIdx;
        if (!isStop && nodes.length > 80 && !isSelected && !isHover && !isDragging) continue;

        const sizeScale = Math.max(0.65, Math.min(1.6, (Number(n.discSize) || 18) / 18));
        const baseR = isStop
          ? (isDragging || isHover || isSelected ? 11 : 9.2) * sizeScale
          : (isDragging || isHover || isSelected ? 8.5 : 7);
        const fillCol = isStop
          ? (n.color || (isFirst ? '#10b981' : (isLast ? '#f59e0b' : '#38bdf8')))
          : '#f8fafc';
        const strokeCol = isStop
          ? ((isSelected || isHover || isDragging) ? '#ffffff' : '#0f172a')
          : ((isSelected || isHover || isDragging) ? '#38bdf8' : '#0284c7');
        const shape = isStop ? String(n.discStyle || (isLast ? 'location' : 'circle')).toLowerCase() : 'via';

        ctx.save();
        if (isHover || isSelected || isDragging) {
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, Math.max(12, baseR + 5), 0, Math.PI * 2);
          ctx.fillStyle = isDragging
            ? 'rgba(56, 189, 248, 0.4)'
            : (isHover ? 'rgba(56, 189, 248, 0.28)' : 'rgba(255, 255, 255, 0.2)');
          ctx.fill();
        }

        // If user hid the marker icon on a stop, still draw a faint small anchor dot in editor so it remains draggable
        if (isStop && n.showDisc === false) {
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = fillCol;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          continue;
        }

        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 5;
        ctx.fillStyle = fillCol;
        ctx.strokeStyle = isStop ? '#ffffff' : strokeCol;
        ctx.lineWidth = (isSelected || isHover || isDragging) ? 2.6 : 2.0;

        if (shape === 'square') {
          const half = baseR * 0.92;
          drawRoundedRectPath(ctx, sp.x - half, sp.y - half, half * 2, half * 2, Math.max(2.5, half * 0.34));
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.stroke();
        } else if (shape === 'diamond') {
          const d = baseR * 1.15;
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y - d);
          ctx.lineTo(sp.x + d, sp.y);
          ctx.lineTo(sp.x, sp.y + d);
          ctx.lineTo(sp.x - d, sp.y);
          ctx.closePath();
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.stroke();
        } else if (shape === 'location') {
          // Teardrop Map Location Pin with pointed tip anchored right at (sp.x, sp.y)
          const pr = baseR * 0.98;
          const cy = sp.y - pr * 1.75;
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y);
          ctx.bezierCurveTo(sp.x - pr * 0.55, sp.y - pr * 0.72, sp.x - pr, cy + pr * 0.55, sp.x - pr, cy);
          ctx.arc(sp.x, cy, pr, Math.PI, 0, false);
          ctx.bezierCurveTo(sp.x + pr, cy + pr * 0.55, sp.x + pr * 0.55, sp.y - pr * 0.72, sp.x, sp.y);
          ctx.closePath();
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.stroke();
          // Crisp white center hole
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(sp.x, cy, pr * 0.38, 0, Math.PI * 2);
          ctx.fill();
        } else if (shape === 'pulse' || shape === 'target') {
          ctx.shadowBlur = 0;
          ctx.strokeStyle = fillCol;
          ctx.lineWidth = 1.6;
          ctx.globalAlpha = 0.75;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, baseR * 1.55, 0, Math.PI * 2);
          ctx.stroke();
          if (shape === 'target') {
            const tOut = baseR * 1.9;
            const tIn = baseR * 1.1;
            ctx.beginPath();
            ctx.moveTo(sp.x - tOut, sp.y); ctx.lineTo(sp.x - tIn, sp.y);
            ctx.moveTo(sp.x + tIn, sp.y); ctx.lineTo(sp.x + tOut, sp.y);
            ctx.moveTo(sp.x, sp.y - tOut); ctx.lineTo(sp.x, sp.y - tIn);
            ctx.moveTo(sp.x, sp.y + tIn); ctx.lineTo(sp.x, sp.y + tOut);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
          ctx.fillStyle = fillCol;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = (isSelected || isHover || isDragging) ? 2.6 : 2.0;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, baseR * 0.88, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          // Default circle / dot-ring / via
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, baseR, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.stroke();
        }

        if ((isFirst || isLast) && shape !== 'location') {
          ctx.fillStyle = '#0f172a';
          ctx.font = '800 9.5px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(isFirst ? 'A' : 'B', sp.x, sp.y + 0.5);
        }
        ctx.restore();
      }
    }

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

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PathCanvasEditor;
  }
  if (typeof window !== 'undefined') {
    window.PathCanvasEditor = PathCanvasEditor;
  }
})();
