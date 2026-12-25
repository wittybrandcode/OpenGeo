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
   * Computes pixel label offsets for Start (A) and End (B) so labels (including callout pills)
   * never collide with the disc, arc, or pulse ring, supporting 9 anchor presets + custom X/Y offsets.
   */
  static computeLabelOffset(role, positionMode, chord, discSize = 18, opts = {}) {
    const discR = Math.max(8, (Number(discSize) || 18) * 0.65);
    const labelText = String((opts && opts.labelText) || '');
    const isBoxed = opts && (opts.labelStyle === 'pill' || opts.labelStyle === 'tag');
    const padX = Number.isFinite(Number(opts && opts.labelPaddingX)) ? Number(opts.labelPaddingX) : 14;
    const padY = Number.isFinite(Number(opts && opts.labelPaddingY)) ? Number(opts.labelPaddingY) : 8;
    const customX = Number.isFinite(Number(opts && opts.offsetX)) ? Number(opts.offsetX) : 0;
    const customY = Number.isFinite(Number(opts && opts.offsetY)) ? Number(opts.offsetY) : 0;

    // Estimate rendered callout box half-extents for collision-free default placement
    const estHalfW = Math.max(24, Math.min(115, (labelText.length || 6) * 4.4 + (isBoxed ? padX : 4)));
    const estHalfH = isBoxed ? (11 + padY) : 11;
    const clearY = Math.round(discR + estHalfH + 10);
    const clearX = Math.round(discR + estHalfW + 10);
    const diagX = Math.round(discR * 0.7 + estHalfW * 0.72 + 8);
    const diagY = Math.round(discR * 0.7 + estHalfH + 8);

    const mode = String(positionMode || 'auto').toLowerCase();
    let bx = 0;
    let by = 0;
    if (mode === 'top') {
      bx = 0; by = -clearY;
    } else if (mode === 'bottom') {
      bx = 0; by = clearY + 2;
    } else if (mode === 'left') {
      bx = -clearX; by = 0;
    } else if (mode === 'right') {
      bx = clearX; by = 0;
    } else if (mode === 'top-left') {
      bx = -diagX; by = -diagY;
    } else if (mode === 'top-right') {
      bx = diagX; by = -diagY;
    } else if (mode === 'bottom-left') {
      bx = -diagX; by = diagY + 2;
    } else if (mode === 'bottom-right') {
      bx = diagX; by = diagY + 2;
    } else {
      // Auto mode: place cleanly outside the arc chord without touching the disc
      const dx = chord && Number.isFinite(chord.dx) ? chord.dx : 1;
      const dy = chord && Number.isFinite(chord.dy) ? chord.dy : 0;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const dir = role === 'start' ? -1 : 1;
      if (Math.abs(uy) < 0.45) {
        // Mostly horizontal route: place slightly outside + cleanly above/below disc
        bx = Math.round(ux * dir * (discR + estHalfW * 0.65 + 10));
        by = -(clearY - 2);
      } else {
        bx = Math.round(ux * dir * clearX);
        by = Math.round(uy * dir * clearY);
      }
    }
    return [Math.round(bx + customX), Math.round(by + customY)];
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
    const strokeCap = ['round', 'butt', 'projecting'].includes(String(options.strokeCap || '').toLowerCase())
      ? String(options.strokeCap).toLowerCase() : 'round';
    const strokeJoin = ['round', 'miter', 'bevel'].includes(String(options.strokeJoin || '').toLowerCase())
      ? String(options.strokeJoin).toLowerCase() : 'round';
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

    const allowedHeadStyles = ['none', 'arrow', 'plane', 'ship', 'dot'];
    const headStyle = allowedHeadStyles.includes(String(options.headStyle || '').toLowerCase())
      ? String(options.headStyle).toLowerCase()
      : 'none';
    const headSize = this.clamp(options.headSize, 8, 64, 22);
    const gradientStroke = options.gradientStroke === true;
    const casingEnabled = options.casingEnabled === true;
    const glowEnabled = options.glowEnabled === true;
    const showDistanceCounter = options.showDistanceCounter === true;
    const distanceUnit = String(options.distanceUnit || 'km').toLowerCase() === 'mi' ? 'mi' : 'km';
    const allowedLabelStyles = ['plain', 'pill', 'tag'];
    const labelStyle = allowedLabelStyles.includes(String(options.labelStyle || '').toLowerCase())
      ? String(options.labelStyle).toLowerCase()
      : 'plain';
    const labelRounded = options.labelRounded !== undefined
      ? Boolean(options.labelRounded)
      : (labelStyle === 'pill');
    const rawRadius = options.labelCornerRadius !== undefined
      ? this.clamp(options.labelCornerRadius, 0, 40, labelStyle === 'pill' ? 16 : 0)
      : (labelStyle === 'pill' ? 16 : 0);
    const labelCornerRadius = labelRounded ? rawRadius : 0;
    const labelPaddingX = this.clamp(options.labelPaddingX, 4, 48, 14);
    const labelPaddingY = this.clamp(options.labelPaddingY, 2, 32, 8);
    const labelBgOpacity = this.clamp(options.labelBgOpacity, 0, 100, 86);
    const labelAutoOrient = options.labelAutoOrient !== undefined ? Boolean(options.labelAutoOrient) : true;
    const labelRotation = this.clamp(options.labelRotation, -180, 180, 0);
    const autoArchHeight = options.autoArchHeight === true;
    const autoShy = options.autoShy !== undefined ? Boolean(options.autoShy) : false;
    const aeLabelColorIndex = this.clamp(options.aeLabelColorIndex, 1, 16, ((uid % 10) + 2));

    const rawStart = options.startNode || {};
    const rawEnd = options.endNode || {};
    const allowedDiscStyles = ['dot-ring', 'target', 'pulse', 'ring'];
    const startDiscStyle = allowedDiscStyles.includes(String(rawStart.discStyle || options.startDiscStyle || ''))
      ? String(rawStart.discStyle || options.startDiscStyle)
      : 'dot-ring';
    const endDiscStyle = allowedDiscStyles.includes(String(rawEnd.discStyle || options.endDiscStyle || ''))
      ? String(rawEnd.discStyle || options.endDiscStyle)
      : 'pulse';

    const rgbArrToHex = (v, fb) => typeof v === 'string' ? this.normalizeHex(v, fb) : (Array.isArray(v) && v.length >= 3 ? `#${v.slice(0, 3).map(x => Math.max(0, Math.min(255, Math.round((Number(x) || 0) * 255))).toString(16).padStart(2, '0')).join('')}` : fb);
    const toRgbaOpt = (v, fb) => Array.isArray(v) ? v.slice(0, 4) : (typeof v === 'string' ? this.hexToRgb01Alpha(v, fb) : undefined);
    const plateBgColor = toRgbaOpt(options.plateBg, '#0b0f17');
    const hasExplicitPlateText = options.plateText !== undefined && options.plateText !== null;
    const plateTextHex = hasExplicitPlateText ? rgbArrToHex(options.plateText, '#ffffff') : '#ffffff';
    const plateTextColor = toRgbaOpt(options.plateText, '#ffffff');
    const actorColor = toRgbaOpt(options.actorColor, colorHex);
    const rimStrokeColor = toRgbaOpt(options.rimStrokeColor, '#ffffff');
    const startDiscHex = this.normalizeHex(rawStart.discColorHex || options.startDiscColor, '#10b981');
    const endDiscHex = this.normalizeHex(rawEnd.discColorHex || options.endDiscColor, colorHex);
    const startLabelHex = hasExplicitPlateText && !options.preserveNodeLabelColors ? plateTextHex : this.normalizeHex(rawStart.labelColorHex || options.startLabelColor || plateTextHex, '#ffffff');
    const endLabelHex = hasExplicitPlateText && !options.preserveNodeLabelColors ? plateTextHex : this.normalizeHex(rawEnd.labelColorHex || options.endLabelColor || plateTextHex, '#ffffff');
    const startDiscSize = this.clamp(rawStart.discSize !== undefined ? rawStart.discSize : options.startDiscSize, 6, 64, 18);
    const endDiscSize = this.clamp(rawEnd.discSize !== undefined ? rawEnd.discSize : options.endDiscSize, 6, 64, 18);
    const startLabelPos = String(rawStart.labelPosition || options.startLabelPosition || 'auto');
    const endLabelPos = String(rawEnd.labelPosition || options.endLabelPosition || 'auto');
    const startLabelOffsetX = this.clamp(rawStart.labelOffsetX !== undefined ? rawStart.labelOffsetX : options.startLabelOffsetX, -400, 400, 0);
    const startLabelOffsetY = this.clamp(rawStart.labelOffsetY !== undefined ? rawStart.labelOffsetY : options.startLabelOffsetY, -400, 400, 0);
    const endLabelOffsetX = this.clamp(rawEnd.labelOffsetX !== undefined ? rawEnd.labelOffsetX : options.endLabelOffsetX, -400, 400, 0);
    const endLabelOffsetY = this.clamp(rawEnd.labelOffsetY !== undefined ? rawEnd.labelOffsetY : options.endLabelOffsetY, -400, 400, 0);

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
      labelOffsetX: startLabelOffsetX,
      labelOffsetY: startLabelOffsetY,
      labelBaseOffset: this.computeLabelOffset('start', startLabelPos, built.chord, startDiscSize, {
        labelText: startName, labelStyle, labelPaddingX, labelPaddingY
      }),
      labelOffset: this.computeLabelOffset('start', startLabelPos, built.chord, startDiscSize, {
        labelText: startName, labelStyle, labelPaddingX, labelPaddingY,
        offsetX: startLabelOffsetX, offsetY: startLabelOffsetY
      }),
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
      labelOffsetX: endLabelOffsetX,
      labelOffsetY: endLabelOffsetY,
      labelBaseOffset: this.computeLabelOffset('end', endLabelPos, built.chord, endDiscSize, {
        labelText: endName, labelStyle, labelPaddingX, labelPaddingY
      }),
      labelOffset: this.computeLabelOffset('end', endLabelPos, built.chord, endDiscSize, {
        labelText: endName, labelStyle, labelPaddingX, labelPaddingY,
        offsetX: endLabelOffsetX, offsetY: endLabelOffsetY
      }),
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
          color: plateTextColor ? plateTextColor.slice(0, 3) : [1.0, 1.0, 1.0]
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
      autoArchHeight,
      archTilt,
      groundShadow,
      color: colorHex,
      strokeWidth,
      strokeOpacity,
      lineStyle, strokeCap, strokeJoin,
      dashLength,
      dashGap,
      taperEnabled,
      gradientStroke,
      casingEnabled,
      glowEnabled,
      headStyle,
      headSize,
      showDistanceCounter,
      distanceUnit,
      labelStyle,
      labelRounded,
      labelCornerRadius,
      labelPaddingX,
      labelPaddingY,
      labelBgOpacity,
      labelAutoOrient,
      labelRotation,
      plateBg: plateBgColor,
      plateText: plateTextColor,
      actorColor,
      rimStrokeColor,
      autoShy,
      aeLabelColorIndex,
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
      startLabelOffsetX: startNode.labelOffsetX,
      startLabelOffsetY: startNode.labelOffsetY,
      showEndDisc: endNode.showDisc,
      endDiscStyle: endNode.discStyle,
      endDiscSize: endNode.discSize,
      endDiscColor: endNode.discColorHex,
      showEndLabel: endNode.showLabel,
      endLabelColor: endNode.labelColorHex,
      endLabelPosition: endNode.labelPosition,
      endLabelOffsetX: endNode.labelOffsetX,
      endLabelOffsetY: endNode.labelOffsetY,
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
      autoArchHeight,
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
      lineStyle, strokeCap, strokeJoin,
      dashLength,
      dashGap,
      taperEnabled,
      gradientStroke,
      casingEnabled,
      glowEnabled,
      headStyle,
      headSize,
      showDistanceCounter,
      distanceUnit,
      labelStyle,
      labelRounded,
      labelCornerRadius,
      labelPaddingX,
      labelPaddingY,
      labelBgOpacity,
      labelAutoOrient,
      labelRotation,
      plateBg: plateBgColor,
      plateText: plateTextColor,
      actorColor,
      rimStrokeColor,
      autoShy,
      aeLabelColorIndex,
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

  /**
   * Broadcast style presets (D1).
   */
  static get PRESETS() {
    return Object.freeze({
      news3d: {
        label: 'News 3D',
        arcMode: 'arch3d',
        archCurvature: 100,
        autoArchHeight: true,
        zArchElevation: 180,
        archTilt: 68,
        groundShadow: true,
        color: '#f59e0b',
        strokeWidth: 4.5,
        lineStyle: 'solid',
        gradientStroke: true,
        casingEnabled: false,
        glowEnabled: true,
        taperEnabled: false,
        headStyle: 'arrow',
        headSize: 22,
        showDistanceCounter: true,
        labelStyle: 'pill',
        labelRounded: true,
        labelCornerRadius: 16,
        labelPaddingX: 14,
        labelPaddingY: 8,
        labelBgOpacity: 86,
        labelAutoOrient: true,
        labelRotation: 0,
        startDiscStyle: 'dot-ring',
        startDiscColor: '#10b981',
        endDiscStyle: 'pulse',
        endDiscColor: '#f59e0b',
        trailMode: 'draw',
        easing: 'easeInOut',
        autoShy: true,
        trackPathNull: true
      },
      documentary: {
        label: 'Documentary',
        arcMode: 'curved2d',
        curveBend: 40,
        groundShadow: true,
        color: '#ffffff',
        strokeWidth: 3.5,
        lineStyle: 'dashed',
        gradientStroke: false,
        casingEnabled: true,
        glowEnabled: false,
        taperEnabled: false,
        headStyle: 'plane',
        headSize: 24,
        showDistanceCounter: true,
        labelStyle: 'tag',
        labelRounded: false,
        labelCornerRadius: 0,
        labelPaddingX: 14,
        labelPaddingY: 7,
        labelBgOpacity: 92,
        labelAutoOrient: true,
        labelRotation: 0,
        startDiscStyle: 'dot-ring',
        startDiscColor: '#10b981',
        endDiscStyle: 'dot-ring',
        endDiscColor: '#38bdf8',
        trailMode: 'draw',
        easing: 'easeInOut',
        autoShy: true,
        trackPathNull: true
      },
      tactical: {
        label: 'Tactical',
        arcMode: 'arch3d',
        archCurvature: 120,
        autoArchHeight: true,
        zArchElevation: 220,
        archTilt: 74,
        groundShadow: true,
        color: '#ef4444',
        strokeWidth: 4,
        lineStyle: 'solid',
        gradientStroke: false,
        casingEnabled: false,
        glowEnabled: true,
        taperEnabled: true,
        headStyle: 'dot',
        headSize: 18,
        showDistanceCounter: true,
        labelStyle: 'tag',
        labelRounded: false,
        labelCornerRadius: 0,
        labelPaddingX: 12,
        labelPaddingY: 6,
        labelBgOpacity: 90,
        labelAutoOrient: true,
        labelRotation: 0,
        startDiscStyle: 'target',
        startDiscColor: '#f97316',
        endDiscStyle: 'pulse',
        endDiscColor: '#ef4444',
        trailMode: 'comet',
        easing: 'easeOut',
        autoShy: true,
        trackPathNull: true
      },
      minimal: {
        label: 'Minimal',
        arcMode: 'curved2d',
        curveBend: 30,
        groundShadow: false,
        color: '#38bdf8',
        strokeWidth: 2.5,
        lineStyle: 'solid',
        gradientStroke: false,
        casingEnabled: false,
        glowEnabled: false,
        taperEnabled: false,
        headStyle: 'arrow',
        headSize: 18,
        showDistanceCounter: false,
        labelStyle: 'plain',
        labelRounded: false,
        labelCornerRadius: 0,
        labelAutoOrient: true,
        labelRotation: 0,
        startDiscStyle: 'ring',
        startDiscColor: '#38bdf8',
        endDiscStyle: 'ring',
        endDiscColor: '#a855f7',
        trailMode: 'draw',
        easing: 'easeInOut',
        autoShy: true,
        trackPathNull: false
      }
    });
  }

  /**
   * Computes 3 cinematic Auto-Fly camera keyframes along a route (C1).
   */
  static computeCameraFlyoverKeyframes(routeState, options = {}) {
    if (!routeState) return [];
    const sLat = Number(routeState.startLat);
    const sLng = Number(routeState.startLng);
    const eLat = Number(routeState.endLat);
    const eLng = Number(routeState.endLng);
    if (!Number.isFinite(sLat) || !Number.isFinite(sLng) || !Number.isFinite(eLat) || !Number.isFinite(eLng)) return [];

    const startTime = Number.isFinite(Number(options.startTime)) ? Number(options.startTime) : 0;
    const duration = this.clamp(options.duration !== undefined ? options.duration : routeState.revealDuration, 0.5, 30, 2.5);
    const distKm = this.haversineDistanceKm(sLat, sLng, eLat, eLng);

    // Choose harmonious overview zoom and close-up endpoint zoom from real distance
    const fitZoom = this.clamp(Math.log2(26000 / Math.max(40, distKm)), 1.8, 12.5, 4.5);
    const closeZoom = this.clamp(fitZoom + 1.65, 2.5, 14.0, 6.0);
    const midPt = this.greatCirclePoints(sLat, sLng, eLat, eLng, 8)[4] || { lat: (sLat + eLat) / 2, lng: (sLng + eLng) / 2 };
    let endLngUnwrapped = eLng;
    while (endLngUnwrapped - sLng > 180) endLngUnwrapped -= 360;
    while (endLngUnwrapped - sLng < -180) endLngUnwrapped += 360;
    const targetMidLng = (sLng + endLngUnwrapped) * 0.5;
    let midLngUnwrapped = Number(midPt.lng);
    if (!Number.isFinite(midLngUnwrapped)) midLngUnwrapped = targetMidLng;
    while (midLngUnwrapped - targetMidLng > 180) midLngUnwrapped -= 360;
    while (midLngUnwrapped - targetMidLng < -180) midLngUnwrapped += 360;
    const is3D = routeState.arcMode === 'arch3d';

    return [
      {
        time: startTime,
        lat: sLat,
        lng: sLng,
        zoom: Number(closeZoom.toFixed(2)),
        pitch: is3D ? 28 : 10,
        bearing: 0
      },
      {
        time: startTime + duration * 0.5,
        lat: Number(midPt.lat.toFixed(4)),
        lng: Number(midLngUnwrapped.toFixed(4)),
        zoom: Number(fitZoom.toFixed(2)),
        pitch: is3D ? 38 : 15,
        bearing: 0
      },
      {
        time: startTime + duration + 0.25,
        lat: eLat,
        lng: Number(endLngUnwrapped.toFixed(4)),
        zoom: Number(closeZoom.toFixed(2)),
        pitch: is3D ? 28 : 10,
        bearing: 0
      }
    ];
  }

  /**
   * Builds connected multi-stop journey payloads: A -> W1 -> W2 -> B (B1).
   */
  static buildMultiStopPayloads(baseState, waypoints = []) {
    const validStops = (Array.isArray(waypoints) ? waypoints : []).filter(
      w => w && Number.isFinite(Number(w.lat)) && Number.isFinite(Number(w.lng))
    );
    const chain = [
      { lat: Number(baseState.startLat), lng: Number(baseState.startLng), name: baseState.startName || 'Origin' },
      ...validStops.map((w, idx) => ({ lat: Number(w.lat), lng: Number(w.lng), name: w.name || `Stop ${idx + 1}` })),
      { lat: Number(baseState.endLat), lng: Number(baseState.endLng), name: baseState.endName || 'Destination' }
    ];
    if (chain.length < 2) return [];
    const stamp = Date.now().toString(36);
    const payloads = [];
    for (let i = 0; i < chain.length - 1; i++) {
      const from = chain[i];
      const to = chain[i + 1];
      const legName = `${from.name} → ${to.name}`;
      payloads.push(this.buildRoutePayload(Object.assign({}, baseState, {
        featureId: `route-leg-${stamp}-${i + 1}`,
        name: legName,
        startLat: from.lat,
        startLng: from.lng,
        startName: from.name,
        endLat: to.lat,
        endLng: to.lng,
        endName: to.name,
        // Avoid doubling discs on shared intermediate stops
        showStartDisc: i === 0 ? baseState.showStartDisc !== false : false,
        showStartLabel: i === 0 ? baseState.showStartLabel !== false : false
      })));
    }
    return payloads;
  }

  /**
   * Builds Hub & Spoke fan payloads radiating from Start A to multiple targets B1..Bn (B2).
   */
  static buildHubFanPayloads(baseState, targets = []) {
    const validTargets = (Array.isArray(targets) ? targets : []).filter(
      t => t && Number.isFinite(Number(t.lat)) && Number.isFinite(Number(t.lng))
    );
    if (!validTargets.length) return [];
    const stamp = Date.now().toString(36);
    return validTargets.map((t, idx) => {
      const targetName = this.sanitizeName(t.name, `Target ${idx + 1}`, 60);
      return this.buildRoutePayload(Object.assign({}, baseState, {
        featureId: `route-fan-${stamp}-${idx + 1}`,
        name: `${baseState.startName || 'Hub'} → ${targetName}`,
        endLat: Number(t.lat),
        endLng: Number(t.lng),
        endName: targetName,
        color: t.color || baseState.color,
        endDiscColor: t.color || baseState.endDiscColor,
        // Draw shared hub disc & label only once on the primary spoke
        showStartDisc: idx === 0 ? baseState.showStartDisc !== false : false,
        showStartLabel: idx === 0 ? baseState.showStartLabel !== false : false
      }));
    });
  }

  /**
   * Zero-dependency CSV & GPX route importer (B3).
   * CSV columns: startName,startLat,startLng,endName,endLat,endLng[,color]
   * GPX: parses <trkpt lat=".." lon=".."> or <wpt lat=".." lon="..">
   */
  static parseRouteImportText(text, fileName = '') {
    const raw = String(text || '').trim();
    if (!raw) return { format: 'unknown', routes: [], waypoints: [] };
    const lowerName = String(fileName || '').toLowerCase();

    if (lowerName.endsWith('.gpx') || raw.indexOf('<gpx') !== -1 || raw.indexOf('<trkpt') !== -1 || raw.indexOf('<wpt') !== -1) {
      const pts = [];
      const tagRe = /<(?:trkpt|wpt|rtept)\b([^>]*)>([\s\S]*?)<\/(?:trkpt|wpt|rtept)>|<(?:trkpt|wpt|rtept)\b([^>]*)\/>/gi;
      let m;
      while ((m = tagRe.exec(raw)) !== null) {
        const attrs = m[1] || m[3] || '';
        const body = m[2] || '';
        const latM = /\blat=["'](-?[0-9.]+)["']/i.exec(attrs);
        const lonM = /\blon=["'](-?[0-9.]+)["']/i.exec(attrs);
        if (!latM || !lonM) continue;
        const lat = Number(latM[1]);
        const lng = Number(lonM[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const nmM = /<name>([^<]+)<\/name>/i.exec(body);
        pts.push({ lat, lng, name: nmM ? nmM[1].trim() : '' });
      }
      if (pts.length < 2) return { format: 'gpx', routes: [], waypoints: [] };
      // Downsample GPX trackpoints into at most 6 clean stops (start + up to 4 stops + end)
      const sampled = [];
      const maxStops = Math.min(pts.length, 6);
      for (let i = 0; i < maxStops; i++) {
        const idx = Math.round((i / (maxStops - 1)) * (pts.length - 1));
        const p = pts[idx];
        sampled.push({
          lat: p.lat,
          lng: p.lng,
          name: p.name || (i === 0 ? 'Start' : (i === maxStops - 1 ? 'Finish' : `Point ${i}`))
        });
      }
      return {
        format: 'gpx',
        routes: [{
          startName: sampled[0].name,
          startLat: sampled[0].lat,
          startLng: sampled[0].lng,
          endName: sampled[sampled.length - 1].name,
          endLat: sampled[sampled.length - 1].lat,
          endLng: sampled[sampled.length - 1].lng
        }],
        waypoints: sampled.slice(1, -1)
      };
    }

    // CSV parser
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const routes = [];
    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].split(',').map(c => c.replace(/^["']|["']$/g, '').trim());
      if (cols.length < 6) continue;
      const sLat = Number(cols[1]);
      const sLng = Number(cols[2]);
      const eLat = Number(cols[4]);
      const eLng = Number(cols[5]);
      if (!Number.isFinite(sLat) || !Number.isFinite(sLng) || !Number.isFinite(eLat) || !Number.isFinite(eLng)) {
        continue; // Skip header row or malformed lines
      }
      routes.push({
        startName: cols[0] || 'Origin',
        startLat: sLat,
        startLng: sLng,
        endName: cols[3] || 'Destination',
        endLat: eLat,
        endLng: eLng,
        color: cols[6] && /^#?[0-9a-f]{3,6}$/i.test(cols[6]) ? this.normalizeHex(cols[6]) : undefined
      });
    }
    return { format: 'csv', routes, waypoints: [] };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = GeoRouteMath;
}
if (typeof window !== 'undefined') {
  window.GeoRouteMath = GeoRouteMath;
}
