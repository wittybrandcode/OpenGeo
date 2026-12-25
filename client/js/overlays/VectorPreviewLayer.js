/**
 * Offline vector preview with progressive detail.
 *
 * 50m is loaded asynchronously as the overview. At zoom >= 4.2 the layer
 * reads a small spatial index and only the visible 10m chunks. The monolithic
 * 10m source is never read by the runtime render path.
 */
class VectorPreviewLayer {
  constructor(viewport, repository, options) {
    this.viewport = viewport;
    this.repository = repository;
    this.dataset = null;
    this.datasets = {};
    this.features = [];
    this.mapSize = 262144;
    this._bounds = new WeakMap();
    this._loadError = null;
    this._requestedDetail = '50m';
    this._index10m = null;
    this._pendingLoads = new Map();
    this._failedLoads = new Map();
    this._chunkLoadQueue = [];
    this._queuedChunkIds = new Set();
    this._activeChunkLoads = 0;
    this._chunkLoadConcurrency = 2;
    this._chunks = new Map();
    this._loadedChunkPoints = 0;
    this._chunkPointBudget = 400000;
    this._renderTick = 0;
    this._unload10mTimer = null;
    this._disposed = false;
    this.options = this._normalizeOptions(options);
  }

  _normalizeOptions(options) {
    const input = options || {};
    return {
      land: input.land !== false,
      borders: input.borders !== false,
      coastlines: input.coastlines !== false,
      labels: input.labels !== false
    };
  }

  setOptions(options) {
    this.options = this._normalizeOptions(options);
  }

  load(detail) {
    if (!this.repository) return false;
    const requestedDetail = detail === '10m' ? '10m' : '50m';
    this._requestedDetail = requestedDetail;
    this._requestOverview();
    if (requestedDetail === '10m') {
      if (this._unload10mTimer) clearTimeout(this._unload10mTimer);
      this._unload10mTimer = null;
      this._request10mIndex();
    } else {
      this._schedule10mUnload();
    }
    // Loading is progressive. Returning true means the bundled package is
    // available to load, not that every chunk is already in memory.
    return !!(this.repository.dataDir && this.repository.loadDatasetAsync);
  }

  _requestOverview() {
    const filename = 'world_vector_layers_50m.json';
    const lastFail = this._failedLoads ? this._failedLoads.get(filename) : 0;
    if (this.datasets['50m'] || this._pendingLoads.has(filename) || (lastFail && Date.now() - lastFail < 30000)) return;
    const request = this.repository.loadDatasetAsync(filename, { maxBytes: 5 * 1024 * 1024 }).then(dataset => {
      if (this._disposed) {
        if (dataset && this.repository.unloadDataset) this.repository.unloadDataset(filename);
        return;
      }
      if (!dataset) {
        this._loadError = 'Offline 50m vector overview is unavailable.';
        if (this._failedLoads) this._failedLoads.set(filename, Date.now());
        return;
      }
      if (this._failedLoads) this._failedLoads.delete(filename);
      this.datasets['50m'] = dataset;
      this.dataset = dataset;
      this.mapSize = Number(dataset.mapSize) || this.mapSize;
      this.features = this.repository.getDatasetLayer(dataset, 'land');
      this._emitRenderInvalidation();
    }, () => {
      if (this._failedLoads) this._failedLoads.set(filename, Date.now());
    });
    this._trackLoad(filename, request);
  }

  _request10mIndex() {
    const filename = 'vector-preview/10m/index.json';
    const lastFail = this._failedLoads ? this._failedLoads.get(filename) : 0;
    if (this._index10m || this._pendingLoads.has(filename) || (lastFail && Date.now() - lastFail < 30000)) return;
    const request = this.repository.loadDatasetAsync(filename, { maxBytes: 1024 * 1024 }).then(index => {
      if (this._disposed) {
        if (index && this.repository.unloadDataset) this.repository.unloadDataset(filename);
        return;
      }
      if (!index || !index.layers || !Array.isArray(index.layers.land)) {
        this._loadError = 'Offline 10m vector index is unavailable.';
        if (this._failedLoads) this._failedLoads.set(filename, Date.now());
        return;
      }
      if (this._failedLoads) this._failedLoads.delete(filename);
      this._index10m = index;
      this.mapSize = Number(index.mapSize) || this.mapSize;
      this._emitRenderInvalidation();
    }, () => {
      if (this._failedLoads) this._failedLoads.set(filename, Date.now());
    });
    this._trackLoad(filename, request);
  }

