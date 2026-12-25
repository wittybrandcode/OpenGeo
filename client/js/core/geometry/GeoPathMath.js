/**
 * OpenGeo — GeoPathMath (Functional Core for Ground Paths & Vehicle Routes)
 *
 * Pure mathematical engine (zero DOM / network dependencies) for:
 *  - Multi-node Web Mercator projection (MAP_SIZE = 262144) with antimeridian unwrap
 *  - Corner smoothing (Chaikin subdivision preserving pinned Start/Stop/End anchors)
 *  - Stop-preserving Douglas-Peucker simplification enforcing AE safe point budget (<= 3,500)
 *  - Cumulative Haversine distance & exact checkpoint arrival fraction (pct in [0, 1])
 *  - Zero-dependency GeoJSON (LineString / MultiLineString / FeatureCollection + Point stops),
 *    GPX (<trkpt>/<rtept>/<wpt>), and KML (<coordinates>) importer + GeoJSON exporter
 *  - Broadcast ground-path presets (Road Trip, News Track, Maritime, Minimal)
 *  - Chase Camera keyframe synthesis along waypoints
 */
'use strict';

class GeoPathMath {
  static get MAP_SIZE() {
    return 262144;
  }

  static get MAX_AE_VERTICES() {
    return 3500;
  }

  static clamp(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback !== undefined ? fallback : min;
    return Math.max(min, Math.min(max, n));
  }

