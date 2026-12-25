/**
 * Owns toolbar/modals/file-input wiring. Business operations remain delegated
 * to their dedicated controllers; this class only translates DOM intent.
 */
class ToolbarController {
  constructor(appOrDeps) {
    const isDeps = appOrDeps && (appOrDeps.lifecycle || appOrDeps.session);
    this.app = isDeps && appOrDeps.app ? appOrDeps.app : (appOrDeps || {});
    this.lifecycle = (isDeps && appOrDeps.lifecycle) || (this.app && this.app.lifecycle) || null;
    this.session = (isDeps && appOrDeps.session) || (this.app && this.app.session) || null;
    this.viewport = (isDeps && appOrDeps.viewport) || (this.app && this.app.viewport) || null;
    this._geoJsonReader = null;
    this._geoJsonLoadRevision = 0;
    this._geoJsonProgressAt = 0;
    this._recordTogglePending = false;
    this._clearPending = false;
    this._keyframeMutationTails = new Map();
    this._bound = false;
  }

  bind() {
    if (this._bound) return;
    this._bound = true;
    this._selectedPinColor = '#1473e6';
    this._bindMapControls();
    this._bindProviderSettings();
    this._bindCompositionSettings();
    this._bindSpatialPinModal();
    this._bindRouteArcModal();
    this._bindPathStudioModal();
    this._bindActions();
    this._bindGeoJSONImport();
    this._bindModalDismissShortcuts();
  }

  _bindModalDismissShortcuts() {
    const simpleModalIds = [
      'comp-settings-modal',
      'provider-settings-modal'
    ];
    const studioModals = [
      { id: 'spatial-pin-modal', getCtrl: () => this._spatialPinModal },
      { id: 'route-arc-modal', getCtrl: () => this.app && this.app.routeArcModal },
      { id: 'path-studio-modal', getCtrl: () => this.app && this.app.pathStudioModal }
    ];
    const hideModal = (modal) => {
      if (!modal) return;
      modal.style.display = 'none';
      modal.classList.remove('visible');
    };
    const isVisible = (modal) => Boolean(modal && (modal.classList.contains('visible') || (modal.style && modal.style.display && modal.style.display !== 'none')));
    simpleModalIds.forEach((id) => {
      const modal = document.getElementById(id);
      if (modal) {
        this._listen(modal, 'click', (e) => {
          if (e.target === modal) hideModal(modal);
        });
      }
    });
    studioModals.forEach((entry) => {
      const modal = document.getElementById(entry.id);
      if (modal) {
        this._listen(modal, 'click', (e) => {
          if (e.target !== modal) return;
          const ctrl = entry.getCtrl();
          if (ctrl && typeof ctrl.close === 'function') ctrl.close();
          else hideModal(modal);
        });
      }
    });
    if (typeof document !== 'undefined') {
      this._listen(document, 'keydown', (e) => {
        if (!e || e.key !== 'Escape') return;
        const dlg = document.getElementById('opengeo-dialog');
        if (dlg && (dlg.classList.contains('visible') || (dlg.style && dlg.style.display && dlg.style.display !== 'none'))) return;
        for (let i = 0; i < simpleModalIds.length; i++) {
          const modal = document.getElementById(simpleModalIds[i]);
          if (isVisible(modal)) {
            hideModal(modal);
            e.preventDefault();
            return;
          }
        }
        for (let i = 0; i < studioModals.length; i++) {
          const modal = document.getElementById(studioModals[i].id);
          if (isVisible(modal)) {
            const ctrl = studioModals[i].getCtrl();
            if (ctrl && typeof ctrl.close === 'function') ctrl.close();
            else hideModal(modal);
            e.preventDefault();
            return;
          }
        }
      });
    }
  }

  _listen(target, eventName, callback, options) {
    return this.lifecycle.listen(target, eventName, callback, options);
  }

  _bindMapControls() {
    const app = this.app;
    this._listen(document.getElementById('zoom-in'), 'click', () => app.viewport.setZoom(app.viewport.zoom + 0.5));
    this._listen(document.getElementById('zoom-out'), 'click', () => app.viewport.setZoom(app.viewport.zoom - 0.5));
    this._listen(document.getElementById('center-btn'), 'click', () => {
      app.viewport.setCenter(app.config.defaults.centerLat, app.config.defaults.centerLng);
      app.viewport.setZoom(app.config.defaults.zoom);
    });
    this._listen(document.getElementById('preview-mode-btn'), 'click', () => {
      const nextMode = app.previewMode === 'raster' ? 'vector' : 'raster';
      if (app.systemContext && app.systemContext.camera) {
        app.systemContext.camera.setPreviewMode(nextMode);
      } else if (typeof app.setPreviewMode === 'function') {
        app.setPreviewMode(nextMode);
      } else if (app.previewController && typeof app.previewController.setMode === 'function') {
        app.previewController.setMode(nextMode);
      }
    });
  }

  _renderProviderKeyFields(container) {
    if (this._providerSettingsModal) return this._providerSettingsModal.renderKeyFields(container);
  }

  _readProviderKeys() {
    return this._providerSettingsModal ? this._providerSettingsModal.readKeys() : {};
  }