  _trackLoad(key, promise) {
    this._pendingLoads.set(key, promise);
    promise.then(() => this._pendingLoads.delete(key), () => this._pendingLoads.delete(key));
  }

  render(ctx) {
    const viewport = this.viewport;
    if (!ctx || !viewport) return;
    const detail = viewport.zoom >= 4.2 ? '10m' : '50m';
    this.load(detail);
    this._renderTick++;

    const scale = MercatorProjection.getWorldSize(viewport.zoom, viewport.tileSize) / this.mapSize;
    const center = MercatorProjection.latLngToWorldPoint(viewport.centerLat, viewport.centerLng, viewport.zoom, viewport.tileSize);
    const centerX = center.x / scale;
    const centerY = center.y / scale;
    const viewRect = ctx._opengeoViewRect || { minX: 0, minY: 0, maxX: viewport.width, maxY: viewport.height, width: viewport.width, height: viewport.height };
    const viewWindow = this._createViewWindow(centerX, centerY, scale, viewport, viewRect);
    const simplifyStep = detail === '10m'
      ? (viewport.zoom < 5 ? 5 : viewport.zoom < 6.5 ? 2 : 1)
      : (viewport.zoom < 3 ? 7 : viewport.zoom < 4.2 ? 3 : 1);
    const labels = [];

    // Build one protection set for the complete frame. Evicting per semantic
    // layer allowed land, borders and coastline chunks to evict one another.
    const protectedChunkIds = this._getVisibleChunkIds(detail, viewWindow);
    this._pruneChunkQueue(protectedChunkIds);
    const landFeatures = this._getRenderableFeatures(detail, 'land', viewWindow);
    const borderFeatures = this._getRenderableFeatures(detail, 'borders', viewWindow);
    const coastlineFeatures = this._getRenderableFeatures(detail, 'coastlines', viewWindow);
    this._evictChunks(protectedChunkIds);

    let isLightTheme = false;
    let accentStroke = 'rgba(16, 185, 129, 0.30)';
    try {
      const appRef = typeof window !== 'undefined' ? (window.app || window.openGeoApp) : null;
      const palSvc = appRef && (appRef.colorPaletteService || (appRef.systemContext && appRef.systemContext.palette));
      const activePal = palSvc && typeof palSvc.getActive === 'function' ? palSvc.getActive() : null;
      if (activePal && activePal.tone === 'light') isLightTheme = true;
      if (activePal && activePal.tokens && activePal.tokens.primary && !isLightTheme) {
        accentStroke = activePal.tokens.primary + '4d';
      }
    } catch (_ePal) {}

    ctx.save();
    ctx.fillStyle = isLightTheme ? '#e8ecef' : '#111416';
    ctx.fillRect(viewRect.minX, viewRect.minY, viewRect.maxX - viewRect.minX, viewRect.maxY - viewRect.minY);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (this.options.land) this._drawLayer(ctx, landFeatures, centerX, centerY, scale, simplifyStep, { fill: isLightTheme ? '#f6f7f5' : '#1d2327' }, viewWindow);
    if (this.options.borders) this._drawLayer(ctx, borderFeatures, centerX, centerY, scale, simplifyStep, { stroke: isLightTheme ? 'rgba(51, 65, 85, 0.42)' : 'rgba(148, 163, 174, 0.42)', width: 0.85 }, viewWindow);
    if (this.options.coastlines) this._drawLayer(ctx, coastlineFeatures, centerX, centerY, scale, simplifyStep, { stroke: isLightTheme ? 'rgba(15, 23, 42, 0.36)' : accentStroke, width: 0.85 }, viewWindow);

    if (this.options.labels) for (let featureIndex = 0; featureIndex < landFeatures.length; featureIndex++) {
      const feature = landFeatures[featureIndex];
      const bounds = this._getBounds(feature);
      if (!this._isVisible(bounds, viewWindow)) continue;
      if (viewport.zoom >= 3.6 && labels.length < 22) {
        const label = this._getLabel(feature, bounds, centerX, centerY, scale, viewport, viewRect);
        if (label) labels.push(label);
      }
    }

    this._drawLabels(ctx, labels);
    ctx.restore();
  }

