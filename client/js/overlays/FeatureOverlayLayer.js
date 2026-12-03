/** Renders registered AE vector features over both raster and vector previews. */
class FeatureOverlayLayer {
  constructor(viewport, registry) {
    this.viewport = viewport;
    this.registry = registry;
    this.selectedFeatureId = null;
  }

  setSelectedFeatureId(id) {
    this.selectedFeatureId = id ? String(id) : null;
    if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
      globalEventBus.emit('overlay:changed');
    }
  }

  render(ctx) {
    if (!ctx || !this.viewport || !this.registry) return;
    const items = this.registry.list();
    for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
      const item = items[itemIndex];
      if (!item.visible || !item.previewPayload) continue;
      this._renderPayload(ctx, item.previewPayload, item);
    }
  }

  _renderPayload(ctx, payload, item) {
    const layers = payload.layers || [];
    const defaultStroke = this._cssColor(payload.strokeColor, '#ffffff', 1);
    const defaultFill = this._cssColor(payload.fillColor || payload.strokeColor, '#10b981', 1);
    const isSelected = !!(this.selectedFeatureId && item && item.id === this.selectedFeatureId);
    const vw = Number(this.viewport.width) || 0;
    const vh = Number(this.viewport.height) || 0;
    for (let layerIndex = 0; layerIndex < layers.length; layerIndex++) {
      const definition = layers[layerIndex] || {};
      const closed = definition.isClosed !== false;
      const fill = this._cssColor(definition.fillColor, defaultFill, 1);
      const stroke = this._cssColor(definition.strokeColor, defaultStroke, 1);
      const features = definition.features || [];
      for (let featureIndex = 0; featureIndex < features.length; featureIndex++) {
        const featObj = features[featureIndex] || {};
        const rings = featObj.rings || [];
        const featFill = featObj.fillColor ? this._cssColor(featObj.fillColor, fill, 1) : fill;
        const featStroke = featObj.strokeColor ? this._cssColor(featObj.strokeColor, stroke, 1) : stroke;
        const featFillOpacity = featObj.fillOpacity !== undefined ? Number(featObj.fillOpacity) : Number(definition.fillOpacity);
        const featStrokeOpacity = featObj.strokeOpacity !== undefined ? featObj.strokeOpacity : definition.strokeOpacity;
        const screenRings = [];
        let fMinX = Infinity, fMaxX = -Infinity, fMinY = Infinity, fMaxY = -Infinity;
        for (let ringIndex = 0; ringIndex < rings.length; ringIndex++) {
          const points = this._toScreenPath(rings[ringIndex]);
          if (points.length < (closed ? 3 : 2)) continue;
          screenRings.push(points);
          for (let pIdx = 0; pIdx < points.length; pIdx++) {
            const pt = points[pIdx];
            if (pt.x < fMinX) fMinX = pt.x;
            if (pt.x > fMaxX) fMaxX = pt.x;
            if (pt.y < fMinY) fMinY = pt.y;
            if (pt.y > fMaxY) fMaxY = pt.y;
          }
        }
        if (!screenRings.length) continue;
        // Fast viewport bounding-box culling honoring 3D overscan viewRect
        const vr = ctx._opengeoViewRect || { minX: 0, minY: 0, maxX: vw, maxY: vh };
        if (vw > 0 && vh > 0 && (fMaxX < vr.minX || fMinX > vr.maxX || fMaxY < vr.minY || fMinY > vr.maxY)) {
          continue;
        }

        ctx.save();
        ctx.beginPath();
        for (let rIdx = 0; rIdx < screenRings.length; rIdx++) {
          const pts = screenRings[rIdx];
          ctx.moveTo(pts[0].x, pts[0].y);
          let lastX = pts[0].x;
          let lastY = pts[0].y;
          for (let pointIndex = 1; pointIndex < pts.length; pointIndex++) {
            const cur = pts[pointIndex];
            if (pointIndex < pts.length - 1 && Math.abs(cur.x - lastX) < 0.75 && Math.abs(cur.y - lastY) < 0.75) {
              continue;
            }
            ctx.lineTo(cur.x, cur.y);
            lastX = cur.x;
            lastY = cur.y;
          }
          if (closed) ctx.closePath();
        }
        if (closed && Number(featFillOpacity) > 0) {
          ctx.globalAlpha = Math.max(0, Math.min(1, Number(featFillOpacity) / 100));
          ctx.fillStyle = featFill;
          ctx.fill('evenodd');
        }
        if (featStrokeOpacity !== 0 || isSelected) {
          ctx.globalAlpha = isSelected ? 1 : Math.max(0, Math.min(1, Number(featStrokeOpacity === undefined ? 100 : featStrokeOpacity) / 100));
          ctx.strokeStyle = isSelected ? '#38bdf8' : featStroke;
          ctx.lineWidth = Math.max(1.25, Math.min(6, (Number(payload.strokeWidth) || 2) + (isSelected ? 1.75 : 0)));
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  hitTest(screenX, screenY, maxLineDistancePx = 8) {
    if (!this.viewport || !this.registry || !Number.isFinite(screenX) || !Number.isFinite(screenY)) return null;
    const items = this.registry.list();
    for (let itemIndex = items.length - 1; itemIndex >= 0; itemIndex--) {
      const item = items[itemIndex];
      if (!item || !item.visible || !item.previewPayload) continue;
      const layers = item.previewPayload.layers || [];
      for (let layerIndex = layers.length - 1; layerIndex >= 0; layerIndex--) {
        const definition = layers[layerIndex] || {};
        const closed = definition.isClosed !== false;
        const features = definition.features || [];
        for (let fIdx = 0; fIdx < features.length; fIdx++) {
          const rings = features[fIdx].rings || [];
          const screenRings = [];
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (let rIdx = 0; rIdx < rings.length; rIdx++) {
            const pts = this._toScreenPath(rings[rIdx]);
            if (pts.length < (closed ? 3 : 2)) continue;
            for (let p = 0; p < pts.length; p++) {
              if (pts[p].x < minX) minX = pts[p].x;
              if (pts[p].y < minY) minY = pts[p].y;
              if (pts[p].x > maxX) maxX = pts[p].x;
              if (pts[p].y > maxY) maxY = pts[p].y;
            }
            screenRings.push(pts);
          }
          if (!screenRings.length) continue;
          const pad = closed ? 2 : maxLineDistancePx;
          if (screenX < minX - pad || screenX > maxX + pad || screenY < minY - pad || screenY > maxY + pad) continue;
          if (closed) {
            let inside = false;
            for (let rIdx = 0; rIdx < screenRings.length; rIdx++) {
              if (this._pointInPolygon(screenX, screenY, screenRings[rIdx])) inside = !inside;
            }
            if (inside) return { id: item.id, name: item.name, type: item.type };
          } else {
            for (let rIdx = 0; rIdx < screenRings.length; rIdx++) {
              if (this._pointNearPolyline(screenX, screenY, screenRings[rIdx], maxLineDistancePx)) {
                return { id: item.id, name: item.name, type: item.type };
              }
            }
          }
        }
      }
    }
    return null;
  }

  _pointInPolygon(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y;
      const xj = pts[j].x, yj = pts[j].y;
      const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  _pointNearPolyline(px, py, pts, thresholdPx) {
    const maxSq = thresholdPx * thresholdPx;
    for (let i = 1; i < pts.length; i++) {
      const ax = pts[i - 1].x, ay = pts[i - 1].y;
      const bx = pts[i].x, by = pts[i].y;
      const dx = bx - ax, dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
      const cx = ax + t * dx, cy = ay + t * dy;
      const distSq = (px - cx) * (px - cx) + (py - cy) * (py - cy);
      if (distSq <= maxSq) return true;
    }
    return false;
  }

  _toScreenPath(ring) {
    if (!Array.isArray(ring)) return [];
    const baseWorld = 262144;
    const halfWorld = baseWorld / 2;
    const displayWorld = MercatorProjection.getWorldSize(this.viewport.zoom, this.viewport.tileSize);
    const scale = displayWorld / baseWorld;
    const center = MercatorProjection.latLngToWorldPoint(this.viewport.centerLat, this.viewport.centerLng, 10, 256);
    const points = [];
    let prevRawX = null;
    let prevDx = 0;
    for (let index = 0; index < ring.length; index++) {
      const point = ring[index];
      if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
      let dx;
      if (prevRawX === null) {
        dx = point[0] - center.x;
        while (dx > halfWorld) dx -= baseWorld;
        while (dx < -halfWorld) dx += baseWorld;
      } else {
        let step = point[0] - prevRawX;
        while (step > halfWorld) step -= baseWorld;
        while (step < -halfWorld) step += baseWorld;
        dx = prevDx + step;
      }
      prevRawX = point[0];
      prevDx = dx;
      points.push({
        x: this.viewport.width / 2 + dx * scale,
        y: this.viewport.height / 2 + (point[1] - center.y) * scale
      });
    }
    return points;
  }

  _cssColor(value, fallback, alpha) {
    if (!Array.isArray(value) || value.length < 3) return fallback;
    return `rgba(${Math.round(value[0] * 255)},${Math.round(value[1] * 255)},${Math.round(value[2] * 255)},${alpha})`;
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = FeatureOverlayLayer;
else if (typeof window !== 'undefined') window.FeatureOverlayLayer = FeatureOverlayLayer;
