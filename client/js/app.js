class App {
  constructor() {
    this.config = OpenGeoConfig;
    this.aeBridge = new AEBridge();
    this.lifecycle = new ApplicationLifecycle(globalEventBus);
    this.operationLogger = typeof OperationLogger !== 'undefined' ? new OperationLogger(globalEventBus) : null;
    this._suppressViewportEffects = false;
    this.isKeyframeRecording = false;
    this.previewMode = localStorage.getItem('opengeo_preview_mode') === 'vector' ? 'vector' : 'raster';
    
    // Initialize New Core Foundation Services
    this.geoDataRepository = typeof GeoDataRepository !== 'undefined' ? new GeoDataRepository() : null;
    this.osmBoundaryService = typeof OsmBoundaryService !== 'undefined'
      ? new OsmBoundaryService(this.geoDataRepository) : null;
    this.cartographyPolicy = typeof CartographyPolicy !== 'undefined'
      ? new CartographyPolicy(this.geoDataRepository) : null;
    this.geographyIdentityResolver = typeof GeographyIdentityResolver !== 'undefined'
      ? new GeographyIdentityResolver(this.geoDataRepository) : null;
    this.jobManager = typeof JobManager !== 'undefined' ? new JobManager() : null;
    this.providerManager = typeof ProviderManager !== 'undefined' ? new ProviderManager() : null;
    
    this.preferencesStore = new PreferencesStore(localStorage, 'opengeo_prefs', this.config, OpenGeoStateContracts);
    this.prefs = this.preferencesStore.load();
    
    // Validate sourceKey
    let sourceKey = this.prefs.source || this.config.defaults.tileSource;
    if (!this.providerManager || !this.providerManager.getProvider(sourceKey)) sourceKey = this.config.defaults.tileSource;
    
    const tileSize = this.prefs.tileSize === 512 ? 512 : 256;
    
    // MapSession is the client-side source of truth. MapState remains its
    // projection/layout implementation while legacy modules are migrated.
    this.session = new MapSession(this.config, this.prefs);
    this.featureRegistry = new FeatureRegistry();
    this.featureTypeRegistry = typeof FeatureTypeRegistry !== 'undefined' ? new FeatureTypeRegistry() : null;
    this.session.attachFeatureRegistry(this.featureRegistry);
    this.mapState = this.session.mapState;
    this._systemContextManager = typeof SystemContext !== 'undefined' ? new SystemContext(this) : null;
    this.sceneContextRenderer = typeof SceneContextRenderer !== 'undefined' ? new SceneContextRenderer(this.featureRegistry) : null;
    this.studioWorkspace = typeof StudioWorkspaceController !== 'undefined' ? new StudioWorkspaceController(this) : null;
    this.busyOverlay = typeof StudioBusyOverlay !== 'undefined' ? new StudioBusyOverlay() : null;
    this.livePatcher = typeof LivePropertyPatcher !== 'undefined' ? new LivePropertyPatcher() : null;
    this.colorPaletteService = typeof ColorPaletteService !== 'undefined' ? new ColorPaletteService() : null;
    this.colorPaletteModal = typeof ColorPaletteModal !== 'undefined' ? new ColorPaletteModal(this, this.colorPaletteService) : null;
    this.systemContext = this._systemContextManager ? this._systemContextManager.createFacade() : null;
    this.sceneRefsPopover = (typeof SceneRefsPopover !== 'undefined' && this.systemContext && this.systemContext.scene)
      ? new SceneRefsPopover(this.systemContext.scene) : null;
    if (this._systemContextManager) {
      this._systemContextManager.setSceneServices(this.sceneContextRenderer, this.sceneRefsPopover);
      this._systemContextManager.setWorkspaceController(this.studioWorkspace);
      this._systemContextManager.setBusyOverlay(this.busyOverlay);
      this._systemContextManager.setLivePatcher(this.livePatcher);
      this._systemContextManager.setColorPaletteService(this.colorPaletteService, this.colorPaletteModal);
      this.labelStyleService = typeof LabelStyleService !== 'undefined' ? new LabelStyleService({ events: globalEventBus, paletteService: this.colorPaletteService }) : null;
      this.labelStudioModal = typeof LabelStudioModal !== 'undefined' ? new LabelStudioModal(this, this.labelStyleService) : null;
      this._systemContextManager.setLabelStyleService(this.labelStyleService, this.labelStudioModal);
    }
    if (this._systemContextManager && typeof UniversalGeoParser !== 'undefined' && typeof UniversalGeoParser.parse === 'function') {
      this._systemContextManager.setGeoParser((query) => UniversalGeoParser.parse(query));
    }
    
    this.viewport = new Viewport(this.session, {
      tileSize: tileSize
    });
    this.stateHydrator = new StateHydrator(this.session, this.providerManager);
    
    this.tileManager = new TileManager({
      source: sourceKey,
      sourceSignature: this.providerManager.getSignature(sourceKey),
      cacheMemoryLimit: this.config.defaults.cacheMemoryLimit,
      downloadConcurrency: this.config.defaults.downloadConcurrency,
      downloadRetries: this.config.defaults.downloadRetries,
      downloadTimeout: this.config.defaults.downloadTimeout
    });
    
    this.mapRenderer = new MapRenderer();
    this.vectorPreviewLayer = typeof VectorPreviewLayer !== 'undefined'
      ? new VectorPreviewLayer(this.viewport, this.geoDataRepository) : null;
    this.metadataManager = new MetadataManager(this.aeBridge, this.cartographyPolicy);
    this.syncEngine = new AESyncEngine(this.aeBridge, this.session);
    this.spatialPin = new SpatialPin(this.aeBridge);
    
    // Core Managers
    this.syncManager = new SyncManager(this);
    this.finalizeController = typeof FinalizeController !== 'undefined' ? new FinalizeController(this) : null;
    this.vectorMapManager = new VectorMapManager(this);
    this.featureManager = new FeatureManager(this, this.featureRegistry);
    this.compositionController = new CompositionController(this);
    
    // Initialize Overlays
    this.markerLayer = new MarkerLayer(this.viewport);
    this.countryHighlightLayer = typeof CountryHighlightLayer !== 'undefined'
      ? new CountryHighlightLayer(this.viewport, this.geoDataRepository) : null;
    this.geoJSONValidator = typeof GeoJSONValidator !== 'undefined' ? new GeoJSONValidator() : null;
    this.geoJSONLayer = new GeoJSONLayer(this.viewport, this.geoJSONValidator);
    this.featureOverlayLayer = new FeatureOverlayLayer(this.viewport, this.featureRegistry, this.featureTypeRegistry);
    this.previewController = new PreviewController(this, this.previewMode);
    this.operationPresenter = new OperationPresenter(globalEventBus, this.lifecycle);
    this.toolbarController = new ToolbarController(this);
    this.locationHudController = typeof LocationHudController !== 'undefined' ? new LocationHudController(this) : null;
    this.coordinator = new ApplicationCoordinator(this);
    
    this._setupUI();
    this._setupEventHandlers();
  }

  init() {
    const canvas = document.getElementById('map-canvas');
    const container = document.querySelector('.map-container');
    
    if (!canvas || !container) {
      globalEventBus.emit('ui:status', { message: 'Map canvas is unavailable', isError: true });
      return;
    }
    
    this.mapRenderer.attachCanvas(canvas);
    this._setPreviewMode(this.previewMode, { silent: true });
    
    // UI modules
    this.inputHandler = new InputHandler(canvas, this.viewport);
    const resolveCanvasPoint = (pt) => {
      if (!pt) return pt;
      if (this.viewport && typeof this.viewport.screenToCanvasPoint === 'function') {
        return this.viewport.screenToCanvasPoint(pt.x, pt.y);
      }
      return pt;
    };
    this.inputHandler.onCanvasClick = (pt) => {
      const canvasPt = resolveCanvasPoint(pt);
      if (this.geoJSONImportModal && this.geoJSONImportModal.isOpen && this.geoJSONLayer && typeof this.geoJSONLayer.hitTest === 'function') {
        const geoHit = this.geoJSONLayer.hitTest(canvasPt.x, canvasPt.y);
        if (geoHit && typeof this.geoJSONImportModal.toggleFeatureByIndex === 'function') {
          this.geoJSONImportModal.toggleFeatureByIndex(geoHit.index);
        }
        return;
      }
      if (!this.featureOverlayLayer || typeof this.featureOverlayLayer.hitTest !== 'function') return;
      const hit = this.featureOverlayLayer.hitTest(canvasPt.x, canvasPt.y);
      if (hit) {
        this.featureOverlayLayer.setSelectedFeatureId(hit.id);
        globalEventBus.emit('ui:status', { message: `Selected layer: ${hit.name}`, isError: false });
        if (this.layersPanel && typeof this.layersPanel.highlightRow === 'function') {
          this.layersPanel.highlightRow(hit.id);
        }
      } else if (this.featureOverlayLayer.selectedFeatureId) {
        this.featureOverlayLayer.setSelectedFeatureId(null);
      }
    };
    this.inputHandler.onCanvasHover = (pt) => {
      const canvasPt = resolveCanvasPoint(pt);
      if (this.geoJSONImportModal && this.geoJSONImportModal.isOpen && this.geoJSONLayer && typeof this.geoJSONLayer.hitTest === 'function') {
        const geoHit = this.geoJSONLayer.hitTest(canvasPt.x, canvasPt.y);
        canvas.style.cursor = geoHit ? 'pointer' : 'grab';
        if (typeof this.geoJSONImportModal.highlightFromMap === 'function') {
          this.geoJSONImportModal.highlightFromMap(geoHit ? geoHit.index : -1);
        }
      } else if (canvas.style.cursor === 'pointer') {
        canvas.style.cursor = 'grab';
      }
    };
    this.inputHandler.onCanvasLeave = () => {
      if (this.geoJSONImportModal && this.geoJSONImportModal.isOpen && typeof this.geoJSONImportModal.highlightFromMap === 'function') {
        this.geoJSONImportModal.highlightFromMap(-1);
      }
    };
    this.searchPanel = new SearchPanel('search-input', 'search-results', this.viewport, this.geographyIdentityResolver, this);
    this.settingsPanel = new SettingsPanel(this.config, this.providerManager);
    this.toast = new Toast();
    this.dialog = new DialogManager();
    this.layersPanel = new LayersPanel(this);
    this.projectMapsPanel = new ProjectMapsPanel(this);
    this.geoJSONImportModal = typeof GeoJSONImportModal !== 'undefined' ? new GeoJSONImportModal(this) : null;
    this.routeArcModal = typeof RouteArcModal !== 'undefined' ? new RouteArcModal(this) : null;
    this.roadRoutingService = typeof RoadRoutingService !== 'undefined' ? new RoadRoutingService() : null;
    this.pathStudioModal = typeof PathStudioModal !== 'undefined' ? new PathStudioModal(this) : null;
    this.cameraMotionModal = typeof CameraMotionModal !== 'undefined' ? new CameraMotionModal(this) : null;
    this._registerFeatureAdapters();
    this.tooltipManager = typeof TooltipManager !== 'undefined' ? (window.globalTooltipManager || new TooltipManager()) : null;
    if (this.tooltipManager) this.tooltipManager.init();
    this.numericStepper = typeof NumericStepperEnhancer !== 'undefined' ? new NumericStepperEnhancer() : null;
    if (this.numericStepper) this.numericStepper.init();
    
    this.settingsPanel.updateState(this.tileManager.source, this.viewport.tileSize, localStorage.getItem('opengeo_theme') || 'dark');
    
    this._setupResize(container);
    
    // Initial Render
    if (this.prefs.isNewVersion && this.config.defaults.defaultBounds) {
      const b = this.config.defaults.defaultBounds;
      this.viewport.fitBounds(b[0], b[1], b[2], b[3], 60);
      this._savePrefs(); // Save the precise calculated zoom
    }
    
    this._triggerTileUpdate();
    if (this.locationHudController) this.locationHudController.bind();
    if (this.colorPaletteModal) this.colorPaletteModal.bind();
    if (this.labelStudioModal) this.labelStudioModal.bind();
    if (this.colorPaletteService && typeof this.colorPaletteService.onChange === 'function') {
      this._paletteSaveUnsub = this.colorPaletteService.onChange((ev) => {
        if (ev && ev.reason !== 'composition-restore' && this.activeCompId) this._scheduleMetadataSave();
      });
    }
    if (this.labelStyleService && typeof this.labelStyleService.onChange === 'function') {
      this._labelSaveUnsub = this.labelStyleService.onChange((ev) => {
        if (ev && ev.reason !== 'composition-restore' && this.activeCompId) this._scheduleMetadataSave();
      });
    }
    this._updateUIInfo();
    // Live Sync is a core interaction, not an optional mode. Starting it here
    // restores synchronization for an already-open OpenGeo composition without
    // issuing a duplicate camera.getActive bridge call on boot.
    this.syncEngine.start();
    
    if (typeof lucide !== 'undefined') {
      lucide.createIcons();
    }
    
    // --- Splash Screen Logic ---
    const splash = document.getElementById('splash-screen');
    if (splash) {
      const hideSplash = () => {
        if (this._splashAutoHideTimer) {
          clearTimeout(this._splashAutoHideTimer);
          this._splashAutoHideTimer = null;
        }
        if (!splash.classList.contains('splash-hidden')) {
          splash.classList.add('splash-hidden');
          splash.setAttribute('aria-hidden', 'true');
        }
      };
      this._listen(splash, 'click', hideSplash);
      this._listen(document, 'keydown', (e) => {
        if (!splash.classList.contains('splash-hidden') && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) {
          hideSplash();
        }
      });
      this._splashAutoHideTimer = setTimeout(hideSplash, 900);
    }

    if (typeof window !== 'undefined') {
      this._listen(window, 'beforeunload', () => this.dispose());
    }
    
    globalEventBus.emit('ui:status', { message: 'Real Earth satellite map ready', isError: false });
  }

  _setupUI() {
    this.toolbarController.bind();
  }

  _setupEventHandlers() {
    this.coordinator.start();
  }

  _setupResize(container) {
    const resize = () => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        this.viewport.setSize(container.clientWidth, container.clientHeight);
        this.mapRenderer.resize(container.clientWidth, container.clientHeight);
        
        this._refreshCompositionFrame();
        
        this._triggerTileUpdate();
      }
    };
    
    if (window.ResizeObserver) {
      this._resizeObserver = new ResizeObserver(resize);
      this._resizeObserver.observe(container);
    }
    this._resizeHandler = resize;
    this._listen(window, 'resize', this._resizeHandler);
    resize();
  }

  dispose() {
    if (this._splashAutoHideTimer) {
      clearTimeout(this._splashAutoHideTimer);
      this._splashAutoHideTimer = null;
    }
    if (this._resizeObserver) this._resizeObserver.disconnect();
    if (this.inputHandler) this.inputHandler.dispose();
    if (this.searchPanel) this.searchPanel.dispose();
    if (this.settingsPanel) this.settingsPanel.dispose();
    if (this.toast) this.toast.dispose();
    if (this.tileManager) this.tileManager.dispose();
    if (this.mapRenderer && typeof this.mapRenderer.dispose === 'function') this.mapRenderer.dispose();
    if (this.syncEngine) this.syncEngine.dispose();
    if (this.syncManager) this.syncManager.dispose();
    if (this.finalizeController) this.finalizeController.dispose();
    if (this.vectorMapManager) this.vectorMapManager.dispose();
    if (this.featureManager) this.featureManager.dispose();
    if (this.layersPanel) this.layersPanel.dispose();
    if (this.projectMapsPanel) this.projectMapsPanel.dispose();
    if (this.dialog) this.dialog.dispose();
    if (this.markerLayer) this.markerLayer.dispose();
    if (this.countryHighlightLayer && typeof this.countryHighlightLayer.clearHighlight === 'function') this.countryHighlightLayer.clearHighlight();
    if (this.geoJSONLayer) this.geoJSONLayer.dispose();
    if (this.vectorPreviewLayer) this.vectorPreviewLayer.dispose();
    if (this.previewController) this.previewController.dispose();
    if (this.compositionController) this.compositionController.dispose();
    if (this.toolbarController) this.toolbarController.dispose();
    if (this.geoJSONImportModal && typeof this.geoJSONImportModal.dispose === 'function') this.geoJSONImportModal.dispose();
    if (this.routeArcModal && typeof this.routeArcModal.dispose === 'function') this.routeArcModal.dispose();
    if (this.pathStudioModal && typeof this.pathStudioModal.dispose === 'function') this.pathStudioModal.dispose();
    if (this.cameraMotionModal && typeof this.cameraMotionModal.dispose === 'function') this.cameraMotionModal.dispose();
    if (this.studioWorkspace && typeof this.studioWorkspace.dispose === 'function') this.studioWorkspace.dispose();
    if (this.busyOverlay && typeof this.busyOverlay.dispose === 'function') this.busyOverlay.dispose();
    if (this.labelStudioModal && typeof this.labelStudioModal.dispose === 'function') this.labelStudioModal.dispose();
    if (this.labelStyleService && typeof this.labelStyleService.dispose === 'function') this.labelStyleService.dispose();
    if (this._labelSaveUnsub) { try { this._labelSaveUnsub(); } catch (_e) {} this._labelSaveUnsub = null; }
    if (this.livePatcher && typeof this.livePatcher.dispose === 'function') this.livePatcher.dispose();
    if (this.colorPaletteModal && typeof this.colorPaletteModal.dispose === 'function') this.colorPaletteModal.dispose();
    if (this.colorPaletteService && typeof this.colorPaletteService.dispose === 'function') this.colorPaletteService.dispose();
    if (this.sceneRefsPopover && typeof this.sceneRefsPopover.dispose === 'function') this.sceneRefsPopover.dispose();
    if (this.locationHudController) this.locationHudController.dispose();
    if (this.operationPresenter && typeof this.operationPresenter.dispose === 'function') this.operationPresenter.dispose();
    if (this.numericStepper && typeof this.numericStepper.dispose === 'function') this.numericStepper.dispose();
    if (this.tooltipManager && typeof this.tooltipManager.dispose === 'function') this.tooltipManager.dispose();
    else if (typeof globalTooltipManager !== 'undefined' && typeof globalTooltipManager.dispose === 'function') globalTooltipManager.dispose();
    if (this.coordinator) this.coordinator.dispose();
    if (this.lifecycle) this.lifecycle.dispose();
    if (this.operationLogger) this.operationLogger.dispose();
  }

  _listen(target, eventName, callback, options) {
    return this.lifecycle.listen(target, eventName, callback, options);
  }

  async _loadCompositionState(compId, options = {}) {
    return this.compositionController.load(compId, options);
  }

  _refreshCompositionFrame() {
    this.compositionController.refreshFrame();
  }

  _scheduleMetadataSave() {
    this.compositionController.scheduleSave();
  }

  _triggerTileUpdate() {
    this.previewController.triggerTileUpdate();
  }

  _schedulePreviewRender(tiles) {
    this.previewController.scheduleRender(tiles);
  }

  _registerFeatureAdapters() {
    if (this._systemContextManager) {
      if (this.geoJSONImportModal) this._systemContextManager.registerStudio('geojson', this.geoJSONImportModal);
      if (this.routeArcModal) this._systemContextManager.registerStudio('route', this.routeArcModal);
      if (this.pathStudioModal) this._systemContextManager.registerStudio('path', this.pathStudioModal);
      if (this.searchPanel && typeof this.searchPanel.searchLocal === 'function') {
        this._systemContextManager.setPlaceSearch((q, limit) => this.searchPanel.searchLocal(q, limit));
      }
    }
    if (this.studioWorkspace) {
      if (this.geoJSONImportModal) {
        this.studioWorkspace.registerTab({
          id: 'geojson',
          label: 'GeoJSON',
          icon: 'layers',
          order: 10,
          featureTypes: ['geojson'],
          open: (opts = {}) => {
            if (opts.featureId && this.toolbarController && typeof this.toolbarController.openGeoJSONStudioForFeature === 'function') {
              this.toolbarController.openGeoJSONStudioForFeature(opts.featureId);
            } else if (this.toolbarController && typeof this.toolbarController._openGeoJSONStudio === 'function') {
              this.toolbarController._openGeoJSONStudio(opts.featureId || null);
            } else if (typeof this.geoJSONImportModal.openWorkspace === 'function') {
              this.geoJSONImportModal.openWorkspace();
            }
            if (opts.preserveCamera && opts.camera && typeof this.geoJSONImportModal.applyCamera === 'function') {
              this.geoJSONImportModal.applyCamera(opts.camera);
            }
          },
          close: (opts) => this.geoJSONImportModal.close(opts),
          isOpen: () => Boolean(this.geoJSONImportModal.isOpen),
          getCamera: () => typeof this.geoJSONImportModal.getCamera === 'function' ? this.geoJSONImportModal.getCamera() : null
        });
      }
      if (this.routeArcModal) {
        this.studioWorkspace.registerTab({
          id: 'route',
          label: 'Route Arc',
          icon: 'navigation',
          order: 20,
          featureTypes: ['route'],
          open: (opts = {}) => this.routeArcModal.open(opts),
          close: () => this.routeArcModal.close(),
          isOpen: () => Boolean(this.routeArcModal.isOpen),
          getCamera: () => typeof this.routeArcModal.getCamera === 'function' ? this.routeArcModal.getCamera() : null
        });
      }
      if (this.pathStudioModal) {
        this.studioWorkspace.registerTab({
          id: 'path',
          label: 'Ground Path',
          icon: 'route',
          order: 30,
          featureTypes: ['path'],
          open: (opts = {}) => this.pathStudioModal.open(opts),
          close: () => this.pathStudioModal.close(),
          isOpen: () => Boolean(this.pathStudioModal.isOpen),
          getCamera: () => typeof this.pathStudioModal.getCamera === 'function' ? this.pathStudioModal.getCamera() : null
        });
      }
      if (this.toolbarController && this.toolbarController._spatialPinModal) {
        const pinModal = this.toolbarController._spatialPinModal;
        this.studioWorkspace.registerTab({
          id: 'pin',
          label: 'Spatial Pins',
          icon: 'map-pin',
          order: 40,
          featureTypes: ['pin'],
          open: (opts = {}) => pinModal.open(opts),
          close: () => typeof pinModal.close === 'function' && pinModal.close(),
          isOpen: () => Boolean(pinModal.isOpen),
          getCamera: () => typeof pinModal.getCamera === 'function' ? pinModal.getCamera() : null
        });
      }
      this.studioWorkspace.refreshTabStrips();
    }
    if (!this.featureTypeRegistry) return;
    this.featureTypeRegistry.register({
      type: 'geojson',
      layersIcon: 'map',
      layersTooltip: 'Open in GeoJSON Studio to edit regions',
      openEditor: (featureId, appRef) => {
        if (appRef && appRef.toolbarController && typeof appRef.toolbarController.openGeoJSONStudioForFeature === 'function') {
          appRef.toolbarController.openGeoJSONStudioForFeature(featureId);
        }
      }
    });
    this.featureTypeRegistry.register({
      type: 'route',
      layersIcon: 'navigation',
      layersTooltip: 'Open in Route Arc Studio to edit endpoints & arch',
      openEditor: (featureId, appRef) => {
        if (appRef && appRef.toolbarController && typeof appRef.toolbarController.openRouteArcStudioForFeature === 'function') {
          appRef.toolbarController.openRouteArcStudioForFeature(featureId);
        }
      },
      hydrateFromHost: (host) => {
        if (!host || !host.routeMeta || !host.routeMeta.routeState || typeof GeoRouteMath === 'undefined' || typeof GeoRouteMath.buildRoutePayload !== 'function') {
          return null;
        }
        const rs = Object.assign({}, host.routeMeta.routeState);
        const live = host.routeMeta.liveEffects || {};
        if (Number.isFinite(live.curvature)) {
          if (rs.arcMode === 'arch3d') rs.archCurvature = live.curvature;
          else rs.curveBend = live.curvature;
        }
        if (Number.isFinite(live.archTilt)) rs.archTilt = live.archTilt;
        if (Number.isFinite(live.strokeWidth) && live.strokeWidth > 0) rs.strokeWidth = live.strokeWidth;
        if (Number.isFinite(live.labelCornerRadius)) {
          rs.labelCornerRadius = live.labelCornerRadius;
          rs.labelRounded = live.labelCornerRadius > 0;
        }
        if (Number.isFinite(live.labelRotation)) rs.labelRotation = live.labelRotation;
        if (typeof live.labelAutoOrient === 'boolean') rs.labelAutoOrient = live.labelAutoOrient;
        if (Number.isFinite(live.startLabelOffsetX)) rs.startLabelOffsetX = live.startLabelOffsetX;
        if (Number.isFinite(live.startLabelOffsetY)) rs.startLabelOffsetY = live.startLabelOffsetY;
        if (Number.isFinite(live.endLabelOffsetX)) rs.endLabelOffsetX = live.endLabelOffsetX;
        if (Number.isFinite(live.endLabelOffsetY)) rs.endLabelOffsetY = live.endLabelOffsetY;
        return GeoRouteMath.buildRoutePayload(rs);
      }
    });
    this.featureTypeRegistry.register({
      type: 'path',
      layersIcon: 'route',
      layersTooltip: 'Open in Ground Path Studio to edit stops & vehicle',
      openEditor: (featureId, appRef) => {
        if (appRef && appRef.toolbarController && typeof appRef.toolbarController.openPathStudioForFeature === 'function') {
          appRef.toolbarController.openPathStudioForFeature(featureId);
        }
      },
      hydrateFromHost: (host) => {
        if (!host || !host.pathMeta || !host.pathMeta.pathState || typeof GeoPathMath === 'undefined' || typeof GeoPathMath.buildPathPayload !== 'function') {
          return null;
        }
        const ps = Object.assign({}, host.pathMeta.pathState, { featureId: host.id });
        const liveP = host.pathMeta.liveEffects || {};
        if (Number.isFinite(liveP.strokeWidth) && liveP.strokeWidth > 0) ps.strokeWidth = liveP.strokeWidth;
        if (liveP.strokeColorHex) ps.color = liveP.strokeColorHex;
        if (Number.isFinite(liveP.labelCornerRadius)) {
          ps.labelCornerRadius = liveP.labelCornerRadius;
          ps.labelRounded = liveP.labelCornerRadius > 0;
        }
        if (Number.isFinite(liveP.labelRotation)) ps.labelRotation = liveP.labelRotation;
        if (typeof liveP.labelAutoOrient === 'boolean') ps.labelAutoOrient = liveP.labelAutoOrient;
        if (typeof liveP.standUpright === 'boolean') ps.standUpright = liveP.standUpright;
        if (Number.isFinite(liveP.turnSmoothing)) ps.turnSmoothing = liveP.turnSmoothing;
        if (Number.isFinite(liveP.vehicleAngleOffset)) ps.vehicleAngleOffset = liveP.vehicleAngleOffset;
        return GeoPathMath.buildPathPayload(ps);
      }
    });
  }

  _setPreviewMode(mode, options = {}) {
    return this.previewController.setMode(mode, options);
  }

  setPreviewMode(mode, options = {}) {
    return this.previewController.setMode(mode, options);
  }

  getTileUrls(source, x, y, z) {
    const urls = [];
    const mainUrl = this._buildTileUrl(source, x, y, z);
    if (mainUrl) urls.push({ source: source, url: mainUrl });
    // No cross-provider fallback — source isolation enforced.
    // Missing tiles are handled by parent-tile scaling in TileManager.
    return urls;
  }

  _getTileUrls(source, x, y, z) {
    return this.getTileUrls(source, x, y, z);
  }

  buildTileUrl(source, x, y, z) {
    return this.providerManager.buildTileUrl(source, x, y, z) || null;
  }

  _buildTileUrl(source, x, y, z) {
    return this.buildTileUrl(source, x, y, z);
  }

  _updateUIInfo() {
    this.coordinator.updateUIInfo();
  }

  _savePrefs() {
    this.coordinator.savePrefs();
  }

  get activeCompId() {
    return this.session && this.session.composition ? this.session.composition.compId : null;
  }

  set activeCompId(compId) {
    if (!this.session) return;
    this.session.setComposition(Object.assign({}, this.session.composition || {}, { compId: compId || null }));
  }
}

// Bootstrap
window.addEventListener('error', (e) => {
  const msg = `${e.message} at ${e.filename}:${e.lineno}`;
  const el = document.getElementById('status-text');
  if (el) { el.textContent = msg; el.style.color = '#e34850'; }
  if (typeof globalEventBus !== 'undefined') globalEventBus.emit('error:report', {
    code: 'WINDOW_RUNTIME_ERROR', message: e.message || 'Unknown runtime error', source: e.filename || null,
    line: e.lineno || null, column: e.colno || null, stack: e.error && e.error.stack
  });
});
window.addEventListener('unhandledrejection', event => {
  const reason = event.reason instanceof Error ? event.reason : new Error(String(event.reason || 'Unhandled rejection'));
  if (typeof globalEventBus !== 'undefined') globalEventBus.emit('error:report', {
    code: reason.code || 'UNHANDLED_REJECTION', message: reason.message, stack: reason.stack
  });
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    try { window.app = new App(); window.app.init(); } catch (e) { window.dispatchEvent(new ErrorEvent('error', { message: e.toString() })); }
  });
} else {
  try { window.app = new App(); window.app.init(); } catch (e) { window.dispatchEvent(new ErrorEvent('error', { message: e.toString() })); }
}
