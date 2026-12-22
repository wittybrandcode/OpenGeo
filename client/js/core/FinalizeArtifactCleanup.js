/** Finalize Controller — Revision Cleanup & Thumbnail Capture Mixin (Ring 1: 04-finalize-render) */
(function () {
  'use strict';

  const FinalizeArtifactCleanup = {
  _cleanupPreviousRevision(projectPath, documentId, previousRevision, currentRevision) {
    if (this._commitState !== 'committed') return;
    if (!projectPath || !documentId) return;
    const path = require('path');
    const fs = require('fs');
    const root = path.resolve(projectPath, 'OpenGeo_Assets', 'MegaTiles');
    if (previousRevision && previousRevision !== 'legacy' && previousRevision !== currentRevision) {
      const previousDir = path.resolve(root, this._safeIdentity(documentId), this._safeIdentity(previousRevision));
      this._removeRevisionDirectory(previousDir, root);
    }
    const safeCurrent = currentRevision ? this._safeIdentity(currentRevision) : '';
    const documentDir = path.resolve(root, this._safeIdentity(documentId));
    try {
      if (documentDir.indexOf(root + path.sep) === 0 && fs.existsSync(documentDir)) {
        for (const entry of fs.readdirSync(documentDir)) {
          if (entry === safeCurrent) continue;
          const siblingDir = path.join(documentDir, entry);
          try {
            if (fs.statSync(siblingDir).isDirectory()) {
              this._removeRevisionDirectory(siblingDir, root);
            }
          } catch (_statErr) {}
        }
      }
    } catch (_scanErr) {}
  },

  _removeRevisionDirectory(directory, knownRoot) {
    if (!directory) return false;
    try {
      const fs = require('fs');
      const path = require('path');
      const resolvedDirectory = path.resolve(directory);
      const root = knownRoot
        ? path.resolve(knownRoot)
        : path.resolve(resolvedDirectory, '..', '..');
      if (resolvedDirectory === root || resolvedDirectory.indexOf(root + path.sep) !== 0 || !fs.existsSync(resolvedDirectory)) return false;
      if (typeof fs.rmSync === 'function') {
        fs.rmSync(resolvedDirectory, { recursive: true, force: true });
      } else {
        for (const entryName of fs.readdirSync(resolvedDirectory)) {
          const entryPath = path.join(resolvedDirectory, entryName);
          const stat = fs.statSync(entryPath);
          if (stat.isDirectory()) {
            this._removeRevisionDirectory(entryPath, root);
          } else {
            fs.unlinkSync(entryPath);
          }
        }
        if (fs.existsSync(resolvedDirectory)) fs.rmdirSync(resolvedDirectory);
      }
      const documentDir = path.dirname(resolvedDirectory);
      if (fs.existsSync(documentDir) && fs.readdirSync(documentDir).length === 0) {
        if (typeof fs.rmSync === 'function') {
          fs.rmSync(documentDir, { recursive: true, force: true });
        } else {
          fs.rmdirSync(documentDir);
        }
      }
      return true;
    } catch (error) {
      console.warn('[FinalizeController] Revision directory cleanup warning:', error);
      return false;
    }
  },

  async _autoCaptureThumbnail(activeCompId, snapshot, trajectory, passedAssets = null) {
    try {
      const assets = passedAssets || null;
      if (!this.app || !this.app.aeBridge) return;
      const documentId = snapshot && snapshot.documentId;
      if (!documentId) return;

      const prep = await this.app.aeBridge.invoke('project.prepareOpenGeoMapThumbnail', {
        compId: activeCompId,
        documentId: documentId
      }, { timeoutMs: 15000 });

      if (!prep || !prep.thumbnailTargetPath) return;

      const processor = (this.app.projectMapsPanel && this.app.projectMapsPanel.thumbnailProcessor) ||
        (typeof ThumbnailProcessor !== 'undefined' ? new ThumbnailProcessor() : null);
      if (!processor) return;

      const sourceCanvas = this.app.mapRenderer && this.app.mapRenderer.canvas;
      if (!sourceCanvas) return;

      const captureOptions = {
        viewportWidth: this.app.viewport && this.app.viewport.width,
        viewportHeight: this.app.viewport && this.app.viewport.height,
        bufferX: this.app.mapRenderer && this.app.mapRenderer.bufferX,
        bufferY: this.app.mapRenderer && this.app.mapRenderer.bufferY,
        frameWidth: this.app.mapState && this.app.mapState.frameWidth,
        frameHeight: this.app.mapState && this.app.mapState.frameHeight
      };

      // 1. Capture primary static cover thumbnail
      const optimized = await processor.captureCanvas(sourceCanvas, prep.thumbnailTargetPath, captureOptions);

      // 2. Generate real animated PNG sequence & filmstrip (with Ken Burns fallback so hover always animates)
      try {
        const trajFrames = Array.isArray(trajectory)
          ? trajectory
          : (trajectory && Array.isArray(trajectory.frames) ? trajectory.frames : []);
        const hasMovement = typeof processor.hasTrajectoryMovement === 'function'
          ? processor.hasTrajectoryMovement(trajFrames)
          : trajFrames.length > 1;
        const aspect = (captureOptions.frameWidth && captureOptions.frameHeight)
          ? (Number(captureOptions.frameWidth) / Number(captureOptions.frameHeight))
          : (16 / 9);
        const frameW = 480;
        const frameH = Math.max(45, Math.round(frameW / (aspect > 0 ? aspect : (16 / 9))));
        const tileSize = (snapshot && snapshot.sourceTileSize) || 256;
        const compW = (snapshot && snapshot.composition && snapshot.composition.width) || captureOptions.frameWidth || 1920;
        const imageCache = new Map();
        let frameCanvases = [];

        try {
          if (hasMovement && typeof processor.captureTrajectoryFrames === 'function' && this.app.mapRenderer && this.app.mapRenderer.canvas) {
            frameCanvases = await processor.captureTrajectoryFrames(this.app, trajFrames, Object.assign({}, captureOptions, {
              maxFrames: 24
            }));
          }

          if (frameCanvases.length < 2 && hasMovement && assets && assets.length > 0 && typeof processor.renderFrameFromTiles === 'function') {
            const sampleIndices = processor.sampleTrajectoryIndices(trajFrames, 24);
            if (sampleIndices.length >= 2) {
              const tileFrames = [];
              let anyTileDrawn = false;
              for (let i = 0; i < sampleIndices.length; i++) {
                const cam = trajFrames[sampleIndices[i]];
                const frameCanvas = await processor.renderFrameFromTiles(cam, assets, frameW, frameH, {
                  tileSize,
                  compWidth: compW,
                  sourceCanvas,
                  imageCache
                });
                if (frameCanvas && frameCanvas._tilesDrawn > 0) anyTileDrawn = true;
                if (frameCanvas) tileFrames.push(frameCanvas);
              }
              if (anyTileDrawn && tileFrames.length >= 2) {
                for (const fc of frameCanvases) {
                  if (fc) { fc.width = 0; fc.height = 0; }
                }
                frameCanvases = tileFrames;
              } else {
                for (const fc of tileFrames) {
                  if (fc) { fc.width = 0; fc.height = 0; }
                }
              }
            }
          }

          if (frameCanvases.length < 2 && typeof processor.generateCinematicFrames === 'function') {
            for (const fc of frameCanvases) {
              if (fc) { fc.width = 0; fc.height = 0; }
            }
            frameCanvases = processor.generateCinematicFrames(sourceCanvas, 18, captureOptions);
          }

          if (frameCanvases.length > 0) {
            const seqPattern = prep.thumbnailTargetPath.replace(/\.png$/i, '_%d.png');
            if (typeof processor.savePngSequence === 'function') {
              await processor.savePngSequence(frameCanvases, seqPattern);
            }
            if (prep.thumbnailStripTargetPath && typeof processor.createFilmstrip === 'function') {
              await processor.createFilmstrip(frameCanvases, prep.thumbnailStripTargetPath, {
                frameWidth: frameW,
                frameHeight: frameH
              });
            }
          }
        } finally {
          imageCache.clear();
          for (const fc of frameCanvases) {
            if (fc) { fc.width = 0; fc.height = 0; }
          }
        }
      } catch (seqErr) {
        console.warn('[FinalizeController] Motion sequence auto-generation skipped:', seqErr.message);
      }

      // Notify ProjectMapsPanel of the fresh thumbnail revision
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('project-maps:thumbnail-updated', {
          compId: activeCompId,
          documentId: documentId,
          revision: optimized && optimized.revision
        });
      }
    } catch (err) {
      console.warn('[FinalizeController] Auto-thumbnail capture skipped:', err && err.message);
    }
  }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FinalizeArtifactCleanup };
  }
  if (typeof window !== 'undefined') {
    window.FinalizeArtifactCleanup = FinalizeArtifactCleanup;
  }
})();
