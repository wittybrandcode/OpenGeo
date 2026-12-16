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
      this._selectedPinColor = '#1473e6';
      this.state = {
        name: 'Spatial Pin',
        lat: 36.7538,
        lng: 3.0588,
        altitude: 0,
        color: '#1473e6'
      };
      this.canvasEditor = typeof PinCanvasEditor !== 'undefined' ? new PinCanvasEditor(this) : null;
      this._tileBusUnsub = null;
      this._registryUnsub = null;
      this._scenePrefsUnsub = null;
      this._listen = typeof listenFn === 'function'
        ? listenFn
        : (target, eventName, cb, opts) => {
            if (target && typeof target.addEventListener === 'function') {
              target.addEventListener(eventName, cb, opts);
            }
          };
    }

    bind() {
      const modal = typeof document !== 'undefined' ? document.getElementById('spatial-pin-modal') : null;
      if (!modal) return;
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
      });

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

      if (palette) {
        this._listen(palette, 'click', (e) => {
          const pill = e.target && e.target.closest ? e.target.closest('.pin-color-pill') : null;
          if (!pill) return;
          palette.querySelectorAll('.pin-color-pill').forEach(p => p.classList.remove('active'));
          pill.classList.add('active');
          this._selectedPinColor = pill.getAttribute('data-color') || '#1473e6';
          this.state.color = this._selectedPinColor;
          if (this.canvasEditor) this.canvasEditor.scheduleRender();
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
        card.className = 'pin-manager-card';
        const dot = document.createElement('span');
        dot.className = 'pin-manager-dot';
        dot.style.backgroundColor = '#1473e6';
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
          if (this.app && this.app.featureManager) this.app.featureManager.deleteFeature(pin.id);
        });
        acts.appendChild(delBtn);

        card.addEventListener('click', () => {
          if (pin.anchor && this.canvasEditor) {
            this.canvasEditor.viewport.centerLat = Number(pin.anchor.lat);
            this.canvasEditor.viewport.centerLng = Number(pin.anchor.lng);
            this.canvasEditor.viewport.zoom = Math.max(this.canvasEditor.viewport.zoom, 6);
            this.canvasEditor.viewport.syncMapState();
            this.canvasEditor.scheduleTileRequests();
            this.canvasEditor.scheduleRender();
          }
        });

        card.appendChild(dot);
        card.appendChild(body);
        card.appendChild(acts);
        list.appendChild(card);
      }
    }

    async _submitPin() {
      const app = this.app;
      if (!app.activeCompId) {
        globalEventBus.emit('toast:show', { message: 'No active comp! Create one first.', type: 'error' });
        return;
      }
      const byId = id => document.getElementById(id);
      const nameInput = byId('pin-name-input');
      const name = (nameInput && nameInput.value.trim()) || 'Spatial Pin';
      const optGraphic = byId('pin-opt-graphic');
      const optLabel = byId('pin-opt-label');
      const optSelected = byId('pin-opt-selected');
      const optOrient = byId('pin-opt-orient');
      const optMarkers = byId('pin-opt-markers');
      const optAutoShy = byId('pin-opt-autoshy');
      const durInput = byId('pin-duration-input');
      const altInput = byId('pin-altitude-input');
      const scaleRadio = document.querySelector('input[name="pin-scale-mode"]:checked');
      const pinSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pin';
      const pinFeatureId = `pin-${pinSlug}-${Date.now().toString(36)}`;
      const pinAltitude = altInput ? (Number(altInput.value) || 0) : 0;
      const pinDuration = durInput ? Math.max(0.5, Math.min(60, Number(durInput.value) || 4)) : 4;

      const options = {
        featureId: pinFeatureId,
        attachGraphic: optGraphic ? optGraphic.checked : true,
        attachLabel: optLabel ? optLabel.checked : true,
        attachSelected: optSelected ? optSelected.checked : false,
        autoOrient: optOrient ? optOrient.checked : false,
        animateMarkers: optMarkers ? optMarkers.checked : true,
        pinDuration,
        autoShy: optAutoShy ? optAutoShy.checked : true,
        maintainScreenSize: scaleRadio ? scaleRadio.value === 'maintain' : true,
        altitude: pinAltitude,
        color: this._selectedPinColor || '#1473e6'
      };

      const createBtn = byId('pin-modal-create');
      const createLbl = byId('pin-modal-create-label') || createBtn;
      if (createBtn) createBtn.disabled = true;
      if (createLbl) createLbl.textContent = 'Applying...';

      try {
        const pinLat = Number.isFinite(this.state.lat) ? this.state.lat : app.mapState.latitude;
        const pinLng = Number.isFinite(this.state.lng) ? this.state.lng : app.mapState.longitude;
        const pinLayerId = await app.spatialPin.addPin(app.activeCompId, pinLat, pinLng, name, options);
        if (app.featureManager && typeof app.featureManager.registerPin === 'function') {
          app.featureManager.registerPin({
            featureId: pinFeatureId,
            name,
            lat: pinLat,
            lng: pinLng,
            color: options.color,
            altitude: pinAltitude,
            pinLayerId,
            hostPresent: true
          });
        }
        this._renderPinManagerList();
        this._syncSceneRefsBadge();
        const ws = app.systemContext && app.systemContext.workspace;
        if (ws && typeof ws.refreshTabStrips === 'function') ws.refreshTabStrips();
        if (this.canvasEditor) this.canvasEditor.scheduleRender();
        globalEventBus.emit('toast:show', { message: `Applied Spatial Pin "${name}" in AE!`, type: 'success' });
      } catch (error) {
        globalEventBus.emit('toast:show', { message: 'Failed to add Spatial Pin: ' + error.message, type: 'error' });
      } finally {
        if (createBtn) createBtn.disabled = false;
        if (createLbl) createLbl.textContent = 'Apply Pin';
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
        const initLat = (options.camera && Number.isFinite(Number(options.camera.centerLat)))
          ? Number(options.camera.centerLat)
          : (app.mapState && Number.isFinite(app.mapState.latitude) ? app.mapState.latitude : 36.7538);
        const initLng = (options.camera && Number.isFinite(Number(options.camera.centerLng)))
          ? Number(options.camera.centerLng)
          : (app.mapState && Number.isFinite(app.mapState.longitude) ? app.mapState.longitude : 3.0588);
        const initZoom = (options.camera && Number.isFinite(Number(options.camera.zoom)))
          ? Number(options.camera.zoom)
          : (app.mapState && Number.isFinite(app.mapState.zoom) ? app.mapState.zoom : 5);

        this.state.lat = Number(initLat.toFixed(5));
        this.state.lng = Number(initLng.toFixed(5));
        this.state.name = 'Spatial Pin';
        const nameInput = document.getElementById('pin-name-input');
        if (nameInput) nameInput.value = this.state.name;
        this._syncCoordsDom();

        modal.style.display = 'flex';
        modal.classList.add('visible');
        this.isOpen = true;
        this._renderPinManagerList();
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
        const pinLayerId = await app.spatialPin.addPin(app.activeCompId, app.mapState.latitude, app.mapState.longitude, name, { featureId });
        if (app.featureManager && typeof app.featureManager.registerPin === 'function') {
          app.featureManager.registerPin({
            featureId, name, lat: app.mapState.latitude, lng: app.mapState.longitude,
            color: '#1473e6', altitude: 0, pinLayerId, hostPresent: true
          });
        }
        globalEventBus.emit('toast:show', { message: `Spatial Pin "${name}" created in AE!`, type: 'success' });
      } catch (error) {
        globalEventBus.emit('toast:show', { message: 'Failed to add Spatial Pin: ' + error.message, type: 'error' });
      }
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SpatialPinModal };
  }
  if (typeof window !== 'undefined') {
    window.SpatialPinModal = SpatialPinModal;
  }
})();
