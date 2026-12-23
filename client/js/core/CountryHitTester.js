/**
 * OpenGeo — CountryHitTester (Ring 2: 06-search-atlas)
 *
 * Fast 100% offline spatial point-in-polygon hit-testing over the bundled
 * Natural Earth 1:10m country land outlines. Precomputes antimeridian-safe
 * bounding boxes sorted smallest-area-first so enclaves (Lesotho, Vatican,
 * San Marino) and small coastal states match accurately before larger neighbors.
 */
(function () {
  'use strict';

  const DEFAULT_MAP_SIZE = 262144;

  function unwrapRing(ring, mapSize) {
    if (!Array.isArray(ring) || ring.length < 3) return null;
    const halfWorld = mapSize / 2;
    const pts = [];
    let prevRawX = null;
    let prevX = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      if (!p || p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      let x;
      if (prevRawX === null) {
        x = p[0];
      } else {
        let step = p[0] - prevRawX;
        while (step > halfWorld) step -= mapSize;
        while (step < -halfWorld) step += mapSize;
        x = prevX + step;
      }
      prevRawX = p[0];
      prevX = x;
      const y = p[1];
      pts.push([x, y]);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    if (pts.length < 3 || !Number.isFinite(minX)) return null;
    return { pts, bbox: { minX, minY, maxX, maxY } };
  }

  function pointInRing(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0];
      const yi = pts[i][1];
      const xj = pts[j][0];
      const yj = pts[j][1];
      const intersects = ((yi > y) !== (yj > y)) &&
        (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersects) inside = !inside;
    }
    return inside;
  }

  function pointInBBox(x, y, bbox) {
    return bbox && x >= bbox.minX && x <= bbox.maxX && y >= bbox.minY && y <= bbox.maxY;
  }

  class CountryHitTester {
    constructor(repository) {
      this.repository = repository || null;
      this.mapSize = DEFAULT_MAP_SIZE;
      this._entries = null;
      this._loadingPromise = null;
      this._disposed = false;
    }

    isReady() {
      return Array.isArray(this._entries);
    }

    _buildIndex(index, outlines) {
      if (!index || !index.countries || !outlines || !Array.isArray(outlines.features)) {
        return null;
      }

      const byId = Object.create(null);
      for (let i = 0; i < outlines.features.length; i++) {
        const f = outlines.features[i];
        if (f && f.id && f.type === 'CountryLandOutline' && f.isClosed === true) {
          byId[f.id] = f;
        }
      }

      const mapSize = this.mapSize;
      const entries = [];
      const keys = Object.keys(index.countries);

      for (let k = 0; k < keys.length; k++) {
        const country = index.countries[keys[k]];
        if (!country || !Array.isArray(country.outlineIds) || !country.outlineIds.length) continue;

        const unwrappedFeatures = [];
        let countryArea = 0;
        let minY = Infinity;
        let maxY = -Infinity;

        for (let o = 0; o < country.outlineIds.length; o++) {
          const feature = byId[country.outlineIds[o]];
          if (!feature || !Array.isArray(feature.rings)) continue;

          const rings = [];
          let fMinX = Infinity;
          let fMaxX = -Infinity;
          let fMinY = Infinity;
          let fMaxY = -Infinity;

          for (let r = 0; r < feature.rings.length; r++) {
            const unwrapped = unwrapRing(feature.rings[r], mapSize);
            if (!unwrapped) continue;
            rings.push(unwrapped);
            if (unwrapped.bbox.minX < fMinX) fMinX = unwrapped.bbox.minX;
            if (unwrapped.bbox.maxX > fMaxX) fMaxX = unwrapped.bbox.maxX;
            if (unwrapped.bbox.minY < fMinY) fMinY = unwrapped.bbox.minY;
            if (unwrapped.bbox.maxY > fMaxY) fMaxY = unwrapped.bbox.maxY;
          }

          if (!rings.length || !Number.isFinite(fMinX)) continue;
          const bbox = { minX: fMinX, minY: fMinY, maxX: fMaxX, maxY: fMaxY };
          countryArea += Math.max(1, (fMaxX - fMinX) * (fMaxY - fMinY));
          if (fMinY < minY) minY = fMinY;
          if (fMaxY > maxY) maxY = fMaxY;
          unwrappedFeatures.push({ bbox, rings });
        }

        if (!unwrappedFeatures.length) continue;
        entries.push({
          iso3: String(country.iso3 || keys[k]).trim().toUpperCase(),
          iso2: country.iso2 || '',
          name: country.name || '',
          nameLong: country.nameLong || country.name || '',
          nameAr: country.nameAr || '',
          label: Array.isArray(country.label) ? country.label : null,
          features: unwrappedFeatures,
          minY,
          maxY,
          bboxArea: countryArea
        });
      }

      // Smallest bounding-box area first so enclaves (e.g., LSO inside ZAF) win
      entries.sort((a, b) => a.bboxArea - b.bboxArea);
      return entries;
    }

    ensureLoadedSync() {
      if (this._disposed) return false;
      if (Array.isArray(this._entries)) return true;
      if (!this.repository || typeof this.repository.loadDataset !== 'function') return false;
      const index = this.repository.loadDataset('vectors/country-index-10m.json');
      const outlines = this.repository.loadDataset('vectors/country-outlines-10m.json');
      const built = this._buildIndex(index, outlines);
      if (built) {
        this._entries = built;
        return true;
      }
      return false;
    }

    ensureLoaded() {
      if (this._disposed) return Promise.resolve(false);
      if (Array.isArray(this._entries)) return Promise.resolve(true);
      if (this._loadingPromise) return this._loadingPromise;
      if (!this.repository) return Promise.resolve(false);

      if (typeof this.repository.loadDatasetAsync !== 'function') {
        return Promise.resolve(this.ensureLoadedSync());
      }

      this._loadingPromise = Promise.all([
        this.repository.loadDatasetAsync('vectors/country-index-10m.json', { maxBytes: 1024 * 1024 }),
        this.repository.loadDatasetAsync('vectors/country-outlines-10m.json', { maxBytes: 8 * 1024 * 1024 })
      ]).then(([index, outlines]) => {
        this._loadingPromise = null;
        if (this._disposed) return false;
        const built = this._buildIndex(index, outlines);
        if (built) {
          this._entries = built;
          return true;
        }
        return false;
      }, () => {
        this._loadingPromise = null;
        return false;
      });

      return this._loadingPromise;
    }

    hitTestWorldPoint(wx, wy) {
      if (this._disposed || !Array.isArray(this._entries)) return null;
      if (!Number.isFinite(wx) || !Number.isFinite(wy)) return null;

      const mapSize = this.mapSize;
      const normX = ((wx % mapSize) + mapSize) % mapSize;
      const xCandidates = [normX, normX + mapSize, normX - mapSize];

      for (let i = 0; i < this._entries.length; i++) {
        const entry = this._entries[i];
        if (wy < entry.minY || wy > entry.maxY) continue;

        for (let f = 0; f < entry.features.length; f++) {
          const feat = entry.features[f];
          if (wy < feat.bbox.minY || wy > feat.bbox.maxY) continue;

          for (let c = 0; c < xCandidates.length; c++) {
            const tx = xCandidates[c];
            if (!pointInBBox(tx, wy, feat.bbox)) continue;

            // Even-odd parity across rings of this feature supports holes cleanly
            let parity = false;
            for (let r = 0; r < feat.rings.length; r++) {
              const ringObj = feat.rings[r];
              if (!pointInBBox(tx, wy, ringObj.bbox)) continue;
              if (pointInRing(tx, wy, ringObj.pts)) parity = !parity;
            }
            if (parity) {
              return {
                iso3: entry.iso3,
                iso2: entry.iso2,
                name: entry.name,
                nameLong: entry.nameLong,
                nameAr: entry.nameAr,
                label: entry.label
              };
            }
          }
        }
      }
      return null;
    }

    hitTestLatLng(lat, lng) {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      if (typeof MercatorProjection === 'undefined' || typeof MercatorProjection.latLngToWorldPoint !== 'function') {
        return null;
      }
      const pt = MercatorProjection.latLngToWorldPoint(lat, lng, 10, 256);
      if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
      return this.hitTestWorldPoint(pt.x, pt.y);
    }

    hitTestScreenPoint(screenX, screenY, viewport) {
      if (this._disposed || !viewport || typeof viewport.screenToLatLng !== 'function') return null;
      if (!Array.isArray(this._entries)) {
        this.ensureLoaded();
        return null;
      }
      if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return null;
      const geo = viewport.screenToLatLng(screenX, screenY);
      if (!geo || !Number.isFinite(geo.lat) || !Number.isFinite(geo.lng)) return null;
      return this.hitTestLatLng(geo.lat, geo.lng);
    }

    dispose() {
      this._disposed = true;
      this._entries = null;
      this._loadingPromise = null;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CountryHitTester;
  }
  if (typeof window !== 'undefined') {
    window.CountryHitTester = CountryHitTester;
  }
})();