  _fillProviderKeys(settings) {
    if (this._providerSettingsModal) this._providerSettingsModal.fillKeys(settings);
  }

  _bindProviderSettings() {
    if (!this._providerSettingsModal && typeof ProviderSettingsModal !== 'undefined') {
      this._providerSettingsModal = new ProviderSettingsModal(this.app, (t, e, cb, o) => this._listen(t, e, cb, o));
    }
    if (this._providerSettingsModal) this._providerSettingsModal.bind();
  }

  _bindCompositionSettings() {
    const app = this.app;
    const modal = document.getElementById('comp-settings-modal');
    const preset = document.getElementById('comp-preset');
    const name = document.getElementById('comp-name');
    const nameModeButton = document.getElementById('comp-name-mode');
    const nameModeLabel = document.getElementById('comp-name-mode-label');
    const width = document.getElementById('comp-width');
    const height = document.getElementById('comp-height');
    const fps = document.getElementById('comp-fps');
    const duration = document.getElementById('comp-duration');
    if (!modal || !preset || !width || !height || !fps || !duration || !name) return;

    try {
      const saved = JSON.parse(localStorage.getItem('opengeo_comp_settings') || '{}');
      if (saved.preset) preset.value = saved.preset;
      if (saved.width) width.value = saved.width;
      if (saved.height) height.value = saved.height;
      if (saved.fps) fps.value = saved.fps;
      if (saved.duration) duration.value = saved.duration;
    } catch (error) {
      /* localStorage comp settings parse fallback */
    }

    this._listen(preset, 'change', () => {
      const dimensions = {
        hd: [1920, 1080], '4k': [3840, 2160], vertical: [1080, 1920], square: [1080, 1080]
      }[preset.value];
      if (dimensions) { width.value = dimensions[0]; height.value = dimensions[1]; }
    });
    let namingContext = { mode: localStorage.getItem('opengeo_map_naming_mode') === 'project' ? 'project' : 'default', projectName: '', ordinal: '' };
    const applySuggestedName = () => {
      name.value = this._composeSuggestedMapName(namingContext.mode, namingContext.projectName, namingContext.ordinal);
      if (nameModeButton) {
        nameModeButton.setAttribute('aria-pressed', namingContext.mode === 'project' ? 'true' : 'false');
        nameModeButton.title = namingContext.mode === 'project' ? 'Use default OpenGeo name' : 'Use After Effects project name';
        nameModeButton.classList.toggle('active', namingContext.mode === 'project');
        while (nameModeButton.firstChild) nameModeButton.removeChild(nameModeButton.firstChild);
        const icon = document.createElement('i');
        icon.setAttribute('data-lucide', namingContext.mode === 'project' ? 'folder' : 'map');
        nameModeButton.appendChild(icon);
      }
      if (nameModeLabel) nameModeLabel.textContent = namingContext.mode === 'project' ? 'AE project name' : 'Default name';
      if (typeof lucide !== 'undefined' && nameModeButton) setTimeout(() => lucide.createIcons({ root: nameModeButton }), 0);
    };
    if (nameModeButton) this._listen(nameModeButton, 'click', () => {
      namingContext.mode = namingContext.mode === 'project' ? 'default' : 'project';
      localStorage.setItem('opengeo_map_naming_mode', namingContext.mode);
      applySuggestedName();
      name.focus();
      name.select();
    });
    this._listen(document.getElementById('create-comp-btn'), 'click', async () => {
      if (this._openingCompModal) return;
      this._openingCompModal = true;
      try {
        let state = null;
        try {
          state = await app.aeBridge.invoke('project.getState');
          if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.setActiveProjectPath === 'function') {
            StoragePathService.setActiveProjectPath(state && state.isSaved && state.path ? state.path : null);
          }
          if (state && !state.isSaved) {
            globalEventBus.emit('toast:show', { message: 'Please save your AE project first to create local assets.', type: 'error' });
            return;
          }
        } catch (error) {
          console.error('[ToolbarController] Failed to check project state', error);
          globalEventBus.emit('toast:show', { message: 'Unable to connect to After Effects: ' + error.message, type: 'error' });
          return;
        }
        let existingNames = [];
        try {
          const index = await app.aeBridge.invoke('project.listOpenGeoMaps', {}, { timeoutMs: 15000 });
          existingNames = index && Array.isArray(index.maps) ? index.maps.map(item => item && item.displayName) : [];
        } catch (error) {
          console.warn('[ToolbarController] Could not reserve a project map number:', error.message);
        }
        namingContext = {
          mode: localStorage.getItem('opengeo_map_naming_mode') === 'project' ? 'project' : 'default',
          projectName: this._normalizeProjectName(state && state.projectName),
          ordinal: this._createMapOrdinal(existingNames)
        };
        applySuggestedName();
        modal.style.display = 'flex';
        if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
          lucide.createIcons({ root: modal });
        }
        setTimeout(() => { name.focus(); name.select(); }, 0);
      } finally {
        this._openingCompModal = false;
      }
    });
    const close = () => { modal.style.display = 'none'; };
    this._listen(document.getElementById('comp-settings-close'), 'click', close);
    this._listen(document.getElementById('comp-settings-cancel'), 'click', close);
    this._listen(document.getElementById('comp-settings-create'), 'click', () => {
      const settings = {
        displayName: this._normalizeMapName(name.value),
        preset: preset.value,
        width: parseInt(width.value, 10) || 1920,
        height: parseInt(height.value, 10) || 1080,
        fps: parseFloat(fps.value) || 30,
        duration: parseFloat(duration.value) || 30
      };
      localStorage.setItem('opengeo_comp_settings', JSON.stringify(settings));
      close();
      app.compositionController.create(settings);
    });
  }

  _bindSpatialPinModal() {
    if (!this._spatialPinModal && typeof SpatialPinModal !== 'undefined') {
      this._spatialPinModal = new SpatialPinModal(this.app, (t, e, cb, o) => this._listen(t, e, cb, o));
    }
    if (this._spatialPinModal) this._spatialPinModal.bind();
  }

  openRouteArcStudioForFeature(featureId) {
    if (this.app && this.app.routeArcModal && typeof this.app.routeArcModal.openForEdit === 'function') {
      this.app.routeArcModal.openForEdit(featureId);
    }
  }

  openPathStudioForFeature(featureId) {
    if (this.app && this.app.pathStudioModal && typeof this.app.pathStudioModal.openForEdit === 'function') {
      this.app.pathStudioModal.openForEdit(featureId);
    }
  }

  _bindRouteArcModal() {
    const openBtn = document.getElementById('route-arc-btn');
    if (!openBtn) return;
    this._listen(openBtn, 'click', () => {
      if (this.app && this.app.routeArcModal && typeof this.app.routeArcModal.open === 'function') {
        this.app.routeArcModal.open();
      }
    });
  }

  _bindPathStudioModal() {
    const openBtn = document.getElementById('path-studio-btn');
    if (!openBtn) return;
    this._listen(openBtn, 'click', () => {
      if (this.app && this.app.pathStudioModal && typeof this.app.pathStudioModal.open === 'function') {
        this.app.pathStudioModal.open();
      }
    });
  }

  _normalizeMapName(value) {
    const normalized = String(value || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
    return (normalized || 'OpenGeo Map').slice(0, 80);
  }

  _normalizeProjectName(value) {
    const withoutExtension = String(value || '').replace(/\.(aep|aepx|aet)$/i, '');
    return this._normalizeMapName(withoutExtension || 'OpenGeo Map');
  }

  _createMapOrdinal(existingNames) {
    const used = {};
    (Array.isArray(existingNames) ? existingNames : []).forEach(value => {
      const match = String(value || '').match(/(?:\u2022|#)\s*(\d{4})\s*$/);
      if (match) used[match[1]] = true;
    });
    for (let attempt = 0; attempt < 10000; attempt++) {
      const seed = (Date.now() + Math.floor(Math.random() * 9000) + attempt * 7919) % 10000;
      const candidate = ('0000' + String(seed)).slice(-4);
      if (!used[candidate]) return candidate;
    }
    return ('0000' + String(Date.now() % 10000)).slice(-4);
  }

  _composeSuggestedMapName(mode, projectName, ordinal) {
    const base = mode === 'project' && projectName ? projectName : 'OpenGeo Map';
    const suffix = ' \u2022 ' + String(ordinal || '0000');
    const safeBase = this._normalizeMapName(base).slice(0, Math.max(1, 80 - suffix.length)).trim();
    return safeBase + suffix;
  }

  _bindActions() {
    const app = this.app;
    this._listen(document.getElementById('finalize-btn'), 'click', () => {
      if (!app.activeCompId) {
        globalEventBus.emit('toast:show', { message: 'Create or open an OpenGeo composition first.', type: 'error' });
        return;
      }
      if (app.finalizeController) app.finalizeController.finalize();
    });
    this._listen(document.getElementById('dl-cancel'), 'click', () => {
      if (app.finalizeController) app.finalizeController.cancel();
    });
    this._listen(document.getElementById('keyframe-add-btn'), 'click', () => this._addKeyframe());
    this._listen(document.getElementById('keyframe-record-btn'), 'click', () => this._setKeyframeRecording(!app.isKeyframeRecording));
    this._listen(document.getElementById('pin-btn'), 'click', () => this._addSpatialPin());
    this._listen(document.getElementById('clear-markers-btn'), 'click', () => this._clearMapAnimation());
  }

  _bindGeoJSONImport() {
    const input = document.getElementById('geojson-file-input');
    this._listen(document.getElementById('load-geojson-btn'), 'click', () => this._openGeoJSONStudio());
    this._listen(input, 'change', () => {
      const file = input.files && input.files[0];
      if (!file) return;
      this.readGeoJSONFile(file);
      input.value = '';
    });
    if (this.app && this.app.featureRegistry && typeof this.app.featureRegistry.onChange === 'function') {
      this._unsubGeoJSONRegistry = this.app.featureRegistry.onChange(() => this._syncGeoJSONToolbarButton());
    }
    this._syncGeoJSONToolbarButton();
  }

  _syncGeoJSONToolbarButton() {
    const btn = typeof document !== 'undefined' ? document.getElementById('load-geojson-btn') : null;
    if (!btn) return;
    const maps = (this.app && this.app.featureManager && typeof this.app.featureManager.getGeoJSONFeatures === 'function')
      ? this.app.featureManager.getGeoJSONFeatures()
      : [];
    const count = maps.length;
    if (btn.classList && typeof btn.classList.toggle === 'function') {
      btn.classList.toggle('has-geojson-maps', count > 0);
    }
    if (count > 0) {
      btn.setAttribute('data-geojson-count', String(count));
      btn.title = `Manage GeoJSON Maps (${count}) or Upload New`;
    } else {
      btn.removeAttribute('data-geojson-count');
      btn.title = 'Import GeoJSON Map';
    }
  }

  openGeoJSONStudioForFeature(featureId) {
    return this._openGeoJSONStudio(featureId || null);
  }

  promptGeoJSONFile() {
    const input = typeof document !== 'undefined' ? document.getElementById('geojson-file-input') : null;
    if (input) input.click();
  }

  readGeoJSONFile(file) {
    if (!file) return;
    const app = this.app;
    const maxBytes = app.geoJSONValidator ? app.geoJSONValidator.limits.maxBytes : 10 * 1024 * 1024;
    if (file.size > maxBytes) {
      globalEventBus.emit('toast:show', { message: 'GeoJSON is larger than the 10 MB safety limit.', type: 'error', duration: 6000 });
      return;
    }
    const revision = ++this._geoJsonLoadRevision;
    if (this._geoJsonReader && this._geoJsonReader.readyState === FileReader.LOADING) this._geoJsonReader.abort();
    const reader = new FileReader();
    this._geoJsonReader = reader;
    reader.onerror = () => this._finishGeoJSONError(revision, 'Could not read GeoJSON: ' + file.name);
    reader.onabort = () => { if (revision === this._geoJsonLoadRevision) this._geoJsonReader = null; };
    reader.onprogress = event => {
      if (revision !== this._geoJsonLoadRevision || !event.lengthComputable) return;
      const now = Date.now();
      if (now - this._geoJsonProgressAt < 150 && event.loaded < event.total) return;
      this._geoJsonProgressAt = now;
      globalEventBus.emit('ui:status', { message: 'Reading GeoJSON… ' + Math.round(event.loaded / event.total * 100) + '%', isError: false });
    };
    reader.onload = () => { this._finishGeoJSONLoad(revision, file, reader.result); };
    reader.readAsText(file);
  }

  cancelPendingGeoJSONRead() {
    this._geoJsonLoadRevision++;
    if (this._geoJsonReader && this._geoJsonReader.readyState === FileReader.LOADING) {
      this._geoJsonReader.abort();
    }
    this._geoJsonReader = null;
  }

  async _openGeoJSONStudio(targetFeatureId = null) {
    const app = this.app;
    if (!app.geoJSONImportModal || typeof app.geoJSONImportModal.openWorkspace !== 'function') {
      this.promptGeoJSONFile();
      return;
    }
    if (app.geoJSONImportModal.isOpen) return;
    if (app.geoJSONLayer && typeof app.geoJSONLayer.clearGeoJSON === 'function') {
      app.geoJSONLayer.clearGeoJSON();
    }
    const sessionRev = ++this._geoJsonLoadRevision;
    const addedMaps = (app.featureManager && typeof app.featureManager.getGeoJSONFeatures === 'function')
      ? app.featureManager.getGeoJSONFeatures()
      : [];
    const editTargetId = targetFeatureId || (addedMaps.length > 0 ? addedMaps[0].id : null);
    if (typeof app.geoJSONImportModal.setOnApply === 'function') {
      app.geoJSONImportModal.setOnApply(async (appliedConfig) => {
        if (!appliedConfig || !appliedConfig.validation) return null;
        const fInfo = appliedConfig.fileInfo || { name: 'GeoJSON', size: 0 };
        return this._completeGeoJSONImport(this._geoJsonLoadRevision || sessionRev, appliedConfig.validation, fInfo, appliedConfig);
      });
    }

    let importConfig = null;
    try {
      if (editTargetId && app.featureManager && typeof app.featureManager.loadGeoJSONStudioSession === 'function' && typeof app.geoJSONImportModal.openForEdit === 'function') {
        const session = await app.featureManager.loadGeoJSONStudioSession(editTargetId);
        importConfig = await app.geoJSONImportModal.openForEdit(session, addedMaps);
      } else {
        importConfig = await app.geoJSONImportModal.openWorkspace();
      }
    } catch (modalErr) {
      if (app.geoJSONLayer && typeof app.geoJSONLayer.clearGeoJSON === 'function') {
        app.geoJSONLayer.clearGeoJSON();
      }
      if (modalErr && modalErr.message === 'GEOJSON_IMPORT_CANCELLED') {
        globalEventBus.emit('ui:status', { message: 'GeoJSON studio closed.', isError: false });
      } else {
        const msg = 'GeoJSON selection UI failed: ' + (modalErr && modalErr.message ? modalErr.message : 'Unknown error');
        globalEventBus.emit('toast:show', { message: msg, type: 'error', duration: 6000 });
        globalEventBus.emit('ui:status', { message: msg, isError: true });
      }
      return;
    }
    if (!importConfig || !importConfig.validation) return;
    const fileInfo = importConfig.fileInfo || { name: 'GeoJSON', size: 0 };
    await this._completeGeoJSONImport(this._geoJsonLoadRevision || sessionRev, importConfig.validation, fileInfo, importConfig);
  }

  async _setKeyframeRecording(enabled, options = {}) {
    const app = this.app;
    const compId = options.compId === undefined ? app.activeCompId : options.compId;
    if (enabled && !compId) {
      this.syncKeyframeRecordingState(null);
      if (!options.silent) globalEventBus.emit('toast:show', { message: 'Create or open an OpenGeo composition before recording.', type: 'error' });
      return false;
    }
    if (this._recordTogglePending) return false;
    this._recordTogglePending = true;
    try {
      if (app.syncEngine) app.syncEngine.setKeyframeRecording(!!enabled, compId);
      if (app.activeCompId === compId) this.syncKeyframeRecordingState(compId);

      if (enabled) {
        const added = await this._addKeyframe({ silent: true, compId });
        if (!added) {
          if (app.syncEngine) app.syncEngine.setKeyframeRecording(false, compId);
          if (app.activeCompId === compId) this.syncKeyframeRecordingState(compId);
          return false;
        }
      }

      if (!options.silent && app.activeCompId === compId) {
        globalEventBus.emit('toast:show', {
          message: enabled ? 'Recording started; the initial keyframe was added at the current AE time.' : 'Keyframe recording stopped for this map.',
          type: enabled ? 'info' : 'success', duration: 2400
        });
      }
      return true;
    } finally {
      this._recordTogglePending = false;
    }
  }

  syncKeyframeRecordingState(compId) {
    const app = this.app;
    const enabled = !!(app.syncEngine && app.syncEngine.isKeyframeRecordingEnabled(compId));
    app.isKeyframeRecording = enabled;
    const button = document.getElementById('keyframe-record-btn');
    if (button) {
      button.classList.toggle('active', enabled);
      button.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      button.title = enabled
        ? 'Recording map moves as keyframes. Click to stop recording.'
        : 'Record map moves as keyframes at the current AE time';
      const label = document.getElementById('keyframe-record-label');
      if (label) label.textContent = enabled ? 'Recording' : 'Record';
    }
    return enabled;
  }

  async _addSpatialPin(options = {}) {
    if (!this._spatialPinModal && typeof SpatialPinModal !== 'undefined') {
      this._spatialPinModal = new SpatialPinModal(this.app, (t, e, cb, o) => this._listen(t, e, cb, o));
      if (typeof this._spatialPinModal.bind === 'function') this._spatialPinModal.bind();
    }
    if (this._spatialPinModal) return this._spatialPinModal.open(options);
  }

  async _addKeyframe(options = {}) {
    const app = this.app;
    const compId = options.compId === undefined ? app.activeCompId : options.compId;
    if (!compId) {
      if (!options.silent) globalEventBus.emit('toast:show', { message: 'No active comp! Create one first.', type: 'error' });
      return false;
    }
    if (app.finalizeController && app.finalizeController.isFinalizing) {
      if (!options.silent) globalEventBus.emit('toast:show', {
        message: 'Finalize is already reading the camera path. Wait for it to finish before adding another key.',
        type: 'warning', duration: 5000
      });
      return false;
    }
    const camera = {
      lat: app.mapState.latitude,
      lng: app.mapState.longitude,
      zoom: app.mapState.compZoom,
      pitch: app.mapState.pitch || 0,
      bearing: app.mapState.bearing || 0
    };
    const mutationKey = String(compId);
    const previous = this._keyframeMutationTails.get(mutationKey) || Promise.resolve(true);
    const operation = previous.then(async () => {
      try {
        // Add Key is an explicit user command. Supersede debounced Live Sync
        // work before entering the host so it cannot sit behind a stale tile
        // build or trigger a second, redundant viewport preview afterwards.
        app.syncManager.prepareForKeyframeMutation();
        await app.aeBridge.invoke('keyframe.add', {
          compId, lat: camera.lat, lng: camera.lng, zoom: camera.zoom, pitch: camera.pitch, bearing: camera.bearing
        });
        if (!options.silent) globalEventBus.emit('toast:show', { message: 'Keyframe added!', type: 'success' });
        if (app.activeCompId === compId) app.syncManager.queueTrajectoryPreview();
        return true;
      } catch (error) {
        globalEventBus.emit('toast:show', { message: 'Error adding keyframe: ' + error.message, type: 'error' });
        return false;
      }
    });
    this._keyframeMutationTails.set(mutationKey, operation);
    operation.then(() => {
      if (this._keyframeMutationTails.get(mutationKey) === operation) {
        this._keyframeMutationTails.delete(mutationKey);
      }
    });
    return operation;
  }

  hasPendingKeyframeMutation(compId) {
    return !!compId && this._keyframeMutationTails.has(String(compId));
  }

  async waitForKeyframeMutations(compId) {
    if (!compId) return true;
    const pending = this._keyframeMutationTails.get(String(compId));
    if (!pending) return true;
    return pending;
  }

  async _clearMapAnimation() {
    if (this._clearPending) return false;
    const app = this.app;
    const compId = app.activeCompId;
    if (!compId) {
      globalEventBus.emit('marker:clear');
      globalEventBus.emit('geojson:clear');
      globalEventBus.emit('toast:show', { message: 'Preview markers cleared.', type: 'info' });
      return true;
    }
    const confirmed = await app.dialog.confirm({
      title: 'Clear map animation',
      message: 'Remove all Latitude, Longitude, and Zoom keyframes from this map? The current camera view will be preserved. Vector layers and finalized tiles will not be deleted.',
      confirmLabel: 'Clear Keyframes', cancelLabel: 'Cancel', danger: true
    });
    if (!confirmed) return false;
    if (app.activeCompId !== compId) {
      globalEventBus.emit('toast:show', { message: 'Clear cancelled because the active map changed.', type: 'warning' });
      return false;
    }
    this._clearPending = true;
    try {
      app.syncManager.prepareForKeyframeMutation();
      const result = await app.aeBridge.invoke('keyframe.clear', { compId });
      if (app.syncEngine) app.syncEngine.setKeyframeRecording(false, compId);
      if (app.activeCompId === compId) {
        this.syncKeyframeRecordingState(compId);
        globalEventBus.emit('marker:clear');
        globalEventBus.emit('geojson:clear');
      }
      const removed = result && Number.isFinite(Number(result.keysRemoved)) ? Number(result.keysRemoved) : 0;
      globalEventBus.emit('toast:show', { message: `Map animation cleared (${removed} keyframes removed).`, type: 'success', duration: 3000 });
      return true;
    } catch (error) {
      globalEventBus.emit('toast:show', { message: 'Could not clear map animation: ' + error.message, type: 'error', duration: 5000 });
      return false;
    } finally {
      this._clearPending = false;
    }
  }

  _finishGeoJSONError(revision, message) {
    if (revision !== this._geoJsonLoadRevision) return;
    this._geoJsonReader = null;
    globalEventBus.emit('toast:show', { message, type: 'error' });
  }

  async openValidatedGeoJSON(validation, fileInfo, options = {}) {
    if (!validation || !validation.ok) return null;
    const app = this.app;
    const revision = ++this._geoJsonLoadRevision;
    const info = fileInfo && typeof fileInfo === 'object' ? fileInfo : { name: 'GeoJSON Dataset', size: 0 };
    const modalOpts = Object.assign({ uploadAsNew: true }, options);
    const modal = app.geoJSONImportModal;
    if (modal && modal.isOpen && typeof modal.loadValidatedDataset === 'function') {
      modal.loadValidatedDataset(validation, info, modalOpts);
      globalEventBus.emit('ui:status', { message: `Loaded into GeoJSON Studio: ${info.name}`, isError: false });
      return null;
    }
    if (!modal || typeof modal.open !== 'function') return null;
    if (app.geoJSONLayer && typeof app.geoJSONLayer.clearGeoJSON === 'function') app.geoJSONLayer.clearGeoJSON();
    if (typeof modal.setOnApply === 'function') {
      modal.setOnApply(async (cfg) => (cfg && cfg.validation)
        ? this._completeGeoJSONImport(this._geoJsonLoadRevision || revision, cfg.validation, cfg.fileInfo || info, cfg)
        : null);
    }
    try {
      const cfg = await modal.open(validation, info, modalOpts);
      if (revision !== this._geoJsonLoadRevision && !(cfg && cfg.validation)) return null;
      return await this._completeGeoJSONImport(this._geoJsonLoadRevision, (cfg && cfg.validation) || validation, (cfg && cfg.fileInfo) || info, cfg);
    } catch (modalErr) {
      if (app.geoJSONLayer && typeof app.geoJSONLayer.clearGeoJSON === 'function') app.geoJSONLayer.clearGeoJSON();
      if (modalErr && modalErr.message === 'GEOJSON_IMPORT_CANCELLED') {
        globalEventBus.emit('ui:status', { message: 'GeoJSON import cancelled.', isError: false });
      } else {
        const msg = 'GeoJSON selection UI failed: ' + ((modalErr && modalErr.message) || 'Unknown error');
        globalEventBus.emit('toast:show', { message: msg, type: 'error', duration: 6000 });
        globalEventBus.emit('ui:status', { message: msg, isError: true });
      }
      return null;
    }
  }

  async _finishGeoJSONLoad(revision, file, source) {
    if (revision !== this._geoJsonLoadRevision) return;
    this._geoJsonReader = null;
    const app = this.app;
    const validation = app.geoJSONValidator
      ? app.geoJSONValidator.parse(source, { sourceBytes: file.size })
      : { ok: false, error: { message: 'GeoJSON validation is unavailable.' } };
    if (!validation.ok) {
      globalEventBus.emit('toast:show', { message: validation.error.message, type: 'error', duration: 6000 });
      globalEventBus.emit('ui:status', { message: validation.error.message, isError: true });
      return;
    }

    // If GeoJSON Studio modal is already open, inject the dataset directly inside it
    if (app.geoJSONImportModal && app.geoJSONImportModal.isOpen && typeof app.geoJSONImportModal.loadValidatedDataset === 'function') {
      app.geoJSONImportModal.loadValidatedDataset(validation, { name: file.name, size: file.size });
      globalEventBus.emit('ui:status', { message: `Loaded into GeoJSON Studio: ${file.name}`, isError: false });
      return;
    }

    let importConfig = null;
    if (app.geoJSONImportModal && typeof app.geoJSONImportModal.open === 'function') {
      if (app.geoJSONLayer && typeof app.geoJSONLayer.clearGeoJSON === 'function') {
        app.geoJSONLayer.clearGeoJSON();
      }
      if (typeof app.geoJSONImportModal.setOnApply === 'function') {
        app.geoJSONImportModal.setOnApply(async (appliedConfig) => {
          if (!appliedConfig || !appliedConfig.validation) return null;
          const fInfo = appliedConfig.fileInfo || file;
          return this._completeGeoJSONImport(this._geoJsonLoadRevision || revision, appliedConfig.validation, fInfo, appliedConfig);
        });
      }
      try {
        importConfig = await app.geoJSONImportModal.open(validation, { name: file.name, size: file.size });
      } catch (modalErr) {
        if (app.geoJSONLayer && typeof app.geoJSONLayer.clearGeoJSON === 'function') {
          app.geoJSONLayer.clearGeoJSON();
        }
        if (modalErr && modalErr.message === 'GEOJSON_IMPORT_CANCELLED') {
          globalEventBus.emit('ui:status', { message: 'GeoJSON import cancelled.', isError: false });
        } else {
          const msg = 'GeoJSON selection UI failed: ' + (modalErr && modalErr.message ? modalErr.message : 'Unknown error');
          globalEventBus.emit('toast:show', { message: msg, type: 'error', duration: 6000 });
          globalEventBus.emit('ui:status', { message: msg, isError: true });
        }
        return;
      }
    } else if (app.geoJSONLayer) {
      const result = app.geoJSONLayer.loadGeoJSON(validation);
      if (!result || !result.ok) {
        const message = result && result.error ? result.error.message : 'GeoJSON could not be rendered.';
        globalEventBus.emit('toast:show', { message, type: 'error', duration: 6000 });
        return;
      }
    }
    const activeValidation = (importConfig && importConfig.validation) ? importConfig.validation : validation;
    const activeFile = (importConfig && importConfig.fileInfo) ? importConfig.fileInfo : file;
    if (revision !== this._geoJsonLoadRevision && !(importConfig && importConfig.validation)) return;
    await this._completeGeoJSONImport(this._geoJsonLoadRevision, activeValidation, activeFile, importConfig);
  }

  async _completeGeoJSONImport(revision, validation, file, importConfig) {
    const app = this.app;
    if (importConfig && importConfig.fitCamera) {
      const engine = (typeof window !== 'undefined' && window.GeoJSONEngine) ||
        (typeof global !== 'undefined' && global.GeoJSONEngine) ||
        (typeof GeoJSONEngine !== 'undefined' ? GeoJSONEngine : null);
      if (engine && typeof engine.computeCameraFramingForFeatures === 'function') {
        const framing = engine.computeCameraFramingForFeatures(
          importConfig.selectedFeatures || validation.features
        );
        if (framing && app.viewport) {
          app.viewport.setCenter(framing.lat, framing.lon);
          app.viewport.setZoom(framing.zoom);
        }
      }
    }

    let previewPayload;
    try {
      previewPayload = app.vectorMapManager.buildGeoJSONPreviewPayload(validation, file.name, { importConfig });
    } catch (buildErr) {
      const msg = buildErr && buildErr.message ? buildErr.message : 'Could not build GeoJSON geometry.';
      globalEventBus.emit('toast:show', { message: msg, type: 'error', duration: 6000 });
      globalEventBus.emit('ui:status', { message: msg, isError: true });
      return;
    }
    const isEditing = Boolean(importConfig && importConfig.editingFeatureId);
    const persistStudioSource = async (featureId, documentIdOverride = null) => {
      if (app.featureManager && typeof app.featureManager.saveGeoJSONStudioSource === 'function') {
        await app.featureManager.saveGeoJSONStudioSource(
          featureId || previewPayload.featureId,
          validation,
          file,
          importConfig && importConfig.studioState ? importConfig.studioState : null,
          documentIdOverride ? { documentId: documentIdOverride } : {}
        );
      }
    };
    const registerPreviewOnly = async () => {
      await app.featureManager.registerPreview(previewPayload, 'geojson');
      await persistStudioSource(previewPayload.featureId);
      app.geoJSONLayer.clearGeoJSON();
    };
    const activeMapCompId = app.compositionController
      ? await app.compositionController.resolveActiveMapTarget()
      : app.activeCompId;
    if (revision !== this._geoJsonLoadRevision) return;
    if (!activeMapCompId) {
      try {
        await registerPreviewOnly();
        const message = `GeoJSON preview loaded: ${file.name}. It is available in Layers and can be sent to AE after creating a composition.`;
        globalEventBus.emit('toast:show', { message, type: 'info', duration: 7000 });
        globalEventBus.emit('ui:status', { message: 'GeoJSON preview only — no active Map composition.', isError: false });
        return previewPayload.featureId;
      } catch (error) {
        globalEventBus.emit('toast:show', { message: `GeoJSON is visible, but could not be added to Layers: ${error.message}`, type: 'error', duration: 7000 });
      }
      return null;
    }
    if (!app.vectorMapManager || typeof app.vectorMapManager.drawGeoJSONInAE !== 'function') {
      globalEventBus.emit('toast:show', { message: 'GeoJSON preview loaded, but the After Effects drawing service is unavailable.', type: 'error', duration: 6000 });
      return;
    }
    const targetDocId = app.session ? app.session.documentId : null;
    const existingItem = isEditing && app.featureRegistry ? app.featureRegistry.get(importConfig.editingFeatureId) : null;
    if (isEditing && existingItem && existingItem.hostPresent && importConfig.canLivePatch === true &&
        app.featureManager && typeof app.featureManager.patchGeoJSONStylesLive === 'function') {
      try {
        const patched = await app.featureManager.patchGeoJSONStylesLive(existingItem.id, previewPayload, {
          showLabel: importConfig.createLabels !== false,
          standUpright: Boolean(importConfig.standUpright)
        });
        if (patched) {
          await persistStudioSource(existingItem.id, targetDocId);
          app.geoJSONLayer.clearGeoJSON();
          globalEventBus.emit('toast:show', { message: `Updated GeoJSON styles live in AE: ${file.name}`, type: 'success', duration: 3200 });
          globalEventBus.emit('ui:status', { message: 'GeoJSON styles patched live in After Effects.', isError: false });
          return existingItem.id;
        }
      } catch (_liveErr) { /* fallback to full draw */ }
    }
    globalEventBus.emit('ui:status', { message: `Drawing GeoJSON in After Effects… ${file.name}`, isError: false });
    try {
      const aeResult = await app.vectorMapManager.drawGeoJSONInAE(validation, { name: file.name, size: file.size, importConfig });
      if (revision !== this._geoJsonLoadRevision) return;
      if (aeResult && aeResult.registryDeferred) {
        app.geoJSONLayer.clearGeoJSON();
        globalEventBus.emit('toast:show', {
          message: `GeoJSON drawn in the previous composition: ${file.name}. Switch back to that map to view or edit it in Layers.`,
          type: 'info', duration: 6000
        });
        globalEventBus.emit('ui:status', { message: 'GeoJSON drawn in previous composition.', isError: false });
        return;
      }
      await persistStudioSource((aeResult && aeResult.featureId) || previewPayload.featureId, targetDocId);
      // The persisted FeatureOverlay becomes the sole preview owner after the
      // AE transaction succeeds, preventing duplicate strokes.
      app.geoJSONLayer.clearGeoJSON();
      const paths = aeResult && Number.isFinite(Number(aeResult.paths)) ? Number(aeResult.paths) : 0;
      const count = importConfig && importConfig.selectedFeatures
        ? importConfig.selectedFeatures.length
        : (Array.isArray(validation.features) ? validation.features.length : 0);
      globalEventBus.emit('toast:show', {
        message: `${isEditing ? 'GeoJSON updated' : 'GeoJSON drawn'} in AE: ${file.name} (${count} features, ${paths} paths)`,
        type: 'success', duration: 5000
      });
      globalEventBus.emit('ui:status', { message: isEditing ? 'GeoJSON map updated in After Effects.' : 'GeoJSON preview and AE drawing complete.', isError: false });
      return (aeResult && aeResult.featureId) || previewPayload.featureId;
    } catch (error) {
      if (revision !== this._geoJsonLoadRevision) return;
      try { await registerPreviewOnly(); }
      catch (previewError) {
        const message = `GeoJSON drawing failed and its preview could not be registered: ${previewError.message}`;
        globalEventBus.emit('toast:show', { message, type: 'error', duration: 7000 });
        globalEventBus.emit('ui:status', { message, isError: true });
        return;
      }
      const message = `AE drawing was unavailable; ${file.name} was kept in Layers as Preview only. Open an OpenGeo map and use the draw button.`;
      globalEventBus.emit('toast:show', { message, type: 'warning', duration: 7000 });
      globalEventBus.emit('ui:status', { message, isError: false });
    }
  }

  dispose() {
    this.cancelPendingGeoJSONRead();
    if (this._providerSettingsModal && typeof this._providerSettingsModal.dispose === 'function') {
      try { this._providerSettingsModal.dispose(); } catch (_e) {}
    }
    if (this._spatialPinModal && typeof this._spatialPinModal.dispose === 'function') {
      try { this._spatialPinModal.dispose(); } catch (_e) {}
    }
    if (this._unsubGeoJSONRegistry) {
      try { this._unsubGeoJSONRegistry(); } catch (_e) {}
      this._unsubGeoJSONRegistry = null;
    }
    this._keyframeMutationTails.clear();
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = ToolbarController;

if (typeof window !== 'undefined') window.ToolbarController = ToolbarController;
