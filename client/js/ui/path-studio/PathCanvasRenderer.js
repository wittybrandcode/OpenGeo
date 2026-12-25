/**
 * OpenGeo — PathCanvasRenderer (Ring 2: 11-path-studio)
 *
 * 2D Canvas rendering mixin for PathCanvasEditor:
 *   - Basemap tile rendering with parent-tile upscaling fallback
 *   - Project Scene ghost backdrop & magnetic snap indicator
 *   - Road / double-road / casing / gradient / glow path strokes
 *   - Stop callout labels, moving vehicle icons, Bezier handles & node shapes
 */
(function () {
  'use strict';

  const MAP_SIZE = 262144;

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  const PathCanvasRenderer = {
    render() {
      const canvas = this.canvas;
      if (!canvas) return;
      this._syncCanvasDimensions();
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const vp = this.viewport;
      const w = vp.width;
      const h = vp.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.fillStyle = '#0a1019';
      ctx.fillRect(0, 0, w, h);

      // Subtle engineering grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 48; x < w; x += 48) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 48; y < h; y += 48) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();

      // Basemap tiles
      this._drawTiles(ctx);

      // Ghost reference routes & paths
      this._drawGhostReferences(ctx);

      // Main ground path geometry
      const state = this.modal.state;
      const geometry = this.modal.getCurrentGeometry();
      this._screenNodes = [];
      this._bezierKnobs = [];
      this._midpointHandles = [];
      this._labelBoxes = [];

      if (geometry && geometry.ring && geometry.ring.length >= 2) {
        this._drawPathAndVehicle(ctx, state, geometry);
      }

      // Interactive control nodes, Bezier handles & midpoint '+' handles
      this._drawControlNodes(ctx, state, geometry);

      // Snap crosshair / universal scene snap indicator
      if (this._activeSnapNode) {
        const scene = this.modal && this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;
        if (scene && typeof scene.renderSnapIndicator === 'function') {
          scene.renderSnapIndicator(ctx, this._activeSnapNode);
        } else {
          ctx.save();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(this._activeSnapNode.x, this._activeSnapNode.y, 11, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    },

    _drawTiles(ctx) {
      const app = this.modal.app;
      const tm = app && app.tileManager;
      if (!tm || !tm.cache || typeof TileGrid === 'undefined' || typeof MemoryCache === 'undefined') return;
      const visible = TileGrid.getVisibleTiles(this.viewport);
      ctx.save();
      ctx.globalAlpha = 0.78;
      for (let i = 0; i < visible.length; i++) {
        const t = visible[i];
        const cacheKey = MemoryCache.computeKey(t.x, t.y, t.z, tm.sourceSignature);
        const bmp = tm.cache.get(cacheKey);
        const size = t.drawSize + 0.5;
        if (bmp) {
          try { ctx.drawImage(bmp, t.screenX, t.screenY, size, size); } catch (_e) {}
          continue;
        }
        for (let dz = 1; dz <= 3; dz++) {
          const pz = t.z - dz;
          if (pz < 0) break;
          const scale = Math.pow(2, dz);
          const px = Math.floor(t.x / scale);
          const py = Math.floor(t.y / scale);
          const pBmp = tm.cache.get(MemoryCache.computeKey(px, py, pz, tm.sourceSignature));
          if (pBmp && pBmp.width) {
            const qx = ((t.x % scale) + scale) % scale;
            const qy = ((t.y % scale) + scale) % scale;
            const crop = pBmp.width / scale;
            try {
              ctx.drawImage(pBmp, qx * crop, qy * crop, crop, crop, t.screenX, t.screenY, size, size);
            } catch (_e) {}
            break;
          }
        }
      }
      ctx.restore();
    },

    _drawGhostReferences(ctx) {
      this._ghostNodes = [];
      this._sceneHitTargets = [];
      const scene = this.modal && this.modal.app && this.modal.app.systemContext && this.modal.app.systemContext.scene;
      if (scene && typeof scene.renderBackdrop === 'function' && this.viewport) {
        const res = scene.renderBackdrop(ctx, this.viewport, { excludeFeatureId: this.modal.editingFeatureId });
        this._ghostNodes = (res && res.snapNodes) || [];
        this._sceneHitTargets = (res && res.hitTargets) || [];
        return;
      }
      if (!this.modal.showOtherRoutes) return;
      const fm = this.modal.app && this.modal.app.featureManager;
      const features = (fm && fm.registry && typeof fm.registry.list === 'function')
        ? fm.registry.list()
        : (fm && typeof fm.getFeatures === 'function' ? fm.getFeatures() : []);
      const editingId = this.modal.editingFeatureId;

      ctx.save();
      for (let i = 0; i < features.length; i++) {
        const f = features[i];
        if (!f || f.id === editingId || f.visible === false) continue;
        if (f.type !== 'route' && f.type !== 'path') continue;
        const payload = f.previewPayload;
        if (!payload) continue;

        const firstLayer = Array.isArray(payload.layers) ? payload.layers[0] : null;
        const firstFeat = firstLayer && Array.isArray(firstLayer.features) ? firstLayer.features[0] : null;
        const rings = (firstFeat && Array.isArray(firstFeat.rings)) ? firstFeat.rings : (Array.isArray(payload.rings) ? payload.rings : []);
        if (rings.length && rings[0].length >= 2) {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          for (let k = 0; k < rings[0].length; k++) {
            const sp = this.viewport.worldToScreen(rings[0][k][0], rings[0][k][1]);
            if (k === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }

        const addGhost = (lat, lng, label) => {
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
          const sp = this.viewport.latLngToScreen(lat, lng);
          this._ghostNodes.push({ x: sp.x, y: sp.y, lat, lng, label: label || '' });
          ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
          ctx.fill();
        };
        if (payload.routeState) {
          addGhost(payload.routeState.startLat, payload.routeState.startLng, payload.routeState.startName);
          addGhost(payload.routeState.endLat, payload.routeState.endLng, payload.routeState.endName);
        } else if (payload.pathState && Array.isArray(payload.pathState.nodes)) {
          const ns = payload.pathState.nodes;
          for (let j = 0; j < ns.length; j++) {
            if (j === 0 || j === ns.length - 1 || ns[j].isStop) {
              addGhost(ns[j].lat, ns[j].lng, ns[j].name);
            }
          }
        }
      }
      ctx.restore();
    },

    _drawPathAndVehicle(ctx, state, geometry) {
      const ring = geometry.ring;
      const screenPts = new Array(ring.length);
      for (let i = 0; i < ring.length; i++) {
        screenPts[i] = this.viewport.worldToScreen(ring[i][0], ring[i][1]);
      }

      const progress = Math.max(0, Math.min(1, Number(this.modal.previewProgress)));
      const strokeW = Math.max(1.5, Number(state.strokeWidth) || 6);

      if (state.guideLineEnabled) {
        ctx.save();
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
        ctx.lineWidth = Math.max(2, strokeW * 0.72);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < screenPts.length; i++) {
          if (i === 0) ctx.moveTo(screenPts[i].x, screenPts[i].y);
          else ctx.lineTo(screenPts[i].x, screenPts[i].y);
        }
        ctx.stroke();
        ctx.restore();
      }

      const totalArc = geometry.totalArc || 1;
      const targetArc = totalArc * progress;
      const visPts = [];
      if (progress > 0.001) {
        visPts.push(screenPts[0]);
        for (let i = 1; i < screenPts.length; i++) {
          const prevArc = geometry.cumArc[i - 1];
          const curArc = geometry.cumArc[i];
          if (curArc <= targetArc) {
            visPts.push(screenPts[i]);
          } else {
            const seg = Math.max(1e-6, curArc - prevArc);
            const f = Math.max(0, Math.min(1, (targetArc - prevArc) / seg));
            visPts.push({
              x: screenPts[i - 1].x + (screenPts[i].x - screenPts[i - 1].x) * f,
              y: screenPts[i - 1].y + (screenPts[i].y - screenPts[i - 1].y) * f
            });
            break;
          }
        }
      }

      const traceVis = () => {
        ctx.beginPath();
        for (let i = 0; i < visPts.length; i++) {
          if (i === 0) ctx.moveTo(visPts[i].x, visPts[i].y);
          else ctx.lineTo(visPts[i].x, visPts[i].y);
        }
      };

      if (visPts.length >= 2) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (state.casingEnabled || state.lineStyle === 'double-road') {
          traceVis();
          ctx.strokeStyle = state.lineStyle === 'double-road' ? '#1e293b' : '#0f172a';
          ctx.lineWidth = strokeW + 4.5;
          ctx.stroke();
        }

        if (state.glowEnabled) {
          ctx.shadowColor = state.color || '#f59e0b';
          ctx.shadowBlur = 12;
        }

        let strokeStyle = state.color || '#f59e0b';
        if (state.gradientStroke && visPts.length >= 2) {
          const p0 = visPts[0];
          const p1 = visPts[visPts.length - 1];
          const grad = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
          const firstStop = geometry.stops[0];
          const lastStop = geometry.stops[geometry.stops.length - 1];
          grad.addColorStop(0, (firstStop && firstStop.color) || '#10b981');
          grad.addColorStop(1, (lastStop && lastStop.color) || state.color || '#f59e0b');
          strokeStyle = grad;
        }
        traceVis();
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = strokeW;
        if (state.lineStyle === 'dashed') ctx.setLineDash([12, 8]);
        else if (state.lineStyle === 'dotted') ctx.setLineDash([2, 8]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.shadowBlur = 0;

        if (state.lineStyle === 'double-road') {
          traceVis();
          const roadLum = (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.getLuminance === 'function')
            ? ColorPaletteCatalog.getLuminance(state.color || '#f59e0b') : 0.4;
          ctx.strokeStyle = roadLum > 0.72 ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.88)';
          ctx.lineWidth = Math.max(1.2, strokeW * 0.24);
          ctx.setLineDash([8, 8]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      for (let i = 0; i < geometry.stops.length; i++) {
        const st = geometry.stops[i];
        const wx = Number.isFinite(st.worldX) ? st.worldX : (Array.isArray(st.point) ? st.point[0] : NaN);
        const wy = Number.isFinite(st.worldY) ? st.worldY : (Array.isArray(st.point) ? st.point[1] : NaN);
        if (!Number.isFinite(wx) || !Number.isFinite(wy)) continue;
        const sp = this.viewport.worldToScreen(wx, wy);
        const reached = !state.animateStops || progress >= Math.max(0, st.pct - 0.015);
        this._drawStopLabel(ctx, state, st, sp, reached);
      }

      if (state.vehicleStyle && state.vehicleStyle !== 'none' && typeof GeoPathMath !== 'undefined') {
        const sample = GeoPathMath.sampleRingAtProgress(ring, geometry.cumArc, progress, state.turnSmoothing);
        const sp = this.viewport.worldToScreen(sample.x, sample.y);
        const pAhead = this.viewport.worldToScreen(sample.x + Math.cos(sample.angleRad) * 10, sample.y + Math.sin(sample.angleRad) * 10);
        const screenAngle = Math.atan2(pAhead.y - sp.y, pAhead.x - sp.x);
        this._drawVehicleIcon(ctx, sp.x, sp.y, screenAngle, state);
      }
    },

    _drawStopLabel(ctx, state, stop, sp, reached) {
      if (!stop.showLabel || !stop.name) return;
      const text = String(stop.name);
      ctx.save();
      ctx.globalAlpha = reached ? 1 : 0.35;
      ctx.font = '600 11px Inter, "Segoe UI", sans-serif';
      const tw = ctx.measureText(text).width;
      const padX = Math.max(4, Math.min(24, Number(state.labelPaddingX) || 12)) * 0.7;
      const padY = Math.max(2, Math.min(16, Number(state.labelPaddingY) || 6)) * 0.65;
      const bw = tw + padX * 2;
      const bh = 14 + padY * 2;
      const ox = Number(stop.labelOffsetX) || 0;
      const baseLift = stop.discStyle === 'location' ? -44 : -30;
      const oy = (Number(stop.labelOffsetY) || 0) + baseLift;
      const bx = sp.x + ox - bw / 2;
      const by = sp.y + oy - bh / 2;

      this._labelBoxes.push({ nodeIndex: stop.nodeIndex, x: bx, y: by, w: bw, h: bh });

      const toHex = (v, fb) => (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.rgb01ToHex === 'function')
        ? ColorPaletteCatalog.rgb01ToHex(v, fb) : (typeof v === 'string' ? v : fb);
      const appRef = typeof window !== 'undefined' ? (window.app || window.openGeoApp) : null;
      const pal = appRef && (appRef.colorPaletteService || (appRef.systemContext && appRef.systemContext.palette));
      const palT = pal && typeof pal.getTokens === 'function' ? pal.getTokens() : {};
      const bgHex = toHex(state.plateBg || palT.plateBg, '#0b0f17');
      const txtHex = toHex(state.plateText || palT.plateText, '#ffffff');
      const safeBorder = (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.resolveContrastingAccent === 'function')
        ? ColorPaletteCatalog.resolveContrastingAccent(stop.color || palT.waypoint || '#38bdf8', bgHex, txtHex)
        : (stop.color || '#38bdf8');

      const style = state.labelStyle || 'pill';
      if (style !== 'plain') {
        const alpha = Math.max(0, Math.min(1, (Number(state.labelBgOpacity) || 88) / 100));
        const radius = state.labelRounded === false ? 0 : Math.max(0, Math.min(20, Number(state.labelCornerRadius) || 10));
        drawRoundedRectPath(ctx, bx, by, bw, bh, style === 'tag' ? Math.min(radius, 4) : radius);
        ctx.save();
        ctx.globalAlpha = (reached ? 1 : 0.35) * alpha;
        ctx.fillStyle = bgHex;
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = safeBorder;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      ctx.fillStyle = txtHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
      ctx.restore();
    },

    _drawVehicleIcon(ctx, x, y, screenAngleRad, state) {
      const style = state.vehicleStyle || 'car';
      const sz = Math.max(10, Math.min(48, Number(state.vehicleSize) || 26));
      const mode = state.orientationMode || 'top-down';
      const extraRad = ((Number(state.vehicleAngleOffset) || 0) * Math.PI) / 180;

      ctx.save();
      ctx.translate(x, y);
      if (mode === 'top-down') {
        ctx.rotate(screenAngleRad + extraRad);
      } else if (mode === 'side-flip') {
        const flip = Math.cos(screenAngleRad) < 0 ? -1 : 1;
        ctx.scale(flip, 1);
        ctx.rotate(extraRad);
      } else {
        ctx.rotate(extraRad);
      }

      const color = state.vehicleColor || '#ffffff';
      const half = sz * 0.5;
      ctx.fillStyle = color;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.8;

      if (style === 'car' || style === 'bus' || style === 'truck' || style === 'train') {
        const rw = style === 'car' ? sz * 1.15 : sz * 1.5;
        const rh = sz * 0.58;
        drawRoundedRectPath(ctx, -rw / 2, -rh / 2, rw, rh, style === 'car' ? 5 : 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(rw * 0.08, -rh * 0.34, rw * 0.24, rh * 0.68);
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(rw * 0.44, -rh * 0.36, 2.5, rh * 0.22);
        ctx.fillRect(rw * 0.44, rh * 0.14, 2.5, rh * 0.22);
      } else if (style === 'ship') {
        ctx.beginPath();
        ctx.moveTo(half * 1.2, 0);
        ctx.lineTo(half * 0.3, -half * 0.52);
        ctx.lineTo(-half, -half * 0.42);
        ctx.lineTo(-half, half * 0.42);
        ctx.lineTo(half * 0.3, half * 0.52);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (style === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(half * 1.15, 0);
        ctx.lineTo(-half * 0.8, -half * 0.72);
        ctx.lineTo(-half * 0.35, 0);
        ctx.lineTo(-half * 0.8, half * 0.72);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (style === 'pin') {
        ctx.beginPath();
        ctx.arc(0, -half * 0.3, half * 0.48, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-half * 0.26, 0);
        ctx.lineTo(0, half * 0.65);
        ctx.lineTo(half * 0.26, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, half * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    },

    _drawControlNodes(ctx, state, geometry) {
      const nodes = Array.isArray(state.nodes) ? state.nodes : [];
      for (let i = 0; i < nodes.length; i++) {
        const sp = this.viewport.latLngToScreen(nodes[i].lat, nodes[i].lng);
        this._screenNodes.push(sp);
      }

      if (nodes.length >= 2 && nodes.length <= 40 && (this.modal.toolMode === 'edit' || this.modal.toolMode === 'draw')) {
        const segMids = geometry && Array.isArray(geometry.segmentMidpoints) ? geometry.segmentMidpoints : null;
        for (let i = 0; i < nodes.length - 1; i++) {
          const a = this._screenNodes[i];
          const b = this._screenNodes[i + 1];
          if (Math.hypot(b.x - a.x, b.y - a.y) < 38) continue;
          const midPt = (segMids && segMids[i])
            ? this.viewport.worldToScreen(segMids[i][0], segMids[i][1])
            : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const mx = midPt.x;
          const my = midPt.y;
          this._midpointHandles.push({ insertAfterIndex: i, x: mx, y: my });
          const hovered = this._hoverMidIdx === i;
          ctx.save();
          if (hovered) {
            ctx.beginPath();
            ctx.arc(mx, my, 13, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
            ctx.fill();
          }
          ctx.fillStyle = hovered ? '#0ea5e9' : 'rgba(15, 23, 42, 0.88)';
          ctx.strokeStyle = hovered ? '#ffffff' : '#7dd3fc';
          ctx.lineWidth = hovered ? 2 : 1.5;
          ctx.beginPath();
          ctx.arc(mx, my, hovered ? 9 : 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(mx - 3.5, my); ctx.lineTo(mx + 3.5, my);
          ctx.moveTo(mx, my - 3.5); ctx.lineTo(mx, my + 3.5);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (this.modal.showBezierHandles && nodes.length >= 2 && nodes.length <= 40 && (this.modal.toolMode === 'edit' || this.modal.toolMode === 'draw')) {
        const resolvedHandles = geometry && Array.isArray(geometry.handles) ? geometry.handles : null;
        if (resolvedHandles) {
          const scale = (this.viewport.tileSize * Math.pow(2, this.viewport.zoom)) / MAP_SIZE;
          const sel = this.modal.selectedNodeIndex;
          const hov = this._hoverNodeIdx;
          const dragNode = this._draggingBezier ? this._draggingBezier.nodeIndex : -1;
          const showAllFaint = nodes.length <= 14;

          for (let i = 0; i < nodes.length; i++) {
            const hInfo = resolvedHandles[i];
            if (!hInfo) continue;
            const sp = this._screenNodes[i];
            const isPrimary = (i === sel || i === hov || i === dragNode);
            const isBroken = nodes[i].handleMode === 'broken';
            const showIn = i > 0 && (isPrimary || i === sel + 1 || showAllFaint);
            const showOut = i < nodes.length - 1 && (isPrimary || i === sel - 1 || showAllFaint);

            const drawOneHandle = (side, vec, emphasize) => {
              if (!vec) return;
              const vLenPx = Math.hypot(vec[0] * scale, vec[1] * scale);
              if (vLenPx < 2) return;
              const kx = sp.x + vec[0] * scale;
              const ky = sp.y + vec[1] * scale;
              this._bezierKnobs.push({
                nodeIndex: i, side, x: kx, y: ky, anchorX: sp.x, anchorY: sp.y, broken: isBroken
              });

              const isKnobDrag = this._draggingBezier && this._draggingBezier.nodeIndex === i && this._draggingBezier.side === side;
              const isKnobHover = this._hoverBezier && this._hoverBezier.nodeIndex === i && this._hoverBezier.side === side;
              const active = emphasize || isKnobDrag || isKnobHover;
              const accent = isBroken ? '#fbbf24' : '#38bdf8';

              ctx.save();
              ctx.globalAlpha = active ? 0.96 : 0.45;
              ctx.strokeStyle = accent;
              ctx.lineWidth = (isKnobDrag || isKnobHover) ? 2.2 : 1.5;
              ctx.beginPath();
              ctx.moveTo(sp.x, sp.y);
              ctx.lineTo(kx, ky);
              ctx.stroke();

              if (isKnobDrag || isKnobHover) {
                ctx.beginPath();
                ctx.arc(kx, ky, 11, 0, Math.PI * 2);
                ctx.fillStyle = isBroken ? 'rgba(251, 191, 36, 0.28)' : 'rgba(56, 189, 248, 0.28)';
                ctx.fill();
              }

              const kr = (isKnobDrag || isKnobHover) ? 6.5 : (active ? 5.2 : 4.2);
              ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
              ctx.shadowBlur = 4;
              ctx.fillStyle = (isKnobDrag || isKnobHover) ? accent : '#ffffff';
              ctx.strokeStyle = (isKnobDrag || isKnobHover) ? '#ffffff' : accent;
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(kx, ky, kr, 0, Math.PI * 2);
              ctx.fill();
              ctx.shadowBlur = 0;
              ctx.stroke();
              ctx.restore();
            };

            if (showIn) drawOneHandle('in', hInfo.inHandle, isPrimary || i === sel + 1);
            if (showOut) drawOneHandle('out', hInfo.outHandle, isPrimary || i === sel - 1);
          }
        }
      }

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const sp = this._screenNodes[i];
        const isFirst = i === 0;
        const isLast = i === nodes.length - 1;
        const isStop = isFirst || isLast || n.isStop;
        const isSelected = i === this.modal.selectedNodeIndex;
        const isHover = i === this._hoverNodeIdx;
        const isDragging = i === this._draggingNodeIdx;
        if (!isStop && nodes.length > 80 && !isSelected && !isHover && !isDragging) continue;

        const sizeScale = Math.max(0.65, Math.min(1.6, (Number(n.discSize) || 18) / 18));
        const baseR = isStop
          ? (isDragging || isHover || isSelected ? 11 : 9.2) * sizeScale
          : (isDragging || isHover || isSelected ? 8.5 : 7);
        const fillCol = isStop
          ? (n.color || (isFirst ? '#10b981' : (isLast ? '#f59e0b' : '#38bdf8')))
          : '#f8fafc';
        const strokeCol = isStop
          ? ((isSelected || isHover || isDragging) ? '#ffffff' : '#0f172a')
          : ((isSelected || isHover || isDragging) ? '#38bdf8' : '#0284c7');
        const shape = isStop ? String(n.discStyle || (isLast ? 'location' : 'circle')).toLowerCase() : 'via';

        ctx.save();
        if (isHover || isSelected || isDragging) {
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, Math.max(12, baseR + 5), 0, Math.PI * 2);
          ctx.fillStyle = isDragging
            ? 'rgba(56, 189, 248, 0.4)'
            : (isHover ? 'rgba(56, 189, 248, 0.28)' : 'rgba(255, 255, 255, 0.2)');
          ctx.fill();
        }

        if (isStop && n.showDisc === false) {
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = fillCol;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          continue;
        }

        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 5;
        ctx.fillStyle = fillCol;
        ctx.strokeStyle = isStop ? '#ffffff' : strokeCol;
        ctx.lineWidth = (isSelected || isHover || isDragging) ? 2.6 : 2.0;

        if (shape === 'square') {
          const half = baseR * 0.92;
          drawRoundedRectPath(ctx, sp.x - half, sp.y - half, half * 2, half * 2, Math.max(2.5, half * 0.34));
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.stroke();
        } else if (shape === 'diamond') {
          const d = baseR * 1.15;
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y - d);
          ctx.lineTo(sp.x + d, sp.y);
          ctx.lineTo(sp.x, sp.y + d);
          ctx.lineTo(sp.x - d, sp.y);
          ctx.closePath();
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.stroke();
        } else if (shape === 'location') {
          const pr = baseR * 0.98;
          const cy = sp.y - pr * 1.75;
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y);
          ctx.bezierCurveTo(sp.x - pr * 0.55, sp.y - pr * 0.72, sp.x - pr, cy + pr * 0.55, sp.x - pr, cy);
          ctx.arc(sp.x, cy, pr, Math.PI, 0, false);
          ctx.bezierCurveTo(sp.x + pr, cy + pr * 0.55, sp.x + pr * 0.55, sp.y - pr * 0.72, sp.x, sp.y);
          ctx.closePath();
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(sp.x, cy, pr * 0.38, 0, Math.PI * 2);
          ctx.fill();
        } else if (shape === 'pulse' || shape === 'target') {
          ctx.shadowBlur = 0;
          ctx.strokeStyle = fillCol;
          ctx.lineWidth = 1.6;
          ctx.globalAlpha = 0.75;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, baseR * 1.55, 0, Math.PI * 2);
          ctx.stroke();
          if (shape === 'target') {
            const tOut = baseR * 1.9;
            const tIn = baseR * 1.1;
            ctx.beginPath();
            ctx.moveTo(sp.x - tOut, sp.y); ctx.lineTo(sp.x - tIn, sp.y);
            ctx.moveTo(sp.x + tIn, sp.y); ctx.lineTo(sp.x + tOut, sp.y);
            ctx.moveTo(sp.x, sp.y - tOut); ctx.lineTo(sp.x, sp.y - tIn);
            ctx.moveTo(sp.x, sp.y + tIn); ctx.lineTo(sp.x, sp.y + tOut);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
          ctx.fillStyle = fillCol;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = (isSelected || isHover || isDragging) ? 2.6 : 2.0;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, baseR * 0.88, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, baseR, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.stroke();
        }

        if ((isFirst || isLast) && shape !== 'location') {
          ctx.fillStyle = '#0f172a';
          ctx.font = '800 9.5px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(isFirst ? 'A' : 'B', sp.x, sp.y + 0.5);
        }
        ctx.restore();
      }
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PathCanvasRenderer;
  }
  if (typeof window !== 'undefined') {
    window.PathCanvasRenderer = PathCanvasRenderer;
  }
})();

