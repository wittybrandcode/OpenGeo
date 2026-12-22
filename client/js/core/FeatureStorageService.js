/** Feature Manager — Managed Storage, Sidecar Cache & Pruning Mixin (Ring 1: 07-feature-registry) */
(function () {
  'use strict';

  const FeatureStorageService = {
  _getActiveStorageDir() {
    if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.getActiveProjectPath === 'function') {
      const activeProj = StoragePathService.getActiveProjectPath();
      if (activeProj && typeof StoragePathService.getFeaturesDir === 'function') {
        return StoragePathService.getFeaturesDir(activeProj);
      }
    }
    return this.storageDir;
  },

  _getManagedStorageRoots() {
    const roots = [];
    const seen = new Set();
    const pushRoot = (dir) => {
      if (!dir || typeof dir !== 'string') return;
      const resolved = this.path.resolve(dir);
      const key = resolved.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      roots.push(resolved);
    };
    pushRoot(this._getActiveStorageDir());
    pushRoot(this.storageDir);
    if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.getAllFeatureStorageReadDirs === 'function') {
      for (const d of StoragePathService.getAllFeatureStorageReadDirs()) pushRoot(d);
    }
    return roots;
  },

  _getGeoJSONSourcePath(id, rootDir = null, docIdOverride = null) {
    const baseDir = rootDir || this._getActiveStorageDir();
    if (!baseDir) return null;
    const safeId = String(id).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 160);
    const docId = docIdOverride || (this.app && this.app.session && this.app.session.documentId) || 'document';
    const safeDocumentId = String(docId).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80);
    return this.path.join(baseDir, `${safeDocumentId}--${safeId}.geojson-source.json`);
  },

  _getGeoJSONSourceCacheKey(id, docIdOverride = null) {
    const cleanId = String(id || '').trim();
    const docId = docIdOverride || (this.app && this.app.session && this.app.session.documentId) || 'document';
    return `${String(docId)}::${cleanId}`;
  },

  _setGeoJSONSourceCache(cacheKey, record) {
    if (!this._geoJsonSourceCache || !cacheKey || !record) return;
    if (this._geoJsonSourceCache.has(cacheKey)) this._geoJsonSourceCache.delete(cacheKey);
    this._geoJsonSourceCache.set(cacheKey, record);
    while (this._geoJsonSourceCache.size > 10) {
      const oldestKey = this._geoJsonSourceCache.keys().next().value;
      if (oldestKey !== undefined) this._geoJsonSourceCache.delete(oldestKey);
      else break;
    }
  },

  async saveGeoJSONStudioSource(id, validation, fileInfo, studioState, options = {}) {
    const cleanId = String(id || '').trim();
    if (!cleanId || !validation || !Array.isArray(validation.features)) return false;
    const docIdOverride = options && options.documentId ? String(options.documentId) : null;
    const record = {
      featureId: cleanId,
      fileInfo: fileInfo ? { name: String(fileInfo.name || 'GeoJSON'), size: Number(fileInfo.size) || 0 } : { name: 'GeoJSON', size: 0 },
      studioState: studioState || null,
      validation
    };
    this._setGeoJSONSourceCache(this._getGeoJSONSourceCacheKey(cleanId, docIdOverride), record);
    const target = this._getGeoJSONSourcePath(cleanId, null, docIdOverride);
    if (!target || !this.fs || !this.fs.promises) return true;
    try {
      await this.fs.promises.mkdir(this.path.dirname(target), { recursive: true });
      await this.fs.promises.writeFile(target, JSON.stringify(record), 'utf8');
    } catch (err) {
      console.warn('[FeatureManager] Could not persist GeoJSON Studio source:', err.message);
    }
    return true;
  },

  async loadGeoJSONStudioSession(featureId) {
    const cleanId = String(featureId || '').trim();
    const item = this.registry ? this.registry.get(cleanId) : null;
    const cacheKey = this._getGeoJSONSourceCacheKey(cleanId);
    let cached = this._geoJsonSourceCache ? this._geoJsonSourceCache.get(cacheKey) : null;

    if (!cached && this.fs && this.fs.promises) {
      const roots = this._getManagedStorageRoots();
      for (let r = 0; r < roots.length && !cached; r++) {
        const rootDir = roots[r];
        const candidate = this._getGeoJSONSourcePath(cleanId, rootDir);
        if (!candidate) continue;
        try {
          const root = this.path.resolve(rootDir).toLowerCase() + this.path.sep;
          const resolved = this.path.resolve(candidate);
          if (resolved.toLowerCase().indexOf(root) !== 0) continue;
          const stats = await this.fs.promises.stat(resolved);
          if (stats.isFile() && stats.size <= 25 * 1024 * 1024) {
            const realRootPath = await this.fs.promises.realpath(rootDir);
            const realFilePath = await this.fs.promises.realpath(resolved);
            if (realFilePath.toLowerCase().indexOf(realRootPath.toLowerCase() + this.path.sep) === 0) {
              const parsed = JSON.parse(await this.fs.promises.readFile(realFilePath, 'utf8'));
              if (parsed && parsed.validation && Array.isArray(parsed.validation.features)) {
                cached = parsed;
                this._setGeoJSONSourceCache(cacheKey, cached);
              }
            }
          }
        } catch (_readErr) { /* missing or unreadable source tries next root cleanly */ }
      }
    }

    const payload = item && item.previewPayload ? item.previewPayload : null;
    const baseState = (cached && cached.studioState) || (payload && payload.studioState) || {};
    const mergedState = Object.assign({}, baseState);
    if (payload) {
      if (typeof payload.showLabel === 'boolean') mergedState.createLabels = payload.showLabel;
      if (typeof payload.standUpright === 'boolean') mergedState.standUpright = payload.standUpright;
    }

    const fileInfo = (cached && cached.fileInfo) ||
      (mergedState && mergedState.fileInfo) ||
      { name: (payload && payload.sourceName) || (item && item.name) || 'GeoJSON', size: 0 };

    return {
      featureId: cleanId,
      item: item || null,
      validation: (cached && cached.validation) || null,
      fileInfo,
      studioState: mergedState,
      missingSource: !(cached && cached.validation)
    };
  },

  async _persistPayload(id, payload) {
    const activeDir = this._getActiveStorageDir();
    if (!activeDir) return null;
    this._validatePreviewPayload(payload);
    const target = this._getPayloadPath(id, activeDir);
    await this.fs.promises.mkdir(this.path.dirname(target), { recursive: true });
    await this.fs.promises.writeFile(target, JSON.stringify(payload), 'utf8');
    return target;
  },

  async _readManagedPayload(filePath, expectedId) {
    const roots = this._getManagedStorageRoots();
    if (!roots.length || !filePath) throw new Error('Managed preview storage is unavailable.');
    const resolved = this.path.resolve(String(filePath));
    let matchedRoot = null;
    for (let i = 0; i < roots.length; i++) {
      const rootPrefix = roots[i].toLowerCase() + this.path.sep;
      if (resolved.toLowerCase().indexOf(rootPrefix) === 0) {
        matchedRoot = roots[i];
        break;
      }
    }
    if (!matchedRoot) throw new Error('Preview source path is outside OpenGeo managed storage.');
    const stats = await this.fs.promises.stat(resolved);
    if (!stats.isFile() || stats.size > 25 * 1024 * 1024) throw new Error('Preview source is invalid or exceeds 25 MB.');
    const realRootPath = await this.fs.promises.realpath(matchedRoot);
    const realFilePath = await this.fs.promises.realpath(resolved);
    const realRoot = realRootPath.toLowerCase() + this.path.sep;
    if (realFilePath.toLowerCase().indexOf(realRoot) !== 0) throw new Error('Preview source resolves outside OpenGeo managed storage.');
    const payload = JSON.parse(await this.fs.promises.readFile(realFilePath, 'utf8'));
    this._validatePreviewPayload(payload);
    const payloadId = String(payload.featureId || payload.featureSignature || '');
    if (expectedId && payloadId !== String(expectedId)) throw new Error('Preview source identity does not match its registry descriptor.');
    return payload;
  },

  _getPayloadPath(id, rootDir = null) {
    const baseDir = rootDir || this._getActiveStorageDir();
    if (!baseDir) return null;
    const safeId = String(id).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 160);
    const docId = (this.app && this.app.session && this.app.session.documentId) || 'document';
    const safeDocumentId = String(docId).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80);
    return this.path.join(baseDir, `${safeDocumentId}--${safeId}.json`);
  },

  async pruneStorage(options = {}) {
    const targetDir = options.dir || this._fallbackStorageDir || this.storageDir;
    if (!targetDir || !this.fs || !this.fs.promises) return { removed: 0, freedBytes: 0 };
    const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : 250 * 1024 * 1024;
    const maxAgeMs = (Number(options.maxAgeDays) > 0 ? Number(options.maxAgeDays) : 30) * 24 * 60 * 60 * 1000;
    const cutoff = Date.now() - maxAgeMs;
    const activeIds = new Set(
      (this.registry && typeof this.registry.list === 'function' ? this.registry.list() : [])
        .map(it => String((it && it.id) || '').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 160))
        .filter(Boolean)
    );
    let names;
    try {
      names = await this.fs.promises.readdir(targetDir);
    } catch (_err) {
      return { removed: 0, freedBytes: 0 };
    }
    const entries = [];
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      if (!/\.json$/i.test(name)) continue;
      let isActive = false;
      for (const activeId of activeIds) {
        if (name.indexOf(`--${activeId}.`) !== -1) { isActive = true; break; }
      }
      if (isActive) continue;
      const fullPath = this.path.join(targetDir, name);
      try {
        const st = await this.fs.promises.stat(fullPath);
        if (st.isFile()) entries.push({ fullPath, size: st.size || 0, mtimeMs: st.mtimeMs || 0 });
      } catch (_stErr) {}
    }
    entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let totalBytes = entries.reduce((sum, e) => sum + e.size, 0);
    let removed = 0;
    let freedBytes = 0;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.mtimeMs >= cutoff && totalBytes <= maxBytes) break;
      try {
        await this.fs.promises.unlink(entry.fullPath);
        removed++;
        freedBytes += entry.size;
        totalBytes -= entry.size;
      } catch (_unlinkErr) {}
    }
    return { removed, freedBytes };
  },

  _validatePreviewPayload(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Preview payload must be an object.');
    const id = String(payload.featureId || payload.featureSignature || '');
    if (!id || !/^[A-Za-z0-9._-]{1,160}$/.test(id)) throw new Error('Preview payload identity is invalid.');
    if (!Array.isArray(payload.layers) || !payload.layers.length || payload.layers.length > 20) throw new Error('Preview payload layers are invalid.');
    let featureCount = 0;
    let pointCount = 0;
    for (let layerIndex = 0; layerIndex < payload.layers.length; layerIndex++) {
      const features = payload.layers[layerIndex] && payload.layers[layerIndex].features;
      if (!Array.isArray(features)) throw new Error('Preview payload features are invalid.');
      featureCount += features.length;
      if (featureCount > 500) throw new Error('Preview payload exceeds 500 features.');
      for (let featureIndex = 0; featureIndex < features.length; featureIndex++) {
        const rings = features[featureIndex] && features[featureIndex].rings;
        if (!Array.isArray(rings) || !rings.length) throw new Error('Preview payload rings are invalid.');
        for (let ringIndex = 0; ringIndex < rings.length; ringIndex++) {
          const ring = rings[ringIndex];
          if (!Array.isArray(ring) || ring.length < 2) throw new Error('Preview payload contains a short ring.');
          pointCount += ring.length;
          if (pointCount > 100000) throw new Error('Preview payload exceeds 100,000 points.');
          for (let pointIndex = 0; pointIndex < ring.length; pointIndex++) {
            const point = ring[pointIndex];
            if (!Array.isArray(point) || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
              throw new Error('Preview payload contains invalid coordinates.');
            }
          }
        }
      }
    }
    if (payload.labels !== undefined && (!Array.isArray(payload.labels) || payload.labels.length > 500)) throw new Error('Preview payload labels are invalid.');
    return true;
  }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FeatureStorageService };
  }
  if (typeof window !== 'undefined') {
    window.FeatureStorageService = FeatureStorageService;
  }
})();
