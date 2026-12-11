/**
 * OpenGeo — GeoRouteMath (Functional Core)
 *
 * Pure mathematical geodesic routing using Spherical Linear Interpolation (SLERP),
 * curved planar arcs, true 3D vertical arch geometry, Haversine distance,
 * smart endpoint label placement, and antimeridian unwrapping across Web Mercator
 * space (MAP_SIZE = 262144).
 */
class GeoRouteMath {
  static get MAP_SIZE() {
    return 262144;
  }

  static get EARTH_RADIUS_KM() {
    return 6371.0088;
  }

  static toRad(deg) {
    return (Number(deg) || 0) * (Math.PI / 180);
  }

  static toDeg(rad) {
    return (Number(rad) || 0) * (180 / Math.PI);
  }

  static clamp(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  static _latLngToVec3(lat, lng) {
    const phi = this.toRad(Math.max(-89.999, Math.min(89.999, Number(lat) || 0)));
    const lam = this.toRad(Number(lng) || 0);
    const cosPhi = Math.cos(phi);
    return [cosPhi * Math.cos(lam), cosPhi * Math.sin(lam), Math.sin(phi)];
  }

  static _vec3ToLatLng(v) {
    const x = v[0], y = v[1], z = v[2];
    const hyp = Math.sqrt(x * x + y * y);
    const lat = this.toDeg(Math.atan2(z, hyp));
    const lng = this.toDeg(Math.atan2(y, x));
    return { lat, lng };
  }

  /**
   * Great-circle surface distance in kilometers (Haversine formula).
   */
  static haversineDistanceKm(startLat, startLng, endLat, endLng) {
    const lat1 = this.toRad(startLat);
    const lat2 = this.toRad(endLat);
    const dLat = this.toRad((Number(endLat) || 0) - (Number(startLat) || 0));
    const dLng = this.toRad((Number(endLng) || 0) - (Number(startLng) || 0));
    const sinHalfLat = Math.sin(dLat / 2);
    const sinHalfLng = Math.sin(dLng / 2);
    const a = sinHalfLat * sinHalfLat + Math.cos(lat1) * Math.cos(lat2) * sinHalfLng * sinHalfLng;
    const c = 2 * Math.atan2(Math.sqrt(Math.max(0, Math.min(1, a))), Math.sqrt(Math.max(0, 1 - a)));
    return this.EARTH_RADIUS_KM * c;
  }

  /**
   * Initial forward azimuth / compass bearing in degrees [0, 360).
   */
  static initialBearingDeg(startLat, startLng, endLat, endLng) {
    const lat1 = this.toRad(startLat);
    const lat2 = this.toRad(endLat);
    const dLng = this.toRad((Number(endLng) || 0) - (Number(startLng) || 0));
    const y = Math.sin(dLng) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    return ((this.toDeg(Math.atan2(y, x)) % 360) + 360) % 360;
  }

  /**
   * Computes intermediate points along the shortest Great-Circle arc using SLERP.
   * Returns unwrapped continuous longitudes so paths crossing +-180 never wrap around the globe.
   */
  static greatCirclePoints(startLat, startLng, endLat, endLng, segments = 64) {
    const count = Math.max(4, Math.min(256, Math.round(Number(segments) || 64)));
    const a = this._latLngToVec3(startLat, startLng);
    const b = this._latLngToVec3(endLat, endLng);
    let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    dot = Math.max(-1, Math.min(1, dot));

    // Guard nearly antipodal pairs with a subtle meridian nudge so SLERP axis is deterministic
    if (dot < -0.999999) {
      b[2] = Math.min(1, b[2] + 0.001);
      const len = Math.sqrt(b[0] * b[0] + b[1] * b[1] + b[2] * b[2]);
      b[0] /= len; b[1] /= len; b[2] /= len;
      dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
    }

    const omega = Math.acos(dot);
    const sinOmega = Math.sin(omega);
    const points = [];
    let prevLng = null;

    for (let i = 0; i <= count; i++) {
      const t = i / count;
      let v;
      if (sinOmega < 1e-6) {
        const vx = a[0] + (b[0] - a[0]) * t;
        const vy = a[1] + (b[1] - a[1]) * t;
        const vz = a[2] + (b[2] - a[2]) * t;
        const len = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
        v = [vx / len, vy / len, vz / len];
      } else {
        const w1 = Math.sin((1 - t) * omega) / sinOmega;
        const w2 = Math.sin(t * omega) / sinOmega;
        v = [a[0] * w1 + b[0] * w2, a[1] * w1 + b[1] * w2, a[2] * w1 + b[2] * w2];
      }
      const ll = this._vec3ToLatLng(v);
      let unwrappedLng = ll.lng;
      if (prevLng !== null) {
        while (unwrappedLng - prevLng > 180) unwrappedLng -= 360;
        while (unwrappedLng - prevLng < -180) unwrappedLng += 360;
      }
      prevLng = unwrappedLng;
      points.push({ lat: ll.lat, lng: unwrappedLng, t });
    }
    return points;
  }

  static latLngToBaseMercator(lat, lng, mapSize = 262144) {
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
    const sinLat = Math.sin(this.toRad(safeLat));
    const yNorm = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
    const x = (((Number(lng) || 0) + 180) / 360) * mapSize;
    const y = Math.max(0, Math.min(mapSize, yNorm * mapSize));
    return [x, y];
  }

  /**
   * Computes shortest unwrapped Mercator chord vector, midpoint, length, angle, and perpendicular normal.
   */
  static mercatorChordMetrics(startMerc, endMerc, mapSize = 262144) {
    const halfWorld = mapSize / 2;
    let dx = endMerc[0] - startMerc[0];
    while (dx > halfWorld) dx -= mapSize;
    while (dx < -halfWorld) dx += mapSize;
    const dy = endMerc[1] - startMerc[1];
    const length = Math.hypot(dx, dy);
    const angleRad = Math.atan2(dy, dx);
    const angleDeg = this.toDeg(angleRad);
    // Perpendicular pointing "upward" on screen (-Y) when going West->East
    let nx = length > 1e-6 ? (dy / length) : 0;
    let ny = length > 1e-6 ? (-dx / length) : -1;
    // Consistently orient default positive bend toward screen-top (-Y) unless vertical
    if (ny > 0.05) {
      nx = -nx;
      ny = -ny;
    }
    const unwrappedEnd = [startMerc[0] + dx, startMerc[1] + dy];
    const midX = (((startMerc[0] + dx * 0.5) % mapSize) + mapSize) % mapSize;
    const midpoint = [midX, startMerc[1] + dy * 0.5];
    return {
      dx,
      dy,
      length,
      angleRad,
      angleDeg,
      nx,
      ny,
      unwrappedEnd,
      midpoint
    };
  }

  /**
   * Builds Mercator polyline ring with optional planar sinusoidal bend for 2D Curved Arcs
   * or straight unwrapped chord for 3D Arch ground shadows.
   */
  static buildMercatorRing(startLat, startLng, endLat, endLng, options = {}) {
    const segments = Math.max(8, Math.min(256, Math.round(Number(options.segments) || 64)));
    const arcMode = String(options.arcMode || 'geodesic');
    const curveBend = this.clamp(options.curveBend, -100, 100, 0);

    const arcPoints = this.greatCirclePoints(startLat, startLng, endLat, endLng, segments);
    const baseRing = arcPoints.map(pt => this.latLngToBaseMercator(pt.lat, pt.lng, this.MAP_SIZE));
    const startMerc = baseRing[0];
    const endMerc = baseRing[baseRing.length - 1];
    const chord = this.mercatorChordMetrics(startMerc, endMerc, this.MAP_SIZE);

    if (arcMode === 'arch3d' || arcMode === 'line') {
      // Straight unwrapped chord in Mercator space (for Straight Line or 3D Vertical Arch ground plane)
      const chordRing = [];
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        chordRing.push([
          startMerc[0] + chord.dx * t,
          startMerc[1] + chord.dy * t
        ]);
      }
      return { ring: chordRing, groundRing: chordRing, baseRing: chordRing, arcPoints, chord, startMerc, endMerc: chord.unwrappedEnd };
    }

    if (arcMode === 'curved2d' && chord.length > 1e-3) {
      const maxOffset = chord.length * 0.35 * (curveBend / 100);
      const curvedRing = [];
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const lift = Math.sin(Math.PI * t) * maxOffset;
        curvedRing.push([
          baseRing[i][0] + chord.nx * lift,
          baseRing[i][1] + chord.ny * lift
        ]);
      }
      return { ring: curvedRing, groundRing: baseRing, baseRing, arcPoints, chord, startMerc, endMerc: chord.unwrappedEnd };
    }

