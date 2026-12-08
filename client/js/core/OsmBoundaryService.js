/**
 * OpenGeo OsmBoundaryService
 *
 * Fetches, projects, caches and normalizes ultra-high-resolution country
 * boundaries from OpenStreetMap (Admin Level 2) on demand.
 *
 * Features:
 *  - On-demand bounded HTTPS queries via NetworkPolicy.
 *  - Web Mercator projection (MAP_SIZE 262144).
 *  - Exterior land perimeter extraction (no internal hole geometry).
 *  - Strict Cartography Policy compliance (MAR/ESH pinned sovereignty profiles).
 *  - Persistent and memory caching.
 *  - Point budget defense (guards After Effects shape engine from overload).
 */

class OsmBoundaryService {
  constructor(geoDataRepository) {
    this.geoDataRepository = geoDataRepository || null;
    this.MAP_SIZE = 262144;
    this.MAX_POINTS = 3500; // Safe ceiling for After Effects Shape Layers to prevent freezing
    this.MAX_DISK_CACHE_BYTES = 8 * 1024 * 1024;
    this.MAX_DISK_CACHE_FILES = 20;
    this.MAX_MEMORY_CACHE_ENTRIES = 16;
    this.MAX_RAW_CACHE_ENTRIES = 6;
    this._diskCacheDir = null;
    this._memoryCache = new Map();
    this._rawGeometryCache = new Map();
    this._pendingRequests = new Map();
  }

  _setBoundedCache(map, key, value, maxEntries) {
    if (map.has(key)) map.delete(key);
    map.set(key, value);
    while (map.size > maxEntries) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }

  projectPoint(point) {
    if (!Array.isArray(point) || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      return null;
    }
    const lng = point[0];
    const lat = Math.max(-85.05112878, Math.min(85.05112878, point[1]));
    const sinLat = Math.sin((lat * Math.PI) / 180);
    const x = Math.max(0, Math.min(this.MAP_SIZE, ((lng + 180) / 360) * this.MAP_SIZE));
    const y = Math.max(0, Math.min(this.MAP_SIZE, ((1 - Math.log((1 + sinLat) / (1 - sinLat)) / (2 * Math.PI)) / 2) * this.MAP_SIZE));
    return [
      Math.round(x * 100) / 100,
      Math.round(y * 100) / 100
    ];
  }

  projectRing(ring) {
    if (!Array.isArray(ring) || ring.length < 3) return null;
    const projected = [];
    const halfWorld = this.MAP_SIZE / 2;
    let prevX = null;
    for (let i = 0; i < ring.length; i++) {
      const pt = this.projectPoint(ring[i]);
      if (pt) {
        let wx = pt[0];
        if (prevX !== null) {
          let step = wx - prevX;
          while (step > halfWorld) step -= this.MAP_SIZE;
          while (step < -halfWorld) step += this.MAP_SIZE;
          wx = prevX + step;
        }
        prevX = wx;
        const snapped = [Math.round(wx * 100) / 100, pt[1]];
        if (!projected.length || projected[projected.length - 1][0] !== snapped[0] || projected[projected.length - 1][1] !== snapped[1]) {
          projected.push(snapped);
        }
      }
    }
    if (projected.length < 3) return null;
    // Ensure ring is closed, unless it is a polar-encircling ring spanning >= halfWorld
    const first = projected[0];
    const last = projected[projected.length - 1];
    if ((first[0] !== last[0] || first[1] !== last[1]) && Math.abs(first[0] - last[0]) <= halfWorld) {
      projected.push([first[0], first[1]]);
    }
    return projected;
  }

  extractOuterRings(geojsonGeometry, decimate = true) {
    if (!geojsonGeometry || !geojsonGeometry.coordinates) return [];
    const type = geojsonGeometry.type;
    const rings = [];

    if (type === 'Polygon') {
      const outerCoords = geojsonGeometry.coordinates[0];
      const ring = this.projectRing(outerCoords);
      if (ring) rings.push(ring);
    } else if (type === 'MultiPolygon') {
      for (let i = 0; i < geojsonGeometry.coordinates.length; i++) {
        const polyCoords = geojsonGeometry.coordinates[i];
        if (Array.isArray(polyCoords) && polyCoords.length > 0) {
          const outerCoords = polyCoords[0];
          const ring = this.projectRing(outerCoords);
          if (ring) rings.push(ring);
        }
      }
    }
    return decimate ? this.decimateRings(rings) : rings;
  }

