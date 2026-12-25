/**
 * OpenGeo — CameraMotionModal (Ring 2: 13-camera-motion-studio)
 *
 * Calibrated studio orchestrator for ready-made 5-DOF camera presets,
 * non-destructive Start (A) / End (B) shot capture, live AE timeline readout,
 * and atomic After Effects keyframe or marker injection.
 */
(function () {
  'use strict';

  function getCatalog() {
    return typeof CameraMotionCatalog !== 'undefined' ? CameraMotionCatalog : (typeof window !== 'undefined' ? window.CameraMotionCatalog : null);
  }
  function getGenerator() {
    return typeof CameraMotionGenerator !== 'undefined' ? CameraMotionGenerator : (typeof window !== 'undefined' ? window.CameraMotionGenerator : null);
  }
  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }
  function normBearing(deg) {
    return Math.round((((Number(deg) || 0) % 360) + 360) % 360);
  }
  function fmtShot(shot) {
    if (!shot) return '0.00, 0.00 · Z4.0';
    return `${Number(shot.lat).toFixed(2)}, ${Number(shot.lng).toFixed(2)} · Z${Number(shot.zoom).toFixed(1)} · P${Math.round(Number(shot.pitch) || 0)}° · B${normBearing(shot.bearing)}°`;
  }

  class CameraMotionModal {
    constructor(app) {
      this.app = app || {};
      this.ctx = (app && app.systemContext && typeof app.systemContext.createFacade === 'function')
        ? app.systemContext.createFacade()
        : (app && app.systemContext ? app.systemContext : null);
      this.isOpen = false; this._bound = false; this._cleanups = []; this._flashTimers = {};
      this._category = 'all'; this._stageMode = 'frameA'; this._mapTool = 'drag';
      this._activeShot = 'A'; this._shotASet = false; this._shotBSet = false; this._lastCompId = null;
      this._aeMeta = { compTime: 0, keyCount: 0, width: 1920, height: 1080, controlMode: 'static' };
      this._playing = false; this._playRaf = null; this._playStartTs = 0; this._playProgress = 0;
      this._mainPreviewTimer = null; this._mainPreviewRestore = null; this._openTimers = [];
      this._currentPlan = null; this._features = []; this._previousFocus = null;
      this.state = {
        presetId: 'cinematic-push-in', anchorRole: 'end', framingStyle: 'chase',
        duration: 4.0, strength: 1.8, tilt: 32, orbitDeg: 10, dip: 1.0, easingId: 'cinematic',
        controlMode: 'keyframes', applyMode: 'replace-all', addMarkers: true, featureId: '',
        shotA: { lat: 36.75, lng: 3.05, zoom: 6, pitch: 0, bearing: 0, label: 'Current View' },
        shotB: { lat: 38.0, lng: 5.5, zoom: 6, pitch: 24, bearing: 0, label: 'Destination B' },
        thumbA: '', thumbB: ''
      };
      this.canvasView = typeof CameraMotionCanvasView !== 'undefined' ? new CameraMotionCanvasView(this) : null;
      this.bind();
    }

    _el(id) { return typeof document !== 'undefined' ? document.getElementById(id) : null; }
    _setVal(id, v) { const el = this._el(id); if (el) el.value = String(v); }
    _listen(el, evt, fn, opts) {
      if (!el) return;
      el.addEventListener(evt, fn, opts);
      this._cleanups.push(() => el.removeEventListener(evt, fn, opts));
    }
    _toast(msg, level) {
      if (this.ctx && typeof this.ctx.toast === 'function') this.ctx.toast(msg, level || 'info');
    }

    getAnchorMode() {
      const cat = getCatalog();
      const preset = cat ? cat.getPreset(this.state.presetId) : null;
      return (preset && preset.anchorMode) || 'single';
    }
    getActiveShot() { return this._activeShot === 'B' ? 'B' : 'A'; }
    getStageMode() { return this._stageMode || 'frameA'; }
    getCurrentPlan() { return this._currentPlan; }

    bind() {
      if (this._bound || typeof document === 'undefined') return;
      this.modal = this._el('camera-motion-modal');
      this.panel = this._el('cm-panel');
      this.dockBtn = this._el('camera-motion-btn');
      if (!this.modal && !this.dockBtn) return;
      this._bound = true;

      const onClick = (id, fn) => this._listen(this._el(id), 'click', fn);
      const clickMap = [
        ['cm-close-btn', () => this.close()],
        ['cm-cancel-btn', () => this.close()],
        ['cm-reset-btn', () => { this._applyPresetDefaults(this.state.presetId); this._rebuildPlan(false); }],
        ['cm-apply-btn', () => this._applyToAE()],
        ['cm-preview-main-btn', () => this._previewOnMainMap()],
        ['cm-play-btn', () => this._togglePlayback()],
        ['cm-role-end', () => this._setAnchorRole('end')],
        ['cm-role-start', () => this._setAnchorRole('start')],
        ['cm-stage-a', () => this.setStageMode('frameA')],
        ['cm-stage-b', () => this.setStageMode('frameB')],
        ['cm-stage-map', () => this.setStageMode('map')],
        ['cm-map-drag', () => this._setMapTool('drag')],
        ['cm-map-place-a', () => this._setMapTool('A')],
        ['cm-map-place-b', () => this._setMapTool('B')],
        ['cm-swap-ab', () => this._swapShots()],
        ['cm-from-ae-keys', () => this._importFromAeKeys()],
        ['cm-shot-a-card', (e) => { if (!e.target.closest('select,button')) this.setStageMode('frameA'); }],
        ['cm-shot-b-card', (e) => { if (!e.target.closest('select,button')) this.setStageMode('frameB'); }],
        ['cm-zoom-in', () => { if (this.canvasView) this.canvasView.zoomBy(0.65); }],
        ['cm-zoom-out', () => { if (this.canvasView) this.canvasView.zoomBy(-0.65); }],
        ['cm-reset-3d-btn', () => { if (this.canvasView) this.canvasView.resetOrientation(); }],
        ['cm-fit-btn', () => { this._stopPlayback(); if (this.canvasView && this._currentPlan) this.canvasView.fitKeyframes(this._currentPlan.keyframes); }],
        ['cm-mode-keyframes', () => this._setControlMode('keyframes')],
        ['cm-mode-markers', () => this._setControlMode('markers')]
      ];
      this._listen(this.dockBtn, 'click', () => this.open());
      this._listen(this.modal, 'click', (e) => { if (e.target === this.modal) this.close(); });
      for (let i = 0; i < clickMap.length; i++) onClick(clickMap[i][0], clickMap[i][1]);

      this._listen(this._el('cm-scene-a'), 'change', (e) => this._assignShotFromFeatureId('A', e.target.value, true));
      this._listen(this._el('cm-scene-b'), 'change', (e) => this._assignShotFromFeatureId('B', e.target.value, true));
      this._listen(this._el('cm-feature-select'), 'change', (e) => { this.state.featureId = e.target.value; this._rebuildPlan(true); });
      this._listen(this._el('cm-framing-group'), 'click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('[data-framing]') : null;
        if (!btn) return;
        this.state.framingStyle = btn.getAttribute('data-framing') || 'chase';
        this._syncFramingButtons();
        this._rebuildPlan(false);
      });

      const bindShotAxis = (id, key) => this._listen(this._el(id), 'input', (e) => {
        const target = this.getActiveShot();
        const gen = getGenerator();
        let v = Number(e.target.value) || 0;
        if (key === 'zoom') v = gen ? gen.clampZoom(v) : v;
        else if (key === 'pitch') v = gen ? gen.clampPitch(v) : Math.max(0, Math.min(45, v));
        else if (key === 'bearing') v = gen ? gen.normalizeBearing(v) : v;
        const next = Object.assign({}, target === 'B' ? this.state.shotB : this.state.shotA, { [key]: v });
        if (target === 'B') { this.state.shotB = next; this._shotBSet = true; } else { this.state.shotA = next; this._shotASet = true; }
        if (this.canvasView) this.canvasView.focusShot(next);
        this._syncShotCards();
        this._rebuildPlan(false);
      });
      bindShotAxis('cm-shot-zoom', 'zoom');
      bindShotAxis('cm-shot-pitch', 'pitch');
      bindShotAxis('cm-shot-bearing', 'bearing');

      this._listen(this._el('cm-scrub-slider'), 'input', (e) => {
        this._stopPlayback();
        this._playProgress = Math.max(0, Math.min(1, Number(e.target.value) / 1000));
        this._renderPreviewAtProgress(this._playProgress, true);
      });
      this._listen(this._el('cm-duration'), 'input', (e) => { this.state.duration = Math.max(0.4, Math.min(30, Number(e.target.value) || 3.5)); this._syncAeTimelineLabel(); this._rebuildPlan(false); });
      this._listen(this._el('cm-strength'), 'input', (e) => { this.state.strength = Number(e.target.value) || 0; this._rebuildPlan(false); });
      this._listen(this._el('cm-tilt'), 'input', (e) => { this.state.tilt = Math.max(0, Math.min(45, Number(e.target.value) || 0)); this._rebuildPlan(false); });
      this._listen(this._el('cm-orbit'), 'input', (e) => { this.state.orbitDeg = Math.max(-360, Math.min(360, Number(e.target.value) || 0)); this._rebuildPlan(false); });
      this._listen(this._el('cm-dip'), 'input', (e) => {
        const pct = Math.max(0, Math.min(150, Number(e.target.value) || 0));
        this.state.dip = pct / 100;
        const lbl = this._el('cm-dip-val'); if (lbl) lbl.textContent = pct + '%';
        this._rebuildPlan(false);
      });
      this._listen(this._el('cm-easing-select'), 'change', (e) => { this.state.easingId = e.target.value; this._rebuildPlan(false); });
      this._listen(this._el('cm-apply-mode'), 'change', (e) => { this.state.applyMode = e.target.value; });
      this._listen(this._el('cm-add-markers'), 'change', (e) => { this.state.addMarkers = !!e.target.checked; });

      const searchInput = this._el('cm-search-input');
      if (searchInput) {
        this._listen(searchInput, 'input', (e) => this._handleSearch(e.target.value));
        this._listen(searchInput, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this._handleSearch(searchInput.value, true); } });
      }
      this._listen(document, 'keydown', (e) => {
        if (!this.isOpen || e.key !== 'Escape') return;
        const dlg = this._el('opengeo-dialog');
        if (dlg && dlg.classList.contains('visible')) return;
        e.preventDefault(); this.close();
      });

      this._renderCategoryTabs();
      this._populateEasingSelect();
      if (this.canvasView) this.canvasView.bind(this._el('cm-canvas-pane'), this._el('cm-canvas'));
      if (this.ctx && this.ctx.studios && typeof this.ctx.studios.register === 'function') this.ctx.studios.register('camera-motion', this);
    }

    open(options) {
      if (!this.modal) return;
      this._previousFocus = document.activeElement;
      const compId = this.ctx && this.ctx.comp && this.ctx.comp.getActiveId();
      const compChanged = compId !== this._lastCompId;
      if (compChanged) { this._shotASet = false; this._shotBSet = false; this._lastCompId = compId; this.state.thumbA = ''; this.state.thumbB = ''; this._stageMode = 'frameA'; }
      if (!this._shotASet) this._readMainCameraIntoShotA();
      this._refreshSceneFeatures();
      const sz = this.ctx && this.ctx.comp && typeof this.ctx.comp.getSize === 'function' ? this.ctx.comp.getSize() : null;
      const cw = (sz && sz.width) || this._aeMeta.width || 1920; const ch = (sz && sz.height) || this._aeMeta.height || 1080;
      if (this.canvasView) this.canvasView.setCompSize(cw, ch);
      const gen = getGenerator();
      if (!this._shotBSet && gen && typeof gen.createDefaultShotB === 'function') this.state.shotB = gen.createDefaultShotB(this.state.shotA, this._features, cw, ch);
      if (!this._hasOpenedOnce || compChanged || (options && options.presetId)) {
        this._applyPresetDefaults((options && options.presetId) || this.state.presetId);
        this._hasOpenedOnce = true;
      }
      if (this.getAnchorMode() === 'single') { this._stageMode = 'frameA'; this._activeShot = 'A'; }
      this.isOpen = true;
      this.modal.classList.add('visible');
      this.modal.setAttribute('aria-hidden', 'false');
      if (this.panel && typeof this.panel.focus === 'function') this.panel.focus();
      this._renderPresetList(); this._syncContextualBars(); this._syncStageModeUI(); this._rebuildPlan(false); this._syncAeTimelineInfo();
      this._clearOpenTimers();
      if (this.canvasView) {
        const t1 = setTimeout(() => {
          if (!this.isOpen) return;
          this.canvasView.resize();
          if (this._stageMode === 'map' && this._currentPlan) this.canvasView.fitKeyframes(this._currentPlan.keyframes);
          else this.canvasView.focusShot(this._stageMode === 'frameB' ? this.state.shotB : this.state.shotA);
          if (typeof this.canvasView.requestTilesNow === 'function') this.canvasView.requestTilesNow();
        }, 20);
        this._openTimers.push(t1);
      }
      if (typeof lucide !== 'undefined') this._openTimers.push(setTimeout(() => lucide.createIcons({ root: this.modal }), 0));
    }

    _clearOpenTimers() {
      if (!Array.isArray(this._openTimers)) return;
      while (this._openTimers.length) clearTimeout(this._openTimers.pop());
    }

    close() {
      this._clearOpenTimers();
      this._stopPlayback(); this._stopMainPreview(); this.clearPickMode(); this.isOpen = false;
      if (this.modal) { this.modal.classList.remove('visible'); this.modal.setAttribute('aria-hidden', 'true'); }
      if (this._previousFocus && typeof this._previousFocus.focus === 'function') { try { this._previousFocus.focus(); } catch (_e) {} }
      this._previousFocus = null;
    }

    onCanvasCameraChanged(framedShot, settled) {
      if (!framedShot) return;
      const hud = this._el('cm-hud-pill'); if (hud) hud.textContent = fmtShot(framedShot);
      if (this._playing || this.getAnchorMode() === 'feature') return;
      if (this._stageMode === 'frameA') {
        this.state.shotA = Object.assign({}, this.state.shotA, framedShot);
        this._shotASet = true;
        if (settled && this.canvasView && typeof this.canvasView.captureSnapshot === 'function') this.state.thumbA = this.canvasView.captureSnapshot();
        this._rebuildPlan(false);
      } else if (this._stageMode === 'frameB') {
        this.state.shotB = Object.assign({}, this.state.shotB, framedShot);
        this._shotBSet = true;
        if (settled && this.canvasView && typeof this.canvasView.captureSnapshot === 'function') this.state.thumbB = this.canvasView.captureSnapshot();
        this._rebuildPlan(false);
      }
    }

    _setMapTool(tool) {
      this._mapTool = (tool === 'A' || tool === 'B') ? tool : 'drag';
      const setA = (id, on) => { const el = this._el(id); if (el) el.classList.toggle('active', on); };
      setA('cm-map-drag', this._mapTool === 'drag');
      setA('cm-map-place-a', this._mapTool === 'A');
      setA('cm-map-place-b', this._mapTool === 'B');
      if (this.canvasView) this.canvasView.setPickMode(this._mapTool === 'drag' ? null : this._mapTool);
    }

    clearPickMode() { this._setMapTool('drag'); }

    setStageMode(mode, opts) {
      const next = (mode === 'frameB' || mode === 'map') ? mode : 'frameA';
      this._stopPlayback();
      const prev = this._stageMode;
      if (this.canvasView && typeof this.canvasView.captureSnapshot === 'function') {
        if (prev === 'frameA') this.state.thumbA = this.canvasView.captureSnapshot() || this.state.thumbA;
        else if (prev === 'frameB') this.state.thumbB = this.canvasView.captureSnapshot() || this.state.thumbB;
      }
      if (next === 'frameB' && this.getAnchorMode() === 'single') this._promoteSingleToDualIfNeeded('B');
      this._stageMode = next;
      if (next === 'frameA' || next === 'frameB') this._activeShot = next === 'frameB' ? 'B' : 'A';
      if (next !== 'map') this._setMapTool('drag');

      const keepCam = !!(opts && opts.keepCamera);
      if (next === 'frameA') {
        if (!keepCam && this.canvasView) this.canvasView.focusShot(this.state.shotA);
      } else if (next === 'frameB') {
        if (!this._shotBSet && this.canvasView) {
          this.state.shotB = Object.assign({}, this.state.shotB, this.canvasView.getFramedShot(), { label: 'End Shot B' });
          this._shotBSet = true;
          if (typeof this.canvasView.captureSnapshot === 'function') this.state.thumbB = this.canvasView.captureSnapshot() || this.state.thumbB;
        } else if (!keepCam && this.canvasView) {
          this.canvasView.focusShot(this.state.shotB);
        }
      } else if (next === 'map') {
        this._setMapTool('drag');
        if (!keepCam && this.canvasView && this._currentPlan) this.canvasView.fitKeyframes(this._currentPlan.keyframes);
      }

      this._syncStageModeUI();
      this._rebuildPlan(false);
    }

    _syncStageModeUI() {
      const m = this._stageMode;
      const setA = (id, on) => { const el = this._el(id); if (el) el.classList.toggle('active', on); };
      setA('cm-stage-a', m === 'frameA'); setA('cm-stage-b', m === 'frameB'); setA('cm-stage-map', m === 'map');
      const mt = this._el('cm-map-tools'); if (mt) mt.style.display = m === 'map' ? 'inline-flex' : 'none';
      const badge = this._el('cm-live-badge');
      if (badge) {
        if (this._playing) {
          badge.className = 'cm-live-badge mode-play';
          badge.textContent = 'PREVIEW — Playing motion path';
        } else if (m === 'frameB') {
          badge.className = 'cm-live-badge mode-b';
          badge.textContent = 'LIVE · End B — Pan, zoom, right-drag tilt or dbl-click to frame';
        } else if (m === 'map') {
          badge.className = 'cm-live-badge mode-map';
          badge.textContent = 'MAP PINS — Drag A/B pins · Dbl-click pin to frame · Pan freely';
        } else {
          badge.className = 'cm-live-badge mode-a';
          const lbl = this.getAnchorMode() === 'single' ? 'Target Frame' : 'Start A';
          badge.textContent = `LIVE · ${lbl} — Pan, zoom, right-drag tilt or dbl-click to frame`;
        }
      }
      const edTitle = this._el('cm-editor-title');
      if (edTitle) edTitle.textContent = this._activeShot === 'B' ? 'Fine-Tune End B' : (this.getAnchorMode() === 'single' ? 'Fine-Tune Target' : 'Fine-Tune Start A');
      if (this.canvasView && typeof this.canvasView.scheduleRender === 'function') this.canvasView.scheduleRender();
    }

    _flashCard(target) {
      const id = target === 'B' ? 'cm-shot-b-card' : 'cm-shot-a-card';
      const cls = target === 'B' ? 'cm-shot-flash-b' : 'cm-shot-flash-a';
      const el = this._el(id); if (!el) return;
      if (this._flashTimers[id]) clearTimeout(this._flashTimers[id]);
      el.classList.add(cls);
      this._flashTimers[id] = setTimeout(() => { el.classList.remove(cls); delete this._flashTimers[id]; }, 450);
    }

    _promoteSingleToDualIfNeeded(target) {
      if (this.getAnchorMode() === 'single' && target === 'B') {
        const keepDuration = this.state.duration;
        this._applyPresetDefaults('parabolic-fly-to');
        this.state.duration = keepDuration;
        this._setVal('cm-duration', keepDuration);
        this._renderPresetList();
        this._syncContextualBars();
        this._toast('Switched to Parabolic Fly-To for custom Start A -> End B.', 'info');
      }
    }

    setShotCoord(target, lat, lng) {
      const gen = getGenerator();
      const cleanLat = gen ? gen.clampLat(lat) : lat;
      const cleanLng = gen ? gen.clampLng(lng) : lng;
      if (target === 'B') {
        this.state.shotB = Object.assign({}, this.state.shotB, { lat: cleanLat, lng: cleanLng });
        this._shotBSet = true;
        this._promoteSingleToDualIfNeeded('B');
      } else {
        this.state.shotA = Object.assign({}, this.state.shotA, { lat: cleanLat, lng: cleanLng });
        this._shotASet = true;
      }
      this._activeShot = target === 'B' ? 'B' : 'A';
      this._syncShotCards();
      this._rebuildPlan(false);
    }

    _readMainCameraIntoShotA() {
      const vp = this.ctx && this.ctx.camera && typeof this.ctx.camera.getViewport === 'function'
        ? this.ctx.camera.getViewport() : null;
      if (!vp) return;
      const exactCompZoom = (this.ctx && this.ctx.comp && typeof this.ctx.comp.getCompZoom === 'function')
        ? Number(this.ctx.comp.getCompZoom())
        : (Number(vp.zoom) || 5);
      this.state.shotA = {
        lat: Number(vp.centerLat) || 36.75,
        lng: Number(vp.centerLng) || 3.05,
        zoom: Number(exactCompZoom.toFixed(3)),
        pitch: Number(vp.pitch) || 0,
        bearing: Number(vp.bearing) || 0,
        label: 'Current View'
      };
    }

    async _syncAeTimelineInfo() {
      const infoEl = this._el('cm-ae-timeline-info');
      const compId = this.ctx && this.ctx.comp && this.ctx.comp.getActiveId();
      if (!compId || !this.ctx || !this.ctx.bridge) {
        if (infoEl) infoEl.textContent = 'AE Playhead: -- · Open comp to sync';
        return;
      }
      try {
        const res = await this.ctx.bridge.invoke('camera.readKeyframes', { compId }, { timeoutMs: 8000 });
        if (!res) return;
        this._aeMeta = {
          compTime: Number(res.compTime) || 0,
          keyCount: Array.isArray(res.keyframes) ? res.keyframes.length : 0,
          width: Number(res.width) || 1920,
          height: Number(res.height) || 1080,
          controlMode: res.controlMode || 'static'
        };
        if (this.canvasView) this.canvasView.setCompSize(this._aeMeta.width, this._aeMeta.height);
        this._syncAeTimelineLabel();
      } catch (_err) {
        if (infoEl) infoEl.textContent = 'AE Playhead: unavailable';
      }
    }

    _syncAeTimelineLabel() {
      const infoEl = this._el('cm-ae-timeline-info');
      if (!infoEl) return;
      const t0 = this._aeMeta.compTime;
      const modeTag = this._aeMeta.controlMode === 'markers'
        ? 'Markers'
        : (this._aeMeta.controlMode === 'keyframes-linked' ? `${this._aeMeta.keyCount} keys (Linked)` : `${this._aeMeta.keyCount} keys`);
      infoEl.textContent = `AE: ${t0.toFixed(2)}s -> ${(t0 + this.state.duration).toFixed(2)}s · ${modeTag} · ${this._aeMeta.width}x${this._aeMeta.height}`;
    }

    _setControlMode(mode) {
      this.state.controlMode = mode === 'markers' ? 'markers' : 'keyframes';
      const isMarkers = this.state.controlMode === 'markers';
      const bk = this._el('cm-mode-keyframes'); const bm = this._el('cm-mode-markers');
      if (bk) bk.classList.toggle('active', !isMarkers); if (bm) bm.classList.toggle('active', isMarkers);
      const hint = this._el('cm-mode-hint');
      if (hint) hint.textContent = isMarkers ? 'Zero keyframes · Drag CAM IN / CAM OUT markers in AE to retime' : 'Native AE keyframes · Graph Editor & chained moves';
      const applyField = this._el('cm-apply-mode-field'); if (applyField) applyField.classList.toggle('cm-field-disabled', isMarkers);
      const applySel = this._el('cm-apply-mode'); if (applySel) applySel.disabled = isMarkers;
      const mkCheck = this._el('cm-add-markers'); if (mkCheck) { if (isMarkers) mkCheck.checked = true; mkCheck.disabled = isMarkers; }
      const mkRow = this._el('cm-markers-row'); if (mkRow) mkRow.classList.toggle('cm-field-disabled', isMarkers);
    }

    _refreshSceneFeatures() {
      this._features = this.ctx && this.ctx.features && typeof this.ctx.features.list === 'function' ? this.ctx.features.list() : [];
      const fillSelect = (id, placeholder) => {
        const sel = this._el(id); if (!sel) return;
        while (sel.firstChild) sel.removeChild(sel.firstChild);
        const defOpt = createEl('option', '', this._features.length ? placeholder : 'No scene features found');
        defOpt.value = ''; sel.appendChild(defOpt);
        this._features.forEach((f) => { const o = createEl('option', '', `${f.name || f.id} (${f.type || 'feature'})`); o.value = String(f.id); sel.appendChild(o); });
      };
      fillSelect('cm-scene-a', 'From scene...'); fillSelect('cm-scene-b', 'From scene...'); fillSelect('cm-feature-select', 'Choose target feature...');
      const fs = this._el('cm-feature-select');
      if (fs && this._features.length && !this.state.featureId) { this.state.featureId = String(this._features[0].id); fs.value = this.state.featureId; }
    }

    _renderCategoryTabs() {
      const box = this._el('cm-cat-tabs');
      const cat = getCatalog();
      if (!box || !cat) return;
      while (box.firstChild) box.removeChild(box.firstChild);
      const cats = cat.listCategories();
      for (let i = 0; i < cats.length; i++) {
        const c = cats[i];
        const btn = createEl('button', 'cm-cat-btn' + (this._category === c.id ? ' active' : ''), c.label);
        btn.type = 'button';
        btn.title = 'Filter ' + c.label + ' presets';
        btn.setAttribute('aria-label', btn.title);
        btn.addEventListener('click', () => { this._category = c.id; this._renderCategoryTabs(); this._renderPresetList(); });
        box.appendChild(btn);
      }
    }

    _renderPresetList() {
      const list = this._el('cm-preset-list'); const cat = getCatalog();
      if (!list || !cat) return;
      while (list.firstChild) list.removeChild(list.firstChild);
      const presets = cat.listPresets(this._category);
      for (let i = 0; i < presets.length; i++) {
        const p = presets[i];
        const btn = createEl('button', 'cm-preset-card' + (this.state.presetId === p.id ? ' active' : ''));
        btn.type = 'button'; btn.title = p.description; btn.setAttribute('aria-label', p.name);
        const glyph = createEl('span', 'cm-preset-glyph');
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18');
        svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '2');
        const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        pathEl.setAttribute('d', p.svgPath || 'M3 16 Q12 4 21 16'); svg.appendChild(pathEl); glyph.appendChild(svg);
        const info = createEl('div', 'cm-preset-info');
        const top = createEl('div', 'cm-preset-top');
        top.appendChild(createEl('span', 'cm-preset-name', p.name));
        top.appendChild(createEl('span', 'cm-preset-badge', p.badge));
        info.appendChild(top); info.appendChild(createEl('span', 'cm-preset-desc', p.description));
        btn.appendChild(glyph); btn.appendChild(info);
        btn.addEventListener('click', () => {
          this._stopPlayback();
          this._applyPresetDefaults(p.id);
          if (this.getAnchorMode() === 'single' && this._stageMode === 'frameB') { this._stageMode = 'frameA'; this._activeShot = 'A'; }
          this._renderPresetList(); this._syncContextualBars(); this._syncStageModeUI(); this._rebuildPlan(false);
        });
        list.appendChild(btn);
      }
    }

    _populateEasingSelect() {
      const sel = this._el('cm-easing-select'); const cat = getCatalog();
      if (!sel || !cat) return;
      while (sel.firstChild) sel.removeChild(sel.firstChild);
      cat.listEasingProfiles().forEach((pr) => { const o = createEl('option', '', pr.label); o.value = pr.id; sel.appendChild(o); });
      sel.value = this.state.easingId;
    }

    _applyPresetDefaults(presetId) {
      const cat = getCatalog(); if (!cat) return;
      const p = cat.getPreset(presetId);
      Object.assign(this.state, {
        presetId: p.id, anchorRole: p.defaultAnchorRole === 'start' ? 'start' : 'end',
        duration: p.defaultDuration, strength: p.defaultStrength, tilt: p.defaultTilt,
        orbitDeg: p.defaultOrbitDeg, dip: p.defaultDip, easingId: p.easingId
      });
      this._setVal('cm-duration', p.defaultDuration); this._setVal('cm-strength', p.defaultStrength);
      this._setVal('cm-tilt', p.defaultTilt); this._setVal('cm-orbit', p.defaultOrbitDeg);
      this._setVal('cm-dip', Math.round(p.defaultDip * 100)); this._setVal('cm-easing-select', p.easingId);
      const dipVal = this._el('cm-dip-val'); if (dipVal) dipVal.textContent = Math.round(p.defaultDip * 100) + '%';
      const badge = this._el('cm-header-badge'); if (badge) badge.textContent = p.badge;
      const strLbl = this._el('cm-strength-label'); if (strLbl) strLbl.textContent = p.id === 'frame-region' ? 'Padding (0.05-0.35)' : 'Zoom Delta';
      const orbLbl = this._el('cm-orbit-label'); if (orbLbl) orbLbl.textContent = p.id === 'hero-orbit' ? 'Orbit Sweep (°)' : 'Bearing (°)';
      this._setAnchorRole(this.state.anchorRole, true); this._setControlMode(this.state.controlMode);
      this._syncFramingButtons(); this._syncAeTimelineLabel();
    }

    _syncContextualBars() {
      const mode = this.getAnchorMode();
      const show = (id, on) => { const el = this._el(id); if (el) el.style.display = on ? '' : 'none'; };
      const setText = (id, t) => { const el = this._el(id); if (el) el.textContent = t; };
      show('cm-unified-ab-bar', mode !== 'feature');
      show('cm-single-bar', mode === 'single');
      show('cm-dual-actions', mode === 'dual');
      show('cm-feature-bar', mode === 'feature');
      show('cm-shot-cards', mode !== 'feature');
      show('cm-shot-b-card', mode === 'dual');
      show('cm-map-place-b', mode === 'dual');
      show('cm-search-wrap', mode !== 'feature');
      show('cm-dip-field', mode === 'dual' || this.state.presetId === 'frame-region');
      setText('cm-stage-a-label', mode === 'dual' ? '1. Start A' : 'Target Frame');
      setText('cm-stage-b-label', mode === 'dual' ? '2. End B' : '+ End B');
      setText('cm-card-a-title', mode === 'dual' ? 'Start · A' : 'Target Frame');
      this._syncStageModeUI();
      this._syncShotCards();
    }

    _syncFramingButtons() {
      const group = this._el('cm-framing-group');
      if (!group) return;
      const btns = group.querySelectorAll('[data-framing]');
      for (let i = 0; i < btns.length; i++) btns[i].classList.toggle('active', btns[i].getAttribute('data-framing') === this.state.framingStyle);
    }

    _setAnchorRole(role, silent) {
      this.state.anchorRole = role === 'start' ? 'start' : 'end';
      const re = this._el('cm-role-end'); const rs = this._el('cm-role-start');
      if (re) re.classList.toggle('active', this.state.anchorRole === 'end');
      if (rs) rs.classList.toggle('active', this.state.anchorRole === 'start');
      if (!silent) this._rebuildPlan(false);
    }

    _swapShots() {
      const tmpS = this.state.shotA; this.state.shotA = this.state.shotB; this.state.shotB = tmpS;
      const tmpT = this.state.thumbA; this.state.thumbA = this.state.thumbB; this.state.thumbB = tmpT;
      this._shotASet = true;
      this._shotBSet = true;
      this._syncShotCards();
      this._rebuildPlan(false);
    }

    _assignShotFromFeatureId(target, featureId, focusMap) {
      if (!featureId) return;
      const gen = getGenerator();
      const feat = this._features.find(f => String(f.id) === String(featureId));
      if (!feat || !gen) return;
      const shot = gen.extractFeatureShot(feat, this._aeMeta.width, this._aeMeta.height, 0.14);
      if (!shot) return;
      if (target === 'B') { this.state.shotB = shot; this._shotBSet = true; this._promoteSingleToDualIfNeeded('B'); }
      else { this.state.shotA = shot; this._shotASet = true; }
      if (focusMap) this.setStageMode(target === 'B' ? 'frameB' : 'frameA');
      this._flashCard(target);
      this._rebuildPlan(false);
    }

    async _importFromAeKeys() {
      const compId = this.ctx && this.ctx.comp && this.ctx.comp.getActiveId();
      if (!compId || !this.ctx || !this.ctx.bridge) { this._toast('Open an AE map composition first.', 'warning'); return; }
      try {
        const res = await this.ctx.bridge.invoke('camera.readKeyframes', { compId }, { timeoutMs: 10000 });
        const keys = res && Array.isArray(res.keyframes) ? res.keyframes : [];
        if (keys.length < 2) { this._toast('Need at least 2 keyframes in AE timeline to import A -> B.', 'info'); return; }
        const first = keys[0]; const last = keys[keys.length - 1];
        this.state.shotA = { lat: first.lat, lng: first.lng, zoom: first.zoom, pitch: first.pitch || 0, bearing: first.bearing || 0, label: 'AE Key 1' };
        this.state.shotB = { lat: last.lat, lng: last.lng, zoom: last.zoom, pitch: last.pitch || 0, bearing: last.bearing || 0, label: 'AE Key ' + keys.length };
        this._shotASet = true; this._shotBSet = true;
        this.state.duration = Math.max(0.6, Math.min(30, Number((last.time - first.time).toFixed(2)) || 3.5));
        this._setVal('cm-duration', this.state.duration);
        this._syncShotCards(); this._rebuildPlan(true);
        this._toast(`Imported Shot A & B from ${keys.length} AE keyframes.`, 'success');
      } catch (err) { this._toast('Could not read AE keyframes: ' + err.message, 'error'); }
    }

    _handleSearch(query, pickFirst) {
      const box = this._el('cm-search-results'); const q = String(query || '').trim();
      if (!box) return;
      if (q.length < 2) { box.style.display = 'none'; return; }
      const searchSvc = this.ctx && this.ctx.search; if (!searchSvc) return;
      const parsed = typeof searchSvc.parseGeoInput === 'function' ? searchSvc.parseGeoInput(q) : null;
      const places = typeof searchSvc.searchLocalPlaces === 'function' ? (searchSvc.searchLocalPlaces(q, 6) || []) : [];
      const items = [];
      if (parsed && Number.isFinite(Number(parsed.lat)) && Number.isFinite(Number(parsed.lng))) {
        items.push({ name: `Coords (${Number(parsed.lat).toFixed(3)}, ${Number(parsed.lng).toFixed(3)})`, lat: Number(parsed.lat), lng: Number(parsed.lng), zoom: Number(parsed.zoom) || 8 });
      }
      for (let i = 0; i < places.length; i++) {
        const p = places[i]; if (!p || !Number.isFinite(Number(p.lat))) continue;
        items.push({ name: p.name || p.label || 'Place', lat: Number(p.lat), lng: Number(p.lng !== undefined ? p.lng : p.lon), zoom: 7 });
      }
      if (pickFirst && items.length) { this._applySearchChoice(items[0]); box.style.display = 'none'; return; }
      while (box.firstChild) box.removeChild(box.firstChild);
      if (!items.length) { box.style.display = 'none'; return; }
      items.forEach((it) => {
        const btn = createEl('button', 'cm-search-item', it.name);
        btn.type = 'button'; btn.title = 'Jump to ' + it.name;
        btn.addEventListener('click', () => { this._applySearchChoice(it); box.style.display = 'none'; });
        box.appendChild(btn);
      });
      box.style.display = 'block';
    }

    _applySearchChoice(item) {
      const viewShot = { lat: item.lat, lng: item.lng, zoom: item.zoom || 7, pitch: 0, bearing: 0 };
      if (this.canvasView) this.canvasView.focusShot(viewShot);
      this.onCanvasCameraChanged(viewShot, true);
      if (this._stageMode === 'map') this._toast(`Overview moved to ${item.name}.`, 'info');
    }

    _syncShotCards() {
      const cardA = this._el('cm-shot-a-card'); const cardB = this._el('cm-shot-b-card');
      if (cardA) cardA.classList.toggle('selected', this._stageMode === 'frameA' || (this._stageMode === 'map' && this._activeShot === 'A'));
      if (cardB) { cardB.classList.toggle('selected', this._stageMode === 'frameB' || (this._stageMode === 'map' && this._activeShot === 'B')); cardB.classList.toggle('unset', !this._shotBSet); }
      const aTag = this._el('cm-a-status-tag');
      if (aTag) aTag.textContent = this._stageMode === 'frameA' ? 'Editing' : (this._shotASet ? 'Ready' : 'Live');
      const bAuto = this._el('cm-b-auto-tag');
      if (bAuto) { bAuto.style.display = 'inline'; bAuto.textContent = this._stageMode === 'frameB' ? 'Editing' : (this._shotBSet ? 'Ready' : 'Click to frame'); }
      const metaA = this._el('cm-meta-a'); const metaB = this._el('cm-meta-b'); const gen = getGenerator();
      if (metaA) metaA.textContent = fmtShot(this.state.shotA);
      if (metaB) {
        if (this._shotBSet || this.getAnchorMode() === 'dual') metaB.textContent = fmtShot(this.state.shotB);
        else if (this._currentPlan && this._currentPlan.keyframes.length >= 2 && gen) metaB.textContent = fmtShot(gen.sampleAtProgress(this._currentPlan.keyframes, 1, 'linear'));
        else metaB.textContent = 'Set End Frame B';
      }
      const setThumb = (id, src) => { const el = this._el(id); if (el) { if (src) { el.src = src; el.style.display = 'block'; } else el.style.display = 'none'; } };
      setThumb('cm-thumb-a', this.state.thumbA); setThumb('cm-thumb-b', this.state.thumbB);
      const active = this.getActiveShot() === 'B' ? this.state.shotB : this.state.shotA;
      const setIdleVal = (id, v) => { const el = this._el(id); if (el && (typeof document === 'undefined' || document.activeElement !== el)) el.value = String(v); };
      setIdleVal('cm-shot-zoom', Number(active.zoom).toFixed(1));
      setIdleVal('cm-shot-pitch', Math.round(Number(active.pitch) || 0));
      setIdleVal('cm-shot-bearing', normBearing(active.bearing));
    }

    _rebuildPlan(fitAfter) {
      const gen = getGenerator();
      if (!gen) return;
      const feature = this._features.find(f => String(f.id) === String(this.state.featureId)) || null;
      this._currentPlan = gen.generate(this.state.presetId, {
        compWidth: this._aeMeta.width, compHeight: this._aeMeta.height,
        duration: this.state.duration, strength: this.state.strength, tilt: this.state.tilt,
        orbitDeg: this.state.orbitDeg, dip: this.state.dip, anchorRole: this.state.anchorRole,
        framingStyle: this.state.framingStyle, easingId: this.state.easingId,
        shotA: this.state.shotA, shotB: this.state.shotB, feature
      });

      const sumEl = this._el('cm-single-summary');
      if (sumEl && this._currentPlan.keyframes.length >= 2) {
        if (this.getAnchorMode() === 'single') {
          const k0 = this._currentPlan.keyframes[0];
          const k1 = this._currentPlan.keyframes[this._currentPlan.keyframes.length - 1];
          const sLbl = this.state.anchorRole === 'start' ? 'Start [Locked]' : 'Start';
          const eLbl = this.state.anchorRole === 'end' ? 'End [Locked]' : 'End';
          sumEl.textContent = `${sLbl}: Z${Number(k0.zoom).toFixed(1)} P${Math.round(k0.pitch || 0)}° B${normBearing(k0.bearing)}° -> ${eLbl}: Z${Number(k1.zoom).toFixed(1)} P${Math.round(k1.pitch || 0)}° B${normBearing(k1.bearing)}°`;
          sumEl.classList.add('visible');
        } else { sumEl.classList.remove('visible'); }
      }
      const budget = this._el('cm-budget-badge');
      if (budget && this._currentPlan.tileBudget) {
        budget.className = 'cm-budget-badge ' + this._currentPlan.tileBudget.level;
        budget.textContent = this._currentPlan.tileBudget.label;
      }
      this._renderPreviewAtProgress(this._playProgress, false);
      if (this.canvasView) {
        if (fitAfter) this.canvasView.fitKeyframes(this._currentPlan.keyframes);
        else this.canvasView.scheduleRender();
      }
      this._syncShotCards();
    }

    _renderPreviewAtProgress(tNorm, moveCanvas) {
      const gen = getGenerator(); const cat = getCatalog();
      if (!gen || !this._currentPlan) return;
      const profile = cat ? cat.getEasingProfile(this.state.easingId) : null;
      const sample = gen.sampleAtProgress(this._currentPlan.keyframes, tNorm, profile && profile.previewCurve);
      const tc = this._el('cm-timecode');
      if (tc) tc.textContent = `${sample.time.toFixed(2)}s / ${this._currentPlan.duration.toFixed(2)}s`;
      const hud = this._el('cm-hud-pill');
      if (hud) hud.textContent = fmtShot(sample);
      if (moveCanvas !== false && this.canvasView) this.canvasView.setPreviewSample(sample);
    }

    _togglePlayback() { if (this._playing) this._stopPlayback(); else this._startPlayback(); }

    _startPlayback() {
      if (!this._currentPlan) return;
      this._playing = true;
      const lbl = this._el('cm-play-label');
      if (lbl) lbl.textContent = 'Pause';
      this._syncStageModeUI();
      const durMs = Math.max(400, this._currentPlan.duration * 1000);
      this._playStartTs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - this._playProgress * durMs;
      const tick = (now) => {
        if (!this._playing || !this.isOpen) return;
        const progress = (((now || Date.now()) - this._playStartTs) % durMs) / durMs;
        this._playProgress = progress;
        const slider = this._el('cm-scrub-slider');
        if (slider) slider.value = String(Math.round(progress * 1000));
        this._renderPreviewAtProgress(progress, true);
        if (typeof requestAnimationFrame === 'function') this._playRaf = requestAnimationFrame(tick);
      };
      if (typeof requestAnimationFrame === 'function') this._playRaf = requestAnimationFrame(tick);
    }

    _stopPlayback() {
      this._playing = false;
      if (this._playRaf !== null && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(this._playRaf); this._playRaf = null; }
      const lbl = this._el('cm-play-label');
      if (lbl) lbl.textContent = 'Play';
      if (this.canvasView) this.canvasView.setPreviewSample(null);
      this._syncStageModeUI();
    }

    _applyMainCamera(cam) {
      if (this.ctx && this.ctx.camera && typeof this.ctx.camera.previewPose === 'function') {
        this.ctx.camera.previewPose(cam);
      }
    }

    _previewOnMainMap() {
      const gen = getGenerator(); const cat = getCatalog();
      if (!gen || !this._currentPlan || !this.ctx || !this.ctx.camera) return;
      this._stopMainPreview();
      const vp = typeof this.ctx.camera.getViewport === 'function' ? this.ctx.camera.getViewport() : null;
      const curZoom = (this.ctx.comp && typeof this.ctx.comp.getCompZoom === 'function') ? this.ctx.comp.getCompZoom() : 4;
      this._mainPreviewRestore = {
        lat: vp ? vp.centerLat : 0, lng: vp ? vp.centerLng : 0,
        compZoom: curZoom, pitch: vp ? vp.pitch : 0, bearing: vp ? vp.bearing : 0
      };
      const profile = cat ? cat.getEasingProfile(this.state.easingId) : null;
      const startTs = Date.now(); const durMs = Math.max(400, this._currentPlan.duration * 1000);
      this._mainPreviewTimer = setInterval(() => {
        const p = (Date.now() - startTs) / durMs;
        if (p >= 1) { this._stopMainPreview(); return; }
        const s = gen.sampleAtProgress(this._currentPlan.keyframes, p, profile && profile.previewCurve);
        this._applyMainCamera({ lat: s.lat, lng: s.lng, compZoom: s.zoom, pitch: s.pitch, bearing: s.bearing });
        if (this.ctx && this.ctx.camera) this.ctx.camera.schedulePreviewRender();
      }, 33);
    }

    _stopMainPreview() {
      if (this._mainPreviewTimer) { clearInterval(this._mainPreviewTimer); this._mainPreviewTimer = null; }
      if (this._mainPreviewRestore) {
        const restore = this._mainPreviewRestore; this._mainPreviewRestore = null;
        this._applyMainCamera(restore);
        if (this.ctx && this.ctx.camera && typeof this.ctx.camera.triggerTileUpdate === 'function') this.ctx.camera.triggerTileUpdate();
      }
    }

    async _applyToAE() {
      const compId = this.ctx && this.ctx.comp && this.ctx.comp.getActiveId();
      if (!compId || !this.ctx || !this.ctx.bridge) { this._toast('Create or open an OpenGeo composition first.', 'error'); return false; }
      if (!this._currentPlan || !this._currentPlan.keyframes || this._currentPlan.keyframes.length < 2) return false;
      const applyBtn = this._el('cm-apply-btn');
      if (applyBtn) applyBtn.disabled = true;
      try {
        const profile = getCatalog() ? getCatalog().getEasingProfile(this.state.easingId) : null;
        const res = await this.ctx.bridge.invoke('camera.applyMotionPreset', {
          compId, presetId: this._currentPlan.presetId, label: this._currentPlan.label,
          controlMode: this.state.controlMode, previewCurve: profile ? profile.previewCurve : 'smooth',
          applyMode: this.state.applyMode, addMarkers: this.state.controlMode === 'markers' ? true : this.state.addMarkers,
          keyframes: this._currentPlan.keyframes
        }, { timeoutMs: 20000 });
        if (this.ctx.camera && typeof this.ctx.camera.queueTrajectoryPreview === 'function') this.ctx.camera.queueTrajectoryPreview();
        if (this.ctx.events && typeof this.ctx.events.emit === 'function') this.ctx.events.emit('camera-motion:applied', { compId, presetId: this._currentPlan.presetId, controlMode: this.state.controlMode, result: res });
        const modeText = this.state.controlMode === 'markers'
          ? 'Markers (CAM IN/OUT)'
          : ((res && res.markersLinked) ? `${this._currentPlan.keyframes.length} keyframes (marker-linked)` : `${this._currentPlan.keyframes.length} keyframes`);
        this._toast(`Applied "${this._currentPlan.label}" via ${modeText}.`, 'success');
        this.close();
        return true;
      } catch (err) {
        this._toast('Failed to apply camera motion: ' + err.message, 'error');
        return false;
      } finally {
        if (applyBtn) applyBtn.disabled = false;
      }
    }

    dispose() {
      this._clearOpenTimers(); this._stopPlayback(); this._stopMainPreview();
      Object.keys(this._flashTimers).forEach((k) => { clearTimeout(this._flashTimers[k]); }); this._flashTimers = {};
      if (this.canvasView && typeof this.canvasView.dispose === 'function') this.canvasView.dispose();
      while (this._cleanups.length) { try { this._cleanups.pop()(); } catch (_e) {} }
      this._bound = false;
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = CameraMotionModal;
  if (typeof window !== 'undefined') window.CameraMotionModal = CameraMotionModal;
})();
