class SyncManager {
  constructor(appOrDeps) {
    const isDeps = appOrDeps && (appOrDeps.session || appOrDeps.aeBridge);
    this.app = isDeps && appOrDeps.app ? appOrDeps.app : (appOrDeps || {});
    this.session = (isDeps && appOrDeps.session) || (this.app && this.app.session) || null;
    this.aeBridge = (isDeps && appOrDeps.aeBridge) || (this.app && this.app.aeBridge) || null;
    this.metadataManager = (isDeps && appOrDeps.metadataManager) || (this.app && this.app.metadataManager) || null;
    this.tileDownloader = (isDeps && appOrDeps.tileDownloader) || (this.app && this.app.tileDownloader) || null;
    this.jobManager = (isDeps && appOrDeps.jobManager) || (this.app && this.app.jobManager) || null;
    this.tileTransport = (isDeps && appOrDeps.tileTransport) || (this.app && this.app.tileTransport) || null;
    this.exportTimer = null;
    this.trajectoryTimer = null;
    this._trajectoryRunId = 0;
    this._trajectoryOperationGeneration = null;
    this._syncDownloadSession = null;
    this._trajectoryDownloadSession = null;
    this._previewStitcher = null;
    this._syncModalVisible = false;
    this._providerOverrideActive = false;
    this.maxTrajectoryPreviewTiles = 2500;
    this.fsm = (typeof SyncStateMachine !== 'undefined')
      ? new SyncStateMachine({
          onStateChange: (to, from) => {
            if (typeof globalEventBus !== 'undefined' && globalEventBus.emit) {
              globalEventBus.emit('sync:stateChange', { from, to });
            }
          }
        })
      : null;
    const activeCompId = (isDeps && appOrDeps.activeCompId) || (this.app && this.app.activeCompId);
    if (this.fsm && activeCompId) {
      this.fsm.transition(SyncState.ATTACHED_IDLE);
    }
  }

  _isFinalizedViewUnchanged() {
    if (!this.app.session || !this.app.session.isFinalized || !this.app.session.finalizedCamera) return false;
    const finalizedCam = this.app.session.finalizedCamera;
    const mapState = this.app.session.mapState;
    if (finalizedCam.providerId && this.app.session.providerId && finalizedCam.providerId !== this.app.session.providerId) {
      return false;
    }
    const activeSig = this.app.tileManager && this.app.tileManager.sourceSignature;
    if (finalizedCam.providerSignature && activeSig && finalizedCam.providerSignature !== activeSig) {
      return false;
    }
    if (finalizedCam.tileSize && mapState.tileSize && finalizedCam.tileSize !== mapState.tileSize) {
      return false;
    }
    const curPitch = Number(mapState.pitch) || 0;
    const finPitch = Number(finalizedCam.pitch) || 0;
    if (Math.abs(curPitch - finPitch) >= 0.25) return false;
    const curBear = (((Number(mapState.bearing) || 0) % 360) + 360) % 360;
    const finBear = (((Number(finalizedCam.bearing) || 0) % 360) + 360) % 360;
    const rawBearDiff = Math.abs(curBear - finBear);
    if (Math.min(rawBearDiff, 360 - rawBearDiff) >= 0.5) return false;

    const currentCam = {
      lat: mapState.latitude,
      lng: mapState.longitude,
      zoom: mapState.compZoom
    };
    return typeof MercatorProjection !== 'undefined' && MercatorProjection.camerasEquivalent
      ? MercatorProjection.camerasEquivalent(currentCam, finalizedCam, { tileSize: mapState.tileSize })
      : (Math.abs(currentCam.lat - finalizedCam.lat) < 1e-6 && Math.abs(currentCam.lng - finalizedCam.lng) < 1e-6 && Math.abs(currentCam.zoom - finalizedCam.zoom) < 0.001);
  }

