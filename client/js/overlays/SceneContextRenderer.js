/**
 * OpenGeo — SceneContextRenderer (Ring 1: 07-feature-registry)
 *
 * Unified Cross-System Scene Backdrop, Universal Magnetic Snap Index,
 * Scene Bounds Calculator, and Geo-Primitive Extractor.
 *
 * Reads ONLY from Ring 1 `FeatureRegistry` (ZERO Ring 2 peer imports).
 * Exposed to all Ring 2 Feature Studios via `app.systemContext.scene`.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'opengeo_scene_refs_v1';
  const BASE_WORLD = 262144;
  const HALF_WORLD = BASE_WORLD / 2;

  const DEFAULT_PREFS = Object.freeze({
    enabled: true,
    routes: true,
    paths: true,
    regions: true,
    pins: true,
    labels: true,
    snap: true,
    opacity: 0.58
  });

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function worldToLatLng(wx, wy) {
    const wrappedX = ((wx % BASE_WORLD) + BASE_WORLD) % BASE_WORLD;
    const lng = (wrappedX / BASE_WORLD) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / BASE_WORLD;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat: clamp(lat, -85.05, 85.05), lng };
  }

  function latLngToWorld(lat, lng) {
    if (typeof MercatorProjection !== 'undefined' && typeof MercatorProjection.latLngToWorldPoint === 'function') {
      const p = MercatorProjection.latLngToWorldPoint(lat, lng, 10, 256);
      return [p.x, p.y];
    }
    const safeLat = clamp(Number(lat) || 0, -85.05112878, 85.05112878);
    const sinLat = Math.sin((safeLat * Math.PI) / 180);
    const yNorm = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
    return [
      ((((Number(lng) || 0) + 180) % 360 + 360) % 360) / 360 * BASE_WORLD,
      clamp(yNorm * BASE_WORLD, 0, BASE_WORLD)
    ];
  }

  function cssColorFromArray(arr, fallback) {
    if (typeof arr === 'string' && arr.trim()) return arr.trim();
    if (!Array.isArray(arr) || arr.length < 3) return fallback;
    const r = clamp(Math.round((Number(arr[0]) || 0) * 255), 0, 255);
    const g = clamp(Math.round((Number(arr[1]) || 0) * 255), 0, 255);
    const b = clamp(Math.round((Number(arr[2]) || 0) * 255), 0, 255);
    return `rgb(${r},${g},${b})`;
  }

  function categoryForType(type) {
    if (type === 'route') return 'routes';
    if (type === 'path') return 'paths';
    if (type === 'pin') return 'pins';
    return 'regions';
  }

  class SceneContextRenderer {
    constructor(featureRegistry) {
      this._registry = featureRegistry || null;
      this._prefs = this._loadPrefs();
    }

    setRegistry(featureRegistry) {
      this._registry = featureRegistry || null;
    }

    _loadPrefs() {
      const merged = Object.assign({}, DEFAULT_PREFS);
      try {
        if (typeof localStorage !== 'undefined') {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              for (const k of ['enabled', 'routes', 'paths', 'regions', 'pins', 'labels', 'snap']) {
                if (typeof parsed[k] === 'boolean') merged[k] = parsed[k];
              }
              if (Number.isFinite(Number(parsed.opacity))) {
                merged.opacity = clamp(Number(parsed.opacity), 0.15, 0.95);
              }
            }
          }
        }
      } catch (_e) {}
      return merged;
    }

    getPrefs() {
      return Object.assign({}, this._prefs);
    }

    setPrefs(partial = {}) {
      if (!partial || typeof partial !== 'object') return this.getPrefs();
      let changed = false;
      for (const k of ['enabled', 'routes', 'paths', 'regions', 'pins', 'labels', 'snap']) {
        if (typeof partial[k] === 'boolean' && this._prefs[k] !== partial[k]) {
          this._prefs[k] = partial[k];
          changed = true;
        }
      }
      if (partial.opacity !== undefined && Number.isFinite(Number(partial.opacity))) {
        const nextOp = clamp(Number(partial.opacity), 0.15, 0.95);
        if (Math.abs(this._prefs.opacity - nextOp) > 0.001) {
          this._prefs.opacity = nextOp;
          changed = true;
        }
      }
      if (changed) {
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this._prefs));
          }
        } catch (_e) {}
        if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
          globalEventBus.emit('studio:scenePrefsChanged', this.getPrefs());
        }
      }
      return this.getPrefs();
    }

    _listVisibleFeatures(excludeFeatureId) {
      if (!this._registry || typeof this._registry.list !== 'function') return [];
      const ex = excludeFeatureId ? String(excludeFeatureId) : '';
      return this._registry.list().filter(it => it && it.visible !== false && (!ex || it.id !== ex));
    }

    getSummary(excludeFeatureId = null) {
      const items = this._listVisibleFeatures(excludeFeatureId);
      const summary = { routes: 0, paths: 0, regions: 0, pins: 0, total: 0 };
      for (let i = 0; i < items.length; i++) {
        const cat = categoryForType(items[i].type);
        summary[cat]++;
        summary.total++;
      }
      return summary;
    }

    _makeProjector(viewport) {
      const vw = Number(viewport && viewport.width) || 0;
      const vh = Number(viewport && viewport.height) || 0;
      if (viewport && typeof viewport.worldToScreen === 'function' && typeof viewport.latLngToScreen === 'function') {
        return {
          width: vw,
          height: vh,
          worldToScreen: (wx, wy) => viewport.worldToScreen(wx, wy),
          latLngToScreen: (lat, lng) => viewport.latLngToScreen(lat, lng)
        };
      }
      const zoom = Number(viewport && viewport.zoom) || 2;
      const tileSize = Number(viewport && viewport.tileSize) || 256;
      const displayWorld = Math.pow(2, zoom) * tileSize;
      const scale = displayWorld / BASE_WORLD;
      const centerW = latLngToWorld(viewport && viewport.centerLat, viewport && viewport.centerLng);
      const worldToScreen = (wx, wy) => {
        const cx = ((wx % BASE_WORLD) + BASE_WORLD) % BASE_WORLD;
        let dx = cx - centerW[0];
        if (dx > HALF_WORLD) dx -= BASE_WORLD;
        else if (dx < -HALF_WORLD) dx += BASE_WORLD;
        return {
          x: vw / 2 + dx * scale,
          y: vh / 2 + (wy - centerW[1]) * scale
        };
      };
      return {
        width: vw,
        height: vh,
        worldToScreen,
        latLngToScreen: (lat, lng) => {
          const w = latLngToWorld(lat, lng);
          return worldToScreen(w[0], w[1]);
        }
      };
    }

    _projectRingUnwrapped(ring, proj) {
      if (!Array.isArray(ring) || ring.length < 2) return [];
      const out = [];
      let prevSx = null;
      let prevRx = null;
      const worldSpan = proj.worldToScreen(BASE_WORLD, 0).x - proj.worldToScreen(0, 0).x;
      const span = Math.abs(worldSpan) > 1 ? Math.abs(worldSpan) : 0;
      for (let i = 0; i < ring.length; i++) {
        const pt = ring[i];
        if (!Array.isArray(pt) || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
        const sp = proj.worldToScreen(pt[0], pt[1]);
        let sx = sp.x;
        if (prevSx !== null && span > 0) {
          let diff = sx - prevSx;
          if (diff > span / 2) sx -= span;
          else if (diff < -span / 2) sx += span;
        }
        prevSx = sx;
        prevRx = pt[0];
        out.push({ x: sx, y: sp.y, rawX: prevRx });
      }
      return out;
    }

    _drawMicroTag(ctx, x, y, text, borderColor, opacity) {
      if (!text || typeof ctx.fillText !== 'function') return;
      ctx.save();
      ctx.globalAlpha = clamp(opacity + 0.22, 0.3, 0.92);
      ctx.font = '600 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      const tw = (typeof ctx.measureText === 'function' ? ctx.measureText(text).width : text.length * 5.8) + 10;
      const th = 15;
      ctx.fillStyle = 'rgba(10, 15, 24, 0.84)';
      ctx.strokeStyle = borderColor || 'rgba(103, 232, 249, 0.55)';
      ctx.lineWidth = 1;
      ctx.fillRect(x - tw / 2, y - th / 2, tw, th);
      ctx.strokeRect(x - tw / 2, y - th / 2, tw, th);
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y + 0.5);
      ctx.restore();
    }

    _drawTargetDot(ctx, x, y, color, opacity, shape = 'circle') {
      ctx.save();
      ctx.globalAlpha = clamp(opacity + 0.12, 0.25, 0.9);
      ctx.beginPath();
      ctx.arc(x, y, 9.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.55)';
      ctx.lineWidth = 1.15;
      ctx.setLineDash([3, 2]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = color || '#38bdf8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.25;
      if (shape === 'square') {
        ctx.fillRect(x - 4.5, y - 4.5, 9, 9);
        ctx.strokeRect(x - 4.5, y - 4.5, 9, 9);
      } else if (shape === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(x, y - 6);
        ctx.lineTo(x + 6, y);
        ctx.lineTo(x, y + 6);
        ctx.lineTo(x - 6, y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (shape === 'pin') {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 5.5, y - 9);
        ctx.arc(x, y - 12, 6, Math.PI * 0.85, Math.PI * 0.15, false);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y - 12, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    renderBackdrop(ctx, viewport, options = {}) {
      const snapNodes = [];
      const hitTargets = [];
      if (!ctx || !viewport) return { snapNodes, hitTargets };

      const prefs = Object.assign({}, this._prefs, options.prefs || {});
      if (!prefs.enabled) return { snapNodes, hitTargets };

      const phase = options.phase || 'all'; // 'all' | 'underlay' (regions only) | 'overlay' (routes, paths, pins)
      const opacity = clamp(Number(prefs.opacity) || 0.58, 0.15, 0.95);
      const showLabels = prefs.labels !== false && options.showLabels !== false;
      const proj = this._makeProjector(viewport);
      const items = this._listVisibleFeatures(options.excludeFeatureId);
      if (!items.length) return { snapNodes, hitTargets };

      const regions = [];
      const paths = [];
      const routes = [];
      const pins = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const cat = categoryForType(it.type);
        if (cat === 'regions') regions.push(it);
        else if (cat === 'paths') paths.push(it);
        else if (cat === 'routes') routes.push(it);
        else if (cat === 'pins') pins.push(it);
      }

      // Pass 1: Regions (GeoJSON, Country, Continent)
      if ((phase === 'all' || phase === 'underlay') && prefs.regions) {
        for (let i = 0; i < regions.length; i++) {
          this._renderRegionRef(ctx, proj, regions[i], opacity, showLabels, snapNodes, hitTargets);
        }
      }

      if (phase === 'underlay') return { snapNodes, hitTargets };

      // Pass 2: Ground Paths
      if (prefs.paths) {
        for (let i = 0; i < paths.length; i++) {
          this._renderPathRef(ctx, proj, paths[i], i + 1, opacity, showLabels, snapNodes, hitTargets);
        }
      }

      // Pass 3: Geodesic / 3D Route Arcs
      if (prefs.routes) {
        for (let i = 0; i < routes.length; i++) {
          this._renderRouteRef(ctx, proj, routes[i], i + 1, opacity, showLabels, snapNodes, hitTargets);
        }
      }

      // Pass 4: Spatial Pins
      if (prefs.pins) {
        for (let i = 0; i < pins.length; i++) {
          this._renderPinRef(ctx, proj, pins[i], opacity, showLabels, snapNodes, hitTargets);
        }
      }

      return { snapNodes, hitTargets };
    }

    _renderRegionRef(ctx, proj, item, opacity, showLabels, snapNodes, hitTargets) {
      const payload = item.previewPayload;
      const strokeCol = cssColorFromArray(payload && (payload.strokeColor || payload.fillColor), '#34d399');
      const fillCol = cssColorFromArray(payload && (payload.fillColor || payload.strokeColor), '#10b981');

      if (payload && Array.isArray(payload.layers)) {
        ctx.save();
        for (let l = 0; l < payload.layers.length; l++) {
          const layer = payload.layers[l] || {};
          const closed = layer.isClosed !== false;
          const feats = Array.isArray(layer.features) ? layer.features : [];
          for (let f = 0; f < feats.length; f++) {
            const rings = Array.isArray(feats[f] && feats[f].rings) ? feats[f].rings : [];
            if (!rings.length) continue;
            ctx.beginPath();
            let drew = false;
            for (let r = 0; r < rings.length; r++) {
              const pts = this._projectRingUnwrapped(rings[r], proj);
              if (pts.length < (closed ? 3 : 2)) continue;
              ctx.moveTo(pts[0].x, pts[0].y);
              for (let p = 1; p < pts.length; p++) ctx.lineTo(pts[p].x, pts[p].y);
              if (closed) ctx.closePath();
              drew = true;
            }
            if (!drew) continue;
            if (closed) {
              ctx.globalAlpha = opacity * 0.16;
              ctx.fillStyle = feats[f].fillColor ? cssColorFromArray(feats[f].fillColor, fillCol) : fillCol;
              ctx.fill('evenodd');
            }
            ctx.globalAlpha = opacity * 0.72;
            ctx.strokeStyle = feats[f].strokeColor ? cssColorFromArray(feats[f].strokeColor, strokeCol) : strokeCol;
            ctx.lineWidth = 1.4;
            ctx.setLineDash([4, 3]);
            ctx.stroke();
          }
        }
        ctx.setLineDash([]);
        ctx.restore();
      }

      const anchor = item.anchor || (payload && payload.anchor);
      if (anchor && Number.isFinite(Number(anchor.lat)) && Number.isFinite(Number(anchor.lng))) {
        const sp = proj.latLngToScreen(Number(anchor.lat), Number(anchor.lng));
        const node = {
          x: sp.x, y: sp.y,
          lat: Number(anchor.lat), lng: Number(anchor.lng),
          name: item.name || 'Region',
          sourceType: 'region',
          sourceBadge: item.type === 'country' ? 'Country' : 'GeoJSON',
          featureId: item.id,
          featureName: item.name || item.id,
          role: 'centroid',
          color: fillCol
        };
        snapNodes.push(node);
        hitTargets.push({ x: sp.x, y: sp.y, featureId: item.id, type: item.type, name: item.name });
        this._drawTargetDot(ctx, sp.x, sp.y, fillCol, opacity * 0.75, 'diamond');
        if (showLabels && item.name) {
          this._drawMicroTag(ctx, sp.x, sp.y + 17, item.name, fillCol, opacity * 0.85);
        }
      }
    }

    _renderPathRef(ctx, proj, item, idx, opacity, showLabels, snapNodes, hitTargets) {
      const payload = item.previewPayload;
      if (!payload) return;
      const ps = payload.pathState || {};
      const color = ps.color || cssColorFromArray(payload.strokeColor, '#38bdf8');
      const firstLayer = Array.isArray(payload.layers) ? payload.layers[0] : null;
      const firstFeat = firstLayer && Array.isArray(firstLayer.features) ? firstLayer.features[0] : null;
      const rings = (firstFeat && Array.isArray(firstFeat.rings)) ? firstFeat.rings : [];

      if (rings.length && rings[0].length >= 2) {
        const pts = this._projectRingUnwrapped(rings[0], proj);
        if (pts.length >= 2) {
          ctx.save();
          ctx.globalAlpha = opacity * 0.85;
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
          const mid = pts[Math.floor(pts.length / 2)];
          hitTargets.push({ x: mid.x, y: mid.y, featureId: item.id, type: 'path', name: item.name });
        }
      }

      const rawNodes = Array.isArray(ps.nodes) ? ps.nodes : (Array.isArray(payload.pathStops) ? payload.pathStops : []);
      for (let nIdx = 0; nIdx < rawNodes.length; nIdx++) {
        const n = rawNodes[nIdx];
        if (!n || !Number.isFinite(Number(n.lat)) || !Number.isFinite(Number(n.lng))) continue;
        const isEdge = nIdx === 0 || nIdx === rawNodes.length - 1;
        const isStop = isEdge || n.isStop === true || n.pointType === 'stop' || n.pointType === 'pass';
        if (!isStop) continue;
        const sp = proj.latLngToScreen(Number(n.lat), Number(n.lng));
        const nodeColor = n.color || n.discColorHex || color;
        const label = n.name || (nIdx === 0 ? 'Start' : (nIdx === rawNodes.length - 1 ? 'End' : `Stop ${nIdx}`));
        snapNodes.push({
          x: sp.x, y: sp.y,
          lat: Number(n.lat), lng: Number(n.lng),
          name: label,
          sourceType: 'path',
          sourceBadge: `Path #${idx}`,
          featureId: item.id,
          featureName: item.name || ps.name || item.id,
          role: nIdx === 0 ? 'start' : (nIdx === rawNodes.length - 1 ? 'end' : 'stop'),
          color: nodeColor
        });
        hitTargets.push({ x: sp.x, y: sp.y, featureId: item.id, type: 'path', name: item.name });
        const shape = n.discStyle === 'square' ? 'square' : (n.discStyle === 'diamond' ? 'diamond' : (n.discStyle === 'location' ? 'pin' : 'circle'));
        this._drawTargetDot(ctx, sp.x, sp.y, nodeColor, opacity, shape);
        if (showLabels) {
          this._drawMicroTag(ctx, sp.x, sp.y + 18, `P${idx} · ${label}`, nodeColor, opacity);
        }
      }
    }

    _renderRouteRef(ctx, proj, item, idx, opacity, showLabels, snapNodes, hitTargets) {
      const payload = item.previewPayload;
      if (!payload) return;
      const rs = payload.routeState || {};
      const color = rs.color || cssColorFromArray(payload.strokeColor, '#f59e0b');
      const firstLayer = Array.isArray(payload.layers) ? payload.layers[0] : null;
      const firstFeat = firstLayer && Array.isArray(firstLayer.features) ? firstLayer.features[0] : null;
      const rings = (firstFeat && Array.isArray(firstFeat.rings)) ? firstFeat.rings : [];

      if (rings.length && rings[0].length >= 2) {
        let pts = this._projectRingUnwrapped(rings[0], proj);
        if (pts.length >= 2) {
          if (rs.arcMode === 'arch3d') {
            const pA = pts[0];
            const pB = pts[pts.length - 1];
            const chordLen = Math.hypot(pB.x - pA.x, pB.y - pA.y);
            const curv = (rs.archCurvature !== undefined ? Number(rs.archCurvature) : 100) / 100;
            const liftPx = Math.min(Math.max(20, chordLen * 0.3), Math.max(16, (Number(rs.zArchElevation) || 180) * 0.36)) * curv;
            pts = pts.map((pt, j) => {
              const t = j / (pts.length - 1);
              return { x: pt.x, y: pt.y - Math.sin(Math.PI * t) * liftPx };
            });
          }
          ctx.save();
          ctx.globalAlpha = opacity * 0.85;
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.2;
          ctx.lineCap = 'round';
          ctx.setLineDash([6, 5]);
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
          const mid = pts[Math.floor(pts.length / 2)];
          hitTargets.push({ x: mid.x, y: mid.y, featureId: item.id, type: 'route', name: item.name });
        }
      }

      const endpoints = [];
      if (Number.isFinite(Number(rs.startLat)) && Number.isFinite(Number(rs.startLng))) {
        endpoints.push({
          lat: Number(rs.startLat), lng: Number(rs.startLng),
          name: rs.startName || 'A', color: rs.startDiscColor || '#10b981', role: 'start'
        });
      }
      if (Number.isFinite(Number(rs.endLat)) && Number.isFinite(Number(rs.endLng))) {
        endpoints.push({
          lat: Number(rs.endLat), lng: Number(rs.endLng),
          name: rs.endName || 'B', color: rs.endDiscColor || color, role: 'end'
        });
      }
      for (let e = 0; e < endpoints.length; e++) {
        const ep = endpoints[e];
        const sp = proj.latLngToScreen(ep.lat, ep.lng);
        snapNodes.push({
          x: sp.x, y: sp.y,
          lat: ep.lat, lng: ep.lng,
          name: ep.name,
          sourceType: 'route',
          sourceBadge: `Arc #${idx}`,
          featureId: item.id,
          featureName: item.name || rs.name || item.id,
          role: ep.role,
          color: ep.color
        });
        hitTargets.push({ x: sp.x, y: sp.y, featureId: item.id, type: 'route', name: item.name });
        this._drawTargetDot(ctx, sp.x, sp.y, ep.color, opacity, 'circle');
        if (showLabels) {
          this._drawMicroTag(ctx, sp.x, sp.y + 18, `#${idx} ${ep.name}`, ep.color, opacity);
        }
      }
    }

    _renderPinRef(ctx, proj, item, opacity, showLabels, snapNodes, hitTargets) {
      const anchor = item.anchor || (item.previewPayload && item.previewPayload.anchor);
      if (!anchor || !Number.isFinite(Number(anchor.lat)) || !Number.isFinite(Number(anchor.lng))) return;
      const lat = Number(anchor.lat);
      const lng = Number(anchor.lng);
      const sp = proj.latLngToScreen(lat, lng);
      const color = cssColorFromArray(item.previewPayload && item.previewPayload.fillColor, '#1473e6');
      snapNodes.push({
        x: sp.x, y: sp.y,
        lat, lng,
        name: item.name || 'Spatial Pin',
        sourceType: 'pin',
        sourceBadge: 'Pin',
        featureId: item.id,
        featureName: item.name || item.id,
        role: 'pin',
        color
      });
      hitTargets.push({ x: sp.x, y: sp.y, featureId: item.id, type: 'pin', name: item.name });
      this._drawTargetDot(ctx, sp.x, sp.y, color, opacity, 'pin');
      if (showLabels && item.name) {
        this._drawMicroTag(ctx, sp.x, sp.y + 15, `Pin · ${item.name}`, color, opacity);
      }
    }

    findSnapNode(snapNodes, pt, radiusPx = 18) {
      if (!this._prefs.enabled || !this._prefs.snap) return null;
      if (!Array.isArray(snapNodes) || !snapNodes.length || !pt) return null;
      let best = null;
      let bestDist = radiusPx;
      for (let i = 0; i < snapNodes.length; i++) {
        const n = snapNodes[i];
        const d = Math.hypot(pt.x - n.x, pt.y - n.y);
        if (d <= bestDist) {
          bestDist = d;
          best = n;
        }
      }
      return best;
    }

    renderSnapIndicator(ctx, snapNode) {
      if (!ctx || !snapNode) return;
      ctx.save();
      ctx.beginPath();
      ctx.arc(snapNode.x, snapNode.y, 16, 0, Math.PI * 2);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.stroke();

      const badge = snapNode.sourceBadge ? ` (${snapNode.sourceBadge})` : '';
      const label = `SNAP: ${snapNode.name || 'Node'}${badge}`;
      if (typeof ctx.fillText === 'function') {
        ctx.font = '700 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        const tw = (typeof ctx.measureText === 'function' ? ctx.measureText(label).width : label.length * 6) + 12;
        ctx.fillStyle = 'rgba(8, 51, 68, 0.94)';
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.25;
        ctx.fillRect(snapNode.x - tw / 2, snapNode.y - 34, tw, 17);
        ctx.strokeRect(snapNode.x - tw / 2, snapNode.y - 34, tw, 17);
        ctx.fillStyle = '#a5f3fc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, snapNode.x, snapNode.y - 25.5);
      }
      ctx.restore();
    }

    hitTestFeature(hitTargets, pt, radiusPx = 14) {
      if (!Array.isArray(hitTargets) || !hitTargets.length || !pt) return null;
      let best = null;
      let bestDist = radiusPx;
      for (let i = 0; i < hitTargets.length; i++) {
        const t = hitTargets[i];
        const d = Math.hypot(pt.x - t.x, pt.y - t.y);
        if (d <= bestDist) {
          bestDist = d;
          best = t;
        }
      }
      return best;
    }

    getSceneBounds(excludeFeatureId = null) {
      const items = this._listVisibleFeatures(excludeFeatureId);
      let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
      const include = (lat, lng) => {
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
      };
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (Array.isArray(it.bounds) && it.bounds.length >= 4) {
          include(Number(it.bounds[0]), Number(it.bounds[2]));
          include(Number(it.bounds[1]), Number(it.bounds[3]));
        } else if (it.anchor) {
          include(Number(it.anchor.lat), Number(it.anchor.lng));
        }
      }
      if (!Number.isFinite(minLat)) return null;
      return { minLat, maxLat, minLng, maxLng };
    }

    getActiveSceneGeoPrimitives(excludeFeatureId = null) {
      const items = this._listVisibleFeatures(excludeFeatureId);
      const points = [];
      const polylines = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.type === 'pin' && it.anchor && Number.isFinite(Number(it.anchor.lat)) && Number.isFinite(Number(it.anchor.lng))) {
          points.push({ lat: Number(it.anchor.lat), lng: Number(it.anchor.lng), featureId: it.id, sourceType: 'pin' });
        } else if (it.type === 'route' || it.type === 'path') {
          const payload = it.previewPayload;
          const firstLayer = payload && Array.isArray(payload.layers) ? payload.layers[0] : null;
          const firstFeat = firstLayer && Array.isArray(firstLayer.features) ? firstLayer.features[0] : null;
          const rings = (firstFeat && Array.isArray(firstFeat.rings)) ? firstFeat.rings : [];
          if (rings.length && rings[0].length >= 2) {
            const coords = [];
            for (let k = 0; k < rings[0].length; k++) {
              const pt = rings[0][k];
              if (!Array.isArray(pt) || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
              const ll = worldToLatLng(pt[0], pt[1]);
              coords.push([ll.lng, ll.lat]);
            }
            if (coords.length >= 2) {
              polylines.push({ coords, featureId: it.id, sourceType: it.type });
            }
          }
        }
      }
      return { points, polylines };
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SceneContextRenderer, DEFAULT_SCENE_PREFS: DEFAULT_PREFS };
  }
  if (typeof window !== 'undefined') {
    window.SceneContextRenderer = SceneContextRenderer;
  }
})();

