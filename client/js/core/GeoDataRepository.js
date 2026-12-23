/**
 * OpenGeo — GeoDataRepository (Façade)
 *
 * Provides high-level vector dataset queries, spatial index lookups,
 * and Arabic text normalization.
 * Delegates low-level file I/O to ChunkedFileReader and in-memory caching
 * to GeometryMemoryCache while preserving all public interfaces.
 */

class GeoDataRepository {
  constructor() {
    try {
      this.fs = typeof require !== 'undefined' ? require('fs') : null;
      this.path = typeof require !== 'undefined' ? require('path') : null;
    } catch (e) {
      this.fs = null;
      this.path = null;
    }

    this._memCache = typeof GeometryMemoryCache !== 'undefined' ? new GeometryMemoryCache() : null;
    this.cache = this._memCache ? this._memCache.cache : new Map();
    this.cacheMeta = this._memCache ? this._memCache.cacheMeta : new Map();
    this.pendingLoads = this._memCache ? this._memCache.pendingLoads : new Map();
    this.dataDir = this._getDataDir();
  }

  _getDataDir() {
    if (typeof ChunkedFileReader !== 'undefined' && ChunkedFileReader.resolveDataDir) {
      return ChunkedFileReader.resolveDataDir(this.path);
    }
    if (!this.path) return null;
    try {
      const cs = typeof CSInterface !== 'undefined' ? new CSInterface() : (typeof window !== 'undefined' && window.CSInterface ? new window.CSInterface() : null);
      if (cs && typeof window !== 'undefined' && window.SystemPath) {
        const extUri = cs.getSystemPath(window.SystemPath.EXTENSION);
        let extPath = String(extUri || '').replace(/^file:\/\//i, '');
        extPath = decodeURIComponent(extPath);
        if (/^\/[A-Za-z]:/.test(extPath)) {
          extPath = extPath.slice(1);
        }
        return this.path.join(extPath, 'client', 'assets', 'data').replace(/\\/g, '/');
      }
    } catch(e) {
      /* CSInterface path resolution fallback */
    }
    try {
      return this.path.resolve(__dirname, '../../assets/data').replace(/\\/g, '/');
    } catch (ex) {
      return null;
    }
  }

  _resolveDataFile(filename) {
    if (typeof ChunkedFileReader !== 'undefined' && ChunkedFileReader.resolveDataFile) {
      return ChunkedFileReader.resolveDataFile(filename, this.path, this.dataDir);
    }
    if (!filename || !this.path || !this.dataDir) return null;
    const root = this.path.resolve(this.dataDir);
    const candidate = this.path.resolve(root, filename);
    const normalizedRoot = (root + this.path.sep).toLowerCase();
    const normalizedCandidate = candidate.toLowerCase();
    return normalizedCandidate.indexOf(normalizedRoot) === 0 ? candidate : null;
  }

  /**
   * Loads a GeoJSON dataset into memory (cached).
   */
  loadDataset(filename) {
    if (!filename || !this.fs || !this.path || !this.dataDir) return null;
    if (this.cache.has(filename)) {
      return this.cache.get(filename);
    }

    const fullPath = this._resolveDataFile(filename);
    if (!fullPath) {
      console.error(`[GeoDataRepository] Rejected unsafe dataset path: ${filename}`);
      return null;
    }

    if (typeof ChunkedFileReader !== 'undefined' && ChunkedFileReader.readJsonSync) {
      const res = ChunkedFileReader.readJsonSync(fullPath, this.fs);
      if (res && res.data) {
        this.cache.set(filename, res.data);
        this.cacheMeta.set(filename, { bytes: res.bytes, loadedAt: Date.now(), lastAccess: Date.now() });
        return res.data;
      }
      return null;
    }

    if (!this.fs.existsSync(fullPath)) {
      console.error(`[GeoDataRepository] Dataset not found: ${fullPath}`);
      return null;
    }

    try {
      const dataStr = this.fs.readFileSync(fullPath, 'utf8');
      const data = JSON.parse(dataStr);
      this.cache.set(filename, data);
      this.cacheMeta.set(filename, { bytes: dataStr.length, loadedAt: Date.now(), lastAccess: Date.now() });
      return data;
    } catch (e) {
      console.error(`[GeoDataRepository] Failed to parse ${filename}:`, e);
      return null;
    }
  }

  /**
   * Non-blocking filesystem read for preview datasets. Parsing is kept below
   * the frame budget by feeding this method indexed chunks instead of the
   * former monolithic 10m document.
   */
  loadDatasetAsync(filename, options = {}) {
    if (!filename || !this.fs || !this.path || !this.dataDir) return Promise.resolve(null);
    if (this.cache.has(filename)) {
      const metadata = this.cacheMeta.get(filename);
      if (metadata) metadata.lastAccess = Date.now();
      return Promise.resolve(this.cache.get(filename));
    }
    if (this.pendingLoads.has(filename)) return this.pendingLoads.get(filename);

    const fullPath = this._resolveDataFile(filename);
    if (!fullPath) return Promise.resolve(null);
    const maxBytes = Number(options.maxBytes) || 4 * 1024 * 1024;

    const readPromise = (typeof ChunkedFileReader !== 'undefined' && ChunkedFileReader.readJsonAsync)
      ? ChunkedFileReader.readJsonAsync(fullPath, this.fs, maxBytes).then(res => {
          if (res && res.data) {
            this.cache.set(filename, res.data);
            this.cacheMeta.set(filename, { bytes: res.bytes, loadedAt: Date.now(), lastAccess: Date.now() });
            return res.data;
          }
          return null;
        })
      : new Promise(resolve => {
          this.fs.stat(fullPath, (statError, stats) => {
            if (statError || !stats || !stats.isFile() || stats.size > maxBytes) {
              if (stats && stats.size > maxBytes) console.warn(`[GeoDataRepository] Dataset chunk exceeds ${maxBytes} bytes: ${filename}`);
              resolve(null);
              return;
            }
            this.fs.readFile(fullPath, 'utf8', (readError, dataStr) => {
              if (readError) {
                console.error(`[GeoDataRepository] Failed to read ${filename}:`, readError);
                resolve(null);
                return;
              }
              try {
                const data = JSON.parse(dataStr);
                this.cache.set(filename, data);
                this.cacheMeta.set(filename, { bytes: stats.size, loadedAt: Date.now(), lastAccess: Date.now() });
                resolve(data);
              } catch (parseError) {
                console.error(`[GeoDataRepository] Failed to parse ${filename}:`, parseError);
                resolve(null);
              }
            });
          });
        });

    const trackedPromise = readPromise.then(value => {
      this.pendingLoads.delete(filename);
      return value;
    }, error => {
      this.pendingLoads.delete(filename);
      throw error;
    });

    this.pendingLoads.set(filename, trackedPromise);
    return trackedPromise;
  }

  unloadDataset(filename) {
    if (!filename) return false;
    if (filename === 'vectors/country-outlines-10m.json') {
      this._outlineByIdMap = null;
      this._outlineByIdSource = null;
    }
    this.cacheMeta.delete(filename);
    return this.cache.delete(filename);
  }

  getCacheStats() {
    let bytes = 0;
    for (const metadata of this.cacheMeta.values()) bytes += Number(metadata.bytes) || 0;
    return { entries: this.cache.size, pending: this.pendingLoads.size, sourceBytes: bytes };
  }

  /**
   * Returns one semantic layer from a v2 vector package. Older datasets keep
   * their single `features` collection so existing callers remain compatible.
   */
  getDatasetLayer(dataset, layerName) {
    if (!dataset) return [];
    if (dataset.layers) {
      if (layerName && dataset.layers[layerName] && Array.isArray(dataset.layers[layerName].features)) return dataset.layers[layerName].features;
      return [];
    }
    if (layerName && layerName !== 'land') return [];
    return Array.isArray(dataset.features) ? dataset.features : [];
  }

  /**
   * Resolves the exact local 10m land perimeter of one country. This is the
   * exterior of its land polygon: international borders plus its coastline.
   * It deliberately excludes holes, EEZ, and every maritime-political line.
   */
  getCountryOutline(countryCode) {
    const code = String(countryCode || '').trim().toUpperCase();
    if (!code) return null;
    const index = this.loadDataset('vectors/country-index-10m.json');
    const outlines = this.loadDataset('vectors/country-outlines-10m.json');
    if (!index || !index.countries || !outlines || !Array.isArray(outlines.features)) return null;
    const iso3 = index.countries[code] ? code : (index.iso2ToIso3 && index.iso2ToIso3[code]);
    const country = iso3 && index.countries[iso3];
    if (!country) return null;
    if (this._outlineByIdSource !== outlines || !this._outlineByIdMap) {
      const map = Object.create(null);
      for (let featureIndex = 0; featureIndex < outlines.features.length; featureIndex++) {
        const feature = outlines.features[featureIndex];
        if (feature && feature.id) map[feature.id] = feature;
      }
      this._outlineByIdSource = outlines;
      this._outlineByIdMap = map;
    }
    const byId = this._outlineByIdMap;
    const features = [];
    const ids = Array.isArray(country.outlineIds) ? country.outlineIds : [];
    for (let idIndex = 0; idIndex < ids.length; idIndex++) {
      const feature = byId[ids[idIndex]];
      if (feature && feature.type === 'CountryLandOutline' && feature.isClosed === true) features.push(feature);
    }
    return { country: country, features: features };
  }

  /**
   * Resolves the Studio 10m high-resolution perimeter of one country asynchronously.
   * Reads from the segmented per-country dataset without blocking the UI.
   *
   * @param {string} countryCode ISO3 or ISO2 code
   * @returns {Promise<{ country: Object, features: Array, provenance: Object } | null>}
   */
  async resolveStudioCountryOutlineAsync(countryCode) {
    const code = String(countryCode || '').trim().toUpperCase();
    if (!code) return null;

    const index = await this.loadDatasetAsync('vectors/country-outlines-studio10m-index.json', { maxBytes: 1024 * 1024 });
    if (!index || !index.countries) {
      console.warn('[GeoDataRepository] Studio 10m index unavailable');
      return null;
    }

    let targetIso3 = null;
    if (index.countries[code]) {
      targetIso3 = code;
    } else {
      const keys = Object.keys(index.countries);
      for (let i = 0; i < keys.length; i++) {
        if (index.countries[keys[i]].iso2 === code) {
          targetIso3 = keys[i];
          break;
        }
      }
    }
    if (!targetIso3) return null;

    const entry = index.countries[targetIso3];
    if (!entry || !entry.relativeFile) return null;

    if (entry.pointCount > 85000 || entry.bytes > 2 * 1024 * 1024) {
      console.warn(`[GeoDataRepository] Studio 10m country ${targetIso3} exceeds safety budget: points=${entry.pointCount}, bytes=${entry.bytes}`);
      return null;
    }

    const countryPath = `vectors/${entry.relativeFile}`;
    const countryPayload = await this.loadDatasetAsync(countryPath, { maxBytes: 2 * 1024 * 1024 });
    if (!countryPayload || !Array.isArray(countryPayload.features)) {
      console.warn(`[GeoDataRepository] Corrupted or missing Studio 10m country payload: ${countryPath}`);
      return null;
    }

    // Evict this specific country payload from cache after query to guarantee zero memory leaks across country switching
    if (this.cache && this.cache.delete) {
      this.cache.delete(countryPath);
      if (this.cacheMeta && this.cacheMeta.delete) this.cacheMeta.delete(countryPath);
    }

    return {
      country: {
        iso3: countryPayload.iso3,
        iso2: countryPayload.iso2,
        name: countryPayload.name,
        nameLong: countryPayload.nameLong,
        nameAr: countryPayload.nameAr,
        label: countryPayload.label,
        dataTier: 'studio10m'
      },
      features: countryPayload.features,
      provenance: countryPayload.provenance || {
        sourceDataset: 'Natural Earth 1:10m Admin-0 Countries',
        cartographyPolicyVersion: '1.0.0',
        dataTier: 'studio10m'
      }
    };
  }

  /**
   * Resolves a continent vector outline synchronously.
   * @param {string} continentCode Continent code (e.g. 'AFR', 'EUR', 'ASI', 'NAM', 'SAM', 'OCE', 'ATA', 'WLD')
   * @returns {{ continent: Object, features: Array, provenance: Object } | null}
   */
  getContinentOutline(continentCode) {
    const code = String(continentCode || '').trim().toUpperCase();
    if (!code) return null;
    const index = this.loadDataset('vectors/continents-index-10m.json');
    if (!index || !index.continents || !index.continents[code]) return null;
    const entry = index.continents[code];
    const payload = this.loadDataset(`vectors/${entry.relativeFile}`);
    if (!payload || !Array.isArray(payload.features)) return null;
    return {
      continent: {
        code: payload.code,
        name: payload.name,
        nameAr: payload.nameAr,
        label: payload.label,
        dataTier: 'continent50m'
      },
      features: payload.features,
      provenance: payload.provenance || {
        sourceDataset: 'Natural Earth 1:50m Admin-0 Countries (Unified Landmass)',
        dataTier: 'continent50m'
      }
    };
  }

  /**
   * Resolves a continent vector outline asynchronously.
   * @param {string} continentCode
   * @returns {Promise<{ continent: Object, features: Array, provenance: Object } | null>}
   */
  async resolveContinentOutlineAsync(continentCode) {
    const code = String(continentCode || '').trim().toUpperCase();
    if (!code) return null;
    const index = await this.loadDatasetAsync('vectors/continents-index-10m.json', { maxBytes: 512 * 1024 });
    if (!index || !index.continents || !index.continents[code]) return null;
    const entry = index.continents[code];
    const payload = await this.loadDatasetAsync(`vectors/${entry.relativeFile}`, { maxBytes: 2 * 1024 * 1024 });
    if (!payload || !Array.isArray(payload.features)) return null;
    return {
      continent: {
        code: payload.code,
        name: payload.name,
        nameAr: payload.nameAr,
        label: payload.label,
        dataTier: 'continent50m'
      },
      features: payload.features,
      provenance: payload.provenance || {
        sourceDataset: 'Natural Earth 1:50m Admin-0 Countries (Unified Landmass)',
        dataTier: 'continent50m'
      }
    };
  }

  /**
   * Normalizes Arabic text by removing Tashkeel and Tatweel for better search matching.
   */
  normalizeArabic(text) {
    if (!text) return '';
    return text
      .replace(/[\u064B-\u065F\u0670]/g, '') // Remove Tashkeel (harakat)
      .replace(/ـ/g, '') // Remove Tatweel (kashida)
      .replace(/[أإآا]/g, 'ا') // Normalize Alifs
      .replace(/ة/g, 'ه') // Normalize Ta Marbuta
      .replace(/ى/g, 'ي') // Normalize Alef Maksura
      .toLowerCase()
      .trim();
  }

  /**
   * Adapter for the internal Mercator feature dataset. It returns a new view
   * and never mutates the cached source feature.
   */
  fromInternalMercatorFeature(feature) {
    if (!feature || !Array.isArray(feature.rings)) return null;
    return { rings: feature.rings, feature: feature };
  }

  /** Adapter for standard GeoJSON Features without changing their geometry. */
  fromGeoJsonFeature(feature) {
    if (!feature || !feature.geometry || !Array.isArray(feature.geometry.coordinates)) return null;
    return { coordinates: feature.geometry.coordinates, feature: feature };
  }

  computeMercatorRingsBBox(rings) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let ringIndex = 0; ringIndex < rings.length; ringIndex++) {
      const ring = rings[ringIndex];
      for (let pointIndex = 0; ring && pointIndex < ring.length; pointIndex++) {
        const point = ring[pointIndex];
        if (!point || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
        if (point[0] < minX) minX = point[0];
        if (point[0] > maxX) maxX = point[0];
        if (point[1] < minY) minY = point[1];
        if (point[1] > maxY) maxY = point[1];
      }
    }
    return { minX, minY, maxX, maxY };
  }

