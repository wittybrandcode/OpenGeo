/** Renders registered AE vector features over both raster and vector previews. */
class FeatureOverlayLayer {
  constructor(viewport, registry, typeRegistry = null) {
    this.viewport = viewport;
    this.registry = registry;
    this.typeRegistry = typeRegistry;
    this.selectedFeatureId = null;
  }

  setTypeRegistry(typeRegistry) {
    this.typeRegistry = typeRegistry || null;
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
    if (this.typeRegistry && item) {
      const adapter = this.typeRegistry.get(item.type) || (payload.dataset ? this.typeRegistry.resolveByDataset(payload.dataset) : null);
      if (adapter && typeof adapter.renderOverlay === 'function') {
        const handled = adapter.renderOverlay(ctx, this.viewport, payload, item, this);
        if (handled === true) return;
      }
    }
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
        let outerAnchor = null;
        for (let ringIndex = 0; ringIndex < rings.length; ringIndex++) {
          const anchorRef = ringIndex === 0 ? {} : outerAnchor;
          const points = this._toScreenPath(rings[ringIndex], anchorRef);
          if (ringIndex === 0 && anchorRef && anchorRef.rawX !== undefined) {
            outerAnchor = anchorRef;
          }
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
          const isRoute = !closed && payload.dataset === 'geodesic-route';
          const isGroundPath = !closed && payload.dataset === 'ground-path';
          const rawSW = payload.strokeWidth !== undefined ? Number(payload.strokeWidth) : 2;
          const baseLineW = rawSW <= 0 && !isSelected ? 0 : Math.max(0.35, Math.min(10, Math.max(0, rawSW) + (isSelected ? 1.25 : 0)));
          const sCap = payload.strokeCap === 'butt' ? 'butt' : (payload.strokeCap === 'projecting' ? 'square' : 'round');
          const sJoin = payload.strokeJoin === 'miter' ? 'miter' : (payload.strokeJoin === 'bevel' ? 'bevel' : 'round');
          const sAlign = closed ? (payload.strokeAlign === 'inside' ? 'inside' : (payload.strokeAlign === 'outside' ? 'outside' : 'center')) : 'center';
          ctx.lineCap = sCap;
          ctx.lineJoin = sJoin;
          ctx.globalAlpha = isSelected ? 1 : Math.max(0, Math.min(1, Number(featStrokeOpacity === undefined ? 100 : featStrokeOpacity) / 100));
          if (typeof ctx.setLineDash === 'function') {
            if (payload.lineStyle === 'dashed') ctx.setLineDash([10, 7]);
            else if (payload.lineStyle === 'dotted') ctx.setLineDash([2, 7]);
          }
          // Optional Dark Casing Stroke (Route or Ground Path)
          if ((isRoute || isGroundPath) && (payload.casingEnabled || payload.lineStyle === 'double-road') && !isSelected) {
            ctx.strokeStyle = payload.lineStyle === 'double-road' ? 'rgba(30, 41, 59, 0.95)' : 'rgba(10, 14, 22, 0.9)';
            ctx.lineWidth = baseLineW + 3.6;
            ctx.stroke();
          }
          // Optional Gradient A -> B
          if ((isRoute || isGroundPath) && payload.gradientStroke && !isSelected && typeof ctx.createLinearGradient === 'function' && screenRings.length && screenRings[0].length >= 2) {
            const r0 = screenRings[0];
            const firstPt = r0[0];
            const lastPt = r0[r0.length - 1];
            const grad = ctx.createLinearGradient(firstPt.x, firstPt.y, lastPt.x, lastPt.y);
            const startHex = (payload.routeNodes && payload.routeNodes.start && payload.routeNodes.start.discColorHex)
              || (Array.isArray(payload.pathStops) && payload.pathStops[0] && payload.pathStops[0].color)
              || '#10b981';
            const endHex = (payload.routeNodes && payload.routeNodes.end && payload.routeNodes.end.discColorHex)
              || (Array.isArray(payload.pathStops) && payload.pathStops.length && payload.pathStops[payload.pathStops.length - 1].color)
              || featStroke;
            grad.addColorStop(0, startHex);
            grad.addColorStop(0.5, featStroke);
            grad.addColorStop(1, endHex);
            ctx.strokeStyle = grad;
          } else {
            ctx.strokeStyle = isSelected ? '#38bdf8' : featStroke;
          }
          ctx.lineWidth = baseLineW;
          if ((isRoute || isGroundPath) && payload.glowEnabled && !isSelected) {
            ctx.shadowColor = featStroke;
            ctx.shadowBlur = 10;
          }
          if (baseLineW > 0) {
            if (sAlign === 'inside' && typeof ctx.clip === 'function') {
              ctx.save();
              ctx.clip('evenodd');
              ctx.lineWidth = baseLineW * 2;
              ctx.stroke();
              ctx.restore();
            } else if (sAlign === 'outside' && typeof ctx.clip === 'function') {
              ctx.save();
              const cw = (ctx.canvas && ctx.canvas.width) || 4096;
              const ch = (ctx.canvas && ctx.canvas.height) || 4096;
              ctx.rect(-cw, -ch, cw * 3, ch * 3);
              ctx.clip('evenodd');
              ctx.lineWidth = baseLineW * 2;
              ctx.stroke();
              ctx.restore();
            } else {
              ctx.stroke();
            }
          }
          if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

          // Center dashed road divider for Ground Path double-road
          if (isGroundPath && payload.lineStyle === 'double-road' && !isSelected && typeof ctx.setLineDash === 'function') {
            ctx.shadowBlur = 0;
            ctx.strokeStyle = this._isLightCssColor(featStroke) ? 'rgba(15, 18, 24, 0.85)' : 'rgba(255, 255, 255, 0.85)';
            ctx.lineWidth = Math.max(1, baseLineW * 0.24);
            ctx.setLineDash([7, 7]);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // Optional Route Head Marker or Ground Path Vehicle at tip of open route
          if (isRoute && payload.headStyle && payload.headStyle !== 'none' && screenRings.length && screenRings[0].length >= 2) {
            const r0 = screenRings[0];
            const tip = r0[r0.length - 1];
            const prev = r0[r0.length - 2];
            const ang = Math.atan2(tip.y - prev.y, tip.x - prev.x);
            const headColor = Array.isArray(payload.actorColor)
              ? this._cssColor(payload.actorColor, featStroke, 1)
              : ((payload.routeNodes && payload.routeNodes.end && payload.routeNodes.end.discColorHex) || featStroke);
            this._renderRouteHead(ctx, tip.x, tip.y, ang, payload.headStyle, payload.headSize || 20, headColor);
          } else if (isGroundPath && payload.vehicleStyle && payload.vehicleStyle !== 'none' && screenRings.length && screenRings[0].length >= 2) {
            const r0 = screenRings[0];
            const tip = r0[r0.length - 1];
            const prev = r0[Math.max(0, r0.length - 3)];
            const ang = Math.atan2(tip.y - prev.y, tip.x - prev.x);
            this._renderRouteHead(ctx, tip.x, tip.y, ang, payload.vehicleStyle, payload.vehicleSize || 24, payload.vehicleColorHex || '#ffffff');
          }
        }
        ctx.restore();
      }
    }
    if (payload.routeNodes) {
      this._renderRouteNodes(ctx, payload, vw, vh);
    }
    if (Array.isArray(payload.pathStops) && payload.pathStops.length > 0) {
      this._renderPathStops(ctx, payload, vw, vh);
    }
    if (payload.showLabel !== false && Array.isArray(payload.labels) && payload.labels.length > 0 && !payload.routeNodes && !(Array.isArray(payload.pathStops) && payload.pathStops.length > 0)) {
      this._renderLabels(ctx, payload, vw, vh);
    }
  }

  _renderPathStops(ctx, payload, vw, vh) {
    if (!payload || !Array.isArray(payload.pathStops) || typeof MercatorProjection === 'undefined') return;
    const baseWorld = 262144;
    const halfWorld = baseWorld / 2;
    const displayWorld = MercatorProjection.getWorldSize(this.viewport.zoom, this.viewport.tileSize);
    const scale = displayWorld / baseWorld;
    const center = MercatorProjection.latLngToWorldPoint(this.viewport.centerLat, this.viewport.centerLng, 10, 256);
    const vr = ctx._opengeoViewRect || { minX: 0, minY: 0, maxX: vw, maxY: vh };

    for (let i = 0; i < payload.pathStops.length; i++) {
      const st = payload.pathStops[i];
      if (!st || !Number.isFinite(st.worldX) || !Number.isFinite(st.worldY)) continue;
      const canonicalX = ((st.worldX % baseWorld) + baseWorld) % baseWorld;
      let dx = canonicalX - center.x;
      if (dx > halfWorld) dx -= baseWorld;
      else if (dx < -halfWorld) dx += baseWorld;
      const sx = this.viewport.width / 2 + dx * scale;
      const sy = this.viewport.height / 2 + (st.worldY - center.y) * scale;
      if (vw > 0 && vh > 0 && (sx < vr.minX - 80 || sx > vr.maxX + 80 || sy < vr.minY - 60 || sy > vr.maxY + 60)) continue;

      const color = st.color || st.discColorHex || '#38bdf8';
      const shape = String(st.discStyle || (st.role === 'end' ? 'location' : 'circle')).toLowerCase();
      if (st.showDisc !== false) {
        const r = Math.max(4, Math.min(12, ((Number(st.discSize) || 16) * 0.34)));
        ctx.save();
        ctx.fillStyle = color;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        if (shape === 'square') {
          ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
          ctx.strokeRect(sx - r, sy - r, r * 2, r * 2);
        } else if (shape === 'diamond') {
          const d = r * 1.2;
          ctx.beginPath();
          ctx.moveTo(sx, sy - d);
          ctx.lineTo(sx + d, sy);
          ctx.lineTo(sx, sy + d);
          ctx.lineTo(sx - d, sy);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (shape === 'location') {
          const pr = r * 1.1;
          const cy = sy - pr * 1.7;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - pr * 0.85, cy + pr * 0.45);
          ctx.arc(sx, cy, pr, Math.PI * 0.85, Math.PI * 0.15, false);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = this._isLightCssColor(color) ? '#0a0a0a' : '#ffffff';
          ctx.beginPath();
          ctx.arc(sx, cy, pr * 0.36, 0, Math.PI * 2);
          ctx.fill();
        } else {
          if (shape === 'pulse' || shape === 'target') {
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(sx, sy, r * 1.65, 0, Math.PI * 2);
            ctx.stroke();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.6;
          }
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
      if (st.showLabel !== false && st.name && typeof ctx.fillText === 'function') {
        const palTok = this._getActivePaletteTokens();
        const plateBgCss = payload.plateBg ? this._cssColor(payload.plateBg, palTok.plateBg, 0.92) : palTok.plateBg;
        const plateTextCss = payload.plateText ? this._cssColor(payload.plateText, palTok.plateText, 1) : palTok.plateText;
        const plateBorderCss = this._resolveContrastBorder(color, plateBgCss, plateTextCss);
        ctx.save();
        ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        const tw = typeof ctx.measureText === 'function' ? ctx.measureText(st.name).width : st.name.length * 6.5;
        const tx = sx + (Number(st.labelOffsetX) || 0);
        const ty = sy + (Number(st.labelOffsetY) || 0) - 16;
        const boxW = tw + 12;
        const boxH = 18;
        ctx.fillStyle = plateBgCss;
        ctx.strokeStyle = plateBorderCss;
        ctx.lineWidth = 1.1;
        ctx.fillRect(tx - boxW / 2, ty - boxH / 2, boxW, boxH);
        ctx.strokeRect(tx - boxW / 2, ty - boxH / 2, boxW, boxH);
        ctx.fillStyle = plateTextCss;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(st.name, tx, ty + 0.5);
        ctx.restore();
      }
    }
  }

  _renderRouteNodes(ctx, payload, vw, vh) {
    if (!payload || !payload.routeNodes || typeof MercatorProjection === 'undefined') return;
    const baseWorld = 262144;
    const halfWorld = baseWorld / 2;
    const displayWorld = MercatorProjection.getWorldSize(this.viewport.zoom, this.viewport.tileSize);
    const scale = displayWorld / baseWorld;
    const center = MercatorProjection.latLngToWorldPoint(this.viewport.centerLat, this.viewport.centerLng, 10, 256);
    const nodes = [payload.routeNodes.start, payload.routeNodes.end];

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node || !Array.isArray(node.point) || node.point.length < 2) continue;
      if (!Number.isFinite(node.point[0]) || !Number.isFinite(node.point[1])) continue;
      const canonicalX = ((node.point[0] % baseWorld) + baseWorld) % baseWorld;
      let dx = canonicalX - center.x;
      if (dx > halfWorld) dx -= baseWorld;
      else if (dx < -halfWorld) dx += baseWorld;
      const sx = this.viewport.width / 2 + dx * scale;
      const sy = this.viewport.height / 2 + (node.point[1] - center.y) * scale;
      const color = node.discColorHex || this._cssColor(node.discColor, '#10b981', 1);

      if (node.showDisc !== false) {
        const r = Math.max(4, Math.min(16, (Number(node.discSize) || 18) * 0.42));
        ctx.save();
        if (node.discStyle === 'pulse' || node.discStyle === 'target') {
          ctx.beginPath();
          ctx.arc(sx, sy, r * 1.8, 0, Math.PI * 2);
          ctx.strokeStyle = color;
          ctx.globalAlpha = node.discStyle === 'pulse' ? 0.45 : 0.75;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        if (node.discStyle === 'ring') {
          ctx.fillStyle = 'rgba(10, 16, 25, 0.78)';
          ctx.fill();
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        } else {
          ctx.fillStyle = color;
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.75;
          ctx.stroke();
        }
        ctx.restore();
      }

      if (payload.showLabel !== false && node.showLabel !== false && node.name && typeof ctx.fillText === 'function') {
        const off = Array.isArray(node.labelOffset) && node.labelOffset.length >= 2 ? node.labelOffset : [0, -24];
        const lx = sx + (Number(off[0]) || 0);
        const ly = sy + (Number(off[1]) || 0);
        const lblStyle = payload.labelStyle || 'plain';
        const padX = Math.max(4, Math.min(36, Math.round((Number(payload.labelPaddingX) || 14) * 0.65)));
        const padY = Math.max(2, Math.min(20, Math.round((Number(payload.labelPaddingY) || 8) * 0.55)));
        const bgAlpha = Math.max(0, Math.min(1, (payload.labelBgOpacity !== undefined ? Number(payload.labelBgOpacity) : 86) / 100));
        const rotDeg = Number(payload.labelRotation) || 0;
        const isRounded = payload.labelRounded !== false && (Number(payload.labelCornerRadius) || 0) > 0;
        const radiusPx = isRounded ? Math.max(0, Math.min(24, (Number(payload.labelCornerRadius) || 0) * 0.65)) : 0;
        ctx.save();
        ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (typeof ctx.translate === 'function') {
          ctx.translate(lx, ly);
          if (Math.abs(rotDeg) > 0.1 && typeof ctx.rotate === 'function') {
            ctx.rotate((rotDeg * Math.PI) / 180);
          }
        }
        const tx = typeof ctx.translate === 'function' ? 0 : lx;
        const ty = typeof ctx.translate === 'function' ? 0 : ly;
        if (lblStyle === 'pill' || lblStyle === 'tag') {
          const palTok = this._getActivePaletteTokens();
          const plateBgCss = payload.plateBg ? this._cssColor(payload.plateBg, palTok.plateBg, bgAlpha) : palTok.plateBg;
          const plateTextCss = node.labelColorHex || (payload.plateText ? this._cssColor(payload.plateText, palTok.plateText, 1) : palTok.plateText);
          const plateBorderCss = this._resolveContrastBorder(color, plateBgCss, plateTextCss);
          const measuredW = (typeof ctx.measureText === 'function' && ctx.measureText(node.name))
            ? (Number(ctx.measureText(node.name).width) || node.name.length * 6.5)
            : (node.name.length * 6.5);
          const boxW = measuredW + padX * 2;
          const boxH = 14 + padY * 2;
          const rx = tx - boxW / 2;
          const ry = ty - boxH / 2;
          ctx.fillStyle = plateBgCss;
          ctx.strokeStyle = plateBorderCss;
          ctx.lineWidth = 1;
          if (radiusPx > 0.5 && typeof ctx.roundRect === 'function') {
            ctx.beginPath();
            ctx.roundRect(rx, ry, boxW, boxH, Math.min(radiusPx, boxH / 2));
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillRect(rx, ry, boxW, boxH);
            ctx.strokeRect(rx, ry, boxW, boxH);
          }
          if (lblStyle === 'tag') {
            ctx.fillStyle = plateBorderCss;
            ctx.fillRect(rx, ry, 3, boxH);
          }
          ctx.fillStyle = plateTextCss;
          ctx.fillText(node.name, tx + (lblStyle === 'tag' ? 1 : 0), ty + 0.5);
        } else {
          ctx.lineJoin = 'round';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
          ctx.fillStyle = node.labelColorHex || '#ffffff';
          ctx.strokeText(node.name, tx, ty);
          ctx.fillText(node.name, tx, ty);
        }
        ctx.restore();
      }
    }
  }

  _renderRouteHead(ctx, x, y, angleRad, style, size, color) {
    if (typeof ctx.translate !== 'function' || typeof ctx.rotate !== 'function') return;
    const sz = Math.max(6, Math.min(18, (Number(size) || 20) * 0.5));
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.setLineDash([]);
    ctx.translate(x, y);
    ctx.rotate(angleRad);
    ctx.fillStyle = color || '#f59e0b';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    if (style === 'dot') {
      ctx.arc(0, 0, sz * 0.42, 0, Math.PI * 2);
    } else if (style === 'plane') {
      ctx.moveTo(sz, 0);
      ctx.lineTo(sz * 0.15, sz * 0.18);
      ctx.lineTo(-sz * 0.3, sz * 0.85);
      ctx.lineTo(-sz * 0.52, sz * 0.72);
      ctx.lineTo(-sz * 0.2, sz * 0.15);
      ctx.lineTo(-sz * 0.72, sz * 0.14);
      ctx.lineTo(-sz * 0.92, sz * 0.36);
      ctx.lineTo(-sz * 0.98, 0);
      ctx.lineTo(-sz * 0.92, -sz * 0.36);
      ctx.lineTo(-sz * 0.72, -sz * 0.14);
      ctx.lineTo(-sz * 0.2, -sz * 0.15);
      ctx.lineTo(-sz * 0.52, -sz * 0.72);
      ctx.lineTo(-sz * 0.3, -sz * 0.85);
      ctx.lineTo(sz * 0.15, -sz * 0.18);
      ctx.closePath();
    } else if (style === 'ship') {
      ctx.moveTo(sz * 0.95, 0);
      ctx.lineTo(sz * 0.35, sz * 0.42);
      ctx.lineTo(-sz * 0.75, sz * 0.42);
      ctx.lineTo(-sz * 0.9, 0);
      ctx.lineTo(-sz * 0.75, -sz * 0.42);
      ctx.lineTo(sz * 0.35, -sz * 0.42);
      ctx.closePath();
    } else {
      ctx.moveTo(sz * 0.95, 0);
      ctx.lineTo(-sz * 0.65, sz * 0.55);
      ctx.lineTo(-sz * 0.32, 0);
      ctx.lineTo(-sz * 0.65, -sz * 0.55);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _renderLabels(ctx, payload, vw, vh) {
    if (typeof MercatorProjection === 'undefined' || typeof ctx.fillText !== 'function') return;
    const labels = payload.labels;
    const baseWorld = 262144;
    const halfWorld = baseWorld / 2;
    const displayWorld = MercatorProjection.getWorldSize(this.viewport.zoom, this.viewport.tileSize);
    const scale = displayWorld / baseWorld;
    const center = MercatorProjection.latLngToWorldPoint(this.viewport.centerLat, this.viewport.centerLng, 10, 256);
    const vr = ctx._opengeoViewRect || { minX: 0, minY: 0, maxX: vw, maxY: vh };

    ctx.save();
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;

    const placedBoxes = [];
    const padX = 4;
    const padY = 2;
    const labelH = 14;
    const rawBearing = Number(this.viewport && this.viewport.bearing) || 0;
    const rawPitch = Number(this.viewport && this.viewport.pitch) || 0;
    const bNorm = ((rawBearing % 360) + 360) % 360;
    const needsCounterRotate = Math.min(bNorm, 360 - bNorm) > 0.05 && typeof ctx.translate === 'function' && typeof ctx.rotate === 'function';
    const counterRotateRad = (rawBearing * Math.PI) / 180;
    const standUprightActive = payload.standUpright === true && rawPitch > 0.5 && typeof ctx.translate === 'function' && typeof ctx.scale === 'function';
    const uprightScaleY = standUprightActive ? (1 / Math.max(0.45, Math.cos((Math.min(60, rawPitch) * Math.PI) / 180))) : 1;
    const absCos = Math.abs(Math.cos(counterRotateRad));
    const absSin = Math.abs(Math.sin(counterRotateRad));

    for (let i = 0; i < labels.length; i++) {
      const lbl = labels[i];
      if (!lbl || !Array.isArray(lbl.point) || lbl.point.length < 2) continue;
      const text = String(lbl.text || lbl.name || '').trim();
      if (!text) continue;
      if (!Number.isFinite(lbl.point[0]) || !Number.isFinite(lbl.point[1])) continue;
      const canonicalX = ((lbl.point[0] % baseWorld) + baseWorld) % baseWorld;
      let dx = canonicalX - center.x;
      if (dx > halfWorld) dx -= baseWorld;
      else if (dx < -halfWorld) dx += baseWorld;
      const sx = this.viewport.width / 2 + dx * scale;
      const sy = this.viewport.height / 2 + (lbl.point[1] - center.y) * scale;
      if (vw > 0 && vh > 0 && (sx < vr.minX - 60 || sx > vr.maxX + 60 || sy < vr.minY - 24 || sy > vr.maxY + 24)) {
        continue;
      }
      const measuredW = (typeof ctx.measureText === 'function' && ctx.measureText(text))
        ? Number(ctx.measureText(text).width) || (text.length * 6.5)
        : (text.length * 6.5);
      const effH = labelH * uprightScaleY;
      const rotHalfW = (needsCounterRotate ? (measuredW * absCos + effH * absSin) : measuredW) / 2 + padX;
      const rotHalfH = (needsCounterRotate ? (measuredW * absSin + effH * absCos) : effH) / 2 + padY;
      const box = {
        minX: sx - rotHalfW,
        maxX: sx + rotHalfW,
        minY: sy - rotHalfH,
        maxY: sy + rotHalfH
      };
      let overlaps = false;
      for (let b = 0; b < placedBoxes.length; b++) {
        const pb = placedBoxes[b];
        if (!(box.maxX < pb.minX || box.minX > pb.maxX || box.maxY < pb.minY || box.minY > pb.maxY)) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      placedBoxes.push(box);

      const palTok = this._getActivePaletteTokens();
      const plateBgCss = payload.plateBg ? this._cssColor(payload.plateBg, palTok.plateBg, 0.94) : palTok.plateBg;
      const fill = this._cssColor(lbl.color || payload.labelColor, palTok.plateText, 1);
      const borderCss = this._resolveContrastBorder(palTok.primary, plateBgCss, fill);
      const boxW = measuredW + 12;
      const boxH = 18;
      const drawPlateAndText = (cx, cy) => {
        if (typeof ctx.fillRect === 'function' && typeof ctx.strokeRect === 'function') {
          ctx.fillStyle = plateBgCss;
          ctx.strokeStyle = borderCss;
          ctx.lineWidth = 1;
          ctx.fillRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH);
          ctx.strokeRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH);
        } else if (typeof ctx.strokeText === 'function') {
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.strokeText(text, cx, cy);
        }
        ctx.fillStyle = fill;
        ctx.fillText(text, cx, cy);
      };
      if (needsCounterRotate || standUprightActive) {
        ctx.save();
        ctx.translate(sx, sy);
        if (needsCounterRotate) ctx.rotate(counterRotateRad);
        if (standUprightActive) ctx.scale(1, uprightScaleY);
        drawPlateAndText(0, standUprightActive ? -4 : 0);
        ctx.restore();
      } else {
        drawPlateAndText(sx, sy);
      }
    }
    ctx.restore();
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
          let outerAnchor = null;
          for (let rIdx = 0; rIdx < rings.length; rIdx++) {
            const anchorRef = rIdx === 0 ? {} : outerAnchor;
            const pts = this._toScreenPath(rings[rIdx], anchorRef);
            if (rIdx === 0 && anchorRef && anchorRef.rawX !== undefined) {
              outerAnchor = anchorRef;
            }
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

  _toScreenPath(ring, anchorRef = null) {
    if (!Array.isArray(ring)) return [];
    const baseWorld = 262144;
    const halfWorld = baseWorld / 2;
    const displayWorld = MercatorProjection.getWorldSize(this.viewport.zoom, this.viewport.tileSize);
    const scale = displayWorld / baseWorld;
    const center = MercatorProjection.latLngToWorldPoint(this.viewport.centerLat, this.viewport.centerLng, 10, 256);
    const points = [];
    const hasIncomingAnchor = anchorRef && anchorRef.rawX !== undefined && Number.isFinite(anchorRef.rawX);
    let prevRawX = hasIncomingAnchor ? anchorRef.rawX : null;
    let prevDx = hasIncomingAnchor ? (anchorRef.dx || 0) : 0;
    let recordedFirst = false;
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
      if (!recordedFirst && anchorRef && !hasIncomingAnchor) {
        anchorRef.rawX = prevRawX;
        anchorRef.dx = prevDx;
        recordedFirst = true;
      }
      points.push({
        x: this.viewport.width / 2 + dx * scale,
        y: this.viewport.height / 2 + (point[1] - center.y) * scale
      });
    }
    return points;
  }

  _getActivePaletteTokens() {
    try {
      const app = (typeof window !== 'undefined' && (window.app || window.openGeoApp)) || null;
      const pal = app && (app.colorPaletteService || (app.systemContext && app.systemContext.palette));
      if (pal && typeof pal.getActive === 'function' && typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.resolveRoleTokens === 'function') {
        const resolved = ColorPaletteCatalog.resolveRoleTokens(pal.getActive());
        return resolved.hex;
      }
      if (pal && typeof pal.getTokens === 'function') {
        const t = pal.getTokens() || {};
        return {
          plateBg: t.plateBg || '#0b0f17',
          plateText: t.plateText || '#ffffff',
          primary: t.primary || '#10b981',
          secondary: t.secondary || '#f59e0b',
          actor: t.actor || '#f59e0b',
          stroke: t.stroke || '#ffffff',
          plateAccent: (typeof ColorPaletteCatalog !== 'undefined' && ColorPaletteCatalog.resolveContrastingAccent)
            ? ColorPaletteCatalog.resolveContrastingAccent(t.primary || '#10b981', t.plateBg || '#0b0f17', t.plateText || '#ffffff')
            : (t.primary || '#10b981')
        };
      }
    } catch (_e) {}
    return { plateBg: '#0b0f17', plateText: '#ffffff', primary: '#10b981', secondary: '#f59e0b', actor: '#f59e0b', stroke: '#ffffff', plateAccent: '#10b981' };
  }

  _cssLuminance(css) {
    const s = String(css || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) {
      const r = parseInt(s.slice(1, 3), 16) / 255;
      const g = parseInt(s.slice(3, 5), 16) / 255;
      const b = parseInt(s.slice(5, 7), 16) / 255;
      return 0.299 * r + 0.587 * g + 0.114 * b;
    }
    const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
    if (m) return (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
    return 0.2;
  }

  _isLightCssColor(css) {
    return this._cssLuminance(css) > 0.72;
  }

  _resolveContrastBorder(accentCss, bgCss, fallbackTextCss) {
    if (Math.abs(this._cssLuminance(accentCss) - this._cssLuminance(bgCss)) >= 0.24) return accentCss;
    return fallbackTextCss || (this._isLightCssColor(bgCss) ? '#0a0a0a' : '#ffffff');
  }

  _cssColor(value, fallback, alpha) {
    if (!Array.isArray(value) || value.length < 3) return fallback;
    return `rgba(${Math.round(value[0] * 255)},${Math.round(value[1] * 255)},${Math.round(value[2] * 255)},${alpha})`;
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = FeatureOverlayLayer;

if (typeof window !== 'undefined') window.FeatureOverlayLayer = FeatureOverlayLayer;
