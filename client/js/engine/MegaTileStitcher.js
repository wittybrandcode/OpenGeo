class MegaTileStitcher {
  constructor(cacheDir, compId, cacheSignature, options = {}) {
    this.cacheDir = cacheDir.replace(/\\/g, '/').replace(/\/$/, '');
    this.compId = compId || 'global';
    this.cacheSignature = String(cacheSignature || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
    this.coverageReports = [];
    this._destroyed = false;
    this._ownedFlights = new Set();
    this.artifactStore = new MegaTileArtifactStore({
      artifactKind: options.artifactKind || 'preview-cache',
      providerSignature: options.providerSignature || cacheSignature || 'default',
      cacheSignature: this.cacheSignature,
      operationId: options.operationId || compId || 'unknown',
      tileMatrix: options.tileMatrix || 'webMercator'
    });
    
    // Worker Pool Lifecycle Management (bounded concurrency across 2-4 workers)
    this.supportsWorker = typeof window.Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
    this.workers = [];
    this.worker = null;
    this.jobQueue = new Map();
    this.jobCounter = 0;
    this._nextSlotId = 1;
    this._respawnCount = 0;
    this._maxRespawns = 3;
    const hwConcurrency = (typeof navigator !== 'undefined' && Number.isFinite(navigator.hardwareConcurrency))
      ? navigator.hardwareConcurrency
      : 4;
    this.workerPoolSize = options.workerPoolSize || Math.min(4, Math.max(2, hwConcurrency - 1));
    if (this.supportsWorker) {
      for (let wIdx = 0; wIdx < this.workerPoolSize; wIdx++) {
        const w = this._createPooledWorker();
        this.workers.push(w);
      }
      this.worker = this.workers[0] ? this.workers[0].instance : null;
    }
  }

  _createPooledWorker() {
    const instance = new Worker('js/engine/stitcherWorker.js?v=6');
    const slotId = this._nextSlotId++;
    const slot = { instance, slotId, index: slotId, activeJobs: 0 };

    instance.onmessage = (e) => {
      const { id, status, error } = e.data;
      const job = this.jobQueue.get(id);
      if (job) {
        this.jobQueue.delete(id);
        slot.activeJobs = Math.max(0, slot.activeJobs - 1);
        if (status === 'success') {
          this._publishWorkerResult(job, e.data).then(job.resolve, job.reject);
        } else {
          console.error('[MegaTileStitcher] Worker Error:', error);
          const workerError = new Error(error || 'MegaTile worker failed');
          workerError.code = e.data.code || 'MEGATILE_WORKER_FAILED';
          job.reject(workerError);
        }
      }
    };

    instance.onerror = (err) => {
      console.error('[MegaTileStitcher] Worker unhandled error:', err);
      for (const [id, job] of this.jobQueue.entries()) {
        if (job.slotId === slot.slotId) {
          this.jobQueue.delete(id);
          job.reject(new Error('Worker crashed'));
        }
      }
      slot.activeJobs = 0;
      try { instance.terminate(); } catch (_tErr) {}
      const idx = this.workers.indexOf(slot);
      if (idx !== -1) {
        if (!this._destroyed && this.supportsWorker && this._respawnCount < this._maxRespawns) {
          this._respawnCount += 1;
          try {
            const replacement = this._createPooledWorker();
            this.workers[idx] = replacement;
            if (idx === 0) this.worker = replacement.instance;
          } catch (_respawnErr) {
            this.workers.splice(idx, 1);
            this.worker = this.workers[0] ? this.workers[0].instance : null;
          }
        } else {
          this.workers.splice(idx, 1);
          this.worker = this.workers[0] ? this.workers[0].instance : null;
        }
      }
    };

    return slot;
  }

  _selectWorkerSlot() {
    if (!this.workers || !this.workers.length) return null;
    let best = this.workers[0];
    for (let i = 1; i < this.workers.length; i++) {
      if (this.workers[i].activeJobs < best.activeJobs) {
        best = this.workers[i];
      }
    }
    return best;
  }

  destroy() {
    this._destroyed = true;
    for (const flightKey of this._ownedFlights) {
      const entry = MegaTileStitcher._singleFlights.get(flightKey);
      if (entry && entry.owner === this) {
        MegaTileStitcher._singleFlights.delete(flightKey);
      }
    }
    this._ownedFlights.clear();
    if (this.workers && this.workers.length) {
      for (const slot of this.workers) {
        try { slot.instance.terminate(); } catch (_termErr) {}
      }
      this.workers = [];
      this.worker = null;
    } else if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const job of this.jobQueue.values()) job.reject(new Error('MegaTile stitcher was disposed'));
    this.jobQueue.clear();
  }

  getCoverageReport() {
    return this.coverageReports.slice();
  }

  async _publishWorkerResult(job, message) {
    const report = {
      originalExpectedCount: message.originalExpectedCount,
      decodedCount: message.decodedCount,
      decodedCells: message.decodedCells || [],
      coverageMask: message.coverageMask || []
    };
    const publication = await this.artifactStore.publish(
      Buffer.from(message.buffer), job.spec, report, () => this._destroyed
    );
    this._recordCoverage(job.spec, publication.manifest, publication.cached);
    return job.spec.outputPath;
  }

  _recordCoverage(spec, manifest, cached) {
    this.coverageReports.push({
      outputPath: spec.outputPath,
      decodedCount: (manifest.decodedCells || []).length,
      expectedCount: spec.originalExpectedCount,
      expectedCells: spec.expectedCells.slice(),
      decodedCells: (manifest.decodedCells || []).slice(),
      coverageMask: (manifest.coverageMask || []).slice(),
      cached: !!cached,
      manifestPath: spec.manifestPath,
      outputSha256: manifest.outputSha256
    });
  }

  _baseAsset(tile, sourceTileSize) {
    return {
      placementKey: tile.placementKey || `legacy-placement/${tile.z}/${tile.x}/${tile.y}`,
      downloadKey: tile.downloadKey || null,
      sourcePlacementKeys: [tile.placementKey || `legacy-placement/${tile.z}/${tile.x}/${tile.y}`],
      filePath: tile.filePath,
      z: tile.z,
      sourceZoom: tile.z,
      x: tile.x,
      y: tile.y,
      // This is used only after a recoverable stitching failure. It must
      // retain exact placement rather than pretending a gutter exists.
      contentPixelSize: sourceTileSize || 256,
      gutterPixels: 0
    };
  }

  _megaAsset(group, canvasSize, filePath) {
    return {
      placementKey: `megatile/${canvasSize}/${group.z}/${group.x}/${group.y}`,
      downloadKey: null,
      sourcePlacementKeys: group.children.map(child => child.placementKey || `legacy-placement/${child.z}/${child.x}/${child.y}`),
      filePath,
      z: group.z,
      sourceZoom: group.children && group.children[0] ? group.children[0].z : group.z,
      x: group.x,
      y: group.y,
      // Host placement uses the logical content extent and offsets its anchor
      // by the baked edge gutter. It never scales the geographic image larger.
      contentPixelSize: canvasSize,
      gutterPixels: this.artifactStore.gutterPixels
    };
  }

  async _stitchBaseTile(tile, sourceTileSize) {
    const group = { z: tile.z, x: tile.x, y: tile.y, children: [tile] };
    const outputPath = `${this.cacheDir}/mega${sourceTileSize}_${this.compId}_${this.cacheSignature}_${tile.z}_${tile.x}_${tile.y}.png`;
    const stitchedPath = await this._stitchCanvas(
      group.children, tile.x, tile.y, sourceTileSize, sourceTileSize, outputPath
    );
    return this._megaAsset(group, sourceTileSize, stitchedPath);
  }

  _isFatalStitchError(error) {
    if (this._destroyed) return true;
    if (this.artifactStore && this.artifactStore.artifactKind === 'finalize-revision') return true;
    const fatalCodes = new Set([
      'MEGATILE_CANCELLED',
      'MEGATILE_FINALIZE_TARGET_CONFLICT',
      'MEGATILE_FINALIZE_SINGLE_FLIGHT_CONFLICT',
      'MEGATILE_WORKER_DECODE_INCOMPLETE',
      'MEGATILE_CHILD_READ_FAILED'
    ]);
    return !!(error && fatalCodes.has(error.code));
  }

  async _stitchGroupOrFallback(group, blockFactor, sourceTileSize, allOutputTiles) {
    const canvasSize = blockFactor * sourceTileSize;
    const megaFilePath = `${this.cacheDir}/mega${canvasSize}_${this.compId}_${this.cacheSignature}_${group.z}_${group.x}_${group.y}.png`;
    try {
      const stitchedPath = await this._stitchCanvas(
        group.children, group.x * blockFactor, group.y * blockFactor, canvasSize, sourceTileSize, megaFilePath
      );
      if (stitchedPath) {
        allOutputTiles.push(this._megaAsset(group, canvasSize, stitchedPath));
        return;
      }
    } catch (error) {
      if (this._isFatalStitchError(error)) throw error;
    }
    for (const child of group.children) {
      allOutputTiles.push(this._baseAsset(child, sourceTileSize));
    }
  }

  _readFileAsync(filePath) {
    return new Promise((resolve, reject) => {
      const fs = require('fs');
      fs.readFile(filePath, (error, buffer) => error ? reject(error) : resolve(buffer));
    });
  }

  /**
   * Hierarchically pack 256px tiles to minimize layer count.
   * - > 4 tiles in a Z-2 block -> 1024px MegaTile
   * - > 1 tile in a Z-1 block -> 512px MegaTile
   * - 1 tile -> 256px Base Tile
   * @param {Array} tiles - Array of objects { z, x, y, filePath }
   * @param {Function} onProgress - Progress callback
   * @returns {Promise<Array>} Array of output tiles ready for AE
   */
  async stitchHierarchical(tiles, onProgress, sourceTileSize) {
    sourceTileSize = sourceTileSize || 256;
    if (!tiles || tiles.length === 0) return [];

    // Group all tiles by their Z level first!
    const tilesByZ = {};
    for (const t of tiles) {
      if (!tilesByZ[t.z]) tilesByZ[t.z] = [];
      tilesByZ[t.z].push(t);
    }

    const allOutputTiles = [];
    let done = 0;
    
    // Calculate total groups across all Z levels for progress
    let totalGroups = 0;
    const z3GroupsByZ = {};
    for (const zStr of Object.keys(tilesByZ)) {
      const baseZ = parseInt(zStr, 10);
      const zTiles = tilesByZ[baseZ];
      
      if (baseZ < 2) {
        // Base Z too small for larger MegaTiles, but still needs an
        // edge-extruded derivative before it is passed to After Effects.
        totalGroups += zTiles.length;
        continue;
      }
      
      z3GroupsByZ[baseZ] = {};
      for (const t of zTiles) {
        if (!t.filePath) continue;
        const z3_x = Math.floor(t.x / 8);
        const z3_y = Math.floor(t.y / 8);
        const key = `${baseZ-3}_${z3_x}_${z3_y}`;
        if (!z3GroupsByZ[baseZ][key]) z3GroupsByZ[baseZ][key] = { z: baseZ-3, x: z3_x, y: z3_y, children: [] };
        z3GroupsByZ[baseZ][key].children.push(t);
      }
      totalGroups += Object.keys(z3GroupsByZ[baseZ]).length;
    }

    for (const zStr of Object.keys(tilesByZ)) {
      const baseZ = parseInt(zStr, 10);
      const zTiles = tilesByZ[baseZ];

      if (baseZ < 2) {
        for (const t of zTiles) {
          if (!t || !t.filePath) {
            done++;
            if (onProgress) onProgress(done, totalGroups);
            continue;
          }
          try {
            allOutputTiles.push(await this._stitchBaseTile(t, sourceTileSize));
          } catch (error) {
            if (this._isFatalStitchError(error)) throw error;
            // Keep the old exact-placement fallback for an unavailable Canvas;
            // it is deliberately marked gutter-free so the host never stretches it.
            allOutputTiles.push(this._baseAsset(t, sourceTileSize));
          }
          done++;
          if (onProgress) onProgress(done, totalGroups);
        }
        continue;
      }

      const z3Groups = z3GroupsByZ[baseZ];
      const concurrency = (this.supportsWorker && this.workers.length > 1) ? this.workers.length : 1;
      const groupKeys = Object.keys(z3Groups);
      let nextIdx = 0;

      const processGroup = async (key) => {
        if (this._destroyed) {
          const cancelled = new Error('MegaTile stitcher was disposed.');
          cancelled.code = 'MEGATILE_CANCELLED';
          throw cancelled;
        }
        const z3Group = z3Groups[key];

        if (z3Group.children.length === 64) {
          // Pack into 8x8 blocks (100% full, zero empty cells)
          await this._stitchGroupOrFallback(z3Group, 8, sourceTileSize, allOutputTiles);
        } else {
          // Group by Z-2 (4x4 blocks -> 1024px)
          const z2Groups = {};
          for (const child of z3Group.children) {
            const z2_x = Math.floor(child.x / 4);
            const z2_y = Math.floor(child.y / 4);
            const z2Key = `${baseZ-2}_${z2_x}_${z2_y}`;
            if (!z2Groups[z2Key]) z2Groups[z2Key] = { z: baseZ-2, x: z2_x, y: z2_y, children: [] };
            z2Groups[z2Key].children.push(child);
          }

          for (const z2Key of Object.keys(z2Groups)) {
            const z2Group = z2Groups[z2Key];

            if (z2Group.children.length === 16) {
              // Pack into 4x4 blocks (100% full, zero empty cells)
              await this._stitchGroupOrFallback(z2Group, 4, sourceTileSize, allOutputTiles);
            } else {
              // Group by Z-1 (2x2 blocks -> 512px)
              const z1Groups = {};
              for (const child of z2Group.children) {
                const z1_x = Math.floor(child.x / 2);
                const z1_y = Math.floor(child.y / 2);
                const z1Key = `${baseZ-1}_${z1_x}_${z1_y}`;
                if (!z1Groups[z1Key]) z1Groups[z1Key] = { z: baseZ-1, x: z1_x, y: z1_y, children: [] };
                z1Groups[z1Key].children.push(child);
              }

              for (const z1Key of Object.keys(z1Groups)) {
                const z1Group = z1Groups[z1Key];
                if (z1Group.children.length === 4) {
                  // Pack into 2x2 blocks (100% full, zero empty cells)
                  await this._stitchGroupOrFallback(z1Group, 2, sourceTileSize, allOutputTiles);
                } else {
                  // Incomplete groups are stitched as 100% solid individual tiles with 1px extruded gutter
                  for (const t of z1Group.children) {
                    try {
                      allOutputTiles.push(await this._stitchBaseTile(t, sourceTileSize));
                    } catch (error) {
                      if (this._isFatalStitchError(error)) throw error;
                      allOutputTiles.push(this._baseAsset(t, sourceTileSize));
                    }
                  }
                }
              }
            }
          }
        }

        done++;
        if (onProgress) onProgress(done, totalGroups);
      };

      const runners = Array.from({ length: Math.min(concurrency, Math.max(1, groupKeys.length)) }, async () => {
        while (nextIdx < groupKeys.length) {
          const idx = nextIdx++;
          await processGroup(groupKeys[idx]);
        }
      });
      await Promise.all(runners);
    }

    allOutputTiles.sort((a, b) => ((a.z - b.z) || (a.y - b.y) || (a.x - b.x)));
    return allOutputTiles;
  }

  _stitchCanvas(children, startX, startY, size, sourceTileSize, outputPath) {
    let spec;
    try {
      spec = this.artifactStore.createSpec(children, startX, startY, size, sourceTileSize, outputPath);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.artifactStore.fingerprintChildren(spec, children).then(prepared =>
      this._scheduleStitch(children, startX, startY, size, sourceTileSize, outputPath, prepared)
    );
  }

  _scheduleStitch(children, startX, startY, size, sourceTileSize, outputPath, prepared) {
    const spec = prepared.spec;
    if (this._destroyed) {
      const cancelled = new Error('MegaTile stitcher was disposed before publication.');
      cancelled.code = 'MEGATILE_CANCELLED';
      return Promise.reject(cancelled);
    }
    const flightKey = `${outputPath}|${spec.cacheSignature}`;
    const active = MegaTileStitcher._singleFlights.get(flightKey);
    if (active && (!active.owner || !active.owner._destroyed)) {
      if (this.artifactStore.artifactKind !== 'preview-cache') {
        const conflict = new Error('Finalize MegaTile target is already being produced.');
        conflict.code = 'MEGATILE_FINALIZE_SINGLE_FLIGHT_CONFLICT';
        return Promise.reject(conflict);
      }
      const activePromise = active.promise || active;
      return activePromise.then(() => {
        if (this._destroyed) {
          const cancelled = new Error('MegaTile stitcher was disposed.');
          cancelled.code = 'MEGATILE_CANCELLED';
          throw cancelled;
        }
        const manifest = this.artifactStore.validateCache(spec);
        if (!manifest) {
          const error = new Error('Concurrent Preview MegaTile publication did not produce a valid artifact.');
          error.code = 'MEGATILE_SINGLE_FLIGHT_INVALID';
          throw error;
        }
        this._recordCoverage(spec, manifest, true);
        return outputPath;
      });
    }
    const flight = this._stitchCanvasOwned(
      children, startX, startY, size, sourceTileSize, outputPath, spec, prepared.loadedChildren
    );
    const flightEntry = { promise: flight, owner: this };
    MegaTileStitcher._singleFlights.set(flightKey, flightEntry);
    this._ownedFlights.add(flightKey);
    const release = () => {
      this._ownedFlights.delete(flightKey);
      if (MegaTileStitcher._singleFlights.get(flightKey) === flightEntry) {
        MegaTileStitcher._singleFlights.delete(flightKey);
      }
    };
    flight.then(release, release);
    return flight;
  }

  _stitchCanvasOwned(children, startX, startY, size, sourceTileSize, outputPath, spec, fingerprintedChildren) {
    return new Promise((resolve, reject) => {
      try {
        if (this._destroyed) {
          const cancelled = new Error('MegaTile stitcher was disposed before cache validation.');
          cancelled.code = 'MEGATILE_CANCELLED';
          throw cancelled;
        }
        const cachedManifest = this.artifactStore.validateCache(spec);
        if (cachedManifest) {
          this._recordCoverage(spec, cachedManifest, true);
          return resolve(outputPath);
        }
        this.artifactStore.assertFinalizeTargetAvailable(spec);
      } catch(error) {
        return reject(error);
      }

      // Worker Pool Route
      const workerSlot = this.supportsWorker ? this._selectWorkerSlot() : null;
      if (workerSlot && workerSlot.instance) {
        const jobId = ++this.jobCounter;
        workerSlot.activeJobs += 1;
        this.jobQueue.set(jobId, { resolve, reject, spec, slotId: workerSlot.slotId, workerIndex: workerSlot.index });
        
        // Child bytes were read and SHA-256 fingerprinted before the cache
        // decision. Reuse those exact bytes for the Worker to avoid a TOCTOU
        // gap and a second filesystem read.
        (async () => {
          try {
            const loadedChildren = [];
            const transferables = [];
            
            for (const loaded of fingerprintedChildren) {
              const child = loaded.child;
              const nodeBuffer = loaded.buffer;
              // Extract underlying ArrayBuffer from Node Buffer
              const arrayBuffer = nodeBuffer.buffer.slice(nodeBuffer.byteOffset, nodeBuffer.byteOffset + nodeBuffer.byteLength);
              
              loadedChildren.push({
                x: child.x,
                y: child.y,
                buffer: arrayBuffer
              });
              transferables.push(arrayBuffer);
            }
            
            workerSlot.instance.postMessage({
              id: jobId,
              children: loadedChildren,
              originalExpectedCount: spec.originalExpectedCount,
              expectedCells: spec.expectedCells,
              startX: startX,
              startY: startY,
              size: size,
              gutterPixels: spec.gutterPixels,
              sourceTileSize: sourceTileSize,
              outputPath: outputPath
            }, transferables);
            
          } catch (err) {
            console.error("[MegaTileStitcher] Error reading files for worker:", err);
            workerSlot.activeJobs = Math.max(0, workerSlot.activeJobs - 1);
            this.jobQueue.delete(jobId);
            reject(err);
          }
        })();
        
        return; // Exit here, let worker handle it
      }

      // Legacy Main Thread Fallback (for older CEP versions < CC 2020)
      const canvas = document.createElement('canvas');
      canvas.width = spec.width;
      canvas.height = spec.height;
      const ctx = canvas.getContext('2d');
      const promises = fingerprintedChildren.map(loaded => {
        const child = loaded.child;
        return new Promise((res) => {
          const img = new Image();
          img.onload = () => {
            res({ ok: true, img: img, x: (child.x - startX), y: (child.y - startY) });
          };
          img.onerror = () => res({ ok: false, x: (child.x - startX), y: (child.y - startY) });
          const mime = loaded.buffer[0] === 0x89 && loaded.buffer[1] === 0x50 ? 'image/png' : 'image/jpeg';
          img.src = `data:${mime};base64,${loaded.buffer.toString('base64')}`;
        });
      });
      
      Promise.all(promises).then((decodeResults) => {
        try {
          const decoded = decodeResults.filter(result => result && result.ok && result.img);
          const decodedCells = decoded.map(result => `${result.x},${result.y}`).sort();
          const report = {
            originalExpectedCount: spec.originalExpectedCount,
            decodedCount: decoded.length,
            decodedCells,
            coverageMask: decodedCells
          };
          this.artifactStore._assertReport(spec, report);

          // Pass 1: Underlay seal (dx - 1, dy - 1, sourceTileSize + 2, sourceTileSize + 2)
          for (const item of decoded) {
            const dx = (item.x * sourceTileSize) + spec.gutterPixels;
            const dy = (item.y * sourceTileSize) + spec.gutterPixels;
            ctx.drawImage(item.img, dx - 1, dy - 1, sourceTileSize + 2, sourceTileSize + 2);
          }
          // Pass 2: Exact 1:1 integer pixel placement
          for (const item of decoded) {
            const dx = (item.x * sourceTileSize) + spec.gutterPixels;
            const dy = (item.y * sourceTileSize) + spec.gutterPixels;
            ctx.drawImage(item.img, dx, dy, sourceTileSize, sourceTileSize);
          }

          this._extrudeCanvasGutter(ctx, size, spec.gutterPixels);
          const dataUrl = canvas.toDataURL('image/png');
          const base64Data = dataUrl.replace(/^data:image\/png;base64,/, "");
          canvas.width = 0;
          canvas.height = 0;
          this.artifactStore.publish(
            Buffer.from(base64Data, 'base64'), spec, report, () => this._destroyed
          ).then(publication => {
            this._recordCoverage(spec, publication.manifest, publication.cached);
            resolve(outputPath);
          }, reject);
        } catch (e) {
          try { canvas.width = 0; canvas.height = 0; } catch (_ce) { /* canvas dimension reset fallback */ }
          reject(e);
        }
      });
    });
  }

  _extrudeCanvasGutter(ctx, contentSize, gutterPixels) {
    if (!gutterPixels) return;
    if (!ctx || typeof ctx.getImageData !== 'function' || typeof ctx.putImageData !== 'function') {
      throw new Error('Canvas edge extrusion is unavailable.');
    }
    const edge = gutterPixels;
    const right = edge + contentSize - 1;
    const bottom = edge + contentSize - 1;
    const topRow = ctx.getImageData(edge, edge, contentSize, 1);
    const bottomRow = ctx.getImageData(edge, bottom, contentSize, 1);
    const leftColumn = ctx.getImageData(edge, edge, 1, contentSize);
    const rightColumn = ctx.getImageData(right, edge, 1, contentSize);
    const topLeft = ctx.getImageData(edge, edge, 1, 1);
    const topRight = ctx.getImageData(right, edge, 1, 1);
    const bottomLeft = ctx.getImageData(edge, bottom, 1, 1);
    const bottomRight = ctx.getImageData(right, bottom, 1, 1);
    for (let pixel = 0; pixel < edge; pixel++) {
      ctx.putImageData(topRow, edge, pixel);
      ctx.putImageData(bottomRow, edge, bottom + 1 + pixel);
      ctx.putImageData(leftColumn, pixel, edge);
      ctx.putImageData(rightColumn, right + 1 + pixel, edge);
      for (let corner = 0; corner < edge; corner++) {
        ctx.putImageData(topLeft, corner, pixel);
        ctx.putImageData(topRight, right + 1 + corner, pixel);
        ctx.putImageData(bottomLeft, corner, bottom + 1 + pixel);
        ctx.putImageData(bottomRight, right + 1 + corner, bottom + 1 + pixel);
      }
    }
  }
}

MegaTileStitcher._singleFlights = new Map();

if (typeof window !== 'undefined') {
  window.MegaTileStitcher = MegaTileStitcher;
}