  _computeCoordinatesBBox(coordinates) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const stack = [coordinates];
    while (stack.length > 0) {
      const value = stack.pop();
      if (!Array.isArray(value)) continue;
      if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
        if (!Number.isFinite(value[0]) || !Number.isFinite(value[1])) continue;
        if (value[0] < minX) minX = value[0];
        if (value[1] < minY) minY = value[1];
        if (value[0] > maxX) maxX = value[0];
        if (value[1] > maxY) maxY = value[1];
        continue;
      }
      for (let i = 0; i < value.length; i++) {
        stack.push(value[i]);
      }
    }
    return { minX, minY, maxX, maxY };
  }

  /** Calculates a bbox for either internal Mercator or any GeoJSON geometry. */
  _calculateFeatureBBox(feature) {
    const mercator = this.fromInternalMercatorFeature(feature);
    if (mercator) return this.computeMercatorRingsBBox(mercator.rings);
    const geoJson = this.fromGeoJsonFeature(feature);
    return geoJson ? this._computeCoordinatesBBox(geoJson.coordinates) : { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  }

  /**
   * Checks if two bounding boxes intersect.
   */
  _intersects(bbox1, bbox2) {
    if (!bbox1 || !bbox2) return false;
    return !(bbox2.minX > bbox1.maxX || 
             bbox2.maxX < bbox1.minX || 
             bbox2.minY > bbox1.maxY || 
             bbox2.maxY < bbox1.minY);
  }

  /**
   * Queries the dataset with spatial filtering and advanced search.
   * @param {Object} options 
   * @param {string} options.dataset - Runtime data path (e.g., 'vectors/country-outlines-10m.json')
   * @param {string} [options.searchTerm] - Optional text to search for (country name, ISO code)
   * @param {string} [options.layer] - Optional semantic layer in a v2 vector package
   * @param {Object} [options.bbox] - Optional bounding box { minX, minY, maxX, maxY } to filter features spatially
   * @returns {Array} Array of matched GeoJSON features
   */
  query(options) {
    const { dataset, layer, searchTerm, bbox } = options || {};
    const geoData = this.loadDataset(dataset);
    if (!geoData) return [];

    let results = this.getDatasetLayer(geoData, layer);

    // 1. Spatial Filtering (Bounding Box Intersection)
    if (bbox) {
      results = results.filter(f => {
        const featureBBox = this._calculateFeatureBBox(f);
        return Number.isFinite(featureBBox.minX) && this._intersects(featureBBox, bbox);
      });
    }

    // 2. Text Search Filtering
    if (searchTerm) {
      const termNormalized = this.normalizeArabic(searchTerm);
      const exactMatches = [];
      const partialMatches = [];

      for (const f of results) {
        const iso2 = (f.iso2 || '').toLowerCase();
        const iso3 = (f.iso3 || '').toLowerCase();
        const name = this.normalizeArabic(f.name || '');
        const nameLong = this.normalizeArabic(f.nameLong || '');
        const nameAr = this.normalizeArabic(f.nameAr || '');

        // Exact match scoring (100)
        if (
          iso2 === termNormalized || 
          iso3 === termNormalized || 
          name === termNormalized ||
          nameLong === termNormalized ||
          (nameAr && nameAr === termNormalized)
        ) {
          exactMatches.push(f);
          continue;
        }

        // Partial match scoring (50)
        if (
          name.includes(termNormalized) || 
          nameLong.includes(termNormalized) ||
          (nameAr && nameAr.includes(termNormalized))
        ) {
          partialMatches.push(f);
        }
      }

      // Return exact matches first, then partial matches
      results = [...exactMatches, ...partialMatches];
    }

    return results;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = GeoDataRepository;
}
if (typeof window !== 'undefined') {
  window.GeoDataRepository = GeoDataRepository;
}