  queueAutoExport() {
    if (!this.app.activeCompId) return;
    if (this.app.finalizeController && this.app.finalizeController.isFinalizing) return;

    if (this.app.session && this.app.session.isFinalized) {
      if (this.app.session.finalizedCamera) {
        if (this._isFinalizedViewUnchanged()) {
          return;
        }
        if (this.app.isKeyframeRecording || (this.app.toolbarController && this.app.toolbarController.hasPendingKeyframeMutation(this.app.activeCompId))) {
          return;
        }
        const finalizedCam = this.app.session.finalizedCamera;
        const mapState = this.app.session.mapState;
        const activeSig = this.app.tileManager && this.app.tileManager.sourceSignature;
        if ((finalizedCam.providerId && this.app.session.providerId && finalizedCam.providerId !== this.app.session.providerId) ||
            (finalizedCam.providerSignature && activeSig && finalizedCam.providerSignature !== activeSig) ||
            (finalizedCam.tileSize && mapState && mapState.tileSize && finalizedCam.tileSize !== mapState.tileSize)) {
          this._providerOverrideActive = true;
        }
        this.app.session.setFinalized(false);
      }
    }

    if (this.fsm) {
      if (!this.fsm.isAttached && this.app.activeCompId) {
        this.fsm.transition(SyncState.ATTACHED_IDLE);
      }
      if (this.fsm.canTransition(SyncState.QUEUEING_EXPORT)) {
        this.fsm.transition(SyncState.QUEUEING_EXPORT);
      }
    }

    clearTimeout(this.exportTimer);
    this.exportTimer = setTimeout(() => this.exportToAE(false, true), 700);
  }

  queueTrajectoryPreview() {
    if (!this.app.activeCompId) return;
    if (this.app.finalizeController && this.app.finalizeController.isFinalizing) return;
    if (this.app.session && this.app.session.isFinalized && !this.app.isKeyframeRecording) return;

    if (this.fsm) {
      if (!this.fsm.isAttached && this.app.activeCompId) {
        this.fsm.transition(SyncState.ATTACHED_IDLE);
      }
      if (this.fsm.canTransition(SyncState.QUEUEING_EXPORT)) {
        this.fsm.transition(SyncState.QUEUEING_EXPORT);
      }
    }

    this._trajectoryRunId += 1;
    const runId = this._trajectoryRunId;
    if (this._trajectoryDownloadSession) this._trajectoryDownloadSession.cancel();
    if (this._trajectoryOperationGeneration !== null) {
      this.app.session.cancelOperation('preview', this._trajectoryOperationGeneration);
      this._trajectoryOperationGeneration = null;
    }
    clearTimeout(this.trajectoryTimer);
    this.trajectoryTimer = setTimeout(() => this._buildTrajectoryPreview(runId), 1100);
  }

  /**
   * Supersedes every background asset operation that captured an older
   * provider definition. The next provider owns a fresh generation and may
   * schedule exactly one viewport export after its Canvas preview is reset.
   */
  invalidateForProviderChange() {
    this._providerOverrideActive = true;
    this.invalidateBackgroundWork();
  }

  invalidateBackgroundWork() {
    if (this.exportTimer) clearTimeout(this.exportTimer);
    if (this.trajectoryTimer) clearTimeout(this.trajectoryTimer);
    this.exportTimer = null;
    this.trajectoryTimer = null;
    this._trajectoryRunId += 1;

    const hadRunningSync = !!(this._syncDownloadSession || (this.app && this.app.session && this.app.session.operations && this.app.session.operations.sync === 'running'));
    if (this._syncDownloadSession) this._syncDownloadSession.cancel();
    if (this._trajectoryDownloadSession) this._trajectoryDownloadSession.cancel();
    if (this._previewStitcher) this._previewStitcher.destroy();
    this._syncDownloadSession = null;
    this._trajectoryDownloadSession = null;
    this._previewStitcher = null;

    this._supersedeOperation('sync');
    this._supersedeOperation('preview');
    this._trajectoryOperationGeneration = null;
    const isFinalizing = !!(this.app && this.app.finalizeController && this.app.finalizeController.isFinalizing);
    if (hadRunningSync && this._syncModalVisible && !isFinalizing && typeof globalEventBus !== 'undefined') {
      this._syncModalVisible = false;
      globalEventBus.emit('ui:download_modal', { show: false });
    }

    if (this.fsm) {
      const target = (this.app && this.app.activeCompId) ? SyncState.ATTACHED_IDLE : SyncState.DETACHED;
      if (this.fsm.canTransition(target)) {
        this.fsm.transition(target);
      }
    }
  }