  decimateRings(outerRings, maxLimit) {
    if (!Array.isArray(outerRings) || !outerRings.length) return [];
    const limit = maxLimit || this.MAX_POINTS;
    let pointCount = 0;
    for (let r = 0; r < outerRings.length; r++) {
      if (Array.isArray(outerRings[r])) pointCount += outerRings[r].length;
    }
    if (pointCount <= limit) return outerRings;

    let PolylineMathClass = typeof PolylineMath !== 'undefined' ? PolylineMath : null;
    if (!PolylineMathClass && typeof window !== 'undefined' && window.PolylineMath) {
      PolylineMathClass = window.PolylineMath;
    }

    if (PolylineMathClass && typeof PolylineMathClass.simplifyRingsForZoom === 'function') {
      return PolylineMathClass.simplifyRingsForZoom(outerRings, 6, limit);
    }

    const step = Math.ceil(pointCount / limit);
    const result = [];
    for (let r = 0; r < outerRings.length; r++) {
      const ring = outerRings[r];
      if (ring.length > 10) {
        const decimated = [];
        for (let p = 0; p < ring.length - 1; p += step) {
          decimated.push(ring[p]);
        }
        decimated.push(ring[ring.length - 1]); // keep closed
        result.push(decimated);
      } else {
        result.push(ring);
      }
    }
    return result;
  }

