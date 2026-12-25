/** GeoJSON Studio — Interactive Preview Canvas, Box Select & Labels (Ring 2: 09-geojson-studio) */
(function () {
  'use strict';

  const MAP_SIZE = 262144;
  function toWorldXY(lng, lat) {
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
    const rad = (safeLat * Math.PI) / 180;
    const mN = Math.log(Math.tan(Math.PI / 4 + rad / 2));
    const normLng = ((((Number(lng) || 0) + 180) % 360 + 360) % 360) - 180;
    return [((normLng + 180) / 360) * MAP_SIZE, ((1 - mN / Math.PI) / 2) * MAP_SIZE];
  }
  function worldToLatLng(wx, wy) {
    const normWx = ((wx % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
    const lng = (normWx / MAP_SIZE) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / MAP_SIZE;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat: Math.max(-85.05112878, Math.min(85.05112878, lat)), lng };
  }

  const GeoJSONCanvasView = {
    _createModalViewport() {
      const vp = {
        mapState: { panelWidth: 480, panelHeight: 440 },
        width: 480,
        height: 440,
        centerLat: 0,
        centerLng: 0,
        zoom: 2,
        pitch: 0,
        bearing: 0,
        tileSize: 256,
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

    _bindMapEvents() {
      const el = this._elements;
      this._listen(el.mapFitBtn, 'click', () => this._fitModalView());
      this._listen(el.mapBoxBtn, 'click', () => this._toggleBoxSelectMode());
      this._listen(el.mapZoomInBtn, 'click', () => this._zoomModalBy(0.8));
      this._listen(el.mapZoomOutBtn, 'click', () => this._zoomModalBy(-0.8));

      const canvas = el.mapCanvas;
      if (!canvas) return;

      const getLocalPoint = (e) => {
        const rect = canvas.getBoundingClientRect();
        return {
          x: Math.max(0, Math.min(this._modalViewport.width, e.clientX - rect.left)),
          y: Math.max(0, Math.min(this._modalViewport.height, e.clientY - rect.top))
        };
      };

      this._listen(canvas, 'pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        if (this._hoverMapRafId !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(this._hoverMapRafId);
          this._hoverMapRafId = null;
        }
        this._pendingHoverPt = null;
        const pt = getLocalPoint(e);
        const isBox = this.boxSelectMode || e.shiftKey;
        this._modalDrag = {
          mode: isBox ? 'box' : 'pan',
          startX: pt.x,
          startY: pt.y,
          lastX: pt.x,
          lastY: pt.y,
          moved: false
        };
        try { canvas.setPointerCapture(e.pointerId); } catch (_err) {}
        if (!isBox) canvas.style.cursor = 'grabbing';
      });

      this._listen(canvas, 'pointermove', (e) => {
        const pt = getLocalPoint(e);
        if (this._modalDrag) {
          const dx = pt.x - this._modalDrag.lastX;
          const dy = pt.y - this._modalDrag.lastY;
          if (!this._modalDrag.moved && (Math.abs(pt.x - this._modalDrag.startX) > 4 || Math.abs(pt.y - this._modalDrag.startY) > 4)) {
            this._modalDrag.moved = true;
          }
          if (this._modalDrag.mode === 'pan') {
            this._panModalBy(dx, dy);
            this._modalDrag.lastX = pt.x;
            this._modalDrag.lastY = pt.y;
          } else if (this._modalDrag.mode === 'box' && this._modalDrag.moved && el.selectBox) {
            const x0 = Math.min(this._modalDrag.startX, pt.x);
            const y0 = Math.min(this._modalDrag.startY, pt.y);
            const w = Math.abs(pt.x - this._modalDrag.startX);
            const h = Math.abs(pt.y - this._modalDrag.startY);
            el.selectBox.style.display = 'block';
            el.selectBox.style.left = `${x0}px`;
            el.selectBox.style.top = `${y0}px`;
            el.selectBox.style.width = `${w}px`;
            el.selectBox.style.height = `${h}px`;
          }
          return;
        }

        if (this._modalLayer && typeof this._modalLayer.hitTest === 'function') {
          this._pendingHoverPt = pt;
          if (this._hoverMapRafId === null) {
            const runHover = () => {
              this._hoverMapRafId = null;
              const targetPt = this._pendingHoverPt;
              this._pendingHoverPt = null;
              if (!targetPt || this._modalDrag || !this.isOpen || !this._modalLayer) return;
              const hit = this._modalLayer.hitTest(targetPt.x, targetPt.y);
              canvas.style.cursor = this.boxSelectMode ? 'crosshair' : (hit ? 'pointer' : 'grab');
              this.highlightFromMap(hit ? hit.index : -1);
            };
            if (typeof requestAnimationFrame === 'function') {
              this._hoverMapRafId = requestAnimationFrame(runHover);
            } else {
              runHover();
            }
          }
        }
      });

      this._listen(canvas, 'pointerup', (e) => {
        if (!this._modalDrag) return;
        const drag = this._modalDrag;
        this._modalDrag = null;
        if (el.selectBox) el.selectBox.style.display = 'none';
        canvas.style.cursor = this.boxSelectMode ? 'crosshair' : 'grab';

        const pt = getLocalPoint(e);
        if (!drag.moved) {
          if (this._modalLayer && typeof this._modalLayer.hitTest === 'function') {
            const hit = this._modalLayer.hitTest(pt.x, pt.y);
            if (hit) this.toggleFeatureByIndex(hit.index);
          }
        } else if (drag.mode === 'box') {
          this._selectInScreenBox(
            Math.min(drag.startX, pt.x),
            Math.min(drag.startY, pt.y),
            Math.max(drag.startX, pt.x),
            Math.max(drag.startY, pt.y)
          );
        } else {
          this._scheduleTileRequests();
        }
      });

      this._listen(canvas, 'pointercancel', () => {
        this._modalDrag = null;
        if (el.selectBox) el.selectBox.style.display = 'none';
        canvas.style.cursor = this.boxSelectMode ? 'crosshair' : 'grab';
      });

      this._listen(canvas, 'pointerleave', () => {
        if (this._hoverMapRafId !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(this._hoverMapRafId);
          this._hoverMapRafId = null;
        }
        this._pendingHoverPt = null;
        if (!this._modalDrag) this.highlightFromMap(-1);
      });

      this._listen(canvas, 'wheel', (e) => {
        e.preventDefault();
        const pt = getLocalPoint(e);
        const step = e.deltaY < 0 ? 0.55 : -0.55;
        this._zoomModalBy(step, pt);
      }, { passive: false });

      this._listen(canvas, 'dblclick', (e) => {
        if (!e || !e.altKey) return;
        const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
        const ws = this.app && this.app.systemContext && this.app.systemContext.workspace;
        if (!scene || !ws || !Array.isArray(this._sceneHitTargets)) return;
        const hit = scene.hitTestFeature(this._sceneHitTargets, getLocalPoint(e), 16);
        if (hit && hit.featureId) {
          e.preventDefault();
          ws.jumpToFeature(hit.featureId);
        }
      });

      if (typeof ResizeObserver !== 'undefined' && el.mapPane) {
        this._resizeObserver = new ResizeObserver(() => this._resizeModalCanvas());
        this._resizeObserver.observe(el.mapPane);
      }
    },

    _screenBoxHitsPointOrGeom(item, x0, y0, x1, y1, projector) {
      if (!this._modalLayer) return false;
      const sbox = typeof this._modalLayer._getScreenBox === 'function'
        ? this._modalLayer._getScreenBox(item.rawIndex, projector)
        : null;
      let fx0, fy0, fx1, fy1;
      if (sbox) {
        fx0 = sbox.minX; fy0 = sbox.minY; fx1 = sbox.maxX; fy1 = sbox.maxY;
      } else {
        const gb = this._modalLayer._featureBounds[item.rawIndex];
        if (!gb) return false;
        const p1 = this._modalViewport.latLngToScreen(gb[3], gb[0]);
        const p2 = this._modalViewport.latLngToScreen(gb[1], gb[2]);
        fx0 = Math.min(p1.x, p2.x); fx1 = Math.max(p1.x, p2.x);
        fy0 = Math.min(p1.y, p2.y); fy1 = Math.max(p1.y, p2.y);
      }
      if (fx1 < x0 || fx0 > x1 || fy1 < y0 || fy0 > y1) return false;
      if (fx0 >= x0 && fx1 <= x1 && fy0 >= y0 && fy1 <= y1) return true;

      // Visual centroid inside box is an instant confirmation
      const labelPos = this._getFeatureLabelGeo(item);
      if (labelPos && Number.isFinite(labelPos.lat) && Number.isFinite(labelPos.lon)) {
        const lp = this._modalViewport.latLngToScreen(labelPos.lat, labelPos.lon);
        if (lp.x >= x0 && lp.x <= x1 && lp.y >= y0 && lp.y <= y1) return true;
      }

      // Check probe points inside marquee box (catches interior of large polygons)
      const compiled = this._modalLayer._compiledGeoms && this._modalLayer._compiledGeoms[item.rawIndex];
      const geom = item.rawFeature && item.rawFeature.geometry;
      const probes = [
        [(x0 + x1) / 2, (y0 + y1) / 2],
        [x0, y0], [x1, y0], [x0, y1], [x1, y1]
      ];
      for (let p = 0; p < probes.length; p++) {
        const px = probes[p][0], py = probes[p][1];
        if (projector && compiled && typeof this._modalLayer._hitTestCompiledGeometry === 'function') {
          if (this._modalLayer._hitTestCompiledGeometry(compiled, px, py, 3, projector)) return true;
        } else if (geom && typeof this._modalLayer._hitTestGeometry === 'function') {
          if (this._modalLayer._hitTestGeometry(geom, px, py, 3)) return true;
        }
      }

      // Check if any compiled vertex or coordinate vertex falls within the screen box
      if (projector && compiled) {
        const checkArr = (arr) => {
          for (let k = 0; k < arr.length; k += 2) {
            const pt = projector.toScreen(arr[k], arr[k + 1]);
            if (pt.x >= x0 && pt.x <= x1 && pt.y >= y0 && pt.y <= y1) return true;
          }
          return false;
        };
        const checkNode = (node) => {
          if (!node) return false;
          if (node.type === 'GeometryCollection') return node.geometries.some(checkNode);
          if (node.type === 'Point' || node.type === 'MultiPoint' || node.type === 'LineString') return checkArr(node.full);
          if (node.type === 'MultiLineString') return node.lines.some(l => checkArr(l.full));
          if (node.type === 'Polygon') return node.rings.some(r => checkArr(r.full));
          if (node.type === 'MultiPolygon') return node.polygons.some(rings => rings.some(r => checkArr(r.full)));
          return false;
        };
        if (checkNode(compiled)) return true;
      } else if (geom) {
        const checkCoords = (coords) => {
          if (!Array.isArray(coords) || !coords.length) return false;
          if (typeof coords[0] === 'number') {
            const pt = this._modalViewport.latLngToScreen(coords[1], coords[0]);
            return pt.x >= x0 && pt.x <= x1 && pt.y >= y0 && pt.y <= y1;
          }
          for (let c = 0; c < coords.length; c++) {
            if (checkCoords(coords[c])) return true;
          }
          return false;
        };
        if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
          if (geom.geometries.some(g => checkCoords(g && g.coordinates))) return true;
        } else if (checkCoords(geom.coordinates)) {
          return true;
        }
      }
      return false;
    },

    _selectInScreenBox(x0, y0, x1, y1) {
      if (!this._modalLayer || !Array.isArray(this._modalLayer._featureBounds)) return 0;
      const projector = typeof this._modalLayer._createFrameProjector === 'function'
        ? this._modalLayer._createFrameProjector()
        : null;
      const q = String(this._searchQuery || '').toLowerCase().trim();
      const cat = this._activeTypeFilter || 'all';
      let count = 0;
      for (let i = 0; i < this.features.length; i++) {
        const item = this.features[i];
        if (item.previewVisible === false) continue;
        if (!this._matchesFilters(item, q, cat, 'all')) continue;
        if (this._screenBoxHitsPointOrGeom(item, x0, y0, x1, y1, projector)) {
          if (!item.selected) {
            item.selected = true;
            count++;
          }
        }
      }
      this._applyFilters({ preserveScroll: true });
      this._updateStats();
      this._syncMapPreview();
      if (count > 0 && typeof this._scheduleGeoJSONLivePatch === 'function') this._scheduleGeoJSONLivePatch({ immediate: true });
      if (this._elements.mapHoverBadge) {
        this._elements.mapHoverBadge.textContent = `Box Select added ${count} component${count === 1 ? '' : 's'}`;
      }
      return count;
    },

    _resizeModalCanvas() {
      const canvas = this._elements.mapCanvas;
      const pane = this._elements.mapPane;
      if (!canvas || !pane) return;
      const w = Math.max(120, Math.round(pane.clientWidth || 480));
      const h = Math.max(120, Math.round(pane.clientHeight || 360));
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? Math.min(2, window.devicePixelRatio) : 1;
      if (this._modalViewport.width !== w || this._modalViewport.height !== h || canvas.width !== w * dpr) {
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

    _fitModalView() {
      const rawFeatures = this.features && this.features.length
        ? this.features.map(f => f.rawFeature).filter(Boolean)
        : ((this.validation && this.validation.features) || []);
      if (!rawFeatures || !rawFeatures.length) return;
      if (this.engine && typeof this.engine.computeCameraFramingForFeatures === 'function') {
        const framing = this.engine.computeCameraFramingForFeatures(
          rawFeatures,
          this._modalViewport.width || 480,
          this._modalViewport.height || 360,
          0.14
        );
        if (framing) {
          this._modalViewport.centerLat = framing.lat;
          this._modalViewport.centerLng = framing.lon;
          this._modalViewport.zoom = Math.max(1, Math.min(18, framing.zoom));
        }
      }
      this._scheduleMapRender();
      this._scheduleTileRequests();
    },

    _panModalBy(dx, dy) {
      const scale = (this._modalViewport.tileSize * Math.pow(2, this._modalViewport.zoom)) / MAP_SIZE;
      const centerW = toWorldXY(this._modalViewport.centerLng, this._modalViewport.centerLat);
      const nextWx = centerW[0] - dx / scale;
      const nextWy = Math.max(0, Math.min(MAP_SIZE, centerW[1] - dy / scale));
      const nextGeo = worldToLatLng(nextWx, nextWy);
      this._modalViewport.centerLat = nextGeo.lat;
      this._modalViewport.centerLng = nextGeo.lng;
      this._scheduleMapRender();
    },

    _zoomModalBy(deltaZoom, anchorScreenPt) {
      const vp = this._modalViewport;
      const pt = anchorScreenPt || { x: vp.width / 2, y: vp.height / 2 };
      const anchorGeo = vp.screenToLatLng(pt.x, pt.y);
      const nextZoom = Math.max(1, Math.min(18, vp.zoom + deltaZoom));
      if (nextZoom === vp.zoom) return;
      vp.zoom = nextZoom;
      const anchorW = toWorldXY(anchorGeo.lng, anchorGeo.lat);
      const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
      const nextCenterWx = anchorW[0] - (pt.x - vp.width / 2) / scale;
      const nextCenterWy = Math.max(0, Math.min(MAP_SIZE, anchorW[1] - (pt.y - vp.height / 2) / scale));
      const nextCenter = worldToLatLng(nextCenterWx, nextCenterWy);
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
            tm.downloader.addTile(cacheKey, urls, i < 6 ? 0 : 1);
          }
        }
      }, 90);
    },

    _renderModalMap() {
      const canvas = this._elements.mapCanvas;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = this._modalViewport.width;
      const h = this._modalViewport.height;
      ctx.fillStyle = '#0a1019';
      ctx.fillRect(0, 0, w, h);

      // Draw crisp geographic grid backdrop
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      const step = 48;
      ctx.beginPath();
      for (let x = step; x < w; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = step; y < h; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();

      // Draw cached basemap tiles (with parent zoom fallback) at subtle dimmed contrast
      const tm = this.app && this.app.tileManager;
      if (tm && tm.cache && typeof TileGrid !== 'undefined' && typeof MemoryCache !== 'undefined') {
        const visible = TileGrid.getVisibleTiles(this._modalViewport);
        ctx.save();
        ctx.globalAlpha = 0.72;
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
            const pKey = MemoryCache.computeKey(px, py, pz, tm.sourceSignature);
            const pBmp = tm.cache.get(pKey);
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
        ctx.fillStyle = 'rgba(7, 11, 18, 0.25)';
        ctx.fillRect(0, 0, w, h);
      }

      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      if (scene && typeof scene.renderBackdrop === 'function') {
        scene.renderBackdrop(ctx, this._modalViewport, {
          excludeFeatureId: this._editingFeatureId,
          phase: 'underlay'
        });
      }

      if (this._modalLayer && typeof this._modalLayer.render === 'function') {
        this._modalLayer.render(ctx);
      }
      this._renderModalSelectedLabels(ctx, w, h);

      if (scene && typeof scene.renderBackdrop === 'function') {
        const res = scene.renderBackdrop(ctx, this._modalViewport, {
          excludeFeatureId: this._editingFeatureId,
          phase: 'overlay'
        });
        this._sceneHitTargets = (res && res.hitTargets) || [];
      }
    },

    getCamera() {
      const vp = this._modalViewport;
      if (!vp || !Number.isFinite(Number(vp.centerLat))) return null;
      return { centerLat: Number(vp.centerLat), centerLng: Number(vp.centerLng), zoom: Number(vp.zoom) || 4 };
    },

    applyCamera(cam) {
      if (!cam || !this._modalViewport || !Number.isFinite(Number(cam.centerLat)) || !Number.isFinite(Number(cam.centerLng))) return;
      this._modalViewport.centerLat = Math.max(-85, Math.min(85, Number(cam.centerLat)));
      this._modalViewport.centerLng = Number(cam.centerLng);
      if (Number.isFinite(Number(cam.zoom))) {
        this._modalViewport.zoom = Math.max(1.0, Math.min(18, Number(cam.zoom)));
      }
      this._scheduleTileRequests();
      this._scheduleMapRender();
    },

    _fitProjectScene() {
      const scene = this.app && this.app.systemContext && this.app.systemContext.scene;
      const b = scene && typeof scene.getSceneBounds === 'function' ? scene.getSceneBounds(null) : null;
      if (!b || !this._modalViewport) { this._fitModalView(); return; }
      const cLat = (b.minLat + b.maxLat) / 2;
      const cLng = (b.minLng + b.maxLng) / 2;
      const span = Math.max(0.12, b.maxLat - b.minLat, b.maxLng - b.minLng);
      this._modalViewport.centerLat = Math.max(-80, Math.min(80, cLat));
      this._modalViewport.centerLng = cLng;
      this._modalViewport.zoom = Math.max(1.2, Math.min(13, Math.log2(180 / span)));
      this._scheduleTileRequests();
      this._scheduleMapRender();
    },

    _getFeatureLabelGeo(item) {
      if (!item) return null;
      if (item._cachedLabelGeo !== undefined) return item._cachedLabelGeo;
      let pos = null;
      if (this.engine && typeof this.engine.computeFeatureVisualLabelPosition === 'function' && item.rawFeature && item.rawFeature.geometry) {
        try {
          pos = this.engine.computeFeatureVisualLabelPosition(item.rawFeature.geometry);
        } catch (_err) {
          pos = null;
        }
      }
      if (!pos && this._modalLayer && Array.isArray(this._modalLayer._featureBounds)) {
        const gb = this._modalLayer._featureBounds[item.rawIndex];
        if (gb) {
          pos = { lon: (gb[0] + gb[2]) / 2, lat: (gb[1] + gb[3]) / 2 };
        }
      }
      item._cachedLabelGeo = pos || null;
      return item._cachedLabelGeo;
    },

    _renderModalSelectedLabels(ctx, canvasW, canvasH) {
      if (!ctx || typeof ctx.fillText !== 'function') return;
      const placedBoxes = [];
      ctx.save();
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const drawLabel = (item, isHovered) => {
        if (!item || !item.name || item.previewVisible === false) return;
        const pos = this._getFeatureLabelGeo(item);
        if (!pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lon)) return;
        const pt = this._modalViewport.latLngToScreen(pos.lat, pos.lon);
        if (pt.x < -30 || pt.x > canvasW + 30 || pt.y < -15 || pt.y > canvasH + 15) return;

        const text = String(item.name);
        const textW = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : (text.length * 6.5);
        const box = {
          x0: pt.x - textW / 2 - 5,
          x1: pt.x + textW / 2 + 5,
          y0: pt.y - 9,
          y1: pt.y + 9
        };
        if (!isHovered) {
          for (let b = 0; b < placedBoxes.length; b++) {
            const p = placedBoxes[b];
            if (box.x0 < p.x1 && box.x1 > p.x0 && box.y0 < p.y1 && box.y1 > p.y0) return;
          }
          placedBoxes.push(box);
        }

        const palSvc = this.app && this.app.systemContext && this.app.systemContext.palette;
        const palT = palSvc && typeof palSvc.getTokens === 'function' ? palSvc.getTokens() : {};
        const plateBg = palT.plateBg || '#0b0f17';
        const plateText = palT.plateText || '#ffffff';
        const safeBrd = (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.resolveContrastingAccent === 'function')
          ? ColorPaletteCatalog.resolveContrastingAccent(item.fillColor || palT.primary || '#10b981', plateBg, plateText)
          : (item.fillColor || '#10b981');
        const pillW = Math.round(textW + 12);
        const pillH = 18;
        ctx.fillStyle = isHovered ? 'rgba(245, 158, 11, 0.92)' : plateBg;
        ctx.fillRect(Math.round(pt.x - pillW / 2), Math.round(pt.y - pillH / 2), pillW, pillH);
        ctx.strokeStyle = isHovered ? '#fbbf24' : safeBrd;
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(pt.x - pillW / 2) + 0.5, Math.round(pt.y - pillH / 2) + 0.5, pillW - 1, pillH - 1);
        ctx.fillStyle = isHovered ? '#0a0f18' : plateText;
        ctx.fillText(text, pt.x, pt.y + 0.5);
      };

      // Draw hovered region label first so active inspection always reads clearly
      let hoveredItem = null;
      if (this._highlightedRawIndex >= 0) {
        hoveredItem = this._findFeatureByRawIndex(this._highlightedRawIndex);
        if (hoveredItem) drawLabel(hoveredItem, true);
      }

      // Draw labels for all manually selected regions when Labels preview option is enabled
      const showLabels = !this._elements.optLabels || this._elements.optLabels.checked;
      if (showLabels) {
        for (let i = 0; i < this.features.length; i++) {
          const item = this.features[i];
          if (!item.selected || item === hoveredItem) continue;
          drawLabel(item, false);
        }
      }

      ctx.restore();
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GeoJSONCanvasView };
  }
  if (typeof window !== 'undefined') {
    window.GeoJSONCanvasView = GeoJSONCanvasView;
  }
})();
