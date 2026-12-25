/**
 * OpenGeo — RoadRoutingService
 *
 * Optional HTTPS road-network snapping via OSRM public API (driving / cycling / walking).
 * Strictly enforces:
 *   - NetworkPolicy.validateHttpsUrl + validateFinalUrl (SSRF & redirect protection)
 *   - AbortController timeout (default 10s)
 *   - Bounded response size limit (4 MB)
 *   - Bounded 32-entry LRU memory cache
 *   - Graceful Offline-First fallback (returns { ok: false, error } without throwing)
 */
(function () {
  'use strict';

  const ALLOWED_PROFILES = new Set(['driving', 'cycling', 'walking']);
  const DEFAULT_BASE_URL = 'https://router.project-osrm.org/route/v1';
  const MAX_CACHE_ENTRIES = 32;
  const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
  const MAX_WAYPOINTS = 25;

  function resolveNetworkPolicy(explicitPolicy) {
    if (explicitPolicy && typeof explicitPolicy.validateHttpsUrl === 'function') return explicitPolicy;
    if (typeof NetworkPolicy !== 'undefined') return NetworkPolicy;
    if (typeof window !== 'undefined' && window.NetworkPolicy) return window.NetworkPolicy;
    if (typeof globalThis !== 'undefined' && globalThis.NetworkPolicy) return globalThis.NetworkPolicy;
    return null;
  }

  class RoadRoutingService {
    constructor(options = {}) {
      this.baseUrl = String(options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
      this.timeoutMs = Number(options.timeoutMs) || 10000;
      this.fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : null;
      this.networkPolicy = options.networkPolicy || null;
      this._cache = new Map();
    }

    _cacheGet(key) {
      if (!this._cache.has(key)) return null;
      const val = this._cache.get(key);
      this._cache.delete(key);
      this._cache.set(key, val);
      return val;
    }

    _cacheSet(key, value) {
      if (this._cache.has(key)) this._cache.delete(key);
      this._cache.set(key, value);
      while (this._cache.size > MAX_CACHE_ENTRIES) {
        const oldest = this._cache.keys().next().value;
        if (oldest === undefined) break;
        this._cache.delete(oldest);
      }
    }

    buildOsrmUrl(waypoints, profile) {
      const safeProfile = ALLOWED_PROFILES.has(profile) ? profile : 'driving';
      const coords = waypoints
        .map(w => `${Number(w.lng).toFixed(5)},${Number(w.lat).toFixed(5)}`)
        .join(';');
      return `${this.baseUrl}/${safeProfile}/${coords}?overview=full&geometries=geojson&steps=false`;
    }

    /**
     * Snap an array of user path nodes onto real road geometry while preserving
     * all explicit Stops (Start, End, and intermediate stops with names/colors/pauseSec).
     */
    async snapPathToRoads(nodes, options = {}) {
      const list = Array.isArray(nodes) ? nodes : [];
      if (list.length < 2) {
        return { ok: false, error: 'At least 2 nodes are required to snap to roads.' };
      }

      // Extract anchor waypoints (always Start, End, and explicit Stops; fall back to sampled vertices)
      const anchors = [];
      for (let i = 0; i < list.length; i++) {
        if (i === 0 || i === list.length - 1 || list[i].isStop) {
          anchors.push(list[i]);
        }
      }
      // Preserve user via-points whenever total nodes <= MAX_WAYPOINTS; otherwise prioritize explicit stops
      let routingNodes;
      if (list.length <= MAX_WAYPOINTS) {
        routingNodes = list;
      } else if (anchors.length >= 2 && anchors.length <= MAX_WAYPOINTS) {
        routingNodes = anchors;
      } else {
        routingNodes = this._subsampleAnchors(anchors.length >= 2 ? anchors : list, MAX_WAYPOINTS);
      }

      const profile = ALLOWED_PROFILES.has(options.profile) ? options.profile : 'driving';
      const url = this.buildOsrmUrl(routingNodes, profile);

      // Strict SSRF & HTTPS check via shared NetworkPolicy
      const policy = resolveNetworkPolicy(this.networkPolicy);
      if (!policy || typeof policy.validateHttpsUrl !== 'function') {
        return { ok: false, error: 'NetworkPolicy is unavailable.' };
      }
      const urlCheck = policy.validateHttpsUrl(url);
      if (!urlCheck.ok) {
        return { ok: false, error: (urlCheck.error && urlCheck.error.message) || 'Blocked by NetworkPolicy.' };
      }

      const cacheKey = `${profile}|${routingNodes.map(n => `${Number(n.lat).toFixed(4)},${Number(n.lng).toFixed(4)}`).join(';')}`;
      const cached = this._cacheGet(cacheKey);
      if (cached) {
        return {
          ok: true,
          cached: true,
          distanceKm: cached.distanceKm,
          durationSec: cached.durationSec,
          nodes: this._mergeStopsIntoRoadCoordinates(cached.coordinates, routingNodes)
        };
      }

      const fetchFn = this.fetchImpl || (typeof fetch === 'function' ? ((u, init) => fetch(u, init)) : null);
      if (!fetchFn) {
        return { ok: false, error: 'Network fetch is unavailable in this environment.' };
      }

      const timeout = policy.timeoutMs(options.timeoutMs || this.timeoutMs, 10000);
      const maxBytes = policy.maxBytes(options.maxBytes || MAX_RESPONSE_BYTES, MAX_RESPONSE_BYTES);
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const onCallerAbort = () => { if (controller) controller.abort(); };
      if (options.signal) {
        if (options.signal.aborted) return { ok: false, error: 'Road snap cancelled.' };
        if (typeof options.signal.addEventListener === 'function') options.signal.addEventListener('abort', onCallerAbort, { once: true });
      }
      const timer = controller ? setTimeout(() => controller.abort(), timeout) : null;

      try {
        const res = await fetchFn(urlCheck.url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller ? controller.signal : undefined
        });

        const finalCheck = policy.validateFinalUrl(urlCheck.url, res && res.url);
        if (!finalCheck.ok) {
          return { ok: false, error: (finalCheck.error && finalCheck.error.message) || 'Redirect blocked by NetworkPolicy.' };
        }
        if (!res || !res.ok) {
          return { ok: false, error: `Road router HTTP ${res ? res.status : 'error'}.` };
        }

        const rawText = typeof policy.readBoundedText === 'function'
          ? await policy.readBoundedText(res, maxBytes)
          : await res.text();
        if (policy.utf8Bytes(rawText) > maxBytes) {
          return { ok: false, error: 'Road router response exceeded safety size limit.' };
        }

        const json = JSON.parse(rawText);
        if (!json || json.code !== 'Ok' || !Array.isArray(json.routes) || !json.routes.length) {
          return { ok: false, error: (json && json.message) || 'No road route found between these locations.' };
        }

        const route = json.routes[0];
        const coords = route.geometry && Array.isArray(route.geometry.coordinates)
          ? route.geometry.coordinates
          : [];
        if (coords.length < 2) {
          return { ok: false, error: 'Road router returned empty geometry.' };
        }

        // Light decimation if road polyline has > 1200 vertices to keep UI responsive
        const cleanCoords = this._decimateLngLat(coords, 1200);
        const distanceKm = Number(route.distance) > 0 ? Number(route.distance) / 1000 : 0;
        const durationSec = Number(route.duration) > 0 ? Number(route.duration) : 0;

        this._cacheSet(cacheKey, {
          coordinates: cleanCoords,
          distanceKm,
          durationSec
        });

        return {
          ok: true,
          cached: false,
          distanceKm,
          durationSec,
          nodes: this._mergeStopsIntoRoadCoordinates(cleanCoords, routingNodes)
        };
      } catch (err) {
        const isAbort = err && (err.name === 'AbortError' || /abort/i.test(String(err.message || '')));
        return {
          ok: false,
          error: isAbort ? 'Road snap timed out — using offline path.' : `Offline or router unreachable (${(err && err.message) || 'network error'}).`
        };
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    _subsampleAnchors(nodes, maxCount) {
      if (nodes.length <= maxCount) return nodes.slice();
      const out = [nodes[0]];
      const step = (nodes.length - 1) / (maxCount - 1);
      for (let i = 1; i < maxCount - 1; i++) {
        out.push(nodes[Math.round(i * step)]);
      }
      out.push(nodes[nodes.length - 1]);
      return out;
    }

    _decimateLngLat(coords, maxCount) {
      if (coords.length <= maxCount) return coords;
      const out = [coords[0]];
      const step = (coords.length - 1) / (maxCount - 1);
      for (let i = 1; i < maxCount - 1; i++) {
        out.push(coords[Math.round(i * step)]);
      }
      out.push(coords[coords.length - 1]);
      return out;
    }

    _mergeStopsIntoRoadCoordinates(coords, anchorStops) {
      const roadNodes = coords.map((c, idx) => ({
        id: `road-${idx}`,
        lng: Number(Number(c[0]).toFixed(5)),
        lat: Number(Number(c[1]).toFixed(5)),
        name: '',
        isStop: idx === 0 || idx === coords.length - 1,
        pauseSec: 0,
        color: idx === 0 ? '#10b981' : (idx === coords.length - 1 ? '#f59e0b' : '#38bdf8'),
        discStyle: idx === coords.length - 1 ? 'pulse' : 'dot-ring',
        discSize: 18,
        showDisc: true,
        showLabel: true,
        labelOffsetX: 0,
        labelOffsetY: 0
      }));

      // Re-attach Start and End metadata verbatim
      const firstStop = anchorStops[0];
      const lastStop = anchorStops[anchorStops.length - 1];
      if (firstStop) {
        Object.assign(roadNodes[0], {
          name: firstStop.name || 'Start',
          color: firstStop.color || '#10b981',
          discStyle: firstStop.discStyle || 'dot-ring',
          discSize: firstStop.discSize || 18,
          showDisc: firstStop.showDisc !== false,
          showLabel: firstStop.showLabel !== false,
          labelOffsetX: Number(firstStop.labelOffsetX) || 0,
          labelOffsetY: Number(firstStop.labelOffsetY) || 0,
          isStop: true
        });
      }
      if (lastStop) {
        Object.assign(roadNodes[roadNodes.length - 1], {
          name: lastStop.name || 'Destination',
          color: lastStop.color || '#f59e0b',
          discStyle: lastStop.discStyle || 'pulse',
          discSize: lastStop.discSize || 18,
          showDisc: lastStop.showDisc !== false,
          showLabel: lastStop.showLabel !== false,
          labelOffsetX: Number(lastStop.labelOffsetX) || 0,
          labelOffsetY: Number(lastStop.labelOffsetY) || 0,
          isStop: true
        });
      }

      // Project intermediate stops onto nearest road vertex monotonically
      let searchFrom = 1;
      for (let s = 1; s < anchorStops.length - 1; s++) {
        const stop = anchorStops[s];
        if (!stop.isStop) continue;
        let bestIdx = -1;
        let bestD2 = Infinity;
        for (let i = searchFrom; i < roadNodes.length - 1; i++) {
          const dLat = roadNodes[i].lat - stop.lat;
          let dLng = roadNodes[i].lng - stop.lng;
          if (dLng > 180) dLng -= 360;
          else if (dLng < -180) dLng += 360;
          const cosLat = Math.cos((stop.lat * Math.PI) / 180);
          const d2 = dLat * dLat + (dLng * cosLat) * (dLng * cosLat);
          if (d2 < bestD2) {
            bestD2 = d2;
            bestIdx = i;
          }
        }
        if (bestIdx > 0) {
          Object.assign(roadNodes[bestIdx], {
            name: stop.name || `Stop ${s}`,
            isStop: true,
            pauseSec: Number(stop.pauseSec) || 0,
            color: stop.color || '#38bdf8',
            discStyle: stop.discStyle || 'dot-ring',
            discSize: stop.discSize || 16,
            showDisc: stop.showDisc !== false,
            showLabel: stop.showLabel !== false,
            labelOffsetX: Number(stop.labelOffsetX) || 0,
            labelOffsetY: Number(stop.labelOffsetY) || 0,
            pointType: stop.pointType || undefined,
            labelPosition: stop.labelPosition || undefined,
            handleMode: stop.handleMode || undefined
          });
          searchFrom = bestIdx + 1;
        }
      }

      return roadNodes;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = RoadRoutingService;
  }
  if (typeof window !== 'undefined') {
    window.RoadRoutingService = RoadRoutingService;
  }
})();