  static normalizeHex(hex, fallback = '#3b82f6') {
    const clean = String(hex || '').replace('#', '').trim();
    if (/^[0-9a-fA-F]{6}$/.test(clean)) return '#' + clean.toLowerCase();
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      return '#' + (clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]).toLowerCase();
    }
    return fallback;
  }

  static hexToRgb01Alpha(hex, fallbackHex = '#3b82f6') {
    const clean = this.normalizeHex(hex, fallbackHex).replace('#', '');
    return [
      parseInt(clean.substring(0, 2), 16) / 255,
      parseInt(clean.substring(2, 4), 16) / 255,
      parseInt(clean.substring(4, 6), 16) / 255,
      1.0
    ];
  }

  static sanitizeName(value, fallback = 'Path', maxLen = 64) {
    const clean = String(value || '').replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim();
    return (clean || fallback).slice(0, maxLen);
  }

  static latLngToBaseMercator(lat, lng) {
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
    const safeLng = Number(lng) || 0;
    const sinLat = Math.sin((safeLat * Math.PI) / 180);
    const yNorm = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
    return [
      ((safeLng + 180) / 360) * this.MAP_SIZE,
      Math.max(0, Math.min(this.MAP_SIZE, yNorm * this.MAP_SIZE))
    ];
  }

  static baseMercatorToLatLng(wx, wy) {
    const wrappedX = ((Number(wx) % this.MAP_SIZE) + this.MAP_SIZE) % this.MAP_SIZE;
    const lng = (wrappedX / this.MAP_SIZE) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * (Number(wy) || 0)) / this.MAP_SIZE;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return {
      lat: Math.max(-85.05, Math.min(85.05, lat)),
      lng
    };
  }

  static haversineDistanceKm(lat1, lng1, lat2, lng2) {
    const R = 6371.0088;
    const toRad = d => (d * Math.PI) / 180;
    const dLat = toRad((Number(lat2) || 0) - (Number(lat1) || 0));
    const dLng = toRad((Number(lng2) || 0) - (Number(lng1) || 0));
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(Number(lat1) || 0)) * Math.cos(toRad(Number(lat2) || 0)) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  }

  static sanitizeHandle(raw) {
    if (!Array.isArray(raw) || raw.length < 2) return null;
    const dx = Number(raw[0]);
    const dy = Number(raw[1]);
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
    const cap = this.MAP_SIZE * 0.25;
    return [
      Math.round(Math.max(-cap, Math.min(cap, dx)) * 100) / 100,
      Math.round(Math.max(-cap, Math.min(cap, dy)) * 100) / 100
    ];
  }

  /**
   * Normalizes an arbitrary list of nodes into clean Start -> Via/Stop -> End descriptors.
   */
  static normalizeNodes(rawNodes) {
    const list = Array.isArray(rawNodes) ? rawNodes : [];
    const valid = [];
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (!n) continue;
      const lat = Number(n.lat);
      const lng = Number(n.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const rawMode = String(n.handleMode || 'auto');
      const handleMode = ['auto', 'smooth', 'broken', 'corner'].includes(rawMode) ? rawMode : 'auto';
      const rawType = String(n.pointType || '').toLowerCase();
      const validPointType = ['via', 'pass', 'stop'].includes(rawType)
        ? rawType
        : (n.isStop === true ? ((Number(n.pauseSec) || 0) > 0 ? 'stop' : 'pass') : 'via');
      const isStopNode = validPointType !== 'via' || n.isStop === true;
      const effPause = validPointType === 'via' ? 0 : (validPointType === 'pass' ? 0 : this.clamp(n.pauseSec, 0, 15, 0));
      const allowedShapes = ['circle', 'dot-ring', 'square', 'location', 'diamond', 'pulse', 'target', 'ring'];
      const normShape = allowedShapes.includes(String(n.discStyle || '')) ? String(n.discStyle) : null;
      valid.push({
        id: String(n.id || `node-${i + 1}`).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 48),
        lat: Math.max(-85.05, Math.min(85.05, Number(lat.toFixed(6)))),
        lng: Number(((((lng + 180) % 360) + 360) % 360 - 180).toFixed(6)),
        pointType: validPointType,
        isStop: isStopNode,
        role: String(n.role || 'via'),
        name: this.sanitizeName(n.name, '', 60),
        pauseSec: effPause,
        color: n.color ? this.normalizeHex(n.color) : null,
        showDisc: n.showDisc !== false,
        showLabel: n.showLabel !== false,
        discStyle: normShape,
        discSize: this.clamp(n.discSize, 6, 64, 16),
        labelPosition: String(n.labelPosition || 'auto'),
        labelOffsetX: this.clamp(n.labelOffsetX, -400, 400, 0),
        labelOffsetY: this.clamp(n.labelOffsetY, -400, 400, 0),
        handleMode,
        inHandle: this.sanitizeHandle(n.inHandle),
        outHandle: this.sanitizeHandle(n.outHandle)
      });
    }
    if (valid.length >= 1) {
      valid[0].role = 'start';
      valid[0].pointType = 'stop';
      valid[0].isStop = true;
      if (!valid[0].name) valid[0].name = 'Start';
      if (!valid[0].color) valid[0].color = '#10b981';
      if (!valid[0].discStyle) valid[0].discStyle = 'circle';
    }
    if (valid.length >= 2) {
      const last = valid[valid.length - 1];
      last.role = 'end';
      last.pointType = 'stop';
      last.isStop = true;
      if (!last.name) last.name = 'Destination';
      if (!last.color) last.color = '#f59e0b';
      if (!last.discStyle) last.discStyle = 'location';
    }
    let stopCounter = 1;
    for (let i = 1; i < valid.length - 1; i++) {
      if (valid[i].isStop) {
        valid[i].role = valid[i].pointType === 'pass' ? 'pass' : 'stop';
        if (!valid[i].name) valid[i].name = valid[i].pointType === 'pass' ? `Waypoint ${stopCounter}` : `Stop ${stopCounter}`;
        if (!valid[i].color) valid[i].color = '#38bdf8';
        if (!valid[i].discStyle) valid[i].discStyle = 'circle';
        stopCounter++;
      } else {
        valid[i].role = 'via';
        valid[i].pointType = 'via';
      }
    }
    return valid;
  }

  /**
   * Projects nodes to continuous unwrapped 262144-space Mercator vertices.
   */
  static projectUnwrapped(nodes) {
    const out = [];
    const halfWorld = this.MAP_SIZE / 2;
    let prevX = null;
    for (let i = 0; i < nodes.length; i++) {
      const raw = this.latLngToBaseMercator(nodes[i].lat, nodes[i].lng);
      let x = raw[0];
      if (prevX !== null) {
        while (x - prevX > halfWorld) x -= this.MAP_SIZE;
        while (x - prevX < -halfWorld) x += this.MAP_SIZE;
      }
      prevX = x;
      out.push([x, raw[1]]);
    }
    return out;
  }

  /**
   * Chaikin corner-cutting smoothing on a 2D Mercator segment (keeps endpoints fixed).
   */
  static smoothSegment(pts, smoothingPct) {
    const pct = this.clamp(smoothingPct, 0, 100, 0);
    if (!Array.isArray(pts) || pts.length < 3 || pct <= 1) return pts.slice();
    const iterations = pct >= 70 ? 3 : (pct >= 30 ? 2 : 1);
    const ratio = 0.08 + (pct / 100) * 0.17; // 0.08..0.25 (classic Chaikin max is 0.25)
    let cur = pts;
    for (let it = 0; it < iterations; it++) {
      const next = [cur[0]];
      for (let i = 0; i < cur.length - 1; i++) {
        const a = cur[i];
        const b = cur[i + 1];
        if (i > 0) {
          next.push([
            a[0] + (b[0] - a[0]) * ratio,
            a[1] + (b[1] - a[1]) * ratio
          ]);
        }
        if (i < cur.length - 2) {
          next.push([
            a[0] + (b[0] - a[0]) * (1 - ratio),
            a[1] + (b[1] - a[1]) * (1 - ratio)
          ]);
        }
      }
      next.push(cur[cur.length - 1]);
      cur = next;
    }
    return cur;
  }

  /**
   * Iterative stack-based Douglas-Peucker simplification for a single 2D polyline segment.
   */
  static simplifyDouglasPeucker(pts, tolerance) {
    if (!Array.isArray(pts) || pts.length <= 2 || tolerance <= 0) return pts.slice();
    const sqTol = tolerance * tolerance;
    const keep = new Uint8Array(pts.length);
    keep[0] = 1;
    keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length > 0) {
      const [first, last] = stack.pop();
      let maxSq = 0;
      let idx = -1;
      const ax = pts[first][0], ay = pts[first][1];
      const bx = pts[last][0], by = pts[last][1];
      const dx = bx - ax, dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      for (let i = first + 1; i < last; i++) {
        const px = pts[i][0], py = pts[i][1];
        let sq;
        if (lenSq === 0) {
          sq = (px - ax) * (px - ax) + (py - ay) * (py - ay);
        } else {
          const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
          const cx = ax + t * dx;
          const cy = ay + t * dy;
          sq = (px - cx) * (px - cx) + (py - cy) * (py - cy);
        }
        if (sq > maxSq) {
          maxSq = sq;
          idx = i;
        }
      }
      if (maxSq > sqTol && idx !== -1) {
        keep[idx] = 1;
        stack.push([first, idx], [idx, last]);
      }
    }
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      if (keep[i]) out.push(pts[i]);
    }
    return out;
  }

  /**
   * Resolves effective Cubic Bezier in/out tangent vectors (in base 262144 Mercator space)
   * for every node. Explicit user-dragged handles always override; 'auto' nodes receive
   * smooth Catmull-Rom tangents scaled by smoothingPct; 'corner' nodes stay sharp [0,0].
   */
  static resolveBezierHandles(nodes, projected, smoothingPct) {
    const nCount = nodes.length;
    const pct = this.clamp(smoothingPct, 0, 100, 35);
    const tension = (pct / 100) * 0.28; // 0..0.28 of adjacent segment length
    const allowAuto = nCount <= 120 && pct > 1;
    const handles = new Array(nCount);

    for (let i = 0; i < nCount; i++) {
      const node = nodes[i];
      const mode = node.handleMode || 'auto';
      let inH = [0, 0];
      let outH = [0, 0];

      if (mode === 'corner') {
        inH = [0, 0];
        outH = [0, 0];
      } else if (node.inHandle || node.outHandle) {
        inH = node.inHandle ? [node.inHandle[0], node.inHandle[1]] : [0, 0];
        outH = node.outHandle ? [node.outHandle[0], node.outHandle[1]] : [0, 0];
      } else if (allowAuto && nCount >= 2) {
        if (i > 0 && i < nCount - 1) {
          const prev = projected[i - 1];
          const cur = projected[i];
          const next = projected[i + 1];
          const tx = next[0] - prev[0];
          const ty = next[1] - prev[1];
          const tLen = Math.hypot(tx, ty);
          if (tLen > 1e-6) {
            const ux = tx / tLen;
            const uy = ty / tLen;
            const dPrev = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
            const dNext = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
            const inLen = Math.min(dPrev * 0.45, dPrev * tension);
            const outLen = Math.min(dNext * 0.45, dNext * tension);
            inH = [-ux * inLen, -uy * inLen];
            outH = [ux * outLen, uy * outLen];
          }
        } else if (i === 0) {
          const cur = projected[0];
          const next = projected[1];
          const dx = next[0] - cur[0];
          const dy = next[1] - cur[1];
          const f = Math.min(0.32, tension * 0.85);
          outH = [dx * f, dy * f];
        } else if (i === nCount - 1) {
          const prev = projected[nCount - 2];
          const cur = projected[nCount - 1];
          const dx = prev[0] - cur[0];
          const dy = prev[1] - cur[1];
          const f = Math.min(0.32, tension * 0.85);
          inH = [dx * f, dy * f];
        }
      }

      // Endpoints never have an incoming handle at index 0 or outgoing handle at index N-1
      if (i === 0) inH = [0, 0];
      if (i === nCount - 1) outH = [0, 0];

      handles[i] = {
        inHandle: inH,
        outHandle: outH,
        handleMode: mode,
        isExplicit: Boolean(node.inHandle || node.outHandle)
      };
    }
    return handles;
  }

  /**
   * Evaluates a single Cubic Bezier segment P0 -> C0 -> C1 -> P1 into an array of [wx, wy] points.
   */
  static sampleCubicBezierSegment(p0, outH0, inH1, p1, maxSteps = 28) {
    const outLen = Math.hypot(outH0[0], outH0[1]);
    const inLen = Math.hypot(inH1[0], inH1[1]);
    if (outLen < 1e-4 && inLen < 1e-4) {
      return [p0, p1];
    }
    const c0x = p0[0] + outH0[0];
    const c0y = p0[1] + outH0[1];
    const c1x = p1[0] + inH1[0];
    const c1y = p1[1] + inH1[1];

    // Measure control-polygon deviation from chord to pick adaptive step count
    const chord = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const poly = outLen + Math.hypot(c1x - c0x, c1y - c0y) + inLen;
    const bendRatio = chord > 1e-4 ? (poly - chord) / chord : 1;
    const steps = Math.max(8, Math.min(maxSteps, Math.round(10 + bendRatio * 28)));

    const pts = new Array(steps + 1);
    pts[0] = p0;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      const u2 = u * u;
      const t2 = t * t;
      const b0 = u2 * u;
      const b1 = 3 * u2 * t;
      const b2 = 3 * u * t2;
      const b3 = t2 * t;
      pts[s] = [
        b0 * p0[0] + b1 * c0x + b2 * c1x + b3 * p1[0],
        b0 * p0[1] + b1 * c0y + b2 * c1y + b3 * p1[1]
      ];
    }
    pts[steps] = p1;
    return pts;
  }

  /**
   * De Casteljau exact split at t = 0.5 on segment (insertAfterIdx -> insertAfterIdx + 1).
   * Returns { insertedNode, prevOutHandle, nextInHandle } so inserting a vertex preserves
   * the exact Cubic Bezier curve shape!
   */
  static splitBezierAtMidpoint(rawNodes, insertAfterIdx, smoothingPct) {
    const nodes = this.normalizeNodes(rawNodes);
    if (insertAfterIdx < 0 || insertAfterIdx >= nodes.length - 1) return null;
    const projected = this.projectUnwrapped(nodes);
    const handles = this.resolveBezierHandles(nodes, projected, smoothingPct);

    const p0 = projected[insertAfterIdx];
    const p3 = projected[insertAfterIdx + 1];
    const out0 = handles[insertAfterIdx].outHandle;
    const in1 = handles[insertAfterIdx + 1].inHandle;
    const p1 = [p0[0] + out0[0], p0[1] + out0[1]];
    const p2 = [p3[0] + in1[0], p3[1] + in1[1]];

    const hasCurve = Math.hypot(out0[0], out0[1]) > 1e-4 || Math.hypot(in1[0], in1[1]) > 1e-4;
    // De Casteljau subdivision at t = 0.5
    const m01 = [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5];
    const m12 = [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5];
    const m23 = [(p2[0] + p3[0]) * 0.5, (p2[1] + p3[1]) * 0.5];
    const q0 = [(m01[0] + m12[0]) * 0.5, (m01[1] + m12[1]) * 0.5];
    const q1 = [(m12[0] + m23[0]) * 0.5, (m12[1] + m23[1]) * 0.5];
    const mid = [(q0[0] + q1[0]) * 0.5, (q0[1] + q1[1]) * 0.5];
    const midGeo = this.baseMercatorToLatLng(mid[0], mid[1]);

    return {
      lat: Number(midGeo.lat.toFixed(5)),
      lng: Number(midGeo.lng.toFixed(5)),
      hasCurve,
      prevOutHandle: hasCurve ? [Math.round((m01[0] - p0[0]) * 100) / 100, Math.round((m01[1] - p0[1]) * 100) / 100] : null,
      midInHandle: hasCurve ? [Math.round((q0[0] - mid[0]) * 100) / 100, Math.round((q0[1] - mid[1]) * 100) / 100] : null,
      midOutHandle: hasCurve ? [Math.round((q1[0] - mid[0]) * 100) / 100, Math.round((q1[1] - mid[1]) * 100) / 100] : null,
      nextInHandle: hasCurve ? [Math.round((m23[0] - p3[0]) * 100) / 100, Math.round((m23[1] - p3[1]) * 100) / 100] : null
    };
  }

  /**
   * Builds the full Cubic-Bezier smoothed + budget-safe Mercator path ring AND computes exact
   * cumulative Haversine distances, resolved Bezier handles, curve midpoints, and AE Trim-End
   * fractions (0..1) for every stop!
   */
  static buildPathGeometry(rawNodes, options = {}) {
    const nodes = this.normalizeNodes(rawNodes);
    if (nodes.length < 2) {
      throw new Error('A path requires at least 2 valid points (Start and Destination).');
    }
    const smoothing = this.clamp(options.smoothing, 0, 100, 35);
    const maxVertices = Math.max(32, Math.min(this.MAX_AE_VERTICES, Math.round(Number(options.maxVertices) || 2400)));
    const projected = this.projectUnwrapped(nodes);
    const handles = this.resolveBezierHandles(nodes, projected, smoothing);

    // Split between pinned stops so simplification NEVER moves or drops a stop anchor
    const stopIndices = [];
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].isStop || i === 0 || i === nodes.length - 1) stopIndices.push(i);
    }

    // Compute per-edge Bezier curve midpoint B(0.5) for '+' midpoint handles on the canvas
    const segmentMidpoints = [];
    for (let i = 0; i < nodes.length - 1; i++) {
      const p0 = projected[i];
      const p3 = projected[i + 1];
      const o0 = handles[i].outHandle;
      const i1 = handles[i + 1].inHandle;
      const mx = 0.125 * p0[0] + 0.375 * (p0[0] + o0[0]) + 0.375 * (p3[0] + i1[0]) + 0.125 * p3[0];
      const my = 0.125 * p0[1] + 0.375 * (p0[1] + o0[1]) + 0.375 * (p3[1] + i1[1]) + 0.125 * p3[1];
      segmentMidpoints.push([mx, my]);
    }

    const segmentRings = [];
    const maxSegSteps = nodes.length <= 40 ? 28 : (nodes.length <= 120 ? 14 : 8);
    for (let s = 0; s < stopIndices.length - 1; s++) {
      const i0 = stopIndices[s];
      const i1 = stopIndices[s + 1];
      const mergedSeg = [];
      for (let edge = i0; edge < i1; edge++) {
        const subPts = this.sampleCubicBezierSegment(
          projected[edge],
          handles[edge].outHandle,
          handles[edge + 1].inHandle,
          projected[edge + 1],
          maxSegSteps
        );
        const startK = edge === i0 ? 0 : 1;
        for (let k = startK; k < subPts.length; k++) mergedSeg.push(subPts[k]);
      }
      segmentRings.push(mergedSeg);
    }

    // Enforce global AE vertex ceiling proportionally across segments
    const countTotal = arrs => arrs.reduce((acc, seg, idx) => acc + seg.length - (idx > 0 ? 1 : 0), 0);
    let tol = this.clamp(options.simplifyTolerance, 0, 50, 0);
    if (tol > 0) {
      for (let s = 0; s < segmentRings.length; s++) {
        segmentRings[s] = this.simplifyDouglasPeucker(segmentRings[s], tol);
      }
    }
    let guard = 0;
    while (countTotal(segmentRings) > maxVertices && guard < 18) {
      tol = tol <= 0 ? 0.25 : tol * 1.65;
      for (let s = 0; s < segmentRings.length; s++) {
        segmentRings[s] = this.simplifyDouglasPeucker(segmentRings[s], tol);
      }
      guard++;
    }

    // Merge segments into one continuous ring + track exact vertex index of each stop
    const ring = [];
    const stopRingIndices = [0];
    for (let s = 0; s < segmentRings.length; s++) {
      const seg = segmentRings[s];
      const startAt = s === 0 ? 0 : 1;
      for (let k = startAt; k < seg.length; k++) {
        ring.push([
          Math.round(seg[k][0] * 100) / 100,
          Math.round(seg[k][1] * 100) / 100
        ]);
      }
      stopRingIndices.push(ring.length - 1);
    }

    // Compute cumulative Euclidean arc-length in Mercator space (matches AE Trim Paths arc-length!)
    // AND real-world Haversine distance in km
    const cumArc = [0];
    const cumKm = [0];
    let prevGeo = this.baseMercatorToLatLng(ring[0][0], ring[0][1]);
    for (let i = 1; i < ring.length; i++) {
      const dArc = Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]);
      cumArc.push(cumArc[i - 1] + dArc);
      const curGeo = this.baseMercatorToLatLng(ring[i][0], ring[i][1]);
      const dKm = this.haversineDistanceKm(prevGeo.lat, prevGeo.lng, curGeo.lat, curGeo.lng);
      cumKm.push(cumKm[i - 1] + dKm);
      prevGeo = curGeo;
    }

    const totalArc = Math.max(1e-6, cumArc[cumArc.length - 1]);
    const totalDistanceKm = Math.round(cumKm[cumKm.length - 1] * 10) / 10;

    // Build stop descriptors with exact AE Trim End arrival percentage
    const stops = stopIndices.map((nodeIdx, idx) => {
      const node = nodes[nodeIdx];
      const rIdx = Math.min(ring.length - 1, stopRingIndices[idx]);
      const pct = idx === 0 ? 0 : (idx === stopIndices.length - 1 ? 1 : Number((cumArc[rIdx] / totalArc).toFixed(5)));
      const distKm = Math.round(cumKm[rIdx] * 10) / 10;
      const point = ring[rIdx];
      // Compute local tangent direction for smart auto label offset
      const pPrev = ring[Math.max(0, rIdx - 1)];
      const pNext = ring[Math.min(ring.length - 1, rIdx + 1)];
      const dx = pNext[0] - pPrev[0];
      const dy = pNext[1] - pPrev[1];
      const baseOffset = this.computeStopLabelOffset(node, dx, dy, options);
      return {
        index: idx,
        nodeIndex: nodeIdx,
        nodeId: node.id,
        role: node.role,
        pointType: node.pointType || (node.isStop ? 'stop' : 'via'),
        name: node.name,
        lat: node.lat,
        lng: node.lng,
        point,
        worldX: point[0],
        worldY: point[1],
        pct,
        distKm,
        cumKm: distKm,
        pauseSec: node.pauseSec,
        color: node.color || (node.role === 'start' ? '#10b981' : (node.role === 'end' ? '#f59e0b' : '#38bdf8')),
        showDisc: node.showDisc !== false,
        discStyle: node.discStyle || (node.role === 'end' ? 'pulse' : 'dot-ring'),
        discSize: node.discSize || 16,
        discColorHex: node.color || (node.role === 'start' ? '#10b981' : (node.role === 'end' ? '#f59e0b' : '#38bdf8')),
        discColor: this.hexToRgb01Alpha(node.color || (node.role === 'start' ? '#10b981' : (node.role === 'end' ? '#f59e0b' : '#38bdf8'))),
        showLabel: node.showLabel !== false && Boolean(node.name),
        labelPosition: node.labelPosition || 'auto',
        labelOffsetX: node.labelOffsetX || 0,
        labelOffsetY: node.labelOffsetY || 0,
        labelBaseOffset: baseOffset,
        labelOffset: [Math.round(baseOffset[0] + (node.labelOffsetX || 0)), Math.round(baseOffset[1] + (node.labelOffsetY || 0))]
      };
    });

    // Midpoint anchor for AE controller
    const midIdx = Math.floor(ring.length / 2);
    const midMerc = ring[midIdx];
    const midGeo = this.baseMercatorToLatLng(midMerc[0], midMerc[1]);

    return {
      nodes,
      projected,
      handles,
      segmentMidpoints,
      ring,
      cumArc,
      cumKm,
      totalArc,
      totalDistanceKm,
      stops,
      anchor: {
        lat: Number(midGeo.lat.toFixed(5)),
        lng: Number(midGeo.lng.toFixed(5)),
        point: midMerc
      }
    };
  }

  static computeStopLabelOffset(node, tangentDx, tangentDy, options = {}) {
    const discR = Math.max(8, (Number(node && node.discSize) || 16) * 0.65);
    const labelText = String((node && node.name) || '');
    const lblStyle = String((options && options.labelStyle) || 'pill');
    const isBoxed = lblStyle === 'pill' || lblStyle === 'tag';
    const padX = Number.isFinite(Number(options && options.labelPaddingX)) ? Number(options.labelPaddingX) : 14;
    const padY = Number.isFinite(Number(options && options.labelPaddingY)) ? Number(options.labelPaddingY) : 7;
    const estHalfW = Math.max(24, Math.min(115, (labelText.length || 5) * 4.4 + (isBoxed ? padX : 4)));
    const estHalfH = isBoxed ? (11 + padY) : 11;
    const clearY = Math.round(discR + estHalfH + 10);
    const clearX = Math.round(discR + estHalfW + 10);
    const diagX = Math.round(discR * 0.7 + estHalfW * 0.72 + 8);
    const diagY = Math.round(discR * 0.7 + estHalfH + 8);
    const mode = String((node && node.labelPosition) || 'auto').toLowerCase();

    if (mode === 'top') return [0, -clearY];
    if (mode === 'bottom') return [0, clearY + 2];
    if (mode === 'left') return [-clearX, 0];
    if (mode === 'right') return [clearX, 0];
    if (mode === 'top-left') return [-diagX, -diagY];
    if (mode === 'top-right') return [diagX, -diagY];
    if (mode === 'bottom-left') return [-diagX, diagY + 2];
    if (mode === 'bottom-right') return [diagX, diagY + 2];

    // Auto: push perpendicular to local path tangent (preferring above the road)
    const len = Math.hypot(tangentDx || 1, tangentDy || 0) || 1;
    const nx = -(tangentDy || 0) / len;
    const ny = (tangentDx || 1) / len;
    const flip = ny > 0 ? -1 : 1; // Prefer upward side
    return [Math.round(nx * flip * Math.min(clearX * 0.55, 36)), Math.round(Math.min(-clearY, ny * flip * clearY))];
  }

  /**
   * Samples position [x, y] and screen/world heading angle (rad) along a Mercator ring at fraction t in [0, 1].
   */
  static sampleRingAtProgress(ring, cumArc, t, turnSmoothing) {
    if (!Array.isArray(ring) || ring.length < 2) return null;
    let arc = (Array.isArray(cumArc) && cumArc.length === ring.length) ? cumArc : null;
    if (!arc) {
      arc = [0];
      for (let i = 1; i < ring.length; i++) {
        arc.push(arc[i - 1] + Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]));
      }
    }
    const total = Math.max(1e-6, arc[arc.length - 1]);
    const samplePos = (frac) => {
      const cl = Math.max(0, Math.min(1, Number(frac) || 0));
      const targetDist = cl * total;
      let lo = 0, hi = ring.length - 2;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (arc[mid + 1] < targetDist) lo = mid + 1;
        else hi = mid;
      }
      const segStart = arc[lo];
      const segLen = Math.max(1e-6, arc[lo + 1] - segStart);
      const localT = Math.max(0, Math.min(1, (targetDist - segStart) / segLen));
      const a = ring[lo], b = ring[lo + 1];
      return { x: a[0] + (b[0] - a[0]) * localT, y: a[1] + (b[1] - a[1]) * localT, lo, a, b };
    };
    const clampedT = Math.max(0, Math.min(1, Number(t) || 0));
    const cur = samplePos(clampedT);
    const sm = Number.isFinite(Number(turnSmoothing)) ? Math.max(0, Math.min(100, Number(turnSmoothing))) : 0;
    let angleRad = Math.atan2(cur.b[1] - cur.a[1], cur.b[0] - cur.a[0]);
    if (sm > 0) {
      const halfWin = 0.004 + (sm / 100) * 0.025;
      let pA = Math.max(0, clampedT - halfWin), pB = Math.min(1, clampedT + halfWin);
      if (pB - pA < 0.004) {
        if (clampedT < 0.5) { pA = 0; pB = Math.min(1, halfWin * 2); }
        else { pA = Math.max(0, 1 - halfWin * 2); pB = 1; }
      }
      const ptA = samplePos(pA), ptB = samplePos(pB);
      const vx = ptB.x - ptA.x, vy = ptB.y - ptA.y;
      if (vx * vx + vy * vy > 1e-8) angleRad = Math.atan2(vy, vx);
    }
    return { x: cur.x, y: cur.y, angleRad, segmentIndex: cur.lo };
  }

  /**
   * Builds the full AE + Preview payload for a Ground Path & Vehicle route.
   */
  static buildPathPayload(options = {}) {
    const geom = this.buildPathGeometry(options.nodes, options);
    const firstStop = geom.stops[0];
    const lastStop = geom.stops[geom.stops.length - 1];
    const defaultName = `${firstStop.name || 'Start'} → ${lastStop.name || 'Destination'}`;
    const name = this.sanitizeName(options.name, defaultName, 80);
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'path';
    const uid = Math.abs(Math.round((firstStop.lat * 1000 + firstStop.lng * 100 + lastStop.lat * 10 + lastStop.lng) * 19 + geom.nodes.length * 31)) % 100000;
    const featureId = String(options.featureId || `path-${slug}-${uid}`).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 160);

    const colorHex = this.normalizeHex(options.color, '#3b82f6');
    const strokeColor = Array.isArray(options.strokeColor) ? options.strokeColor : this.hexToRgb01Alpha(colorHex);
    const strokeWidth = this.clamp(options.strokeWidth, 0.25, 32, 5);
    const strokeOpacity = this.clamp(options.strokeOpacity, 5, 100, 100);
    const lineStyle = ['solid', 'dashed', 'dotted', 'double-road'].includes(String(options.lineStyle || ''))
      ? String(options.lineStyle)
      : 'solid';
    const strokeCap = ['round', 'butt', 'projecting'].includes(String(options.strokeCap || '').toLowerCase())
      ? String(options.strokeCap).toLowerCase() : 'round';
    const strokeJoin = ['round', 'miter', 'bevel'].includes(String(options.strokeJoin || '').toLowerCase())
      ? String(options.strokeJoin).toLowerCase() : 'round';

    const casingEnabled = options.casingEnabled !== undefined ? Boolean(options.casingEnabled) : true;
    const glowEnabled = options.glowEnabled === true;
    const gradientStroke = options.gradientStroke === true;
    const guideLineEnabled = options.guideLineEnabled !== undefined ? Boolean(options.guideLineEnabled) : true;
    const guideLineOpacity = this.clamp(options.guideLineOpacity, 5, 80, 28);

    const allowedVehicles = ['none', 'car', 'truck', 'bus', 'train', 'ship', 'arrow', 'pin', 'dot'];
    const vehicleStyle = allowedVehicles.includes(String(options.vehicleStyle || '').toLowerCase())
      ? String(options.vehicleStyle).toLowerCase()
      : 'car';
    const vehicleSize = this.clamp(options.vehicleSize, 10, 80, 26);
    const vehicleColorHex = this.normalizeHex(options.vehicleColor, '#f59e0b');
    const vehicleColor = this.hexToRgb01Alpha(vehicleColorHex);
    const orientationMode = ['top-down', 'side-flip', 'upright'].includes(String(options.orientationMode || ''))
      ? String(options.orientationMode)
      : 'top-down';
    const turnSmoothing = this.clamp(options.turnSmoothing, 0, 100, 30);
    const vehicleAngleOffset = this.clamp(options.vehicleAngleOffset, -180, 180, 0);

    const labelStyle = ['plain', 'pill', 'tag'].includes(String(options.labelStyle || ''))
      ? String(options.labelStyle)
      : 'pill';
    const labelRounded = options.labelRounded !== undefined ? Boolean(options.labelRounded) : (labelStyle === 'pill');
    const labelCornerRadius = labelRounded ? this.clamp(options.labelCornerRadius, 0, 40, 12) : 0;
    const labelPaddingX = this.clamp(options.labelPaddingX, 4, 48, 14);
    const labelPaddingY = this.clamp(options.labelPaddingY, 2, 32, 7);
    const labelBgOpacity = this.clamp(options.labelBgOpacity, 0, 100, 88);
    const labelAutoOrient = options.labelAutoOrient !== undefined ? Boolean(options.labelAutoOrient) : true;
    const standUpright = options.standUpright === true;
    const labelRotation = this.clamp(options.labelRotation, -180, 180, 0);

    const animateReveal = options.animateReveal !== false;
    const revealDuration = this.clamp(options.revealDuration, 0.3, 60, 5.0);
    const easing = ['linear', 'easeOut', 'easeInOut'].includes(String(options.easing || ''))
      ? String(options.easing)
      : 'easeInOut';
    const trailMode = ['draw', 'comet'].includes(String(options.trailMode || '')) ? String(options.trailMode) : 'draw';
    const animateStops = options.animateStops !== false;
    const dwellAtStops = options.dwellAtStops !== false;
    const showDistanceCounter = options.showDistanceCounter !== false;
    const distanceUnit = String(options.distanceUnit || 'km').toLowerCase() === 'mi' ? 'mi' : 'km';
    const trackPathNull = options.trackPathNull !== false;
    const autoShy = options.autoShy !== undefined ? Boolean(options.autoShy) : true;
    const aeLabelColorIndex = this.clamp(options.aeLabelColorIndex, 1, 16, ((uid % 10) + 3));
    const smoothing = this.clamp(options.smoothing, 0, 100, 35);

    const pathState = {
      featureId,
      name,
      sourceType: String(options.sourceType || 'drawn'),
      nodes: geom.nodes,
      smoothing,
      color: colorHex,
      strokeWidth,
      strokeOpacity,
      lineStyle, strokeCap, strokeJoin,
      casingEnabled,
      glowEnabled,
      gradientStroke,
      guideLineEnabled,
      guideLineOpacity,
      vehicleStyle,
      vehicleSize,
      vehicleColor: vehicleColorHex,
      orientationMode,
      turnSmoothing,
      vehicleAngleOffset,
      labelStyle,
      labelRounded,
      labelCornerRadius,
      labelPaddingX,
      labelPaddingY,
      labelBgOpacity,
      labelAutoOrient,
      standUpright,
      labelRotation,
      plateBg: Array.isArray(options.plateBg) ? options.plateBg.slice(0, 4) : (typeof options.plateBg === 'string' ? this.hexToRgb01Alpha(options.plateBg, '#0b0f17') : undefined),
      plateText: Array.isArray(options.plateText) ? options.plateText.slice(0, 4) : (typeof options.plateText === 'string' ? this.hexToRgb01Alpha(options.plateText, '#ffffff') : undefined),
      rimStrokeColor: Array.isArray(options.rimStrokeColor) ? options.rimStrokeColor.slice(0, 4) : (typeof options.rimStrokeColor === 'string' ? this.hexToRgb01Alpha(options.rimStrokeColor, '#ffffff') : undefined),
      animateReveal,
      revealDuration,
      easing,
      trailMode,
      animateStops,
      dwellAtStops,
      showDistanceCounter,
      distanceUnit,
      trackPathNull,
      autoShy,
      aeLabelColorIndex
    };

    return {
      dataset: 'ground-path',
      selectionRule: 'multi-waypoint ground vehicle path',
      featureId,
      featureSignature: featureId,
      layerName: `Path - ${name}`,
      displayName: name,
      sourceId: featureId,
      referenceZoom: Number.isFinite(Number(options.referenceZoom)) ? Number(options.referenceZoom) : 8,
      anchor: geom.anchor,
      distanceKm: geom.totalDistanceKm,
      stopCount: geom.stops.length,
      smoothing,
      strokeWidth,
      strokeColor,
      strokeOpacity,
      lineStyle, strokeCap, strokeJoin,
      casingEnabled,
      glowEnabled,
      gradientStroke,
      guideLineEnabled,
      guideLineOpacity,
      vehicleStyle,
      vehicleSize,
      vehicleColorHex,
      vehicleColor,
      orientationMode,
      turnSmoothing,
      vehicleAngleOffset,
      labelStyle,
      labelRounded,
      labelCornerRadius,
      labelPaddingX,
      labelPaddingY,
      labelBgOpacity,
      labelAutoOrient,
      standUpright,
      labelRotation,
      plateBg: pathState.plateBg,
      plateText: pathState.plateText,
      rimStrokeColor: pathState.rimStrokeColor,
      animateReveal,
      revealDuration,
      easing,
      trailMode,
      animateStops,
      dwellAtStops,
      showDistanceCounter,
      distanceUnit,
      trackPathNull,
      autoShy,
      aeLabelColorIndex,
      fillColor: strokeColor,
      fillOpacity: 0,
      pathStops: geom.stops,
      pathState,
      layers: [{
        id: 'ground-path',
        title: 'PATH',
        isClosed: false,
        features: [{
          id: featureId,
          name,
          isClosed: false,
          rings: [geom.ring]
        }],
        fillOpacity: 0,
        strokeColor,
        strokeOpacity
      }],
      labels: geom.stops
        .filter(st => st.showLabel && st.name)
        .map(st => ({
          name: st.name,
          point: st.point,
          color: Array.isArray(pathState.plateText) && pathState.plateText.length >= 3
            ? pathState.plateText.slice(0, 3) : [1, 1, 1],
          role: `path-${st.role}`,
          handledByPathRig: true
        }))
    };
  }

  /**
   * 4 Broadcast Ground-Path Presets.
   */
  static get PRESETS() {
    return Object.freeze({
      roadTrip: {
        label: 'Road Trip',
        smoothing: 40,
        color: '#3b82f6',
        strokeWidth: 5,
        lineStyle: 'double-road',
        casingEnabled: true,
        glowEnabled: false,
        gradientStroke: false,
        guideLineEnabled: true,
        guideLineOpacity: 30,
        vehicleStyle: 'car',
        vehicleSize: 28,
        vehicleColor: '#f59e0b',
        orientationMode: 'top-down',
        turnSmoothing: 35,
        labelStyle: 'pill',
        labelRounded: true,
        labelCornerRadius: 12,
        labelPaddingX: 14,
        labelPaddingY: 7,
        labelBgOpacity: 88,
        trailMode: 'draw',
        easing: 'easeInOut',
        showDistanceCounter: true,
        autoShy: true
      },
      newsTrack: {
        label: 'News Track',
        smoothing: 25,
        color: '#ef4444',
        strokeWidth: 5,
        lineStyle: 'solid',
        casingEnabled: true,
        glowEnabled: true,
        gradientStroke: false,
        guideLineEnabled: true,
        guideLineOpacity: 22,
        vehicleStyle: 'truck',
        vehicleSize: 26,
        vehicleColor: '#ffffff',
        orientationMode: 'top-down',
        turnSmoothing: 25,
        labelStyle: 'tag',
        labelRounded: false,
        labelCornerRadius: 0,
        labelPaddingX: 14,
        labelPaddingY: 7,
        labelBgOpacity: 92,
        trailMode: 'draw',
        easing: 'easeInOut',
        showDistanceCounter: true,
        autoShy: true
      },
      maritime: {
        label: 'Maritime',
        smoothing: 60,
        color: '#06b6d4',
        strokeWidth: 4,
        lineStyle: 'dashed',
        casingEnabled: true,
        glowEnabled: false,
        gradientStroke: true,
        guideLineEnabled: false,
        guideLineOpacity: 20,
        vehicleStyle: 'ship',
        vehicleSize: 30,
        vehicleColor: '#f8fafc',
        orientationMode: 'top-down',
        turnSmoothing: 45,
        labelStyle: 'pill',
        labelRounded: true,
        labelCornerRadius: 16,
        labelPaddingX: 14,
        labelPaddingY: 7,
        labelBgOpacity: 86,
        trailMode: 'draw',
        easing: 'linear',
        showDistanceCounter: true,
        autoShy: true
      },
      minimal: {
        label: 'Minimal',
        smoothing: 45,
        color: '#10b981',
        strokeWidth: 3.5,
        lineStyle: 'solid',
        casingEnabled: false,
        glowEnabled: false,
        gradientStroke: false,
        guideLineEnabled: true,
        guideLineOpacity: 25,
        vehicleStyle: 'arrow',
        vehicleSize: 22,
        vehicleColor: '#10b981',
        orientationMode: 'top-down',
        turnSmoothing: 30,
        labelStyle: 'plain',
        labelRounded: false,
        labelCornerRadius: 0,
        trailMode: 'draw',
        easing: 'easeInOut',
        showDistanceCounter: false,
        autoShy: true
      }
    });
  }

  /**
   * Computes Chase Camera keyframes along Start -> Stops -> End.
   */
  static computeChaseCameraKeyframes(pathState, options = {}) {
    if (!pathState || !Array.isArray(pathState.nodes) || pathState.nodes.length < 2) return [];
    const geom = this.buildPathGeometry(pathState.nodes, pathState);
    const stops = geom.stops;
    const startTime = Number.isFinite(Number(options.startTime)) ? Number(options.startTime) : 0;
    const duration = this.clamp(options.duration !== undefined ? options.duration : pathState.revealDuration, 0.5, 60, 5.0);
    const totalKm = Math.max(1, geom.totalDistanceKm);

    const overviewZoom = this.clamp(Math.log2(24000 / Math.max(8, totalKm)), 2.5, 14.5, 7.0);
    const followZoom = this.clamp(overviewZoom + 1.4, 3.5, 15.5, 8.5);
    const keyframes = [];

    // Sample up to 6 key stops evenly to avoid cluttered camera keyframes
    const chosen = stops.length <= 6
      ? stops
      : [
          stops[0],
          ...Array.from({ length: 4 }, (_, i) => stops[Math.round(((i + 1) / 5) * (stops.length - 1))]),
          stops[stops.length - 1]
        ];

    for (let i = 0; i < chosen.length; i++) {
      const st = chosen[i];
      const isEndpoint = i === 0 || i === chosen.length - 1;
      keyframes.push({
        time: Number((startTime + st.pct * duration).toFixed(3)),
        lat: Number(st.lat.toFixed(5)),
        lng: Number(st.lng.toFixed(5)),
        zoom: Number((isEndpoint ? followZoom : overviewZoom + 0.6).toFixed(2)),
        pitch: isEndpoint ? 22 : 30,
        bearing: 0
      });
    }
    return keyframes;
  }

  /**
   * Stitches MultiLineString coordinate parts into a single ordered polyline.
   */
  static stitchCoordinateLines(lines) {
    const valid = (Array.isArray(lines) ? lines : []).filter(l => Array.isArray(l) && l.length >= 2);
    if (!valid.length) return [];
    if (valid.length === 1) return valid[0].slice();
    const remaining = valid.map(l => l.slice());
    let chain = remaining.shift();
    const ptDistSq = (a, b) => {
      const dx = (a[0] - b[0]);
      const dy = (a[1] - b[1]);
      return dx * dx + dy * dy;
    };
    while (remaining.length > 0) {
      const tail = chain[chain.length - 1];
      let bestIdx = 0;
      let bestDist = Infinity;
      let bestRev = false;
      for (let i = 0; i < remaining.length; i++) {
        const seg = remaining[i];
        const dStart = ptDistSq(tail, seg[0]);
        const dEnd = ptDistSq(tail, seg[seg.length - 1]);
        if (dStart < bestDist) { bestDist = dStart; bestIdx = i; bestRev = false; }
        if (dEnd < bestDist) { bestDist = dEnd; bestIdx = i; bestRev = true; }
      }
      const next = remaining.splice(bestIdx, 1)[0];
      if (bestRev) next.reverse();
      // Avoid duplicating exact junction coordinate
      if (ptDistSq(tail, next[0]) < 1e-10) next.shift();
      chain = chain.concat(next);
    }
    return chain;
  }

  /**
   * Zero-dependency importer for GeoJSON (LineString, MultiLineString, FeatureCollection + Point stops),
   * GPX (<trkpt>/<rtept>/<wpt>), and KML (<coordinates>).
   */
  static parsePathImportText(text, fileName = '') {
    const raw = String(text || '').trim();
    if (!raw) return { format: 'unknown', name: '', nodes: [], paths: [] };
    const lower = String(fileName || '').toLowerCase();

    // 1. GeoJSON
    if (lower.endsWith('.geojson') || lower.endsWith('.json') || raw.startsWith('{')) {
      let parsed = null;
      try { parsed = JSON.parse(raw); } catch (_jsonErr) { return { format: 'geojson', name: '', nodes: [], paths: [] }; }
      const lineFeatures = [];
      const pointFeatures = [];
      const collect = (obj, inheritedProps) => {
        if (!obj || typeof obj !== 'object') return;
        if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
          obj.features.forEach(f => collect(f, null));
        } else if (obj.type === 'Feature' && obj.geometry) {
          collect(obj.geometry, obj.properties || {});
        } else if (obj.type === 'GeometryCollection' && Array.isArray(obj.geometries)) {
          obj.geometries.forEach(g => collect(g, inheritedProps));
        } else if (obj.type === 'LineString' && Array.isArray(obj.coordinates) && obj.coordinates.length >= 2) {
          lineFeatures.push({ coords: obj.coordinates, props: inheritedProps || {} });
        } else if (obj.type === 'MultiLineString' && Array.isArray(obj.coordinates) && obj.coordinates.length >= 1) {
          const stitched = this.stitchCoordinateLines(obj.coordinates);
          if (stitched.length >= 2) lineFeatures.push({ coords: stitched, props: inheritedProps || {} });
        } else if (obj.type === 'Point' && Array.isArray(obj.coordinates) && obj.coordinates.length >= 2) {
          pointFeatures.push({ lng: Number(obj.coordinates[0]), lat: Number(obj.coordinates[1]), props: inheritedProps || {} });
        }
      };
      collect(parsed, null);
      if (!lineFeatures.length) {
        // Fallback: if file only contains >=2 Point features, connect them in order as stops!
        if (pointFeatures.length >= 2) {
          const nodes = pointFeatures.map((pf, idx) => ({
            lat: pf.lat,
            lng: pf.lng,
            isStop: true,
            name: this.sanitizeName(pf.props.name || pf.props.title || pf.props.label, idx === 0 ? 'Start' : (idx === pointFeatures.length - 1 ? 'Destination' : `Stop ${idx}`), 60)
          }));
          return { format: 'geojson', name: this.sanitizeName(fileName.replace(/\.[^.]+$/, ''), 'GeoJSON Path', 80), nodes, paths: [{ name: 'Points Route', nodes }] };
        }
        return { format: 'geojson', name: '', nodes: [], paths: [] };
      }

      const toNodes = (lf, idx) => {
        const coords = lf.coords.filter(c => Array.isArray(c) && Number.isFinite(Number(c[0])) && Number.isFinite(Number(c[1])));
        const baseNodes = coords.map((c, ci) => ({
          lat: Number(c[1]),
          lng: Number(c[0]),
          isStop: ci === 0 || ci === coords.length - 1,
          name: ci === 0 ? 'Start' : (ci === coords.length - 1 ? 'Destination' : '')
        }));
        // Project nearby Point features onto nearest vertex as named Checkpoints!
        for (let p = 0; p < pointFeatures.length; p++) {
          const pf = pointFeatures[p];
          if (!Number.isFinite(pf.lat) || !Number.isFinite(pf.lng)) continue;
          let bestIdx = -1;
          let bestKm = 25; // Match checkpoints within 25 km of the path
          for (let v = 0; v < baseNodes.length; v++) {
            const dKm = this.haversineDistanceKm(pf.lat, pf.lng, baseNodes[v].lat, baseNodes[v].lng);
            if (dKm < bestKm) {
              bestKm = dKm;
              bestIdx = v;
            }
          }
          if (bestIdx !== -1) {
            baseNodes[bestIdx].isStop = true;
            const pName = this.sanitizeName(pf.props.name || pf.props.title || pf.props.label || pf.props.NAME, '', 60);
            if (pName) baseNodes[bestIdx].name = pName;
            if (Number.isFinite(Number(pf.props.pauseSec))) {
              baseNodes[bestIdx].pauseSec = this.clamp(pf.props.pauseSec, 0, 15, 0);
            }
            if (pf.props.color) {
              baseNodes[bestIdx].color = this.normalizeHex(pf.props.color);
            }
          }
        }
        const featName = this.sanitizeName(
          lf.props.name || lf.props.title || lf.props.NAME || fileName.replace(/\.[^.]+$/, ''),
          `GeoJSON Path ${idx + 1}`,
          80
        );
        return {
          name: featName,
          color: lf.props.stroke || lf.props.color || undefined,
          nodes: this.normalizeNodes(baseNodes)
        };
      };

      const paths = lineFeatures.map((lf, idx) => toNodes(lf, idx)).filter(p => p && Array.isArray(p.nodes) && p.nodes.length >= 2);
      if (!paths.length) return { format: 'geojson', name: '', nodes: [], paths: [] };
      return {
        format: 'geojson',
        name: paths[0].name,
        nodes: paths[0].nodes,
        paths
      };
    }

    // 2. GPX
    if (lower.endsWith('.gpx') || raw.indexOf('<gpx') !== -1 || raw.indexOf('<trkpt') !== -1) {
      const trkPts = [];
      const wpts = [];
      const tagRe = /<(trkpt|rtept|wpt)\b([^>]{0,512})>(?:([\s\S]{0,4096}?)<\/\1>)?|<(trkpt|rtept|wpt)\b([^>]{0,512})\/>/gi;
      let m;
      while ((m = tagRe.exec(raw)) !== null) {
        const tag = (m[1] || m[4] || '').toLowerCase();
        const attrs = m[2] || m[5] || '';
        const body = m[3] || '';
        const latM = /\blat=["']([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)["']/i.exec(attrs);
        const lonM = /\blon=["']([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)["']/i.exec(attrs);
        if (!latM || !lonM) continue;
        const lat = Number(latM[1]);
        const lng = Number(lonM[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const nmM = /<name>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+))<\/name>/i.exec(body);
        const rawNm = nmM ? (nmM[1] !== undefined ? nmM[1] : nmM[2]) : '';
        const item = { lat, lng, name: String(rawNm || '').trim() };
        if (tag === 'wpt') wpts.push(item);
        else trkPts.push(item);
      }
      const src = trkPts.length >= 2 ? trkPts : wpts;
      if (src.length < 2) return { format: 'gpx', name: '', nodes: [], paths: [] };
      const nodes = src.map((p, i) => ({
        lat: p.lat,
        lng: p.lng,
        isStop: i === 0 || i === src.length - 1 || Boolean(p.name),
        name: p.name
      }));
      // Match separate <wpt> waypoints to nearest track vertex
      if (trkPts.length >= 2 && wpts.length > 0) {
        for (let w = 0; w < wpts.length; w++) {
          let bestIdx = -1;
          let bestKm = 25;
          for (let i = 0; i < nodes.length; i++) {
            const dKm = this.haversineDistanceKm(wpts[w].lat, wpts[w].lng, nodes[i].lat, nodes[i].lng);
            if (dKm < bestKm) { bestKm = dKm; bestIdx = i; }
          }
          if (bestIdx !== -1) {
            nodes[bestIdx].isStop = true;
            if (wpts[w].name) nodes[bestIdx].name = wpts[w].name;
          }
        }
      }
      const normalized = this.normalizeNodes(nodes);
      const name = this.sanitizeName(fileName.replace(/\.[^.]+$/, ''), 'GPX Path', 80);
      return { format: 'gpx', name, nodes: normalized, paths: [{ name, nodes: normalized }] };
    }

    // 3. KML (<coordinates>lng,lat[,alt] ...</coordinates>)
    if (lower.endsWith('.kml') || raw.indexOf('<kml') !== -1 || raw.indexOf('<coordinates>') !== -1) {
      const coordRe = /<coordinates>([\s\S]*?)<\/coordinates>/gi;
      let bestNodes = [];
      const kmlPts = [];
      let cm;
      while ((cm = coordRe.exec(raw)) !== null) {
        const tokens = cm[1].trim().split(/\s+/);
        const block = [];
        for (let i = 0; i < tokens.length; i++) {
          const parts = tokens[i].split(',');
          if (parts.length < 2) continue;
          const lng = Number(parts[0]);
          const lat = Number(parts[1]);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          block.push({ lat, lng, isStop: false, name: '' });
        }
        if (block.length === 1) kmlPts.push(block[0]);
        else if (block.length > bestNodes.length) bestNodes = block;
      }
      const nodes = bestNodes.length >= 2 ? bestNodes : kmlPts;
      if (nodes.length < 2) return { format: 'kml', name: '', nodes: [], paths: [] };
      const normalized = this.normalizeNodes(nodes);
      const name = this.sanitizeName(fileName.replace(/\.[^.]+$/, ''), 'KML Path', 80);
      return { format: 'kml', name, nodes: normalized, paths: [{ name, nodes: normalized }] };
    }

    return { format: 'unknown', name: '', nodes: [], paths: [] };
  }

  /**
   * Exports a PathState (or nodes array + options) into a clean RFC 7946 GeoJSON FeatureCollection (LineString + Stop Points).
   */
  static exportPathToGeoJSON(pathStateOrNodes, metaOpts) {
    const pathState = Array.isArray(pathStateOrNodes)
      ? Object.assign({}, metaOpts || {}, { nodes: pathStateOrNodes })
      : (pathStateOrNodes || {});
    const nodes = this.normalizeNodes(pathState.nodes);
    const features = [];
    if (nodes.length >= 2) {
      features.push({
        type: 'Feature',
        properties: {
          name: this.sanitizeName(pathState && pathState.name, 'OpenGeo Path', 80),
          stroke: this.normalizeHex(pathState && pathState.color, '#3b82f6'),
          'stroke-width': Number(pathState && pathState.strokeWidth) || 5,
          opengeoType: 'path'
        },
        geometry: {
          type: 'LineString',
          coordinates: nodes.map(n => [n.lng, n.lat])
        }
      });
    }
    nodes.filter(n => n.isStop).forEach((st, idx) => {
      features.push({
        type: 'Feature',
        properties: {
          name: st.name || `Stop ${idx + 1}`,
          role: st.role,
          pauseSec: st.pauseSec || 0,
          color: st.color || '#38bdf8'
        },
        geometry: {
          type: 'Point',
          coordinates: [st.lng, st.lat]
        }
      });
    });
    return {
      type: 'FeatureCollection',
      features
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = GeoPathMath;
}
if (typeof window !== 'undefined') {
  window.GeoPathMath = GeoPathMath;
}
