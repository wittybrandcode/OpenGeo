/**
 * OpenGeo — PinCanvasEditor (Ring 2: 08-spatial-pins)
 *
 * Interactive Web Mercator canvas for positioning 3D Spatial Pins with:
 *  - Cached basemap tiles via `SystemContext.camera.getTileUrls`
 *  - Full Cross-System Scene Backdrop (`SystemContext.scene.renderBackdrop`)
 *  - Universal Magnetic Snap to any Route Arc, Ground Path, Region, or Pin
 *  - Click-to-place & drag-to-adjust pin marker + Alt+Double-Click jump
 */
(function () {
  'use strict';

  const MAP_SIZE = 262144;

  function toWorldXY(lng, lat) {
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
    const sinLat = Math.sin((safeLat * Math.PI) / 180);
    const yNorm = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
    return [
      ((((Number(lng) || 0) + 180) % 360 + 360) % 360) / 360 * MAP_SIZE,
      Math.max(0, Math.min(MAP_SIZE, yNorm * MAP_SIZE))
    ];
  }

  function worldToLatLng(wx, wy) {
    const wrappedX = ((wx % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
    const lng = (wrappedX / MAP_SIZE) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / MAP_SIZE;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat: Math.max(-85.05, Math.min(85.05, lat)), lng };
  }

  class PinCanvasEditor {
    constructor(modal) {
      this.modal = modal;
      this.pane = null;
      this.canvas = null;
      this.viewport = this._createViewport();
      this._cleanups = [];
      this._resizeObserver = null;
      this._rafId = null;
      this._tileTimer = null;
      this._ghostNodes = [];
      this._sceneHitTargets = [];
      this._activeSnapNode = null;
      this._draggingPin = false;
      this._panning = false;
      this._panStart = null;
      this._panMoved = false;
      this._mode = 'pick';
    }

    _createViewport() {
      const vp = {
        width: 560,
        height: 440,
        zoom: 4,
        tileSize: 256,
        centerLat: 36.75,
        centerLng: 3.05,
        mapState: { panelWidth: 560, panelHeight: 440, latitude: 36.75, longitude: 3.05, zoom: 4, pitch: 0, bearing: 0 },
        getScale() { return (Math.pow(2, vp.zoom) * vp.tileSize) / MAP_SIZE; },
        worldToScreen(wx, wy) {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          const s = vp.getScale();
          let dx = (((wx % MAP_SIZE) + MAP_SIZE) % MAP_SIZE) - c[0];
          if (dx > MAP_SIZE / 2) dx -= MAP_SIZE;
          else if (dx < -MAP_SIZE / 2) dx += MAP_SIZE;
          return { x: vp.width / 2 + dx * s, y: vp.height / 2 + (wy - c[1]) * s };
        },
        latLngToScreen(lat, lng) {
          const w = toWorldXY(lng, lat);
          return vp.worldToScreen(w[0], w[1]);
        },
        screenToLatLng(sx, sy) {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          const s = vp.getScale() || 1e-6;
          return worldToLatLng(c[0] + (sx - vp.width / 2) / s, c[1] + (sy - vp.height / 2) / s);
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

    setMode(mode) {
      this._mode = mode === 'pan' ? 'pan' : 'pick';
      if (this.canvas) this.canvas.style.cursor = this._mode === 'pan' ? 'grab' : 'crosshair';
    }

    attach(paneEl, canvasEl) {
      if (this.canvas === canvasEl && this._cleanups.length) return;
      this.pane = paneEl;
      this.canvas = canvasEl;
      if (!canvasEl) return;

      const listen = (el, ev, fn, opt) => {
        el.addEventListener(ev, fn, opt);
        this._cleanups.push(() => { try { el.removeEventListener(ev, fn, opt); } catch (_e) {} });
      };

      const getPt = (e) => {
        const r = canvasEl.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      };

      listen(canvasEl, 'mousedown', (e) => {
        if (!this.modal.isOpen || e.button !== 0) return;
        const pt = getPt(e);
        const pinPt = this.viewport.latLngToScreen(this.modal.state.lat, this.modal.state.lng);
        if (this._mode === 'pick' && Math.hypot(pt.x - pinPt.x, pt.y - pinPt.y) <= 20) {
          this._draggingPin = true;
          return;
        }
        this._panning = true;
        this._panMoved = false;
        this._panStart = { x: e.clientX, y: e.clientY, lat: this.viewport.centerLat, lng: this.viewport.centerLng, pt };
        canvasEl.style.cursor = 'grabbing';
      });

      listen(window, 'mousemove', (e) => {
        if (!this.modal.isOpen) return;
        const pt = getPt(e);
        const scene = this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;

        if (this._draggingPin) {
          const snap = scene ? scene.findSnapNode(this._ghostNodes, pt, 18) : null;
          this._activeSnapNode = snap;
          const ll = snap ? { lat: snap.lat, lng: snap.lng } : this.viewport.screenToLatLng(pt.x, pt.y);
          this.modal.setPinCoords(ll.lat, ll.lng, snap ? snap.name : null);
          return;
        }

        if (this._panning && this._panStart) {
          const dx = e.clientX - this._panStart.x;
          const dy = e.clientY - this._panStart.y;
          if (Math.hypot(dx, dy) > 4) this._panMoved = true;
          if (this._panMoved) {
            const s = this.viewport.getScale() || 1e-6;
            const c0 = toWorldXY(this._panStart.lng, this._panStart.lat);
            const next = worldToLatLng(c0[0] - dx / s, c0[1] - dy / s);
            this.viewport.centerLat = next.lat;
            this.viewport.centerLng = next.lng;
            this.viewport.syncMapState();
            this.scheduleRender();
            this.scheduleTileRequests();
          }
          return;
        }

        if (this._mode === 'pick' && scene) {
          const prev = this._activeSnapNode;
          this._activeSnapNode = scene.findSnapNode(this._ghostNodes, pt, 18);
          if (prev !== this._activeSnapNode) this.scheduleRender();
        }
      });

      listen(window, 'mouseup', (e) => {
        if (!this.modal.isOpen) return;
        if (this._draggingPin) {
          this._draggingPin = false;
          this._activeSnapNode = null;
          this.scheduleRender();
          return;
        }
        if (this._panning) {
          const startInfo = this._panStart;
          const moved = this._panMoved;
          this._panning = false;
          this._panStart = null;
          canvasEl.style.cursor = this._mode === 'pan' ? 'grab' : 'crosshair';
          if (!moved && this._mode === 'pick' && startInfo && startInfo.pt) {
            const scene = this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;
            const snap = scene ? scene.findSnapNode(this._ghostNodes, startInfo.pt, 18) : null;
            const ll = snap ? { lat: snap.lat, lng: snap.lng } : this.viewport.screenToLatLng(startInfo.pt.x, startInfo.pt.y);
            this.modal.setPinCoords(ll.lat, ll.lng, snap ? snap.name : null);
          }
        }
      });

      listen(canvasEl, 'dblclick', (e) => {
        if (!this.modal.isOpen || !e || !e.altKey) return;
        const scene = this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;
        const ws = this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.workspace;
        if (!scene || !ws) return;
        const hit = scene.hitTestFeature(this._sceneHitTargets, getPt(e), 16);
        if (hit && hit.featureId) {
          e.preventDefault();
          ws.jumpToFeature(hit.featureId);
        }
      });

      listen(canvasEl, 'wheel', (e) => {
        if (!this.modal.isOpen) return;
        e.preventDefault();
        const pt = getPt(e);
        this.zoomBy(e.deltaY < 0 ? 0.6 : -0.6, pt);
      }, { passive: false });

      if (typeof ResizeObserver !== 'undefined' && paneEl) {
        this._resizeObserver = new ResizeObserver(() => this.resize());
        this._resizeObserver.observe(paneEl);
      }
    }

    resize() {
      if (!this.canvas || !this.pane || (this.modal && !this.modal.isOpen)) return;
      const r = this.pane.getBoundingClientRect();
      const w = Math.max(240, Math.round(r.width || this.viewport.width));
      const h = Math.max(220, Math.round(r.height || this.viewport.height));
      const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
        this.canvas.width = Math.round(w * dpr);
        this.canvas.height = Math.round(h * dpr);
      }
      this.viewport.width = w;
      this.viewport.height = h;
      this.viewport.syncMapState();
      this.scheduleRender();
      this.scheduleTileRequests();
    }

    zoomBy(delta, anchorPt) {
      const before = anchorPt ? this.viewport.screenToLatLng(anchorPt.x, anchorPt.y) : null;
      this.viewport.zoom = Math.max(1.0, Math.min(18.0, this.viewport.zoom + delta));
      if (before && anchorPt) {
        const after = this.viewport.screenToLatLng(anchorPt.x, anchorPt.y);
        this.viewport.centerLat = Math.max(-85, Math.min(85, this.viewport.centerLat + (before.lat - after.lat)));
        this.viewport.centerLng += (before.lng - after.lng);
      }
      this.viewport.syncMapState();
      this.scheduleRender();
      this.scheduleTileRequests();
    }

    fitProjectScene() {
      const scene = this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;
      const b = scene && typeof scene.getSceneBounds === 'function' ? scene.getSceneBounds(null) : null;
      if (!b) {
        this.viewport.centerLat = this.modal.state.lat;
        this.viewport.centerLng = this.modal.state.lng;
        this.viewport.syncMapState();
        this.scheduleRender();
        return;
      }
      const directLngSpan = Math.abs(b.maxLng - b.minLng);
      let cLng = (b.minLng + b.maxLng) / 2;
      let lngSpan = directLngSpan;
      if (directLngSpan > 180 && b.minLng >= -180 && b.maxLng <= 180) {
        lngSpan = 360 - directLngSpan;
        cLng = b.maxLng + lngSpan / 2;
        if (cLng > 180) cLng -= 360;
      }
      const span = Math.max(0.12, b.maxLat - b.minLat, lngSpan);
      this.viewport.centerLat = Math.max(-80, Math.min(80, (b.minLat + b.maxLat) / 2));
      this.viewport.centerLng = cLng;
      this.viewport.zoom = Math.max(1.2, Math.min(14, Math.log2(180 / span)));
      this.viewport.syncMapState();
      this.scheduleTileRequests();
      this.scheduleRender();
    }

    scheduleRender() {
      if (!this.modal.isOpen) return;
      if (typeof requestAnimationFrame !== 'function') { this.render(); return; }
      if (this._rafId !== null) return;
      this._rafId = requestAnimationFrame(() => { this._rafId = null; this.render(); });
    }

    scheduleTileRequests() {
      if (!this.modal.isOpen) return;
      if (this._tileTimer) clearTimeout(this._tileTimer);
      this._tileTimer = setTimeout(() => {
        this._tileTimer = null;
        if (!this.modal.isOpen) return;
        const app = this.modal.app;
        const tm = app && app.tileManager;
        const getTileUrls = (app && app.systemContext && app.systemContext.camera && app.systemContext.camera.getTileUrls)
          || (app && typeof app.getTileUrls === 'function' ? app.getTileUrls.bind(app) : null);
        if (!tm || !tm.cache || !tm.downloader || !getTileUrls || typeof TileGrid === 'undefined' || typeof MemoryCache === 'undefined') return;
        const visible = TileGrid.getVisibleTiles(this.viewport);
        const maxReq = Math.min(visible.length, 16);
        for (let i = 0; i < maxReq; i++) {
          const t = visible[i];
          const key = MemoryCache.computeKey(t.x, t.y, t.z, tm.sourceSignature);
          if (tm.cache.get(key)) continue;
          const urls = getTileUrls(tm.source, t.x, t.y, t.z);
          if (urls && urls.length) tm.downloader.addTile(key, urls, i < 6 ? 0 : 1, { x: t.x, y: t.y, z: t.z, sourceSignature: tm.sourceSignature });
        }
      }, 90);
    }

    render() {
      if (!this.canvas) return;
      const ctx = this.canvas.getContext('2d');
      if (!ctx) return;
      const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const w = this.viewport.width;
      const h = this.viewport.height;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.fillStyle = '#0a1019';
      ctx.fillRect(0, 0, w, h);
      this._drawTiles(ctx);

      const scene = this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;
      if (scene && typeof scene.renderBackdrop === 'function') {
        const res = scene.renderBackdrop(ctx, this.viewport, { excludeFeatureId: this.modal._editingFeatureId || null });
        this._ghostNodes = (res && res.snapNodes) || [];
        this._sceneHitTargets = (res && res.hitTargets) || [];
      } else {
        this._ghostNodes = [];
        this._sceneHitTargets = [];
      }

      this._drawActivePin(ctx);
      if (this._activeSnapNode && scene && typeof scene.renderSnapIndicator === 'function') {
        scene.renderSnapIndicator(ctx, this._activeSnapNode);
      }
    }

    _drawTiles(ctx) {
      const tm = this.modal.app && this.modal.app.tileManager;
      if (!tm || !tm.cache || typeof TileGrid === 'undefined' || typeof MemoryCache === 'undefined') return;
      const visible = TileGrid.getVisibleTiles(this.viewport);
      ctx.save();
      ctx.globalAlpha = 0.85;
      for (let i = 0; i < visible.length; i++) {
        const t = visible[i];
        const key = MemoryCache.computeKey(t.x, t.y, t.z, tm.sourceSignature);
        const bmp = tm.cache.get(key);
        if (bmp) {
          try { ctx.drawImage(bmp, t.screenX, t.screenY, t.drawSize + 0.5, t.drawSize + 0.5); } catch (_e) {}
        }
      }
      ctx.restore();
    }

    _drawActivePin(ctx) {
      const s = this.modal.state;
      const pt = this.viewport.latLngToScreen(s.lat, s.lng);
      const col = s.color || '#1473e6';
      const altLift = Math.max(0, Math.min(48, (Number(s.altitude) || 0) * 0.08));

      ctx.save();
      // Ground shadow & altitude stem
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y + 1, 9, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      if (altLift > 1) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(pt.x, pt.y - altLift);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const py = pt.y - altLift;
      const optGEl = typeof document !== 'undefined' ? document.getElementById('pin-opt-graphic') : null;
      const optLEl = typeof document !== 'undefined' ? document.getElementById('pin-opt-label') : null;
      const showGraphic = optGEl ? optGEl.checked : (s.attachGraphic !== false);
      const showLabel = optLEl ? optLEl.checked : (s.attachLabel !== false);

      if (showGraphic) {
        // Outer pulse ring
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.arc(pt.x, py, 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;

        if (s.iconStyle === 'classic-dot') {
          ctx.fillStyle = col;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(pt.x, py, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          // Teardrop pin marker
          ctx.fillStyle = col;
          const palForPin = this.modal && this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.palette;
          const ptForPin = palForPin && typeof palForPin.getTokens === 'function' ? palForPin.getTokens() : {};
          const getLum = (hex) => {
            const hm = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
            if (!hm) return 0.3;
            const n = parseInt(hm[1], 16);
            return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
          };
          const pinLum = getLum(col);
          const rimCol = ptForPin.stroke && Math.abs(getLum(ptForPin.stroke) - pinLum) >= 0.22
            ? ptForPin.stroke : (pinLum > 0.72 ? '#141820' : '#ffffff');
          ctx.strokeStyle = rimCol;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(pt.x, py);
          ctx.lineTo(pt.x - 10, py - 15);
          ctx.arc(pt.x, py - 21, 11, Math.PI * 0.85, Math.PI * 0.15, false);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = pinLum > 0.72 ? '#0a0a0a' : '#ffffff';
          ctx.beginPath();
          ctx.arc(pt.x, py - 21, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Label preview pill (respects active palette plateBg, plateText & contrast guard)
      if (showLabel && s.name && typeof ctx.fillText === 'function') {
        const pal = this.modal && this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.palette;
        const t = pal && typeof pal.getTokens === 'function' ? pal.getTokens() : {};
        const pBg = t.plateBg || '#0b0f17';
        const pTxt = t.plateText || '#ffffff';
        const pBorder = (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.resolveContrastingAccent === 'function')
          ? ColorPaletteCatalog.resolveContrastingAccent(col, pBg, pTxt)
          : col;
        ctx.font = '700 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        const tw = (typeof ctx.measureText === 'function' ? ctx.measureText(s.name).width : s.name.length * 6.5) + 14;
        ctx.fillStyle = pBg;
        ctx.strokeStyle = pBorder;
        ctx.lineWidth = 1.25;
        ctx.fillRect(pt.x - tw / 2, py - 54, tw, 20);
        ctx.strokeRect(pt.x - tw / 2, py - 54, tw, 20);
        ctx.fillStyle = pTxt;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(s.name, pt.x, py - 44);
      }
      ctx.restore();
    }

    dispose() {
      if (this._rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._rafId);
      if (this._tileTimer) clearTimeout(this._tileTimer);
      if (this._resizeObserver) { try { this._resizeObserver.disconnect(); } catch (_e) {} }
      while (this._cleanups.length) { try { this._cleanups.pop()(); } catch (_e) {} }
      this.canvas = null;
      this.pane = null;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { PinCanvasEditor };
  }
  if (typeof window !== 'undefined') {
    window.PinCanvasEditor = PinCanvasEditor;
  }
})();