  computeCentroid(rings) {
    if (!Array.isArray(rings) || rings.length === 0) return null;
    const mapSize = this.MAP_SIZE || 262144;
    const halfWorld = mapSize / 2;
    const validRings = [];
    for (let i = 0; i < rings.length; i++) {
      if (Array.isArray(rings[i]) && rings[i].length >= 3) validRings.push(rings[i]);
    }
    if (validRings.length === 0) return null;

    // Pick largest exterior ring by unwrapped Mercator shoelace area
    let bestRing = null;
    let bestAbsArea = -1;
    for (let i = 0; i < validRings.length; i++) {
      const ring = validRings[i];
      const unwrapped = [];
      let prevX = Number(ring[0][0]) || 0;
      unwrapped.push([prevX, Number(ring[0][1]) || 0]);
      for (let j = 1; j < ring.length; j++) {
        let x = Number(ring[j][0]) || 0;
        while (x - prevX > halfWorld) x -= mapSize;
        while (x - prevX < -halfWorld) x += mapSize;
        unwrapped.push([x, Number(ring[j][1]) || 0]);
        prevX = x;
      }
      let area2 = 0;
      for (let j = 0, k = unwrapped.length - 1; j < unwrapped.length; k = j++) {
        area2 += unwrapped[k][0] * unwrapped[j][1] - unwrapped[j][0] * unwrapped[k][1];
      }
      const absArea = Math.abs(area2);
      if (absArea > bestAbsArea) {
        bestAbsArea = absArea;
        bestRing = unwrapped;
      }
    }
    if (!bestRing || bestRing.length === 0) return null;

    const isInside = (px, py) => {
      let inside = false;
      for (let i = 0, j = bestRing.length - 1; i < bestRing.length; j = i++) {
        const xi = bestRing[i][0], yi = bestRing[i][1];
        const xj = bestRing[j][0], yj = bestRing[j][1];
        if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi)) {
          inside = !inside;
        }
      }
      return inside;
    };

    let cx = 0;
    let cy = 0;
    let area2 = 0;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let j = 0, k = bestRing.length - 1; j < bestRing.length; k = j++) {
      const pt = bestRing[j];
      if (pt[0] < minX) minX = pt[0];
      if (pt[0] > maxX) maxX = pt[0];
      if (pt[1] < minY) minY = pt[1];
      if (pt[1] > maxY) maxY = pt[1];
      const cross = bestRing[k][0] * bestRing[j][1] - bestRing[j][0] * bestRing[k][1];
      area2 += cross;
      cx += (bestRing[k][0] + bestRing[j][0]) * cross;
      cy += (bestRing[k][1] + bestRing[j][1]) * cross;
    }
    let outX = Math.abs(area2) > 1e-9 ? cx / (3 * area2) : (minX + maxX) / 2;
    let outY = Math.abs(area2) > 1e-9 ? cy / (3 * area2) : (minY + maxY) / 2;

    // For concave countries (e.g. Croatia, Chile, Vietnam), snap to widest interior point
    if (!isInside(outX, outY)) {
      const distSqToEdge = (px, py) => {
        let minD = Infinity;
        for (let i = 0, j = bestRing.length - 1; i < bestRing.length; j = i++) {
          let x = bestRing[j][0], y = bestRing[j][1];
          let dx = bestRing[i][0] - x, dy = bestRing[i][1] - y;
          if (dx !== 0 || dy !== 0) {
            const t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);
            if (t > 1) { x = bestRing[i][0]; y = bestRing[i][1]; }
            else if (t > 0) { x += dx * t; y += dy * t; }
          }
          const d = (px - x) * (px - x) + (py - y) * (py - y);
          if (d < minD) minD = d;
        }
        return minD;
      };
      let bestD = -1;
      const steps = 10;
      const stepX = (maxX - minX) / steps;
      const stepY = (maxY - minY) / steps;
      if (stepX > 0 && stepY > 0) {
        for (let ix = 1; ix < steps; ix++) {
          for (let iy = 1; iy < steps; iy++) {
            const px = minX + ix * stepX;
            const py = minY + iy * stepY;
            if (isInside(px, py)) {
              const d = distSqToEdge(px, py);
              if (d > bestD) { bestD = d; outX = px; outY = py; }
            }
          }
        }
      }
    }

    outX = ((outX % mapSize) + mapSize) % mapSize;
    return [Math.round(outX * 100) / 100, Math.round(outY * 100) / 100];
  }

  async resolveCountryBoundaryAsync(countryCode, countryName, searchItem, options = {}) {
    const iso3 = String(countryCode || '').trim().toUpperCase();
    if (!iso3) {
      return { ok: false, message: 'Country code is required.', fallbackRequired: false };
    }

    const targetZoom = (options && Number.isFinite(options.compZoom))
      ? options.compZoom
      : ((options && Number.isFinite(options.zoom)) ? options.zoom : 6);
    const zoomBucket = Math.round(targetZoom);
    const cacheKey = `${iso3}_z${zoomBucket}`;

    // Cartography Policy enforcement:
    // Morocco and Western Sahara have pinned locked profiles in CARTOGRAPHY_POLICY.json.
    if ((iso3 === 'MAR' || iso3 === 'ESH') && this.geoDataRepository) {
      const policyResolved = await this.geoDataRepository.resolveStudioCountryOutlineAsync(iso3);
      if (policyResolved && policyResolved.country) {
        return {
          ok: true,
          tier: 'ultra-osm',
          country: policyResolved.country,
          features: policyResolved.features,
          provenance: policyResolved.provenance,
          policyEnforced: true
        };
      }
    }

    // Check in-memory LOD cache for this zoom
    if (this._memoryCache.has(cacheKey)) {
      return this._memoryCache.get(cacheKey);
    }

    // Check if raw full geometry is already in memory
    if (this._rawGeometryCache.has(iso3)) {
      const cachedRaw = this._rawGeometryCache.get(iso3);
      const res = this._buildResultFromRaw(iso3, countryName, cachedRaw.meta, cachedRaw.allRings, targetZoom);
      this._setBoundedCache(this._memoryCache, cacheKey, res, this.MAX_MEMORY_CACHE_ENTRIES);
      await this._writeDiskCache(cacheKey, res);
      return res;
    }

    const signal = options && options.signal ? options.signal : null;
    if (signal && signal.aborted) {
      return { ok: false, aborted: true, message: 'Boundary request aborted.', fallbackRequired: false };
    }

    // Deduplicate concurrent disk/network fetches for identical (iso3, zoomBucket)
    // with per-caller AbortSignal isolation via reference-counted AbortController.
    let flight = this._pendingRequests.get(cacheKey);
    if (!flight) {
      const sharedController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const sharedSignal = sharedController ? sharedController.signal : null;
      const requestPromise = (async () => {
    // Check persistent bounded async disk cache inside the deduplicated flight
    const diskCached = await this._readDiskCache(cacheKey);
    if (sharedSignal && sharedSignal.aborted) {
      return { ok: false, aborted: true, message: 'Boundary request aborted.', fallbackRequired: false };
    }
    if (diskCached) {
      this._setBoundedCache(this._memoryCache, cacheKey, diskCached, this.MAX_MEMORY_CACHE_ENTRIES);
      return diskCached;
    }

    // Query GeoBoundaries gbOpen High-Resolution OSM-Derived Boundaries
    const apiUrl = `https://www.geoboundaries.org/api/current/gbOpen/${encodeURIComponent(iso3)}/ADM0/`;
    
    const apiValidation = typeof NetworkPolicy !== 'undefined'
      ? NetworkPolicy.validateHttpsUrl(apiUrl)
      : { ok: /^https:\/\//i.test(apiUrl), url: apiUrl };

    if (!apiValidation.ok) {
      return { ok: false, message: 'GeoBoundaries API URL rejected by network policy.', fallbackRequired: true };
    }

    try {
      const meta = await this._fetchJson(apiValidation.url, sharedSignal);
      if (sharedSignal && sharedSignal.aborted) {
        return { ok: false, aborted: true, message: 'Boundary request aborted.', fallbackRequired: false };
      }
      if (!meta || !meta.boundaryISO) {
        return { ok: false, message: `No Ultra-HD boundary metadata found for ${iso3}.`, fallbackRequired: true };
      }

      const rawDownloadUrl = meta.gjDownloadURL || meta.simplifiedGeometryGeoJSON;
      if (!rawDownloadUrl) {
        return { ok: false, message: `No boundary download URL found for ${iso3}.`, fallbackRequired: true };
      }

      // GitHub raw URLs return HTTP 302 without CORS headers, which causes Chromium XHR to fail.
      // Transforming directly to media.githubusercontent.com bypasses the redirect and provides CORS: *.
      const normalizeUrl = (urlStr) => {
        if (!urlStr) return '';
        let u = String(urlStr);
        if (u.indexOf('https://github.com/wmgeolab/geoBoundaries/raw/') === 0) {
          u = u.replace(
            'https://github.com/wmgeolab/geoBoundaries/raw/',
            'https://media.githubusercontent.com/media/wmgeolab/geoBoundaries/'
          );
        }
        return u;
      };

      const isAllowedBoundaryHost = (rawUrl) => {
        try {
          const parsed = new URL(rawUrl);
          const host = String(parsed.hostname || '').toLowerCase();
          return host === 'geoboundaries.org' ||
            host.endsWith('.geoboundaries.org') ||
            host === 'github.com' ||
            host === 'raw.githubusercontent.com' ||
            host === 'media.githubusercontent.com';
        } catch (_e) {
          return false;
        }
      };

      const validateBoundaryUrl = (rawUrl) => {
        const res = typeof NetworkPolicy !== 'undefined'
          ? NetworkPolicy.validateHttpsUrl(rawUrl)
          : { ok: /^https:\/\//i.test(rawUrl), url: rawUrl };
        if (!res || !res.ok || !isAllowedBoundaryHost(res.url)) return { ok: false, url: '' };
        return res;
      };

      const downloadUrl = normalizeUrl(rawDownloadUrl);
      const downloadValidation = validateBoundaryUrl(downloadUrl);

      if (!downloadValidation.ok) {
        return { ok: false, message: 'Boundary download URL rejected by network policy.', fallbackRequired: true };
      }

      let geojsonData = null;
      try {
        geojsonData = await this._fetchJson(downloadValidation.url, sharedSignal);
      } catch (primaryErr) {
        if (sharedSignal && sharedSignal.aborted) throw primaryErr;
        if (meta.simplifiedGeometryGeoJSON && rawDownloadUrl !== meta.simplifiedGeometryGeoJSON) {
          const simplifiedValidation = validateBoundaryUrl(normalizeUrl(meta.simplifiedGeometryGeoJSON));
          if (!simplifiedValidation.ok) throw primaryErr;
          try {
            geojsonData = await this._fetchJson(simplifiedValidation.url, sharedSignal);
          } catch (_secErr) {
            throw primaryErr;
          }
        } else {
          throw primaryErr;
        }
      }
      if (sharedSignal && sharedSignal.aborted) {
        return { ok: false, aborted: true, message: 'Boundary request aborted.', fallbackRequired: false };
      }

      if (!geojsonData) {
        return { ok: false, message: `Failed to load boundary geometry for ${iso3}.`, fallbackRequired: true };
      }

      // Extract full un-decimated outer rings so _rawGeometryCache retains detail for zoom-ins
      const allRings = [];
      if (geojsonData.type === 'FeatureCollection' && Array.isArray(geojsonData.features)) {
        for (let fi = 0; fi < geojsonData.features.length; fi++) {
          const feat = geojsonData.features[fi];
          if (feat && feat.geometry) {
            const rings = this.extractOuterRings(feat.geometry, false);
            for (let ri = 0; ri < rings.length; ri++) allRings.push(rings[ri]);
          }
        }
      } else if (geojsonData.type === 'Feature' && geojsonData.geometry) {
        const rings = this.extractOuterRings(geojsonData.geometry, false);
        for (let ri = 0; ri < rings.length; ri++) allRings.push(rings[ri]);
      } else if (geojsonData.type === 'Polygon' || geojsonData.type === 'MultiPolygon') {
        const rings = this.extractOuterRings(geojsonData, false);
        for (let ri = 0; ri < rings.length; ri++) allRings.push(rings[ri]);
      }

      if (!allRings.length) {
        return { ok: false, message: `Could not parse polygon rings for ${iso3}.`, fallbackRequired: true };
      }

      // Cache raw rings in memory with LRU bound so subsequent zooms never hit network
      this._setBoundedCache(this._rawGeometryCache, iso3, { meta, allRings }, this.MAX_RAW_CACHE_ENTRIES);

      const result = this._buildResultFromRaw(iso3, countryName, meta, allRings, targetZoom);

      // Store in bounded memory cache
      this._setBoundedCache(this._memoryCache, cacheKey, result, this.MAX_MEMORY_CACHE_ENTRIES);

      // Store in bounded managed disk cache
      await this._writeDiskCache(cacheKey, result);

      return result;

    } catch (fetchErr) {
      if ((sharedSignal && sharedSignal.aborted) || (fetchErr && fetchErr.name === 'AbortError')) {
        return { ok: false, aborted: true, message: 'Boundary request aborted.', fallbackRequired: false };
      }
      return {
        ok: false,
        message: `Ultra OSM boundary fetch failed: ${fetchErr.message}`,
        fallbackRequired: true
      };
    }
    })();

      flight = { promise: requestPromise, controller: sharedController, activeCallers: 0 };
      this._pendingRequests.set(cacheKey, flight);
      requestPromise.finally(() => {
        if (this._pendingRequests.get(cacheKey) === flight) {
          this._pendingRequests.delete(cacheKey);
        }
      });
    }

    flight.activeCallers++;
    let callerAborted = false;
    return await new Promise((resolve) => {
      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        if (signal && onAbort) {
          try { signal.removeEventListener('abort', onAbort); } catch (_e) {}
        }
        resolve(val);
      };
      const onAbort = () => {
        if (callerAborted) return;
        callerAborted = true;
        flight.activeCallers = Math.max(0, flight.activeCallers - 1);
        if (flight.activeCallers === 0) {
          if (this._pendingRequests.get(cacheKey) === flight) {
            this._pendingRequests.delete(cacheKey);
          }
          if (flight.controller) {
            try { flight.controller.abort(); } catch (_e) {}
          }
        }
        finish({ ok: false, aborted: true, message: 'Boundary request aborted.', fallbackRequired: false });
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      flight.promise.then((res) => {
        if (!callerAborted) flight.activeCallers = Math.max(0, flight.activeCallers - 1);
        finish(res);
      }, (err) => {
        if (!callerAborted) flight.activeCallers = Math.max(0, flight.activeCallers - 1);
        finish({
          ok: false,
          message: `Ultra OSM boundary fetch failed: ${err && err.message ? err.message : err}`,
          fallbackRequired: true
        });
      });
    });
  }

  _buildResultFromRaw(iso3, countryName, meta, allRings, targetZoom) {
    let PolylineMathClass = typeof PolylineMath !== 'undefined' ? PolylineMath : null;
    if (!PolylineMathClass && typeof window !== 'undefined' && window.PolylineMath) {
      PolylineMathClass = window.PolylineMath;
    }

    const outerRings = PolylineMathClass
      ? PolylineMathClass.simplifyRingsForZoom(allRings, targetZoom, this.MAX_POINTS)
      : this.decimateRings(allRings, this.MAX_POINTS);

    let pointCount = 0;
    for (let r = 0; r < outerRings.length; r++) {
      pointCount += outerRings[r].length;
    }

    const centroid = this.computeCentroid(outerRings);
    const displayName = (meta && meta.boundaryName) || countryName || iso3;
    const roundedZ = Math.round(targetZoom * 10) / 10;

    const hasArabicName = /[\u0600-\u06FF]/.test(String(countryName || ''));
    const countryMeta = {
      iso3: iso3,
      name: displayName,
      label: centroid
    };
    if (hasArabicName) {
      countryMeta.nameAr = countryName;
    }

    return {
      ok: true,
      tier: 'ultra-osm',
      country: countryMeta,
      features: [
        {
          id: `ultra-${iso3.toLowerCase()}-exterior`,
          rings: outerRings,
          properties: {
            source: (meta && meta.boundarySource) || 'GeoBoundaries / OpenStreetMap',
            boundaryID: meta && meta.boundaryID,
            vertices: pointCount,
            lodZoom: roundedZ
          }
        }
      ],
      pointCount: pointCount,
      provenance: `GeoBoundaries gbOpen High-Resolution (OSM, Altitude LOD Z${roundedZ})`
    };
  }

  async _fetchJson(url, signal) {
    let transport = typeof TileTransport !== 'undefined' ? TileTransport : null;
    if (!transport && typeof globalThis !== 'undefined' && globalThis.TileTransport) {
      transport = globalThis.TileTransport;
    }
    if (!transport) {
      throw new Error('TileTransport is required for network operations.');
    }
    if (signal && signal.aborted) {
      const err = new Error('Request aborted');
      err.name = 'AbortError';
      throw err;
    }
    const res = transport.request(url, {
      timeoutMs: 20000,
      maxBytes: 16 * 1024 * 1024
    });
    const onAbort = () => {
      if (res && typeof res.abort === 'function') res.abort();
    };
    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const buffer = res && res.promise ? await res.promise : await res;
      const text = typeof Buffer !== 'undefined' && Buffer.isBuffer(buffer)
        ? buffer.toString('utf8')
        : new TextDecoder('utf-8').decode(new Uint8Array(buffer));
      return JSON.parse(text);
    } finally {
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
    }
  }

  _getNodeModules() {
    if (typeof require !== 'function') return null;
    try {
      const fs = require('fs');
      const path = require('path');
      const os = require('os');
      if (!fs || !path || !os) return null;
      return { fs, path, os };
    } catch (_err) {
      return null;
    }
  }

  _sanitizeCacheKey(cacheKey) {
    return String(cacheKey || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  _getDiskCacheDir(node) {
    if (!node) return null;
    let dir = this._diskCacheDir;
    if (!dir) {
      if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.getOsmCacheDir === 'function') {
        dir = StoragePathService.getOsmCacheDir();
      }
      if (!dir) {
        const env = typeof process !== 'undefined' && process && process.env ? process.env : {};
        const baseDir = env.LOCALAPPDATA || env.XDG_CACHE_HOME || env.APPDATA || (typeof node.os.homedir === 'function' ? node.os.homedir() : node.os.tmpdir()) || node.os.tmpdir();
        dir = node.path.join(baseDir, 'OpenGeo', 'osm-cache');
      }
      this._diskCacheDir = dir;
    }
    return dir;
  }

  _getDiskCacheReadDirs(node) {
    const primary = this._getDiskCacheDir(node);
    const dirs = primary ? [primary] : [];
    if (!this._diskCacheDir && typeof StoragePathService !== 'undefined' && typeof StoragePathService.getAllOsmCacheReadDirs === 'function') {
      for (const candidate of StoragePathService.getAllOsmCacheReadDirs()) {
        if (candidate && !dirs.includes(candidate)) dirs.push(candidate);
      }
    }
    return dirs;
  }

  async _readDiskCache(cacheKey) {
    const node = this._getNodeModules();
    if (!node || !node.fs || !node.fs.promises) return null;
    const dirs = this._getDiskCacheReadDirs(node);
    const fileName = `${this._sanitizeCacheKey(cacheKey)}.json`;
    for (let i = 0; i < dirs.length; i++) {
      const filePath = node.path.join(dirs[i], fileName);
      try {
        const raw = await node.fs.promises.readFile(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && parsed.ok && Array.isArray(parsed.features)) {
          try {
            const now = new Date();
            await node.fs.promises.utimes(filePath, now, now);
          } catch (_utimeErr) {}
          return parsed;
        }
      } catch (_readErr) {}
    }
    return null;
  }

  async _writeDiskCache(cacheKey, result) {
    const node = this._getNodeModules();
    const dir = this._getDiskCacheDir(node);
    if (!node || !dir || !node.fs || !node.fs.promises) return;
    try {
      const serialized = JSON.stringify(result);
      if (Buffer.byteLength(serialized, 'utf8') >= 2 * 1024 * 1024) return;
      await node.fs.promises.mkdir(dir, { recursive: true });
      const filePath = node.path.join(dir, `${this._sanitizeCacheKey(cacheKey)}.json`);
      await node.fs.promises.writeFile(filePath, serialized, 'utf8');
      await this._enforceDiskCacheBudget(node, dir);
    } catch (_writeErr) {}
  }

  async _enforceDiskCacheBudget(node, dir) {
    try {
      const names = await node.fs.promises.readdir(dir);
      const jsonNames = names.filter((name) => name.endsWith('.json'));
      const entries = [];
      for (let i = 0; i < jsonNames.length; i++) {
        const fullPath = node.path.join(dir, jsonNames[i]);
        try {
          const stat = await node.fs.promises.stat(fullPath);
          entries.push({
            fullPath,
            size: stat.size || 0,
            mtimeMs: typeof stat.mtimeMs === 'number' ? stat.mtimeMs : (stat.mtime ? stat.mtime.getTime() : 0)
          });
        } catch (_stErr) {}
      }
      entries.sort((a, b) => a.mtimeMs - b.mtimeMs);

      let totalBytes = entries.reduce((sum, item) => sum + item.size, 0);
      while (entries.length > this.MAX_DISK_CACHE_FILES || totalBytes > this.MAX_DISK_CACHE_BYTES) {
        const oldest = entries.shift();
        if (!oldest) break;
        try { await node.fs.promises.unlink(oldest.fullPath); } catch (_unlinkErr) {}
        totalBytes -= oldest.size;
      }
    } catch (_budgetErr) {}
  }

  _clearDiskCache() {
    const node = this._getNodeModules();
    const dir = this._getDiskCacheDir(node);
    if (!node || !dir) return;
    try {
      if (!node.fs.existsSync(dir)) return;
      const entries = node.fs.readdirSync(dir);
      for (let i = 0; i < entries.length; i++) {
        if (entries[i].endsWith('.json')) {
          try { node.fs.unlinkSync(node.path.join(dir, entries[i])); } catch (_unlinkErr) {}
        }
      }
    } catch (_clearErr) {}
  }

  clearCache() {
    this._memoryCache.clear();
    this._rawGeometryCache.clear();
    this._clearDiskCache();
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = OsmBoundaryService;
else if (typeof window !== 'undefined') window.OsmBoundaryService = OsmBoundaryService;
