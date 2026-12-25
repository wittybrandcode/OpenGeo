/**
 * OpenGeo — CameraMotionGenerator (Ring 2: 13-camera-motion-studio)
 *
 * Pure stateless math engine that transforms 5-DOF Shot anchors, GeoJSON bounds,
 * or route/path coordinates into smooth, AE-ready keyframe tracks with per-channel
 * easing profiles, continuous bearing unwrapping, and tile budget estimation.
 */
(function () {
  'use strict';

  const MAX_LAT = 85.05112878;
  const MAX_ZOOM = 23;
  const MAX_PITCH = 45;
  const EARTH_RADIUS_KM = 6371;
  const EARTH_CIRCUMFERENCE_KM = 40075.016686;

  function getCatalog() {
    if (typeof CameraMotionCatalog !== 'undefined') return CameraMotionCatalog;
    if (typeof window !== 'undefined' && window.CameraMotionCatalog) return window.CameraMotionCatalog;
    return null;
  }

  function clampLat(lat) {
    const n = Number(lat);
    if (!Number.isFinite(n)) return 0;
    return Math.max(-MAX_LAT, Math.min(MAX_LAT, n));
  }

  function clampLng(lng) {
    const n = Number(lng);
    if (!Number.isFinite(n)) return 0;
    return ((((n + 180) % 360) + 360) % 360) - 180;
  }

  function clampZoom(z) {
    const n = Number(z);
    if (!Number.isFinite(n)) return 4;
    return Math.max(0.5, Math.min(MAX_ZOOM, n));
  }

  function clampPitch(p) {
    const n = Number(p);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(MAX_PITCH, n));
  }

  function normalizeBearing(b) {
    const n = Number(b);
    if (!Number.isFinite(n)) return 0;
    return ((n % 360) + 360) % 360;
  }

  function unwrapBearing(fromDeg, toDeg) {
    const from = Number(fromDeg) || 0;
    const to = Number(toDeg) || 0;
    let delta = ((to - from) % 360 + 540) % 360 - 180;
    if (delta === -180) delta = 180;
    return from + delta;
  }

  function unwrapLng(fromLng, toLng) {
    const from = Number(fromLng) || 0;
    const to = Number(toLng) || 0;
    let delta = ((to - from) % 360 + 540) % 360 - 180;
    return from + delta;
  }

  function haversineKm(a, b) {
    const lat1 = clampLat(a && a.lat) * Math.PI / 180;
    const lat2 = clampLat(b && b.lat) * Math.PI / 180;
    const dLat = lat2 - lat1;
    const dLng = ((Number(b && b.lng) || 0) - (Number(a && a.lng) || 0)) * Math.PI / 180;
    const s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(Math.max(0, s)), Math.sqrt(Math.max(0, 1 - s)));
  }

  function computeBearingDeg(a, b) {
    const lat1 = clampLat(a && a.lat) * Math.PI / 180;
    const lat2 = clampLat(b && b.lat) * Math.PI / 180;
    const dLng = ((Number(b && b.lng) || 0) - (Number(a && a.lng) || 0)) * Math.PI / 180;
    const y = Math.sin(dLng) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    return normalizeBearing(Math.atan2(y, x) * 180 / Math.PI);
  }

  function latToMercatorY(lat) {
    const rad = clampLat(lat) * Math.PI / 180;
    return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
  }

  function sanitizeShot(raw, fallback) {
    const fb = fallback || { lat: 36.75, lng: 3.05, zoom: 5, pitch: 0, bearing: 0 };
    const s = raw || {};
    const lngVal = s.lng !== undefined ? s.lng : (s.lon !== undefined ? s.lon : fb.lng);
    const zoomVal = s.zoom !== undefined ? s.zoom : (s.compZoom !== undefined ? s.compZoom : fb.zoom);
    return {
      lat: clampLat(s.lat !== undefined ? s.lat : fb.lat),
      lng: clampLng(lngVal),
      zoom: clampZoom(zoomVal),
      pitch: clampPitch(s.pitch !== undefined ? s.pitch : fb.pitch),
      bearing: normalizeBearing(s.bearing !== undefined ? s.bearing : fb.bearing),
      label: s.label ? String(s.label) : ''
    };
  }

  /**
   * Computes an exact center + zoom shot fitting [minLng, minLat, maxLng, maxLat]
   * cleanly inside the AE composition dimensions with margin padding.
   */
  function computeFitBoundsShot(bbox, compWidth, compHeight, paddingPct) {
    if (!Array.isArray(bbox) || bbox.length < 4) {
      return { lat: 0, lng: 0, zoom: 3, pitch: 0, bearing: 0 };
    }
    const minLng = Number(bbox[0]);
    const minLat = clampLat(bbox[1]);
    const maxLng = Number(bbox[2]);
    const maxLat = clampLat(bbox[3]);
    const w = Math.max(240, Number(compWidth) || 1920);
    const h = Math.max(240, Number(compHeight) || 1080);
    const pad = Math.max(0.02, Math.min(0.45, Number(paddingPct !== undefined ? paddingPct : 0.14)));
    const availW = w * (1 - pad * 2);
    const availH = h * (1 - pad * 2);

    const directSpan = Math.abs(maxLng - minLng);
    let spanLngDeg = directSpan;
    let centerLng = (minLng + maxLng) / 2;
    if (directSpan > 180 && minLng >= -180 && maxLng <= 180) {
      const wrappedSpan = 360 - directSpan;
      if (wrappedSpan < directSpan) {
        spanLngDeg = wrappedSpan;
        centerLng = clampLng(maxLng + wrappedSpan / 2);
      }
    }
    const spanLngNorm = Math.max(0.00001, spanLngDeg / 360);
    const y1 = latToMercatorY(maxLat);
    const y2 = latToMercatorY(minLat);
    const spanLatNorm = Math.max(0.00001, Math.abs(y2 - y1));

    const zoomX = Math.log2(availW / (256 * spanLngNorm));
    const zoomY = Math.log2(availH / (256 * spanLatNorm));
    const zoom = clampZoom(Math.min(zoomX, zoomY, 16.5));

    return {
      lat: clampLat((minLat + maxLat) / 2),
      lng: clampLng(centerLng),
      zoom: Number(zoom.toFixed(3)),
      pitch: 0,
      bearing: 0
    };
  }

  /**
   * Simplified Van Wijk & Nuij Mercator parabolic apex zoom calculator.
   * Pulls out proportionally to great-circle distance so long flights stay crisp.
   */
  function computeParabolicApexZoom(shotA, shotB, dipStrength, compWidth) {
    const a = sanitizeShot(shotA);
    const b = sanitizeShot(shotB);
    const strength = Math.max(0, Math.min(2, Number(dipStrength !== undefined ? dipStrength : 1)));
    const distKm = haversineKm(a, b);
    const minEndZoom = Math.min(a.zoom, b.zoom);
    if (distKm < 2 || strength <= 0.01) {
      return Number(minEndZoom.toFixed(3));
    }
    const refW = Math.max(320, Number(compWidth) || 1920);
    const fitZoom = Math.log2((EARTH_CIRCUMFERENCE_KM * refW) / (256 * Math.max(distKm, 1))) - 0.85;
    const rawApex = Math.min(minEndZoom - 0.35, fitZoom);
    const blended = minEndZoom + (rawApex - minEndZoom) * Math.min(1, strength);
    return Number(clampZoom(Math.max(1.2, Math.min(minEndZoom, blended))).toFixed(3));
  }

  function collectCoordsFromGeometry(geom, out) {
    if (!geom) return;
    if (geom.type === 'Point' && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
      out.push([Number(geom.coordinates[0]), Number(geom.coordinates[1])]);
    } else if ((geom.type === 'LineString' || geom.type === 'MultiPoint') && Array.isArray(geom.coordinates)) {
      for (let i = 0; i < geom.coordinates.length; i++) {
        const c = geom.coordinates[i];
        if (Array.isArray(c) && c.length >= 2) out.push([Number(c[0]), Number(c[1])]);
      }
    } else if ((geom.type === 'Polygon' || geom.type === 'MultiLineString') && Array.isArray(geom.coordinates)) {
      for (let i = 0; i < geom.coordinates.length; i++) {
        const ring = geom.coordinates[i];
        if (!Array.isArray(ring)) continue;
        for (let j = 0; j < ring.length; j++) {
          const c = ring[j];
          if (Array.isArray(c) && c.length >= 2) out.push([Number(c[0]), Number(c[1])]);
        }
      }
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      for (let i = 0; i < geom.coordinates.length; i++) {
        const poly = geom.coordinates[i];
        if (!Array.isArray(poly)) continue;
        for (let j = 0; j < poly.length; j++) {
          const ring = poly[j];
          if (!Array.isArray(ring)) continue;
          for (let k = 0; k < ring.length; k++) {
            const c = ring[k];
            if (Array.isArray(c) && c.length >= 2) out.push([Number(c[0]), Number(c[1])]);
          }
        }
      }
    } else if (geom.type === 'Feature' && geom.geometry) {
      collectCoordsFromGeometry(geom.geometry, out);
    } else if (geom.type === 'FeatureCollection' && Array.isArray(geom.features)) {
      for (let i = 0; i < geom.features.length; i++) collectCoordsFromGeometry(geom.features[i], out);
    }
  }

  function bboxFromCoords(coords) {
    if (!coords || !coords.length) return null;
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (let i = 0; i < coords.length; i++) {
      const lng = Number(coords[i][0]);
      const lat = Number(coords[i][1]);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    if (!Number.isFinite(minLng)) return null;
    return [minLng, minLat, maxLng, maxLat];
  }

  function mercator262kToLatLng(wx, wy) {
    const MAP_SIZE = 262144;
    const normWx = ((Number(wx) % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
    const lng = (normWx / MAP_SIZE) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * (Number(wy) || 0)) / MAP_SIZE;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat: clampLat(lat), lng: clampLng(lng) };
  }

  function extractMercatorRingsFromPayload(payload) {
    const out = [];
    if (!payload || !Array.isArray(payload.layers)) return out;
    for (let li = 0; li < payload.layers.length && out.length < 400; li++) {
      const layer = payload.layers[li];
      if (!layer || !Array.isArray(layer.features)) continue;
      for (let fi = 0; fi < layer.features.length && out.length < 400; fi++) {
        const feat = layer.features[fi];
        if (!feat || !Array.isArray(feat.rings)) continue;
        for (let ri = 0; ri < feat.rings.length && out.length < 400; ri++) {
          const ring = feat.rings[ri];
          if (!Array.isArray(ring) || ring.length === 0) continue;
          const step = Math.max(1, Math.floor(ring.length / 48));
          for (let pi = 0; pi < ring.length && out.length < 400; pi += step) {
            const pt = ring[pi];
            if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) {
              out.push(mercator262kToLatLng(pt[0], pt[1]));
            }
          }
          const last = ring[ring.length - 1];
          if (ring.length > 1 && Array.isArray(last) && last.length >= 2 && Number.isFinite(Number(last[0])) && Number.isFinite(Number(last[1]))) {
            out.push(mercator262kToLatLng(last[0], last[1]));
          }
        }
      }
    }
    return out;
  }

  /**
   * Extracts an ordered polyline [{ lat, lng }] from a FeatureRegistry record
   * (supports canonical OpenGeo Route Arc, Ground Path, GeoJSON/Country/Continent, and Spatial Pin records).
   */
  function extractFeatureTrajectoryPoints(feature) {
    if (!feature) return [];
    const payload = feature.previewPayload || feature.payload || feature;
    const pts = [];

    // 1. Canonical Route Arc (payload.routeState or payload.routeNodes or legacy startLat/endLat)
    const rs = payload.routeState && typeof payload.routeState === 'object' ? payload.routeState : null;
    const rn = payload.routeNodes && typeof payload.routeNodes === 'object' ? payload.routeNodes : null;
    const sLatRaw = rs && rs.startLat !== undefined ? rs.startLat
      : (rn && rn.start && rn.start.lat !== undefined ? rn.start.lat : payload.startLat);
    const sLngRaw = rs && (rs.startLng !== undefined || rs.startLon !== undefined) ? (rs.startLng !== undefined ? rs.startLng : rs.startLon)
      : (rn && rn.start && rn.start.lng !== undefined ? rn.start.lng : (payload.startLng !== undefined ? payload.startLng : payload.startLon));
    const eLatRaw = rs && rs.endLat !== undefined ? rs.endLat
      : (rn && rn.end && rn.end.lat !== undefined ? rn.end.lat : payload.endLat);
    const eLngRaw = rs && (rs.endLng !== undefined || rs.endLon !== undefined) ? (rs.endLng !== undefined ? rs.endLng : rs.endLon)
      : (rn && rn.end && rn.end.lng !== undefined ? rn.end.lng : (payload.endLng !== undefined ? payload.endLng : payload.endLon));
    if (sLatRaw !== undefined && eLatRaw !== undefined && Number.isFinite(Number(sLatRaw)) && Number.isFinite(Number(eLatRaw))) {
      const sLat = clampLat(sLatRaw);
      const sLng = clampLng(sLngRaw);
      const eLat = clampLat(eLatRaw);
      const eLng = unwrapLng(sLng, eLngRaw);
      const steps = 16;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        pts.push({ lat: clampLat(sLat + (eLat - sLat) * t), lng: clampLng(sLng + (eLng - sLng) * t) });
      }
      return pts;
    }

    // 2. Canonical Ground Path (payload.pathState.nodes, payload.pathStops, or legacy stops/waypoints)
    const pathNodes = (payload.pathState && Array.isArray(payload.pathState.nodes) && payload.pathState.nodes.length > 0)
      ? payload.pathState.nodes
      : (Array.isArray(payload.pathStops) && payload.pathStops.length > 0
        ? payload.pathStops
        : (payload.stops || payload.waypoints || feature.stops));
    if (Array.isArray(pathNodes) && pathNodes.length > 0) {
      for (let i = 0; i < pathNodes.length; i++) {
        const st = pathNodes[i];
        if (!st) continue;
        const stLng = st.lng !== undefined ? st.lng : st.lon;
        if (Number.isFinite(Number(st.lat)) && Number.isFinite(Number(stLng))) {
          pts.push({ lat: clampLat(st.lat), lng: clampLng(stLng) });
        } else if (Array.isArray(st.point) && st.point.length >= 2 && Number.isFinite(Number(st.point[0])) && Number.isFinite(Number(st.point[1]))) {
          pts.push(mercator262kToLatLng(st.point[0], st.point[1]));
        }
      }
      if (pts.length > 0) return pts;
    }

    // 3. Canonical Spatial Pin (feature.anchor / payload.anchor) or point feature
    const anchor = (feature.anchor && Number.isFinite(Number(feature.anchor.lat)) && Number.isFinite(Number(feature.anchor.lng)))
      ? feature.anchor
      : (payload.anchor && Number.isFinite(Number(payload.anchor.lat)) && Number.isFinite(Number(payload.anchor.lng)) ? payload.anchor : null);
    if (anchor) {
      return [{ lat: clampLat(anchor.lat), lng: clampLng(anchor.lng) }];
    }

    // 4. GeoJSON geometry / FeatureCollection (legacy or raw)
    const geo = payload.geojson || payload.geometry || payload.data || payload;
    const coords = [];
    collectCoordsFromGeometry(geo, coords);
    if (coords.length > 0) {
      for (let i = 0; i < coords.length; i++) {
        pts.push({ lat: clampLat(coords[i][1]), lng: clampLng(coords[i][0]) });
      }
      return pts;
    }

    // 5. Canonical OpenGeo Vector/Route/Path Mercator 262,144 rings
    const ringPts = extractMercatorRingsFromPayload(payload);
    if (ringPts.length > 0) return ringPts;

    // 6. Legacy flat lat/lng fallback
    const lngVal = feature.lng !== undefined ? feature.lng : (payload.lng !== undefined ? payload.lng : payload.lon);
    const latVal = feature.lat !== undefined ? feature.lat : payload.lat;
    if (Number.isFinite(Number(latVal)) && Number.isFinite(Number(lngVal))) {
      return [{ lat: clampLat(latVal), lng: clampLng(lngVal) }];
    }
    return [];
  }

  function extractFeatureShot(feature, compWidth, compHeight, paddingPct) {
    if (!feature) return null;
    const pad = paddingPct !== undefined ? paddingPct : 0.14;
    const label = String(feature.name || feature.label || feature.id || 'Feature');

    // Canonical OpenGeo FeatureRegistry.bounds is [south, north, west, east]
    if (Array.isArray(feature.bounds) && feature.bounds.length >= 4 && feature.bounds.every(n => Number.isFinite(Number(n)))) {
      const south = Number(feature.bounds[0]);
      const north = Number(feature.bounds[1]);
      const west = Number(feature.bounds[2]);
      const east = Number(feature.bounds[3]);
      if (Math.abs(north - south) > 1e-5 || Math.abs(east - west) > 1e-5) {
        const fitted = computeFitBoundsShot([west, south, east, north], compWidth, compHeight, pad);
        fitted.label = label;
        return fitted;
      }
    }

    const pts = extractFeatureTrajectoryPoints(feature);
    if (!pts.length) {
      if (Array.isArray(feature.bbox) && feature.bbox.length >= 4) {
        const fitted = computeFitBoundsShot(feature.bbox, compWidth, compHeight, pad);
        fitted.label = label;
        return fitted;
      }
      return null;
    }
    if (pts.length === 1) {
      return {
        lat: pts[0].lat,
        lng: pts[0].lng,
        zoom: 11.5,
        pitch: 24,
        bearing: 0,
        label
      };
    }
    const bbox = bboxFromCoords(pts.map(p => [p.lng, p.lat]));
    const fitted = bbox
      ? computeFitBoundsShot(bbox, compWidth, compHeight, pad)
      : { lat: pts[0].lat, lng: pts[0].lng, zoom: 6, pitch: 0, bearing: 0 };
    fitted.label = label;
    return fitted;
  }

  /**
   * Computes a sensible, zoom-proportional default Shot B relative to Shot A
   * (never hardcoding an unrelated city like Paris). Prefers a distinct scene feature if present.
   */
  function createDefaultShotB(shotA, features, compWidth, compHeight) {
    const a = sanitizeShot(shotA);
    if (Array.isArray(features) && features.length > 0) {
      for (let i = 0; i < features.length; i++) {
        const candidate = extractFeatureShot(features[i], compWidth, compHeight, 0.14);
        if (candidate && haversineKm(a, candidate) > 1.5) {
          return {
            lat: candidate.lat,
            lng: candidate.lng,
            zoom: candidate.zoom,
            pitch: Math.max(0, Math.min(35, a.pitch || 22)),
            bearing: a.bearing,
            label: candidate.label || 'Scene Target'
          };
        }
      }
    }
    const offsetDeg = Math.max(0.05, Math.min(28, 220 / Math.pow(2, Math.max(1, a.zoom))));
    const latOffset = offsetDeg * 0.42;
    const lngOffset = offsetDeg * 0.85;
    const nextLat = clampLat(a.lat > 55 ? a.lat - latOffset : a.lat + latOffset);
    const nextLng = clampLng(a.lng + lngOffset);
    return {
      lat: Number(nextLat.toFixed(5)),
      lng: Number(nextLng.toFixed(5)),
      zoom: a.zoom,
      pitch: Math.max(0, Math.min(35, a.pitch || 24)),
      bearing: a.bearing,
      label: 'Destination B'
    };
  }

  function estimateTileBudget(keyframes, compWidth, compHeight) {
    if (!Array.isArray(keyframes) || keyframes.length < 2) {
      return { level: 'low', distanceKm: 0, zoomSpan: 0, label: 'Low tiles' };
    }
    const samples = 9;
    let totalDist = 0;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let prev = null;
    for (let i = 0; i < samples; i++) {
      const k = sampleAtProgress(keyframes, i / (samples - 1), 'smooth');
      if (k.zoom < minZ) minZ = k.zoom;
      if (k.zoom > maxZ) maxZ = k.zoom;
      if (prev) totalDist += haversineKm(prev, k);
      prev = k;
    }
    const zoomSpan = Math.max(0, maxZ - minZ);
    const resFactor = ((Number(compWidth) || 1920) * (Number(compHeight) || 1080)) > 2500000 ? 1.45 : 1;
    const score = (Math.log10(Math.max(10, totalDist)) * Math.max(1, maxZ * 0.45) + zoomSpan * 1.4) * resFactor;
    if (score >= 16) return { level: 'high', distanceKm: Math.round(totalDist), zoomSpan: Number(zoomSpan.toFixed(1)), label: 'High tiles' };
    if (score >= 10) return { level: 'medium', distanceKm: Math.round(totalDist), zoomSpan: Number(zoomSpan.toFixed(1)), label: 'Med tiles' };
    return { level: 'low', distanceKm: Math.round(totalDist), zoomSpan: Number(zoomSpan.toFixed(1)), label: 'Low tiles' };
  }

  function cloneEase(easeSpec) {
    if (!easeSpec) return { type: 'BEZIER', inSpeed: 0, inInfluence: 65, outSpeed: 0, outInfluence: 65 };
    return {
      type: easeSpec.type || 'BEZIER',
      inSpeed: Number(easeSpec.inSpeed) || 0,
      inInfluence: Math.max(0.1, Math.min(100, Number(easeSpec.inInfluence) || 33.33)),
      outSpeed: Number(easeSpec.outSpeed) || 0,
      outInfluence: Math.max(0.1, Math.min(100, Number(easeSpec.outInfluence) || 33.33))
    };
  }

  function buildChannelEaseMap(profile) {
    const ch = (profile && profile.channels) || {};
    return {
      lat: cloneEase(ch.lat),
      lng: cloneEase(ch.lng),
      zoom: cloneEase(ch.zoom),
      pitch: cloneEase(ch.pitch),
      bearing: cloneEase(ch.bearing)
    };
  }

  function makeAutoBezierEaseMap() {
    const ab = { type: 'AUTO_BEZIER', inSpeed: 0, inInfluence: 33.33, outSpeed: 0, outInfluence: 33.33 };
    return { lat: Object.assign({}, ab), lng: Object.assign({}, ab), zoom: Object.assign({}, ab), pitch: Object.assign({}, ab), bearing: Object.assign({}, ab) };
  }

  function makeKf(time, lat, lng, zoom, pitch, bearing, easeMap) {
    const kf = { time: Number(Math.max(0, time).toFixed(4)), ease: easeMap };
    if (lat !== undefined && lat !== null && Number.isFinite(Number(lat))) kf.lat = Number(clampLat(lat).toFixed(6));
    if (lng !== undefined && lng !== null && Number.isFinite(Number(lng))) kf.lng = Number(Number(lng).toFixed(6));
    if (zoom !== undefined && zoom !== null && Number.isFinite(Number(zoom))) kf.zoom = Number(clampZoom(zoom).toFixed(4));
    if (pitch !== undefined && pitch !== null && Number.isFinite(Number(pitch))) kf.pitch = Number(clampPitch(pitch).toFixed(3));
    if (bearing !== undefined && bearing !== null && Number.isFinite(Number(bearing))) kf.bearing = Number(Number(bearing).toFixed(3));
    return kf;
  }

  function generate(presetId, config) {
    const cat = getCatalog();
    const preset = cat ? cat.getPreset(presetId) : { id: presetId, name: presetId, anchorMode: 'single', defaultDuration: 3.5, easingId: 'cinematic' };
    const cfg = config || {};
    const compWidth = Math.max(240, Number(cfg.compWidth) || 1920);
    const compHeight = Math.max(240, Number(cfg.compHeight) || 1080);
    const duration = Math.max(0.4, Math.min(30, Number(cfg.duration !== undefined ? cfg.duration : preset.defaultDuration) || 3.5));
    const strength = cfg.strength !== undefined ? Number(cfg.strength) : (preset.defaultStrength || 1.5);
    const tilt = clampPitch(cfg.tilt !== undefined ? Number(cfg.tilt) : (preset.defaultTilt || 0));
    const orbitDeg = Number(cfg.orbitDeg !== undefined ? cfg.orbitDeg : (preset.defaultOrbitDeg || 0));
    const dip = cfg.dip !== undefined ? Number(cfg.dip) : (preset.defaultDip !== undefined ? preset.defaultDip : 0.8);
    const anchorRole = cfg.anchorRole || preset.defaultAnchorRole || 'end';
    const profile = cat ? cat.getEasingProfile(cfg.easingId || preset.easingId) : null;
    const easeMap = buildChannelEaseMap(profile);

    const shotA = sanitizeShot(cfg.shotA || cfg.anchor, { lat: 36.75, lng: 3.05, zoom: 6, pitch: 0, bearing: 0 });
    const shotB = sanitizeShot(cfg.shotB, { lat: 48.8566, lng: 2.3522, zoom: 6, pitch: tilt, bearing: 0 });
    let kfs = [];

    if (preset.id === 'cinematic-push-in' || preset.id === 'satellite-dive') {
      const zDelta = Math.max(0.2, Math.min(8, Math.abs(strength)));
      if (anchorRole === 'start') {
        const endBearing = shotA.bearing + orbitDeg;
        kfs = [
          makeKf(0, shotA.lat, shotA.lng, shotA.zoom, shotA.pitch, shotA.bearing, easeMap),
          makeKf(duration, shotA.lat, shotA.lng, shotA.zoom + zDelta, tilt, endBearing, easeMap)
        ];
      } else {
        const startBearing = shotA.bearing - orbitDeg;
        kfs = [
          makeKf(0, shotA.lat, shotA.lng, shotA.zoom - zDelta, Math.max(0, Math.min(shotA.pitch, 6)), startBearing, easeMap),
          makeKf(duration, shotA.lat, shotA.lng, shotA.zoom, tilt > 0 ? tilt : shotA.pitch, shotA.bearing, easeMap)
        ];
      }
    } else if (preset.id === 'context-pull-back') {
      const zDelta = Math.max(0.2, Math.min(8, Math.abs(strength)));
      if (anchorRole === 'end') {
        kfs = [
          makeKf(0, shotA.lat, shotA.lng, shotA.zoom + zDelta, Math.max(shotA.pitch, 28), shotA.bearing - orbitDeg, easeMap),
          makeKf(duration, shotA.lat, shotA.lng, shotA.zoom, tilt, shotA.bearing, easeMap)
        ];
      } else {
        kfs = [
          makeKf(0, shotA.lat, shotA.lng, shotA.zoom, shotA.pitch, shotA.bearing, easeMap),
          makeKf(duration, shotA.lat, shotA.lng, shotA.zoom - zDelta, tilt, shotA.bearing + orbitDeg, easeMap)
        ];
      }
    } else if (preset.id === 'horizon-3d-tilt') {
      const zDelta = Number(strength) || 0.3;
      if (anchorRole === 'end') {
        kfs = [
          makeKf(0, shotA.lat, shotA.lng, shotA.zoom - zDelta, 0, shotA.bearing - orbitDeg, easeMap),
          makeKf(duration, shotA.lat, shotA.lng, shotA.zoom, tilt || 38, shotA.bearing, easeMap)
        ];
      } else {
        kfs = [
          makeKf(0, shotA.lat, shotA.lng, shotA.zoom, 0, shotA.bearing, easeMap),
          makeKf(duration, shotA.lat, shotA.lng, shotA.zoom + zDelta, tilt || 38, shotA.bearing + orbitDeg, easeMap)
        ];
      }
    } else if (preset.id === 'hero-orbit') {
      const sweep = Math.abs(orbitDeg) > 0.1 ? orbitDeg : 90;
      const baseZoom = shotA.zoom + (Number(strength) || 0);
      const startB = anchorRole === 'end' ? (shotA.bearing - sweep) : shotA.bearing;
      // 2-key continuous rotation eliminates intermediate stops at 90-degree intervals
      kfs = [
        makeKf(0, shotA.lat, shotA.lng, baseZoom, tilt, startB, easeMap),
        makeKf(duration, shotA.lat, shotA.lng, baseZoom, tilt, startB + sweep, easeMap)
      ];
    } else if (preset.id === 'documentary-drift') {
      const scaleDeg = Math.max(0.05, Math.min(35, 35 / Math.pow(2, Math.max(1, shotA.zoom - 1))));
      const dLng = scaleDeg * Math.max(0.35, Math.min(2.5, Math.abs(strength) || 0.8));
      const dLat = dLng * 0.22;
      if (anchorRole === 'end') {
        kfs = [
          makeKf(0, shotA.lat - dLat, shotA.lng - dLng, shotA.zoom - 0.18, tilt, shotA.bearing - orbitDeg * 0.5, easeMap),
          makeKf(duration, shotA.lat, shotA.lng, shotA.zoom, tilt, shotA.bearing, easeMap)
        ];
      } else {
        kfs = [
          makeKf(0, shotA.lat, shotA.lng, shotA.zoom, tilt, shotA.bearing, easeMap),
          makeKf(duration, shotA.lat + dLat, shotA.lng + dLng, shotA.zoom + 0.22, tilt, shotA.bearing + orbitDeg * 0.5, easeMap)
        ];
      }
    } else if (preset.id === 'spiral-reveal') {
      const zDelta = Math.max(0.5, Math.min(6, Math.abs(strength) || 2));
      const sweep = Math.abs(orbitDeg) > 0.1 ? orbitDeg : 65;
      if (anchorRole === 'start') {
        kfs = [
          makeKf(0, shotA.lat, shotA.lng, shotA.zoom, Math.max(0, shotA.pitch), shotA.bearing, easeMap),
          makeKf(duration, shotA.lat, shotA.lng, shotA.zoom + zDelta, tilt, shotA.bearing + sweep, easeMap)
        ];
      } else {
        kfs = [
          makeKf(0, shotA.lat, shotA.lng, shotA.zoom - zDelta, 4, shotA.bearing - sweep, easeMap),
          makeKf(duration, shotA.lat, shotA.lng, shotA.zoom, tilt, shotA.bearing, easeMap)
        ];
      }
    } else if (preset.id === 'parabolic-fly-to' || preset.id === 'low-altitude-glide' || preset.id === 'news-whip-pan') {
      const endLng = unwrapLng(shotA.lng, shotB.lng);
      const endBearing = unwrapBearing(shotA.bearing, shotB.bearing);
      const effectiveDip = preset.id === 'low-altitude-glide' ? Math.min(0.45, dip) : dip;
      const apexZoom = computeParabolicApexZoom(shotA, shotB, effectiveDip, compWidth);
      const midPitch = Math.max(shotA.pitch, shotB.pitch, tilt) * (preset.id === 'news-whip-pan' ? 0.45 : 0.72);
      if (preset.id === 'news-whip-pan' && haversineKm(shotA, shotB) < 80) {
        kfs = [
          makeKf(0, shotA.lat, shotA.lng, shotA.zoom, shotA.pitch, shotA.bearing, easeMap),
          makeKf(duration, shotB.lat, endLng, shotB.zoom, shotB.pitch, endBearing, easeMap)
        ];
      } else {
        // Sparse vertical apex vertex: omit lat/lng/bearing so horizontal travel is ONE unbroken Bezier sweep
        const apexEase = {
          zoom: { type: 'BEZIER', inSpeed: 0, inInfluence: 55, outSpeed: 0, outInfluence: 55 },
          pitch: { type: 'BEZIER', inSpeed: 0, inInfluence: 55, outSpeed: 0, outInfluence: 55 }
        };
        kfs = [
          makeKf(0, shotA.lat, shotA.lng, shotA.zoom, shotA.pitch, shotA.bearing, easeMap),
          makeKf(duration * 0.5, undefined, undefined, apexZoom, midPitch, undefined, apexEase),
          makeKf(duration, shotB.lat, endLng, shotB.zoom, shotB.pitch, endBearing, easeMap)
        ];
      }
    } else if (preset.id === 'frame-region') {
      const target = cfg.feature
        ? (extractFeatureShot(cfg.feature, compWidth, compHeight, Math.max(0.05, Math.min(0.35, strength || 0.14))) || shotB)
        : shotB;
      const targetShot = sanitizeShot(Object.assign({}, target, { pitch: tilt }), shotB);
      const endLng = unwrapLng(shotA.lng, targetShot.lng);
      const endBearing = unwrapBearing(shotA.bearing, targetShot.bearing);
      const apexZoom = computeParabolicApexZoom(shotA, targetShot, dip, compWidth);
      const apexEase = {
        zoom: { type: 'BEZIER', inSpeed: 0, inInfluence: 55, outSpeed: 0, outInfluence: 55 },
        pitch: { type: 'BEZIER', inSpeed: 0, inInfluence: 55, outSpeed: 0, outInfluence: 55 }
      };
      kfs = [
        makeKf(0, shotA.lat, shotA.lng, shotA.zoom, shotA.pitch, shotA.bearing, easeMap),
        makeKf(duration * 0.45, undefined, undefined, apexZoom, Math.max(shotA.pitch, tilt) * 0.65, undefined, apexEase),
        makeKf(duration, targetShot.lat, endLng, targetShot.zoom, targetShot.pitch, endBearing, easeMap)
      ];
    } else if (preset.id === 'follow-route-path') {
      const rawPts = cfg.feature ? extractFeatureTrajectoryPoints(cfg.feature) : [];
      const pts = rawPts.length >= 2 ? rawPts : [
        { lat: shotA.lat, lng: shotA.lng },
        { lat: shotB.lat, lng: shotB.lng }
      ];
      const framingStyle = cfg.framingStyle || 'chase';
      if (framingStyle === 'overview') {
        const bbox = bboxFromCoords(pts.map(p => [p.lng, p.lat]));
        const fit = computeFitBoundsShot(bbox, compWidth, compHeight, 0.16);
        kfs = [
          makeKf(0, fit.lat, fit.lng, fit.zoom - 0.35, Math.min(24, tilt * 0.6), shotA.bearing, easeMap),
          makeKf(duration, fit.lat, fit.lng, fit.zoom + 0.15, tilt, shotA.bearing + 8, easeMap)
        ];
      } else {
        const maxSteps = Math.max(2, Math.min(10, pts.length));
        let prevLng = pts[0].lng;
        let prevBearing = shotA.bearing;
        const followZoom = clampZoom(Math.max(4.5, Math.min(13.5, (computeFitBoundsShot(bboxFromCoords(pts.map(p => [p.lng, p.lat])), compWidth, compHeight, 0.22).zoom) + (framingStyle === 'chase' ? 1.35 : 0.75))));
        const midEase = makeAutoBezierEaseMap();
        for (let i = 0; i < maxSteps; i++) {
          const f = maxSteps > 1 ? i / (maxSteps - 1) : 0;
          const idx = Math.min(pts.length - 1, Math.round(f * (pts.length - 1)));
          const nextIdx = Math.min(pts.length - 1, idx + 1);
          const p = pts[idx];
          const pNext = pts[nextIdx];
          const curLng = i === 0 ? p.lng : unwrapLng(prevLng, p.lng);
          prevLng = curLng;
          let targetBearing = prevBearing;
          if (framingStyle === 'chase' && (pNext.lat !== p.lat || pNext.lng !== p.lng)) {
            const rawB = computeBearingDeg(p, pNext);
            targetBearing = i === 0 ? rawB : unwrapBearing(prevBearing, rawB);
            prevBearing = targetBearing;
          }
          const kPitch = framingStyle === 'chase' ? clampPitch(tilt || 35) : Math.min(20, tilt * 0.5);
          const kEase = (i > 0 && i < maxSteps - 1) ? midEase : easeMap;
          kfs.push(makeKf(duration * f, p.lat, curLng, followZoom, kPitch, targetBearing, kEase));
        }
      }
    }

    if (kfs.length < 2) {
      kfs = [
        makeKf(0, shotA.lat, shotA.lng, shotA.zoom, shotA.pitch, shotA.bearing, easeMap),
        makeKf(duration, shotB.lat, unwrapLng(shotA.lng, shotB.lng), shotB.zoom, shotB.pitch, unwrapBearing(shotA.bearing, shotB.bearing), easeMap)
      ];
    }

    const tileBudget = estimateTileBudget(kfs, compWidth, compHeight);
    return {
      presetId: preset.id,
      label: preset.name,
      duration,
      keyframes: kfs,
      markers: [
        { time: 0, comment: 'CAM IN: ' + preset.name },
        { time: duration, comment: 'CAM OUT: ' + preset.name }
      ],
      tileBudget
    };
  }

  function smoothEase(t, previewCurve) {
    const x = Math.max(0, Math.min(1, Number(t) || 0));
    if (previewCurve === 'linear') return x;
    if (previewCurve === 'expo-out') return x === 1 ? 1 : 1 - Math.pow(2, -8 * x);
    if (previewCurve === 'whip') {
      return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2;
    }
    return x * x * (3 - 2 * x);
  }

  function evalChannel(keyframes, ch, rawTime, totalDur, previewCurve, fallbackVal) {
    const pts = [];
    for (let i = 0; i < keyframes.length; i++) {
      const k = keyframes[i];
      if (k && k[ch] !== undefined && k[ch] !== null && Number.isFinite(Number(k[ch]))) {
        pts.push({ t: Number(k.time) || 0, v: Number(k[ch]) });
      }
    }
    if (pts.length === 0) return fallbackVal;
    if (pts.length === 1) return pts[0].v;
    const evalTime = pts.length === 2 ? smoothEase(rawTime / Math.max(0.0001, totalDur), previewCurve) * totalDur : rawTime;
    if (evalTime <= pts[0].t) return pts[0].v;
    if (evalTime >= pts[pts.length - 1].t) return pts[pts.length - 1].v;
    for (let i = 0; i < pts.length - 1; i++) {
      if (evalTime >= pts[i].t && evalTime <= pts[i + 1].t) {
        const segDur = Math.max(0.0001, pts[i + 1].t - pts[i].t);
        const localRaw = Math.max(0, Math.min(1, (evalTime - pts[i].t) / segDur));
        const f = pts.length === 2 ? localRaw : smoothEase(localRaw, previewCurve || 'smooth');
        return pts[i].v + (pts[i + 1].v - pts[i].v) * f;
      }
    }
    return pts[pts.length - 1].v;
  }

  /**
   * Independently evaluates each channel across only the keyframes that define it
   * so sparse vertical apex keyframes match After Effects interpolation 1:1.
   */
  function sampleAtProgress(keyframes, tNorm, previewCurve) {
    if (!Array.isArray(keyframes) || keyframes.length === 0) {
      return { lat: 0, lng: 0, zoom: 3, pitch: 0, bearing: 0, time: 0 };
    }
    const total = Math.max(0.0001, keyframes[keyframes.length - 1].time);
    const rawTime = Math.max(0, Math.min(1, Number(tNorm) || 0)) * total;
    return {
      time: rawTime,
      lat: clampLat(evalChannel(keyframes, 'lat', rawTime, total, previewCurve, 0)),
      lng: evalChannel(keyframes, 'lng', rawTime, total, previewCurve, 0),
      zoom: clampZoom(evalChannel(keyframes, 'zoom', rawTime, total, previewCurve, 4)),
      pitch: clampPitch(evalChannel(keyframes, 'pitch', rawTime, total, previewCurve, 0)),
      bearing: evalChannel(keyframes, 'bearing', rawTime, total, previewCurve, 0)
    };
  }

  const CameraMotionGenerator = {
    clampLat,
    clampLng,
    clampZoom,
    clampPitch,
    normalizeBearing,
    unwrapBearing,
    unwrapLng,
    haversineKm,
    computeBearingDeg,
    computeFitBoundsShot,
    computeParabolicApexZoom,
    createDefaultShotB,
    extractFeatureTrajectoryPoints,
    extractFeatureShot,
    estimateTileBudget,
    sanitizeShot,
    generate,
    sampleAtProgress
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CameraMotionGenerator;
  }
  if (typeof window !== 'undefined') {
    window.CameraMotionGenerator = CameraMotionGenerator;
  }
})();

