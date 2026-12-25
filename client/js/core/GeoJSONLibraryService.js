/**
 * OpenGeo — GeoJSONLibraryService (Ring 2: 09-geojson-studio)
 *
 * Persistent cross-project local library for reusable GeoJSON datasets.
 * Stores files gzip-compressed (<id>.geojson.gz) alongside a lightweight
 * index.json with sha256 deduplication, atomic temp-rename writes, favorites,
 * rename, and strict path-traversal guards. Uses only allowlisted Node modules
 * (fs, path, crypto, zlib).
 */
(function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const INDEX_FILE = 'index.json';
  const MAX_RAW_BYTES = 25 * 1024 * 1024;
  const MAX_ID_LEN = 80;
  const MAX_NAME_LEN = 120;

  function loadNodeModule(name) {
    try {
      return typeof require === 'function' ? require(name) : null;
    } catch (_e) {
      return null;
    }
  }

  function sanitizeName(raw, fallback = 'Saved GeoJSON') {
    const cleaned = String(raw || '')
      .replace(/\.(geojson|json)(\.gz)?$/i, '')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, MAX_NAME_LEN);
    return cleaned || fallback;
  }

  function summarizeGeometry(geojson) {
    const features = geojson.type === 'FeatureCollection'
      ? (Array.isArray(geojson.features) ? geojson.features : [])
      : (geojson.type === 'Feature' ? [geojson] : [{ type: 'Feature', geometry: geojson }]);
    let hasPoly = false;
    let hasLine = false;
    let hasPoint = false;
    for (let i = 0; i < features.length; i++) {
      const g = features[i] && features[i].geometry;
      const t = g && g.type;
      if (t === 'Polygon' || t === 'MultiPolygon') hasPoly = true;
      else if (t === 'LineString' || t === 'MultiLineString') hasLine = true;
      else if (t === 'Point' || t === 'MultiPoint') hasPoint = true;
    }
    const kinds = (hasPoly ? 1 : 0) + (hasLine ? 1 : 0) + (hasPoint ? 1 : 0);
    let geometrySummary = 'Unknown';
    if (kinds > 1) geometrySummary = 'Mixed';
    else if (hasPoly) geometrySummary = 'Polygons';
    else if (hasLine) geometrySummary = 'Lines';
    else if (hasPoint) geometrySummary = 'Points';
    return { featureCount: features.length, geometrySummary };
  }

  class GeoJSONLibraryService {
    constructor(options = {}) {
      this.fs = options.fs || loadNodeModule('fs');
      this.path = options.path || loadNodeModule('path');
      this.crypto = options.crypto || loadNodeModule('crypto');
      this.zlib = options.zlib || loadNodeModule('zlib');
      this._libraryDir = options.libraryDir || (
        typeof StoragePathService !== 'undefined' && typeof StoragePathService.getGeoJSONLibraryDir === 'function'
          ? StoragePathService.getGeoJSONLibraryDir()
          : ''
      );
      this._indexCache = null;
    }

    getLibraryDir() {
      return this._libraryDir || '';
    }

    isAvailable() {
      return Boolean(this.fs && this.fs.promises && this.path && this.crypto && this.zlib && this._libraryDir);
    }

    _safeResolveFile(fileName) {
      if (!this.path || !this._libraryDir || !fileName || typeof fileName !== 'string') return null;
      if (fileName.indexOf('..') !== -1 || fileName.indexOf('/') !== -1 || fileName.indexOf('\\') !== -1) {
        return null;
      }
      const root = this.path.resolve(this._libraryDir);
      const target = this.path.resolve(root, fileName);
      const prefix = root.toLowerCase() + this.path.sep;
      return target.toLowerCase().indexOf(prefix) === 0 ? target : null;
    }

    _fileNameForId(id) {
      const cleanId = String(id || '').trim();
      if (!cleanId || cleanId.length > MAX_ID_LEN || !/^[A-Za-z0-9._-]+$/.test(cleanId)) return null;
      return `${cleanId}.geojson.gz`;
    }

    async _ensureDir() {
      if (!this.isAvailable()) throw new Error('Local GeoJSON Library storage is unavailable.');
      await this.fs.promises.mkdir(this._libraryDir, { recursive: true });
    }

    async _writeAtomic(targetPath, data) {
      await this._ensureDir();
      const suffix = `${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
      const tmpPath = `${targetPath}.${suffix}`;
      try {
        await this.fs.promises.writeFile(tmpPath, data);
        await this.fs.promises.rename(tmpPath, targetPath);
      } catch (err) {
        try { await this.fs.promises.unlink(tmpPath); } catch (_ignore) {}
        throw err;
      }
    }

    _sortEntries(entries) {
      return entries.slice().sort((a, b) => {
        const favDiff = (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0);
        if (favDiff !== 0) return favDiff;
        const bt = Number(b.lastUsedAt || b.savedAt) || 0;
        const at = Number(a.lastUsedAt || a.savedAt) || 0;
        return bt - at;
      });
    }

    async _readIndex() {
      if (!this.isAvailable()) return [];
      const indexPath = this._safeResolveFile(INDEX_FILE);
      if (!indexPath) return [];
      try {
        const raw = await this.fs.promises.readFile(indexPath, 'utf8');
        const parsed = JSON.parse(raw);
        const list = (parsed && Array.isArray(parsed.entries)) ? parsed.entries : [];
        this._indexCache = this._sortEntries(list);
        return this._indexCache;
      } catch (err) {
        if (err && err.code !== 'ENOENT') {
          try {
            const bakPath = `${indexPath}.corrupt.${Date.now().toString(36)}`;
            await this.fs.promises.rename(indexPath, bakPath);
          } catch (_bakErr) {}
        }
        this._indexCache = [];
        return [];
      }
    }

    async _writeIndex(entries) {
      const indexPath = this._safeResolveFile(INDEX_FILE);
      if (!indexPath) throw new Error('Invalid library index path.');
      const sorted = this._sortEntries(entries);
      const payload = {
        schemaVersion: SCHEMA_VERSION,
        updatedAt: Date.now(),
        entries: sorted
      };
      await this._writeAtomic(indexPath, JSON.stringify(payload, null, 2));
      this._indexCache = sorted;
      return sorted;
    }

    computeHash(geojsonOrString) {
      if (!this.crypto) return '';
      const rawStr = typeof geojsonOrString === 'string'
        ? geojsonOrString
        : JSON.stringify(geojsonOrString);
      return this.crypto.createHash('sha256').update(rawStr, 'utf8').digest('hex');
    }

    _gzipAsync(buf) {
      return new Promise((resolve, reject) => {
        this.zlib.gzip(buf, { level: 6 }, (err, out) => (err ? reject(err) : resolve(out)));
      });
    }

    _gunzipAsync(buf) {
      return new Promise((resolve, reject) => {
        this.zlib.gunzip(buf, { maxOutputLength: MAX_RAW_BYTES }, (err, out) => (err ? reject(err) : resolve(out)));
      });
    }

    async listEntries() {
      const list = await this._readIndex();
      return list.slice();
    }

    async findByHash(sha256) {
      if (!sha256) return null;
      const list = this._indexCache || await this._readIndex();
      return list.find((e) => e && e.sha256 === sha256) || null;
    }

    async saveEntry(geojsonObj, meta = {}) {
      if (!this.isAvailable()) throw new Error('Local GeoJSON Library storage is unavailable.');
      if (!geojsonObj || typeof geojsonObj !== 'object') {
        throw new Error('GeoJSON payload must be an object.');
      }
      const rawStr = JSON.stringify(geojsonObj);
      const rawBuf = Buffer.from(rawStr, 'utf8');
      if (rawBuf.length > MAX_RAW_BYTES) {
        throw new Error('GeoJSON exceeds the 25 MB local library limit.');
      }

      const sha256 = this.computeHash(rawStr);
      const entries = await this._readIndex();
      const now = Date.now();
      const existing = entries.find((e) => e && e.sha256 === sha256);
      if (existing) {
        const existingPath = this._safeResolveFile(this._fileNameForId(existing.id));
        let fileExists = false;
        if (existingPath) {
          try { await this.fs.promises.access(existingPath); fileExists = true; } catch (_accErr) { fileExists = false; }
        }
        if (fileExists) {
          existing.lastUsedAt = now;
          if (meta && meta.explicitName) {
            existing.name = sanitizeName(meta.explicitName, existing.name);
          }
          await this._writeIndex(entries);
          return { entry: Object.assign({}, existing), deduplicated: true };
        }
        const deadIdx = entries.indexOf(existing);
        if (deadIdx >= 0) entries.splice(deadIdx, 1);
      }

      const rand = this.crypto.randomBytes(3).toString('hex');
      const id = `gj_${now.toString(36)}_${rand}`;
      const fileName = this._fileNameForId(id);
      const dataPath = this._safeResolveFile(fileName);
      if (!dataPath) throw new Error('Could not resolve safe library file path.');

      const gzBuf = await this._gzipAsync(rawBuf);
      await this._writeAtomic(dataPath, gzBuf);

      const summary = summarizeGeometry(geojsonObj);
      const originalFileName = String((meta && meta.originalFileName) || 'dataset.geojson').slice(0, 160);
      const entry = {
        id,
        name: sanitizeName((meta && (meta.explicitName || meta.name)) || originalFileName, 'Saved GeoJSON'),
        originalFileName,
        featureCount: summary.featureCount,
        geometrySummary: summary.geometrySummary,
        rawBytes: rawBuf.length,
        compressedBytes: gzBuf.length,
        sha256,
        favorite: Boolean(meta && meta.favorite),
        isSubset: Boolean(meta && meta.isSubset),
        savedAt: now,
        lastUsedAt: now
      };
      entries.push(entry);
      await this._writeIndex(entries);
      return { entry: Object.assign({}, entry), deduplicated: false };
    }

    async loadEntry(id) {
      if (!this.isAvailable()) throw new Error('Local GeoJSON Library storage is unavailable.');
      const fileName = this._fileNameForId(id);
      const dataPath = this._safeResolveFile(fileName);
      if (!dataPath) throw new Error('Invalid library entry ID.');

      const entries = await this._readIndex();
      const entry = entries.find((e) => e && e.id === id);
      if (!entry) throw new Error('Library entry not found.');

      const rootReal = await this.fs.promises.realpath(this._libraryDir);
      const fileReal = await this.fs.promises.realpath(dataPath);
      if (fileReal.toLowerCase().indexOf(rootReal.toLowerCase() + this.path.sep) !== 0) {
        throw new Error('Library file path rejected by security check.');
      }

      const gzBuf = await this.fs.promises.readFile(fileReal);
      const rawBuf = await this._gunzipAsync(gzBuf);
      if (rawBuf.length > MAX_RAW_BYTES) {
        throw new Error('Decompressed GeoJSON exceeds safety limit.');
      }
      const data = JSON.parse(rawBuf.toString('utf8'));
      entry.lastUsedAt = Date.now();
      await this._writeIndex(entries);
      return { entry: Object.assign({}, entry), data, rawBytes: rawBuf.length };
    }

    async renameEntry(id, newName) {
      const entries = await this._readIndex();
      const entry = entries.find((e) => e && e.id === id);
      if (!entry) throw new Error('Library entry not found.');
      entry.name = sanitizeName(newName, entry.name);
      await this._writeIndex(entries);
      return Object.assign({}, entry);
    }

    async toggleFavorite(id) {
      const entries = await this._readIndex();
      const entry = entries.find((e) => e && e.id === id);
      if (!entry) throw new Error('Library entry not found.');
      entry.favorite = !entry.favorite;
      await this._writeIndex(entries);
      return Object.assign({}, entry);
    }

    async deleteEntry(id) {
      const fileName = this._fileNameForId(id);
      const dataPath = this._safeResolveFile(fileName);
      if (!dataPath) throw new Error('Invalid library entry ID.');
      const entries = await this._readIndex();
      const idx = entries.findIndex((e) => e && e.id === id);
      if (idx === -1) return false;
      entries.splice(idx, 1);
      try {
        await this.fs.promises.unlink(dataPath);
      } catch (err) {
        if (!err || err.code !== 'ENOENT') throw err;
      }
      await this._writeIndex(entries);
      return true;
    }

    async getStats() {
      const entries = await this._readIndex();
      let totalRawBytes = 0;
      let totalCompressedBytes = 0;
      for (let i = 0; i < entries.length; i++) {
        totalRawBytes += Number(entries[i].rawBytes) || 0;
        totalCompressedBytes += Number(entries[i].compressedBytes) || 0;
      }
      return {
        count: entries.length,
        totalRawBytes,
        totalCompressedBytes,
        dir: this.getLibraryDir()
      };
    }
  }

  GeoJSONLibraryService.MAX_RAW_BYTES = MAX_RAW_BYTES;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = GeoJSONLibraryService;
  }
  if (typeof window !== 'undefined') {
    window.GeoJSONLibraryService = GeoJSONLibraryService;
  }
})();

