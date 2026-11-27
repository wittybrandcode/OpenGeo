/**
 * OpenGeo — GeoRouteMath (Functional Core)
 *
 * Pure mathematical geodesic routing using Spherical Linear Interpolation (SLERP)
 * for Great-Circle arcs across Web Mercator space (MAP_SIZE = 262144),
 * including continuous antimeridian unwrapping.
 */
class GeoRouteMath {
  static get MAP_SIZE() {
    return 262144;
  }

  static toRad(deg) {
    return (Number(deg) || 0) * (Math.PI / 180);
  }

  static toDeg(rad) {
    return (Number(rad) || 0) * (180 / Math.PI);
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

  static hexToRgb01Alpha(hex) {
    const clean = String(hex || '#f59e0b').replace('#', '').trim();
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      return [
        parseInt(clean.substring(0, 2), 16) / 255,
        parseInt(clean.substring(2, 4), 16) / 255,
        parseInt(clean.substring(4, 6), 16) / 255,
        1.0
      ];
    }
    return [0.96, 0.62, 0.04, 1.0];
  }

  static buildRoutePayload(options = {}) {
    const startLat = Number(options.startLat);
    const startLng = Number(options.startLng);
    const endLat = Number(options.endLat);
    const endLng = Number(options.endLng);
    if (!Number.isFinite(startLat) || !Number.isFinite(startLng) || !Number.isFinite(endLat) || !Number.isFinite(endLng)) {
      throw new Error('Route endpoints must have valid latitude and longitude.');
    }

    const name = String(options.name || 'Flight Route').replace(/[\r\n\t]/g, ' ').trim().slice(0, 80) || 'Flight Route';
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'route';
    const uid = Math.abs(Math.round((startLat * 1000 + startLng * 100 + endLat * 10 + endLng) * 17)) % 100000;
    const featureId = String(options.featureId || `route-${slug}-${uid}`).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 160);

    const arcPoints = this.greatCirclePoints(startLat, startLng, endLat, endLng, options.segments || 64);
    const ring = arcPoints.map(pt => this.latLngToBaseMercator(pt.lat, pt.lng, this.MAP_SIZE));
    const midPt = arcPoints[Math.floor(arcPoints.length / 2)];
    const midMerc = ring[Math.floor(ring.length / 2)];
    const strokeColor = Array.isArray(options.strokeColor) ? options.strokeColor : this.hexToRgb01Alpha(options.color || '#f59e0b');
    const strokeWidth = Math.max(1, Math.min(24, Number(options.strokeWidth) || 4));
    const zArchElevation = Math.max(0, Math.min(2000, Number(options.zArchElevation) || 0));
    const animateReveal = options.animateReveal !== false;
    const revealDuration = Math.max(0.2, Math.min(30, Number(options.revealDuration) || 2.5));
    const trackPathNull = options.trackPathNull === true;

    return {
      dataset: 'geodesic-route',
      selectionRule: 'great-circle slerp arc',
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
      strokeWidth,
      strokeColor,
      fillColor: strokeColor,
      fillOpacity: 0,
      zArchElevation,
      animateReveal,
      revealDuration,
      trackPathNull,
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
        strokeOpacity: 100
      }],
      labels: options.createLabel === false ? [] : [{
        name,
        point: midMerc,
        color: [1.0, 1.0, 1.0]
      }]
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = GeoRouteMath;
} else if (typeof window !== 'undefined') {
  window.GeoRouteMath = GeoRouteMath;
}