    return { ring: baseRing, groundRing: baseRing, baseRing, arcPoints, chord, startMerc, endMerc: chord.unwrappedEnd };
  }

  /**
   * Computes pixel label offsets for Start (A) and End (B) so labels never collide with the arc or pulse ring.
   */
  static computeLabelOffset(role, positionMode, chord, discSize = 18) {
    const pad = Math.round(Math.max(24, (Number(discSize) || 18) * 1.25 + 15));
    const mode = String(positionMode || 'auto').toLowerCase();
    if (mode === 'top') return [0, -pad];
    if (mode === 'bottom') return [0, pad + 4];
    if (mode === 'left') return [-(pad + 18), 0];
    if (mode === 'right') return [pad + 18, 0];

    // Auto mode: push away from chord direction so text sits cleanly outside the arc
    const dx = chord && Number.isFinite(chord.dx) ? chord.dx : 1;
    const dy = chord && Number.isFinite(chord.dy) ? chord.dy : 0;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const dir = role === 'start' ? -1 : 1;
    const ox = Math.round(ux * dir * (pad + 10));
    const oy = Math.round(uy * dir * (pad + 4) - (Math.abs(uy) < 0.35 ? 10 : 0));
    return [ox, oy];
  }

  static hexToRgb01Alpha(hex, fallbackHex = '#f59e0b') {
    const clean = String(hex || fallbackHex).replace('#', '').trim();
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      return [
        parseInt(clean.substring(0, 2), 16) / 255,
        parseInt(clean.substring(2, 4), 16) / 255,
        parseInt(clean.substring(4, 6), 16) / 255,
        1.0
      ];
    }
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      const exp = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
      return this.hexToRgb01Alpha('#' + exp, fallbackHex);
    }
    return [0.96, 0.62, 0.04, 1.0];
  }

  static normalizeHex(hex, fallback = '#f59e0b') {
    const clean = String(hex || '').replace('#', '').trim();
    if (/^[0-9a-fA-F]{6}$/.test(clean)) return '#' + clean.toLowerCase();
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      return '#' + (clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]).toLowerCase();
    }
    return fallback;
  }

  static sanitizeName(value, fallback = 'Location', maxLen = 64) {
    const clean = String(value || '').replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim();
    return (clean || fallback).slice(0, maxLen);
  }

  static buildRoutePayload(options = {}) {
    const startLat = Number(options.startLat);
    const startLng = Number(options.startLng);
    const endLat = Number(options.endLat);
    const endLng = Number(options.endLng);
    if (!Number.isFinite(startLat) || !Number.isFinite(startLng) || !Number.isFinite(endLat) || !Number.isFinite(endLng)) {
      throw new Error('Route endpoints must have valid latitude and longitude.');
    }

    const startName = this.sanitizeName(options.startName || (options.startNode && options.startNode.name), 'Origin', 60);
    const endName = this.sanitizeName(options.endName || (options.endNode && options.endNode.name), 'Destination', 60);
    const defaultRouteName = (options.startName || options.endName)
      ? `${startName} → ${endName}`
      : 'Flight Route';
    const name = this.sanitizeName(options.name, defaultRouteName, 80);
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'route';
    const uid = Math.abs(Math.round((startLat * 1000 + startLng * 100 + endLat * 10 + endLng) * 17)) % 100000;
    const featureId = String(options.featureId || `route-${slug}-${uid}`).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 160);

    const requestedMode = String(options.arcMode || '').toLowerCase();
    const zArchElevation = this.clamp(options.zArchElevation, 0, 2000, requestedMode === 'arch3d' ? 180 : 0);
    const arcMode = (requestedMode === 'arch3d' || requestedMode === 'curved2d' || requestedMode === 'line' || requestedMode === 'geodesic')
      ? requestedMode
      : (zArchElevation > 0 ? 'arch3d' : 'geodesic');
    const curveBend = arcMode === 'line'
      ? 0
      : this.clamp(options.curveBend, -100, 100, arcMode === 'curved2d' ? 40 : 0);
    const archCurvature = this.clamp(options.archCurvature, 0, 250, 100);
    const archTilt = this.clamp(options.archTilt, 0, 90, 68);
    const groundShadow = options.groundShadow !== undefined ? Boolean(options.groundShadow) : (arcMode === 'arch3d');

    const segments = Math.max(16, Math.min(256, Math.round(Number(options.segments) || 64)));
    const built = this.buildMercatorRing(startLat, startLng, endLat, endLng, {
      segments,
      arcMode,
      curveBend
    });

    const ring = built.ring;
    const midIdx = Math.floor(ring.length / 2);
    const midPt = built.arcPoints[Math.min(built.arcPoints.length - 1, midIdx)];
    const midMerc = ring[midIdx];
    const distanceKm = Math.round(this.haversineDistanceKm(startLat, startLng, endLat, endLng) * 10) / 10;
    const bearingDeg = Math.round(this.initialBearingDeg(startLat, startLng, endLat, endLng) * 10) / 10;

    const colorHex = this.normalizeHex(options.color, '#f59e0b');
    const strokeColor = Array.isArray(options.strokeColor) ? options.strokeColor : this.hexToRgb01Alpha(colorHex);
    const strokeWidth = this.clamp(options.strokeWidth, 1, 24, 4);
    const strokeOpacity = this.clamp(options.strokeOpacity, 5, 100, 100);
    const lineStyle = ['solid', 'dashed', 'dotted'].includes(String(options.lineStyle || '').toLowerCase())
      ? String(options.lineStyle).toLowerCase()
      : 'solid';
    const dashLength = this.clamp(options.dashLength, 2, 80, lineStyle === 'dotted' ? 2 : 16);
    const dashGap = this.clamp(options.dashGap, 2, 80, lineStyle === 'dotted' ? 10 : 10);
    const taperEnabled = options.taperEnabled === true;
    const animateReveal = options.animateReveal !== false;
    const revealDuration = this.clamp(options.revealDuration, 0.2, 30, 2.5);
    const easing = ['easeInOut', 'easeOut', 'linear'].includes(String(options.easing || ''))
      ? String(options.easing)
      : 'easeInOut';
    const trailMode = String(options.trailMode || 'draw').toLowerCase() === 'comet' ? 'comet' : 'draw';
    const cometLength = this.clamp(options.cometLength, 5, 85, 28);
    const trackPathNull = options.trackPathNull === true;
    const standUpright = options.standUpright === true;

    const rawStart = options.startNode || {};
    const rawEnd = options.endNode || {};
    const allowedDiscStyles = ['dot-ring', 'target', 'pulse', 'ring'];
    const startDiscStyle = allowedDiscStyles.includes(String(rawStart.discStyle || options.startDiscStyle || ''))
      ? String(rawStart.discStyle || options.startDiscStyle)
      : 'dot-ring';
    const endDiscStyle = allowedDiscStyles.includes(String(rawEnd.discStyle || options.endDiscStyle || ''))
      ? String(rawEnd.discStyle || options.endDiscStyle)
      : 'pulse';

    const startDiscHex = this.normalizeHex(rawStart.discColorHex || options.startDiscColor, '#10b981');
    const endDiscHex = this.normalizeHex(rawEnd.discColorHex || options.endDiscColor, colorHex);
    const startLabelHex = this.normalizeHex(rawStart.labelColorHex || options.startLabelColor, '#ffffff');
    const endLabelHex = this.normalizeHex(rawEnd.labelColorHex || options.endLabelColor, '#ffffff');
    const startDiscSize = this.clamp(rawStart.discSize !== undefined ? rawStart.discSize : options.startDiscSize, 6, 64, 18);
    const endDiscSize = this.clamp(rawEnd.discSize !== undefined ? rawEnd.discSize : options.endDiscSize, 6, 64, 18);
    const startLabelPos = String(rawStart.labelPosition || options.startLabelPosition || 'auto');
    const endLabelPos = String(rawEnd.labelPosition || options.endLabelPosition || 'auto');

    const startNode = {
      role: 'start',
      lat: startLat,
      lng: startLng,
      point: built.startMerc,
      name: startName,
      showDisc: rawStart.showDisc !== undefined ? Boolean(rawStart.showDisc) : (options.showStartDisc !== false),
      discStyle: startDiscStyle,
      discSize: startDiscSize,
      discColorHex: startDiscHex,
      discColor: this.hexToRgb01Alpha(startDiscHex),
      showLabel: rawStart.showLabel !== undefined ? Boolean(rawStart.showLabel) : (options.showStartLabel !== false),
      labelSize: this.clamp(rawStart.labelSize !== undefined ? rawStart.labelSize : options.startLabelSize, 50, 250, 100),
      labelColorHex: startLabelHex,
      labelColor: this.hexToRgb01Alpha(startLabelHex),
      labelPosition: startLabelPos,
      labelOffset: this.computeLabelOffset('start', startLabelPos, built.chord, startDiscSize),
      popIn: rawStart.popIn !== undefined ? Boolean(rawStart.popIn) : (options.animateEndpoints !== false),
      pulse: startDiscStyle === 'pulse' || rawStart.pulse === true
    };

    const endNode = {
      role: 'end',
      lat: endLat,
      lng: endLng,
      point: built.endMerc,
      name: endName,
      showDisc: rawEnd.showDisc !== undefined ? Boolean(rawEnd.showDisc) : (options.showEndDisc !== false),
      discStyle: endDiscStyle,
      discSize: endDiscSize,
      discColorHex: endDiscHex,
      discColor: this.hexToRgb01Alpha(endDiscHex),
      showLabel: rawEnd.showLabel !== undefined ? Boolean(rawEnd.showLabel) : (options.showEndLabel !== false),
      labelSize: this.clamp(rawEnd.labelSize !== undefined ? rawEnd.labelSize : options.endLabelSize, 50, 250, 100),
      labelColorHex: endLabelHex,
      labelColor: this.hexToRgb01Alpha(endLabelHex),
      labelPosition: endLabelPos,
      labelOffset: this.computeLabelOffset('end', endLabelPos, built.chord, endDiscSize),
      popIn: rawEnd.popIn !== undefined ? Boolean(rawEnd.popIn) : (options.animateEndpoints !== false),
      pulse: endDiscStyle === 'pulse' || rawEnd.pulse === true
    };

    const hasNamedEndpoints = Boolean(options.startName || options.endName || options.startNode || options.endNode);
    const routeNodes = { start: startNode, end: endNode };

    // Preview labels list (host vectorHost renders dedicated arrival-synced labels from routeNodes)
    const labels = [];
    if (options.createLabel !== false) {
      if (hasNamedEndpoints) {
        if (startNode.showLabel && startNode.name) {
          labels.push({
            name: startNode.name,
            point: startNode.point,
            color: startNode.labelColor.slice(0, 3),
            role: 'route-start',
            handledByRouteRig: true
          });
        }
        if (endNode.showLabel && endNode.name) {
          labels.push({
            name: endNode.name,
            point: endNode.point,
            color: endNode.labelColor.slice(0, 3),
            role: 'route-end',
            handledByRouteRig: true
          });
        }
      } else {
        labels.push({
          name,
          point: midMerc,
          color: [1.0, 1.0, 1.0]
        });
      }
    }

    const routeState = {
      featureId,
      name,
      startLat,
      startLng,
      startName: startNode.name,
      endLat,
      endLng,
      endName: endNode.name,
      arcMode,
      curveBend,
      archCurvature,
      zArchElevation,
      archTilt,
      groundShadow,
      color: colorHex,
      strokeWidth,
      strokeOpacity,
      lineStyle,
      dashLength,
      dashGap,
      taperEnabled,
      animateReveal,
      revealDuration,
      easing,
      trailMode,
      cometLength,
      trackPathNull,
      standUpright,
      showStartDisc: startNode.showDisc,
      startDiscStyle: startNode.discStyle,
      startDiscSize: startNode.discSize,
      startDiscColor: startNode.discColorHex,
      showStartLabel: startNode.showLabel,
      startLabelColor: startNode.labelColorHex,
      startLabelPosition: startNode.labelPosition,
      showEndDisc: endNode.showDisc,
      endDiscStyle: endNode.discStyle,
      endDiscSize: endNode.discSize,
      endDiscColor: endNode.discColorHex,
      showEndLabel: endNode.showLabel,
      endLabelColor: endNode.labelColorHex,
      endLabelPosition: endNode.labelPosition,
      animateEndpoints: startNode.popIn || endNode.popIn
    };

    return {
      dataset: 'geodesic-route',
      selectionRule: arcMode === 'arch3d'
        ? 'true 3d vertical arch'
        : (arcMode === 'curved2d' ? 'curved planar arc' : (arcMode === 'line' ? 'straight chord line' : 'great-circle slerp arc')),
      featureId,
      featureSignature: featureId,
      layerName: `Route - ${name}`,
      displayName: name,
      sourceId: featureId,
      referenceZoom: Number.isFinite(Number(options.referenceZoom)) ? Number(options.referenceZoom) : 4,
      anchor: {
        lat: midPt.lat,
        lng: midPt.lng,
        point: midMerc
      },
      arcMode,
      curveBend,
      archCurvature,
      zArchElevation,
      archTilt,
      groundShadow,
      distanceKm,
      bearingDeg,
      chord: {
        length: built.chord.length,
        angleDeg: built.chord.angleDeg,
        nx: built.chord.nx,
        ny: built.chord.ny,
        midpoint: built.chord.midpoint,
        baseRing: built.baseRing
      },
      strokeWidth,
      strokeColor,
      strokeOpacity,
      lineStyle,
      dashLength,
      dashGap,
      taperEnabled,
      fillColor: strokeColor,
      fillOpacity: 0,
      animateReveal,
      revealDuration,
      easing,
      trailMode,
      cometLength,
      trackPathNull,
      standUpright,
      routeNodes,
      routeState,
      layers: [{
        id: 'route-arc',
        title: 'ROUTE ARC',
        isClosed: false,
        features: [{
          id: featureId,
          name,
          isClosed: false,
          rings: [ring]
        }],
        fillOpacity: 0,
        strokeColor,
        strokeOpacity
      }],
      labels
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = GeoRouteMath;
} else if (typeof window !== 'undefined') {
  window.GeoRouteMath = GeoRouteMath;
}