  _supersedeOperation(kind) {
    const session = this.app && this.app.session;
    if (!session) return;
    if (session.generations && Object.prototype.hasOwnProperty.call(session.generations, kind)) {
      const activeGeneration = session.generations[kind];
      if (session.operations && session.operations[kind] === 'running' && typeof session.cancelOperation === 'function') {
        session.cancelOperation(kind, activeGeneration);
      }
      if (typeof session.nextGeneration === 'function') session.nextGeneration(kind);
    } else if (typeof session.nextGeneration === 'function' && typeof session.cancelOperation === 'function') {
      const nextGen = session.nextGeneration(kind);
      session.cancelOperation(kind, nextGen);
    }
  }

  /**
   * Gives an explicit keyframe mutation precedence over background preview
   * work. The next successful Add Key schedules one trajectory preview, so a
   * pending viewport export must not reach AE first and duplicate the build.
   */
  prepareForKeyframeMutation() {
    if (this.exportTimer) clearTimeout(this.exportTimer);
    this.exportTimer = null;

    this._trajectoryRunId += 1;
    if (this.trajectoryTimer) clearTimeout(this.trajectoryTimer);
    this.trajectoryTimer = null;
    const hadSyncSession = !!this._syncDownloadSession;
    if (this._syncDownloadSession) this._syncDownloadSession.cancel();
    if (this._trajectoryDownloadSession) this._trajectoryDownloadSession.cancel();
    if (this._previewStitcher) this._previewStitcher.destroy();
    this._syncDownloadSession = null;
    this._trajectoryDownloadSession = null;
    this._previewStitcher = null;

    if (this.fsm && this.fsm.canTransition(SyncState.RECORDING_KEYFRAMES)) {
      this.fsm.transition(SyncState.RECORDING_KEYFRAMES);
    }

    if (this._trajectoryOperationGeneration !== null) {
      this.app.session.cancelOperation('preview', this._trajectoryOperationGeneration);
      this._trajectoryOperationGeneration = null;
    }
    if (hadSyncSession || this.app.session.operations.sync === 'running') {
      this._supersedeOperation('sync');
      const isFinalizing = !!(this.app && this.app.finalizeController && this.app.finalizeController.isFinalizing);
      this._syncModalVisible = false;
      if (!isFinalizing) {
        globalEventBus.emit('ui:download_modal', { show: false });
      }
    }
  }

