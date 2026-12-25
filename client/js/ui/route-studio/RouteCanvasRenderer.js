/** Route Arc Studio — Interactive 2D/3D Arch Canvas, Ghost Routes & Snap (Ring 2: 10-route-arc-studio) */
(function () {
  'use strict';

  const MAP_SIZE = 262144;
  function toWorldXY(lng, lat) {
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
    const sinLat = Math.sin(safeLat * (Math.PI / 180));
    const yNorm = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
    return [
      (((Number(lng) || 0) + 180) / 360) * MAP_SIZE,
      Math.max(0, Math.min(MAP_SIZE, yNorm * MAP_SIZE))
    ];
  }
  function worldToLatLng(wx, wy) {
    const wrappedX = ((wx % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
    const lng = (wrappedX / MAP_SIZE) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / MAP_SIZE;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat: Math.max(-85.05, Math.min(85.05, lat)), lng };
  }

  const RouteCanvasRenderer = {
    _createModalViewport() {
      const vp = {
        width: 560,
        height: 440,
        zoom: 3.2,
        centerLat: 42,
        centerLng: -30,
        tileSize: 256,
        pitch: 0,
        bearing: 0,
        mapState: {
          panelWidth: 560,
          panelHeight: 440,
          latitude: 42,
          longitude: -30,
          zoom: 3.2,
          pitch: 0,
          bearing: 0
        },
        latLngToScreen(lat, lng) {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          const p = toWorldXY(lng, lat);
          const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
          let dx = p[0] - c[0];
          if (dx > 131072) dx -= MAP_SIZE;
          else if (dx < -131072) dx += MAP_SIZE;
          return {
            x: vp.width / 2 + dx * scale,
            y: vp.height / 2 + (p[1] - c[1]) * scale
          };
        },
        screenToLatLng(x, y) {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
          const wx = c[0] + (x - vp.width / 2) / scale;
          const wy = Math.max(0, Math.min(MAP_SIZE, c[1] + (y - vp.height / 2) / scale));
          return worldToLatLng(wx, wy);
        }
      };
      return vp;
    },

    _resizeModalCanvas() {
      const canvas = this._elements.mapCanvas;
      const pane = this._elements.mapPane;
      if (!canvas || !pane) return;
      const w = Math.max(160, Math.round(pane.clientWidth || 520));
      const h = Math.max(160, Math.round(pane.clientHeight || 380));
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? Math.min(2, window.devicePixelRatio) : 1;
      if (this._modalViewport.width !== w || this._modalViewport.height !== h || canvas.width !== Math.round(w * dpr)) {
        this._modalViewport.width = w;
        this._modalViewport.height = h;
        this._modalViewport.mapState.panelWidth = w;
        this._modalViewport.mapState.panelHeight = h;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        const ctx = canvas.getContext('2d');
        if (ctx && typeof ctx.setTransform === 'function') {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      }
      this._scheduleMapRender();
    },

    _fitEndpoints() {
      const vp = this._modalViewport;
      const pA = toWorldXY(this.state.startLng, this.state.startLat);
      const pB = toWorldXY(this.state.endLng, this.state.endLat);
      let dx = pB[0] - pA[0];
      if (dx > MAP_SIZE / 2) dx -= MAP_SIZE;
      else if (dx < -MAP_SIZE / 2) dx += MAP_SIZE;
      const dy = pB[1] - pA[1];
      const midWx = ((pA[0] + dx * 0.5) % MAP_SIZE + MAP_SIZE) % MAP_SIZE;
      const midWy = Math.max(0, Math.min(MAP_SIZE, pA[1] + dy * 0.5));
      const midGeo = worldToLatLng(midWx, midWy);
      vp.centerLat = midGeo.lat;
      vp.centerLng = midGeo.lng;

      const spanX = Math.max(16, Math.abs(dx));
      const spanY = Math.max(16, Math.abs(dy));
      const usableW = Math.max(120, (vp.width || 520) * 0.68);
      const usableH = Math.max(120, (vp.height || 380) * 0.62);
      const scaleX = usableW / spanX;
      const scaleY = usableH / spanY;
      const targetScale = Math.min(scaleX, scaleY);
      const targetZoom = Math.log2((targetScale * MAP_SIZE) / vp.tileSize);
      vp.zoom = Math.max(1.2, Math.min(14, Number.isFinite(targetZoom) ? targetZoom : 3));

      this._scheduleMapRender();
      this._scheduleTileRequests();
    },

    _panBy(dx, dy) {
      const vp = this._modalViewport;
      const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
      const c = toWorldXY(vp.centerLng, vp.centerLat);
      const nextGeo = worldToLatLng(c[0] - dx / scale, Math.max(0, Math.min(MAP_SIZE, c[1] - dy / scale)));
      vp.centerLat = nextGeo.lat;
      vp.centerLng = nextGeo.lng;
      this._scheduleMapRender();
    },

    _zoomBy(deltaZoom, anchorPt) {
      const vp = this._modalViewport;
      const pt = anchorPt || { x: vp.width / 2, y: vp.height / 2 };
      const anchorGeo = vp.screenToLatLng(pt.x, pt.y);
      const nextZoom = Math.max(1, Math.min(18, vp.zoom + deltaZoom));
      if (nextZoom === vp.zoom) return;
      vp.zoom = nextZoom;
      const anchorW = toWorldXY(anchorGeo.lng, anchorGeo.lat);
      const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
      const nextCenter = worldToLatLng(
        anchorW[0] - (pt.x - vp.width / 2) / scale,
        Math.max(0, Math.min(MAP_SIZE, anchorW[1] - (pt.y - vp.height / 2) / scale))
      );
      vp.centerLat = nextCenter.lat;
      vp.centerLng = nextCenter.lng;
      this._scheduleMapRender();
      this._scheduleTileRequests();
    },

    _scheduleMapRender() {
      if (!this.isOpen) return;
      if (typeof requestAnimationFrame !== 'function') {
        this._renderModalMap();
        return;
      }
      if (this._mapRenderRafId !== null) return;
      this._mapRenderRafId = requestAnimationFrame(() => {
        this._mapRenderRafId = null;
        this._renderModalMap();
      });
    },

    _scheduleTileRequests() {
      if (!this.isOpen) return;
      if (this._tileRequestTimer) clearTimeout(this._tileRequestTimer);
      this._tileRequestTimer = setTimeout(() => {
        this._tileRequestTimer = null;
        if (!this.isOpen) return;
        const tm = this.app && this.app.tileManager;
        if (!tm || !tm.cache || !tm.downloader || typeof TileGrid === 'undefined' || typeof MemoryCache === 'undefined') return;
        const getTileUrls = (this.app && this.app.systemContext && this.app.systemContext.camera && this.app.systemContext.camera.getTileUrls)
          || (this.app && typeof this.app.getTileUrls === 'function' ? this.app.getTileUrls.bind(this.app) : null);
        if (!getTileUrls) return;

        const visible = TileGrid.getVisibleTiles(this._modalViewport);
        const maxReq = Math.min(visible.length, 16);
        for (let i = 0; i < maxReq; i++) {
          const t = visible[i];
          const cacheKey = MemoryCache.computeKey(t.x, t.y, t.z, tm.sourceSignature);
          if (tm.cache.get(cacheKey)) continue;
          const urls = getTileUrls(tm.source, t.x, t.y, t.z);
          if (urls && urls.length > 0) {
            tm.downloader.addTile(cacheKey, urls, i < 6 ? 0 : 1, {
              x: t.x,
              y: t.y,
              z: t.z,
              sourceSignature: tm.sourceSignature
            });
          }
        }
      }, 90);
    },

    _renderModalMap() {
      const canvas = this._elements.mapCanvas;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const vp = this._modalViewport;
      const w = vp.width;
      const h = vp.height;

      ctx.fillStyle = '#0a1019';
      ctx.fillRect(0, 0, w, h);

      // Subtle engineering grid backdrop
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 48; x < w; x += 48) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 48; y < h; y += 48) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();

      // Basemap raster tiles from active TileManager cache
      const tm = this.app && this.app.tileManager;
      if (tm && tm.cache && typeof TileGrid !== 'undefined' && typeof MemoryCache !== 'undefined') {
        const visible = TileGrid.getVisibleTiles(vp);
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
              } catch (_pErr) {}
              break;
            }
          }
        }
        ctx.restore();
        ctx.fillStyle = 'rgba(7, 11, 18, 0.24)';
        ctx.fillRect(0, 0, w, h);
      }

      if (typeof GeoRouteMath === 'undefined') return;
      const s = this.state;
      const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
      const c = toWorldXY(vp.centerLng, vp.centerLat);
      const mercToScreen = (pt, prevScreenX, prevRawX) => {
        let dx;
        if (prevRawX === null) {
          dx = pt[0] - c[0];
          while (dx > 131072) dx -= MAP_SIZE;
          while (dx < -131072) dx += MAP_SIZE;
          return { x: vp.width / 2 + dx * scale, y: vp.height / 2 + (pt[1] - c[1]) * scale, rawX: pt[0] };
        }
        let step = pt[0] - prevRawX;
        while (step > 131072) step -= MAP_SIZE;
        while (step < -131072) step += MAP_SIZE;
        return { x: prevScreenX + step * scale, y: vp.height / 2 + (pt[1] - c[1]) * scale, rawX: pt[0] };
      };

      const easeVal = (t) => {
        const x = Math.max(0, Math.min(1, t));
        if (s.easing === 'linear') return x;
        if (s.easing === 'easeOut') return 1 - Math.pow(1 - x, 3);
        return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
      };
      const prog = easeVal(this._previewProgress);

      this._lastApexScreenPt = null;
      this._lastChordScreen = null;
      this._lastLabelBoxes = { start: null, end: null };

      // Draw all other composition routes underneath as translucent ghost references + snap targets
      this._renderGhostCompRoutes(ctx, mercToScreen);

      // Build list of visual legs to render (single, multi-stop, or hub-fan)
      const legs = [];
      if (this._fanTargets.length > 0) {
        this._fanTargets.forEach((t, idx) => {
          legs.push({
            sLat: s.startLat, sLng: s.startLng, sName: s.startName,
            eLat: t.lat, eLng: t.lng, eName: t.name,
            showStart: idx === 0, showEnd: true, badgeB: `T${idx + 1}`
          });
        });
      } else if (this._waypoints.length > 0) {
        const chain = [
          { lat: s.startLat, lng: s.startLng, name: s.startName, isStart: true },
          ...this._waypoints.map((wp, idx) => ({ lat: wp.lat, lng: wp.lng, name: wp.name, badge: `W${idx + 1}` })),
          { lat: s.endLat, lng: s.endLng, name: s.endName, isEnd: true }
        ];
        for (let i = 0; i < chain.length - 1; i++) {
          legs.push({
            sLat: chain[i].lat, sLng: chain[i].lng, sName: chain[i].name,
            eLat: chain[i + 1].lat, eLng: chain[i + 1].lng, eName: chain[i + 1].name,
            showStart: i === 0, showEnd: true, badgeB: chain[i + 1].isEnd ? 'B' : chain[i + 1].badge
          });
        }
      } else {
        legs.push({
          sLat: s.startLat, sLng: s.startLng, sName: s.startName,
          eLat: s.endLat, eLng: s.endLng, eName: s.endName,
          showStart: true, showEnd: true, badgeB: 'B', isSingle: true
        });
      }

      for (let li = 0; li < legs.length; li++) {
        const leg = legs[li];
        const built = GeoRouteMath.buildMercatorRing(leg.sLat, leg.sLng, leg.eLat, leg.eLng, {
          segments: 64,
          arcMode: s.arcMode,
          curveBend: s.curveBend
        });
        const groundScreen = [];
        let prevSx = null, prevRx = null;
        for (let i = 0; i < built.ring.length; i++) {
          const sp = mercToScreen(built.ring[i], prevSx, prevRx);
          prevSx = sp.x;
          prevRx = sp.rawX;
          groundScreen.push(sp);
        }
        if (groundScreen.length < 2) continue;

        const startPt = groundScreen[0];
        const endPt = groundScreen[groundScreen.length - 1];
        const chordScreenLen = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);

        let arcScreen = groundScreen;
        if (s.arcMode === 'arch3d') {
          const curvScale = (s.archCurvature !== undefined ? Number(s.archCurvature) : 100) / 100;
          const baseLift = Math.min(Math.max(24, chordScreenLen * 0.34), Math.max(18, (Number(s.zArchElevation) || 180) * 0.42));
          const liftPx = baseLift * curvScale;
          arcScreen = groundScreen.map((pt, idx) => {
            const t = idx / (groundScreen.length - 1);
            return { x: pt.x, y: pt.y - Math.sin(Math.PI * t) * liftPx };
          });
        }

        // Compute per-leg trim progress for staggered playback preview
        let legEndT = prog;
        if (legs.length > 1) {
          const legSpan = 1 / legs.length;
          legEndT = Math.max(0, Math.min(1, (prog - li * legSpan * 0.7) / (legSpan * 1.15)));
        }
        const legStartT = (s.trailMode === 'comet' && legEndT > 0 && legEndT < 0.995)
          ? Math.max(0, legEndT - 0.35)
          : 0;
        const maxIdx = arcScreen.length - 1;
        const startIdx = Math.floor(legStartT * maxIdx);
        const endIdx = Math.max(startIdx, Math.round(legEndT * maxIdx));

        // 1. Optional Ground Shadow
        if (s.groundShadow && endIdx > startIdx) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(groundScreen[startIdx].x, groundScreen[startIdx].y + (s.arcMode === 'arch3d' ? 0 : 5));
          for (let i = startIdx + 1; i <= endIdx; i++) {
            ctx.lineTo(groundScreen[i].x, groundScreen[i].y + (s.arcMode === 'arch3d' ? 0 : 5));
          }
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.48)';
          ctx.lineWidth = Math.max(2, (Number(s.strokeWidth) || 4) + 1);
          ctx.lineCap = 'round';
          ctx.setLineDash([4, 5]);
          ctx.stroke();
          ctx.restore();
        }

        const lineW = Math.max(1.5, Math.min(10, Number(s.strokeWidth) || 4));
        const dashPattern = s.lineStyle === 'dashed' ? [12, 8] : (s.lineStyle === 'dotted' ? [2, 8] : []);

        // 2a. Optional Dark High-Contrast Casing Stroke (A4)
        if (s.casingEnabled && endIdx > startIdx) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(arcScreen[startIdx].x, arcScreen[startIdx].y);
          for (let i = startIdx + 1; i <= endIdx; i++) ctx.lineTo(arcScreen[i].x, arcScreen[i].y);
          ctx.strokeStyle = 'rgba(10, 14, 22, 0.9)';
          ctx.lineWidth = lineW + 3.5;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (dashPattern.length) ctx.setLineDash(dashPattern);
          ctx.stroke();
          ctx.restore();
        }

        // 2b. Main Route Arc Stroke (with Gradient A->B & Glow)
        if (endIdx > startIdx) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(arcScreen[startIdx].x, arcScreen[startIdx].y);
          for (let i = startIdx + 1; i <= endIdx; i++) {
            ctx.lineTo(arcScreen[i].x, arcScreen[i].y);
          }
          if (s.gradientStroke && typeof ctx.createLinearGradient === 'function') {
            const grad = ctx.createLinearGradient(startPt.x, startPt.y, endPt.x, endPt.y);
            grad.addColorStop(0, s.startDiscColor || '#10b981');
            grad.addColorStop(0.5, s.color || '#f59e0b');
            grad.addColorStop(1, s.endDiscColor || s.color || '#f59e0b');
            ctx.strokeStyle = grad;
          } else {
            ctx.strokeStyle = s.color || '#f59e0b';
          }
          ctx.lineWidth = lineW;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (dashPattern.length) ctx.setLineDash(dashPattern);
          if (s.glowEnabled) {
            ctx.shadowColor = s.color || '#f59e0b';
            ctx.shadowBlur = 12;
          } else {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
            ctx.shadowBlur = 4;
          }
          ctx.stroke();
          ctx.restore();
        }

        // 2c. Head Marker at moving tip (A1)
        if (s.headStyle && s.headStyle !== 'none' && endIdx > startIdx) {
          const tip = arcScreen[endIdx];
          const prevTip = arcScreen[Math.max(0, endIdx - 1)];
          const angle = Math.atan2(tip.y - prevTip.y, tip.x - prevTip.x);
          this._drawHeadMarker(ctx, tip.x, tip.y, angle, s.headStyle, s.headSize || 22, s.endDiscColor || s.color || '#f59e0b');
        }

        // 3. Draggable Apex Handle & Live Distance Counter (A5 + D3)
        const midPt = arcScreen[Math.floor(arcScreen.length / 2)];
        if (leg.isSingle) {
          this._lastApexScreenPt = { x: midPt.x, y: midPt.y };
          this._lastChordScreen = {
            startX: startPt.x, startY: startPt.y,
            endX: endPt.x, endY: endPt.y,
            midX: (startPt.x + endPt.x) * 0.5, midY: (startPt.y + endPt.y) * 0.5,
            len: chordScreenLen
          };
          this._drawApexHandle(ctx, midPt.x, midPt.y, s.color || '#f59e0b');
        }

        if (s.showDistanceCounter || leg.isSingle) {
          const distKm = GeoRouteMath.haversineDistanceKm(leg.sLat, leg.sLng, leg.eLat, leg.eLng);
          const curDist = (s.distanceUnit === 'mi' ? distKm * 0.621371 : distKm) * legEndT;
          const unitStr = s.distanceUnit === 'mi' ? 'mi' : 'km';
          const distText = curDist >= 100 ? `${Math.round(curDist).toLocaleString()} ${unitStr}` : `${curDist.toFixed(1)} ${unitStr}`;
          const pillAnchor = (legEndT < 0.99 && endIdx > startIdx) ? arcScreen[endIdx] : midPt;
          ctx.save();
          ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          const tw = ctx.measureText(distText).width + 12;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
          ctx.strokeStyle = s.color || '#f59e0b';
          ctx.lineWidth = 1;
          ctx.fillRect(pillAnchor.x - tw / 2, pillAnchor.y - 26, tw, 17);
          ctx.strokeRect(pillAnchor.x - tw / 2, pillAnchor.y - 26, tw, 17);
          ctx.fillStyle = '#f8fafc';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(distText, pillAnchor.x, pillAnchor.y - 17.5);
          ctx.restore();
        }

        // 4. Start Disc A & Label
        const labelDrawOpts = {
          labelStyle: s.labelStyle,
          labelRounded: s.labelRounded !== false,
          labelCornerRadius: s.labelRounded !== false ? (Number(s.labelCornerRadius) || 0) : 0,
          labelPaddingX: s.labelPaddingX !== undefined ? Number(s.labelPaddingX) : 14,
          labelPaddingY: s.labelPaddingY !== undefined ? Number(s.labelPaddingY) : 8,
          labelBgOpacity: s.labelBgOpacity !== undefined ? Number(s.labelBgOpacity) : 86,
          labelRotation: Number(s.labelRotation) || 0
        };
        const startBaseOffset = GeoRouteMath.computeLabelOffset('start', s.startLabelPosition, built.chord, s.startDiscSize, {
          labelText: leg.sName,
          labelStyle: s.labelStyle,
          labelPaddingX: labelDrawOpts.labelPaddingX,
          labelPaddingY: labelDrawOpts.labelPaddingY
        });
        const endBaseOffset = GeoRouteMath.computeLabelOffset('end', s.endLabelPosition, built.chord, s.endDiscSize, {
          labelText: leg.eName,
          labelStyle: s.labelStyle,
          labelPaddingX: labelDrawOpts.labelPaddingX,
          labelPaddingY: labelDrawOpts.labelPaddingY
        });
        const startOffX = startBaseOffset[0] + (Number(s.startLabelOffsetX) || 0);
        const startOffY = startBaseOffset[1] + (Number(s.startLabelOffsetY) || 0);
        const endOffX = endBaseOffset[0] + (Number(s.endLabelOffsetX) || 0);
        const endOffY = endBaseOffset[1] + (Number(s.endLabelOffsetY) || 0);

        if (leg.showStart) {
          if (s.showStartDisc) {
            this._drawEndpointDisc(ctx, startPt.x, startPt.y, s.startDiscSize, s.startDiscColor, s.startDiscStyle, 'A');
          }
          if (s.showStartLabel && leg.sName) {
            const box = this._drawEndpointLabel(ctx, startPt.x + startOffX, startPt.y + startOffY, leg.sName, s.startDiscColor, labelDrawOpts);
            if (leg.isSingle && box) {
              this._lastLabelBoxes.start = Object.assign(box, {
                anchorX: startPt.x, anchorY: startPt.y,
                baseOffX: startBaseOffset[0], baseOffY: startBaseOffset[1]
              });
            }
          }
        }

        // 5. End Disc & Label
        if (leg.showEnd) {
          const isFinalB = leg.badgeB === 'B';
          const endCol = isFinalB ? s.endDiscColor : (this._fanTargets.length > 0 ? '#c084fc' : '#38bdf8');
          if (s.showEndDisc) {
            this._drawEndpointDisc(ctx, endPt.x, endPt.y, s.endDiscSize, endCol, isFinalB ? s.endDiscStyle : 'dot-ring', leg.badgeB);
          }
          if (s.showEndLabel && leg.eName) {
            const box = this._drawEndpointLabel(ctx, endPt.x + endOffX, endPt.y + endOffY, leg.eName, endCol, labelDrawOpts);
            if (leg.isSingle && box) {
              this._lastLabelBoxes.end = Object.assign(box, {
                anchorX: endPt.x, anchorY: endPt.y,
                baseOffX: endBaseOffset[0], baseOffY: endBaseOffset[1]
              });
            }
          }
        }
      }
    },

    _findSnapNode(pt, maxDistPx = 18) {
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (scene && typeof scene.findSnapNode === 'function') {
        return scene.findSnapNode(this._ghostNodes, pt, maxDistPx);
      }
      if (!this._showOtherRoutes || !Array.isArray(this._ghostNodes) || !this._ghostNodes.length || !pt) return null;
      let best = null;
      let bestDist = maxDistPx;
      for (let i = 0; i < this._ghostNodes.length; i++) {
        const n = this._ghostNodes[i];
        const d = Math.hypot(pt.x - n.x, pt.y - n.y);
        if (d <= bestDist) {
          bestDist = d;
          best = n;
        }
      }
      return best;
    },

    _fitProjectScene() {
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      const b = scene && typeof scene.getSceneBounds === 'function' ? scene.getSceneBounds(null) : null;
      if (!b || !this._modalViewport) { this._fitEndpoints(); return; }
      const cLat = (b.minLat + b.maxLat) / 2;
      const cLng = (b.minLng + b.maxLng) / 2;
      const span = Math.max(0.12, b.maxLat - b.minLat, b.maxLng - b.minLng);
      this._modalViewport.centerLat = Math.max(-80, Math.min(80, cLat));
      this._modalViewport.centerLng = cLng;
      this._modalViewport.zoom = Math.max(1.2, Math.min(13, Math.log2(180 / span)));
      this._scheduleTileRequests();
      this._scheduleMapRender();
    },

    _renderGhostCompRoutes(ctx, mercToScreen) {
      this._ghostNodes = [];
      this._sceneHitTargets = [];
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (scene && typeof scene.renderBackdrop === 'function' && this._modalViewport) {
        const res = scene.renderBackdrop(ctx, this._modalViewport, { excludeFeatureId: this._editingFeatureId });
        this._ghostNodes = (res && res.snapNodes) || [];
        this._sceneHitTargets = (res && res.hitTargets) || [];
        if (this._activeSnapNode && typeof scene.renderSnapIndicator === 'function') {
          scene.renderSnapIndicator(ctx, this._activeSnapNode);
        }
        return;
      }
      if (!this._showOtherRoutes || typeof GeoRouteMath === 'undefined') return;
      const others = this._getExistingRouteFeatures().filter(
        it => it && it.visible !== false && it.id !== this._editingFeatureId
      );
      if (!others.length) return;

      for (let idx = 0; idx < others.length; idx++) {
        const item = others[idx];
        const rs = item && item.previewPayload && item.previewPayload.routeState;
        if (!rs || !Number.isFinite(Number(rs.startLat)) || !Number.isFinite(Number(rs.startLng)) ||
            !Number.isFinite(Number(rs.endLat)) || !Number.isFinite(Number(rs.endLng))) {
          continue;
        }
        const built = GeoRouteMath.buildMercatorRing(rs.startLat, rs.startLng, rs.endLat, rs.endLng, {
          segments: 40,
          arcMode: rs.arcMode || 'arch3d',
          curveBend: Number(rs.curveBend) || 0
        });
        const gScreen = [];
        let pSx = null;
        let pRx = null;
        for (let i = 0; i < built.ring.length; i++) {
          const sp = mercToScreen(built.ring[i], pSx, pRx);
          pSx = sp.x;
          pRx = sp.rawX;
          gScreen.push(sp);
        }
        if (gScreen.length < 2) continue;

        const gStart = gScreen[0];
        const gEnd = gScreen[gScreen.length - 1];
        let gArc = gScreen;
        if (rs.arcMode === 'arch3d') {
          const cLen = Math.hypot(gEnd.x - gStart.x, gEnd.y - gStart.y);
          const curv = (rs.archCurvature !== undefined ? Number(rs.archCurvature) : 100) / 100;
          const baseLift = Math.min(Math.max(20, cLen * 0.3), Math.max(16, (Number(rs.zArchElevation) || 180) * 0.36));
          const liftPx = baseLift * curv;
          gArc = gScreen.map((pt, j) => {
            const t = j / (gScreen.length - 1);
            return { x: pt.x, y: pt.y - Math.sin(Math.PI * t) * liftPx };
          });
        }

        // Translucent dashed reference arc
        ctx.save();
        ctx.globalAlpha = 0.44;
        ctx.beginPath();
        ctx.moveTo(gArc[0].x, gArc[0].y);
        for (let j = 1; j < gArc.length; j++) ctx.lineTo(gArc[j].x, gArc[j].y);
        ctx.strokeStyle = rs.color || '#38bdf8';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.setLineDash([5, 5]);
        ctx.stroke();
        ctx.restore();

        // Reference Start & End Nodes (also magnetic snap targets!)
        const refPair = [
          { pt: gStart, lat: Number(rs.startLat), lng: Number(rs.startLng), name: rs.startName || 'A', color: rs.startDiscColor || '#10b981', role: 'start', routeIdx: idx + 1 },
          { pt: gEnd, lat: Number(rs.endLat), lng: Number(rs.endLng), name: rs.endName || 'B', color: rs.endDiscColor || rs.color || '#f59e0b', role: 'end', routeIdx: idx + 1 }
        ];
        for (let r = 0; r < refPair.length; r++) {
          const n = refPair[r];
          this._ghostNodes.push({
            x: n.pt.x, y: n.pt.y,
            lat: n.lat, lng: n.lng,
            name: n.name, role: n.role,
            routeId: item.id, routeName: item.name || rs.name || ''
          });
          ctx.save();
          // Outer reference target ring
          ctx.beginPath();
          ctx.arc(n.pt.x, n.pt.y, 10, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.55)';
          ctx.lineWidth = 1.25;
          ctx.setLineDash([3, 2]);
          ctx.stroke();
          ctx.setLineDash([]);
          // Inner translucent node disc
          ctx.globalAlpha = 0.72;
          ctx.beginPath();
          ctx.arc(n.pt.x, n.pt.y, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = n.color;
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.25;
          ctx.stroke();
          // Compact muted reference tag
          ctx.globalAlpha = 0.78;
          const tagTxt = `#${n.routeIdx} ${n.name}`;
          ctx.font = '600 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          const tw = ctx.measureText(tagTxt).width + 8;
          ctx.fillStyle = 'rgba(11, 15, 23, 0.78)';
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.45)';
          ctx.lineWidth = 1;
          ctx.fillRect(n.pt.x - tw / 2, n.pt.y + 13, tw, 14);
          ctx.strokeRect(n.pt.x - tw / 2, n.pt.y + 13, tw, 14);
          ctx.fillStyle = '#cbd5e1';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tagTxt, n.pt.x, n.pt.y + 20);
          ctx.restore();
        }
      }

      // Magnetic SNAP visual highlight when cursor/drag is locked onto a reference node
      if (this._activeSnapNode) {
        const sn = this._activeSnapNode;
        ctx.save();
        ctx.beginPath();
        ctx.arc(sn.x, sn.y, 16, 0, Math.PI * 2);
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = '700 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        const txt = `SNAP: ${sn.name}`;
        const tw = ctx.measureText(txt).width + 10;
        ctx.fillStyle = 'rgba(6, 182, 212, 0.92)';
        ctx.fillRect(sn.x - tw / 2, sn.y - 32, tw, 15);
        ctx.fillStyle = '#082f49';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, sn.x, sn.y - 24.5);
        ctx.restore();
      }
    },

    _drawApexHandle(ctx, x, y, color) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = color || '#f59e0b';
      ctx.lineWidth = 2;
      ctx.fillRect(-5, -5, 10, 10);
      ctx.strokeRect(-5, -5, 10, 10);
      ctx.restore();
    },

    _drawHeadMarker(ctx, x, y, angleRad, style, size, color) {
      const sz = Math.max(7, Math.min(20, (Number(size) || 22) * 0.55));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angleRad);
      ctx.fillStyle = color || '#f59e0b';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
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
        // arrow
        ctx.moveTo(sz * 0.95, 0);
        ctx.lineTo(-sz * 0.65, sz * 0.55);
        ctx.lineTo(-sz * 0.32, 0);
        ctx.lineTo(-sz * 0.65, -sz * 0.55);
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    },

    _drawEndpointDisc(ctx, x, y, size, color, style, badgeLetter) {
      const r = Math.max(5, Math.min(18, (Number(size) || 18) * 0.45));
      ctx.save();
      if (style === 'pulse' || style === 'target') {
        ctx.beginPath();
        ctx.arc(x, y, r * 1.85, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.globalAlpha = style === 'pulse' ? 0.42 : 0.72;
        ctx.lineWidth = 1.75;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (style === 'ring') {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(10, 16, 25, 0.78)';
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (badgeLetter) {
        ctx.font = '700 8.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.fillStyle = style === 'ring' ? '#ffffff' : '#0b0f17';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeLetter, x, y + 0.5);
      }
      ctx.restore();
    },

    _drawEndpointLabel(ctx, x, y, text, accentColor, opts) {
      const cfg = (opts && typeof opts === 'object') ? opts : { labelStyle: opts || 'pill' };
      const style = cfg.labelStyle || 'pill';
      const padX = Math.max(4, Math.min(36, Math.round((Number(cfg.labelPaddingX) || 14) * 0.65)));
      const padY = Math.max(2, Math.min(20, Math.round((Number(cfg.labelPaddingY) || 8) * 0.55)));
      const bgAlpha = Math.max(0, Math.min(1, (cfg.labelBgOpacity !== undefined ? Number(cfg.labelBgOpacity) : 86) / 100));
      const rotDeg = Number(cfg.labelRotation) || 0;
      const isRounded = cfg.labelRounded !== false && (Number(cfg.labelCornerRadius) || 0) > 0;
      const radiusPx = isRounded ? Math.max(0, Math.min(24, (Number(cfg.labelCornerRadius) || 0) * 0.65)) : 0;

      ctx.save();
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const tw = ctx.measureText(text).width;
      const w = tw + padX * 2;
      const h = 14 + padY * 2;
      ctx.translate(x, y);
      if (Math.abs(rotDeg) > 0.1) {
        ctx.rotate((rotDeg * Math.PI) / 180);
      }

      const toHex = (v, fb) => (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.rgb01ToHex === 'function')
        ? ColorPaletteCatalog.rgb01ToHex(v, fb) : (typeof v === 'string' ? v : fb);
      const palSvc = this.app && this.app.systemContext && this.app.systemContext.palette;
      const palT = palSvc && typeof palSvc.getTokens === 'function' ? palSvc.getTokens() : {};
      const bgHex = toHex(cfg.plateBg || (this.state && this.state.plateBg) || palT.plateBg, '#0b0f17');
      const txtHex = toHex(cfg.plateText || (this.state && this.state.plateText) || palT.plateText, '#ffffff');
      const safeBorder = (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.resolveContrastingAccent === 'function')
        ? ColorPaletteCatalog.resolveContrastingAccent(accentColor || palT.primary || '#10b981', bgHex, txtHex)
        : (accentColor || '#10b981');

      if (style === 'plain') {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        const isLightTxt = (typeof ColorPaletteCatalog !== 'undefined' && ColorPaletteCatalog.getLuminance)
          ? ColorPaletteCatalog.getLuminance(txtHex) > 0.5 : true;
        ctx.strokeStyle = isLightTxt ? 'rgba(0, 0, 0, 0.85)' : 'rgba(255, 255, 255, 0.85)';
        ctx.strokeText(text, 0, 0.5);
        ctx.fillStyle = txtHex;
        ctx.fillText(text, 0, 0.5);
        ctx.restore();
        return { x, y, w: tw + 12, h: 18 };
      }

      const rx = -w / 2;
      const ry = -h / 2;
      ctx.save();
      ctx.globalAlpha = bgAlpha;
      ctx.fillStyle = bgHex;
      if (radiusPx > 0.5 && typeof ctx.roundRect === 'function') {
        ctx.beginPath();
        ctx.roundRect(rx, ry, w, h, Math.min(radiusPx, h / 2));
        ctx.fill();
      } else {
        ctx.fillRect(rx, ry, w, h);
      }
      ctx.restore();
      ctx.strokeStyle = safeBorder;
      ctx.lineWidth = 1.25;
      if (radiusPx > 0.5 && typeof ctx.roundRect === 'function') {
        ctx.beginPath();
        ctx.roundRect(rx, ry, w, h, Math.min(radiusPx, h / 2));
        ctx.stroke();
      } else {
        ctx.strokeRect(rx, ry, w, h);
      }
      if (style === 'tag') {
        ctx.fillStyle = safeBorder;
        ctx.fillRect(rx, ry, 3, h);
      }
      ctx.fillStyle = txtHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, style === 'tag' ? 1 : 0, 0.5);
      ctx.restore();
      return { x, y, w, h };
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { RouteCanvasRenderer };
  }
  if (typeof window !== 'undefined') {
    window.RouteCanvasRenderer = RouteCanvasRenderer;
  }
})();
