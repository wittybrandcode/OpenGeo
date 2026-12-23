/**
 * OpenGeo — CameraMotionCanvasView (Ring 2: 13-camera-motion-studio)
 *
 * Calibrated Web Mercator canvas with exact AE Composition Frame geometry,
 * reciprocal compZoom <-> canvasZoom projection, real-time Pitch/Bearing 3D
 * framing preview (Right-drag or Shift+drag), sampled geodesic flight curve,
 * draggable A/B markers, and exact composition-cropped Shot thumbnails.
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

  function computeCompFrameRect(viewW, viewH, compW, compH, margin) {
    const m = margin !== undefined ? margin : 24;
    const cw = Math.max(100, Number(compW) || 1920);
    const ch = Math.max(100, Number(compH) || 1080);
    const availW = Math.max(120, Number(viewW) - m * 2);
    const availH = Math.max(120, Number(viewH) - m * 2);
    const aspect = cw / ch;
    let frameW = availW;
    let frameH = availW / aspect;
    if (frameH > availH) {
      frameH = availH;
      frameW = availH * aspect;
    }
    return {
      frameX: (viewW - frameW) / 2,
      frameY: (viewH - frameH) / 2,
      frameW,
      frameH,
      scaleRatio: Math.min(frameW / cw, frameH / ch)
    };
  }

  class CameraMotionCanvasView {
    constructor(modal) {
      this.modal = modal;
      this.pane = null;
      this.canvas = null;
      this.compWidth = 1920;
      this.compHeight = 1080;
      this.viewport = this._createViewport();
      this._cleanups = [];
      this._resizeObserver = null;
      this._rafId = null;
      this._tileTimer = null;
      this._pickMode = null; // null | 'A' | 'B'
      this._dragTarget = null; // null | 'pan' | 'orbit' | 'A' | 'B'
      this._panStart = null;
      this._orbitStart = null;
      this._previewSample = null;
      this._onTilesLoaded = null;
      this._onTilesReady = null;
    }

    _createViewport() {
      const vp = {
        width: 600,
        height: 440,
        zoom: 4,
        tileSize: 256,
        centerLat: 36.75,
        centerLng: 3.05,
        pitch: 0,
        bearing: 0,
        mapState: { panelWidth: 600, panelHeight: 440, latitude: 36.75, longitude: 3.05, zoom: 4, pitch: 0, bearing: 0 },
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
          vp.mapState.pitch = vp.pitch;
          vp.mapState.bearing = vp.bearing;
        }
      };
      return vp;
    }

    setCompSize(w, h) {
      this.compWidth = Math.max(100, Number(w) || 1920);
      this.compHeight = Math.max(100, Number(h) || 1080);
      this.scheduleRender();
    }

    getCompFrameRect() {
      return computeCompFrameRect(this.viewport.width, this.viewport.height, this.compWidth, this.compHeight, 24);
    }

    compZoomToCanvasZoom(compZoom) {
      const rect = this.getCompFrameRect();
      const ratio = Math.max(0.01, rect.scaleRatio || 1);
      return Math.max(0.5, Math.min(18.5, (Number(compZoom) || 4) + Math.log2(ratio)));
    }

    canvasZoomToCompZoom(canvasZoom) {
      const rect = this.getCompFrameRect();
      const ratio = Math.max(0.01, rect.scaleRatio || 1);
      return Math.max(1.0, Math.min(22.0, (Number(canvasZoom) || 4) - Math.log2(ratio)));
    }

    getFramedShot() {
      return {
        lat: this.viewport.centerLat,
        lng: this.viewport.centerLng,
        zoom: Number(this.canvasZoomToCompZoom(this.viewport.zoom).toFixed(3)),
        pitch: Math.round(this.viewport.pitch * 10) / 10,
        bearing: Math.round((((this.viewport.bearing % 360) + 360) % 360) * 10) / 10
      };
    }

    resetOrientation() {
      this.viewport.pitch = 0;
      this.viewport.bearing = 0;
      this.viewport.syncMapState();
      if (this.modal && typeof this.modal.onCanvasCameraChanged === 'function') {
        this.modal.onCanvasCameraChanged(this.getFramedShot());
      }
      this.scheduleRender();
    }

    screenToMapPoint(sx, sy) {
      const w = this.viewport.width;
      const h = this.viewport.height;
      const pitchRad = (Math.max(0, Math.min(45, this.viewport.pitch)) * Math.PI) / 180;
      const tiltScaleY = Math.max(0.66, Math.cos(pitchRad));
      const invBearingRad = (this.viewport.bearing * Math.PI) / 180;
      const dx = sx - w / 2;
      const dy = (sy - h / 2) / tiltScaleY;
      const cos = Math.cos(invBearingRad);
      const sin = Math.sin(invBearingRad);
      return {
        x: dx * cos - dy * sin + w / 2,
        y: dx * sin + dy * cos + h / 2
      };
    }

    bind(paneEl, canvasEl) {
      this.dispose();
      this.pane = paneEl;
      this.canvas = canvasEl;
      if (!canvasEl) return;

      const listen = (el, evt, fn, opts) => {
        el.addEventListener(evt, fn, opts);
        this._cleanups.push(() => el.removeEventListener(evt, fn, opts));
      };
      const getPt = (e) => {
        const r = canvasEl.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      };
      const getMapPt = (e) => {
        const p = getPt(e);
        return this.screenToMapPoint(p.x, p.y);
      };
      const hitAnchor = (pt, shot) => {
        if (!shot) return false;
        const p = this.viewport.latLngToScreen(shot.lat, shot.lng);
        const stageMode = typeof this.modal.getStageMode === 'function' ? this.modal.getStageMode() : 'frameA';
        const r = stageMode === 'map' ? 18 : 12;
        return Math.hypot(pt.x - p.x, pt.y - p.y) <= r;
      };
      const getStageMode = () => (typeof this.modal.getStageMode === 'function' ? this.modal.getStageMode() : 'frameA');

      listen(canvasEl, 'contextmenu', (e) => e.preventDefault());

      listen(canvasEl, 'mousemove', (e) => {
        if (!this.modal.isOpen || this._dragTarget) return;
        const sm = getStageMode();
        if (sm !== 'map') { canvasEl.style.cursor = 'grab'; return; }
        if (this._pickMode) { canvasEl.style.cursor = 'crosshair'; return; }
        const pt = getMapPt(e);
        const isDual = this.modal.getAnchorMode() === 'dual';
        const overPin = hitAnchor(pt, this.modal.state.shotA) || (isDual && hitAnchor(pt, this.modal.state.shotB));
        canvasEl.style.cursor = overPin ? 'move' : 'grab';
      });

      listen(canvasEl, 'mousedown', (e) => {
        if (!this.modal.isOpen) return;
        const rawPt = getPt(e);
        const sm = getStageMode();
        if (e.button === 2 || (e.button === 0 && e.shiftKey)) {
          if (sm === 'map') return;
          this._dragTarget = 'orbit';
          this._orbitStart = { x: rawPt.x, y: rawPt.y, pitch: this.viewport.pitch, bearing: this.viewport.bearing };
          return;
        }
        if (e.button !== 0) return;
        const pt = this.screenToMapPoint(rawPt.x, rawPt.y);
        const mode = this.modal.getAnchorMode();
        if (sm === 'map' && (this._pickMode === 'A' || this._pickMode === 'B')) {
          const ll = this.viewport.screenToLatLng(pt.x, pt.y);
          this.modal.setShotCoord(this._pickMode, ll.lat, ll.lng);
          this._dragTarget = this._pickMode;
          return;
        }
        if (sm === 'map' && mode === 'dual' && hitAnchor(pt, this.modal.state.shotB)) {
          this._dragTarget = 'B';
          return;
        }
        if (sm === 'map' && hitAnchor(pt, this.modal.state.shotA)) {
          this._dragTarget = 'A';
          return;
        }
        this._dragTarget = 'pan';
        this._panStart = { x: pt.x, y: pt.y, lat: this.viewport.centerLat, lng: this.viewport.centerLng };
      });

      listen(canvasEl, 'dblclick', (e) => {
        if (!this.modal.isOpen) return;
        const pt = getMapPt(e);
        const sm = getStageMode();
        if (sm === 'map') {
          const mode = this.modal.getAnchorMode();
          if (mode === 'dual' && hitAnchor(pt, this.modal.state.shotB) && typeof this.modal.setStageMode === 'function') {
            this.modal.setStageMode('frameB');
            return;
          }
          if (hitAnchor(pt, this.modal.state.shotA) && typeof this.modal.setStageMode === 'function') {
            this.modal.setStageMode('frameA');
            return;
          }
          return;
        }
        const ll = this.viewport.screenToLatLng(pt.x, pt.y);
        this.viewport.centerLat = Math.max(-85, Math.min(85, ll.lat));
        this.viewport.centerLng = ll.lng;
        this.viewport.syncMapState();
        if (this.modal && typeof this.modal.onCanvasCameraChanged === 'function') {
          this.modal.onCanvasCameraChanged(this.getFramedShot(), true);
        }
        this.scheduleRender();
        this.scheduleTileRequests();
      });

      listen(window, 'mousemove', (e) => {
        if (!this._dragTarget || !this.modal.isOpen) return;
        if (this._dragTarget === 'orbit' && this._orbitStart) {
          const rawPt = getPt(e);
          const dx = rawPt.x - this._orbitStart.x;
          const dy = rawPt.y - this._orbitStart.y;
          this.viewport.bearing = (((this._orbitStart.bearing - dx * 0.45) % 360) + 360) % 360;
          this.viewport.pitch = Math.max(0, Math.min(45, this._orbitStart.pitch + dy * 0.25));
          this.viewport.syncMapState();
          if (this.modal && typeof this.modal.onCanvasCameraChanged === 'function') {
            this.modal.onCanvasCameraChanged(this.getFramedShot());
          }
          this.scheduleRender();
          return;
        }
        const pt = getMapPt(e);
        if (this._dragTarget === 'A' || this._dragTarget === 'B') {
          const ll = this.viewport.screenToLatLng(pt.x, pt.y);
          this.modal.setShotCoord(this._dragTarget, ll.lat, ll.lng);
          return;
        }
        if (this._dragTarget === 'pan' && this._panStart) {
          const dx = pt.x - this._panStart.x;
          const dy = pt.y - this._panStart.y;
          const c = toWorldXY(this._panStart.lng, this._panStart.lat);
          const s = this.viewport.getScale() || 1e-6;
          const ll = worldToLatLng(c[0] - dx / s, c[1] - dy / s);
          this.viewport.centerLat = ll.lat;
          this.viewport.centerLng = ll.lng;
          this.viewport.syncMapState();
          if (this.modal && typeof this.modal.onCanvasCameraChanged === 'function') {
            this.modal.onCanvasCameraChanged(this.getFramedShot());
          }
          this.scheduleRender();
          this.scheduleTileRequests();
        }
      });

      listen(window, 'mouseup', () => {
        if (!this._dragTarget) return;
        const ended = this._dragTarget;
        this._dragTarget = null;
        this._panStart = null;
        this._orbitStart = null;
        if ((ended === 'pan' || ended === 'orbit') && this.modal && typeof this.modal.onCanvasCameraChanged === 'function') {
          this.modal.onCanvasCameraChanged(this.getFramedShot(), true);
        }
      });

      listen(canvasEl, 'wheel', (e) => {
        if (!this.modal.isOpen) return;
        e.preventDefault();
        this.zoomBy(e.deltaY < 0 ? 0.5 : -0.5, getMapPt(e));
      }, { passive: false });

      if (typeof ResizeObserver !== 'undefined' && paneEl) {
        this._resizeObserver = new ResizeObserver(() => this.resize());
        this._resizeObserver.observe(paneEl);
      }

      const events = this.modal.ctx && this.modal.ctx.events;
      if (events && typeof events.on === 'function') {
        this._onTilesLoaded = events.on('tiles:loaded', () => {
          if (this.modal.isOpen) this.scheduleRender();
        });
        this._onTilesReady = events.on('tiles:renderReady', () => {
          if (this.modal.isOpen) this.scheduleRender();
        });
        this._onOverlayChanged = events.on('overlay:changed', () => {
          if (this.modal.isOpen) this.scheduleRender();
        });
      }
    }

    setPickMode(target) {
      this._pickMode = (target === 'A' || target === 'B') ? target : null;
      if (this.canvas) this.canvas.style.cursor = this._pickMode ? 'crosshair' : 'grab';
      this.scheduleRender();
    }

    setPreviewSample(sample) {
      this._previewSample = sample || null;
      if (sample && Number.isFinite(sample.lat) && Number.isFinite(sample.lng)) {
        this.viewport.centerLat = Math.max(-85, Math.min(85, sample.lat));
        this.viewport.centerLng = sample.lng;
        if (Number.isFinite(sample.zoom)) this.viewport.zoom = this.compZoomToCanvasZoom(sample.zoom);
        if (Number.isFinite(sample.pitch)) this.viewport.pitch = Math.max(0, Math.min(45, sample.pitch));
        if (Number.isFinite(sample.bearing)) this.viewport.bearing = ((sample.bearing % 360) + 360) % 360;
        this.viewport.syncMapState();
        this.scheduleTileRequests();
      }
      this.scheduleRender();
    }

    focusShot(shot) {
      if (!shot) return;
      this.viewport.centerLat = Math.max(-85, Math.min(85, Number(shot.lat) || 0));
      this.viewport.centerLng = Number(shot.lng) || 0;
      if (Number.isFinite(Number(shot.zoom))) {
        this.viewport.zoom = this.compZoomToCanvasZoom(Number(shot.zoom));
      }
      this.viewport.pitch = Math.max(0, Math.min(45, Number(shot.pitch) || 0));
      this.viewport.bearing = Number.isFinite(Number(shot.bearing)) ? (((Number(shot.bearing) % 360) + 360) % 360) : 0;
      this.viewport.syncMapState();
      this.scheduleTileRequests();
      this.scheduleRender();
    }

    fitKeyframes(keyframes) {
      if (!Array.isArray(keyframes) || keyframes.length === 0) return;
      const definedPts = keyframes.filter(k => k && Number.isFinite(Number(k.lat)) && Number.isFinite(Number(k.lng)));
      if (definedPts.length === 0) return;
      if (definedPts.length === 1) {
        this.focusShot(definedPts[0]);
        return;
      }
      let minLat = Infinity;
      let maxLat = -Infinity;
      let minLng = Infinity;
      let maxLng = -Infinity;
      for (let i = 0; i < definedPts.length; i++) {
        const k = definedPts[i];
        if (k.lat < minLat) minLat = k.lat;
        if (k.lat > maxLat) maxLat = k.lat;
        if (k.lng < minLng) minLng = k.lng;
        if (k.lng > maxLng) maxLng = k.lng;
      }
      const span = Math.max(0.18, maxLat - minLat, maxLng - minLng);
      this.viewport.centerLat = Math.max(-80, Math.min(80, (minLat + maxLat) / 2));
      this.viewport.centerLng = (minLng + maxLng) / 2;
      this.viewport.zoom = Math.max(1.2, Math.min(13.5, Math.log2(165 / span)));
      this.viewport.pitch = 0;
      this.viewport.bearing = 0;
      this.viewport.syncMapState();
      this.scheduleTileRequests();
      this.scheduleRender();
    }

    zoomBy(delta, anchorPt) {
      const before = anchorPt ? this.viewport.screenToLatLng(anchorPt.x, anchorPt.y) : null;
      this.viewport.zoom = Math.max(0.8, Math.min(18.0, this.viewport.zoom + delta));
      if (before && anchorPt) {
        const after = this.viewport.screenToLatLng(anchorPt.x, anchorPt.y);
        this.viewport.centerLat = Math.max(-85, Math.min(85, this.viewport.centerLat + (before.lat - after.lat)));
        this.viewport.centerLng += (before.lng - after.lng);
      }
      this.viewport.syncMapState();
      if (this.modal && typeof this.modal.onCanvasCameraChanged === 'function') {
        this.modal.onCanvasCameraChanged(this.getFramedShot(), false);
        if (this._zoomSettleTimer) clearTimeout(this._zoomSettleTimer);
        this._zoomSettleTimer = setTimeout(() => {
          this._zoomSettleTimer = null;
          if (this.modal && this.modal.isOpen && typeof this.modal.onCanvasCameraChanged === 'function') {
            this.modal.onCanvasCameraChanged(this.getFramedShot(), true);
          }
        }, 200);
      }
      this.scheduleRender();
      this.scheduleTileRequests();
    }

    captureSnapshot() {
      if (!this.canvas || !this.canvas.width || !this.canvas.height) return '';
      try {
        const dpr = this.canvas.width / Math.max(1, this.viewport.width);
        const fr = this.getCompFrameRect();
        const thumb = document.createElement('canvas');
        thumb.width = 240;
        thumb.height = Math.max(60, Math.round(240 * (fr.frameH / Math.max(1, fr.frameW))));
        const ctx = thumb.getContext('2d');
        if (!ctx) return '';
        ctx.drawImage(
          this.canvas,
          Math.max(0, fr.frameX * dpr),
          Math.max(0, fr.frameY * dpr),
          Math.max(1, fr.frameW * dpr),
          Math.max(1, fr.frameH * dpr),
          0, 0, thumb.width, thumb.height
        );
        const url = thumb.toDataURL('image/jpeg', 0.78);
        thumb.width = 0;
        thumb.height = 0;
        return url;
      } catch (_err) {
        return '';
      }
    }

    resize() {
      if (!this.canvas || !this.pane || !this.modal.isOpen) return;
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

    scheduleRender() {
      if (!this.modal.isOpen) return;
      if (typeof requestAnimationFrame !== 'function') { this.render(); return; }
      if (this._rafId !== null) return;
      this._rafId = requestAnimationFrame(() => { this._rafId = null; this.render(); });
    }

    requestTilesNow() {
      if (!this.modal.isOpen) return;
      const ctx = this.modal.ctx;
      const isVector = ctx && ctx.camera && typeof ctx.camera.getPreviewMode === 'function' && ctx.camera.getPreviewMode() === 'vector';
      if (isVector) return;
      const tm = ctx && ctx.camera && typeof ctx.camera.getTileManager === 'function' ? ctx.camera.getTileManager() : null;
      const getTileUrls = ctx && ctx.camera && typeof ctx.camera.getTileUrls === 'function' ? ctx.camera.getTileUrls : null;
      if (!tm || !tm.cache || !tm.downloader || !getTileUrls || typeof TileGrid === 'undefined' || typeof MemoryCache === 'undefined') return;
      const visible = TileGrid.getVisibleTiles(this.viewport);
      const maxReq = Math.min(visible.length, 20);
      for (let i = 0; i < maxReq; i++) {
        const t = visible[i];
        const key = MemoryCache.computeKey(t.x, t.y, t.z, tm.sourceSignature);
        if (tm.cache.get(key)) continue;
        const urls = getTileUrls(tm.source, t.x, t.y, t.z);
        if (urls && urls.length) {
          tm.downloader.addTile(key, urls, i < 8 ? 0 : 1, { x: t.x, y: t.y, z: t.z, sourceSignature: tm.sourceSignature });
        }
      }
    }

    scheduleTileRequests() {
      if (!this.modal.isOpen) return;
      if (this._tileTimer) clearTimeout(this._tileTimer);
      this._tileTimer = setTimeout(() => {
        this._tileTimer = null;
        this.requestTilesNow();
      }, 60);
    }

    _drawFootprint(ctx, shot, color) {
      if (!shot || !Number.isFinite(Number(shot.zoom))) return;
      const boxW = this.compWidth * Math.pow(2, this.viewport.zoom - Number(shot.zoom));
      const boxH = this.compHeight * Math.pow(2, this.viewport.zoom - Number(shot.zoom));
      if (boxW < 12 || boxW > this.viewport.width * 1.6) return;
      const pt = this.viewport.latLngToScreen(shot.lat, shot.lng);
      const bRad = (-(Number(shot.bearing) || 0) * Math.PI) / 180;
      ctx.save();
      ctx.translate(pt.x, pt.y);
      if (Math.abs(bRad) > 0.001) ctx.rotate(bRad);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
      ctx.restore();
    }

    _drawPin(ctx, pt, color, label, isSelected, radius) {
      const r = radius || 11;
      ctx.save();
      if (isSelected) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y + 2, r + 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#09100e';
      ctx.font = (r >= 13 ? 'bold 11px' : 'bold 10px') + ' sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, pt.x, pt.y + 0.5);
      ctx.restore();
    }

    render() {
      if (!this.canvas || !this.modal.isOpen) return;
      const g = this.canvas.getContext('2d');
      if (!g) return;
      const w = this.viewport.width;
      const h = this.viewport.height;
      const dpr = this.canvas.width / Math.max(1, w);
      const fr = this.getCompFrameRect();
      const pitchRad = (Math.max(0, Math.min(45, this.viewport.pitch)) * Math.PI) / 180;
      const bearingRad = (-this.viewport.bearing * Math.PI) / 180;
      const tiltScaleY = Math.max(0.66, Math.cos(pitchRad));

      g.save();
      g.scale(dpr, dpr);
      g.fillStyle = '#080c10';
      g.fillRect(0, 0, w, h);

      // Apply live 3D Pitch foreshortening & Bearing rotation around canvas center
      g.save();
      g.translate(w / 2, h / 2);
      if (Math.abs(bearingRad) > 0.001 || tiltScaleY < 0.999) {
        g.scale(1, tiltScaleY);
        g.rotate(bearingRad);
      }
      g.translate(-w / 2, -h / 2);

      // Subtle graticule grid
      g.strokeStyle = 'rgba(255,255,255,0.045)';
      g.lineWidth = 1;
      for (let gx = w % 64; gx < w; gx += 64) { g.beginPath(); g.moveTo(gx, 0); g.lineTo(gx, h); g.stroke(); }
      for (let gy = h % 64; gy < h; gy += 64) { g.beginPath(); g.moveTo(0, gy); g.lineTo(w, gy); g.stroke(); }

      // Cached basemap tiles or offline vector basemap (zero tile quota in vector mode)
      const sysCtx = this.modal.ctx;
      const isVectorMode = sysCtx && sysCtx.camera && typeof sysCtx.camera.getPreviewMode === 'function' && sysCtx.camera.getPreviewMode() === 'vector';
      if (isVectorMode && typeof sysCtx.camera.renderVectorBasemap === 'function') {
        try { sysCtx.camera.renderVectorBasemap(g, this.viewport); } catch (_e) {}
      } else {
        const tm = sysCtx && sysCtx.camera && typeof sysCtx.camera.getTileManager === 'function' ? sysCtx.camera.getTileManager() : null;
        if (tm && tm.cache && typeof TileGrid !== 'undefined' && typeof MemoryCache !== 'undefined') {
          const tiles = TileGrid.getVisibleTiles(this.viewport);
          for (let i = 0; i < tiles.length; i++) {
            const t = tiles[i];
            const key = MemoryCache.computeKey(t.x, t.y, t.z, tm.sourceSignature);
            const cached = tm.cache.get(key);
            const img = (cached && cached.img) ? cached.img : cached;
            if (img) {
              try { g.drawImage(img, t.screenX, t.screenY, t.drawSize + 0.5, t.drawSize + 0.5); } catch (_e) {}
            }
          }
        }
      }

      // Cross-system scene backdrop
      if (sysCtx && sysCtx.scene && typeof sysCtx.scene.renderBackdrop === 'function') {
        try { sysCtx.scene.renderBackdrop(g, this.viewport, { opacity: 0.65 }); } catch (_e) {}
      }

      // Smooth 24-point sampled geodesic motion path
      const plan = this.modal.getCurrentPlan();
      const kfs = plan && Array.isArray(plan.keyframes) ? plan.keyframes : [];
      const gen = typeof CameraMotionGenerator !== 'undefined' ? CameraMotionGenerator : null;
      const mode = this.modal.getAnchorMode();
      if (kfs.length >= 2 && gen) {
        g.save();
        g.strokeStyle = 'rgba(16, 185, 129, 0.92)';
        g.lineWidth = 2.2;
        g.setLineDash([6, 4]);
        g.beginPath();
        const steps = 24;
        for (let i = 0; i <= steps; i++) {
          const s = gen.sampleAtProgress(kfs, i / steps, 'smooth');
          const sp = this.viewport.latLngToScreen(s.lat, s.lng);
          if (i === 0) g.moveTo(sp.x, sp.y);
          else g.lineTo(sp.x, sp.y);
        }
        g.stroke();
        g.restore();

        if (kfs.length >= 3 && mode === 'dual') {
          const midSample = gen.sampleAtProgress(kfs, 0.5, 'smooth');
          const mp = this.viewport.latLngToScreen(midSample.lat, midSample.lng);
          g.save();
          g.fillStyle = 'rgba(14, 18, 22, 0.92)';
          g.fillRect(mp.x - 34, mp.y - 24, 68, 16);
          g.fillStyle = '#6ee7b7';
          g.font = 'bold 9px monospace';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText('Apex Z' + midSample.zoom.toFixed(1), mp.x, mp.y - 16);
          g.restore();
        }
      }

      const stageMode = typeof this.modal.getStageMode === 'function' ? this.modal.getStageMode() : 'frameA';
      const isMapPins = stageMode === 'map' && !this._previewSample;
      const activeShot = typeof this.modal.getActiveShot === 'function' ? this.modal.getActiveShot() : 'A';
      if (isMapPins) {
        this._drawFootprint(g, this.modal.state.shotA, '#10b981');
        if (mode === 'dual') this._drawFootprint(g, this.modal.state.shotB, '#f59e0b');
        const spA = this.viewport.latLngToScreen(this.modal.state.shotA.lat, this.modal.state.shotA.lng);
        this._drawPin(g, spA, '#10b981', mode === 'dual' ? 'A' : 'T', activeShot === 'A', 14);
        if (mode === 'dual') {
          const spB = this.viewport.latLngToScreen(this.modal.state.shotB.lat, this.modal.state.shotB.lng);
          this._drawPin(g, spB, '#f59e0b', 'B', activeShot === 'B', 14);
        }
      } else if (mode === 'dual') {
        const spA = this.viewport.latLngToScreen(this.modal.state.shotA.lat, this.modal.state.shotA.lng);
        const spB = this.viewport.latLngToScreen(this.modal.state.shotB.lat, this.modal.state.shotB.lng);
        if (stageMode !== 'frameA' || this._previewSample) this._drawPin(g, spA, '#10b981', 'A', false, 11);
        if (stageMode !== 'frameB' || this._previewSample) this._drawPin(g, spB, '#f59e0b', 'B', false, 11);
      } else if (kfs.length >= 2 && gen && this._previewSample) {
        const kStart = gen.sampleAtProgress(kfs, 0, 'linear');
        const kEnd = gen.sampleAtProgress(kfs, 1, 'linear');
        const spA = this.viewport.latLngToScreen(kStart.lat, kStart.lng);
        const spB = this.viewport.latLngToScreen(kEnd.lat, kEnd.lng);
        if (Math.hypot(spA.x - spB.x, spA.y - spB.y) > 4) {
          this._drawPin(g, spA, '#10b981', 'A', false, 10);
          this._drawPin(g, spB, '#f59e0b', 'B', false, 10);
        }
      }

      g.restore();

      if (!isMapPins) {
        const frameColor = this._previewSample ? '#34d399' : (stageMode === 'frameB' ? '#f59e0b' : '#10b981');
        // Letterbox matte outside the exact AE Composition Frame
        g.fillStyle = 'rgba(6, 9, 12, 0.58)';
        g.fillRect(0, 0, w, Math.max(0, fr.frameY));
        g.fillRect(0, fr.frameY + fr.frameH, w, Math.max(0, h - (fr.frameY + fr.frameH)));
        g.fillRect(0, fr.frameY, Math.max(0, fr.frameX), fr.frameH);
        g.fillRect(fr.frameX + fr.frameW, fr.frameY, Math.max(0, w - (fr.frameX + fr.frameW)), fr.frameH);

        // Color-coded Composition Frame guide & corner ticks
        g.strokeStyle = this._previewSample ? 'rgba(110, 231, 183, 0.92)' : (stageMode === 'frameB' ? 'rgba(245, 158, 11, 0.55)' : 'rgba(16, 185, 129, 0.45)');
        g.lineWidth = this._previewSample ? 1.8 : 1.2;
        g.strokeRect(fr.frameX, fr.frameY, fr.frameW, fr.frameH);
        const tk = 10;
        g.strokeStyle = frameColor;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(fr.frameX, fr.frameY + tk); g.lineTo(fr.frameX, fr.frameY); g.lineTo(fr.frameX + tk, fr.frameY);
        g.moveTo(fr.frameX + fr.frameW - tk, fr.frameY); g.lineTo(fr.frameX + fr.frameW, fr.frameY); g.lineTo(fr.frameX + fr.frameW, fr.frameY + tk);
        g.moveTo(fr.frameX, fr.frameY + fr.frameH - tk); g.lineTo(fr.frameX, fr.frameY + fr.frameH); g.lineTo(fr.frameX + tk, fr.frameY + fr.frameH);
        g.moveTo(fr.frameX + fr.frameW - tk, fr.frameY + fr.frameH); g.lineTo(fr.frameX + fr.frameW, fr.frameY + fr.frameH); g.lineTo(fr.frameX + fr.frameW, fr.frameY + fr.frameH - tk);
        g.stroke();

        // Subtle center viewfinder crosshair for exact framing
        const vcx = w / 2;
        const vcy = h / 2;
        g.strokeStyle = stageMode === 'frameB' ? 'rgba(251, 191, 36, 0.45)' : 'rgba(110, 231, 183, 0.45)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(vcx - 10, vcy); g.lineTo(vcx + 10, vcy);
        g.moveTo(vcx, vcy - 10); g.lineTo(vcx, vcy + 10);
        g.stroke();
      }

      // North compass badge (top-right inside frame)
      const cx = fr.frameX + fr.frameW - 18;
      const cy = fr.frameY + 18;
      g.save();
      g.translate(cx, cy);
      g.rotate(bearingRad);
      g.fillStyle = 'rgba(12, 16, 20, 0.85)';
      g.beginPath();
      g.arc(0, 0, 12, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#10b981';
      g.beginPath();
      g.moveTo(0, -8); g.lineTo(3.5, 2); g.lineTo(0, 0); g.lineTo(-3.5, 2); g.closePath();
      g.fill();
      g.restore();

      g.restore();
    }

    dispose() {
      if (this._rafId !== null) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
      if (this._tileTimer) {
        clearTimeout(this._tileTimer);
        this._tileTimer = null;
      }
      if (this._zoomSettleTimer) {
        clearTimeout(this._zoomSettleTimer);
        this._zoomSettleTimer = null;
      }
      if (this._resizeObserver) {
        this._resizeObserver.disconnect();
        this._resizeObserver = null;
      }
      if (typeof this._onTilesLoaded === 'function') {
        this._onTilesLoaded();
        this._onTilesLoaded = null;
      }
      if (typeof this._onTilesReady === 'function') {
        this._onTilesReady();
        this._onTilesReady = null;
      }
      if (typeof this._onOverlayChanged === 'function') {
        this._onOverlayChanged();
        this._onOverlayChanged = null;
      }
      while (this._cleanups.length) {
        try { this._cleanups.pop()(); } catch (_e) {}
      }
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CameraMotionCanvasView;
  }
  if (typeof window !== 'undefined') {
    window.CameraMotionCanvasView = CameraMotionCanvasView;
  }
})();
