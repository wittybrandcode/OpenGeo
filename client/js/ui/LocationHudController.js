/**
 * OpenGeo Location & Production HUD Controller.
 * Provides real-time spatial orientation, geodesic scale bar,
 * offline/online place identity recognition, AE composition framing badge,
 * and pre-flight finalize tile budget estimation.
 */
class LocationHudController {
  constructor(app) {
    this.app = app;
    this.lifecycle = app.lifecycle;
    this._cache = new Map();
    this._reverseTimer = null;
    this._activeAbortController = null;
    this._lastLat = null;
    this._lastLng = null;
    this._lastZoom = null;
    this._bound = false;

    // Elements
    this.locationHudEl = null;
    this.locationNameEl = null;
    this.locationCoordsEl = null;
    this.scaleBarEl = null;
    this.scaleLineEl = null;
    this.scaleTextEl = null;
    this.framingBadgeEl = null;
    this.compassEl = null;
    this.estimateBadgeEl = null;
    this.pitchControlEl = null;
    this.pitchValueEl = null;
    this.resetPitchBtn = null;
    this.resetBearingBtn = null;
    this._last3DPitch = 30;
    this._lastEstimateKey = '';
    this._lastFramingText = '';
    this._lastCoordsKey = '';
    this._lastScaleText = '';
    this._lastScaleWidth = -1;
    this._lastOfflineKey = '';
    this._continuousBearing = null;
    this._exit3DTimer = null;
    this._has3DBufferActive = false;
    this._geocodeGen = 0;
    this._domCleanups = [];
  }

  _listen(target, eventName, handler, options) {
    if (!target || typeof target.addEventListener !== 'function') return () => {};
    if (this.lifecycle && typeof this.lifecycle.listen === 'function') {
      return this.lifecycle.listen(target, eventName, handler, options);
    }
    target.addEventListener(eventName, handler, options);
    const cleanup = () => target.removeEventListener(eventName, handler, options);
    this._domCleanups.push(cleanup);
    return cleanup;
  }

