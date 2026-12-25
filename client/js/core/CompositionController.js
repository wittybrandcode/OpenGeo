/** Owns composition creation, active-document hydration and guarded metadata writes. */
class CompositionController {
  constructor(appOrDeps) {
    const isDeps = appOrDeps && (appOrDeps.session || appOrDeps.syncEngine);
    this.app = isDeps && appOrDeps.app ? appOrDeps.app : (appOrDeps || {});
    this.session = (isDeps && appOrDeps.session) || (this.app && this.app.session) || null;
    this.syncEngine = (isDeps && appOrDeps.syncEngine) || (this.app && this.app.syncEngine) || null;
    this.stateHydrator = (isDeps && appOrDeps.stateHydrator) || (this.app && this.app.stateHydrator) || null;
    this.metadataManager = (isDeps && appOrDeps.metadataManager) || (this.app && this.app.metadataManager) || null;
    this.providerManager = (isDeps && appOrDeps.providerManager) || (this.app && this.app.providerManager) || null;
    this.viewport = (isDeps && appOrDeps.viewport) || (this.app && this.app.viewport) || null;
    this.loadRevision = 0;
    this.saveTimer = null;
    this._isLoading = false;
    this._pendingAeCamera = null;
    this._lastLoadedCompId = null;
  }

  create(settings) {
    this.app.session.createDocument();
    this.app.syncEngine.beginNewDocument();
    if (this.app.toolbarController) this.app.toolbarController.syncKeyframeRecordingState(null);
    this.app.session.setComposition({ width: settings.width, height: settings.height, displayName: settings.displayName || 'OpenGeo Map' });
    if (this.app.coordinator && typeof this.app.coordinator.updateUIInfo === 'function') this.app.coordinator.updateUIInfo();
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('resize'));
    return this.app.syncManager.exportToAE(true, false, false, settings);
  }

  hydrate(state, compId) {
    if (this.app.coordinator && typeof this.app.coordinator.setViewportSuppressed === 'function') this.app.coordinator.setViewportSuppressed(true);
    this.app.syncEngine.isApplyingAeState = true;
    try {
      const result = this.app.stateHydrator.hydrate(state, compId);
      if (!result.ok) throw Object.assign(new Error(result.error.message), { code: result.error.code });
      const restored = result.snapshot;
      this.refreshFrame();
      this.app.settingsPanel.updateState(restored.providerId, restored.camera.tileSize, localStorage.getItem('opengeo_theme') || 'dark');
      const provider = this.app.providerManager.getProvider(restored.providerId);
      if (provider) {
        this.app.viewport.minZoom = provider.minZoom || 2;
        this.app.viewport.maxZoom = provider.maxZoom || 19;
        this.app.tileManager.setSource(restored.providerId, this.app.providerManager.getSignature(restored.providerId));
        this.app.settingsPanel.updateAttribution(restored.providerId);
      }
      if (restored && restored.camera && this.app.viewport && typeof this.app.viewport.setCenter === 'function') {
        this.app.viewport.setCenter(restored.camera.lat, restored.camera.lng);
        if (typeof this.app.viewport.setZoom === 'function' && typeof this.app.viewport.clampZoom === 'function') {
          this.app.viewport.setZoom(this.app.viewport.clampZoom(this.app.mapState.getUIZoom()));
        }
        if (typeof this.app.viewport.setPitch === 'function' && restored.camera.pitch !== undefined) {
          this.app.viewport.setPitch(restored.camera.pitch);
          if (this.app.locationHudController) this.app.locationHudController.updatePitch(restored.camera.pitch, restored.camera.bearing);
        }
        if (typeof this.app.viewport.setBearing === 'function' && restored.camera.bearing !== undefined) {
          this.app.viewport.setBearing(restored.camera.bearing);
          if (this.app.locationHudController && typeof this.app.locationHudController.updateBearing === 'function') {
            this.app.locationHudController.updateBearing(restored.camera.bearing);
          }
        }
      }
      if (this.app.locationHudController) {
        this.app.locationHudController.updateFramingBadge();
        this.app.locationHudController.update();
      }
      return result;
    } finally {
      this.app.syncEngine.isApplyingAeState = false;
      if (this.app.coordinator && typeof this.app.coordinator.setViewportSuppressed === 'function') this.app.coordinator.setViewportSuppressed(false);
    }
  }

  async load(compId, options = {}) {
    const revision = ++this.loadRevision;
    this._isLoading = true;
    this._pendingAeCamera = null;
    let loadSucceeded = false;
    const liveCamera = options && options.liveCamera ? options.liveCamera : null;
    const previewDrafts = this.app.featureManager
      ? this.app.featureManager.registry.list().filter(item => item.hostPresent === false && item.previewPayload && !item.wasHostPresent)
      : [];
    const previousCompId = this._lastLoadedCompId;
    this.app.activeCompId = compId;
    this._lastLoadedCompId = compId || null;
    if (String(previousCompId || '') !== String(compId || '')) {
      if (this.app.livePatcher && typeof this.app.livePatcher.cancelAll === 'function') {
        this.app.livePatcher.cancelAll();
      }
      const ws = this.app.studioWorkspace || (this.app.systemContext && this.app.systemContext.workspace);
      if (ws && typeof ws.closeAll === 'function') {
        ws.closeAll({ cancelling: true });
      } else {
        ['geoJSONImportModal', 'routeArcModal', 'pathStudioModal', 'spatialPinModal'].forEach((k) => {
          const m = this.app[k];
          if (m && m.isOpen && typeof m.close === 'function') m.close({ cancelling: true });
        });
      }
      ['cameraMotionModal', 'colorPaletteModal', 'labelStudioModal'].forEach((k) => {
        const m = this.app[k];
        if (m && (m.isOpen || m._isOpen) && typeof m.close === 'function') m.close({ cancelling: true });
      });
    }
    this.cancelPendingSave();
    if (this.app.syncManager) {
      this.app.syncManager._providerOverrideActive = false;
      if (typeof this.app.syncManager.invalidateBackgroundWork === 'function') {
        this.app.syncManager.invalidateBackgroundWork();
      }
    }
    try {
      if (!compId) {
        if (this.app.featureManager) {
          const preservedDraftPayloads = {};
          previewDrafts.forEach(item => {
            if (item && item.id && item.previewPayload) preservedDraftPayloads[String(item.id)] = item.previewPayload;
          });
          await this.app.featureManager.hydrate(previewDrafts, { preservedPayloads: preservedDraftPayloads });
        }
        if (revision !== this.loadRevision || this.app.activeCompId) return false;
        if (this.app.previewController && typeof this.app.previewController.scheduleRender === 'function') this.app.previewController.scheduleRender();
        globalEventBus.emit('ui:status', { message: 'No active OpenGeo composition.', isError: false });
        return false;
      }
      const state = await this.app.metadataManager.loadFromComp(compId);
      if (revision !== this.loadRevision || this.app.activeCompId !== compId) return false;
      if (!state) {
        if (this.app.session) {
          if (typeof this.app.session.setFinalized === 'function') this.app.session.setFinalized(false);
          if (typeof this.app.session.setDocumentId === 'function') this.app.session.setDocumentId(null);
          else this.app.session.documentId = null;
        }
        if (this.app.featureManager) await this.app.featureManager.hydrate([]);
        if (revision !== this.loadRevision || this.app.activeCompId !== compId) return false;
        this._isLoading = false;
        const effectiveCamera = this._pendingAeCamera || liveCamera;
        this._pendingAeCamera = null;
        if (effectiveCamera && this.app.coordinator && typeof this.app.coordinator._onAeCamera === 'function') {
          this.app.coordinator._onAeCamera(effectiveCamera);
        }
        return false;
      }
      const mergedState = liveCamera ? Object.assign({}, state, {
        centerLat: Number.isFinite(Number(liveCamera.lat)) ? Number(liveCamera.lat) : state.centerLat,
        centerLng: Number.isFinite(Number(liveCamera.lng)) ? Number(liveCamera.lng) : state.centerLng,
        zoom: Number.isFinite(Number(liveCamera.zoom)) ? Number(liveCamera.zoom) : state.zoom,
        pitch: Number.isFinite(Number(liveCamera.pitch)) ? Number(liveCamera.pitch) : state.pitch,
        bearing: Number.isFinite(Number(liveCamera.bearing)) ? Number(liveCamera.bearing) : state.bearing
      }) : state;
      this.hydrate(mergedState, compId);
      if (this.app.colorPaletteService && typeof this.app.colorPaletteService.restoreForComposition === 'function') {
        let aeThemeMeta = null;
        if (typeof this.app.colorPaletteService.readFromAEController === 'function' && this.app.aeBridge) {
          try {
            const aeCtrl = await this.app.colorPaletteService.readFromAEController(this.app);
            if (aeCtrl && aeCtrl.found && aeCtrl.tokens) {
              aeThemeMeta = {
                id: aeCtrl.themeId || (typeof state.colorPalette === 'string' ? state.colorPalette : (state.colorPalette && state.colorPalette.id)) || `ae-comp-${compId}`,
                name: aeCtrl.themeName || 'AE Composition Theme',
                tone: aeCtrl.tone || undefined,
                tokens: aeCtrl.tokens,
                styleDna: aeCtrl.styleDna || undefined,
                mapStyle: aeCtrl.grade ? { grade: aeCtrl.grade } : undefined
              };
            }
          } catch (_aeReadErr) {}
        }
        try {
          // Prefer live AE OpenGeo Theme Controller if present, else saved comp metadata, else clean default (never leak prior comp's theme!)
          this.app.colorPaletteService.restoreForComposition(aeThemeMeta || state.colorPalette || null);
        } catch (_palRestErr) {}
      }
      if (state.labelProfiles && this.app.labelStyleService && typeof this.app.labelStyleService.restoreForComposition === 'function') {
        try { this.app.labelStyleService.restoreForComposition(state.labelProfiles); } catch (_lblRestErr) {}
      }
      if (this.app.syncEngine) {
        this.app.syncEngine._lastAeCamState = liveCamera
          ? `${liveCamera.lat}_${liveCamera.lng}_${liveCamera.zoom}_${liveCamera.bearing || 0}_${liveCamera.pitch || 0}`
          : null;
      }
      if (this.app.featureManager) {
        const features = Array.isArray(state.features) ? state.features.slice() : [];
        const known = {};
        features.forEach(item => { if (item && item.id) known[String(item.id)] = true; });
        const preservedPayloads = {};
        previewDrafts.forEach(item => {
          if (!known[String(item.id)]) {
            features.push(item);
            if (item.previewPayload) preservedPayloads[String(item.id)] = item.previewPayload;
          }
        });
        await this.app.featureManager.hydrate(features, { preservedPayloads });
      }
      if (revision !== this.loadRevision || this.app.activeCompId !== compId) return false;
      if (this.app.previewController && typeof this.app.previewController.triggerTileUpdate === 'function') this.app.previewController.triggerTileUpdate();
      if (this.app.coordinator && typeof this.app.coordinator.updateUIInfo === 'function') this.app.coordinator.updateUIInfo();
      globalEventBus.emit('ui:status', { message: 'Loaded comp state', isError: false });
      loadSucceeded = true;
      return true;
    } catch (loadErr) {
      const msg = loadErr && loadErr.message ? loadErr.message : 'Failed to load composition state.';
      console.warn('[CompositionController] Load failed:', msg);
      globalEventBus.emit('ui:status', { message: msg, isError: true });
      globalEventBus.emit('toast:show', { message: msg, type: 'warning', duration: 5000 });
      return false;
    } finally {
      if (revision === this.loadRevision) {
        this._isLoading = false;
        const deferredCamera = this._pendingAeCamera;
        this._pendingAeCamera = null;
        if (loadSucceeded && deferredCamera && this.app.activeCompId === compId && this.app.coordinator && typeof this.app.coordinator._onAeCamera === 'function') {
          this.app.coordinator._onAeCamera(deferredCamera);
        }
      }
    }
  }

  async resolveActiveMapTarget() {
    let state = null;
    try {
      state = await this.app.aeBridge.invoke('camera.getActive', {}, { timeoutMs: 10000 });
    } catch (error) {
      console.warn('[CompositionController] Could not validate the active OpenGeo map:', error.message);
      // A transient CEP/Host failure is not evidence that the current map was
      // closed. Refuse the pending draw, but preserve the last confirmed UI
      // identity until a successful host response explicitly reports no map.
      return null;
    }
    const nextCompId = state && state.compId && state.controllerId ? state.compId : null;
    const currentCompId = this.app.activeCompId;
    const changed = String(currentCompId || '') !== String(nextCompId || '');
    if (changed) {
      if (this.app.syncEngine) this.app.syncEngine.setActiveComp(nextCompId);
      else this.app.activeCompId = nextCompId;
      if (this.app.toolbarController) this.app.toolbarController.syncKeyframeRecordingState(nextCompId);
      await this.load(nextCompId, { liveCamera: state && state.camera ? state.camera : null });
    }
    return nextCompId;
  }

  refreshFrame() {
    const box = typeof document.querySelector === 'function' ? document.querySelector('.framing-box-inner') : null;
    if (!box || !this.app.mapState) return;
    box.style.width = this.app.mapState.frameWidth + 'px';
    box.style.height = this.app.mapState.frameHeight + 'px';
  }

  scheduleSave() {
    this.cancelPendingSave();
    if (this._isLoading) return;
    const compId = this.app.activeCompId;
    const documentId = this.app.session ? this.app.session.documentId : null;
    const loadRevision = this.loadRevision;
    this.saveTimer = setTimeout(async () => {
      this.saveTimer = null;
      const suppressed = this.app.coordinator && typeof this.app.coordinator.isViewportSuppressed === 'function' ? this.app.coordinator.isViewportSuppressed() : false;
      if (!compId || suppressed || this.app.activeCompId !== compId ||
          this.loadRevision !== loadRevision || !this.app.session || this.app.session.documentId !== documentId) return;
      try {
        if (this.app.session && this.app.colorPaletteService && typeof this.app.colorPaletteService.getActive === 'function') {
          const ap = this.app.colorPaletteService.getActive();
          this.app.session.colorPalette = ap ? (ap.builtIn ? ap.id : ap) : null;
        }
        if (this.app.session && this.app.labelStyleService && typeof this.app.labelStyleService.getAllProfiles === 'function') {
          this.app.session.labelProfiles = this.app.labelStyleService.getAllProfiles();
        }
        await this.app.metadataManager.saveToComp(compId, this.app.viewport, this.app.tileManager, this.app.session);
      } catch (saveErr) {
        console.warn('[CompositionController] Scheduled metadata save failed:', saveErr && saveErr.message ? saveErr.message : saveErr);
      }
    }, 500);
  }

  cancelPendingSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
  }

  dispose() {
    this.loadRevision += 1;
    this.cancelPendingSave();
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = CompositionController;

if (typeof window !== 'undefined') window.CompositionController = CompositionController;
