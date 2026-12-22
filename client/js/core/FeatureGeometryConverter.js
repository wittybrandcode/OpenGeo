/** Feature Manager — GeoJSON Geometry & Bounds Conversion Mixin (Ring 1: 07-feature-registry) */
(function () {
  'use strict';

  const FeatureGeometryConverter = {
  payloadToGeoJSONFeatures(payload, item = {}) {
    if (!payload || typeof payload !== 'object') return [];
    if (Array.isArray(payload.features) && payload.features.length && payload.features[0] && payload.features[0].geometry) {
      return payload.features;
    }
    const result = [];
    const layers = Array.isArray(payload.layers) ? payload.layers : [];
    for (let l = 0; l < layers.length; l++) {
      const layer = layers[l];
      const feats = Array.isArray(layer.features) ? layer.features : [];
      for (let f = 0; f < feats.length; f++) {
        const feat = feats[f];
        if (!feat || !Array.isArray(feat.rings) || !feat.rings.length) continue;
        const isClosed = feat.isClosed !== false && layer.isClosed !== false;
        if (!isClosed) {
          const lines = [];
          for (let r = 0; r < feat.rings.length; r++) {
            const ring = feat.rings[r];
            if (!Array.isArray(ring) || ring.length < 2) continue;
            const geoLine = [];
            for (let p = 0; p < ring.length; p++) {
              const pt = ring[p];
              if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
              const ll = this._worldPointToLatLng(pt[0], pt[1]);
              geoLine.push([Number(ll.lng.toFixed(6)), Number(ll.lat.toFixed(6))]);
            }
            if (geoLine.length >= 2) lines.push(geoLine);
          }
          if (lines.length) {
            result.push({
              type: 'Feature',
              properties: {
                name: feat.name || item.name || payload.displayName || payload.layerName || 'Vector Line',
                id: feat.id || item.id || payload.featureId
              },
              geometry: lines.length === 1
                ? { type: 'LineString', coordinates: lines[0] }
                : { type: 'MultiLineString', coordinates: lines }
            });
          }
          continue;
        }

        const convertedRings = [];
        for (let r = 0; r < feat.rings.length; r++) {
          const ring = feat.rings[r];
          if (!Array.isArray(ring) || ring.length < 2) continue;
          const geoRing = [];
          for (let p = 0; p < ring.length; p++) {
            const pt = ring[p];
            if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
            const ll = this._worldPointToLatLng(pt[0], pt[1]);
            geoRing.push([Number(ll.lng.toFixed(6)), Number(ll.lat.toFixed(6))]);
          }
          if (geoRing.length >= 3) {
            const first = geoRing[0];
            const last = geoRing[geoRing.length - 1];
            if (first[0] !== last[0] || first[1] !== last[1]) {
              geoRing.push([first[0], first[1]]);
            }
            const area = Math.abs(this._geoRingSignedArea(geoRing));
            if (geoRing.length >= 4 && area > 0) {
              convertedRings.push({ ring: geoRing, area });
            }
          }
        }
        if (!convertedRings.length) continue;

        // Sort largest-first so exterior boundaries are processed before interior holes/islands
        convertedRings.sort((a, b) => b.area - a.area);
        const polygons = [];
        const acceptedRings = [];
        for (let i = 0; i < convertedRings.length; i++) {
          const candidate = convertedRings[i].ring;
          const samplePt = this._getRingSamplePoint(candidate);
          let containingDepth = 0;
          let hostPolygonIndex = -1;
          for (let j = 0; j < acceptedRings.length; j++) {
            if (this._isPointInGeoRing(samplePt, acceptedRings[j].ring)) {
              containingDepth++;
              if (acceptedRings[j].polyIndex >= 0 && acceptedRings[j].isOuter) {
                hostPolygonIndex = acceptedRings[j].polyIndex;
              }
            }
          }
          if (containingDepth % 2 === 1 && hostPolygonIndex >= 0) {
            polygons[hostPolygonIndex].push(candidate);
            acceptedRings.push({ ring: candidate, isOuter: false, polyIndex: hostPolygonIndex });
          } else {
            const newPolyIdx = polygons.length;
            polygons.push([candidate]);
            acceptedRings.push({ ring: candidate, isOuter: true, polyIndex: newPolyIdx });
          }
        }

        if (polygons.length) {
          result.push({
            type: 'Feature',
            properties: {
              name: feat.name || item.name || payload.displayName || payload.layerName || 'Vector Feature',
              id: feat.id || item.id || payload.featureId
            },
            geometry: polygons.length === 1
              ? { type: 'Polygon', coordinates: polygons[0] }
              : { type: 'MultiPolygon', coordinates: polygons }
          });
        }
      }
    }
    return result;
  },

  _geoRingSignedArea(ring) {
    let sum = 0;
    for (let i = 0, len = ring.length, j = len - 1; i < len; j = i++) {
      sum += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
    }
    return sum / 2;
  },

  _getRingSamplePoint(ring) {
    if (!Array.isArray(ring) || ring.length < 3) return ring && ring[0];
    const n = ring.length - 1;
    // Try centroids of consecutive triplets (ear triangles) to locate a guaranteed interior point
    for (let i = 0; i < n; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % n];
      const c = ring[(i + 2) % n];
      if (!a || !b || !c) continue;
      const candidate = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
      if (this._isPointInGeoRing(candidate, ring)) return candidate;
    }
    // Fallback to opposing vertex midpoint
    const mid = [(ring[0][0] + ring[Math.floor(n / 2)][0]) / 2, (ring[0][1] + ring[Math.floor(n / 2)][1]) / 2];
    if (this._isPointInGeoRing(mid, ring)) return mid;
    return ring[0];
  },

  _isPointInGeoRing(point, ring) {
    const x = point[0];
    const y = point[1];
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  },

  _worldPointToLatLng(wx, wy) {
    if (typeof MercatorProjection !== 'undefined') {
      return MercatorProjection.worldPointToLatLng(wx, wy, 10, 256);
    }
    const worldSize = 262144;
    const lng = (wx / worldSize) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / worldSize;
    return { lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lng };
  },

  /**
   * Merges selected vector map layers into a new unified bloc layer in AE.
   * Non-destructive: original source maps remain intact in registry and AE.
   */

  _boundsFromPayload(payload) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    (payload.layers || []).forEach(layer => (layer.features || []).forEach(feature => (feature.rings || []).forEach(ring => ring.forEach(point => {
      if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return;
      minX = Math.min(minX, point[0]); maxX = Math.max(maxX, point[0]); minY = Math.min(minY, point[1]); maxY = Math.max(maxY, point[1]);
    }))));
    if (!Number.isFinite(minX)) return null;
    const northWest = MercatorProjection.worldPointToLatLng(minX, minY, 10, 256);
    const southEast = MercatorProjection.worldPointToLatLng(maxX, maxY, 10, 256);
    return [southEast.lat, northWest.lat, northWest.lng, southEast.lng];
  },

  _anchorFromPayload(payload) {
    const bounds = this._boundsFromPayload(payload);
    return bounds ? { lat: (bounds[0] + bounds[1]) / 2, lng: (bounds[2] + bounds[3]) / 2 } : null;
  }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FeatureGeometryConverter };
  }
  if (typeof window !== 'undefined') {
    window.FeatureGeometryConverter = FeatureGeometryConverter;
  }
})();
