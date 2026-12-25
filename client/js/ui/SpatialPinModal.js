/**
 * OpenGeo — SpatialPinModal / Spatial Pins Studio (Ring 2: 08-spatial-pins)
 *
 * Full interactive map studio tab inside the Unified Studio Workspace for
 * placing, snapping, and managing 3D Spatial Pins in After Effects.
 * Preserves full backward compatibility with prompt fallback when DOM modal is absent.
 */
(function () {
  'use strict';

  class SpatialPinModal {
    constructor(app, listenFn) {
      this.app = app || {};
      this.isOpen = false;
      this._bound = false;
      this._editingFeatureId = null;
      const _initPal = this.app && this.app.systemContext && this.app.systemContext.palette;
      const _initTok = _initPal && typeof _initPal.getTokens === 'function' ? _initPal.getTokens() : {};
      const _initColor = _initTok.primary || '#1473e6';
      this._selectedPinColor = _initColor;
      this.state = {
        name: 'Spatial Pin',
        lat: 36.7538,
        lng: 3.0588,
        altitude: 0,
        color: _initColor,
        iconStyle: 'teardrop'
      };
      this.canvasEditor = typeof PinCanvasEditor !== 'undefined' ? new PinCanvasEditor(this) : null;
      this._tileBusUnsub = null;
      this._registryUnsub = null;
      this._scenePrefsUnsub = null;
      this._paletteUnsub = null;
      this._domCleanups = [];
      this._listen = typeof listenFn === 'function'
        ? listenFn
        : (target, eventName, cb, opts) => {
            if (target && typeof target.addEventListener === 'function') {
              target.addEventListener(eventName, cb, opts);
              this._domCleanups.push(() => target.removeEventListener(eventName, cb, opts));
            }
          };
    }

    bind() {
      if (this._bound) return;
      const modal = typeof document !== 'undefined' ? document.getElementById('spatial-pin-modal') : null;
      if (!modal) return;
      this._bound = true;
      const byId = id => document.getElementById(id);
      const closeBtn = byId('pin-modal-close');
      const cancelBtn = byId('pin-modal-cancel');
      const createBtn = byId('pin-modal-create');
      const palette = byId('pin-color-palette');
      const nameInput = byId('pin-name-input');
      const latInput = byId('pin-lat-input');
      const lngInput = byId('pin-lng-input');
      const altInput = byId('pin-altitude-input');
      const pickBtn = byId('pin-mode-pick');
      const panBtn = byId('pin-mode-pan');
      const fitBtn = byId('pin-map-fit-btn');
      const newBtn = byId('pin-new-btn');
      const centerBtn = byId('pin-use-center-btn');
      const zoomInBtn = byId('pin-map-zoom-in');
      const zoomOutBtn = byId('pin-map-zoom-out');
      const ghostsBtn = byId('pin-toggle-ghosts-btn');
      const mgrToggleBtn = byId('pin-manager-toggle-btn');
      const mgrDrawer = byId('pin-manager-drawer');
      const scanBtn = byId('pin-scan-comp-btn');
      const searchInput = byId('pin-map-search-input');

      if (this.canvasEditor) {
        this.canvasEditor.attach(byId('pin-modal-map-pane'), byId('pin-modal-map-canvas'));
      }

      if (closeBtn) this._listen(closeBtn, 'click', () => this.close());
      if (cancelBtn) this._listen(cancelBtn, 'click', () => this.close());

      if (nameInput) this._listen(nameInput, 'input', () => {
        this.state.name = nameInput.value.trim() || 'Spatial Pin';
        if (this.canvasEditor) this.canvasEditor.scheduleRender();
        this._scheduleLivePatch();
      });
      if (latInput) this._listen(latInput, 'change', () => {
        const v = Number(latInput.value);
        if (Number.isFinite(v)) this.setPinCoords(Math.max(-85, Math.min(85, v)), this.state.lng);
      });
      if (lngInput) this._listen(lngInput, 'change', () => {
        const v = Number(lngInput.value);
        if (Number.isFinite(v)) this.setPinCoords(this.state.lat, Math.max(-180, Math.min(180, v)));
      });
      if (altInput) this._listen(altInput, 'input', () => {
        this.state.altitude = Number(altInput.value) || 0;
        if (this.canvasEditor) this.canvasEditor.scheduleRender();
        this._scheduleLivePatch();
      });
      for (const chkId of ['pin-opt-graphic', 'pin-opt-label', 'pin-opt-orient', 'pin-opt-markers', 'pin-opt-autoshy']) {
        const el = byId(chkId);
        if (el) this._listen(el, 'change', () => this._scheduleLivePatch({ immediate: true }));
      }
      const durInput = byId('pin-duration-input');
      if (durInput) this._listen(durInput, 'change', () => this._scheduleLivePatch({ immediate: true }));
      modal.querySelectorAll('input[name="pin-scale-mode"]').forEach((r) => {
        this._listen(r, 'change', () => this._scheduleLivePatch({ immediate: true }));
      });
      if (newBtn) this._listen(newBtn, 'click', () => this._startNewPin());

      if (pickBtn) this._listen(pickBtn, 'click', () => {
        if (this.canvasEditor) this.canvasEditor.setMode('pick');
        pickBtn.classList.add('pin-tool-active');
        if (panBtn) panBtn.classList.remove('pin-tool-active');
      });
      if (panBtn) this._listen(panBtn, 'click', () => {
        if (this.canvasEditor) this.canvasEditor.setMode('pan');
        panBtn.classList.add('pin-tool-active');
        if (pickBtn) pickBtn.classList.remove('pin-tool-active');
      });
      if (fitBtn) this._listen(fitBtn, 'click', () => { if (this.canvasEditor) this.canvasEditor.fitProjectScene(); });
      if (centerBtn) this._listen(centerBtn, 'click', () => {
        if (this.canvasEditor) this.setPinCoords(this.canvasEditor.viewport.centerLat, this.canvasEditor.viewport.centerLng);
      });
      if (zoomInBtn) this._listen(zoomInBtn, 'click', () => { if (this.canvasEditor) this.canvasEditor.zoomBy(0.9); });
      if (zoomOutBtn) this._listen(zoomOutBtn, 'click', () => { if (this.canvasEditor) this.canvasEditor.zoomBy(-0.9); });

      if (ghostsBtn) {
        this._listen(ghostsBtn, 'click', () => {
          const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
          if (scene && typeof scene.togglePopover === 'function') {
            scene.togglePopover(ghostsBtn, {
              excludeFeatureId: null,
              onFitScene: () => { if (this.canvasEditor) this.canvasEditor.fitProjectScene(); }
            });
          }
        });
      }

      if (mgrToggleBtn && mgrDrawer) {
        this._listen(mgrToggleBtn, 'click', () => {
          const collapsed = mgrDrawer.classList.toggle('collapsed');
          mgrToggleBtn.classList.toggle('active', !collapsed);
          if (this.canvasEditor) this.canvasEditor.resize();
        });
      }

      if (scanBtn) {
        this._listen(scanBtn, 'click', async () => {
          if (this.app && this.app.featureManager && typeof this.app.featureManager.reconcileHost === 'function') {
            await this.app.featureManager.reconcileHost();
          }
          this._renderPinManagerList();
          this._syncSceneRefsBadge();
        });
      }

      if (searchInput) {
        this._listen(searchInput, 'input', () => this._runSearch(searchInput.value));
      }

      const customColorInput = byId('pin-color-custom');
      const colorHexEl = byId('pin-color-hex');
      const applyPinColor = (hex, syncCustomInput, triggerLive) => {
        const clean = /^#[0-9a-f]{6}$/i.test(String(hex || '')) ? String(hex).toLowerCase() : '#1473e6';
        this._selectedPinColor = clean;
        this.state.color = clean;
        if (palette) {
          palette.querySelectorAll('.pin-color-pill').forEach((p) => {
            p.classList.toggle('active', String(p.getAttribute('data-color') || '').toLowerCase() === clean);
          });
        }
        if (syncCustomInput && customColorInput && customColorInput.value.toLowerCase() !== clean) {
          customColorInput.value = clean;
        }
        if (colorHexEl) colorHexEl.textContent = clean.toUpperCase();
        if (this.canvasEditor) this.canvasEditor.scheduleRender();
        if (triggerLive) this._scheduleLivePatch({ immediate: Boolean(syncCustomInput) });
      };
      this._applyPinColorDom = (hex) => applyPinColor(hex, true, false);

      if (palette) {
        this._renderDynamicPinSwatches(palette);
        this._listen(palette, 'click', (e) => {
          const pill = e.target && e.target.closest ? e.target.closest('.pin-color-pill') : null;
          if (!pill) return;
          applyPinColor(pill.getAttribute('data-color') || '#1473e6', true, true);
        });
      }
      if (customColorInput) {
        this._listen(customColorInput, 'input', () => applyPinColor(customColorInput.value, false, true));
        this._listen(customColorInput, 'change', () => applyPinColor(customColorInput.value, false, true));
      }
      if (!this._paletteUnsub && this.app && this.app.systemContext && this.app.systemContext.palette && typeof this.app.systemContext.palette.onChange === 'function') {
        this._paletteUnsub = this.app.systemContext.palette.onChange((ev) => {
          if (ev && (ev.reason === 'favorite' || ev.reason === 'strict-toggle' || ev.reason === 'composition-restore')) return;
          if (palette) this._renderDynamicPinSwatches(palette);
          const palCtx = this.app.systemContext.palette;
          const strict = typeof palCtx.isStrictEnforcement === 'function' ? palCtx.isStrictEnforcement() : true;
          const editingItem = this._editingFeatureId && this.app.featureRegistry ? this.app.featureRegistry.get(this._editingFeatureId) : null;
          if (editingItem && (editingItem.colorLocked === true || !strict)) {
            if (this.isOpen && this.canvasEditor) this.canvasEditor.scheduleRender();
            return;
          }
          if (palCtx.getTokens) {
            const t = palCtx.getTokens();
            if (t && t.primary && typeof this._applyPinColorDom === 'function') this._applyPinColorDom(t.primary);
          }
          if (this.isOpen && this.canvasEditor) this.canvasEditor.scheduleRender();
        });
      }

      if (createBtn) {
        this._listen(createBtn, 'click', () => this._submitPin());
      }

      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.on === 'function') {
        if (!this._tileBusUnsub) {
          this._tileBusUnsub = globalEventBus.on('tiles:loaded', () => {
            if (this.isOpen && this.canvasEditor) this.canvasEditor.scheduleRender();
          });
        }
        if (!this._scenePrefsUnsub) {
          this._scenePrefsUnsub = globalEventBus.on('studio:scenePrefsChanged', () => {
            this._syncSceneRefsBadge();
            if (this.isOpen && this.canvasEditor) this.canvasEditor.scheduleRender();
          });
        }
      }
      if (this.app && this.app.featureRegistry && typeof this.app.featureRegistry.onChange === 'function' && !this._registryUnsub) {
        this._registryUnsub = this.app.featureRegistry.onChange(() => {
          if (this.isOpen) {
            this._renderPinManagerList();
            this._syncSceneRefsBadge();
            if (this.canvasEditor) this.canvasEditor.scheduleRender();
          }
        });
      }
    }

    setPinCoords(lat, lng, suggestedName = null) {
      this.state.lat = Number(Number(lat).toFixed(5));
      this.state.lng = Number(Number(lng).toFixed(5));
      if (suggestedName && (!this.state.name || this.state.name === 'Spatial Pin')) {
        this.state.name = String(suggestedName).slice(0, 80);
        const nameInput = typeof document !== 'undefined' ? document.getElementById('pin-name-input') : null;
        if (nameInput) nameInput.value = this.state.name;
      }
      this._syncCoordsDom();
      if (this.canvasEditor) this.canvasEditor.scheduleRender();
      this._scheduleLivePatch();
    }

    _syncCoordsDom() {
      if (typeof document === 'undefined') return;
      const badge = document.getElementById('pin-coords-badge');
      const latInput = document.getElementById('pin-lat-input');
      const lngInput = document.getElementById('pin-lng-input');
      if (badge) badge.textContent = `${this.state.lat.toFixed(4)}°, ${this.state.lng.toFixed(4)}°`;
      if (latInput) latInput.value = String(this.state.lat);
      if (lngInput) lngInput.value = String(this.state.lng);
    }

    _syncSceneRefsBadge() {
      if (typeof document === 'undefined') return;
      const btn = document.getElementById('pin-toggle-ghosts-btn');
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (!btn || !scene) return;
      const prefs = scene.getPrefs();
      const summary = scene.getSummary(null);
      btn.classList.toggle('active-ghosts', prefs.enabled !== false);
      const lbl = btn.querySelector('span');
      if (lbl) lbl.textContent = summary.total > 0 ? `Scene (${summary.total})` : 'Scene';
    }

    _runSearch(raw) {
      if (typeof document === 'undefined') return;
      const box = document.getElementById('pin-map-search-results');
      if (!box) return;
      const q = String(raw || '').trim();
      while (box.firstChild) box.removeChild(box.firstChild);
      if (q.length < 2) { box.style.display = 'none'; return; }

      const matches = [];
      const searchCtx = this.app && this.app.systemContext && this.app.systemContext.search;
      if (searchCtx && typeof searchCtx.parseGeoInput === 'function') {
        const p = searchCtx.parseGeoInput(q);
        if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
          matches.push({ name: p.label || `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`, lat: p.lat, lng: p.lng });
        }
      }
      if (searchCtx && typeof searchCtx.searchLocalPlaces === 'function') {
        const found = searchCtx.searchLocalPlaces(q, 6) || [];
        for (let i = 0; i < found.length; i++) {
          if (Number.isFinite(found[i].lat) && Number.isFinite(found[i].lng)) {
            matches.push({ name: found[i].name || q, lat: found[i].lat, lng: found[i].lng });
          }
        }
      }
      if (!matches.length) { box.style.display = 'none'; return; }
      for (let i = 0; i < matches.length; i++) {
        const m = matches[i];
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'og-studio-search-item';
        row.title = `Move pin to ${m.name}`;
        row.textContent = m.name;
        row.addEventListener('click', () => {
          this.setPinCoords(m.lat, m.lng, m.name);
          if (this.canvasEditor) {
            this.canvasEditor.viewport.centerLat = m.lat;
            this.canvasEditor.viewport.centerLng = m.lng;
            this.canvasEditor.viewport.zoom = Math.max(this.canvasEditor.viewport.zoom, 7);
            this.canvasEditor.viewport.syncMapState();
            this.canvasEditor.scheduleTileRequests();
            this.canvasEditor.scheduleRender();
          }
          box.style.display = 'none';
        });
        box.appendChild(row);
      }
      box.style.display = 'block';
    }

    _renderPinManagerList() {
      if (typeof document === 'undefined') return;
      const list = document.getElementById('pin-manager-list');
      const countLbl = document.getElementById('pin-manager-count-label');
      const reg = this.app && this.app.featureRegistry;
      const pins = reg && typeof reg.list === 'function' ? reg.list().filter(it => it && it.type === 'pin') : [];
      if (countLbl) countLbl.textContent = `Pins (${pins.length})`;
      if (!list) return;
      while (list.firstChild) list.removeChild(list.firstChild);

      if (!pins.length) {
        const empty = document.createElement('div');
        empty.className = 'pin-manager-empty';
        empty.textContent = 'No spatial pins in this composition yet. Click the map to place one.';
        list.appendChild(empty);
        return;
      }

      for (let i = 0; i < pins.length; i++) {
        const pin = pins[i];
        const card = document.createElement('div');
        card.className = 'pin-manager-card' + (this._editingFeatureId === pin.id ? ' active' : '');
        const dot = document.createElement('span');
        dot.className = 'pin-manager-dot';
        dot.style.backgroundColor = (pin.pinMeta && pin.pinMeta.color) || '#1473e6';
        const body = document.createElement('div');
        body.className = 'pin-manager-body';
        const nm = document.createElement('div');
        nm.className = 'pin-manager-name';
        nm.textContent = pin.name || pin.id;
        const meta = document.createElement('div');
        meta.className = 'pin-manager-meta';
        meta.textContent = pin.anchor ? `${Number(pin.anchor.lat).toFixed(3)}°, ${Number(pin.anchor.lng).toFixed(3)}°` : 'AE Pin';
        body.appendChild(nm);
        body.appendChild(meta);

        const acts = document.createElement('div');
        acts.className = 'pin-manager-actions';
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'pin-manager-act-btn danger';
        delBtn.title = `Delete pin ${pin.name}`;
        delBtn.textContent = '×';
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this._editingFeatureId === pin.id) this._startNewPin();
          if (this.app && this.app.featureManager) this.app.featureManager.deleteFeature(pin.id);
        });
        acts.appendChild(delBtn);

        card.addEventListener('click', () => {
          this._loadPinForEdit(pin);
        });

        card.appendChild(dot);
        card.appendChild(body);
        card.appendChild(acts);
        list.appendChild(card);
      }
    }

    _syncModeUI() {
      if (typeof document === 'undefined') return;
      const lbl = document.getElementById('pin-modal-create-label');
      const sum = document.getElementById('pin-footer-summary');
      const live = this.app && this.app.systemContext && this.app.systemContext.livePatch;
      const liveOn = Boolean(live && live.isEnabled());
      if (this._editingFeatureId) {
        if (lbl) lbl.textContent = 'Update Pin Live';
        if (sum) sum.textContent = liveOn ? `Editing "${this.state.name}" • Live Sync ON` : `Editing "${this.state.name}" • Click Update to apply`;
      } else {
        if (lbl) lbl.textContent = 'Apply Pin';
        if (sum) sum.textContent = 'Ready to place new 3D Pin';
      }
    }

    _startNewPin() {
      const lp = this.app && this.app.systemContext && this.app.systemContext.livePatch;
      if (lp && this._editingFeatureId) {
        lp.cancel(`pin:${this._editingFeatureId}`);
        if (lp.setRebuildNeeded) lp.setRebuildNeeded(`pin:${this._editingFeatureId}`, false);
      }
      this._editingFeatureId = null;
      this._loadedPinHasGraphic = true;
      this._loadedPinHasLabel = true;
      this.state.name = 'Spatial Pin';
      this.state.altitude = 0;
      this.state.iconStyle = 'teardrop';
      const byId = id => (typeof document !== 'undefined' ? document.getElementById(id) : null);
      const nameInput = byId('pin-name-input'); if (nameInput) nameInput.value = this.state.name;
      const altInput = byId('pin-altitude-input'); if (altInput) altInput.value = '0';
      const optG = byId('pin-opt-graphic'); if (optG) optG.checked = true;
      const optL = byId('pin-opt-label'); if (optL) optL.checked = true;
      const optO = byId('pin-opt-orient'); if (optO) optO.checked = false;
      const optM = byId('pin-opt-markers'); if (optM) optM.checked = true;
      const optS = byId('pin-opt-autoshy'); if (optS) optS.checked = true;
      const durI = byId('pin-duration-input'); if (durI) durI.value = '4';
      if (typeof document !== 'undefined') {
        const rad = document.querySelector('input[name="pin-scale-mode"][value="maintain"]');
        if (rad) rad.checked = true;
      }
      const palCtx = this.app && this.app.systemContext && this.app.systemContext.palette;
      const palT = palCtx && typeof palCtx.getTokens === 'function' ? palCtx.getTokens() : {};
      if (palT.primary && typeof this._applyPinColorDom === 'function') this._applyPinColorDom(palT.primary);
      this._syncModeUI();
      this._renderPinManagerList();
      if (this.canvasEditor) this.canvasEditor.scheduleRender();
    }

    _loadPinForEdit(pin) {
      if (!pin || !pin.id) return;
      const lp = this.app && this.app.systemContext && this.app.systemContext.livePatch;
      if (lp && this._editingFeatureId && this._editingFeatureId !== pin.id) lp.cancel(`pin:${this._editingFeatureId}`);
      this._editingFeatureId = pin.id;
      const pm = pin.pinMeta || {};
      this._loadedPinHasGraphic = pm.attachGraphic !== false;
      this._loadedPinHasLabel = pm.attachLabel !== false;
      this.state.iconStyle = pm.iconStyle || 'teardrop';
      this.state.name = pin.name || 'Spatial Pin';
      if (pin.anchor && Number.isFinite(Number(pin.anchor.lat)) && Number.isFinite(Number(pin.anchor.lng))) {
        this.state.lat = Number(Number(pin.anchor.lat).toFixed(5));
        this.state.lng = Number(Number(pin.anchor.lng).toFixed(5));
      }
      this.state.altitude = Number.isFinite(Number(pm.altitude)) ? Number(pm.altitude) : 0;
      const byId = id => (typeof document !== 'undefined' ? document.getElementById(id) : null);
      const nameInput = byId('pin-name-input'); if (nameInput) nameInput.value = this.state.name;
      const altInput = byId('pin-altitude-input'); if (altInput) altInput.value = String(this.state.altitude);
      const optG = byId('pin-opt-graphic'); if (optG) optG.checked = pm.attachGraphic !== false;
      const optL = byId('pin-opt-label'); if (optL) optL.checked = pm.attachLabel !== false;
      const optO = byId('pin-opt-orient'); if (optO) optO.checked = Boolean(pm.autoOrient);
      const optM = byId('pin-opt-markers'); if (optM) optM.checked = pm.animateMarkers !== false;
      const optS = byId('pin-opt-autoshy'); if (optS) optS.checked = pm.autoShy !== false;
      const durI = byId('pin-duration-input'); if (durI && Number.isFinite(Number(pm.pinDuration))) durI.value = String(pm.pinDuration);
      if (typeof document !== 'undefined') {
        const modeVal = pm.maintainScreenSize === false ? 'world' : 'maintain';
        const rad = document.querySelector(`input[name="pin-scale-mode"][value="${modeVal}"]`);
        if (rad) rad.checked = true;
      }
      if (typeof this._applyPinColorDom === 'function') this._applyPinColorDom(pm.color || '#1473e6');
      this._syncCoordsDom();
      const palCtx = this.app && this.app.systemContext && this.app.systemContext.palette;
      const palT = palCtx && typeof palCtx.getTokens === 'function' ? palCtx.getTokens() : {};
      if (palT.primary && typeof this._applyPinColorDom === 'function') this._applyPinColorDom(palT.primary);
      this._syncModeUI();
      this._renderPinManagerList();
      if (pin.anchor && this.canvasEditor) {
        this.canvasEditor.viewport.centerLat = Number(pin.anchor.lat);
        this.canvasEditor.viewport.centerLng = Number(pin.anchor.lng);
        this.canvasEditor.viewport.zoom = Math.max(this.canvasEditor.viewport.zoom, 6);
        this.canvasEditor.viewport.syncMapState();
        this.canvasEditor.scheduleTileRequests();
        this.canvasEditor.scheduleRender();
      }
    }

    _renderDynamicPinSwatches(paletteEl) {
      if (!paletteEl || typeof document === 'undefined') return;
      const pal = this.app && this.app.systemContext && this.app.systemContext.palette;
      const cat = pal && typeof pal.getCategorical === 'function' ? pal.getCategorical() : null;
      if (!Array.isArray(cat) || !cat.length) return;
      const customInp = paletteEl.querySelector('#pin-color-custom');
      const pills = paletteEl.querySelectorAll('.pin-color-pill');
      pills.forEach((p) => p.remove());
      const limit = Math.min(6, cat.length);
      for (let i = 0; i < limit; i++) {
        const hex = cat[i];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pin-color-pill' + (String(this._selectedPinColor || '').toLowerCase() === String(hex).toLowerCase() ? ' active' : '');
        btn.setAttribute('data-color', hex);
        btn.style.backgroundColor = hex;
        btn.title = `Palette color ${hex.toUpperCase()}`;
        btn.setAttribute('aria-label', `Palette color ${hex.toUpperCase()}`);
        if (customInp) paletteEl.insertBefore(btn, customInp);
        else paletteEl.appendChild(btn);
      }
    }

    _readPinFormOptions(featureId) {
      const byId = id => (typeof document !== 'undefined' ? document.getElementById(id) : null);
      const nameInput = byId('pin-name-input');
      const name = (nameInput && nameInput.value.trim()) || this.state.name || 'Spatial Pin';
      const optGraphic = byId('pin-opt-graphic');
      const optLabel = byId('pin-opt-label');
      const optSelected = byId('pin-opt-selected');
      const optOrient = byId('pin-opt-orient');
      const optMarkers = byId('pin-opt-markers');
      const optAutoShy = byId('pin-opt-autoshy');
      const durInput = byId('pin-duration-input');
      const altInput = byId('pin-altitude-input');
      const scaleRadio = typeof document !== 'undefined' ? document.querySelector('input[name="pin-scale-mode"]:checked') : null;
      const pinAltitude = altInput ? (Number(altInput.value) || 0) : (Number(this.state.altitude) || 0);
      const pinDuration = durInput ? Math.max(0.5, Math.min(60, Number(durInput.value) || 4)) : 4;
      const lat = Number.isFinite(this.state.lat) ? this.state.lat : (this.app.mapState ? this.app.mapState.latitude : 0);
      const lng = Number.isFinite(this.state.lng) ? this.state.lng : (this.app.mapState ? this.app.mapState.longitude : 0);
      const pal = this.app && this.app.systemContext && this.app.systemContext.palette;
      const pt = pal && typeof pal.getTokens === 'function' ? pal.getTokens() : {};
      const lblCtx = this.app && this.app.systemContext && this.app.systemContext.labels;
      return {
        featureId,
        name,
        lat,
        lng,
        attachGraphic: optGraphic ? optGraphic.checked : true,
        attachLabel: optLabel ? optLabel.checked : true,
        attachSelected: optSelected ? optSelected.checked : false,
        autoOrient: optOrient ? optOrient.checked : false,
        animateMarkers: optMarkers ? optMarkers.checked : true,
        pinDuration,
        autoShy: optAutoShy ? optAutoShy.checked : true,
        maintainScreenSize: scaleRadio ? scaleRadio.value === 'maintain' : true,
        altitude: pinAltitude,
        color: this._selectedPinColor || pt.primary || '#1473e6',
        strokeColor: pt.stroke || '#ffffff',
        plateBg: pt.plateBg || '#0b0f17',
        plateText: pt.plateText || '#ffffff',
        labelProfile: lblCtx && typeof lblCtx.getProfile === 'function' ? lblCtx.getProfile('location') : null,
        iconStyle: this.state.iconStyle || 'teardrop'
      };
    }

    _scheduleLivePatch(opts = {}) {
      const app = this.app;
      const fid = this._editingFeatureId;
      if (!fid || !this.isOpen || !app || !app.activeCompId || !app.spatialPin || typeof app.spatialPin.patchPinLive !== 'function') return;
      const lp = app.systemContext && app.systemContext.livePatch;
      if (!lp || !lp.isEnabled()) return;
      const existing = app.featureRegistry && typeof app.featureRegistry.get === 'function' ? app.featureRegistry.get(fid) : null;
      if (!existing || existing.hostPresent === false) return;
      const previewPatch = this._readPinFormOptions(fid);
      const needsRebuild = (previewPatch.attachGraphic && this._loadedPinHasGraphic === false)
        || (previewPatch.attachLabel && this._loadedPinHasLabel === false);
      if (lp.setRebuildNeeded) lp.setRebuildNeeded(`pin:${fid}`, needsRebuild);
      if (needsRebuild) return;

      lp.schedule(`pin:${fid}`, async () => {
        if (this._editingFeatureId !== fid || !app.activeCompId) return false;
        const patch = this._readPinFormOptions(fid);
        await app.spatialPin.patchPinLive(app.activeCompId, fid, patch);
        if (app.featureManager && typeof app.featureManager.registerPin === 'function') {
          app.featureManager.registerPin(Object.assign({}, patch, { hostPresent: true }));
        }
        return true;
      }, opts);
    }

    async _submitPin() {
      const app = this.app;
      if (!app.activeCompId) {
        globalEventBus.emit('toast:show', { message: 'No active comp! Create one first.', type: 'error' });
        return;
      }
      if (this._submitting) return;
      this._submitting = true;
      const byId = id => document.getElementById(id);
      const createBtn = byId('pin-modal-create');
      const createLbl = byId('pin-modal-create-label') || createBtn;
      if (createBtn) createBtn.disabled = true;
      if (createLbl) createLbl.textContent = 'Applying...';

      const existing = this._editingFeatureId && app.featureRegistry && typeof app.featureRegistry.get === 'function'
        ? app.featureRegistry.get(this._editingFeatureId) : null;

      try {
        const draftPatch = existing ? this._readPinFormOptions(existing.id) : null;
        const needsRebuild = Boolean(existing && draftPatch && (
          (draftPatch.attachGraphic && this._loadedPinHasGraphic === false)
          || (draftPatch.attachLabel && this._loadedPinHasLabel === false)
        ));
        if (existing && !needsRebuild && existing.hostPresent !== false && app.spatialPin && typeof app.spatialPin.patchPinLive === 'function') {
          const lp = app.systemContext && app.systemContext.livePatch;
          if (lp) {
            lp.cancel(`pin:${existing.id}`);
            if (lp.setRebuildNeeded) lp.setRebuildNeeded(`pin:${existing.id}`, false);
          }
          const patch = draftPatch;
          await app.spatialPin.patchPinLive(app.activeCompId, existing.id, patch);
          if (app.featureManager && typeof app.featureManager.registerPin === 'function') {
            app.featureManager.registerPin(Object.assign({}, patch, { hostPresent: true }));
          }
          this._renderPinManagerList();
          this._syncModeUI();
          if (this.canvasEditor) this.canvasEditor.scheduleRender();
          globalEventBus.emit('toast:show', { message: `Updated Spatial Pin "${patch.name}" live in AE!`, type: 'success' });
          return;
        }
        if (existing && needsRebuild && app.featureManager && typeof app.featureManager.deleteFeature === 'function') {
          await app.featureManager.deleteFeature(existing.id);
        }

        const rawName = (byId('pin-name-input') && byId('pin-name-input').value.trim()) || 'Spatial Pin';
        const pinSlug = rawName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pin';
        const pinFeatureId = `pin-${pinSlug}-${Date.now().toString(36)}`;
        const options = this._readPinFormOptions(pinFeatureId);
        const busy = app && app.systemContext && app.systemContext.busy;
        const busyOpts = { title: 'Applying Spatial Pin in After Effects…', detail: options.name };
        const execCreate = async () => {
          const pinLayerId = await app.spatialPin.addPin(app.activeCompId, options.lat, options.lng, options.name, options);
          if (app.featureManager && typeof app.featureManager.registerPin === 'function') {
            app.featureManager.registerPin(Object.assign({}, options, { pinLayerId, hostPresent: true }));
          }
          this._editingFeatureId = pinFeatureId;
          this._renderPinManagerList();
          this._syncSceneRefsBadge();
          this._syncModeUI();
          const ws = app.systemContext && app.systemContext.workspace;
          if (ws && typeof ws.refreshTabStrips === 'function') ws.refreshTabStrips();
          if (this.canvasEditor) this.canvasEditor.scheduleRender();
          globalEventBus.emit('toast:show', { message: `Applied Spatial Pin "${options.name}" in AE!`, type: 'success' });
        };
        await (busy ? busy.run(busyOpts, execCreate) : execCreate());
      } catch (error) {
        globalEventBus.emit('toast:show', { message: 'Failed to apply Spatial Pin: ' + error.message, type: 'error' });
      } finally {
        this._submitting = false;
        if (createBtn) createBtn.disabled = false;
        this._syncModeUI();
      }
    }

    getCamera() {
      const vp = this.canvasEditor && this.canvasEditor.viewport;
      return (vp && Number.isFinite(Number(vp.centerLat)))
        ? { centerLat: Number(vp.centerLat), centerLng: Number(vp.centerLng), zoom: Number(vp.zoom) || 4 }
        : null;
    }

    applyCamera(cam) {
      const vp = this.canvasEditor && this.canvasEditor.viewport;
      if (!cam || !vp || !Number.isFinite(Number(cam.centerLat)) || !Number.isFinite(Number(cam.centerLng))) return;
      vp.centerLat = Math.max(-85, Math.min(85, Number(cam.centerLat)));
      vp.centerLng = Number(cam.centerLng);
      if (Number.isFinite(Number(cam.zoom))) vp.zoom = Math.max(1.0, Math.min(18, Number(cam.zoom)));
      vp.syncMapState();
      this.canvasEditor.scheduleTileRequests();
      this.canvasEditor.scheduleRender();
    }

    close() {
      const lp = this.app && this.app.systemContext && this.app.systemContext.livePatch;
      if (lp && this._editingFeatureId) lp.cancel(`pin:${this._editingFeatureId}`);
      this.isOpen = false;
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (scene && typeof scene.closePopover === 'function') scene.closePopover();
      const modal = typeof document !== 'undefined' ? document.getElementById('spatial-pin-modal') : null;
      if (modal) {
        modal.style.display = 'none';
        modal.classList.remove('visible');
      }
    }

    async open(options = {}) {
      const app = this.app;
      const modal = typeof document !== 'undefined' ? document.getElementById('spatial-pin-modal') : null;
      if (modal) {
        const hasExplicitLat = options && Number.isFinite(Number(options.lat));
        const hasExplicitLng = options && Number.isFinite(Number(options.lng));
        const initLat = hasExplicitLat
          ? Number(options.lat)
          : ((options.camera && Number.isFinite(Number(options.camera.centerLat)))
            ? Number(options.camera.centerLat)
            : (app.mapState && Number.isFinite(app.mapState.latitude) ? app.mapState.latitude : 36.7538));
        const initLng = hasExplicitLng
          ? Number(options.lng)
          : ((options.camera && Number.isFinite(Number(options.camera.centerLng)))
            ? Number(options.camera.centerLng)
            : (app.mapState && Number.isFinite(app.mapState.longitude) ? app.mapState.longitude : 3.0588));
        const initZoom = (options.camera && Number.isFinite(Number(options.camera.zoom)))
          ? Number(options.camera.zoom)
          : (hasExplicitLat ? Math.max(8, (app.mapState && app.mapState.zoom) || 8) : (app.mapState && Number.isFinite(app.mapState.zoom) ? app.mapState.zoom : 5));

        this.state.lat = Number(initLat.toFixed(5));
        this.state.lng = Number(initLng.toFixed(5));
        this.state.name = (options && options.name && String(options.name).trim()) ? String(options.name).trim().slice(0, 80) : 'Spatial Pin';
        this._editingFeatureId = null;
        const palEl = document.getElementById('pin-color-palette');
        if (palEl) this._renderDynamicPinSwatches(palEl);
        const pal = app.systemContext && app.systemContext.palette;
        const palTokens = pal && typeof pal.getTokens === 'function' ? pal.getTokens() : {};
        if (palTokens.primary && typeof this._applyPinColorDom === 'function') {
          this._applyPinColorDom(palTokens.primary);
        }
        const nameInput = document.getElementById('pin-name-input');
        if (nameInput) nameInput.value = this.state.name;
        this._syncCoordsDom();

        modal.style.display = 'flex';
        modal.classList.add('visible');
        this.isOpen = true;
        const jumpPin = options.featureId && app.featureRegistry && typeof app.featureRegistry.get === 'function'
          ? app.featureRegistry.get(options.featureId) : null;
        if (jumpPin && jumpPin.type === 'pin') {
          this._loadPinForEdit(jumpPin);
        } else {
          this._syncModeUI();
          this._renderPinManagerList();
        }
        this._syncSceneRefsBadge();

        const ws = app.systemContext && app.systemContext.workspace;
        if (ws && typeof ws.refreshTabStrips === 'function') ws.refreshTabStrips();

        if (this.canvasEditor) {
          this.canvasEditor.viewport.centerLat = initLat;
          this.canvasEditor.viewport.centerLng = initLng;
          this.canvasEditor.viewport.zoom = initZoom;
          this.canvasEditor.viewport.syncMapState();
          this.canvasEditor.resize();
        }
        if (typeof window !== 'undefined' && window.lucide && typeof window.lucide.createIcons === 'function') {
          window.lucide.createIcons({ root: modal });
        }
        return;
      }

      if (!app.activeCompId) {
        globalEventBus.emit('toast:show', { message: 'No active comp! Create one first.', type: 'error' });
        return;
      }
      const requestedName = await app.dialog.prompt({
        title: 'Create spatial pin',
        message: 'Name the Null/label that will be created at the current map position.',
        defaultValue: 'Spatial Pin', confirmLabel: 'Create Pin', cancelLabel: 'Cancel'
      });
      if (requestedName === null) return;
      const name = String(requestedName).trim() || 'Spatial Pin';
      try {
        const featureId = `pin-quick-${Date.now().toString(36)}`;
        const qPal = app.systemContext && app.systemContext.palette;
        const qTok = qPal && typeof qPal.getTokens === 'function' ? qPal.getTokens() : {};
        const qOpts = {
          featureId,
          color: qTok.primary || '#1473e6',
          strokeColor: qTok.stroke || '#ffffff',
          plateBg: qTok.plateBg || '#0b0f17',
          plateText: qTok.plateText || '#ffffff'
        };
        const pinLayerId = await app.spatialPin.addPin(app.activeCompId, app.mapState.latitude, app.mapState.longitude, name, qOpts);
        if (app.featureManager && typeof app.featureManager.registerPin === 'function') {
          app.featureManager.registerPin({
            featureId, name, lat: app.mapState.latitude, lng: app.mapState.longitude,
            color: qOpts.color, strokeColor: qOpts.strokeColor, altitude: 0, pinLayerId, hostPresent: true
          });
        }
        globalEventBus.emit('toast:show', { message: `Spatial Pin "${name}" created in AE!`, type: 'success' });
      } catch (error) {
        globalEventBus.emit('toast:show', { message: 'Failed to add Spatial Pin: ' + error.message, type: 'error' });
      }
    }

    dispose() {
      this.close();
      for (const k of ['_tileBusUnsub', '_registryUnsub', '_scenePrefsUnsub', '_paletteUnsub']) {
        if (this[k]) { try { this[k](); } catch (_e) {} this[k] = null; }
      }
      if (Array.isArray(this._domCleanups)) {
        while (this._domCleanups.length) { try { this._domCleanups.pop()(); } catch (_e) {} }
      }
      if (this.canvasEditor && typeof this.canvasEditor.dispose === 'function') this.canvasEditor.dispose();
      this._bound = false;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SpatialPinModal };
  }
  if (typeof window !== 'undefined') {
    window.SpatialPinModal = SpatialPinModal;
  }
})();