  _getRenderableFeatures(detail, layerName, viewWindow) {
    const overview = this.datasets['50m'];
    if (detail !== '10m' || !this._index10m) {
      return overview ? this.repository.getDatasetLayer(overview, layerName) : [];
    }

    const entries = this._index10m.layers[layerName] || [];
    const features = [];
    let pendingVisibleChunks = 0;
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index];
      if (!this._isVisible(entry.bbox, viewWindow)) continue;
      const chunk = this._chunks.get(entry.id);
      if (chunk) {
        chunk.lastUsed = this._renderTick;
        for (let featureIndex = 0; featureIndex < chunk.features.length; featureIndex++) features.push(chunk.features[featureIndex]);
      } else {
        const lastFail = this._failedLoads ? this._failedLoads.get(entry.id) : 0;
        const inBackoff = !!(lastFail && Date.now() - lastFail < 30000);
        if (!inBackoff) {
          pendingVisibleChunks++;
          this._requestChunk(entry);
        }
      }
    }
    // Keep 50m overview visible while visible 10m chunks are actively loading,
    // without locking permanently to 50m if a single chunk failed and is in backoff.
    if (pendingVisibleChunks > 0 && overview) {
      return this.repository.getDatasetLayer(overview, layerName);
    }
    return features.length ? features : (overview ? this.repository.getDatasetLayer(overview, layerName) : []);
  }

  _getVisibleChunkIds(detail, viewWindow) {
    const visible = new Set();
    if (detail !== '10m' || !this._index10m) return visible;
    const layerNames = ['land', 'borders', 'coastlines'];
    for (let layerIndex = 0; layerIndex < layerNames.length; layerIndex++) {
      const entries = this._index10m.layers[layerNames[layerIndex]] || [];
      for (let entryIndex = 0; entryIndex < entries.length; entryIndex++) {
        if (this._isVisible(entries[entryIndex].bbox, viewWindow)) visible.add(entries[entryIndex].id);
      }
    }
    return visible;
  }

  _pruneChunkQueue(visibleIds) {
    if (!this._chunkLoadQueue.length) return;
    const retained = [];
    for (let index = 0; index < this._chunkLoadQueue.length; index++) {
      const entry = this._chunkLoadQueue[index];
      if (visibleIds.has(entry.id)) retained.push(entry);
      else this._queuedChunkIds.delete(entry.id);
    }
    this._chunkLoadQueue = retained;
  }

  _requestChunk(entry) {
    if (!entry || this._disposed || this._chunks.has(entry.id) || this._pendingLoads.has(entry.id) || this._queuedChunkIds.has(entry.id)) return;
    const lastFail = this._failedLoads ? this._failedLoads.get(entry.id) : 0;
    if (lastFail && Date.now() - lastFail < 30000) return;
    this._queuedChunkIds.add(entry.id);
    this._chunkLoadQueue.push(entry);
    this._drainChunkQueue();
  }

  _drainChunkQueue() {
    while (!this._disposed && this._activeChunkLoads < this._chunkLoadConcurrency && this._chunkLoadQueue.length) {
      const entry = this._chunkLoadQueue.shift();
      this._activeChunkLoads++;
      this._loadChunk(entry);
    }
  }

  _loadChunk(entry) {
    const maxBytes = Math.max(2 * 1024 * 1024, Number(entry.bytes) + 1024);
    const request = this.repository.loadDatasetAsync(entry.file, { maxBytes }).then(chunk => {
      if (this._disposed) {
        if (chunk && this.repository.unloadDataset) this.repository.unloadDataset(entry.file);
        return;
      }
      if (!chunk || chunk.layer !== entry.id.split('-')[0] || !Array.isArray(chunk.features)) {
        if (this._failedLoads) this._failedLoads.set(entry.id, Date.now());
        return;
      }
      if (this._failedLoads) this._failedLoads.delete(entry.id);
      this._chunks.set(entry.id, {
        file: entry.file,
        features: chunk.features,
        points: Number(entry.pointCount) || 0,
        sourceBytes: Number(entry.bytes) || 0,
        lastUsed: this._renderTick
      });
      this._loadedChunkPoints += Number(entry.pointCount) || 0;
      this._emitRenderInvalidation();
    }, () => {
      if (this._failedLoads) this._failedLoads.set(entry.id, Date.now());
    });
    this._trackLoad(entry.id, request);
    request.then(() => this._completeChunkLoad(entry.id), () => this._completeChunkLoad(entry.id));
  }

  _completeChunkLoad(id) {
    this._queuedChunkIds.delete(id);
    this._activeChunkLoads = Math.max(0, this._activeChunkLoads - 1);
    // Yield between JSON parses so a group of visible chunks cannot occupy a
    // single continuous CEP UI task.
    setTimeout(() => this._drainChunkQueue(), 0);
  }

  _schedule10mUnload() {
    if (this._unload10mTimer || this._chunks.size === 0) return;
    this._unload10mTimer = setTimeout(() => {
      this._unload10mTimer = null;
      if (this._requestedDetail === '10m') return;
      for (const chunk of this._chunks.values()) this.repository.unloadDataset(chunk.file);
      this._chunks.clear();
      this._loadedChunkPoints = 0;
      this._bounds = new WeakMap();
    }, 15000);
  }

  _evictChunks(protectedIds) {
    if (this._loadedChunkPoints <= this._chunkPointBudget) return;
    const candidates = Array.from(this._chunks.entries())
      .filter(entry => !protectedIds.has(entry[0]))
      .sort((first, second) => first[1].lastUsed - second[1].lastUsed);
    for (let index = 0; index < candidates.length && this._loadedChunkPoints > this._chunkPointBudget; index++) {
      const id = candidates[index][0];
      const chunk = candidates[index][1];
      this.repository.unloadDataset(chunk.file);
      this._chunks.delete(id);
      this._loadedChunkPoints -= chunk.points;
    }
  }

  _createViewWindow(centerX, centerY, scale, viewport, viewRect) {
    const halfW = viewport.width / 2;
    const halfH = viewport.height / 2;
    const minSx = viewRect ? viewRect.minX : 0;
    const maxSx = viewRect ? viewRect.maxX : viewport.width;
    const minSy = viewRect ? viewRect.minY : 0;
    const maxSy = viewRect ? viewRect.maxY : viewport.height;
    return {
      minX: centerX + (minSx - halfW) / scale,
      maxX: centerX + (maxSx - halfW) / scale,
      minY: centerY + (minSy - halfH) / scale,
      maxY: centerY + (maxSy - halfH) / scale
    };
  }

  _isVisible(bounds, viewWindow) {
    if (!bounds || !viewWindow) return false;
    const minX = Array.isArray(bounds) ? Number(bounds[0]) : Number(bounds.minX);
    const minY = Array.isArray(bounds) ? Number(bounds[1]) : Number(bounds.minY);
    const maxX = Array.isArray(bounds) ? Number(bounds[2]) : Number(bounds.maxX);
    const maxY = Array.isArray(bounds) ? Number(bounds[3]) : Number(bounds.maxY);
    if (![minX, minY, maxX, maxY].every(Number.isFinite)) return false;
    if (maxY < viewWindow.minY || minY > viewWindow.maxY) return false;
    for (let wrap = -1; wrap <= 1; wrap++) {
      const shift = wrap * this.mapSize;
      if (maxX + shift >= viewWindow.minX && minX + shift <= viewWindow.maxX) return true;
    }
    return false;
  }

  _drawLayer(ctx, features, centerX, centerY, scale, step, style, viewWindow) {
    if (!Array.isArray(features)) return;
    for (let featureIndex = 0; featureIndex < features.length; featureIndex++) {
      const feature = features[featureIndex];
      if (!this._isVisible(this._getBounds(feature), viewWindow)) continue;
      this._drawFeature(ctx, feature, centerX, centerY, scale, step, style);
    }
  }

  _drawFeature(ctx, feature, centerX, centerY, scale, step, style) {
    ctx.beginPath();
    let hasPath = false;
    const halfWorld = this.mapSize / 2;
    for (let ringIndex = 0; ringIndex < feature.rings.length; ringIndex++) {
      const ring = feature.rings[ringIndex];
      if (!ring || ring.length < 2) continue;
      let started = false;
      let prevRawX = null;
      let prevDx = 0;
      const projectNext = (point) => {
        let dx;
        if (prevRawX === null) {
          dx = point[0] - centerX;
          while (dx > halfWorld) dx -= this.mapSize;
          while (dx < -halfWorld) dx += this.mapSize;
        } else {
          let stepX = point[0] - prevRawX;
          while (stepX > halfWorld) stepX -= this.mapSize;
          while (stepX < -halfWorld) stepX += this.mapSize;
          dx = prevDx + stepX;
        }
        prevRawX = point[0];
        prevDx = dx;
        return {
          x: dx * scale + this.viewport.width / 2,
          y: (point[1] - centerY) * scale + this.viewport.height / 2
        };
      };
      for (let pointIndex = 0; pointIndex < ring.length; pointIndex += step) {
        const point = ring[pointIndex];
        if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
        const screen = projectNext(point);
        if (!started) {
          ctx.moveTo(screen.x, screen.y);
          started = true;
        } else {
          ctx.lineTo(screen.x, screen.y);
        }
        hasPath = true;
      }
      const last = ring[ring.length - 1];
      if (started && last && Number.isFinite(last[0]) && Number.isFinite(last[1])) {
        const screen = projectNext(last);
        ctx.lineTo(screen.x, screen.y);
      }
      if (started && feature.isClosed !== false) ctx.closePath();
    }
    if (!hasPath) return;
    if (style.fill && feature.isClosed !== false) {
      ctx.fillStyle = style.fill;
      ctx.fill('evenodd');
    }
    if (style.stroke) {
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = style.width || 0.7;
      ctx.stroke();
    }
  }

  _drawLabels(ctx, labels) {
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const rawBearing = Number(this.viewport && this.viewport.bearing) || 0;
    const bNorm = ((rawBearing % 360) + 360) % 360;
    const needsCounterRotate = Math.min(bNorm, 360 - bNorm) > 0.05 && typeof ctx.translate === 'function' && typeof ctx.rotate === 'function';
    const counterRotateRad = (rawBearing * Math.PI) / 180;
    for (let index = 0; index < labels.length; index++) {
      const label = labels[index];
      if (needsCounterRotate) {
        ctx.save();
        ctx.translate(label.x, label.y);
        ctx.rotate(counterRotateRad);
        ctx.fillStyle = 'rgba(8, 11, 13, 0.85)';
        ctx.fillText(label.name, 1, 1);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(label.name, 0, 0);
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(8, 11, 13, 0.85)';
        ctx.fillText(label.name, label.x + 1, label.y + 1);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(label.name, label.x, label.y);
      }
    }
  }

  _getLabel(feature, bounds, centerX, centerY, scale, viewport, viewRect) {
    const name = feature.name || feature.nameLong || feature.iso3;
    if (!name || !bounds) return null;
    const width = (bounds.maxX - bounds.minX) * scale;
    const height = (bounds.maxY - bounds.minY) * scale;
    if (width < 45 || height < 18) return null;
    const labelPoint = Array.isArray(feature.label) ? feature.label : [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2];
    const position = this._toScreen(labelPoint[0], labelPoint[1], centerX, centerY, scale);
    const minX = viewRect ? viewRect.minX : 0;
    const maxX = viewRect ? viewRect.maxX : viewport.width;
    const minY = viewRect ? viewRect.minY : 0;
    const maxY = viewRect ? viewRect.maxY : viewport.height;
    if (position.x < minX + 20 || position.x > maxX - 20 || position.y < minY + 14 || position.y > maxY - 14) return null;
    return { name, x: position.x, y: position.y };
  }

  _getBounds(feature) {
    if (!feature) return null;
    if (this._bounds.has(feature)) return this._bounds.get(feature);
    const raw = Array.isArray(feature.bbox) && feature.bbox.length >= 4
      ? { minX: Number(feature.bbox[0]), minY: Number(feature.bbox[1]), maxX: Number(feature.bbox[2]), maxY: Number(feature.bbox[3]) }
      : this.repository.computeMercatorRingsBBox(feature.rings || []);
    this._bounds.set(feature, raw);
    return raw;
  }

  _toScreen(worldX, worldY, centerX, centerY, scale) {
    let deltaX = worldX - centerX;
    if (deltaX > this.mapSize / 2) deltaX -= this.mapSize;
    if (deltaX < -this.mapSize / 2) deltaX += this.mapSize;
    return { x: deltaX * scale + this.viewport.width / 2, y: (worldY - centerY) * scale + this.viewport.height / 2 };
  }

  _emitRenderInvalidation() {
    if (typeof globalEventBus !== 'undefined') globalEventBus.emit('overlay:changed');
  }

  getMetrics() {
    const repository = this.repository && this.repository.getCacheStats ? this.repository.getCacheStats() : {};
    return {
      requestedDetail: this._requestedDetail,
      indexed10m: !!this._index10m,
      loadedChunks: this._chunks.size,
      loadedChunkPoints: this._loadedChunkPoints,
      chunkPointBudget: this._chunkPointBudget,
      pendingLoads: this._pendingLoads.size,
      queuedChunks: this._chunkLoadQueue.length,
      activeChunkLoads: this._activeChunkLoads,
      repository
    };
  }

  dispose() {
    this._disposed = true;
    if (this._unload10mTimer) clearTimeout(this._unload10mTimer);
    this._unload10mTimer = null;
    for (const chunk of this._chunks.values()) this.repository.unloadDataset(chunk.file);
    this._chunks.clear();
    this._chunkLoadQueue.length = 0;
    this._queuedChunkIds.clear();
    this._loadedChunkPoints = 0;
    this._bounds = new WeakMap();
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = VectorPreviewLayer;
}
if (typeof window !== 'undefined') {
  window.VectorPreviewLayer = VectorPreviewLayer;
}
