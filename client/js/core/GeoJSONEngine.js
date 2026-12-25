/**
 * OpenGeo GeoJSON Engine (v1.1.0)
 * Mathematical, topological and spatial processing engine for uploaded GeoJSON datasets.
 * Implements:
 * 1. Curated Palette & Simplestyle metadata extraction
 * 2. Topological Grid Snapping & Sliver Hole Removal for seamless country/bloc unions
 * 3. Douglas-Peucker simplification in projected Web Mercator space (MAP_SIZE = 262144)
 * 4. Polylabel visual pole interior grid search for concave/island text label placement
 * 5. Automatic camera framing calculator
 */

(function (root, factory) {
  'use strict';
  const instance = factory();
  if (typeof root !== 'undefined' && root) {
    root.GeoJSONEngine = instance;
  }
  if (typeof window !== 'undefined' && window) {
    window.GeoJSONEngine = instance;
  }
  if (typeof global !== 'undefined' && global) {
    global.GeoJSONEngine = instance;
  }
  if (typeof globalThis !== 'undefined' && globalThis) {
    globalThis.GeoJSONEngine = instance;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = instance;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAP_SIZE = 262144;

  const OPENGEO_CURATED_PALETTE = [
    '#10b981', // Emerald
    '#3b82f6', // Royal Blue
    '#f43f5e', // Rose Crimson
    '#f59e0b', // Amber Gold
    '#8b5cf6', // Vivid Violet
    '#06b6d4', // Cyan Teal
    '#ec4899', // Magenta Pink
    '#84cc16', // Lime Green
    '#f97316', // Deep Orange
    '#6366f1'  // Indigo
  ];

  function clampNumber(val, min, max) {
    const num = Number(val);
    if (!Number.isFinite(num)) return min;
    return Math.max(min, Math.min(max, num));
  }

  function normalizeHexColor(input, fallback) {
    if (!input || typeof input !== 'string') return fallback || '#10b981';
    const clean = input.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toLowerCase();
    if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
      return ('#' + clean[1] + clean[1] + clean[2] + clean[2] + clean[3] + clean[3]).toLowerCase();
    }
    return fallback || '#10b981';
  }

  function hexToRgb01(hex) {
    const clean = normalizeHexColor(hex, '#ffffff').replace('#', '');
    const r = parseInt(clean.substring(0, 2), 16) / 255;
    const g = parseInt(clean.substring(2, 4), 16) / 255;
    const b = parseInt(clean.substring(4, 6), 16) / 255;
    return [r, g, b];
  }

  function countGeometryVertices(geometry) {
    if (!geometry) return 0;
    if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
      let total = 0;
      for (let i = 0; i < geometry.geometries.length; i++) {
        total += countGeometryVertices(geometry.geometries[i]);
      }
      return total;
    }
    if (!geometry.coordinates) return 0;
    let count = 0;
    function walk(coords) {
      if (!Array.isArray(coords) || coords.length === 0) return;
      if (typeof coords[0] === 'number') {
        count += 1;
        return;
      }
      for (let i = 0; i < coords.length; i++) walk(coords[i]);
    }
    walk(geometry.coordinates);
    return count;
  }

  function resolveFeatureMetadata(feature, index, options = {}) {
    const props = (feature && feature.properties) || {};
    const name = String(
      props.name_ar || props['name:ar'] || props.NAME_AR ||
      props.name || props.NAME || props.Name ||
      props.admin || props.ADMIN || props.SOVEREIGNT ||
      props.title || props.label || props.id ||
      `Feature ${index + 1}`
    ).trim();

    const isoCode = String(
      props.iso_a2 || props.ISO_A2 || props.iso_a3 || props.ISO_A3 || props.adm0_a3 || ''
    ).trim().toUpperCase();

    const activeCat = (options && Array.isArray(options.palette) && options.palette.length) ? options.palette : OPENGEO_CURATED_PALETTE;
    const defaultColor = activeCat[index % activeCat.length];
    const defaultStroke = (options && options.strokeColor) || '#ffffff';
    const fillColor = normalizeHexColor(props.fill || props.fillColor || props['fill-color'] || props.color, defaultColor);
    const strokeColor = normalizeHexColor(props.stroke || props.strokeColor || props['stroke-color'], defaultStroke);
    const fillOpacity = clampNumber(
      (props['fill-opacity'] !== undefined && props['fill-opacity'] !== null && Number.isFinite(Number(props['fill-opacity'])))
        ? Number(props['fill-opacity']) * 100
        : 65,
      0,
      100
    );
    const strokeWidth = clampNumber(props['stroke-width'] !== undefined ? props['stroke-width'] : 2.5, 0.01, 20);

    return {
      id: (feature && feature.id !== undefined && feature.id !== null && feature.id !== '')
        ? feature.id
        : `feat_${index}_${Date.now()}`,
      index,
      name,
      isoCode,
      geometryType: feature && feature.geometry ? feature.geometry.type : 'Unknown',
      vertexCount: countGeometryVertices(feature && feature.geometry),
      selected: true,
      fillColor,
      strokeColor,
      fillOpacity,
      strokeWidth
    };
  }

  // --- Topological Grid Snapping & Sliver Hole Removal ---

  function snapFeatureCoordinates(feature, precision) {
    if (!feature || !feature.geometry) return feature;
    const prec = precision || 1e-4;
    const decimals = Math.max(0, Math.min(10, Math.round(-Math.log10(prec))));
    const clone = JSON.parse(JSON.stringify(feature));
    function snapCoords(coords) {
      if (!Array.isArray(coords)) return coords;
      if (typeof coords[0] === 'number') {
        const x = Math.round(coords[0] / prec) * prec;
        const y = Math.round(coords[1] / prec) * prec;
        return [
          Number(x.toFixed(decimals)),
          Number(y.toFixed(decimals))
        ];
      }
      return coords.map(snapCoords);
    }
    clone.geometry.coordinates = snapCoords(clone.geometry.coordinates);

    // Clean consecutive duplicates in each ring to prevent degenerate segments in polygon-clipping
    function cleanRingDuplicates(ring) {
      if (!Array.isArray(ring) || ring.length < 2) return ring;
      const clean = [ring[0]];
      for (let i = 1; i < ring.length; i++) {
        const curr = ring[i];
        const prev = clean[clean.length - 1];
        if (curr[0] !== prev[0] || curr[1] !== prev[1]) {
          clean.push(curr);
        }
      }
      if (clean.length > 2) {
        const first = clean[0];
        const last = clean[clean.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) {
          clean.push([first[0], first[1]]);
        }
      }
      return clean;
    }

    if (clone.geometry.type === 'Polygon') {
      clone.geometry.coordinates = clone.geometry.coordinates.map(cleanRingDuplicates);
    } else if (clone.geometry.type === 'MultiPolygon') {
      clone.geometry.coordinates = clone.geometry.coordinates.map(poly => poly.map(cleanRingDuplicates));
    }

    return clone;
  }

  function signedRingArea(ring) {
    if (!Array.isArray(ring) || ring.length < 3) return 0;
    let area = 0;
    for (let i = 0, len = ring.length, j = len - 1; i < len; j = i++) {
      area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
    }
    return area / 2;
  }

  function ringPerimeter(ring) {
    if (!Array.isArray(ring) || ring.length < 2) return 0;
    let p = 0;
    for (let i = 1; i < ring.length; i++) {
      const dx = ring[i][0] - ring[i - 1][0];
      const dy = ring[i][1] - ring[i - 1][1];
      p += Math.sqrt(dx * dx + dy * dy);
    }
    return p;
  }

  function cleanInternalSliverHoles(feature, removeSlivers, maxSliverRatio) {
    if (!removeSlivers || !feature || !feature.geometry) return feature;
    const geom = feature.geometry;
    const ratioThreshold = maxSliverRatio || 0.015;

    function filterPolygonRings(rings) {
      if (!Array.isArray(rings) || rings.length <= 1) return rings;
      const outerRing = rings[0];
      const outerArea = Math.abs(signedRingArea(outerRing));
      if (outerArea <= 0) return [outerRing];

      const keptHoles = rings.slice(1).filter(hole => {
        const holeArea = Math.abs(signedRingArea(hole));
        const perimeter = ringPerimeter(hole);
        const compactness = perimeter > 0 ? (4 * Math.PI * holeArea) / (perimeter * perimeter) : 0;
        // Drop only true slivers (BOTH tiny AND thin); keep legitimate enclaves and large lakes
        return (holeArea / outerArea) > ratioThreshold || compactness > 0.08;
      });
      return [outerRing].concat(keptHoles);
    }

    if (geom.type === 'Polygon') {
      geom.coordinates = filterPolygonRings(geom.coordinates);
    } else if (geom.type === 'MultiPolygon') {
      geom.coordinates = geom.coordinates.map(filterPolygonRings);
    }
    return feature;
  }

  function combineIntoMultiPolygonFallback(f1, f2) {
    const coords1 = f1.geometry.type === 'Polygon' ? [f1.geometry.coordinates] : f1.geometry.coordinates;
    const coords2 = f2.geometry.type === 'Polygon' ? [f2.geometry.coordinates] : f2.geometry.coordinates;
    return {
      type: 'Feature',
      properties: Object.assign({}, f1.properties, f2.properties),
      geometry: {
        type: 'MultiPolygon',
        coordinates: coords1.concat(coords2)
      }
    };
  }

  function resolveTurfUnion() {
    if (typeof window !== 'undefined' && window.turf && typeof window.turf.union === 'function') {
      return window.turf;
    }
    if (typeof global !== 'undefined' && global.turf && typeof global.turf.union === 'function') {
      return global.turf;
    }
    if (typeof globalThis !== 'undefined' && globalThis.turf && typeof globalThis.turf.union === 'function') {
      return globalThis.turf;
    }
    if (typeof self !== 'undefined' && self.turf && typeof self.turf.union === 'function') {
      return self.turf;
    }
    if (typeof turf !== 'undefined' && typeof turf.union === 'function') {
      return turf;
    }
    const req = typeof module !== 'undefined' && module.require ? module.require.bind(module) : (typeof require === 'function' ? require : null);
    if (req) {
      try {
        const unionPkg = ['@turf', 'union'].join('/');
        const turfUnionModule = req(unionPkg);
        const unionFn = (turfUnionModule && turfUnionModule.union) ||
          (turfUnionModule && turfUnionModule.default) ||
          (typeof turfUnionModule === 'function' ? turfUnionModule : null);
        if (unionFn) {
          return { union: unionFn };
        }
      } catch (err) {}
      try {
        const path = req('path');
        const localTurf = req(path.resolve(__dirname, '../../lib/turf.min.js'));
        if (localTurf && typeof localTurf.union === 'function') {
          return localTurf;
        }
      } catch (e2) {}
    }
    return null;
  }

  function mergeFeaturesAsUnifiedBloc(selectedFeatures, options) {
    const opts = options || {};
    const snapPrecision = opts.snapPrecision || 1e-4;
    const removeSlivers = opts.removeInternalSlivers !== false;
    const maxSliverRatio = opts.maxSliverAreaRatio || 0.015;

    const extractedPolygons = [];
    const extractPolys = (geom, props) => {
      if (!geom) return;
      if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
        for (let i = 0; i < geom.geometries.length; i++) extractPolys(geom.geometries[i], props);
      } else if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') {
        extractedPolygons.push({ type: 'Feature', properties: props || {}, geometry: geom });
      }
    };
    for (let i = 0; i < (selectedFeatures || []).length; i++) {
      const f = selectedFeatures[i];
      if (f && f.geometry) extractPolys(f.geometry, f.properties);
    }

    const polygonFeatures = extractedPolygons
      .map(f => snapFeatureCoordinates(f, snapPrecision))
      .map(f => {
        if (!f || !f.geometry) return null;
        if (f.geometry.type === 'Polygon') {
          const validRings = (f.geometry.coordinates || []).filter(
            r => Array.isArray(r) && r.length >= 4 && Math.abs(signedRingArea(r)) > 1e-9
          );
          if (!validRings.length || f.geometry.coordinates[0] !== validRings[0]) return null;
          return { ...f, geometry: { type: 'Polygon', coordinates: validRings } };
        }
        if (f.geometry.type === 'MultiPolygon') {
          const validPolys = (f.geometry.coordinates || [])
            .map(poly => {
              if (!Array.isArray(poly) || !poly.length) return null;
              const validRings = poly.filter(r => Array.isArray(r) && r.length >= 4 && Math.abs(signedRingArea(r)) > 1e-9);
              if (!validRings.length || poly[0] !== validRings[0]) return null;
              return validRings;
            })
            .filter(Boolean);
          if (!validPolys.length) return null;
          return validPolys.length === 1
            ? { ...f, geometry: { type: 'Polygon', coordinates: validPolys[0] } }
            : { ...f, geometry: { type: 'MultiPolygon', coordinates: validPolys } };
        }
        return null;
      })
      .filter(Boolean);

    if (polygonFeatures.length === 0) return null;
    if (polygonFeatures.length === 1) {
      return cleanInternalSliverHoles(polygonFeatures[0], removeSlivers, maxSliverRatio);
    }

    const turf = resolveTurfUnion();
    if (turf && typeof turf.union === 'function') {
      try {
        // Turf v7: pass all polygon features in a single FeatureCollection
        const fc = { type: 'FeatureCollection', features: polygonFeatures };
        const unionResult = turf.union(fc);
        if (unionResult && unionResult.geometry) {
          return cleanInternalSliverHoles(unionResult, removeSlivers, maxSliverRatio);
        }
      } catch (uErr) {
        // If bulk multi-geometry union fails, union iteratively pair by pair
        try {
          let accum = polygonFeatures[0];
          for (let i = 1; i < polygonFeatures.length; i++) {
            const pairFC = { type: 'FeatureCollection', features: [accum, polygonFeatures[i]] };
            const pairRes = turf.union(pairFC);
            if (pairRes && pairRes.geometry) accum = pairRes;
          }
          if (accum && accum.geometry) {
            return cleanInternalSliverHoles(accum, removeSlivers, maxSliverRatio);
          }
        } catch (pairErr) {}
      }
    }

    // Fallback if turf is unavailable
    let merged = polygonFeatures[0];
    for (let i = 1; i < polygonFeatures.length; i++) {
      merged = combineIntoMultiPolygonFallback(merged, polygonFeatures[i]);
    }
    return cleanInternalSliverHoles(merged, removeSlivers, maxSliverRatio);
  }

  // --- Douglas-Peucker Simplification in Projected Web Mercator Space ---

  function getSqSegDist(p, p1, p2) {
    let x = p1[0], y = p1[1];
    let dx = p2[0] - x, dy = p2[1] - y;
    if (dx !== 0 || dy !== 0) {
      const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) { x = p2[0]; y = p2[1]; }
      else if (t > 0) { x += dx * t; y += dy * t; }
    }
    dx = p[0] - x;
    dy = p[1] - y;
    return dx * dx + dy * dy;
  }

  function douglasPeucker(points, sqTolerance) {
    const len = points.length;
    if (len <= 2) return points;
    const markers = new Uint8Array(len);
    let first = 0;
    let last = len - 1;
    const stack = [];
    const newPoints = [];
    markers[first] = markers[last] = 1;

    while (last) {
      let maxSqDist = 0;
      let index = 0;
      for (let i = first + 1; i < last; i++) {
        const sqDist = getSqSegDist(points[i], points[first], points[last]);
        if (sqDist > maxSqDist) {
          index = i;
          maxSqDist = sqDist;
        }
      }
      if (maxSqDist > sqTolerance) {
        markers[index] = 1;
        stack.push(first, index, index, last);
      }
      last = stack.pop();
      first = stack.pop();
    }

    for (let i = 0; i < len; i++) {
      if (markers[i]) newPoints.push(points[i]);
    }
    return newPoints;
  }

  function simplifyMercatorRing(ring, toleranceWorldUnits) {
    if (!Array.isArray(ring) || ring.length <= 4 || !toleranceWorldUnits || toleranceWorldUnits <= 0) {
      return ring;
    }
    const sqTolerance = toleranceWorldUnits * toleranceWorldUnits;
    const isClosed = (ring.length > 1 &&
      ring[0][0] === ring[ring.length - 1][0] &&
      ring[0][1] === ring[ring.length - 1][1]);

    const openPoints = isClosed ? ring.slice(0, ring.length - 1) : ring.slice();
    const simplified = douglasPeucker(openPoints, sqTolerance);
    if (simplified.length < 3) return ring;
    if (isClosed) {
      simplified.push([simplified[0][0], simplified[0][1]]);
    }
    return simplified;
  }

  // --- Visual Interior Grid Search (Polylabel / Pole of Inaccessibility) ---

  function isPointInRing(x, y, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointToRingDistSq(px, py, ring) {
    let minDistSq = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const dSq = getSqSegDist([px, py], ring[j], ring[i]);
      if (dSq < minDistSq) minDistSq = dSq;
    }
    return minDistSq;
  }

  function projectLonLatToMercator(lon, lat) {
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
    const rad = (safeLat * Math.PI) / 180;
    const mN = Math.log(Math.tan(Math.PI / 4 + rad / 2));
    const normLon = ((((Number(lon) || 0) + 180) % 360) + 360) % 360 - 180;
    return [
      ((normLon + 180) / 360) * MAP_SIZE,
      ((1 - mN / Math.PI) / 2) * MAP_SIZE
    ];
  }

  function unprojectMercatorToLonLat(mx, my) {
    const wrappedX = ((mx % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
    const lon = (wrappedX / MAP_SIZE) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * my) / MAP_SIZE;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lon, lat: Math.max(-85.05112878, Math.min(85.05112878, lat)) };
  }

  function projectRingToContinuousMercator(ring, refX) {
    if (!Array.isArray(ring) || !ring.length) return [];
    const halfWorld = MAP_SIZE / 2;
    const out = [];
    let prevX = refX !== undefined ? refX : null;
    for (let i = 0; i < ring.length; i++) {
      const pt = ring[i];
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const m = projectLonLatToMercator(pt[0], pt[1]);
      let x = m[0];
      if (prevX !== null) {
        while (x - prevX > halfWorld) x -= MAP_SIZE;
        while (x - prevX < -halfWorld) x += MAP_SIZE;
      }
      prevX = x;
      out.push([x, m[1]]);
    }
    return out;
  }

  function computeMercatorLineMidpoint(coords) {
    const pts = projectRingToContinuousMercator(coords);
    if (!pts.length) return null;
    if (pts.length === 1) return unprojectMercatorToLonLat(pts[0][0], pts[0][1]);
    let totalLen = 0;
    const segLens = [];
    for (let i = 1; i < pts.length; i++) {
      const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      segLens.push(len);
      totalLen += len;
    }
    if (totalLen <= 0) {
      const mid = pts[Math.floor(pts.length / 2)];
      return unprojectMercatorToLonLat(mid[0], mid[1]);
    }
    const half = totalLen / 2;
    let acc = 0;
    for (let i = 0; i < segLens.length; i++) {
      const len = segLens[i];
      if (acc + len >= half && len > 0) {
        const t = (half - acc) / len;
        const mx = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t;
        const my = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t;
        return unprojectMercatorToLonLat(mx, my);
      }
      acc += len;
    }
    const last = pts[pts.length - 1];
    return unprojectMercatorToLonLat(last[0], last[1]);
  }

  function computeRingCentroid(ring) {
    if (!Array.isArray(ring) || ring.length < 3) return null;
    let area2 = 0, cx = 0, cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const x0 = ring[j][0], y0 = ring[j][1];
      const x1 = ring[i][0], y1 = ring[i][1];
      const cross = x0 * y1 - x1 * y0;
      area2 += cross;
      cx += (x0 + x1) * cross;
      cy += (y0 + y1) * cross;
    }
    if (Math.abs(area2) < 1e-9) return null;
    return [cx / (3 * area2), cy / (3 * area2)];
  }

  function computeFeatureVisualLabelPosition(geometry) {
    if (!geometry) return null;
    if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
      for (let gi = 0; gi < geometry.geometries.length; gi++) {
        const pos = computeFeatureVisualLabelPosition(geometry.geometries[gi]);
        if (pos) return pos;
      }
      return null;
    }
    if (geometry.type === 'Point') {
      if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2) return null;
      return { lon: geometry.coordinates[0], lat: geometry.coordinates[1] };
    }
    if (geometry.type === 'MultiPoint') {
      const coords = geometry.coordinates;
      if (!Array.isArray(coords) || coords.length === 0) return null;
      const mid = coords[Math.floor(coords.length / 2)];
      if (!Array.isArray(mid) || mid.length < 2) return null;
      return { lon: mid[0], lat: mid[1] };
    }
    if (geometry.type === 'LineString') {
      if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length === 0) return null;
      return computeMercatorLineMidpoint(geometry.coordinates);
    }
    if (geometry.type === 'MultiLineString') {
      const lines = Array.isArray(geometry.coordinates) ? geometry.coordinates : [];
      let bestLine = null;
      let bestLen = -1;
      for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        if (!Array.isArray(line) || !line.length) continue;
        const mPts = projectRingToContinuousMercator(line);
        let len = 0;
        for (let k = 1; k < mPts.length; k++) {
          len += Math.hypot(mPts[k][0] - mPts[k - 1][0], mPts[k][1] - mPts[k - 1][1]);
        }
        if (len > bestLen) {
          bestLen = len;
          bestLine = line;
        }
      }
      if (!bestLine || bestLine.length === 0) return null;
      return computeMercatorLineMidpoint(bestLine);
    }

    let bestMercOuter = null;
    let bestMercHoles = [];
    let maxArea = -1;

    const considerPolygon = (poly) => {
      if (!Array.isArray(poly) || !Array.isArray(poly[0]) || poly[0].length < 3) return;
      const mOuter = projectRingToContinuousMercator(poly[0]);
      if (mOuter.length < 3) return;
      const area = Math.abs(signedRingArea(mOuter));
      if (area > maxArea) {
        maxArea = area;
        bestMercOuter = mOuter;
        bestMercHoles = [];
        let outerMinX = Infinity, outerMaxX = -Infinity;
        for (let k = 0; k < mOuter.length; k++) {
          if (mOuter[k][0] < outerMinX) outerMinX = mOuter[k][0];
          if (mOuter[k][0] > outerMaxX) outerMaxX = mOuter[k][0];
        }
        const refX = (outerMinX + outerMaxX) / 2;
        for (let h = 1; h < poly.length; h++) {
          if (Array.isArray(poly[h]) && poly[h].length >= 3) {
            const mh = projectRingToContinuousMercator(poly[h], refX);
            if (mh.length >= 3) bestMercHoles.push(mh);
          }
        }
      }
    };

    if (geometry.type === 'Polygon' && Array.isArray(geometry.coordinates)) {
      considerPolygon(geometry.coordinates);
    } else if (geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates)) {
      for (let pi = 0; pi < geometry.coordinates.length; pi++) {
        considerPolygon(geometry.coordinates[pi]);
      }
    }
    if (!bestMercOuter || bestMercOuter.length < 3) return null;

    const isInsidePolygonWithHoles = (px, py) => {
      if (!isPointInRing(px, py, bestMercOuter)) return false;
      for (let h = 0; h < bestMercHoles.length; h++) {
        if (isPointInRing(px, py, bestMercHoles[h])) return false;
      }
      return true;
    };
    const minDistSqToBorders = (px, py) => {
      let dSq = pointToRingDistSq(px, py, bestMercOuter);
      for (let h = 0; h < bestMercHoles.length; h++) {
        const hd = pointToRingDistSq(px, py, bestMercHoles[h]);
        if (hd < dSq) dSq = hd;
      }
      return dSq;
    };

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < bestMercOuter.length; i++) {
      const pt = bestMercOuter[i];
      if (pt[0] < minX) minX = pt[0];
      if (pt[1] < minY) minY = pt[1];
      if (pt[0] > maxX) maxX = pt[0];
      if (pt[1] > maxY) maxY = pt[1];
    }

    let bestPoint = [(minX + maxX) / 2, (minY + maxY) / 2];
    let bestDistSq = isInsidePolygonWithHoles(bestPoint[0], bestPoint[1])
      ? minDistSqToBorders(bestPoint[0], bestPoint[1])
      : -1;

    // Seed with polygon area-weighted centroid (ideal visual center for convex/near-convex maps)
    const centroid = computeRingCentroid(bestMercOuter);
    if (centroid && isInsidePolygonWithHoles(centroid[0], centroid[1])) {
      const cDistSq = minDistSqToBorders(centroid[0], centroid[1]);
      if (cDistSq > bestDistSq) {
        bestDistSq = cDistSq;
        bestPoint = centroid;
      }
    }

    // Pass 1: 16x16 Mercator grid search for widest interior point (Pole of Inaccessibility)
    const steps = 16;
    const stepX = (maxX - minX) / steps;
    const stepY = (maxY - minY) / steps;
    if (stepX > 0 && stepY > 0) {
      for (let ix = 1; ix < steps; ix++) {
        for (let iy = 1; iy < steps; iy++) {
          const px = minX + ix * stepX;
          const py = minY + iy * stepY;
          if (isInsidePolygonWithHoles(px, py)) {
            const dSq = minDistSqToBorders(px, py);
            if (dSq > bestDistSq) {
              bestDistSq = dSq;
              bestPoint = [px, py];
            }
          }
        }
      }

      // Pass 2: 8x8 local refinement around the winning cell
      if (bestDistSq >= 0) {
        const fineSteps = 8;
        const rMinX = Math.max(minX, bestPoint[0] - stepX);
        const rMaxX = Math.min(maxX, bestPoint[0] + stepX);
        const rMinY = Math.max(minY, bestPoint[1] - stepY);
        const rMaxY = Math.min(maxY, bestPoint[1] + stepY);
        const fStepX = (rMaxX - rMinX) / fineSteps;
        const fStepY = (rMaxY - rMinY) / fineSteps;
        if (fStepX > 0 && fStepY > 0) {
          for (let ix = 0; ix <= fineSteps; ix++) {
            for (let iy = 0; iy <= fineSteps; iy++) {
              const px = rMinX + ix * fStepX;
              const py = rMinY + iy * fStepY;
              if (isInsidePolygonWithHoles(px, py)) {
                const dSq = minDistSqToBorders(px, py);
                if (dSq > bestDistSq) {
                  bestDistSq = dSq;
                  bestPoint = [px, py];
                }
              }
            }
          }
        }
      } else {
        // Fallback for very thin/ribbon polygons that slipped between grid samples:
        // scanline intersections along horizontal slices guarantee an interior point.
        const sliceFracs = [0.5, 0.35, 0.65, 0.2, 0.8];
        for (let sf = 0; sf < sliceFracs.length && bestDistSq < 0; sf++) {
          const sy = minY + (maxY - minY) * sliceFracs[sf];
          const xs = [];
          for (let i = 0, j = bestMercOuter.length - 1; i < bestMercOuter.length; j = i++) {
            const yi = bestMercOuter[i][1], yj = bestMercOuter[j][1];
            if ((yi > sy) !== (yj > sy)) {
              const ixVal = bestMercOuter[i][0] + ((sy - yi) * (bestMercOuter[j][0] - bestMercOuter[i][0])) / ((yj - yi) || 1e-12);
              xs.push(ixVal);
            }
          }
          xs.sort((a, b) => a - b);
          for (let k = 0; k + 1 < xs.length; k += 2) {
            const mx = (xs[k] + xs[k + 1]) / 2;
            if (isInsidePolygonWithHoles(mx, sy)) {
              const dSq = minDistSqToBorders(mx, sy);
              if (dSq > bestDistSq) {
                bestDistSq = dSq;
                bestPoint = [mx, sy];
              }
            }
          }
        }
        // Vertical scanline fallback for thin horizontal ribbons missed by horizontal slices
        for (let sf = 0; sf < sliceFracs.length && bestDistSq < 0; sf++) {
          const sx = minX + (maxX - minX) * sliceFracs[sf];
          const ys = [];
          for (let i = 0, j = bestMercOuter.length - 1; i < bestMercOuter.length; j = i++) {
            const xi = bestMercOuter[i][0], xj = bestMercOuter[j][0];
            if ((xi > sx) !== (xj > sx)) {
              const iyVal = bestMercOuter[i][1] + ((sx - xi) * (bestMercOuter[j][1] - bestMercOuter[i][1])) / ((xj - xi) || 1e-12);
              ys.push(iyVal);
            }
          }
          ys.sort((a, b) => a - b);
          for (let k = 0; k + 1 < ys.length; k += 2) {
            const my = (ys[k] + ys[k + 1]) / 2;
            if (isInsidePolygonWithHoles(sx, my)) {
              const dSq = minDistSqToBorders(sx, my);
              if (dSq > bestDistSq) {
                bestDistSq = dSq;
                bestPoint = [sx, my];
              }
            }
          }
        }
      }
    }

    return unprojectMercatorToLonLat(bestPoint[0], bestPoint[1]);
  }

  // --- Automatic Camera Framing ---

  function computeCameraFramingForFeatures(selectedFeatures, compWidth, compHeight, paddingRatio) {
    const pad = paddingRatio !== undefined ? paddingRatio : 0.15;
    let minWX = Infinity, minWY = Infinity, maxWX = -Infinity, maxWY = -Infinity;
    let minShiftedWX = Infinity, maxShiftedWX = -Infinity;
    const halfWorld = MAP_SIZE / 2;

    function visitCoord(lon, lat) {
      if (!Number.isFinite(Number(lon)) || !Number.isFinite(Number(lat))) return;
      const safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat)));
      const rad = (safeLat * Math.PI) / 180;
      const mN = Math.log(Math.tan(Math.PI / 4 + rad / 2));
      const numLon = Number(lon);
      const normLon = Math.abs(numLon - 180) <= 1e-9 ? 180 : ((((numLon + 180) % 360) + 360) % 360) - 180;
      const wx = ((normLon + 180) / 360) * MAP_SIZE;
      const wy = ((1 - mN / Math.PI) / 2) * MAP_SIZE;
      const shiftedWX = wx < halfWorld ? (wx + MAP_SIZE) : wx;
      if (wx < minWX) minWX = wx;
      if (wy < minWY) minWY = wy;
      if (wx > maxWX) maxWX = wx;
      if (wy > maxWY) maxWY = wy;
      if (shiftedWX < minShiftedWX) minShiftedWX = shiftedWX;
      if (shiftedWX > maxShiftedWX) maxShiftedWX = shiftedWX;
    }

    function walkCoords(c) {
      if (!Array.isArray(c) || c.length === 0) return;
      if (typeof c[0] === 'number') visitCoord(c[0], c[1]);
      else for (let i = 0; i < c.length; i++) walkCoords(c[i]);
    }

    function walkGeom(geom) {
      if (!geom) return;
      if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
        for (let gi = 0; gi < geom.geometries.length; gi++) walkGeom(geom.geometries[gi]);
      } else if (geom.coordinates) {
        walkCoords(geom.coordinates);
      }
    }

    for (const feat of (selectedFeatures || [])) {
      walkGeom(feat && feat.geometry);
    }

    if (!Number.isFinite(minWX)) return null;

    const normalSpanX = Math.max(1e-3, maxWX - minWX);
    const shiftedSpanX = Math.max(1e-3, maxShiftedWX - minShiftedWX);
    const useShifted = shiftedSpanX < normalSpanX;
    const spanWX = useShifted ? shiftedSpanX : normalSpanX;
    const rawMidWX = useShifted ? ((minShiftedWX + maxShiftedWX) / 2) : ((minWX + maxWX) / 2);
    const midWX = ((rawMidWX % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
    const midWY = (minWY + maxWY) / 2;
    const spanWY = Math.max(1e-3, maxWY - minWY);

    const usableW = Math.max(256, (compWidth || 1920) * (1 - 2 * pad));
    const usableH = Math.max(256, (compHeight || 1080) * (1 - 2 * pad));
    const scaleFactor = Math.min(usableW / spanWX, usableH / spanWY);
    const targetZoom = Math.max(1, Math.min(18, Math.log2((scaleFactor * MAP_SIZE) / 256)));

    const lon = (midWX / MAP_SIZE) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * midWY) / MAP_SIZE;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));

    return {
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      zoom: Number(targetZoom.toFixed(2))
    };
  }

  // --- Projection Helpers ---

  function latLngToWorldPoint(lat, lng) {
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
    const rad = (safeLat * Math.PI) / 180;
    const mN = Math.log(Math.tan(Math.PI / 4 + rad / 2));
    const numLng = Number(lng) || 0;
    const normLng = Math.abs(numLng - 180) <= 1e-9
      ? 180
      : ((((numLng + 180) % 360 + 360) % 360) - 180);
    const wx = ((normLng + 180) / 360) * MAP_SIZE;
    const wy = ((1 - mN / Math.PI) / 2) * MAP_SIZE;
    return [wx, wy];
  }

  function worldPointToLatLng(wx, wy) {
    const normWx = ((wx % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
    const lng = (normWx / MAP_SIZE) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / MAP_SIZE;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat, lng };
  }

  const OPENGEO_CHOROPLETH_RAMPS = {
    emerald: ['#ecfdf5', '#6ee7b7', '#10b981', '#047857', '#064e3b'],
    heat: ['#fef08a', '#facc15', '#f97316', '#ef4444', '#7f1d1d'],
    ocean: ['#e0f2fe', '#7dd3fc', '#0ea5e9', '#1d4ed8', '#1e3a8a'],
    viridis: ['#fde725', '#5ec962', '#21918c', '#3b528b', '#440154']
  };

  function rgbToHex(r, g, b) {
    const toHex = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  function interpolateRampColor(rampIdOrStops, t) {
    const stops = Array.isArray(rampIdOrStops) && rampIdOrStops.length
      ? rampIdOrStops
      : (OPENGEO_CHOROPLETH_RAMPS[rampIdOrStops] || OPENGEO_CHOROPLETH_RAMPS.emerald);
    const clamped = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
    if (stops.length === 1) return stops[0];
    const scaled = clamped * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(scaled));
    const localT = scaled - idx;
    const c1 = hexToRgb01(stops[idx]);
    const c2 = hexToRgb01(stops[idx + 1]);
    return rgbToHex(
      (c1[0] + (c2[0] - c1[0]) * localT) * 255,
      (c1[1] + (c2[1] - c1[1]) * localT) * 255,
      (c1[2] + (c2[2] - c1[2]) * localT) * 255
    );
  }

  function detectNumericProperties(features) {
    const stats = new Map();
    const list = Array.isArray(features) ? features : [];
    for (let i = 0; i < list.length; i++) {
      const props = list[i] && list[i].properties;
      if (!props || typeof props !== 'object') continue;
      for (const key of Object.keys(props)) {
        const val = props[key];
        if (val === null || val === '' || typeof val === 'boolean') continue;
        const num = Number(val);
        if (!Number.isFinite(num)) continue;
        let entry = stats.get(key);
        if (!entry) {
          entry = { key, min: num, max: num, count: 0 };
          stats.set(key, entry);
        }
        entry.count += 1;
        if (num < entry.min) entry.min = num;
        if (num > entry.max) entry.max = num;
      }
    }
    return Array.from(stats.values())
      .filter(s => s.count >= 2 && s.max > s.min)
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  }

  function computeChoroplethColors(features, propertyKey, rampId = 'emerald', mode = 'linear', customRamp = null) {
    const list = Array.isArray(features) ? features : [];
    const rampStops = (customRamp && Array.isArray(customRamp.stops) && customRamp.stops.length)
      ? customRamp.stops
      : (OPENGEO_CHOROPLETH_RAMPS[rampId] || OPENGEO_CHOROPLETH_RAMPS.emerald);
    const noDataHex = (customRamp && customRamp.noData) || '#4b5563';
    const values = list.map(f => {
      const raw = f && f.properties ? f.properties[propertyKey] : undefined;
      if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null;
      const num = Number(raw);
      return Number.isFinite(num) ? num : null;
    });
    const valid = values.filter(v => v !== null);
    if (!valid.length) {
      return {
        propertyKey,
        rampId,
        mode,
        min: 0,
        max: 0,
        colors: list.map(() => rampStops[Math.floor(rampStops.length / 2)] || '#10b981'),
        stops: rampStops
      };
    }
    const sorted = valid.slice().sort((a, b) => a - b);
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    const span = max - min || 1;
    const colors = values.map(v => {
      if (v === null) return noDataHex;
      let t;
      if (mode === 'quantile' && sorted.length > 1) {
        const rank = sorted.indexOf(v);
        t = rank / (sorted.length - 1);
      } else {
        t = (v - min) / span;
      }
      return interpolateRampColor(rampStops, t);
    });
    return {
      propertyKey,
      rampId,
      mode,
      min,
      max,
      colors,
      stops: rampStops
    };
  }

  return {
    MAP_SIZE,
    OPENGEO_CURATED_PALETTE,
    OPENGEO_CHOROPLETH_RAMPS,
    clampNumber,
    normalizeHexColor,
    hexToRgb01,
    interpolateRampColor,
    detectNumericProperties,
    computeChoroplethColors,
    countGeometryVertices,
    resolveFeatureMetadata,
    snapFeatureCoordinates,
    signedRingArea,
    ringPerimeter,
    cleanInternalSliverHoles,
    combineIntoMultiPolygonFallback,
    mergeFeaturesAsUnifiedBloc,
    getSqSegDist,
    douglasPeucker,
    simplifyMercatorRing,
    isPointInRing,
    pointToRingDistSq,
    computeFeatureVisualLabelPosition,
    computeCameraFramingForFeatures,
    latLngToWorldPoint,
    worldPointToLatLng
  };
});