  async _resolvePreviewMegaTilesRoot() {
    const path = require('path');
    let projectPath = (typeof StoragePathService !== 'undefined' && typeof StoragePathService.getActiveProjectPath === 'function')
      ? StoragePathService.getActiveProjectPath()
      : null;
    if (!projectPath && this.app && this.app.aeBridge && typeof this.app.aeBridge.invoke === 'function') {
      try {
        const projState = await this.app.aeBridge.invoke('project.getState', {}, { timeoutMs: 4000 });
        if (projState && projState.isSaved && projState.path) {
          projectPath = projState.path;
          if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.setActiveProjectPath === 'function') {
            StoragePathService.setActiveProjectPath(projectPath);
          }
        }
      } catch (_projErr) { /* unsaved or host unavailable; fall back cleanly */ }
    }
    if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.getPreviewMegaTilesDir === 'function') {
      return path.resolve(StoragePathService.getPreviewMegaTilesDir(projectPath));
    }
    return path.resolve(OpenGeo.Engine.getDefaultCacheDir(), 'PreviewMegaTiles');
  }

  async _packPreviewTiles(tiles, snapshot, compId, scope, isCurrent) {
    if (!tiles || tiles.length < 1) return tiles || [];
    const fs = require('fs');
    const path = require('path');
    const crypto = require('crypto');
    const root = await this._resolvePreviewMegaTilesRoot();
    if (!isCurrent()) throw new Error('Preview packing was superseded.');
    const safeDocument = String(snapshot.documentId || 'legacy').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeScope = String(scope || 'viewport').replace(/[^a-zA-Z0-9_-]/g, '_');
    const outputDir = path.resolve(root, safeDocument, safeScope);
    if (outputDir !== root && outputDir.indexOf(root + path.sep) !== 0) {
      throw new Error('Unsafe preview MegaTile directory.');
    }
    await new Promise((resolve, reject) => {
      fs.mkdir(outputDir, { recursive: true }, error => error ? reject(error) : resolve());
    });
    if (!isCurrent()) throw new Error('Preview packing was superseded.');

    // A sparse trajectory can revisit the same 8x8 group with a different
    // subset of children. Include the complete child manifest in the cache
    // signature so an older partial MegaTile can never be reused as this run.
    const manifestSignature = crypto.createHash('sha256').update(
      [snapshot.providerSignature, scope].concat(tiles.map(tile =>
        [tile.z, tile.x, tile.y, tile.placementKey || '', tile.downloadKey || '', tile.filePath || ''].join(':')
      ).sort()).join('|')
    ).digest('hex').slice(0, 20);

    const stitcher = new MegaTileStitcher(
      outputDir.replace(/\\/g, '/'),
      String(compId || 'global').replace(/[^a-zA-Z0-9_-]/g, '_'),
      'preview_' + manifestSignature,
      {
        artifactKind: 'preview-cache',
        providerSignature: snapshot.providerSignature,
        operationId: snapshot.operationId
      }
    );
    if (this._previewStitcher) this._previewStitcher.destroy();
    this._previewStitcher = stitcher;
    try {
      const packed = await stitcher.stitchHierarchical(tiles, (done, total) => {
        if (!isCurrent()) throw new Error('Preview packing was superseded.');
        if (total > 0) {
          globalEventBus.emit('ui:status', {
            message: `Packing ${scope} preview… ${Math.round(done / total * 100)}%`,
            isError: false
          });
        }
      }, snapshot.sourceTileSize);
      const coverage = stitcher.getCoverageReport();
      if (!isCurrent()) throw new Error('Preview packing was superseded.');
      if (!packed.length || coverage.some(report =>
        report.decodedCount !== report.expectedCount ||
        JSON.stringify((report.decodedCells || []).slice().sort()) !==
          JSON.stringify((report.expectedCells || []).slice().sort())
      )) {
        throw new Error('Preview MegaTile coverage validation failed.');
      }
      return packed;
    } finally {
      stitcher.destroy();
      if (this._previewStitcher === stitcher) this._previewStitcher = null;
    }
  }

  async _cleanupPreviewMegaTiles(tiles, snapshot, scope) {
    const fs = require('fs');
    const path = require('path');
    const root = await this._resolvePreviewMegaTilesRoot();
    const safeDocument = String(snapshot.documentId || 'legacy').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeScope = String(scope || 'viewport').replace(/[^a-zA-Z0-9_-]/g, '_');
    const outputDir = path.resolve(root, safeDocument, safeScope);
    if (outputDir === root || outputDir.indexOf(root + path.sep) !== 0) return;
    const keep = new Set();
    for (const tile of (tiles || [])) {
      const resolved = path.resolve(tile.filePath || '');
      keep.add(resolved);
      keep.add(path.resolve(`${tile.filePath || ''}.manifest.json`));
    }
    let names;
    try {
      names = await new Promise((resolve, reject) => {
        fs.readdir(outputDir, (error, entries) => error ? reject(error) : resolve(entries));
      });
    } catch (error) {
      if (error && error.code === 'ENOENT') return;
      console.warn('[SyncManager] Preview MegaTile cleanup skipped:', error.message);
      return;
    }
    await Promise.all(names.filter(name => /^mega\d+_/.test(name)).map(name => {
      const candidate = path.resolve(outputDir, name);
      if (candidate.indexOf(outputDir + path.sep) !== 0 || keep.has(candidate)) return Promise.resolve();
      return new Promise(resolve => fs.unlink(candidate, () => resolve()));
    }));
  }

  async _buildTrajectoryPreview(runId) {
    let snapshot = null;
    let downloadSession = null;
    const isCurrent = () => runId === this._trajectoryRunId &&
      (!snapshot || snapshot.isCurrent(this.app)) &&
      !(this.app.finalizeController && this.app.finalizeController.isFinalizing);
    const compId = this.app.activeCompId;
    if (!compId || !isCurrent()) return;

    try {
      if (this.fsm && this.fsm.canTransition(SyncState.CAPTURING_TRAJECTORY)) {
        this.fsm.transition(SyncState.CAPTURING_TRAJECTORY);
      }

      const trajectory = await this.app.aeBridge.invoke(
        'trajectory.scan', { compId, sampleStep: 6 }, { timeoutMs: 30000 }
      );
      if (!isCurrent()) return;

      const previewGeneration = this.app.session.beginOperation('preview');
      this._trajectoryOperationGeneration = previewGeneration;
      snapshot = OperationSnapshot.capture(this.app, {
        kind: 'preview', generation: previewGeneration, compId
      });
      const frames = (trajectory && trajectory.frames ? trajectory.frames : [])
        .filter(frame => Number.isFinite(frame.lat) && Number.isFinite(frame.lon) && Number.isFinite(frame.zoom));
      frames.push({
        lat: snapshot.camera.lat,
        lon: snapshot.camera.lon,
        zoom: snapshot.camera.zoom,
        pitch: snapshot.camera.pitch || 0,
        bearing: snapshot.camera.bearing || 0
      });
      if (frames.length < 2) {
        this.app.session.failOperation('preview', previewGeneration, 'PREVIEW_INSUFFICIENT_FRAMES');
        this._trajectoryOperationGeneration = null;
        return;
      }

      const planner = new TilePlanner(this.app);
      const plan = planner.createPlan(frames, {
        qualityOffset: -2,
        sourceTileSize: snapshot.sourceTileSize,
        maxSourceZoom: snapshot.maxSourceZoom,
        sourceKey: snapshot.sourceKey,
        providerSignature: snapshot.providerSignature,
        fetchWidth: snapshot.composition.width,
        fetchHeight: snapshot.composition.height,
        gutterTiles: 1,
        includeBaseCoverage: true
      });
      if (!isCurrent()) return;
      if (plan.length > this.maxTrajectoryPreviewTiles) {
        this.app.session.failOperation('preview', previewGeneration, 'PREVIEW_TILE_LIMIT');
        this._trajectoryOperationGeneration = null;
        globalEventBus.emit('toast:show', {
          message: `Path preview needs ${plan.length} tiles (limit ${this.maxTrajectoryPreviewTiles}). Current-location preview remains available.`,
          type: 'warning', duration: 6000
        });
        return;
      }

      downloadSession = new DownloadSession(snapshot, { maxConcurrent: 4 });
      this._trajectoryDownloadSession = downloadSession;
      globalEventBus.emit('ui:status', { message: `Preparing path preview (${plan.length} tiles)…`, isError: false });
      const download = await downloadSession.downloadPlan(plan);
      if (!isCurrent()) return;
      const downloadedTiles = download.tiles;
      CoverageContract.assertCompleteCoverage(download.plan, download.results, downloadedTiles);
      const tiles = await this._packPreviewTiles(
        downloadedTiles, snapshot, compId, 'path', isCurrent
      );
      if (!isCurrent()) return;

      const result = await this.app.aeBridge.invokeWithPayloadFile('composition.build', {
        operationId: snapshot.operationId,
        tiles,
        camera: Object.assign({}, snapshot.camera),
        compSettings: {
          width: snapshot.composition.width,
          height: snapshot.composition.height
        },
        isPreview: true,
        previewGeneration: `trajectory_${runId}`,
        previewScope: 'trajectory',
        replaceFinal: false,
        source: snapshot.sourceKey,
        documentId: snapshot.documentId,
        displayName: snapshot.composition.displayName
      }, this.app.jobManager, { timeoutMs: 60000 });
      if (!isCurrent()) return;
      await this._cleanupPreviewMegaTiles(tiles, snapshot, 'path');
      if (result && result.compId) {
        if (this.app.syncEngine && typeof this.app.syncEngine.setActiveComp === 'function') {
          this.app.syncEngine.setActiveComp(result.compId);
        } else {
          this.app.activeCompId = result.compId;
        }
      }
      this.app.session.completeOperation('preview', previewGeneration);
      this._trajectoryOperationGeneration = null;
      if (this.fsm && this.fsm.canTransition(SyncState.ATTACHED_IDLE)) {
        this.fsm.transition(SyncState.ATTACHED_IDLE);
      }
      globalEventBus.emit('ui:status', { message: 'Path preview ready.', isError: false });
    } catch (error) {
      if (isCurrent()) {
        const failGen = snapshot ? snapshot.generation : this._trajectoryOperationGeneration;
        if (failGen !== null && failGen !== undefined) {
          this.app.session.failOperation('preview', failGen, error && error.code ? error.code : 'PREVIEW_FAILED');
        }
        this._trajectoryOperationGeneration = null;
        console.warn('[SyncManager] Path preview skipped:', error.message);
        if (error && error.code === 'OPEN_GEO_INCOMPLETE_COVERAGE') {
          globalEventBus.emit('ui:status', {
            message: 'Path preview is incomplete; the previous complete preview was preserved.',
            isError: true
          });
        }
      }
    } finally {
      if (downloadSession && this._trajectoryDownloadSession === downloadSession) {
        this._trajectoryDownloadSession = null;
      }
      const activeGen = snapshot ? snapshot.generation : this._trajectoryOperationGeneration;
      if (activeGen !== null && activeGen !== undefined && this._trajectoryOperationGeneration === activeGen &&
          this.app.session.operations.preview === 'running') {
        this.app.session.cancelOperation('preview', activeGen);
        this._trajectoryOperationGeneration = null;
      }
      if (runId === this._trajectoryRunId && this.fsm && this.fsm.state === SyncState.CAPTURING_TRAJECTORY) {
        const target = (this.app && this.app.activeCompId) ? SyncState.ATTACHED_IDLE : SyncState.DETACHED;
        if (this.fsm.canTransition(target)) {
          this.fsm.transition(target);
        }
      }
    }
  }

  queueAutoExportFromAE() {
    if (!this.app.activeCompId) return;
    if (this.fsm) {
      if (this.fsm.canTransition(SyncState.SCRUBBING_CTI)) {
        this.fsm.transition(SyncState.SCRUBBING_CTI);
      }
      if (this.fsm.canTransition(SyncState.ATTACHED_IDLE)) {
        this.fsm.transition(SyncState.ATTACHED_IDLE);
      }
    }
    // We do NOT auto-export tiles to AE when the timeline cursor moves.
    // This function was disabled previously to fix the "timeline scrub preview tile bug".
    // We keep it empty to satisfy any event emitters.
  }

  async exportToAE(createIfNeeded, quiet = false, _unusedUseAeState = false, compSettings = null) {
    if (!createIfNeeded && this._isFinalizedViewUnchanged()) {
      if (this.exportTimer) {
        clearTimeout(this.exportTimer);
        this.exportTimer = null;
      }
      if (this.fsm && this.fsm.state === SyncState.QUEUEING_EXPORT && this.fsm.canTransition(SyncState.ATTACHED_IDLE)) {
        this.fsm.transition(SyncState.ATTACHED_IDLE);
      }
      return;
    }
    if (this.exportTimer) {
      clearTimeout(this.exportTimer);
      this.exportTimer = null;
    }
    if (quiet && this._syncModalVisible && !(this.app.finalizeController && this.app.finalizeController.isFinalizing)) {
      this._syncModalVisible = false;
      globalEventBus.emit('ui:download_modal', { show: false });
    }
    const currentGeneration = this.app.session.beginOperation('sync');
    if (this._syncDownloadSession) this._syncDownloadSession.cancel();
    let snapshot = null;
    let downloadSession = null;
    const showModal = !quiet;
    let modalShown = false;
    const prevCompId = this.app.activeCompId || null;

    if (!quiet) globalEventBus.emit('ui:status', { message: 'Preparing tile export…', isError: false });
    
    if (this.fsm && this.fsm.canTransition(SyncState.EXPORTING_PREVIEW)) {
      this.fsm.transition(SyncState.EXPORTING_PREVIEW);
    }

    try {
      snapshot = OperationSnapshot.capture(this.app, {
        kind: 'sync',
        generation: currentGeneration,
        compId: this.app.activeCompId || null,
        compSettings
      });
      downloadSession = new DownloadSession(snapshot, { maxConcurrent: 6 });
      this._syncDownloadSession = downloadSession;
      
      if (!quiet) globalEventBus.emit('ui:status', { message: 'Downloading map tiles…', isError: false });

      const qualityOffset = snapshot.sourceTileSize === 512 ? -3 : -2;
      if (showModal) {
        modalShown = true;
        this._syncModalVisible = true;
        globalEventBus.emit('ui:download_modal', {
          show: true,
          cancelable: false,
          phase: 'downloading',
          title: createIfNeeded ? 'Creating Map Composition' : 'Syncing Map Preview',
          subtitle: 'After Effects Draft Preview',
          phaseBadge: 'Preview Sync',
          info: 'Syncing with After Effects...',
          pct: 0,
          done: 0,
          total: 0
        });
      }
      
      const syncResult = await downloadSession.sync((done, total) => {
        if (!snapshot.isCurrent(this.app)) return;
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        globalEventBus.emit('ui:status', { message: `Syncing preview tiles… ${pct}% (${done}/${total})`, isError: false });
        if (showModal) {
          globalEventBus.emit('ui:download_modal', {
            show: true,
            cancelable: false,
            phase: 'downloading',
            title: createIfNeeded ? 'Creating Map Composition' : 'Syncing Map Preview',
            subtitle: 'After Effects Draft Preview',
            phaseBadge: 'Preview Sync',
            info: 'Downloading low-res draft tiles...',
            pct,
            done,
            total
          });
        }
      }, qualityOffset);

      if (!snapshot.isCurrent(this.app)) {
        return;
      }

      if (modalShown) {
        modalShown = false;
        this._syncModalVisible = false;
        globalEventBus.emit('ui:download_modal', { show: false });
      }

      // The composition manifest is the immutable result of this sync request,
      // never a history of tiles from previous navigation or providers.
      const accumulatedTiles = syncResult.tiles || [];
      CoverageContract.assertCompleteCoverage(syncResult.plan, syncResult.results, accumulatedTiles);

      const previewTiles = await this._packPreviewTiles(
        accumulatedTiles,
        snapshot,
        snapshot.compId || this.app.activeCompId || 'new',
        'viewport',
        () => snapshot.isCurrent(this.app)
      );
      if (!snapshot.isCurrent(this.app)) return;

      if (!quiet) globalEventBus.emit('ui:status', { message: 'Building AE composition…', isError: false });

      const aeData = {
        operationId: snapshot.operationId,
        tiles: previewTiles,
        camera: Object.assign({}, syncResult.camera, {
          pitch: Number.isFinite(syncResult.camera && syncResult.camera.pitch)
            ? syncResult.camera.pitch
            : ((snapshot.camera && snapshot.camera.pitch) || (this.app.mapState && this.app.mapState.pitch) || 0),
          bearing: Number.isFinite(syncResult.camera && syncResult.camera.bearing)
            ? syncResult.camera.bearing
            : ((snapshot.camera && snapshot.camera.bearing) || (this.app.mapState && this.app.mapState.bearing) || 0)
        }),
        compSettings: snapshot.compSettings || (snapshot.composition ? {
          width: snapshot.composition.width,
          height: snapshot.composition.height
        } : null),
        isPreview: true,
        previewGeneration: currentGeneration,
        // Every navigation preview is an overlay. An explicit Finalize is the
        // only operation that replaces a completed final render. When the user
        // switches provider or tile size on a finalized map, place the new
        // preview above (and hide) the stale final revision so the new map is visible.
        replaceFinal: false,
        placeAboveFinal: !createIfNeeded && this._providerOverrideActive === true,
        source: snapshot.sourceKey,
        documentId: snapshot.documentId,
        displayName: snapshot.composition && snapshot.composition.displayName
      };

      // 4. Removed redundant index.jsx loading, relying on AEBridge central lifecycle
      if (this.app.aeBridge && !this.app.aeBridge.isHostInitialized) {
        await this.app.aeBridge.initializeHost();
      }
      if (!snapshot.isCurrent(this.app)) return;

      const result = await this.app.aeBridge.invokeWithPayloadFile(
        'composition.build', aeData, this.app.jobManager, { timeoutMs: 60000 }
      );

      if (!snapshot.isCurrent(this.app)) return;
      this._providerOverrideActive = false;
      await this._cleanupPreviewMegaTiles(previewTiles, snapshot, 'viewport');

      if (!quiet) globalEventBus.emit('ui:status', { message: `Success: ${result.tilesImported}/${result.tilesTotal} tiles imported`, isError: false });
      if (!quiet) globalEventBus.emit('toast:show', { message: 'AE Composition built successfully', type: 'success' });
      const builtCompId = result.compId || result.compName;
      if (this.app.syncEngine) this.app.syncEngine.setActiveComp(builtCompId);
      else this.app.activeCompId = builtCompId;
      if (this.app.toolbarController) this.app.toolbarController.syncKeyframeRecordingState(builtCompId);
      if (this.app.featureManager && (createIfNeeded || !quiet || String(builtCompId) !== String(prevCompId))) {
        await this.app.featureManager.refresh();
      }
      if (!snapshot.isCurrent(this.app) || this.app.activeCompId !== builtCompId) return;
      await this.app.metadataManager.saveToComp(builtCompId, this.app.viewport, this.app.tileManager, this.app.session);
      this.app.session.completeOperation('sync', currentGeneration);
      if (this.fsm && this.fsm.canTransition(SyncState.ATTACHED_IDLE)) {
        this.fsm.transition(SyncState.ATTACHED_IDLE);
      }

    } catch (error) {
      if (currentGeneration !== this.app.session.generations.sync) return;
      if (createIfNeeded && this.app.syncEngine) this.app.syncEngine.cancelNewDocument();
      this.app.session.failOperation('sync', currentGeneration, error && error.code ? error.code : 'SYNC_FAILED');
      console.error('[SyncManager] Auto-export error:', error);
      if (error && error.code === 'OPEN_GEO_INCOMPLETE_COVERAGE') {
        globalEventBus.emit('ui:status', {
          message: 'Map coverage is incomplete; the previous complete AE revision was preserved.',
          isError: true
        });
        if (!quiet) globalEventBus.emit('toast:show', {
          message: 'Incomplete map download. Nothing was changed in After Effects.',
          type: 'warning'
        });
      } else if (!quiet) {
        globalEventBus.emit('ui:status', { message: 'Export failed: ' + error.message, isError: true });
      }
    } finally {
      if (createIfNeeded && !this.app.activeCompId && this.app.syncEngine) {
        this.app.syncEngine.cancelNewDocument();
      }
      if (modalShown && currentGeneration === this.app.session.generations.sync) {
        this._syncModalVisible = false;
        globalEventBus.emit('ui:download_modal', { show: false });
      }
      if (downloadSession && this._syncDownloadSession === downloadSession) {
        this._syncDownloadSession = null;
      }
      if (currentGeneration === this.app.session.generations.sync &&
          this.fsm && this.fsm.state === SyncState.EXPORTING_PREVIEW) {
        const target = (this.app && this.app.activeCompId) ? SyncState.ATTACHED_IDLE : SyncState.DETACHED;
        if (this.fsm.canTransition(target)) {
          this.fsm.transition(target);
        }
      }
    }
  }

  dispose() {
    if (this.exportTimer) clearTimeout(this.exportTimer);
    if (this.trajectoryTimer) clearTimeout(this.trajectoryTimer);
    this.exportTimer = null;
    this.trajectoryTimer = null;
    this._trajectoryRunId += 1;
    this.invalidateBackgroundWork();
    if (this.fsm && this.fsm.canTransition(SyncState.DETACHED)) {
      this.fsm.transition(SyncState.DETACHED);
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = SyncManager;
}
if (typeof window !== 'undefined') {
  window.SyncManager = SyncManager;
}