  bind() {
    if (this._bound) return;
    this._bound = true;

    this.locationHudEl = document.getElementById('geo-location-hud');
    this.locationNameEl = document.getElementById('location-hud-name');
    this.locationCoordsEl = document.getElementById('location-hud-coords');
    this.scaleBarEl = document.getElementById('map-scale-bar');
    this.scaleLineEl = document.getElementById('scale-bar-line');
    this.scaleTextEl = document.getElementById('scale-bar-text');
    this.framingBadgeEl = document.getElementById('framing-badge');
    this.compassEl = document.getElementById('map-compass');
    this.estimateBadgeEl = document.getElementById('finalize-estimate-badge');
    this.pitchControlEl = document.getElementById('map-pitch-control');
    this.pitchValueEl = document.getElementById('pitch-value-display');
    this.resetPitchBtn = document.getElementById('reset-pitch-btn');
    this.resetBearingBtn = document.getElementById('reset-bearing-btn');

    if (this.resetPitchBtn) {
      this._listen(this.resetPitchBtn, 'click', (e) => {
        e.preventDefault();
        this.togglePitchMode();
      });
    }

    if (this.resetBearingBtn) {
      this._listen(this.resetBearingBtn, 'click', (e) => {
        e.preventDefault();
        this.resetBearing();
      });
    }

    // 3D Pitch / Tilt Scrubber interaction
    if (this.pitchControlEl) {
      let isScrubbing = false;
      let startY = 0;
      let startPitch = 0;

      const onPointerMove = (e) => {
        if (!isScrubbing || !this.app.viewport) return;
        const dy = startY - e.clientY;
        const scale = (e.altKey || e.ctrlKey || e.metaKey) ? 0.08 : 0.28;
        const newPitch = Math.max(0, Math.min(45, startPitch + dy * scale));
        this.app.viewport.setPitch(newPitch);
        this.updatePitch(newPitch);
      };

      const onPointerUp = () => {
        if (!isScrubbing) return;
        isScrubbing = false;
        if (this.pitchControlEl) this.pitchControlEl.classList.remove('active');
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        window.removeEventListener('blur', onPointerUp);
      };
      this._domCleanups.push(() => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        window.removeEventListener('blur', onPointerUp);
      });

      this._listen(this.pitchControlEl, 'pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        isScrubbing = true;
        startY = e.clientY;
        startPitch = this.app.viewport ? this.app.viewport.pitch : 0;
        this.pitchControlEl.classList.add('active');
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerUp);
        window.addEventListener('blur', onPointerUp);
      });

      this._listen(this.pitchControlEl, 'dblclick', (e) => {
        e.preventDefault();
        this.resetPitch();
      });
    }

    // Compass click resets bearing to North (0 deg); horizontal drag scrubs bearing (0-360 deg)
    if (this.compassEl) {
      let compassDragging = false;
      let compassMoved = false;
      let startX = 0;
      let startBearing = 0;

      const onCompassMove = (e) => {
        if (!compassDragging || !this.app.viewport || typeof this.app.viewport.setBearing !== 'function') return;
        const dx = e.clientX - startX;
        if (Math.abs(dx) > 2) compassMoved = true;
        const isPrecision = Boolean(e.altKey || e.ctrlKey || e.metaKey);
        const sensitivity = isPrecision ? 0.06 : 0.22;
        let nextBearing = startBearing + dx * sensitivity;
        if (!isPrecision) {
          const cardinals = [0, 90, 180, 270];
          const mod = ((nextBearing % 360) + 360) % 360;
          for (let c = 0; c < cardinals.length; c++) {
            const diff = ((mod - cardinals[c] + 540) % 360) - 180;
            if (Math.abs(diff) <= 1.5) {
              nextBearing = cardinals[c];
              break;
            }
          }
        }
        this.app.viewport.setBearing(nextBearing);
        this.updateBearing(this.app.viewport.bearing);
      };

      const onCompassUp = () => {
        if (!compassDragging) return;
        compassDragging = false;
        if (this.compassEl) this.compassEl.classList.remove('active');
        window.removeEventListener('pointermove', onCompassMove);
        window.removeEventListener('pointerup', onCompassUp);
        window.removeEventListener('pointercancel', onCompassCancel);
        window.removeEventListener('blur', onCompassCancel);
        if (!compassMoved && this.app.viewport) {
          this.resetBearing();
        }
      };

      const onCompassCancel = () => {
        if (!compassDragging) return;
        compassDragging = false;
        if (this.compassEl) this.compassEl.classList.remove('active');
        window.removeEventListener('pointermove', onCompassMove);
        window.removeEventListener('pointerup', onCompassUp);
        window.removeEventListener('pointercancel', onCompassCancel);
        window.removeEventListener('blur', onCompassCancel);
      };
      this._domCleanups.push(() => {
        window.removeEventListener('pointermove', onCompassMove);
        window.removeEventListener('pointerup', onCompassUp);
        window.removeEventListener('pointercancel', onCompassCancel);
        window.removeEventListener('blur', onCompassCancel);
      });

      this._listen(this.compassEl, 'pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        compassDragging = true;
        compassMoved = false;
        startX = e.clientX;
        startBearing = (this.app.viewport && this.app.viewport.bearing) || 0;
        this.compassEl.classList.add('active');
        window.addEventListener('pointermove', onCompassMove);
        window.addEventListener('pointerup', onCompassUp);
        window.addEventListener('pointercancel', onCompassCancel);
        window.addEventListener('blur', onCompassCancel);
      });
    }

    // Hook finalize-quality changes to update pre-flight tile estimate and CEP 11 .active fallback
    const syncQualityRadioClasses = (activeValue) => {
      const labels = document.querySelectorAll('.quality-radio-btn');
      labels.forEach(lbl => {
        const input = lbl.querySelector('input[name="finalize-quality-radio"]');
        const isChecked = input ? (activeValue !== undefined ? input.value === activeValue : input.checked) : false;
        lbl.classList.toggle('active', isChecked);
      });
    };
    const qualitySelect = document.getElementById('finalize-quality');
    if (qualitySelect) {
      this._listen(qualitySelect, 'change', () => {
        const matchingRadio = document.querySelector(`input[name="finalize-quality-radio"][value="${qualitySelect.value}"]`);
        if (matchingRadio && !matchingRadio.checked) {
          matchingRadio.checked = true;
        }
        syncQualityRadioClasses(qualitySelect.value);
        this.updateEstimate();
      });
    }

    const qualityRadios = document.querySelectorAll('input[name="finalize-quality-radio"]');
    if (qualityRadios.length) {
      qualityRadios.forEach(radio => {
        this._listen(radio, 'change', (e) => {
          if (e.target.checked) {
            syncQualityRadioClasses(e.target.value);
            if (qualitySelect) {
              qualitySelect.value = e.target.value;
              qualitySelect.dispatchEvent(new Event('change'));
            } else {
              this.updateEstimate();
            }
          }
        });
      });
      syncQualityRadioClasses(qualitySelect ? qualitySelect.value : undefined);
    }

    const finalizeSplit = document.getElementById('finalize-split-group');
    if (finalizeSplit) {
      this._listen(finalizeSplit, 'mouseenter', () => this.updateEstimate());
    }

    // Initial update
    this.update();
  }

  update() {
    if (!this.app.viewport) return;
    const lat = this.app.viewport.centerLat;
    const lng = this.app.viewport.centerLng;
    const zoom = this.app.viewport.zoom;
    const pitch = this.app.viewport.pitch || 0;
    const bearing = this.app.viewport.bearing || 0;

    this.updateScaleBar(lat, zoom);
    this.updateLocationIdentity(lat, lng, zoom);
    this.updateFramingBadge();
    this.updateEstimate();
    this.updateBearing(bearing);
  }

  /**
   * Resolves a continuous unwrapped angle from [0, 360) mod target so CSS transforms
   * and compass needles take the shortest path across 0/360 instead of whipping backwards.
   */
  _resolveContinuousBearing(modBearing) {
    const targetMod = ((Number(modBearing) || 0) % 360 + 360) % 360;
    if (this._continuousBearing === null || this._continuousBearing === undefined || !Number.isFinite(this._continuousBearing)) {
      this._continuousBearing = targetMod;
      return targetMod;
    }
    const prevMod = ((this._continuousBearing % 360) + 360) % 360;
    const shortestDelta = ((targetMod - prevMod + 540) % 360) - 180;
    this._continuousBearing += shortestDelta;
    return this._continuousBearing;
  }

  /**
   * Toggles between flat 2D view (pitch 0 deg) and 3D tilted view (last 3D pitch or 30 deg)
   * while preserving the current bearing rotation.
   */
  togglePitchMode() {
    if (!this.app || !this.app.viewport) return false;
    const currentPitch = Math.max(0, Math.min(45, Number(this.app.viewport.pitch) || 0));
    if (currentPitch > 0.05) {
      this._last3DPitch = currentPitch;
      return this.resetPitch();
    }
    const targetPitch = Math.max(5, Math.min(45, Number(this._last3DPitch) || 30));
    const currentBearing = (this.app.viewport && this.app.viewport.bearing) || 0;
    if (typeof this.app.viewport.setPitch === 'function') {
      this.app.viewport.setPitch(targetPitch);
    }
    this.updatePitch(targetPitch, currentBearing);
    this.update();
    if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
      globalEventBus.emit('ui:status', { message: `3D tilt enabled (${Math.round(targetPitch)}°).`, isError: false });
    }
    return true;
  }

  /**
   * Resets 3D pitch/tilt back to flat 2D (0 deg) while preserving current bearing.
   */
  resetPitch() {
    if (!this.app || !this.app.viewport) return false;
    const currentPitch = Math.max(0, Math.min(45, Number(this.app.viewport.pitch) || 0));
    const currentBearing = (this.app.viewport && this.app.viewport.bearing) || 0;
    if (currentPitch <= 0.05) {
      this._syncResetButtons(0, currentBearing);
      return false;
    }
    this._last3DPitch = currentPitch;
    if (typeof this.app.viewport.setPitch === 'function') {
      this.app.viewport.setPitch(0);
    }
    this.updatePitch(0, currentBearing);
    this.update();
    if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
      globalEventBus.emit('ui:status', { message: '3D tilt reset to flat 2D view (0°).', isError: false });
    }
    return true;
  }

  /**
   * Resets map rotation/bearing back to straight North-up (0 deg) while preserving current pitch.
   */
  resetBearing() {
    if (!this.app || !this.app.viewport) return false;
    const rawB = Number(this.app.viewport.bearing) || 0;
    const modB = ((rawB % 360) + 360) % 360;
    const currentPitch = (this.app.viewport && this.app.viewport.pitch) || 0;
    if (Math.min(modB, 360 - modB) <= 0.05) {
      this._syncResetButtons(currentPitch, 0);
      return false;
    }
    if (typeof this.app.viewport.setBearing === 'function') {
      this.app.viewport.setBearing(0);
    }
    this.updateBearing(0);
    this.update();
    if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
      globalEventBus.emit('ui:status', { message: 'Map orientation straightened to North-up (0°).', isError: false });
    }
    return true;
  }

  _syncResetButtons(pitch, bearing) {
    const p = Math.max(0, Math.min(45, Number(pitch) || 0));
    const b = ((Number(bearing) || 0) % 360 + 360) % 360;
    const isTilted = p > 0.05;
    if (p >= 5) this._last3DPitch = p;
    const isRotated = Math.min(b, 360 - b) > 0.05;
    if (this.resetPitchBtn) {
      this.resetPitchBtn.disabled = false;
      this.resetPitchBtn.setAttribute('aria-pressed', isTilted ? 'true' : 'false');
      this.resetPitchBtn.setAttribute('aria-disabled', 'false');
      const restorePitch = Math.max(5, Math.min(45, Number(this._last3DPitch) || 30));
      this.resetPitchBtn.title = isTilted
        ? 'Return to flat 2D view (Pitch 0°)'
        : `Enable 3D tilted view (${Math.round(restorePitch)}°)`;
      if (this.resetPitchBtn.classList && typeof this.resetPitchBtn.classList.toggle === 'function') {
        this.resetPitchBtn.classList.toggle('is-active', isTilted);
      }
    }
    if (this.resetBearingBtn) {
      this.resetBearingBtn.disabled = !isRotated;
      this.resetBearingBtn.setAttribute('aria-disabled', isRotated ? 'false' : 'true');
      if (this.resetBearingBtn.classList && typeof this.resetBearingBtn.classList.toggle === 'function') {
        this.resetBearingBtn.classList.toggle('is-active', isRotated);
      }
    }
  }

  /**
   * Updates 3D pitch & bearing readouts and applies edge-to-edge perspective + Z rotation.
   */
  updateBearing(bearing) {
    const raw = Number(bearing !== undefined ? bearing : ((this.app.viewport && this.app.viewport.bearing) || 0)) || 0;
    const b = ((raw % 360) + 360) % 360;
    const contB = this._resolveContinuousBearing(b);
    if (this.compassEl) {
      const needle = this.compassEl.querySelector('.compass-needle');
      if (needle) needle.style.transform = `rotate(${-contB}deg)`;
      const label = this.compassEl.querySelector('.compass-label');
      if (label) {
        const rounded = Math.round(b) % 360;
        label.textContent = rounded === 0 ? 'N' : `${rounded}°`;
      }
    }
    this.updatePitch(this.app.viewport ? this.app.viewport.pitch : 0, b);
  }

  updatePitch(pitch, bearingOverride) {
    if (this.pitchValueEl) {
      const rounded = Math.round(pitch || 0);
      this.pitchValueEl.textContent = `${rounded}°`;
    }
    const canvas = document.getElementById('map-canvas');
    const p = Math.max(0, Math.min(45, pitch || 0));
    const rawB = bearingOverride !== undefined
      ? bearingOverride
      : ((this.app.viewport && this.app.viewport.bearing) || (this.app.mapState && this.app.mapState.bearing) || 0);
    const b = ((Number(rawB) || 0) % 360 + 360) % 360;
    const contB = this._resolveContinuousBearing(b);
    this._syncResetButtons(p, b);
    const bearingFromNorth = Math.min(b, 360 - b);
    const is3D = p > 0.05 || bearingFromNorth > 0.05;
    if (this.app.mapRenderer && typeof this.app.mapRenderer.set3DTransform === 'function') {
      if (is3D) {
        if (this._exit3DTimer) {
          clearTimeout(this._exit3DTimer);
          this._exit3DTimer = null;
        }
        this._has3DBufferActive = true;
        this.app.mapRenderer.set3DTransform(true);
      } else if (this._has3DBufferActive && !this._exit3DTimer) {
        // Hysteresis avoids reallocating the 2D/3D backing buffer while crossing Bearing = 0 deg
        this._exit3DTimer = setTimeout(() => {
          this._exit3DTimer = null;
          this._has3DBufferActive = false;
          if (this.app && this.app.mapRenderer && typeof this.app.mapRenderer.set3DTransform === 'function') {
            this.app.mapRenderer.set3DTransform(false);
          }
        }, 220);
      }
    }
    if (canvas) {
      const mapContainer = canvas.parentElement;
      if (is3D) {
        // Frustum matching: maintain 1:1 center scale with optional overscanScale
        const overscanScale = 1.0;
        canvas.style.transformOrigin = 'center center';
        canvas.style.transform = overscanScale !== 1.0
          ? `translate(-50%, -50%) scale(${overscanScale}) rotateX(${p}deg) rotateZ(${-contB}deg)`
          : `translate(-50%, -50%) rotateX(${p}deg) rotateZ(${-contB}deg)`;
        if (mapContainer && this.app.mapState && this.app.mapState.compWidth > 0 && this.app.mapState.frameWidth > 0) {
          const compW = this.app.mapState.compWidth;
          const compH = this.app.mapState.compHeight || 1080;
          const scaleRatio = Math.min(this.app.mapState.frameWidth / compW, this.app.mapState.frameHeight / compH);
          const dZoom = compW * (50 / 36);
          const dynamicPerspective = Math.max(300, Math.round(dZoom * scaleRatio));
          mapContainer.style.perspective = `${dynamicPerspective}px`;
        }
        const vignette = document.getElementById('map-horizon-vignette');
        if (vignette) {
          vignette.style.opacity = '0';
          vignette.style.display = 'none';
        }
      } else {
        this._continuousBearing = 0;
        canvas.style.transformOrigin = 'center center';
        canvas.style.transform = 'translate(-50%, -50%)';
        if (mapContainer) {
          mapContainer.style.perspective = '1000px';
        }
        const vignette = document.getElementById('map-horizon-vignette');
        if (vignette) {
          vignette.style.opacity = '0';
          vignette.style.display = 'none';
        }
      }
    }
  }

  /**
   * Calculates geodesic distance scale bar and renders clean metric increments.
   */
  updateScaleBar(lat, zoom) {
    if (!this.scaleLineEl || !this.scaleTextEl) return;
    if (typeof MercatorProjection === 'undefined' || !MercatorProjection.getMetersPerPixel) return;

    const metersPerPixel = MercatorProjection.getMetersPerPixel(lat, zoom);
    if (!metersPerPixel || metersPerPixel <= 0 || !isFinite(metersPerPixel)) return;

    // Target scale bar width between 60px and 120px (ideal ~90px)
    const targetMeters = metersPerPixel * 90;

    // Standard human-friendly metric intervals
    const intervals = [
      1, 2, 5, 10, 20, 50, 100, 200, 500,
      1000, 2000, 5000, 10000, 20000, 50000,
      100000, 200000, 500000, 1000000, 2000000, 5000000
    ];

    let chosenDistance = intervals[0];
    for (let i = 0; i < intervals.length; i++) {
      if (intervals[i] <= targetMeters) {
        chosenDistance = intervals[i];
      } else {
        break;
      }
    }

    const barWidthPx = Math.max(30, Math.min(140, Math.round(chosenDistance / metersPerPixel)));
    const text = chosenDistance >= 1000
      ? (chosenDistance / 1000) + ' km'
      : chosenDistance + ' m';

    this.scaleLineEl.style.width = barWidthPx + 'px';
    if (this._lastScaleWidth !== barWidthPx) {
      this._lastScaleWidth = barWidthPx;
    }
    if (this._lastScaleText !== text) {
      this._lastScaleText = text;
      this.scaleTextEl.textContent = text;
    }
  }

  /**
   * Resolves place identity: fast offline lookup + debounced reverse geocoding.
   */
  updateLocationIdentity(lat, lng, zoom) {
    if (!this.locationNameEl || !this.locationCoordsEl) return;

    const coordsText = `${lat.toFixed(4)}°, ${lng.toFixed(4)}° • Z: ${zoom.toFixed(1)}`;
    if (this._lastCoordsKey !== coordsText) {
      this._lastCoordsKey = coordsText;
      this.locationCoordsEl.textContent = coordsText;
    }

    // Fast Cache Check
    const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)},${Math.round(zoom)}`;
    if (this._cache.has(cacheKey)) {
      const cached = this._cache.get(cacheKey);
      if (this.locationNameEl.textContent !== cached) this.locationNameEl.textContent = cached;
      return;
    }

    // Immediate offline country estimation throttled to 0.1-deg buckets
    const offlineBucket = `${lat.toFixed(1)},${lng.toFixed(1)}`;
    if (this._lastOfflineKey !== offlineBucket) {
      this._lastOfflineKey = offlineBucket;
      const offlineName = this._resolveOfflineCountry(lat, lng);
      const nextText = offlineName || '';
      if (this.locationNameEl.textContent !== nextText) {
        this.locationNameEl.textContent = nextText;
      }
    }

    // Debounce online reverse geocoding (500ms)
    if (this._reverseTimer) clearTimeout(this._reverseTimer);
    this._reverseTimer = setTimeout(() => {
      this._fetchReverseGeocode(lat, lng, zoom, cacheKey);
    }, 500);
  }

  resolveOfflineCountry(lat, lng) {
    return this._resolveOfflineCountry(lat, lng);
  }

  _resolveOfflineCountry(lat, lng) {
    const resolver = this.app.geographyIdentityResolver;
    if (!resolver || !resolver.countries) return null;

    // Country label/bbox coordinates in country-index-10m.json live in zoom-10 Mercator space (262,144px world)
    if (typeof MercatorProjection !== 'undefined') {
      const point = MercatorProjection.latLngToWorldPoint(lat, lng, 10, 256);
      let bboxMatchIso3 = null;
      let bboxMatchDistSq = Infinity;
      let closestIso3 = null;
      let minDistanceSq = Infinity;
      for (const iso3 in resolver.countries) {
        const country = resolver.countries[iso3];
        if (!country || !country.label || country.label.length < 2) continue;
        let dx = point.x - country.label[0];
        if (dx > 131072) dx -= 262144;
        if (dx < -131072) dx += 262144;
        const dy = point.y - country.label[1];
        const distSq = dx * dx + dy * dy;
        if (Array.isArray(country.bbox) && country.bbox.length >= 4) {
          const [bx0, by0, bx1, by1] = country.bbox;
          const inX = (bx1 - bx0 < 131072) ? (point.x >= bx0 && point.x <= bx1) : (point.x >= bx0 || point.x <= bx1);
          if (inX && point.y >= by0 && point.y <= by1 && distSq < bboxMatchDistSq) {
            bboxMatchDistSq = distSq;
            bboxMatchIso3 = iso3;
          }
        }
        if (distSq < minDistanceSq) {
          minDistanceSq = distSq;
          closestIso3 = iso3;
        }
      }
      if (bboxMatchIso3) {
        const c = resolver.countries[bboxMatchIso3];
        return c.nameLong || c.name || null;
      }
      // Fallback proximity threshold (~7,000px radius in zoom-10 Mercator space ≈ 1,000km; rejects open ocean)
      if (closestIso3 && minDistanceSq < 49000000) {
        const c = resolver.countries[closestIso3];
        return c.nameLong || c.name || null;
      }
    }
    return null;
  }

  async _fetchReverseGeocode(lat, lng, zoom, cacheKey) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem('opengeo_reverse_geocode') === 'false') {
        return;
      }
    } catch (_prefErr) {}

    const now = Date.now();
    if (this._geocodeBackoffUntil && now < this._geocodeBackoffUntil) return;
    if (this._lastGeocodeAt && (now - this._lastGeocodeAt) < 1200) return;

    if (this._activeAbortController) {
      this._activeAbortController.abort();
    }
    const controller = new AbortController();
    this._activeAbortController = controller;
    const signal = controller.signal;
    const geocodeGen = ++this._geocodeGen;
    const timeoutId = setTimeout(() => {
      if (this._activeAbortController === controller) controller.abort();
    }, 5000);

    try {
      const queryZoom = Math.min(18, Math.max(3, Math.round(zoom)));
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}&zoom=${queryZoom}&addressdetails=1`;
      const netCheck = typeof NetworkPolicy !== 'undefined'
        ? NetworkPolicy.validateHttpsUrl(url)
        : { ok: /^https:\/\//i.test(url), url };
      if (!netCheck.ok) return;

      this._lastGeocodeAt = now;
      const maxGeoBytes = typeof NetworkPolicy !== 'undefined' && typeof NetworkPolicy.maxBytes === 'function'
        ? NetworkPolicy.maxBytes(256 * 1024, 256 * 1024) : 256 * 1024;
      const res = await fetch(netCheck.url, { signal, headers: { 'Accept': 'application/json' } });
      if (signal.aborted || geocodeGen !== this._geocodeGen) return;
      if (res.status === 429) {
        this._geocodeBackoffUntil = Date.now() + 30000;
        return;
      }
      if (!res.ok) return;
      if (typeof NetworkPolicy !== 'undefined' && typeof NetworkPolicy.validateFinalUrl === 'function') {
        const finalCheck = NetworkPolicy.validateFinalUrl(netCheck.url, res.url);
        if (!finalCheck.ok) return;
        try {
          if (new URL(finalCheck.url).hostname.toLowerCase() !== 'nominatim.openstreetmap.org') return;
        } catch (_uErr) { return; }
      }
      const rawText = (typeof NetworkPolicy !== 'undefined' && typeof NetworkPolicy.readBoundedText === 'function')
        ? await NetworkPolicy.readBoundedText(res, maxGeoBytes)
        : await res.text();
      if (!rawText || signal.aborted || geocodeGen !== this._geocodeGen) return;
      const data = JSON.parse(rawText);
      if (!data || signal.aborted || geocodeGen !== this._geocodeGen) return;

      const addr = data.address || {};
      const place = addr.city || addr.town || addr.village || addr.municipality || addr.county || addr.state || '';
      const country = addr.country || '';
      let display = '';

      if (place && country && place.toLowerCase() !== country.toLowerCase()) {
        display = `${place}, ${country}`;
      } else if (country) {
        display = country;
      } else if (data.name) {
        display = data.name;
      } else if (data.display_name) {
        display = data.display_name.split(',')[0];
      }

      if (display) {
        // Cache (LRU up to 200 entries)
        if (this._cache.size > 200) {
          const firstKey = this._cache.keys().next().value;
          this._cache.delete(firstKey);
        }
        this._cache.set(cacheKey, display);
        if (this.locationNameEl) {
          this.locationNameEl.textContent = display;
        }
      }
    } catch (e) {
      // Graceful ignore aborts or network limits
    } finally {
      clearTimeout(timeoutId);
      if (this._activeAbortController === controller) {
        this._activeAbortController = null;
      }
    }
  }

  /**
   * Updates AE composition framing badge with resolution and aspect ratio.
   */
  updateFramingBadge() {
    if (!this.framingBadgeEl) return;
    const session = this.app.session;
    const width = (session && session.compSettings && session.compSettings.width) ||
                  (session && session.composition && session.composition.width) ||
                  (session && session.mapState && session.mapState.compWidth) || 1920;
    const height = (session && session.compSettings && session.compSettings.height) ||
                   (session && session.composition && session.composition.height) ||
                   (session && session.mapState && session.mapState.compHeight) || 1080;

    let ratioName = 'Custom';
    const aspect = width / height;
    if (Math.abs(aspect - 16 / 9) < 0.02) {
      ratioName = '16:9';
    } else if (Math.abs(aspect - 9 / 16) < 0.02) {
      ratioName = '9:16';
    } else if (Math.abs(aspect - 1) < 0.02) {
      ratioName = '1:1';
    } else if (Math.abs(aspect - 21 / 9) < 0.05 || (width === 3440 && height === 1440) || (width === 2560 && height === 1080)) {
      ratioName = '21:9';
    } else if (Math.abs(aspect - 4 / 3) < 0.02) {
      ratioName = '4:3';
    } else if (width === 2048 && height === 1080) {
      ratioName = '2K';
    }

    const is4K = width >= 3840 || height >= 2160;
    const badgeText = `${ratioName} • ${width}×${height}${is4K ? ' (4K UHD)' : ''}`;
    if (this._lastFramingText !== badgeText) {
      this._lastFramingText = badgeText;
      this.framingBadgeEl.textContent = badgeText;
    }
  }

  /**
   * Pre-flight estimation of tiles & download size before Finalize execution.
   */
  updateEstimate() {
    if (!this.estimateBadgeEl) return;
    const qualitySelect = document.getElementById('finalize-quality');
    const quality = qualitySelect ? qualitySelect.value : 'normal';
    const offset = { normal: 0, high: 1, ultra: 2 }[quality] || 0;

    const session = this.app.session;
    const width = (session && session.composition && session.composition.width) ||
      (session && session.mapState && session.mapState.compWidth) ||
      (session && session.compSettings && session.compSettings.width) ||
      1920;
    const height = (session && session.composition && session.composition.height) ||
      (session && session.mapState && session.mapState.compHeight) ||
      (session && session.compSettings && session.compSettings.height) ||
      1080;
    const tileSize = (this.app.viewport && this.app.viewport.tileSize) || 256;
    const estimateKey = `${quality}|${width}|${height}|${tileSize}`;
    if (this._lastEstimateKey === estimateKey) return;
    this._lastEstimateKey = estimateKey;

    // Approximate viewport tile coverage for current frame + 1 gutter tile margin
    const cols = Math.ceil(width / tileSize * Math.pow(2, offset)) + 2;
    const rows = Math.ceil(height / tileSize * Math.pow(2, offset)) + 2;
    const estTiles = cols * rows;
    const estMB = (estTiles * 0.024).toFixed(1); // ~24KB per compressed tile

    while (this.estimateBadgeEl.firstChild) {
      this.estimateBadgeEl.removeChild(this.estimateBadgeEl.firstChild);
    }
    const spanAction = document.createElement('span');
    spanAction.className = 'est-action';
    spanAction.textContent = 'Finalize:';

    const spanTiles = document.createElement('span');
    spanTiles.className = 'est-tiles';
    spanTiles.textContent = `~${estTiles} tiles`;

    const spanDot = document.createElement('span');
    spanDot.className = 'est-dot';
    spanDot.textContent = '•';

    const spanSize = document.createElement('span');
    spanSize.className = 'est-size';
    spanSize.textContent = `~${estMB} MB`;

    const spanQuality = document.createElement('span');
    spanQuality.className = 'est-quality';
    spanQuality.textContent = `(${quality.toUpperCase()})`;

    this.estimateBadgeEl.appendChild(spanAction);
    this.estimateBadgeEl.appendChild(spanTiles);
    this.estimateBadgeEl.appendChild(spanDot);
    this.estimateBadgeEl.appendChild(spanSize);
    this.estimateBadgeEl.appendChild(spanQuality);
  }

  dispose() {
    if (this._reverseTimer) {
      clearTimeout(this._reverseTimer);
      this._reverseTimer = null;
    }
    this._geocodeGen++;
    if (this._exit3DTimer) {
      clearTimeout(this._exit3DTimer);
      this._exit3DTimer = null;
    }
    this._has3DBufferActive = false;
    if (this._activeAbortController) {
      this._activeAbortController.abort();
      this._activeAbortController = null;
    }
    if (Array.isArray(this._domCleanups)) {
      this._domCleanups.splice(0).forEach(fn => { try { fn(); } catch (_err) {} });
    }
    this._cache.clear();
    this._bound = false;
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = LocationHudController;

if (typeof window !== 'undefined') window.LocationHudController = LocationHudController;
