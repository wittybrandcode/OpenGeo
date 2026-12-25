class FinalizeController {
  constructor(app, options = {}) {
    this.app = app;
    const ScannerClass = (options && options.TimelineScanner) ||
      (typeof FinalizeTimelineScanner !== 'undefined' ? FinalizeTimelineScanner : (typeof window !== 'undefined' && window.FinalizeTimelineScanner ? window.FinalizeTimelineScanner : (typeof global !== 'undefined' && global.FinalizeTimelineScanner ? global.FinalizeTimelineScanner : null)));
    const TxManagerClass = (options && options.TransactionManager) ||
      (typeof FinalizeTransactionManager !== 'undefined' ? FinalizeTransactionManager : (typeof window !== 'undefined' && window.FinalizeTransactionManager ? window.FinalizeTransactionManager : (typeof global !== 'undefined' && global.FinalizeTransactionManager ? global.FinalizeTransactionManager : null)));

    this.tilePlanner = typeof TilePlanner !== 'undefined' ? new TilePlanner(app) : null;
    this.timelineScanner = ScannerClass && app && app.aeBridge
      ? new ScannerClass(app.aeBridge, this.tilePlanner)
      : null;
    this.transactionManager = TxManagerClass && app && app.aeBridge
      ? new TxManagerClass(app.aeBridge, app.jobManager)
      : null;
    this.isFinalizing = false;
    this._runId = 0;
    this._operationGeneration = null;
    this._downloadSession = null;
    this._activeStitcher = null;
    this._commitState = 'idle';
    this._activeTransaction = null;
    this._cancelledRunId = null;
    this.fsm = typeof FinalizeStateMachine !== 'undefined'
      ? new FinalizeStateMachine({
          onStateChange: (newState, oldState, record) => {
            if (typeof globalEventBus !== 'undefined' && globalEventBus && typeof globalEventBus.emit === 'function') {
              globalEventBus.emit('finalize:stateChange', { newState, oldState, record });
            }
          }
        })
      : null;
  }

  /**
   * Main Orchestrator for the Finalize process.
   * Transforms timeline data into high-resolution local assets.
   */
  async finalize(options = {}) {
    if (this.isFinalizing || (this.fsm && this.fsm.isBusy)) {
      globalEventBus.emit('toast:show', { message: 'Finalize is already running.', type: 'warning' });
      return false;
    }

    this.isFinalizing = true;
    if (this.fsm && this.fsm.canTransition('VALIDATING')) this.fsm.transition('VALIDATING');
    const runId = ++this._runId;
    const operationGeneration = this.app.session.beginOperation('finalize');
    this._operationGeneration = operationGeneration;
    this._commitState = 'not-started';
    const documentId = this.app.session.documentId;
    let transaction = null;
    try {
      // 1. Validation Phase
      const { projectPath, activeCompId } = await this.validate();
      this._assertCurrentRun(runId, activeCompId, documentId);
      await this.awaitPendingCameraMutations(activeCompId);
      this._assertCurrentRun(runId, activeCompId, documentId);
      if (this.app.featureManager && typeof this.app.featureManager.waitForIdle === 'function') {
        await this.app.featureManager.waitForIdle();
      }
      this._assertCurrentRun(runId, activeCompId, documentId);

      const qualitySelect = typeof document !== 'undefined' ? document.getElementById('finalize-quality') : null;
      const quality = (options && options.quality) || (qualitySelect ? qualitySelect.value : 'normal');
      const snapshot = OperationSnapshot.capture(this.app, {
        kind: 'finalize', generation: operationGeneration, compId: activeCompId, quality
      });
      transaction = {
        runId,
        snapshot,
        projectPath,
        revisionId: this._safeIdentity(snapshot.operationId),
        compId: activeCompId,
        revisionDir: null,
        state: 'not-started',
        hostPrepareStarted: false,
        rollbackPromise: null,
        rollbackCompleted: false
      };
      this._activeTransaction = transaction;

      // 2. Planning Phase
      if (this.fsm && this.fsm.canTransition('PLANNING')) this.fsm.transition('PLANNING');
      const { trajectory, plan } = await this.scanTimeline(activeCompId, snapshot);
      transaction.trajectory = trajectory;
      this._assertCurrentRun(runId, activeCompId, documentId, snapshot);

      if (plan.length === 0) {
        throw new Error('No tiles calculated for download. Timeline might be empty.');
      }
      const is4KUltra = snapshot && snapshot.quality === 'ultra' && snapshot.composition &&
        (snapshot.composition.width >= 3840 || snapshot.composition.height >= 2160);
      const safetyLimit = is4KUltra ? 25000 : 20000;
      if (plan.length > 20000 && plan.length > safetyLimit) {
        throw new Error(`Finalize requires ${plan.length} tiles, exceeding the ${safetyLimit.toLocaleString()} tile safety limit. Reduce the Work Area, quality, or camera travel.`);
      }

      await this.evaluateFinalizeBudget(plan, snapshot, options);
      this._assertCurrentRun(runId, activeCompId, documentId, snapshot);

      // 3. Execution Phase (Download & Stitch)
      if (this.fsm && this.fsm.canTransition('PREPARING_STAGE')) this.fsm.transition('PREPARING_STAGE');
      if (this.fsm && this.fsm.canTransition('DOWNLOADING_TILES')) this.fsm.transition('DOWNLOADING_TILES');
      const assets = await this.downloadTiles(plan, snapshot);
      if (transaction) transaction.assets = assets;
      this._assertCurrentRun(runId, activeCompId, documentId, snapshot);
      if (this.fsm && this.fsm.canTransition('STITCHING_MEGATILES')) this.fsm.transition('STITCHING_MEGATILES');
      const stitched = await this.stitchTiles(assets, projectPath, activeCompId, snapshot, transaction);
      this._validateStitchedAssetIds(stitched.tiles, stitched.coverage);
      this._assertCurrentRun(runId, activeCompId, documentId, snapshot);

      // 4. Atomic Host Transaction: hidden prepare, validated commit, cleanup.
      const expectedAssetIds = stitched.tiles.map(t => String(t.placementKey || t.downloadKey || t.filePath || '')).filter(Boolean);
      transaction.state = 'preparing';
      transaction.hostPrepareStarted = true;
      this._commitState = 'preparing';
      if (this.fsm && this.fsm.canTransition('HOST_PREPARING')) this.fsm.transition('HOST_PREPARING');
      const prepareResult = await this.prepareComposition(
        stitched.tiles, activeCompId, snapshot, transaction.revisionId, plan.zoomTransitions
      );
      this._assertTypedImportResult(prepareResult, stitched.tiles.length, transaction.revisionId, 'prepare', expectedAssetIds);
      transaction.state = 'prepared';
      this._commitState = 'prepared';
      this._assertCurrentRun(runId, activeCompId, documentId, snapshot);

      transaction.expectedCount = stitched.tiles.length;
      transaction.state = 'commit-in-progress';
      this._commitState = 'commit-in-progress';
      if (this.fsm && this.fsm.canTransition('HOST_COMMITTING')) this.fsm.transition('HOST_COMMITTING');
      const commitResult = await this.commitComposition(
        stitched.tiles.length, activeCompId, snapshot, transaction.revisionId
      );
      if (commitResult && commitResult.commitState === 'reconciliation-required') {
        transaction.state = 'reconciliation-required';
        const reconError = new Error(
          'Finalize commit status could not be confirmed. Assets were preserved; reopen the composition before retrying.'
        );
        reconError.code = 'FINALIZE_RECONCILIATION_REQUIRED';
        throw reconError;
      }
      this._assertTypedImportResult(commitResult, stitched.tiles.length, transaction.revisionId, 'commit', expectedAssetIds);
      if (commitResult.commitState !== 'committed') {
        const commitError = new Error('After Effects did not confirm the finalized revision commit.');
        commitError.code = 'FINALIZE_COMMIT_UNCONFIRMED';
        throw commitError;
      }
      transaction.state = 'committed';
      this._commitState = 'committed';
      await this._applyCommittedFinalizeState(transaction, commitResult, assets);
      globalEventBus.emit('toast:show', { message: 'Finalize completed successfully!', type: 'success' });
      if (this.app && this.app.dialog && typeof this.app.dialog.alert === 'function') {
        const totalTiles = plan ? plan.length : (stitched && stitched.tiles ? stitched.tiles.length : 0);
        const megaTilesCount = stitched && stitched.tiles ? stitched.tiles.length : 0;
        const tileInfo = totalTiles > 0 ? `${totalTiles.toLocaleString()} tiles` : 'All map tiles';
        const megaInfo = megaTilesCount > 0
          ? `stitched into ${megaTilesCount} high-resolution MegaTile${megaTilesCount > 1 ? 's' : ''}`
          : 'stitched and rendered';

        this.app.dialog.alert({
          title: 'Finalize Complete',
          message: `Download and assembly completed successfully!\n\n${tileInfo} were ${megaInfo} and placed into your After Effects composition.`,
          confirmLabel: 'OK',
          symbol: 'check-circle',
          success: true
        }).catch(() => {});
      }
      return true;

    } catch (error) {
      const isExplicitCommitValidationFailure = !!(error && (
        error.code === 'FINALIZE_COMMIT_FAILED' ||
        error.code === 'FINALIZE_COMMIT_ASSET_ID_MISMATCH' ||
        error.code === 'FINALIZE_COMMIT_UNCONFIRMED'
      ));
      if (transaction && transaction.state === 'commit-in-progress' && !isExplicitCommitValidationFailure) {
        const reconciliation = await this._reconcileCommit(transaction);
        const expectedCount = Number(transaction.expectedCount) || 0;
        const countComplete = !expectedCount || !Number.isFinite(Number(reconciliation && reconciliation.activeCount)) ||
          Number(reconciliation.activeCount) >= expectedCount;
        if (reconciliation && reconciliation.commitState === 'committed' &&
            reconciliation.activeRevision === transaction.revisionId && countComplete) {
          transaction.state = 'committed';
          this._commitState = 'committed';
          await this._applyCommittedFinalizeState(transaction, reconciliation, transaction.assets || null);
          if (this.app && this.app.dialog && typeof this.app.dialog.alert === 'function') {
            this.app.dialog.alert({
              title: 'Finalize Complete',
              message: 'Download and assembly completed successfully!\n\nYour high-resolution map composition is ready in After Effects.',
              confirmLabel: 'OK',
              symbol: 'check-circle',
              success: true
            }).catch(() => {});
          }
          globalEventBus.emit('toast:show', {
            message: 'Finalize commit was confirmed after a delayed AE response.',
            type: 'success', duration: 6000
          });
          return true;
        }
        if (reconciliation && reconciliation.ok === true &&
            reconciliation.commitState !== 'reconciliation-required' &&
            reconciliation.commitState !== 'committed' &&
            reconciliation.activeRevision !== transaction.revisionId) {
          transaction.state = 'not-started';
          if (this.fsm && this.fsm.canTransition('ROLLING_BACK')) this.fsm.transition('ROLLING_BACK');
          await this._rollbackTransaction(transaction);
          if (this.fsm && this.fsm.canTransition('ROLLED_BACK')) this.fsm.transition('ROLLED_BACK');
        } else {
          transaction.state = 'reconciliation-required';
          const uncertainError = new Error(
            'Finalize commit status could not be confirmed. Assets were preserved; reopen the composition before retrying.'
          );
          uncertainError.code = 'FINALIZE_RECONCILIATION_REQUIRED';
          error = uncertainError;
        }
      } else if (transaction && transaction.state !== 'committed' &&
          transaction.state !== 'reconciliation-required') {
        if (this.fsm && this.fsm.canTransition('ROLLING_BACK')) this.fsm.transition('ROLLING_BACK');
        await this._rollbackTransaction(transaction);
        if (this.fsm && this.fsm.canTransition('ROLLED_BACK')) this.fsm.transition('ROLLED_BACK');
      }
      if (error && error.code === 'OPEN_GEO_FINALIZE_CANCELLED') return false;
      if (runId !== this._runId) return false;
      if (error && error.code === 'FINALIZE_USER_CANCELLED') {
        if (this.app && this.app.session && typeof this.app.session.cancelOperation === 'function') {
          this.app.session.cancelOperation('finalize', operationGeneration);
        }
        this.handleFinalizeError(error);
        return false;
      }
      if (runId === this._runId) this.app.session.failOperation('finalize', operationGeneration, error && error.code ? error.code : 'FINALIZE_FAILED');
      this.handleFinalizeError(error);
      return false;
    } finally {
      const ownsCancellationCleanup = runId === this._cancelledRunId;
      if (this.fsm && (runId === this._runId || ownsCancellationCleanup)) this.fsm.reset();
      if (runId === this._runId || ownsCancellationCleanup) this.isFinalizing = false;
      if (runId === this._runId) this._operationGeneration = null;
      if (runId === this._runId) this._downloadSession = null;
      if (this._activeTransaction === transaction) this._activeTransaction = null;
      if (runId === this._runId || ownsCancellationCleanup) this._commitState = 'idle';
      if (ownsCancellationCleanup) this._cancelledRunId = null;
      if (runId === this._runId || ownsCancellationCleanup) this.closeProgressUI();
    }
  }

  cancel() {
    if (!this.isFinalizing) return false;
    if (this._commitState === 'commit-in-progress' || (this.fsm && !this.fsm.canCancel)) {
      globalEventBus.emit('ui:status', { message: 'Finalize commit is already in progress.', isError: false });
      globalEventBus.emit('toast:show', {
        message: 'After Effects is committing the new revision. This final step cannot be cancelled safely.',
        type: 'warning', duration: 6000
      });
      return false;
    }
    const transaction = this._activeTransaction;
    this._cancelledRunId = this._runId;
    this._runId += 1;
    if (this._operationGeneration !== null) this.app.session.cancelOperation('finalize', this._operationGeneration);
    this._operationGeneration = null;
    if (this._downloadSession) this._downloadSession.cancel();
    this._downloadSession = null;
    if (this._activeStitcher) {
      try { this._activeStitcher.destroy(); } catch (_stitcherDestroyErr) { /* stitcher destroy fallback */ }
      this._activeStitcher = null;
    }
    if (transaction) {
      transaction.cancelRequested = true;
      transaction.state = 'cancelled-before-commit';
    }
    if (this.fsm && this.fsm.canTransition('ROLLING_BACK')) {
      this.fsm.transition('ROLLING_BACK');
    }
    this._commitState = 'cancelled-before-commit';
    if (typeof globalEventBus !== 'undefined' && globalEventBus.emit) {
      globalEventBus.emit('ui:status', { message: 'Finalize cancelled before commit.', isError: false });
      globalEventBus.emit('toast:show', {
        message: 'Finalize cancelled. The active Final revision remains unchanged.',
        type: 'info'
      });
    }
    this.closeProgressUI();
    return true;
  }

  _assertCurrentRun(runId, compId, documentId, snapshot) {
    if (runId !== this._runId || !this.isFinalizing) {
      const cancellation = new Error('Finalize operation was cancelled.');
      cancellation.code = 'OPEN_GEO_FINALIZE_CANCELLED';
      throw cancellation;
    }
    if (this.app.activeCompId !== compId || this.app.session.documentId !== documentId) {
      throw new Error('Active map changed while Finalize was running. Please run Finalize again.');
    }
    if (snapshot && !snapshot.isCurrent(this.app)) {
      throw new Error('Map source or operation state changed while Finalize was running. Please run Finalize again.');
    }
  }

  async validate() {
    const activeCompId = this.app.activeCompId;
    if (!activeCompId) {
      throw new Error('No active comp! Create one first.');
    }

    let projectPath = null;
    const state = await this.app.aeBridge.invoke('project.getState');
    if (!state || !state.isSaved) throw new Error('Please save your AE project first to finalize local assets.');
    projectPath = state.path;
    if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.setActiveProjectPath === 'function') {
      StoragePathService.setActiveProjectPath(projectPath);
    }

    return { projectPath, activeCompId };
  }

  async awaitPendingCameraMutations(activeCompId) {
    const toolbar = this.app.toolbarController;
    if (!toolbar || typeof toolbar.waitForKeyframeMutations !== 'function') return true;
    if (typeof toolbar.hasPendingKeyframeMutation === 'function' &&
        toolbar.hasPendingKeyframeMutation(activeCompId)) {
      globalEventBus.emit('ui:status', {
        message: 'Finalize: Waiting for the latest camera keyframe...',
        isError: false
      });
    }
    const committed = await toolbar.waitForKeyframeMutations(activeCompId);
    if (committed !== true) {
      const error = new Error('The latest camera keyframe was not committed. Finalize was stopped before scanning the path.');
      error.code = 'FINALIZE_KEYFRAME_MUTATION_FAILED';
      throw error;
    }
    return true;
  }

  async scanTimeline(activeCompId, snapshot) {
    if (!this.timelineScanner) {
      if (typeof FinalizeTimelineScanner !== 'undefined') this.timelineScanner = new FinalizeTimelineScanner(this.app.aeBridge, this.tilePlanner);
      else throw new Error('FinalizeTimelineScanner is unavailable.');
    }
    return this.timelineScanner.scanTimeline(activeCompId, snapshot);
  }

  async downloadTiles(plan, snapshot) {
    globalEventBus.emit('ui:status', {
      message: `Finalize: Downloading ${plan.length} tiles...`,
      isError: false
    });

    const downloadSession = new DownloadSession(snapshot, { maxConcurrent: 6 });
    this._downloadSession = downloadSession;

    const totalTiles = (plan && plan.length) || 1;
    const avgTileBytes = snapshot.sourceTileSize >= 512 ? 140 * 1024 : 65 * 1024;
    const initialTotalBytes = totalTiles * avgTileBytes;
    const initialTotalMB = initialTotalBytes / (1024 * 1024);

    const compW = (snapshot.composition && snapshot.composition.width) || 1920;
    const compH = (snapshot.composition && snapshot.composition.height) || 1080;
    const resolutionStr = `${compW}×${compH}`;

    globalEventBus.emit('ui:download_modal', {
      show: true,
      cancelable: true,
      phase: 'downloading',
      title: 'Downloading Tiles',
      subtitle: 'High-Resolution Map Finalize',
      phaseBadge: 'Stage 1 of 2: Map Imagery',
      info: `Initializing download for ${totalTiles} tiles...`,
      pct: 0,
      done: 0,
      total: totalTiles,
      remainingTiles: totalTiles,
      downloadedMB: 0,
      totalMB: initialTotalMB,
      remainingMB: initialTotalMB,
      speed: '--',
      eta: '--',
      resolution: resolutionStr
    });
    
    let lastDone = 0;
    let lastTime = Date.now();
    let smoothedSpeed = 0;
    let totalBytesAccumulated = 0;

    // First pass returns the same canonical result contract used by Preview.
    const firstPass = await downloadSession.downloadPlan(plan, (done, total, lastResult) => {
      if (!snapshot.isCurrent(this.app)) return;
      const pct = Math.round((done / total) * 100);
      const remainingTiles = Math.max(0, total - done);

      // Accumulate bytes: use result buffer length, file size, or sample average
      const tileBytes = (lastResult && lastResult.buffer && lastResult.buffer.byteLength) || avgTileBytes;
      totalBytesAccumulated += tileBytes;

      const dynamicAvgTileBytes = totalBytesAccumulated / Math.max(1, done);
      const dynamicTotalBytes = totalBytesAccumulated + (remainingTiles * dynamicAvgTileBytes);
      const downloadedMB = totalBytesAccumulated / (1024 * 1024);
      const totalMB = dynamicTotalBytes / (1024 * 1024);
      const remainingMB = Math.max(0, totalMB - downloadedMB);

      const now = Date.now();
      const elapsed = (now - lastTime) / 1000;
      if (elapsed >= 0.3) {
        const delta = done - lastDone;
        const instantSpeed = delta / elapsed;
        smoothedSpeed = smoothedSpeed === 0 ? instantSpeed : (smoothedSpeed * 0.7 + instantSpeed * 0.3);
        lastTime = now;
        lastDone = done;
      }
      
      const tilesPerSec = smoothedSpeed > 0 ? smoothedSpeed : 1;
      const bytesPerSec = tilesPerSec * dynamicAvgTileBytes;
      const speedMBs = bytesPerSec / (1024 * 1024);
      const speedText = speedMBs >= 1 ? `${speedMBs.toFixed(1)} MB/s` : `${Math.round(bytesPerSec / 1024)} KB/s`;

      const remainingSecs = Math.round(remainingTiles / Math.max(0.2, tilesPerSec));
      const etaText = remainingSecs < 60 ? `~${remainingSecs}s` : `~${Math.round(remainingSecs / 60)}m`;

      const infoText = `Downloading tiles… ${remainingMB >= 1 ? remainingMB.toFixed(1) + ' MB' : Math.round(remainingMB * 1024) + ' KB'} remaining (${remainingTiles} left)`;
      globalEventBus.emit('ui:status', { message: `Downloading high quality tiles… ${pct}% (${done}/${total})`, isError: false });
      globalEventBus.emit('ui:download_modal', {
        show: true,
        cancelable: true,
        phase: 'downloading',
        title: 'Downloading Tiles',
        subtitle: 'High-Resolution Map Finalize',
        phaseBadge: 'Stage 1 of 2: Map Imagery',
        info: infoText,
        pct,
        done,
        total,
        remainingTiles,
        downloadedMB,
        totalMB,
        remainingMB,
        speed: speedText,
        eta: etaText,
        resolution: resolutionStr
      });
    });
    const normalizedPlan = firstPass.plan;
    let syncResult = firstPass.results;
    
    // Retry Logic for Partial Downloads
    const firstMissingKeys = new Set(firstPass.coverage.missingDownloadKeys);
    const failedTiles = normalizedPlan.filter(tile => firstMissingKeys.has(tile.downloadKey));
    if (failedTiles.length > 0) {
      if (firstPass.cancelled || downloadSession.cancelled ||
          (this.app && this.app.session && this.app.session.operations && this.app.session.operations.finalize === 'cancelled')) {
        const cancelErr = new Error('Finalize cancelled by user.');
        cancelErr.code = 'FINALIZE_USER_CANCELLED';
        throw cancelErr;
      }
      if (!snapshot.isCurrent(this.app)) throw new Error('Map source changed during Finalize download.');
      globalEventBus.emit('ui:download_modal', {
        show: true,
        cancelable: true,
        phase: 'downloading',
        title: 'Retrying Tiles',
        subtitle: 'High-Resolution Map Finalize',
        phaseBadge: 'Stage 1 of 2: Retries',
        info: `Retrying ${failedTiles.length} failed tiles...`,
        pct: 0,
        done: 0,
        total: failedTiles.length,
        remainingTiles: failedTiles.length,
        resolution: resolutionStr
      });
      const retryResult = await downloadSession.downloadTiles(failedTiles, (doneVal, totalVal) => {
        const done = (typeof doneVal === 'object' && doneVal) ? (Number(doneVal.done) || 0) : (Number(doneVal) || 0);
        const total = (typeof doneVal === 'object' && doneVal) ? (Number(doneVal.total) || failedTiles.length) : (Number(totalVal) || failedTiles.length);
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        globalEventBus.emit('ui:download_modal', { show: true, cancelable: true, phase: 'downloading', title: 'Retrying Tiles', subtitle: 'High-Resolution Map Finalize', phaseBadge: 'Stage 1 of 2: Retries', info: `Retrying ${Math.max(0, total - done)} failed tiles...`, pct, done, total, remainingTiles: Math.max(0, total - done), resolution: resolutionStr });
      });
      syncResult = syncResult.concat(retryResult);
    }

    const okTiles = PlacementExpander.expandCompleted(normalizedPlan, syncResult);
    CoverageContract.assertCompleteCoverage(normalizedPlan, syncResult, okTiles);
    return okTiles;
  }

  async stitchTiles(assets, projectPath, activeCompId, snapshot, transaction) {
    const compW = (snapshot.composition && snapshot.composition.width) || 1920;
    const compH = (snapshot.composition && snapshot.composition.height) || 1080;
    const resolutionStr = `${compW}×${compH}`;
    const totalAssets = (assets && assets.length) || 1;
    const estimatedMB = (totalAssets * 65) / 1024;

    globalEventBus.emit('ui:download_modal', {
      show: true,
      cancelable: true,
      phase: 'stitching',
      title: 'Assembling MegaTiles',
      subtitle: 'Lossless Canvas Compilation',
      phaseBadge: 'Stage 2 of 2: MegaTile Stitch',
      info: `Compiling ${totalAssets} tiles into MegaTiles...`,
      pct: 0,
      done: 0,
      total: totalAssets,
      remainingTiles: totalAssets,
      downloadedMB: estimatedMB,
      totalMB: estimatedMB,
      remainingMB: 0,
      speed: 'Stitching',
      eta: 'Compiling',
      resolution: resolutionStr
    });
    const fs = require('fs');
    const path = require('path');
    const megaTileRoot = path.resolve(projectPath, 'OpenGeo_Assets', 'MegaTiles');
    const revisionDir = path.resolve(
      megaTileRoot,
      this._safeIdentity(snapshot.documentId),
      this._safeIdentity(transaction.revisionId)
    );
    if (revisionDir.indexOf(megaTileRoot + path.sep) !== 0) {
      throw new Error('Unsafe MegaTile revision directory.');
    }
    transaction.revisionDir = revisionDir;
    fs.mkdirSync(revisionDir, { recursive: true });

    const stitcher = new MegaTileStitcher(
      revisionDir.replace(/\\/g, '/'),
      this._safeIdentity(activeCompId),
      `final_${this._safeIdentity(transaction.revisionId)}`,
      {
        artifactKind: 'finalize-revision',
        providerSignature: snapshot.providerSignature,
        operationId: transaction.revisionId
      }
    );
    this._activeStitcher = stitcher;
    try {
      const tiles = await stitcher.stitchHierarchical(assets, (done, total) => {
        if (transaction && transaction.cancelRequested) {
          const cancelError = new Error('Finalize operation was cancelled.');
          cancelError.code = 'OPEN_GEO_FINALIZE_CANCELLED';
          throw cancelError;
        }
        const pct = Math.round((done / total) * 100);
        globalEventBus.emit('ui:download_modal', {
          show: true,
          cancelable: true,
          phase: 'stitching',
          title: 'Assembling MegaTiles',
          subtitle: 'Lossless Canvas Compilation',
          phaseBadge: 'Stage 2 of 2: MegaTile Stitch',
          info: `Assembling MegaTile layer ${done} of ${total}...`,
          pct,
          done,
          total,
          remainingTiles: Math.max(0, total - done),
          downloadedMB: estimatedMB,
          totalMB: estimatedMB,
          remainingMB: 0,
          speed: 'Stitching',
          eta: 'Compiling',
          resolution: resolutionStr
        });
      }, snapshot.sourceTileSize);
      const coverage = stitcher.getCoverageReport();
      if (!tiles.length || coverage.some(report =>
        report.decodedCount !== report.expectedCount ||
        JSON.stringify((report.decodedCells || []).slice().sort()) !==
          JSON.stringify((report.expectedCells || []).slice().sort())
      )) {
        throw new Error('MegaTile coverage validation failed. No AE mutation was performed.');
      }
      return { tiles, coverage, revisionDir };
    } catch (stitchError) {
      if (transaction && transaction.cancelRequested) {
        const cancelError = new Error('Finalize operation was cancelled.');
        cancelError.code = 'OPEN_GEO_FINALIZE_CANCELLED';
        throw cancelError;
      }
      throw stitchError;
    } finally {
      if (this._activeStitcher === stitcher) this._activeStitcher = null;
      stitcher.destroy();
    }
  }

  _validateStitchedAssetIds(stitchedTiles, coverage) {
    if (!Array.isArray(stitchedTiles) || stitchedTiles.length === 0) {
      const error = new Error('Finalize stitched tile set is empty.');
      error.code = 'FINALIZE_EMPTY_STITCHED_SET';
      throw error;
    }
    const missingPaths = stitchedTiles.filter(t => !t || typeof t.filePath !== 'string' || !t.filePath.trim());
    if (missingPaths.length > 0) {
      const error = new Error('Finalize stitched tiles contain entries with missing file paths.');
      error.code = 'FINALIZE_MISSING_ASSET_PATH';
      error.details = { missingCount: missingPaths.length };
      throw error;
    }
    const assetIds = stitchedTiles.map(t => String(t.placementKey || t.downloadKey || t.filePath || '')).filter(Boolean);
    if (assetIds.length !== stitchedTiles.length) {
      const error = new Error('Finalize stitched tiles contain entries without asset identifiers.');
      error.code = 'FINALIZE_MISSING_ASSET_IDS';
      throw error;
    }
    const uniqueAssetIds = new Set(assetIds);
    if (uniqueAssetIds.size !== assetIds.length) {
      const error = new Error('Finalize stitched tiles contain duplicate asset identities.');
      error.code = 'FINALIZE_DUPLICATE_ASSET_IDS';
      error.details = { total: assetIds.length, unique: uniqueAssetIds.size };
      throw error;
    }
    if (!Array.isArray(coverage) || coverage.length === 0) {
      const error = new Error('Finalize coverage report is missing.');
      error.code = 'FINALIZE_COVERAGE_MISSING';
      throw error;
    }
    for (const report of coverage) {
      if (report.expectedCount === undefined || report.decodedCount === undefined) {
        const error = new Error('Finalize coverage report is missing cell counts.');
        error.code = 'FINALIZE_COVERAGE_INCOMPLETE';
        throw error;
      }
      if (report.decodedCount !== report.expectedCount) {
        const error = new Error(`Finalize MegaTile decoded ${report.decodedCount}/${report.expectedCount} expected cells.`);
        error.code = 'FINALIZE_MEGATILE_INCOMPLETE';
        error.details = { decodedCount: report.decodedCount, expectedCount: report.expectedCount };
        throw error;
      }
    }
  }

  async prepareComposition(megaTiles, activeCompId, snapshot, revisionId, zoomTransitions) {
    globalEventBus.emit('ui:status', { message: `Finalize: Preparing ${megaTiles.length} hidden AE layers...`, isError: false });
    if (!this.transactionManager && typeof FinalizeTransactionManager !== 'undefined') {
      this.transactionManager = new FinalizeTransactionManager(this.app.aeBridge, this.app.jobManager);
    }
    return this.transactionManager.prepare(megaTiles, activeCompId, snapshot, revisionId, zoomTransitions);
  }

  async commitComposition(expected, activeCompId, snapshot, revisionId) {
    globalEventBus.emit('ui:status', { message: 'Finalize: Committing verified AE revision...', isError: false });
    globalEventBus.emit('ui:download_modal', {
      show: true,
      cancelable: false,
      info: 'Committing verified revision in After Effects...',
      pct: 100,
      done: expected,
      total: expected
    });
    let serializedMetadata = null;
    if (this.app && this.app.metadataManager) {
      const snapState = this.app.metadataManager.createSnapshotState(snapshot, true, revisionId);
      const commentState = typeof this.app.metadataManager._prepareCommentStateWithSidecar === 'function'
        ? await this.app.metadataManager._prepareCommentStateWithSidecar(snapState)
        : snapState;
      serializedMetadata = this.app.metadataManager.serializeState(commentState);
    }
    if (!this.transactionManager && typeof FinalizeTransactionManager !== 'undefined') {
      this.transactionManager = new FinalizeTransactionManager(this.app.aeBridge, this.app.jobManager);
    }
    return this.transactionManager.commit(expected, activeCompId, snapshot, revisionId, serializedMetadata);
  }


  _assertTypedImportResult(result, expected, revisionId, phase, expectedAssetIds) {
    const failed = result && Array.isArray(result.failed) ? result.failed : [];
    const valid = result && result.ok === true &&
      result.operationId === revisionId &&
      result.expected === expected &&
      result.imported === expected && failed.length === 0;
    if (!valid) {
      const firstFailure = failed.length ? failed[0].code : 'INVALID_HOST_RESULT';
      const error = new Error(`Finalize ${phase} failed (${firstFailure}); active Final revision was preserved.`);
      error.code = `FINALIZE_${String(phase).toUpperCase()}_FAILED`;
      error.details = result || null;
      throw error;
    }

    if (Array.isArray(expectedAssetIds) && expectedAssetIds.length > 0) {
      const actualIds = result && Array.isArray(result.assetIds) ? result.assetIds : [];
      let exactMatch = false;
      if (typeof CoverageContract !== 'undefined' && typeof CoverageContract.compareExactSets === 'function') {
        const check = CoverageContract.compareExactSets(expectedAssetIds, actualIds);
        exactMatch = check && check.ok === true;
      } else {
        const expectedSet = new Set(expectedAssetIds);
        const actualSet = new Set(actualIds);
        exactMatch = expectedSet.size === actualSet.size &&
          expectedAssetIds.every(id => actualSet.has(id)) &&
          actualIds.every(id => expectedSet.has(id));
      }
      if (!exactMatch) {
        const error = new Error(`Finalize ${phase} asset identities do not match planned asset set.`);
        error.code = `FINALIZE_${String(phase).toUpperCase()}_ASSET_ID_MISMATCH`;
        error.details = { expectedAssetIds, actualAssetIds: actualIds };
        throw error;
      }
    }
  }

  async _applyCommittedFinalizeState(transaction, commitResult, assets) {
    const snapshot = transaction.snapshot;
    const activeCompId = transaction.compId;
    const resolvedLon = snapshot.camera.lon !== undefined ? snapshot.camera.lon : snapshot.camera.lng;
    const resolvedZoom = snapshot.camera.zoom !== undefined ? snapshot.camera.zoom : snapshot.camera.compZoom;
    this.app.session.setFinalized(true, {
      camera: {
        lat: snapshot.camera.lat,
        lng: resolvedLon,
        zoom: resolvedZoom,
        pitch: snapshot.camera.pitch || 0,
        bearing: snapshot.camera.bearing || 0
      },
      providerSignature: snapshot.providerSignature || snapshot.sourceKey || null,
      tileSize: snapshot.tileSize || (this.app.session && this.app.session.mapState && this.app.session.mapState.tileSize) || 256
    });
    if (this.app && this.app.syncManager) {
      this.app.syncManager._providerOverrideActive = false;
    }
    const metadataSaved = (commitResult && commitResult.metadataApplied === true) ||
      await this.app.metadataManager.saveSnapshotToComp(
        activeCompId, snapshot, true, transaction.revisionId
      );
    if (!metadataSaved) {
      globalEventBus.emit('toast:show', {
        message: 'Finalize committed, but metadata persistence needs attention.',
        type: 'warning', duration: 6000
      });
    }
    this.app.session.completeOperation('finalize', snapshot.generation);
    if (this._commitState === 'committed' && transaction.projectPath && commitResult) {
      this._cleanupPreviousRevision(transaction.projectPath, snapshot.documentId, commitResult.previousRevision, transaction.revisionId);
    }
    transaction.revisionDir = null;
    if (this.fsm && this.fsm.canTransition('FINALIZED')) this.fsm.transition('FINALIZED');
    this.closeProgressUI();
    const captureAssets = Array.isArray(assets) ? assets.slice() : null;
    const trajectory = transaction.trajectory;
    this._autoCaptureThumbnail(activeCompId, snapshot, trajectory, captureAssets).catch(err => {
      console.warn('[FinalizeController] Auto-thumbnail capture skipped:', err && err.message);
    });
  }

  _safeIdentity(value) {
    return String(value || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_');
  }

  _rollbackTransaction(transaction) {
    if (!transaction || transaction.state === 'committed') return Promise.resolve(false);
    if (transaction.rollbackPromise) return transaction.rollbackPromise;
    const removeLocalRevision = () => {
      if (transaction.revisionDir) this._removeRevisionDirectory(transaction.revisionDir);
      transaction.revisionDir = null;
    };
    if (!this.transactionManager && typeof FinalizeTransactionManager !== 'undefined') {
      this.transactionManager = new FinalizeTransactionManager(this.app.aeBridge, this.app.jobManager);
    }
    transaction.rollbackPromise = this.transactionManager.rollback(transaction, removeLocalRevision);
    return transaction.rollbackPromise;
  }

  async _reconcileCommit(transaction) {
    if (!this.transactionManager && typeof FinalizeTransactionManager !== 'undefined') {
      this.transactionManager = new FinalizeTransactionManager(this.app.aeBridge, this.app.jobManager);
    }
    return this.transactionManager.reconcile(transaction);
  }


  handleFinalizeError(error) {
    if (error && error.code === 'FINALIZE_USER_CANCELLED') {
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('ui:status', {
          message: 'Finalize cancelled by user.',
          isError: false
        });
      }
      return;
    }
    console.error('[FinalizeController] Error:', error);
    const needsReconciliation = error && error.code === 'FINALIZE_RECONCILIATION_REQUIRED';
    globalEventBus.emit('toast:show', {
      message: needsReconciliation ? error.message : `Finalize failed: ${error.message}`,
      type: needsReconciliation ? 'warning' : 'error',
      duration: needsReconciliation ? 10000 : 7000
    });
    globalEventBus.emit('ui:status', {
      message: needsReconciliation ? 'Finalize requires AE revision reconciliation.' : 'Finalize aborted due to error.',
      isError: true
    });
  }

  closeProgressUI() {
    globalEventBus.emit('ui:download_modal', { show: false });
  }


  dispose() {
    if (this.isFinalizing) this.cancel();
    if (this._downloadSession) this._downloadSession.cancel();
    this._downloadSession = null;
    if (this._activeStitcher) {
      try { this._activeStitcher.destroy(); } catch (_stitcherDestroyErr) { /* stitcher destroy fallback */ }
      this._activeStitcher = null;
    }
  }

}

if (typeof FinalizeBudgetEvaluator !== 'undefined') Object.assign(FinalizeController.prototype, FinalizeBudgetEvaluator);
if (typeof FinalizeArtifactCleanup !== 'undefined') Object.assign(FinalizeController.prototype, FinalizeArtifactCleanup);

if (typeof module !== 'undefined' && module.exports) module.exports = FinalizeController;
if (typeof window !== 'undefined') window.FinalizeController = FinalizeController;
