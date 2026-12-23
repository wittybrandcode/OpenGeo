class InputHandler {
  constructor(canvas, viewport) {
    this.canvas = canvas;
    this.viewport = viewport;
    this.dragging = false;
    this.lastPointer = null;
    this.velBuffer = [];
    this.inertia = { vx: 0, vy: 0, active: false, frameId: null, lastTime: null };
    this._panDx = 0;
    this._panDy = 0;
    this._panFrameId = null;
    this._wheelDelta = 0;
    this._wheelPoint = null;
    this._wheelFrameId = null;
    this._wheelTargetZoom = null;
    this._wheelAnimationPoint = null;
    this._wheelAnchorGeo = null;
    this._wheelAnimationFrameId = null;
    this._tiltStartPoint = null;
    this._tiltAxisLock = null;
    this._smoothedTiltDx = 0;
    this._smoothedTiltDy = 0;
    this._orbitRawBearing = null;
    this._hoverRafId = null;
    this._hoverClientPoint = null;
    this._boundHandlers = {
      pointerdown: this._onPointerDown.bind(this),
      pointermove: this._onPointerMove.bind(this),
      pointerup: this._onPointerUp.bind(this),
      pointercancel: this._onPointerCancel.bind(this),
      pointerleave: this._onPointerLeave.bind(this),
      wheel: this._onWheel.bind(this),
      dblclick: this._onDoubleClick.bind(this),
      contextmenu: (e) => e.preventDefault(),
      blur: () => this._onPointerCancel({})
    };
    
    this._setupEvents();
  }

  _setupEvents() {
    this.canvas.addEventListener('pointerdown', this._boundHandlers.pointerdown);
    this.canvas.addEventListener('pointermove', this._boundHandlers.pointermove);
    this.canvas.addEventListener('pointerup', this._boundHandlers.pointerup);
    this.canvas.addEventListener('pointercancel', this._boundHandlers.pointercancel);
    this.canvas.addEventListener('pointerleave', this._boundHandlers.pointerleave);
    this.canvas.addEventListener('wheel', this._boundHandlers.wheel, { passive: false });
    this.canvas.addEventListener('dblclick', this._boundHandlers.dblclick);
    this.canvas.addEventListener('contextmenu', this._boundHandlers.contextmenu);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('blur', this._boundHandlers.blur);
    }
  }

  _onPointerDown(e) {
    e.preventDefault();
    this.dragging = true;
    this._dragMoved = false;
    this._downPoint = { x: e.clientX, y: e.clientY };
    this._isRightButton = (e.button === 2);
    this.isTilt = this._isRightButton || (e.shiftKey && e.button === 0);
    this.lastPointer = { x: e.clientX, y: e.clientY, t: Date.now() };
    this._tiltStartPoint = { x: e.clientX, y: e.clientY };
    this._tiltAxisLock = null;
    this._smoothedTiltDx = 0;
    this._smoothedTiltDy = 0;
    this._orbitRawBearing = this.viewport && Number.isFinite(this.viewport.bearing) ? this.viewport.bearing : 0;
    this.velBuffer = [];
    this._cancelWheelAnimation();
    
    try { 
      this.canvas.setPointerCapture(e.pointerId); 
    } catch (ex) {
      /* setPointerCapture fallback */
    }
    
    this.canvas.style.cursor = this.isTilt ? 'ns-resize' : 'grabbing';
    this.inertia.active = false;
    if (this.inertia.frameId !== null) {
      cancelAnimationFrame(this.inertia.frameId);
      this.inertia.frameId = null;
    }
    this.inertia.lastTime = null;
  }

  _applyOrbitStep(dx, dy, modifiers = {}) {
    // Latch dominant axis after small intentional motion to prevent unintended spin while tilting
    if (!this._tiltAxisLock && this._tiltStartPoint && Number.isFinite(modifiers.clientX) && Number.isFinite(modifiers.clientY)) {
      const totalDx = Math.abs(modifiers.clientX - this._tiltStartPoint.x);
      const totalDy = Math.abs(modifiers.clientY - this._tiltStartPoint.y);
      if (totalDx > 6 || totalDy > 6) {
        if (totalDy > totalDx * 1.8) this._tiltAxisLock = 'pitch';
        else if (totalDx > totalDy * 1.8) this._tiltAxisLock = 'bearing';
        else this._tiltAxisLock = 'free';
        if (this.canvas && this.canvas.style) {
          this.canvas.style.cursor = this._tiltAxisLock === 'bearing'
            ? 'ew-resize'
            : (this._tiltAxisLock === 'pitch' ? 'ns-resize' : 'move');
        }
      }
    }

    const isPrecision = Boolean(modifiers.altKey || modifiers.ctrlKey || modifiers.metaKey);
    const pitchScale = isPrecision ? 0.08 : 0.22;
    const bearingScale = isPrecision ? 0.045 : 0.14;
    const maxStepDeg = isPrecision ? 1.5 : 4.5;

    // Exponential motion damping prevents fast mouse flicks from causing multi-360 spins
    this._smoothedTiltDx = this._smoothedTiltDx * 0.45 + dx * 0.55;
    this._smoothedTiltDy = this._smoothedTiltDy * 0.45 + dy * 0.55;

    if (this._tiltAxisLock !== 'bearing') {
      const pitchDelta = Math.max(-maxStepDeg, Math.min(maxStepDeg, -this._smoothedTiltDy * pitchScale));
      if (Math.abs(pitchDelta) > 1e-4) {
        const currentPitch = this.viewport.pitch || 0;
        this.viewport.setPitch(Math.max(0, Math.min(45, currentPitch + pitchDelta)));
      }
    }

    if (this._tiltAxisLock !== 'pitch' && typeof this.viewport.setBearing === 'function') {
      const bearingDelta = Math.max(-maxStepDeg, Math.min(maxStepDeg, this._smoothedTiltDx * bearingScale));
      if (Math.abs(bearingDelta) > 1e-4) {
        const base = Number.isFinite(this._orbitRawBearing) ? this._orbitRawBearing : (this.viewport.bearing || 0);
        this._orbitRawBearing = base + bearingDelta;
        let nextBearing = this._orbitRawBearing;
        // Soft magnetic detent near North (0 deg) when not in precision mode
        if (!isPrecision) {
          const distFromNorth = ((nextBearing % 360) + 540) % 360 - 180;
          if (Math.abs(distFromNorth) <= 1.2) {
            nextBearing = 0;
          }
        }
        this.viewport.setBearing(nextBearing);
      }
    }
  }

  _onPointerLeave() {
    this._hoverClientPoint = null;
    if (this._hoverRafId !== null) {
      cancelAnimationFrame(this._hoverRafId);
      this._hoverRafId = null;
    }
    if (!this.dragging && typeof this.onCanvasLeave === 'function') {
      this.onCanvasLeave();
    }
  }

  _onPointerMove(e) {
    if (!this.dragging || !this.lastPointer) {
      if (!this.dragging && typeof this.onCanvasHover === 'function') {
        this._hoverClientPoint = { clientX: e.clientX, clientY: e.clientY };
        if (this._hoverRafId === null) {
          this._hoverRafId = requestAnimationFrame(() => {
            this._hoverRafId = null;
            if (!this.dragging && this._hoverClientPoint && typeof this.onCanvasHover === 'function') {
              this.onCanvasHover(this._getScreenPoint(this._hoverClientPoint));
            }
          });
        }
      }
      return;
    }
    e.preventDefault();
    
    const now = Date.now();
    const dx = e.clientX - this.lastPointer.x;
    const dy = e.clientY - this.lastPointer.y;
    if (this._downPoint && (Math.abs(e.clientX - this._downPoint.x) > 4 || Math.abs(e.clientY - this._downPoint.y) > 4)) {
      this._dragMoved = true;
    }
    const dt = Math.max(1, now - this.lastPointer.t);

    if (this.isTilt) {
      this._applyOrbitStep(dx, dy, {
        clientX: e.clientX,
        clientY: e.clientY,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey
      });
      this.lastPointer = { x: e.clientX, y: e.clientY, t: now };
      return;
    }
    
    this._panDx += dx;
    this._panDy += dy;
    if (this._panFrameId === null) {
      this._panFrameId = requestAnimationFrame(() => this._flushPan());
    }
    
    this.lastPointer = { x: e.clientX, y: e.clientY, t: now };
    this.velBuffer.push({ vx: dx / dt, vy: dy / dt, t: now });
    if (this.velBuffer.length > 5) this.velBuffer.shift();
  }

  _onPointerUp(e) {
    if (!this.dragging) return;
    const isCleanClick = !this._dragMoved && !this._isRightButton && e && e.button === 0;
    if (!this.isTilt) {
      this._flushPan();
      if (!isCleanClick) this._startInertia();
    }
    this.dragging = false;
    this.isTilt = false;
    this._isRightButton = false;
    this.lastPointer = null;
    this._downPoint = null;
    this.canvas.style.cursor = 'grab';
    if (isCleanClick && typeof this.onCanvasClick === 'function') {
      const clickPt = this._getScreenPoint(e);
      clickPt.shiftKey = Boolean(e.shiftKey);
      clickPt.ctrlKey = Boolean(e.ctrlKey);
      clickPt.metaKey = Boolean(e.metaKey);
      this.onCanvasClick(clickPt);
    }
  }

  _onPointerCancel(e) {
    if (!this.dragging) return;
    if (!this.isTilt) this._flushPan();
    this.dragging = false;
    this._dragMoved = false;
    this._isRightButton = false;
    this._downPoint = null;
    this.isTilt = false;
    this.lastPointer = null;
    if (this.canvas && this.canvas.style) this.canvas.style.cursor = 'grab';
  }

  _getScreenPoint(e) {
    const container = this.canvas.parentElement || this.canvas;
    const rect = container.getBoundingClientRect();
    const px = Math.max(0, Math.min(this.viewport.width, e.clientX - rect.left));
    const py = Math.max(0, Math.min(this.viewport.height, e.clientY - rect.top));
    return { x: px, y: py };
  }

  _onWheel(e) {
    e.preventDefault();
    const point = this._getScreenPoint(e);
    const container = this.canvas.parentElement || this.canvas;
    const rect = container.getBoundingClientRect();
    const modeScale = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? (this.viewport.height || rect.height) : 1);
    // Trackpads issue many small deltas while mouse wheels issue larger
    // ones. Coalesce input once per frame rather than turning every event
    // into a fixed 0.5 zoom jump.
    this._wheelDelta += Math.max(-180, Math.min(180, e.deltaY * modeScale));
    this._wheelPoint = point;
    if (this._wheelFrameId === null) {
      this._wheelFrameId = requestAnimationFrame(() => this._applyWheelZoom());
    }
  }

  _applyWheelZoom() {
    this._wheelFrameId = null;
    const delta = Math.max(-240, Math.min(240, this._wheelDelta));
    const point = this._wheelPoint;
    this._wheelDelta = 0;
    this._wheelPoint = null;
    if (!point || !delta) return;
    const baseZoom = this._wheelTargetZoom === null ? this.viewport.zoom : this._wheelTargetZoom;
    this._wheelTargetZoom = this.viewport.clampZoom(baseZoom - delta * 0.0018);
    const prevPoint = this._wheelAnimationPoint;
    const pointerMoved = !prevPoint || Math.hypot(point.x - prevPoint.x, point.y - prevPoint.y) > 4;
    if (!this._wheelAnchorGeo || pointerMoved) {
      this._wheelAnimationPoint = point;
      this._wheelAnchorGeo = this.viewport.screenToLatLng(point.x, point.y);
    }
    if (this._wheelAnimationFrameId === null) this._tickWheelZoom();
  }

  _applyZoomStep(zoom) {
    if (typeof this.viewport.zoomAtGeoPoint === 'function' && this._wheelAnchorGeo) {
      const anchorPt = typeof this.viewport.screenToCanvasPoint === 'function'
        ? this.viewport.screenToCanvasPoint(this._wheelAnimationPoint.x, this._wheelAnimationPoint.y)
        : this._wheelAnimationPoint;
      this.viewport.zoomAtGeoPoint(zoom, this._wheelAnchorGeo.lat, this._wheelAnchorGeo.lng, anchorPt.x, anchorPt.y);
    } else {
      this.viewport.zoomAtPoint(zoom, this._wheelAnimationPoint.x, this._wheelAnimationPoint.y);
    }
  }

  _tickWheelZoom() {
    this._wheelAnimationFrameId = null;
    if (this._wheelTargetZoom === null || !this._wheelAnimationPoint || !this._wheelAnchorGeo) {
      this._wheelTargetZoom = null;
      this._wheelAnimationPoint = null;
      this._wheelAnchorGeo = null;
      return;
    }
    const currentZoom = this.viewport.zoom;
    const difference = this._wheelTargetZoom - currentZoom;
    if (Math.abs(difference) <= 0.001) {
      if (difference !== 0) {
        this._applyZoomStep(this._wheelTargetZoom);
      }
      this._wheelTargetZoom = null;
      this._wheelAnimationPoint = null;
      this._wheelAnchorGeo = null;
      return;
    }
    const nextZoom = currentZoom + difference * 0.42;
    this._applyZoomStep(nextZoom);
    this._wheelAnimationFrameId = requestAnimationFrame(() => this._tickWheelZoom());
  }

  _cancelWheelAnimation() {
    if (this._wheelFrameId !== null) cancelAnimationFrame(this._wheelFrameId);
    if (this._wheelAnimationFrameId !== null) cancelAnimationFrame(this._wheelAnimationFrameId);
    this._wheelFrameId = null;
    this._wheelAnimationFrameId = null;
    this._wheelDelta = 0;
    this._wheelPoint = null;
    this._wheelTargetZoom = null;
    this._wheelAnimationPoint = null;
    this._wheelAnchorGeo = null;
  }

  _flushPan() {
    if (this._panFrameId !== null) cancelAnimationFrame(this._panFrameId);
    this._panFrameId = null;
    const dx = this._panDx;
    const dy = this._panDy;
    this._panDx = 0;
    this._panDy = 0;
    if (dx || dy) this.viewport.pan(dx, dy);
  }

  _onDoubleClick(e) {
    const pt = this._getScreenPoint(e);
    const point = this.viewport.screenToLatLng(pt.x, pt.y);
    
    if (typeof globalEventBus !== 'undefined') {
      globalEventBus.emit('marker:add', { lat: point.lat, lng: point.lng, label: '' });
      globalEventBus.emit('toast:show', { message: 'Marker added', type: 'success', duration: 1500 });
    }
  }

  _startInertia() {
    if (this.velBuffer.length === 0) return;
    const now = Date.now();
    let totalVx = 0, totalVy = 0, count = 0;
    
    for (let i = 0; i < this.velBuffer.length; i++) {
      const dt = now - this.velBuffer[i].t;
      if (dt > 150) continue;
      totalVx += this.velBuffer[i].vx;
      totalVy += this.velBuffer[i].vy;
      count++;
    }
    
    this.velBuffer = [];
    if (count === 0) return;
    
    const avgVx = totalVx / count;
    const avgVy = totalVy / count;
    const speed = Math.sqrt(avgVx * avgVx + avgVy * avgVy);
    
    if (speed < 0.03) return;
    
    this.inertia.vx = avgVx;
    this.inertia.vy = avgVy;
    this.inertia.active = true;
    this.inertia.lastTime = null;
    this.inertia.frameId = requestAnimationFrame(timestamp => this._tickInertia(timestamp));
  }

  _tickInertia(timestamp) {
    if (!this.inertia.active) return;
    const now = isFinite(Number(timestamp)) ? Number(timestamp) : Date.now();
    if (this.inertia.lastTime === null) {
      this.inertia.lastTime = now;
      this.inertia.frameId = requestAnimationFrame(nextTimestamp => this._tickInertia(nextTimestamp));
      return;
    }
    const dt = Math.max(8, Math.min(32, now - this.inertia.lastTime));
    this.inertia.lastTime = now;
    const speed = Math.sqrt(this.inertia.vx * this.inertia.vx + this.inertia.vy * this.inertia.vy);
    
    if (speed < 0.02) {
      this.inertia.active = false;
      this.inertia.frameId = null;
      this.inertia.lastTime = null;
      return;
    }

    this.viewport.pan(this.inertia.vx * dt, this.inertia.vy * dt);
    const frameDecay = Math.pow(0.9, dt / (1000 / 60));
    this.inertia.vx *= frameDecay;
    this.inertia.vy *= frameDecay;
    this.inertia.frameId = requestAnimationFrame(nextTimestamp => this._tickInertia(nextTimestamp));
  }

  dispose() {
    if (!this.canvas || !this._boundHandlers) return;
    this.inertia.active = false;
    this.inertia.lastTime = null;
    if (this.inertia.frameId !== null) cancelAnimationFrame(this.inertia.frameId);
    if (this._panFrameId !== null) cancelAnimationFrame(this._panFrameId);
    if (this._hoverRafId !== null) cancelAnimationFrame(this._hoverRafId);
    this._hoverRafId = null;
    this._hoverClientPoint = null;
    this._panFrameId = null;
    this._panDx = 0;
    this._panDy = 0;
    this._cancelWheelAnimation();
    this.canvas.removeEventListener('pointerdown', this._boundHandlers.pointerdown);
    this.canvas.removeEventListener('pointermove', this._boundHandlers.pointermove);
    this.canvas.removeEventListener('pointerup', this._boundHandlers.pointerup);
    this.canvas.removeEventListener('pointercancel', this._boundHandlers.pointercancel);
    this.canvas.removeEventListener('pointerleave', this._boundHandlers.pointerleave);
    this.canvas.removeEventListener('wheel', this._boundHandlers.wheel);
    this.canvas.removeEventListener('dblclick', this._boundHandlers.dblclick);
    this.canvas.removeEventListener('contextmenu', this._boundHandlers.contextmenu);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('blur', this._boundHandlers.blur);
    }
    this._boundHandlers = null;
  }
}
