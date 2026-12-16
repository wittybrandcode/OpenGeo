/**
 * OpenGeo — GeoJSONSceneMatcher (Ring 2: 09-geojson-studio)
 *
 * Pure geometric matcher that identifies which GeoJSON regions intersect or
 * contain active project Route Arcs, Ground Paths, and Spatial Pins supplied
 * via `SystemContext.scene.getActiveSceneGeoPrimitives()`.
 */
(function () {
  'use strict';

  function pointInRing(x, y, ring) {
    if (!Array.isArray(ring) || ring.length < 3) return false;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = Number(ring[i][0]), yi = Number(ring[i][1]);
      const xj = Number(ring[j][0]), yj = Number(ring[j][1]);
      const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointInPolygonRings(lng, lat, rings) {
    if (!Array.isArray(rings) || !rings.length) return false;
    if (!pointInRing(lng, lat, rings[0])) return false;
    for (let h = 1; h < rings.length; h++) {
      if (pointInRing(lng, lat, rings[h])) return false;
    }
    return true;
  }

  function computeGeomBBox(geom) {
    if (!geom || !geom.coordinates) return null;
    let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
    const visit = (c) => {
      if (!Array.isArray(c)) return;
      if (typeof c[0] === 'number' && typeof c[1] === 'number') {
        if (c[0] < minLng) minLng = c[0];
        if (c[0] > maxLng) maxLng = c[0];
        if (c[1] < minLat) minLat = c[1];
        if (c[1] > maxLat) maxLat = c[1];
      } else {
        for (let i = 0; i < c.length; i++) visit(c[i]);
      }
    };
    visit(geom.coordinates);
    return Number.isFinite(minLng) ? [minLng, minLat, maxLng, maxLat] : null;
  }

  function pointHitsGeometry(lng, lat, geom, bbox) {
    if (!geom || !geom.coordinates) return false;
    if (bbox && (lng < bbox[0] - 0.15 || lng > bbox[2] + 0.15 || lat < bbox[1] - 0.15 || lat > bbox[3] + 0.15)) {
      return false;
    }
    const type = geom.type;
    if (type === 'Polygon') {
      return pointInPolygonRings(lng, lat, geom.coordinates);
    }
    if (type === 'MultiPolygon') {
      for (let i = 0; i < geom.coordinates.length; i++) {
        if (pointInPolygonRings(lng, lat, geom.coordinates[i])) return true;
      }
      return false;
    }
    if (type === 'Point') {
      return Math.hypot(lng - Number(geom.coordinates[0]), lat - Number(geom.coordinates[1])) <= 0.35;
    }
    if (type === 'LineString' || type === 'MultiLineString' || type === 'MultiPoint') {
      const coords = type === 'MultiLineString' ? geom.coordinates.flat() : geom.coordinates;
      for (let i = 0; i < coords.length; i++) {
        if (Math.hypot(lng - Number(coords[i][0]), lat - Number(coords[i][1])) <= 0.35) return true;
      }
    }
    return false;
  }

  function sampleScenePoints(scenePrimitives) {
    const pts = [];
    if (!scenePrimitives || typeof scenePrimitives !== 'object') return pts;
    const rawPts = Array.isArray(scenePrimitives.points) ? scenePrimitives.points : [];
    for (let i = 0; i < rawPts.length; i++) {
      const p = rawPts[i];
      if (p && Number.isFinite(Number(p.lng)) && Number.isFinite(Number(p.lat))) {
        pts.push([Number(p.lng), Number(p.lat)]);
      }
    }
    const lines = Array.isArray(scenePrimitives.polylines) ? scenePrimitives.polylines : [];
    for (let i = 0; i < lines.length; i++) {
      const coords = lines[i] && Array.isArray(lines[i].coords) ? lines[i].coords : [];
      if (coords.length < 2) continue;
      // Include vertices plus 3 interpolated mid-samples per segment for crisp polygon detection
      for (let k = 0; k < coords.length; k++) {
        const a = coords[k];
        if (!Array.isArray(a)) continue;
        pts.push([Number(a[0]), Number(a[1])]);
        if (k + 1 < coords.length && Array.isArray(coords[k + 1])) {
          const b = coords[k + 1];
          for (let s = 1; s <= 3; s++) {
            const f = s / 4;
            pts.push([Number(a[0]) + (Number(b[0]) - Number(a[0])) * f, Number(a[1]) + (Number(b[1]) - Number(a[1])) * f]);
          }
        }
      }
    }
    return pts;
  }

  function findMatchingFeatures(features, scenePrimitives) {
    const matchedIndices = [];
    if (!Array.isArray(features) || !features.length) return matchedIndices;
    const probePts = sampleScenePoints(scenePrimitives);
    if (!probePts.length) return matchedIndices;

    for (let i = 0; i < features.length; i++) {
      const item = features[i];
      const geom = item && item.rawFeature ? item.rawFeature.geometry : (item && item.geometry);
      if (!geom) continue;
      const bbox = computeGeomBBox(geom);
      if (!bbox) continue;
      for (let p = 0; p < probePts.length; p++) {
        if (pointHitsGeometry(probePts[p][0], probePts[p][1], geom, bbox)) {
          matchedIndices.push(i);
          break;
        }
      }
    }
    return matchedIndices;
  }

  const GeoJSONSceneMatcher = {
    pointInRing,
    pointHitsGeometry,
    findMatchingFeatures
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GeoJSONSceneMatcher };
  }
  if (typeof window !== 'undefined') {
    window.GeoJSONSceneMatcher = GeoJSONSceneMatcher;
  }
})();

