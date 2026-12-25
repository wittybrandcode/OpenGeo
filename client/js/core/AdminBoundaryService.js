/**
 * OpenGeo — AdminBoundaryService (Ring 2: 09-geojson-studio)
 *
 * Fetches country administrative subdivisions (ADM1 states/provinces/wilayas
 * and ADM2 districts) from the open geoBoundaries API under strict NetworkPolicy
 * enforcement, normalizes metadata & geometry for GeoJSONValidator/After Effects,
 * applies adaptive ring-preserving decimation for massive datasets, and persists
 * a gzip-compressed disk cache with offline stale-cache fallback.
 */
(function (root, factory) {
  const exported = factory();
  if (typeof window !== 'undefined' && window) {
    window.AdminBoundaryService = exported;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const API_BASE = 'https://www.geoboundaries.org/api/current/gbOpen';
  const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
  const NOMINATIM_LOOKUP_URL = 'https://nominatim.openstreetmap.org/lookup';
  const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
  const SEARCH_CACHE_MAX_ENTRIES = 32;
  const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const DEFAULT_TIMEOUT_MS = 20000;
  const DEFAULT_MAX_FETCH_BYTES = 15 * 1024 * 1024;
  const VALIDATOR_MAX_BYTES = 10 * 1024 * 1024;
  const DECIMATE_TRIGGER_POINTS = 85000;
  const DECIMATE_TARGET_POINTS = 82000;

  let fsMod = null;
  let pathMod = null;
  let zlibMod = null;
  try {
    if (typeof require === 'function') {
      fsMod = require('fs');
      pathMod = require('path');
      zlibMod = require('zlib');
    }
  } catch (_e) { /* browser-only environment */ }

  function getNetworkPolicy() {
    if (typeof NetworkPolicy !== 'undefined' && NetworkPolicy) return NetworkPolicy;
    if (typeof window !== 'undefined' && window.NetworkPolicy) return window.NetworkPolicy;
    return null;
  }

  function getValidatorClass() {
    if (typeof GeoJSONValidator !== 'undefined' && GeoJSONValidator) return GeoJSONValidator;
    if (typeof window !== 'undefined' && window.GeoJSONValidator) return window.GeoJSONValidator;
    return null;
  }

  function getStorageService() {
    if (typeof StoragePathService !== 'undefined' && StoragePathService) return StoragePathService;
    if (typeof window !== 'undefined' && window.StoragePathService) return window.StoragePathService;
    return null;
  }

  function makeError(code, message) {
    const err = new Error(message);
    err.code = code;
    return err;
  }

  function clampCoord(pt) {
    if (!Array.isArray(pt) || pt.length < 2) return null;
    const lng = Number(pt[0]);
    const lat = Number(pt[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    return [
      Math.max(-180, Math.min(180, lng)),
      Math.max(-90, Math.min(90, lat))
    ];
  }

  function roundCoord(pt, decimals) {
    const factor = Math.pow(10, decimals);
    return [
      Math.round(pt[0] * factor) / factor,
      Math.round(pt[1] * factor) / factor
    ];
  }

  function closeRing(rawRing) {
    if (!Array.isArray(rawRing)) return null;
    const pts = [];
    for (let i = 0; i < rawRing.length; i++) {
      const c = clampCoord(rawRing[i]);
      if (c) pts.push(c);
    }
    if (pts.length < 3) return null;
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      pts.push([first[0], first[1]]);
    }
    return pts.length >= 4 ? pts : null;
  }

  function sanitizeLine(rawLine) {
    if (!Array.isArray(rawLine)) return null;
    const pts = [];
    for (let i = 0; i < rawLine.length; i++) {
      const c = clampCoord(rawLine[i]);
      if (c) pts.push(c);
    }
    return pts.length >= 2 ? pts : null;
  }

  function sanitizeGeometry(geom) {
    if (!geom || typeof geom !== 'object' || typeof geom.type !== 'string') return null;
    const t = geom.type;
    if (t === 'Point') {
      const c = clampCoord(geom.coordinates);
      return c ? { type: 'Point', coordinates: c } : null;
    }
    if (t === 'MultiPoint') {
      if (!Array.isArray(geom.coordinates)) return null;
      const pts = geom.coordinates.map(clampCoord).filter(Boolean);
      return pts.length ? { type: 'MultiPoint', coordinates: pts } : null;
    }
    if (t === 'LineString') {
      const line = sanitizeLine(geom.coordinates);
      return line ? { type: 'LineString', coordinates: line } : null;
    }
    if (t === 'MultiLineString') {
      if (!Array.isArray(geom.coordinates)) return null;
      const lines = geom.coordinates.map(sanitizeLine).filter(Boolean);
      return lines.length ? { type: 'MultiLineString', coordinates: lines } : null;
    }
    if (t === 'Polygon') {
      if (!Array.isArray(geom.coordinates)) return null;
      const rings = geom.coordinates.map(closeRing).filter(Boolean);
      return rings.length ? { type: 'Polygon', coordinates: rings } : null;
    }
    if (t === 'MultiPolygon') {
      if (!Array.isArray(geom.coordinates)) return null;
      const polys = [];
      for (let i = 0; i < geom.coordinates.length; i++) {
        const rawPoly = geom.coordinates[i];
        if (!Array.isArray(rawPoly)) continue;
        const rings = rawPoly.map(closeRing).filter(Boolean);
        if (rings.length) polys.push(rings);
      }
      return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
    }
    if (t === 'GeometryCollection' && Array.isArray(geom.geometries)) {
      const list = geom.geometries.map(sanitizeGeometry).filter(Boolean);
      return list.length ? { type: 'GeometryCollection', geometries: list } : null;
    }
    return null;
  }

  function countGeometryPoints(geom) {
    if (!geom) return 0;
    const t = geom.type;
    if (t === 'Point') return 1;
    if (t === 'MultiPoint' || t === 'LineString') return Array.isArray(geom.coordinates) ? geom.coordinates.length : 0;
    if (t === 'MultiLineString' || t === 'Polygon') {
      let sum = 0;
      const arr = geom.coordinates || [];
      for (let i = 0; i < arr.length; i++) sum += Array.isArray(arr[i]) ? arr[i].length : 0;
      return sum;
    }
    if (t === 'MultiPolygon') {
      let sum = 0;
      const polys = geom.coordinates || [];
      for (let p = 0; p < polys.length; p++) {
        const rings = polys[p] || [];
        for (let r = 0; r < rings.length; r++) sum += Array.isArray(rings[r]) ? rings[r].length : 0;
      }
      return sum;
    }
    if (t === 'GeometryCollection' && Array.isArray(geom.geometries)) {
      let sum = 0;
      for (let i = 0; i < geom.geometries.length; i++) sum += countGeometryPoints(geom.geometries[i]);
      return sum;
    }
    return 0;
  }

  function decimateSequence(seq, keepRatio, isClosedRing, roundDecimals) {
    if (!Array.isArray(seq)) return seq;
    const minLen = isClosedRing ? 4 : 2;
    const len = seq.length;
    if (len <= minLen) {
      return roundDecimals >= 0 ? seq.map((pt) => roundCoord(pt, roundDecimals)) : seq;
    }
    const targetLen = Math.max(minLen, Math.floor(len * keepRatio));
    if (targetLen >= len) {
      return roundDecimals >= 0 ? seq.map((pt) => roundCoord(pt, roundDecimals)) : seq;
    }
    const step = (len - 1) / (targetLen - 1);
    const out = [];
    for (let i = 0; i < targetLen - 1; i++) {
      const pt = seq[Math.min(len - 1, Math.round(i * step))];
      out.push(roundDecimals >= 0 ? roundCoord(pt, roundDecimals) : [pt[0], pt[1]]);
    }
    const endPt = isClosedRing ? out[0] : seq[len - 1];
    out.push(roundDecimals >= 0 && !isClosedRing ? roundCoord(endPt, roundDecimals) : [endPt[0], endPt[1]]);
    if (isClosedRing && out.length >= 2) {
      out[out.length - 1] = [out[0][0], out[0][1]];
    }
    return out;
  }

  function decimateGeometry(geom, keepRatio, roundDecimals) {
    if (!geom) return geom;
    const t = geom.type;
    if (t === 'Point') {
      return { type: t, coordinates: roundDecimals >= 0 ? roundCoord(geom.coordinates, roundDecimals) : geom.coordinates };
    }
    if (t === 'MultiPoint') {
      return { type: t, coordinates: roundDecimals >= 0 ? geom.coordinates.map((pt) => roundCoord(pt, roundDecimals)) : geom.coordinates };
    }
    if (t === 'LineString') {
      return { type: t, coordinates: decimateSequence(geom.coordinates, keepRatio, false, roundDecimals) };
    }
    if (t === 'MultiLineString') {
      return { type: t, coordinates: geom.coordinates.map((l) => decimateSequence(l, keepRatio, false, roundDecimals)) };
    }
    if (t === 'Polygon') {
      return { type: t, coordinates: geom.coordinates.map((r) => decimateSequence(r, keepRatio, true, roundDecimals)) };
    }
    if (t === 'MultiPolygon') {
      return {
        type: t,
        coordinates: geom.coordinates.map((poly) => poly.map((r) => decimateSequence(r, keepRatio, true, roundDecimals)))
      };
    }
    if (t === 'GeometryCollection' && Array.isArray(geom.geometries)) {
      return { type: t, geometries: geom.geometries.map((g) => decimateGeometry(g, keepRatio, roundDecimals)) };
    }
    return geom;
  }

  function buildFileName(countryName, iso3, level) {
    const cleanName = String(countryName || iso3)
      .replace(/[\\/:*?"<>|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || iso3;
    const tierLabel = level === 'ADM3' ? 'Communes' : (level === 'ADM2' ? 'Districts' : 'States');
    return `${cleanName} (${iso3}) — ${tierLabel} (${level}).geojson`;
  }

  function sanitizeLabelText(value, fallback) {
    return String(value || fallback || '')
      .replace(/[\\/:*?"<>|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || String(fallback || 'Region');
  }

  function normalizeAdminLevel(raw) {
    const u = String(raw || 'ADM1').trim().toUpperCase();
    if (u === 'ADM3') return 'ADM3';
    if (u === 'ADM2') return 'ADM2';
    return 'ADM1';
  }

  function rankRegionResult(item) {
    const type = String(item.adminType || '').toLowerCase();
    let score = item.osmType === 'R' ? 20 : 10;
    if (/municipality|commune|city_district|district|borough|suburb|county/.test(type)) score += 15;
    else if (/city|town|village|state|province|region|governorate|wilaya|prefecture/.test(type)) score += 12;
    else if (/administrative/.test(type)) score += 10;
    return score;
  }

  class AdminBoundaryService {
    constructor(options = {}) {
      this._fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : null;
      this._cacheDirOverride = options.cacheDir || null;
      this._ttlMs = Number.isFinite(Number(options.ttlMs)) ? Number(options.ttlMs) : CACHE_TTL_MS;
      this._timeoutMs = Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS;
      this._maxFetchBytes = Number(options.maxFetchBytes) || DEFAULT_MAX_FETCH_BYTES;
      this._inflight = new Map();
      this._searchCache = new Map();
    }

    _getCacheDir() {
      if (this._cacheDirOverride) return String(this._cacheDirOverride);
      const storage = getStorageService();
      return storage && typeof storage.getAdminBoundaryCacheDir === 'function'
        ? storage.getAdminBoundaryCacheDir()
        : '';
    }

    _safeCachePath(iso3, level) {
      if (!fsMod || !pathMod || !zlibMod) return null;
      const cacheDir = this._getCacheDir();
      if (!cacheDir) return null;
      const resolvedRoot = pathMod.resolve(cacheDir);
      const filePath = pathMod.resolve(resolvedRoot, `${iso3}_${level}.json.gz`);
      const prefix = (resolvedRoot.endsWith(pathMod.sep) ? resolvedRoot : resolvedRoot + pathMod.sep).toLowerCase();
      if (filePath.toLowerCase().indexOf(prefix) !== 0) return null;
      return { root: resolvedRoot, filePath };
    }

    _readCache(iso3, level) {
      const target = this._safeCachePath(iso3, level);
      if (!target || !fsMod.existsSync(target.filePath)) return null;
      try {
        const realRoot = fsMod.realpathSync(target.root);
        const realFile = fsMod.realpathSync(target.filePath);
        const prefix = (realRoot.endsWith(pathMod.sep) ? realRoot : realRoot + pathMod.sep).toLowerCase();
        if (realFile.toLowerCase().indexOf(prefix) !== 0) return null;
        const gz = fsMod.readFileSync(realFile);
        const jsonStr = zlibMod.gunzipSync(gz, { maxOutputLength: this._maxFetchBytes }).toString('utf8');
        const parsed = JSON.parse(jsonStr);
        if (!parsed || !parsed.geojson || !Array.isArray(parsed.geojson.features)) return null;
        const ageMs = Date.now() - (Number(parsed.cachedAt) || 0);
        return {
          fresh: ageMs >= 0 && ageMs <= this._ttlMs,
          cachedAt: Number(parsed.cachedAt) || 0,
          metadata: parsed.metadata || {},
          geojson: parsed.geojson
        };
      } catch (_e) {
        return null;
      }
    }

    _writeCache(iso3, level, metadata, geojson) {
      const target = this._safeCachePath(iso3, level);
      if (!target) return false;
      const tmpPath = `${target.filePath}.tmp.${process.pid}.${Math.floor(Math.random() * 1e9)}`;
      try {
        if (!fsMod.existsSync(target.root)) {
          fsMod.mkdirSync(target.root, { recursive: true });
        }
        const realRoot = fsMod.realpathSync(target.root);
        const realFilePath = pathMod.join(realRoot, pathMod.basename(target.filePath));
        if (pathMod.dirname(realFilePath) !== realRoot) return false;
        const realTmpPath = `${realFilePath}.tmp.${process.pid}.${Math.floor(Math.random() * 1e9)}`;
        const envelope = JSON.stringify({
          cachedAt: Date.now(),
          iso3,
          level,
          metadata: metadata || {},
          geojson
        });
        const gz = zlibMod.gzipSync(Buffer.from(envelope, 'utf8'));
        fsMod.writeFileSync(realTmpPath, gz);
        try {
          fsMod.renameSync(realTmpPath, realFilePath);
        } catch (_renErr) {
          fsMod.writeFileSync(realFilePath, gz);
          try { if (fsMod.existsSync(realTmpPath)) fsMod.unlinkSync(realTmpPath); } catch (_c2) {}
        }
        return true;
      } catch (_e) {
        try { if (fsMod.existsSync(tmpPath)) fsMod.unlinkSync(tmpPath); } catch (_cleanupErr) {}
        return false;
      }
    }

    async _secureFetchText(url, callerSignal, maxBytesOverride) {
      const policy = getNetworkPolicy();
      if (!policy) {
        throw makeError('ADMIN_BOUNDARY_NETWORK_ERROR', 'NetworkPolicy is unavailable.');
      }
      const checked = policy.validateHttpsUrl(url);
      if (!checked.ok) {
        throw makeError(checked.error.code || 'NETWORK_HTTPS_REQUIRED', checked.error.message);
      }
      const fetchFn = this._fetchImpl || (typeof fetch === 'function' ? (u, opts) => fetch(u, opts) : null);
      if (!fetchFn) {
        throw makeError('ADMIN_BOUNDARY_NETWORK_ERROR', 'Fetch API is unavailable in this environment.');
      }
      const maxBytes = policy.maxBytes(maxBytesOverride, this._maxFetchBytes);
      const timeoutMs = policy.timeoutMs(this._timeoutMs, DEFAULT_TIMEOUT_MS);
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      const onCallerAbort = () => controller.abort();
      if (callerSignal) {
        if (callerSignal.aborted) {
          clearTimeout(timer);
          throw makeError('ADMIN_BOUNDARY_ABORTED', 'Request aborted.');
        }
        callerSignal.addEventListener('abort', onCallerAbort, { once: true });
      }
      try {
        const res = await fetchFn(checked.url, {
          method: 'GET',
          signal: controller.signal,
          headers: { Accept: 'application/json, application/geo+json' }
        });
        const finalCheck = policy.validateFinalUrl(checked.url, res && res.url ? res.url : checked.url);
        if (!finalCheck.ok) {
          throw makeError(finalCheck.error.code || 'NETWORK_REDIRECT_REJECTED', finalCheck.error.message);
        }
        if (res.status === 404) {
          const err = makeError('ADMIN_BOUNDARY_NOT_FOUND', 'No administrative subdivisions found.');
          err.status = 404;
          throw err;
        }
        if (!res.ok) {
          throw makeError('ADMIN_BOUNDARY_NETWORK_ERROR', `HTTP ${res.status} while downloading boundaries.`);
        }
        const contentLenHeader = res.headers && typeof res.headers.get === 'function'
          ? Number(res.headers.get('content-length'))
          : NaN;
        if (Number.isFinite(contentLenHeader) && contentLenHeader > maxBytes) {
          throw makeError('ADMIN_BOUNDARY_TOO_LARGE', `Boundary dataset exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
        }
        const text = await res.text();
        const byteLen = policy.utf8Bytes(text);
        if (byteLen > maxBytes) {
          throw makeError('ADMIN_BOUNDARY_TOO_LARGE', `Boundary dataset exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
        }
        return { text, bytes: byteLen };
      } catch (err) {
        if (err && err.code && err.code.startsWith('ADMIN_BOUNDARY_')) throw err;
        if (err && err.code && err.code.startsWith('NETWORK_')) throw err;
        if (err && err.name === 'AbortError') {
          if (callerSignal && callerSignal.aborted && !timedOut) {
            throw makeError('ADMIN_BOUNDARY_ABORTED', 'Request aborted.');
          }
          throw makeError('ADMIN_BOUNDARY_NETWORK_ERROR', 'Boundary download timed out.');
        }
        throw makeError('ADMIN_BOUNDARY_NETWORK_ERROR', (err && err.message) || 'Network request failed.');
      } finally {
        clearTimeout(timer);
        if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
      }
    }

    sanitizeAndNormalizeGeoJSON(rawData) {
      const sourceFeatures = rawData && rawData.type === 'FeatureCollection' && Array.isArray(rawData.features)
        ? rawData.features
        : (rawData && rawData.type === 'Feature' ? [rawData] : []);

      const features = [];
      let totalPoints = 0;

      for (let i = 0; i < sourceFeatures.length; i++) {
        const f = sourceFeatures[i];
        if (!f || f.type !== 'Feature' || !f.geometry) continue;
        const cleanGeom = sanitizeGeometry(f.geometry);
        if (!cleanGeom) continue;

        const props = (f.properties && typeof f.properties === 'object' && !Array.isArray(f.properties))
          ? Object.assign({}, f.properties)
          : {};
        if (!props.name || !String(props.name).trim()) {
          if (props.shapeName) props.name = String(props.shapeName).trim();
          else if (props.NAME_1) props.name = String(props.NAME_1).trim();
          else if (props.NAME_2) props.name = String(props.NAME_2).trim();
        }
        if (!props.isoCode && props.shapeISO) {
          props.isoCode = String(props.shapeISO).trim();
        }

        totalPoints += countGeometryPoints(cleanGeom);
        features.push({
          type: 'Feature',
          id: f.id || props.shapeID || props.shapeISO || `adm_${i}`,
          properties: props,
          geometry: cleanGeom
        });
      }

      if (totalPoints > DECIMATE_TRIGGER_POINTS) {
        const ratio = Math.max(0.05, Math.min(0.95, DECIMATE_TARGET_POINTS / totalPoints));
        totalPoints = 0;
        for (let i = 0; i < features.length; i++) {
          features[i].geometry = decimateGeometry(features[i].geometry, ratio, 4);
          totalPoints += countGeometryPoints(features[i].geometry);
        }
      }

      if (features.length > 5000) {
        throw makeError('ADMIN_BOUNDARY_TOO_MANY_FEATURES', `This administrative level has ${features.length.toLocaleString()} subdivisions (max 5,000). Try ADM1 or ADM2, or use Region Search for a specific area.`);
      }
      let normalized = { type: 'FeatureCollection', features };
      const policy = getNetworkPolicy();
      let serialized = JSON.stringify(normalized);
      let bytes = policy ? policy.utf8Bytes(serialized) : Buffer.byteLength(serialized, 'utf8');

      for (let pass = 0; pass < 3 && (bytes > VALIDATOR_MAX_BYTES || totalPoints > 95000); pass++) {
        const byteRatio = bytes > VALIDATOR_MAX_BYTES ? (VALIDATOR_MAX_BYTES * 0.80) / bytes : 1;
        const ptRatio = totalPoints > 95000 ? 85000 / totalPoints : 1;
        const ratio = Math.max(0.05, Math.min(0.85, Math.min(byteRatio, ptRatio)));
        totalPoints = 0;
        for (let i = 0; i < features.length; i++) {
          features[i].geometry = decimateGeometry(features[i].geometry, ratio, 3);
          totalPoints += countGeometryPoints(features[i].geometry);
        }
        normalized = { type: 'FeatureCollection', features };
        serialized = JSON.stringify(normalized);
        bytes = policy ? policy.utf8Bytes(serialized) : Buffer.byteLength(serialized, 'utf8');
      }

      return { geojson: normalized, points: totalPoints, bytes, serialized };
    }

    _finalizeResult(iso3, level, countryName, source, metadata, rawGeojson) {
      const normalized = this.sanitizeAndNormalizeGeoJSON(rawGeojson);
      const ValidatorClass = getValidatorClass();
      if (!ValidatorClass) {
        throw makeError('ADMIN_BOUNDARY_VALIDATION_ERROR', 'GeoJSONValidator is unavailable.');
      }
      const validator = new ValidatorClass();
      const validation = validator.parse(normalized.geojson, { sourceBytes: normalized.bytes });
      if (!validation || !validation.ok) {
        const errMsg = validation && validation.error ? validation.error.message : 'Normalized GeoJSON failed validation.';
        throw makeError('ADMIN_BOUNDARY_VALIDATION_ERROR', errMsg);
      }
      return {
        ok: true,
        iso3,
        level,
        countryName: countryName || (metadata && metadata.boundaryName) || iso3,
        fileName: buildFileName(countryName || (metadata && metadata.boundaryName) || iso3, iso3, level),
        bytes: normalized.bytes,
        source,
        featureCount: validation.features.length,
        points: normalized.points,
        metadata: metadata || {},
        validation,
        geojson: normalized.geojson
      };
    }

    async fetchCountryBoundaries(iso3Input, options = {}) {
      const iso3 = String(iso3Input || '').trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(iso3)) {
        return { ok: false, code: 'ADMIN_BOUNDARY_INVALID_INPUT', message: `Invalid ISO3 country code: ${iso3Input}` };
      }
      const level = normalizeAdminLevel(options.level);
      const countryName = String(options.countryName || '').trim();
      const forceRefresh = options.forceRefresh === true;
      const signal = options.signal || null;

      const cached = this._readCache(iso3, level);
      if (cached && cached.fresh && !forceRefresh) {
        try {
          return this._finalizeResult(iso3, level, countryName, 'cache', cached.metadata, cached.geojson);
        } catch (_cacheErr) { /* re-fetch fresh copy */ }
      }

      const key = `${iso3}:${level}`;
      if (!forceRefresh && !signal && this._inflight.has(key)) {
        return this._inflight.get(key);
      }

      const run = (async () => {
        try {
          const metaUrl = `${API_BASE}/${iso3}/${level}/`;
          const metaRes = await this._secureFetchText(metaUrl, signal, 512 * 1024);
          let meta = null;
          try {
            meta = JSON.parse(metaRes.text);
          } catch (_jsonErr) {
            throw makeError('ADMIN_BOUNDARY_NETWORK_ERROR', 'Invalid metadata response from geoBoundaries.');
          }
          let downloadUrl = meta && (meta.simplifiedGeometryGeoJSON || meta.gjDownloadURL);
          if (!downloadUrl || typeof downloadUrl !== 'string') {
            throw makeError('ADMIN_BOUNDARY_NOT_FOUND', `No ${level} administrative subdivisions available for ${countryName || iso3}.`);
          }
          downloadUrl = downloadUrl.replace(/^https:\/\/github\.com\/wmgeolab\/geoBoundaries\/raw\//i, 'https://media.githubusercontent.com/media/wmgeolab/geoBoundaries/');
          let dlHost = '';
          try { dlHost = new URL(downloadUrl).hostname.toLowerCase(); } catch (_urlErr) {}
          const hostAllowed = dlHost === 'geoboundaries.org' || dlHost.endsWith('.geoboundaries.org') || dlHost === 'github.com' || dlHost === 'raw.githubusercontent.com' || dlHost === 'media.githubusercontent.com';
          if (!hostAllowed) {
            throw makeError('ADMIN_BOUNDARY_BLOCKED_HOST', `Blocked unexpected boundary host: ${dlHost || 'invalid'}`);
          }
          const gjRes = await this._secureFetchText(downloadUrl, signal, this._maxFetchBytes);
          let rawGeojson = null;
          try {
            rawGeojson = JSON.parse(gjRes.text);
          } catch (_gjErr) {
            throw makeError('ADMIN_BOUNDARY_NETWORK_ERROR', 'Downloaded GeoJSON could not be parsed.');
          }

          const cleanMeta = {
            boundaryName: meta.boundaryName || countryName || iso3,
            boundaryISO: meta.boundaryISO || iso3,
            boundaryType: meta.boundaryType || level,
            boundaryLicense: meta.boundaryLicense || '',
            boundarySource: meta['boundarySource-1'] || meta.boundarySource || 'geoBoundaries',
            admUnitCount: Number(meta.admUnitCount) || 0,
            boundaryYear: meta.boundaryYearRepresented || ''
          };

          const result = this._finalizeResult(iso3, level, countryName, 'network', cleanMeta, rawGeojson);
          this._writeCache(iso3, level, cleanMeta, result.geojson);
          return result;
        } catch (err) {
          if (err && err.code === 'ADMIN_BOUNDARY_ABORTED') {
            return { ok: false, code: 'ADMIN_BOUNDARY_ABORTED', message: 'Download cancelled.' };
          }
          if (err && err.code === 'ADMIN_BOUNDARY_NOT_FOUND') {
            return {
              ok: false,
              code: 'ADMIN_BOUNDARY_NOT_FOUND',
              message: `No ${level} administrative subdivisions available for ${countryName || iso3}.`
            };
          }
          if (cached && cached.geojson) {
            try {
              return this._finalizeResult(iso3, level, countryName, 'offline-cache', cached.metadata, cached.geojson);
            } catch (_fallbackErr) { /* report original error */ }
          }
          return {
            ok: false,
            code: (err && err.code) || 'ADMIN_BOUNDARY_NETWORK_ERROR',
            message: (err && err.message) || `Could not download ${level} regions for ${countryName || iso3}.`
          };
        } finally {
          if (!forceRefresh && !signal) this._inflight.delete(key);
        }
      })();

      if (!forceRefresh && !signal) this._inflight.set(key, run);
      return run;
    }

    async searchRegions(query, options = {}) {
      const q = String(query || '').trim().slice(0, 160);
      if (q.length < 2) {
        return { ok: false, code: 'ADMIN_BOUNDARY_INVALID_INPUT', message: 'Enter at least 2 characters to search regions.', results: [] };
      }
      const signal = options.signal || null;
      const cacheKey = q.toLowerCase();
      const cached = this._searchCache.get(cacheKey);
      if (cached && (Date.now() - cached.at) <= SEARCH_CACHE_TTL_MS) {
        return { ok: true, query: q, results: cached.results.slice(), cached: true };
      }
      const url = `${NOMINATIM_SEARCH_URL}?format=jsonv2&limit=8&addressdetails=1&q=${encodeURIComponent(q)}`;
      try {
        const res = await this._secureFetchText(url, signal, 512 * 1024);
        let rawList = null;
        try { rawList = JSON.parse(res.text); }
        catch (_e) { throw makeError('ADMIN_BOUNDARY_NETWORK_ERROR', 'Invalid search response from OpenStreetMap.'); }
        if (!Array.isArray(rawList)) rawList = [];
        const results = [];
        for (let i = 0; i < rawList.length; i++) {
          const item = rawList[i];
          if (!item || (item.osm_type !== 'relation' && item.osm_type !== 'way')) continue;
          const osmId = String(item.osm_id || '').trim();
          if (!/^\d{1,15}$/.test(osmId)) continue;
          const prefix = item.osm_type === 'way' ? 'W' : 'R';
          const displayName = String(item.display_name || item.name || osmId).trim();
          const name = String(item.name || displayName.split(',')[0] || osmId).trim();
          results.push({
            osmType: prefix,
            osmId,
            key: `${prefix}${osmId}`,
            name,
            displayName,
            adminType: String(item.addresstype || item.type || item.class || 'region').trim(),
            countryCode: item.address && item.address.country_code ? String(item.address.country_code).toUpperCase() : '',
            lat: Number(item.lat) || 0,
            lon: Number(item.lon) || 0,
            boundingbox: Array.isArray(item.boundingbox) ? item.boundingbox : null
          });
        }
        results.sort((a, b) => rankRegionResult(b) - rankRegionResult(a));
        if (this._searchCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
          const oldestKey = this._searchCache.keys().next().value;
          if (oldestKey !== undefined) this._searchCache.delete(oldestKey);
        }
        this._searchCache.set(cacheKey, { at: Date.now(), results });
        return { ok: true, query: q, results: results.slice(), cached: false };
      } catch (err) {
        if (err && err.code === 'ADMIN_BOUNDARY_ABORTED') {
          return { ok: false, code: 'ADMIN_BOUNDARY_ABORTED', message: 'Search cancelled.', results: [] };
        }
        return {
          ok: false,
          code: (err && err.code) || 'ADMIN_BOUNDARY_NETWORK_ERROR',
          message: (err && err.message) || 'Could not search OpenStreetMap regions.',
          results: []
        };
      }
    }

    _finalizeOsmResult(key, name, displayName, adminType, source, rawGeojson) {
      const normalized = this.sanitizeAndNormalizeGeoJSON(rawGeojson);
      const ValidatorClass = getValidatorClass();
      if (!ValidatorClass) throw makeError('ADMIN_BOUNDARY_VALIDATION_ERROR', 'GeoJSONValidator is unavailable.');
      const validation = new ValidatorClass().parse(normalized.geojson, { sourceBytes: normalized.bytes });
      if (!validation || !validation.ok) {
        throw makeError('ADMIN_BOUNDARY_VALIDATION_ERROR', (validation && validation.error && validation.error.message) || 'Normalized GeoJSON failed validation.');
      }
      const cleanName = sanitizeLabelText(name, key);
      const typeLabel = sanitizeLabelText(adminType, 'region');
      return {
        ok: true,
        key,
        name: name || key,
        displayName: displayName || name || key,
        adminType: adminType || 'region',
        fileName: `${cleanName} (${typeLabel}).geojson`,
        bytes: normalized.bytes,
        source,
        featureCount: validation.features.length,
        points: normalized.points,
        validation,
        geojson: normalized.geojson
      };
    }

    async fetchOsmRegionBoundary(regionRef, options = {}) {
      const ref = regionRef && typeof regionRef === 'object' ? regionRef : {};
      const rawType = String(ref.osmType || '').trim().toLowerCase();
      const prefix = (rawType === 'relation' || rawType === 'r') ? 'R' : ((rawType === 'way' || rawType === 'w') ? 'W' : '');
      const osmId = String(ref.osmId || '').trim();
      if (!prefix || !/^\d{1,15}$/.test(osmId)) {
        return { ok: false, code: 'ADMIN_BOUNDARY_INVALID_INPUT', message: 'Invalid OpenStreetMap region identifier.' };
      }
      const key = `${prefix}${osmId}`;
      const forceRefresh = options.forceRefresh === true;
      const signal = options.signal || null;
      const cached = this._readCache('OSM', key);
      if (cached && cached.fresh && !forceRefresh) {
        try {
          const m = cached.metadata || {};
          return this._finalizeOsmResult(key, ref.name || m.name || key, ref.displayName || m.displayName || '', ref.adminType || m.adminType || 'region', 'cache', cached.geojson);
        } catch (_cacheErr) { /* re-fetch */ }
      }
      const inflightKey = `osm:${key}`;
      if (!forceRefresh && !signal && this._inflight.has(inflightKey)) {
        return this._inflight.get(inflightKey);
      }
      const run = (async () => {
        try {
          const url = `${NOMINATIM_LOOKUP_URL}?osm_ids=${encodeURIComponent(key)}&format=geojson&polygon_geojson=1&addressdetails=1`;
          const gjRes = await this._secureFetchText(url, signal, this._maxFetchBytes);
          let rawData = null;
          try { rawData = JSON.parse(gjRes.text); }
          catch (_e) { throw makeError('ADMIN_BOUNDARY_NETWORK_ERROR', 'Invalid GeoJSON response from OpenStreetMap.'); }
          const rawFeatures = rawData && rawData.type === 'FeatureCollection' && Array.isArray(rawData.features)
            ? rawData.features
            : (rawData && rawData.type === 'Feature' ? [rawData] : []);
          const polyFeatures = rawFeatures.filter((f) => f && f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'));
          if (!polyFeatures.length) {
            throw makeError('ADMIN_BOUNDARY_NO_POLYGON', 'This place does not have a polygon boundary in OpenStreetMap.');
          }
          const firstProps = (polyFeatures[0].properties && typeof polyFeatures[0].properties === 'object') ? polyFeatures[0].properties : {};
          const resolvedDisplay = String(ref.displayName || firstProps.display_name || ref.name || key).trim();
          const resolvedName = String(ref.name || firstProps.name || resolvedDisplay.split(',')[0] || key).trim();
          const resolvedType = String(ref.adminType || firstProps.addresstype || firstProps.type || firstProps.category || 'region').trim();
          const enriched = {
            type: 'FeatureCollection',
            features: polyFeatures.map((f) => {
              const p = (f.properties && typeof f.properties === 'object' && !Array.isArray(f.properties)) ? Object.assign({}, f.properties) : {};
              p.name = resolvedName;
              p.displayName = resolvedDisplay;
              p.adminType = resolvedType;
              p.osmId = key;
              p.source = 'OpenStreetMap Nominatim';
              return { type: 'Feature', id: key, properties: p, geometry: f.geometry };
            })
          };
          const cleanMeta = { name: resolvedName, displayName: resolvedDisplay, adminType: resolvedType, osmId: key, source: 'OpenStreetMap Nominatim' };
          const result = this._finalizeOsmResult(key, resolvedName, resolvedDisplay, resolvedType, 'network', enriched);
          this._writeCache('OSM', key, cleanMeta, result.geojson);
          return result;
        } catch (err) {
          if (err && err.code === 'ADMIN_BOUNDARY_ABORTED') {
            return { ok: false, code: 'ADMIN_BOUNDARY_ABORTED', message: 'Download cancelled.' };
          }
          if (err && err.code === 'ADMIN_BOUNDARY_NO_POLYGON') {
            return { ok: false, code: 'ADMIN_BOUNDARY_NO_POLYGON', message: err.message };
          }
          if (cached && cached.geojson) {
            try {
              const m = cached.metadata || {};
              return this._finalizeOsmResult(key, ref.name || m.name || key, ref.displayName || m.displayName || '', ref.adminType || m.adminType || 'region', 'offline-cache', cached.geojson);
            } catch (_fbErr) { /* report original error */ }
          }
          return {
            ok: false,
            code: (err && err.code) || 'ADMIN_BOUNDARY_NETWORK_ERROR',
            message: (err && err.message) || `Could not download boundary for ${ref.name || key}.`
          };
        } finally {
          if (!forceRefresh && !signal) this._inflight.delete(inflightKey);
        }
      })();
      if (!forceRefresh && !signal) this._inflight.set(inflightKey, run);
      return run;
    }

    static mergeFeatureCollections(existingFeatures, incomingFeatures) {
      const existing = Array.isArray(existingFeatures) ? existingFeatures : [];
      const incoming = Array.isArray(incomingFeatures) ? incomingFeatures : [];
      const seen = new Set();
      const merged = [];
      const featureKey = (f) => {
        if (!f || typeof f !== 'object') return '';
        const props = f.properties && typeof f.properties === 'object' ? f.properties : {};
        if (props.osmId) return `osm:${String(props.osmId)}`;
        const idPart = f.id !== undefined && f.id !== null ? String(f.id) : '';
        const geomSig = f.geometry ? JSON.stringify(f.geometry).slice(0, 128) : '';
        return `feat:${idPart}:${geomSig}`;
      };
      for (let i = 0; i < existing.length; i++) {
        const f = existing[i];
        if (!f) continue;
        seen.add(featureKey(f));
        merged.push(f);
      }
      let addedCount = 0;
      let skippedCount = 0;
      for (let i = 0; i < incoming.length; i++) {
        const f = incoming[i];
        if (!f) continue;
        const k = featureKey(f);
        if (seen.has(k)) {
          skippedCount++;
          continue;
        }
        seen.add(k);
        merged.push(f);
        addedCount++;
      }
      return { geojson: { type: 'FeatureCollection', features: merged }, addedCount, skippedCount };
    }
  }

  return AdminBoundaryService;
});
