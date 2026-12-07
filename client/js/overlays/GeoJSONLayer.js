class GeoJSONLayer {
  constructor(viewport, validator, options = {}) {
    this.viewport = viewport;
    this.validator = validator || (typeof GeoJSONValidator !== 'undefined' ? new GeoJSONValidator() : null);
    this._silent = Boolean(options && options.silent);
    this.features = [];
    this._featureBounds = [];
    this._worldBounds = [];
    this._compiledGeoms = [];
    this.featureStates = [];
    this.highlightedIndex = -1;
    this.showExcluded = true;

    if (!this._silent && typeof globalEventBus !== 'undefined') {
      this._unsubscribeLoad = globalEventBus.on('geojson:load', (data) => this.loadGeoJSON(data));
      this._unsubscribeClear = globalEventBus.on('geojson:clear', () => this.clearGeoJSON());
    }
  }

  loadGeoJSON(input) {
    let validation;
    if (input && input.ok === true && Array.isArray(input.features)) {
      validation = input;
    } else {
      validation = this.validator
        ? this.validator.parse(input)
        : { ok: false, error: { code: 'GEOJSON_VALIDATOR_UNAVAILABLE', message: 'GeoJSON validation is unavailable.' } };
    }
    if (!validation.ok) return validation;

    // Transactional replacement: preserve 1:1 feature index alignment with GeoJSONImportModal rawIndex
    const rawFeatures = validation.features.slice();
    const compiled = new Array(rawFeatures.length);
    const geoBounds = new Array(rawFeatures.length);
    const worldBounds = new Array(rawFeatures.length);
    const states = new Array(rawFeatures.length);
    let validCount = 0;

    for (let i = 0; i < rawFeatures.length; i++) {
      const f = rawFeatures[i];
      if (f && f.geometry) {
        const info = this._compileGeometry(f.geometry);
        compiled[i] = info.compiled;
        geoBounds[i] = info.geoBounds;
        worldBounds[i] = info.worldBounds;
        validCount++;
      } else {
        compiled[i] = null;
        geoBounds[i] = null;
        worldBounds[i] = null;
      }
      states[i] = {
        selected: true,
        previewVisible: true,
        fillColor: '#10b981',
        strokeColor: '#ffffff'
      };
    }

    this.features = rawFeatures;
    this._compiledGeoms = compiled;
    this._featureBounds = geoBounds;
    this._worldBounds = worldBounds;
    this.featureStates = states;
    this.highlightedIndex = -1;
    this.showExcluded = true;

    if (!this._silent && typeof globalEventBus !== 'undefined') {
      globalEventBus.emit('overlay:changed');
    }
    return { ok: true, stats: validation.stats, featureCount: validCount };
  }

  clearGeoJSON() {
    this.features = [];
    this._compiledGeoms = [];
    this._featureBounds = [];
    this._worldBounds = [];
    this.featureStates = [];
    this.highlightedIndex = -1;
    if (!this._silent && typeof globalEventBus !== 'undefined') {
      globalEventBus.emit('overlay:changed');
    }
  }

  setFeatureStates(states = [], options = {}) {
    if (Array.isArray(states)) {
      this.featureStates = states.map(s => ({
        selected: !s || s.selected !== false,
        previewVisible: !s || s.previewVisible !== false,
        fillColor: (s && s.fillColor) || '#10b981',
        strokeColor: (s && s.strokeColor) || '#ffffff'
      }));
    }
    if (typeof options.showExcluded === 'boolean') {
      this.showExcluded = options.showExcluded;
    }
    if (!this._silent && typeof globalEventBus !== 'undefined') {
      globalEventBus.emit('overlay:changed');
    }
  }

  setShowExcluded(show) {
    this.showExcluded = Boolean(show);
    if (!this._silent && typeof globalEventBus !== 'undefined') {
      globalEventBus.emit('overlay:changed');
    }
  }

  highlightFeature(featureOrIndex) {
    const idx = typeof featureOrIndex === 'number'
      ? featureOrIndex
      : this.features.indexOf(featureOrIndex);
    if (this.highlightedIndex === idx) return;
    this.highlightedIndex = idx;
    if (!this._silent && typeof globalEventBus !== 'undefined') {
      globalEventBus.emit('overlay:changed');
    }
  }

  clearHighlight() {
    if (this.highlightedIndex === -1) return;
    this.highlightedIndex = -1;
    if (!this._silent && typeof globalEventBus !== 'undefined') {
      globalEventBus.emit('overlay:changed');
    }
  }

  dispose() {
    if (this._unsubscribeLoad) this._unsubscribeLoad();
    if (this._unsubscribeClear) this._unsubscribeClear();
    this._unsubscribeLoad = null;
    this._unsubscribeClear = null;
  }

  _toWorldXY(lng, lat) {
    const MAP_SIZE = 262144;
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
    const rad = (safeLat * Math.PI) / 180;
    const mN = Math.log(Math.tan(Math.PI / 4 + rad / 2));
    const numLng = Number(lng) || 0;
    const normLng = Math.abs(numLng - 180) <= 1e-9
      ? 180
      : ((((numLng + 180) % 360 + 360) % 360) - 180);
    return [
      ((normLng + 180) / 360) * MAP_SIZE,
      ((1 - mN / Math.PI) / 2) * MAP_SIZE
    ];
  }

  _thinWorldSequence(pts, minDistSq, closed) {
    if (!pts || pts.length <= 4) return pts;
    const out = [pts[0], pts[1]];
    let lx = pts[0], ly = pts[1];
    const limit = closed ? pts.length - 2 : pts.length;
    for (let i = 2; i < limit; i += 2) {
      const x = pts[i], y = pts[i + 1];
      const dx = x - lx, dy = y - ly;
      if (dx * dx + dy * dy >= minDistSq) {
        out.push(x, y);
        lx = x; ly = y;
      }
    }
    const lastIdx = pts.length - 2;
    if (lastIdx >= 2) {
      out.push(pts[lastIdx], pts[lastIdx + 1]);
    }
    // A valid closed ring requires at least 4 vertex pairs (8 floats: A, B, C, A)
    if (closed && out.length < 8) return pts;
    return new Float32Array(out);
  }

  _compileCoordList(coords, closed, stats) {
    const MAP_SIZE = 262144;
    const HALF_WORLD = 131072;
    const full = new Float32Array(coords.length * 2);
    let prevWx = null;
    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      const lng = c[0], lat = c[1];
      if (lng < stats.minLng) stats.minLng = lng;
      if (lng > stats.maxLng) stats.maxLng = lng;
      if (lat < stats.minLat) stats.minLat = lat;
      if (lat > stats.maxLat) stats.maxLat = lat;
      const w = this._toWorldXY(lng, lat);
      let wx = w[0];
      const wy = w[1];
      if (prevWx !== null) {
        let step = wx - prevWx;
        while (step > HALF_WORLD) step -= MAP_SIZE;
        while (step < -HALF_WORLD) step += MAP_SIZE;
        wx = prevWx + step;
      }
      prevWx = wx;
      if (wx < stats.minWx) stats.minWx = wx;
      if (wx > stats.maxWx) stats.maxWx = wx;
      if (wy < stats.minWy) stats.minWy = wy;
      if (wy > stats.maxWy) stats.maxWy = wy;
      full[i * 2] = wx;
      full[i * 2 + 1] = wy;
    }
    const lod = coords.length > 16 ? this._thinWorldSequence(full, 64, closed) : full;
    return { full, lod };
  }

  _compileGeometry(geom) {
    const stats = {
      minLng: Infinity, minLat: Infinity, maxLng: -Infinity, maxLat: -Infinity,
      minWx: Infinity, minWy: Infinity, maxWx: -Infinity, maxWy: -Infinity
    };
    const compileNode = (g) => {
      if (!g) return null;
      if (g.type === 'GeometryCollection' && Array.isArray(g.geometries)) {
        return { type: 'GeometryCollection', geometries: g.geometries.map(compileNode).filter(Boolean) };
      }
      if (g.type === 'Point') {
        const compiled = this._compileCoordList([g.coordinates], false, stats);
        return { type: 'Point', full: compiled.full };
      }
      if (g.type === 'MultiPoint') {
        const compiled = this._compileCoordList(g.coordinates, false, stats);
        return { type: 'MultiPoint', full: compiled.full };
      }
      if (g.type === 'LineString') {
        const compiled = this._compileCoordList(g.coordinates, false, stats);
        return { type: 'LineString', full: compiled.full, lod: compiled.lod };
      }
      if (g.type === 'MultiLineString') {
        return { type: 'MultiLineString', lines: g.coordinates.map(l => this._compileCoordList(l, false, stats)) };
      }
      if (g.type === 'Polygon') {
        return { type: 'Polygon', rings: g.coordinates.map(r => this._compileCoordList(r, true, stats)) };
      }
      if (g.type === 'MultiPolygon') {
        return {
          type: 'MultiPolygon',
          polygons: g.coordinates.map(p => p.map(r => this._compileCoordList(r, true, stats)))
        };
      }
      return null;
    };

    const compiled = compileNode(geom);
    return {
      compiled,
      geoBounds: Number.isFinite(stats.minLng) ? [stats.minLng, stats.minLat, stats.maxLng, stats.maxLat] : null,
      worldBounds: Number.isFinite(stats.minWx) ? [stats.minWx, stats.minWy, stats.maxWx, stats.maxWy] : null
    };
  }

  _createFrameProjector() {
    const vp = this.viewport;
    if (vp && vp.mapState && Number.isFinite(vp.centerLat) && Number.isFinite(vp.centerLng) && Number.isFinite(vp.zoom)) {
      const centerW = this._toWorldXY(vp.centerLng, vp.centerLat);
      const tileSize = vp.tileSize || 256;
      const scale = (tileSize * Math.pow(2, vp.zoom)) / 262144;
      const halfW = (vp.width || 0) / 2;
      const halfH = (vp.height || 0) / 2;
      return {
        fast: true,
        zoom: vp.zoom,
        centerWx: centerW[0],
        centerWy: centerW[1],
        scale,
        halfW,
        halfH,
        toScreen(wx, wy) {
          let dx = wx - centerW[0];
          while (dx > 131072) dx -= 262144;
          while (dx < -131072) dx += 262144;
          return {
            x: halfW + dx * scale,
            y: halfH + (wy - centerW[1]) * scale
          };
        },
        toScreenUnwrapped(wx, wy, prevRawWx, prevDx) {
          let dx;
          if (prevRawWx === null) {
            dx = wx - centerW[0];
            while (dx > 131072) dx -= 262144;
            while (dx < -131072) dx += 262144;
          } else {
            let step = wx - prevRawWx;
            while (step > 131072) step -= 262144;
            while (step < -131072) step += 262144;
            dx = prevDx + step;
          }
          return {
            x: halfW + dx * scale,
            y: halfH + (wy - centerW[1]) * scale,
            dx
          };
        }
      };
    }
    return null;
  }

  _getViewportGeoBounds() {
    if (!this.viewport || typeof this.viewport.screenToLatLng !== 'function' || !this.viewport.width || !this.viewport.height) {
      return null;
    }
    const w = this.viewport.width;
    const h = this.viewport.height;
    const worldSize = (this.viewport.tileSize || 256) * Math.pow(2, this.viewport.zoom || 2);
    const bNorm = (((this.viewport.bearing || 0) % 360) + 360) % 360;
    const is3D = (Math.abs(this.viewport.pitch || 0) > 0.1) || (Math.min(bNorm, 360 - bNorm) > 0.1);
    // In 3D tilted views, never project negative off-screen Y values past the
    // perspective horizon; sample strictly inside the visible screen [0..w, 0..h]
    // and pad the resulting geographic bounds instead.
    const topY = is3D ? Math.min(h * 0.05, 24) : 0;
    const samplePoints = [
      [0, topY], [w / 2, topY], [w, topY],
      [0, h / 2], [w / 2, h / 2], [w, h / 2],
      [0, h], [w / 2, h], [w, h]
    ];
    let minLat = Infinity, maxLat = -Infinity;
    let minLng = Infinity, maxLng = -Infinity;
    let validCount = 0;
    for (let i = 0; i < samplePoints.length; i++) {
      const pt = this.viewport.screenToLatLng(samplePoints[i][0], samplePoints[i][1]);
      if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
      validCount++;
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lng < minLng) minLng = pt.lng;
      if (pt.lng > maxLng) maxLng = pt.lng;
    }
    if (validCount < 2) return null;
    const latPad = is3D ? Math.max(2, (maxLat - minLat) * 0.18) : 2;
    const lngPad = is3D ? Math.max(2, (maxLng - minLng) * 0.18) : 2;
    const wraps = (w >= worldSize * 0.85) || ((maxLng - minLng) > 180);
    return {
      minLat: Math.max(-85.0511, minLat - latPad),
      maxLat: Math.min(85.0511, maxLat + latPad),
      minLng: minLng - lngPad,
      maxLng: maxLng + lngPad,
      wrapsAntimeridian: wraps
    };
  }

  _isFeatureInViewport(bounds, viewBounds) {
    if (!bounds || !viewBounds) return true;
    if (bounds[3] < viewBounds.minLat || bounds[1] > viewBounds.maxLat) return false;
    if (viewBounds.wrapsAntimeridian) return true;
    return !(bounds[2] < viewBounds.minLng || bounds[0] > viewBounds.maxLng);
  }

  _getScreenBox(fi, projector) {
    const wb = this._worldBounds[fi];
    if (projector && wb) {
      const spanWx = wb[2] - wb[0];
      if (spanWx > 131072 || spanWx < 0) return null; // spans across antimeridian
      let dx0 = wb[0] - projector.centerWx;
      if (dx0 > 131072) dx0 -= 262144;
      else if (dx0 < -131072) dx0 += 262144;
      const x0 = projector.halfW + dx0 * projector.scale;
      const x1 = projector.halfW + (dx0 + spanWx) * projector.scale;
      const tl = projector.toScreen(wb[0], wb[1]);
      const br = projector.toScreen(wb[2], wb[3]);
      return {
        minX: Math.min(x0, x1),
        minY: Math.min(tl.y, br.y),
        maxX: Math.max(x0, x1),
        maxY: Math.max(tl.y, br.y)
      };
    }
    const gb = this._featureBounds[fi];
    if (gb && this.viewport && typeof this.viewport.latLngToScreen === 'function') {
      const p1 = this.viewport.latLngToScreen(gb[3], gb[0]);
      const p2 = this.viewport.latLngToScreen(gb[1], gb[2]);
      return {
        minX: Math.min(p1.x, p2.x),
        minY: Math.min(p1.y, p2.y),
        maxX: Math.max(p1.x, p2.x),
        maxY: Math.max(p1.y, p2.y)
      };
    }
    return null;
  }

  render(ctx) {
    if (!this.viewport || !this.features.length) return;
    const viewBounds = this._getViewportGeoBounds();
    const projector = this._createFrameProjector();
    const useLod = projector ? projector.zoom < 9 : false;

    for (let fi = 0; fi < this.features.length; fi++) {
      if (fi === this.highlightedIndex) continue;
      const feat = this.features[fi];
      if (!feat || !feat.geometry) continue;
      if (!this._isFeatureInViewport(this._featureBounds[fi], viewBounds)) continue;
      const state = this.featureStates[fi];
      if (state && state.previewVisible === false) continue;
      if (state && state.selected === false && !this.showExcluded) continue;
      try {
        if (projector && this._compiledGeoms[fi]) {
          this._drawCompiledGeometry(ctx, this._compiledGeoms[fi], state, false, projector, useLod);
        } else {
          this._drawGeoJSONGeometry(ctx, feat.geometry, state, false);
        }
      } catch (e) {
        console.error('[GeoJSONLayer] Render failed:', e);
      }
    }

    if (this.highlightedIndex >= 0 && this.highlightedIndex < this.features.length) {
      const fi = this.highlightedIndex;
      const hFeat = this.features[fi];
      const state = this.featureStates[fi];
      if (hFeat && hFeat.geometry && (!state || state.previewVisible !== false)) {
        try {
          if (projector && this._compiledGeoms[fi]) {
            this._drawCompiledGeometry(ctx, this._compiledGeoms[fi], state, true, projector, useLod);
          } else {
            this._drawGeoJSONGeometry(ctx, hFeat.geometry, state, true);
          }
        } catch (e) {
          console.error('[GeoJSONLayer] Highlight render failed:', e);
        }
      }
    }
  }

  hitTest(screenX, screenY, maxDistPx = 8) {
    if (!this.viewport || !this.features.length || !Number.isFinite(screenX) || !Number.isFinite(screenY)) return null;
    const viewBounds = this._getViewportGeoBounds();
    const projector = this._createFrameProjector();
    const pad = Math.max(10, maxDistPx);

    for (let fi = this.features.length - 1; fi >= 0; fi--) {
      const feat = this.features[fi];
      if (!feat || !feat.geometry) continue;
      if (!this._isFeatureInViewport(this._featureBounds[fi], viewBounds)) continue;
      const state = this.featureStates[fi];
      if (state && state.previewVisible === false) continue;
      if (state && state.selected === false && !this.showExcluded) continue;

      const sbox = this._getScreenBox(fi, projector);
      if (sbox && (screenX < sbox.minX - pad || screenX > sbox.maxX + pad || screenY < sbox.minY - pad || screenY > sbox.maxY + pad)) {
        continue;
      }

      const hit = (projector && this._compiledGeoms[fi])
        ? this._hitTestCompiledGeometry(this._compiledGeoms[fi], screenX, screenY, maxDistPx, projector)
        : this._hitTestGeometry(feat.geometry, screenX, screenY, maxDistPx);
      if (hit) {
        return { index: fi, feature: feat };
      }
    }
    return null;
  }

  _hitTestCompiledGeometry(node, x, y, maxDistPx, projector) {
    if (!node) return false;
    if (node.type === 'GeometryCollection') {
      return node.geometries.some(g => this._hitTestCompiledGeometry(g, x, y, maxDistPx, projector));
    }
    if (node.type === 'Point' || node.type === 'MultiPoint') {
      const rSq = Math.pow(Math.max(10, maxDistPx), 2);
      const arr = node.full;
      for (let i = 0; i < arr.length; i += 2) {
        const p = projector.toScreen(arr[i], arr[i + 1]);
        const dx = p.x - x, dy = p.y - y;
        if (dx * dx + dy * dy <= rSq) return true;
      }
      return false;
    }
    if (node.type === 'LineString') return this._hitTestCompiledLine(node.full, x, y, maxDistPx, projector);
    if (node.type === 'MultiLineString') {
      return node.lines.some(l => this._hitTestCompiledLine(l.full, x, y, maxDistPx, projector));
    }
    if (node.type === 'Polygon') return this._hitTestCompiledPolygon(node.rings, x, y, projector);
    if (node.type === 'MultiPolygon') {
      return node.polygons.some(rings => this._hitTestCompiledPolygon(rings, x, y, projector));
    }
    return false;
  }

  _hitTestCompiledLine(arr, px, py, maxDistPx, projector) {
    if (!arr || arr.length < 4) return false;
    const maxSq = maxDistPx * maxDistPx;
    let prev = projector.toScreenUnwrapped
      ? projector.toScreenUnwrapped(arr[0], arr[1], null, 0)
      : projector.toScreen(arr[0], arr[1]);
    let prevRawX = arr[0];
    let prevDx = prev.dx || 0;
    for (let i = 2; i < arr.length; i += 2) {
      const cur = projector.toScreenUnwrapped
        ? projector.toScreenUnwrapped(arr[i], arr[i + 1], prevRawX, prevDx)
        : projector.toScreen(arr[i], arr[i + 1]);
      prevRawX = arr[i];
      if (cur.dx !== undefined) prevDx = cur.dx;
      const dx = cur.x - prev.x, dy = cur.y - prev.y;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - prev.x) * dx + (py - prev.y) * dy) / lenSq)) : 0;
      const cx = prev.x + t * dx, cy = prev.y + t * dy;
      if ((px - cx) * (px - cx) + (py - cy) * (py - cy) <= maxSq) return true;
      prev = cur;
    }
    return false;
  }

  _hitTestCompiledPolygon(rings, x, y, projector) {
    let inside = false;
    for (let r = 0; r < rings.length; r++) {
      const arr = rings[r].full;
      if (!arr || arr.length < 6) continue;
      const pts = [];
      const p0 = projector.toScreenUnwrapped
        ? projector.toScreenUnwrapped(arr[0], arr[1], null, 0)
        : projector.toScreen(arr[0], arr[1]);
      pts.push(p0);
      let prevRawX = arr[0];
      let prevDx = p0.dx || 0;
      for (let i = 2; i < arr.length; i += 2) {
        const cur = projector.toScreenUnwrapped
          ? projector.toScreenUnwrapped(arr[i], arr[i + 1], prevRawX, prevDx)
          : projector.toScreen(arr[i], arr[i + 1]);
        prevRawX = arr[i];
        if (cur.dx !== undefined) prevDx = cur.dx;
        pts.push(cur);
      }
      let ringInside = false;
      const count = pts.length;
      for (let i = 0, j = count - 1; i < count; j = i++) {
        const pi = pts[i];
        const pj = pts[j];
        const intersect = ((pi.y > y) !== (pj.y > y)) && (x < ((pj.x - pi.x) * (y - pi.y)) / ((pj.y - pi.y) || 1e-12) + pi.x);
        if (intersect) ringInside = !ringInside;
      }
      if (ringInside) inside = !inside;
    }
    return inside;
  }

  _hitTestGeometry(geom, x, y, maxDistPx) {
    if (!geom) return false;
    if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
      return geom.geometries.some(g => this._hitTestGeometry(g, x, y, maxDistPx));
    }
    if (geom.type === 'Point') {
      const p = this.viewport.latLngToScreen(geom.coordinates[1], geom.coordinates[0]);
      return Math.hypot(p.x - x, p.y - y) <= Math.max(10, maxDistPx);
    }
    if (geom.type === 'MultiPoint') {
      return geom.coordinates.some(c => {
        const p = this.viewport.latLngToScreen(c[1], c[0]);
        return Math.hypot(p.x - x, p.y - y) <= Math.max(10, maxDistPx);
      });
    }
    if (geom.type === 'LineString') return this._hitTestLine(geom.coordinates, x, y, maxDistPx);
    if (geom.type === 'MultiLineString') return geom.coordinates.some(line => this._hitTestLine(line, x, y, maxDistPx));
    if (geom.type === 'Polygon') return this._hitTestPolygon(geom.coordinates, x, y);
    if (geom.type === 'MultiPolygon') return geom.coordinates.some(poly => this._hitTestPolygon(poly, x, y));
    return false;
  }

  _hitTestLine(coords, px, py, maxDistPx) {
    const maxSq = maxDistPx * maxDistPx;
    let prev = null;
    for (let i = 0; i < coords.length; i++) {
      const cur = this.viewport.latLngToScreen(coords[i][1], coords[i][0]);
      if (prev) {
        const dx = cur.x - prev.x, dy = cur.y - prev.y;
        const lenSq = dx * dx + dy * dy;
        const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - prev.x) * dx + (py - prev.y) * dy) / lenSq)) : 0;
        const cx = prev.x + t * dx, cy = prev.y + t * dy;
        if ((px - cx) * (px - cx) + (py - cy) * (py - cy) <= maxSq) return true;
      }
      prev = cur;
    }
    return false;
  }

  _hitTestPolygon(rings, x, y) {
    let inside = false;
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      const pts = [];
      for (let i = 0; i < ring.length; i++) pts.push(this.viewport.latLngToScreen(ring[i][1], ring[i][0]));
      let ringInside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const xi = pts[i].x, yi = pts[i].y;
        const xj = pts[j].x, yj = pts[j].y;
        const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
        if (intersect) ringInside = !ringInside;
      }
      if (ringInside) inside = !inside;
    }
    return inside;
  }

  _hexToRgba(hex, alpha) {
    const clean = String(hex || '#10b981').replace('#', '').trim();
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      return `rgba(${r},${g},${b},${alpha})`;
    }
    return `rgba(20,115,230,${alpha})`;
  }

  _drawCompiledGeometry(ctx, node, state, isHighlighted, projector, useLod) {
    if (!node) return;
    if (node.type === 'GeometryCollection') {
      for (let i = 0; i < node.geometries.length; i++) {
        this._drawCompiledGeometry(ctx, node.geometries[i], state, isHighlighted, projector, useLod);
      }
      return;
    }
    if (node.type === 'Point' || node.type === 'MultiPoint') {
      const arr = node.full;
      const isExcluded = state && state.selected === false;
      ctx.save();
      ctx.fillStyle = isExcluded ? 'rgba(156,163,175,0.35)' : (state ? state.fillColor : '#1473e6');
      ctx.strokeStyle = isHighlighted ? '#f59e0b' : (isExcluded ? '#6b7280' : '#ffffff');
      ctx.lineWidth = isHighlighted ? 2.5 : 1.5;
      const r = isHighlighted ? 6.5 : 4.5;
      const vr = ctx._opengeoViewRect || { minX: 0, minY: 0, maxX: this.viewport.width, maxY: this.viewport.height };
      ctx.beginPath();
      for (let i = 0; i < arr.length; i += 2) {
        const px = projector.toScreen(arr[i], arr[i + 1]);
        if (px.x < vr.minX - 12 || px.x > vr.maxX + 12 || px.y < vr.minY - 12 || px.y > vr.maxY + 12) continue;
        ctx.moveTo(px.x + r, px.y);
        ctx.arc(px.x, px.y, r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (node.type === 'LineString') {
      this._drawCompiledLines(ctx, [node], state, isHighlighted, projector, useLod);
      return;
    }
    if (node.type === 'MultiLineString') {
      this._drawCompiledLines(ctx, node.lines, state, isHighlighted, projector, useLod);
      return;
    }
    if (node.type === 'Polygon') {
      this._drawCompiledPolygon(ctx, node.rings, state, isHighlighted, projector, useLod);
      return;
    }
    if (node.type === 'MultiPolygon') {
      for (let i = 0; i < node.polygons.length; i++) {
        this._drawCompiledPolygon(ctx, node.polygons[i], state, isHighlighted, projector, useLod);
      }
    }
  }

  _drawCompiledLines(ctx, lineEntries, state, isHighlighted, projector, useLod) {
    const isExcluded = state && state.selected === false;
    ctx.save();
    ctx.beginPath();
    let any = false;
    for (let l = 0; l < lineEntries.length; l++) {
      const entry = lineEntries[l];
      const arr = useLod ? entry.lod : entry.full;
      if (!arr || arr.length < 4) continue;
      const p0 = projector.toScreenUnwrapped
        ? projector.toScreenUnwrapped(arr[0], arr[1], null, 0)
        : projector.toScreen(arr[0], arr[1]);
      let prevRawX = arr[0];
      let prevDx = p0.dx || 0;
      ctx.moveTo(p0.x, p0.y);
      let lastX = p0.x, lastY = p0.y;
      for (let i = 2; i < arr.length; i += 2) {
        const px = projector.toScreenUnwrapped
          ? projector.toScreenUnwrapped(arr[i], arr[i + 1], prevRawX, prevDx)
          : projector.toScreen(arr[i], arr[i + 1]);
        prevRawX = arr[i];
        if (px.dx !== undefined) prevDx = px.dx;
        if (i < arr.length - 2 && Math.abs(px.x - lastX) < 0.75 && Math.abs(px.y - lastY) < 0.75) continue;
        ctx.lineTo(px.x, px.y);
        lastX = px.x; lastY = px.y;
      }
      any = true;
    }
    if (!any) { ctx.restore(); return; }
    if (isExcluded && !isHighlighted && typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 4]);
    ctx.strokeStyle = isHighlighted ? '#f59e0b' : (isExcluded ? 'rgba(156,163,175,0.45)' : (state ? state.fillColor : '#1473e6'));
    ctx.lineWidth = isHighlighted ? 3.5 : (isExcluded ? 1.25 : 2.25);
    ctx.stroke();
    ctx.restore();
  }

  _drawCompiledPolygon(ctx, rings, state, isHighlighted, projector, useLod) {
    if (!rings || !rings.length) return;
    const isExcluded = state && state.selected === false;
    const baseHex = state ? state.fillColor : '#1473e6';
    ctx.save();
    ctx.beginPath();
    let drawn = false;
    let outerRawX = null;
    let outerDx = 0;
    for (let r = 0; r < rings.length; r++) {
      const entry = rings[r];
      const arr = useLod ? entry.lod : entry.full;
      if (!arr || arr.length < 6) continue;
      const p0 = projector.toScreenUnwrapped
        ? projector.toScreenUnwrapped(arr[0], arr[1], r > 0 ? outerRawX : null, r > 0 ? outerDx : 0)
        : projector.toScreen(arr[0], arr[1]);
      let prevRawX = arr[0];
      let prevDx = p0.dx || 0;
      if (r === 0) {
        outerRawX = prevRawX;
        outerDx = prevDx;
      }
      ctx.moveTo(p0.x, p0.y);
      let lastX = p0.x, lastY = p0.y;
      for (let i = 2; i < arr.length; i += 2) {
        const px = projector.toScreenUnwrapped
          ? projector.toScreenUnwrapped(arr[i], arr[i + 1], prevRawX, prevDx)
          : projector.toScreen(arr[i], arr[i + 1]);
        prevRawX = arr[i];
        if (px.dx !== undefined) prevDx = px.dx;
        if (i < arr.length - 2 && Math.abs(px.x - lastX) < 0.75 && Math.abs(px.y - lastY) < 0.75) continue;
        ctx.lineTo(px.x, px.y);
        lastX = px.x; lastY = px.y;
      }
      ctx.closePath();
      drawn = true;
    }
    if (!drawn) { ctx.restore(); return; }
    ctx.fillStyle = isHighlighted
      ? this._hexToRgba(baseHex, 0.48)
      : (isExcluded ? 'rgba(148,163,184,0.09)' : this._hexToRgba(baseHex, 0.36));
    ctx.fill('evenodd');
    if (isExcluded && !isHighlighted && typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 4]);
    ctx.strokeStyle = isHighlighted ? '#f59e0b' : (isExcluded ? 'rgba(148,163,184,0.58)' : (state ? baseHex : '#1473e6'));
    ctx.lineWidth = isHighlighted ? 3 : (isExcluded ? 1.25 : 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawGeoJSONGeometry(ctx, geom, state, isHighlighted) {
    if (!geom) return;
    if (geom.type === 'GeometryCollection') {
      for (let i = 0; i < geom.geometries.length; i++) this._drawGeoJSONGeometry(ctx, geom.geometries[i], state, isHighlighted);
    } else if (geom.type === 'Point') {
      this._drawGeoJSONPoint(ctx, geom.coordinates, state, isHighlighted);
    } else if (geom.type === 'MultiPoint') {
      for (let i = 0; i < geom.coordinates.length; i++) {
        this._drawGeoJSONPoint(ctx, geom.coordinates[i], state, isHighlighted);
      }
    } else if (geom.type === 'LineString') {
      this._drawGeoJSONLine(ctx, geom.coordinates, state, isHighlighted);
    } else if (geom.type === 'MultiLineString') {
      for (let i = 0; i < geom.coordinates.length; i++) {
        this._drawGeoJSONLine(ctx, geom.coordinates[i], state, isHighlighted);
      }
    } else if (geom.type === 'Polygon') {
      this._drawGeoJSONPolygon(ctx, geom.coordinates, state, isHighlighted);
    } else if (geom.type === 'MultiPolygon') {
      for (let i = 0; i < geom.coordinates.length; i++) {
        this._drawGeoJSONPolygon(ctx, geom.coordinates[i], state, isHighlighted);
      }
    }
  }

  _drawGeoJSONPoint(ctx, coords, state, isHighlighted) {
    const px = this.viewport.latLngToScreen(coords[1], coords[0]);
    const vr = ctx._opengeoViewRect || { minX: 0, minY: 0, maxX: this.viewport.width, maxY: this.viewport.height };
    if (px.x < vr.minX - 12 || px.x > vr.maxX + 12 || px.y < vr.minY - 12 || px.y > vr.maxY + 12) return;
    const isExcluded = state && state.selected === false;
    ctx.save();
    ctx.beginPath();
    ctx.arc(px.x, px.y, isHighlighted ? 6.5 : 4.5, 0, Math.PI * 2);
    ctx.fillStyle = isExcluded ? 'rgba(156,163,175,0.35)' : (state ? state.fillColor : '#1473e6');
    ctx.fill();
    ctx.strokeStyle = isHighlighted ? '#f59e0b' : (isExcluded ? '#6b7280' : '#ffffff');
    ctx.lineWidth = isHighlighted ? 2.5 : 1.5;
    ctx.stroke();
    ctx.restore();
  }

  _drawGeoJSONLine(ctx, coords, state, isHighlighted) {
    if (!Array.isArray(coords) || coords.length < 2) return;
    const isExcluded = state && state.selected === false;
    ctx.save();
    ctx.beginPath();
    const p0 = this.viewport.latLngToScreen(coords[0][1], coords[0][0]);
    ctx.moveTo(p0.x, p0.y);
    let lastX = p0.x, lastY = p0.y;
    for (let i = 1; i < coords.length; i++) {
      const px = this.viewport.latLngToScreen(coords[i][1], coords[i][0]);
      if (i < coords.length - 1 && Math.abs(px.x - lastX) < 0.75 && Math.abs(px.y - lastY) < 0.75) continue;
      ctx.lineTo(px.x, px.y);
      lastX = px.x; lastY = px.y;
    }
    if (isExcluded && !isHighlighted && typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 4]);
    ctx.strokeStyle = isHighlighted ? '#f59e0b' : (isExcluded ? 'rgba(156,163,175,0.45)' : (state ? state.fillColor : '#1473e6'));
    ctx.lineWidth = isHighlighted ? 3.5 : (isExcluded ? 1.25 : 2.25);
    ctx.stroke();
    ctx.restore();
  }

  _drawGeoJSONPolygon(ctx, rings, state, isHighlighted) {
    if (!Array.isArray(rings) || !rings.length) return;
    const isExcluded = state && state.selected === false;
    const baseHex = state ? state.fillColor : '#1473e6';
    ctx.save();
    ctx.beginPath();
    let drawn = false;
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      if (!Array.isArray(ring) || ring.length < 3) continue;
      const p0 = this.viewport.latLngToScreen(ring[0][1], ring[0][0]);
      ctx.moveTo(p0.x, p0.y);
      let lastX = p0.x, lastY = p0.y;
      for (let i = 1; i < ring.length; i++) {
        const px = this.viewport.latLngToScreen(ring[i][1], ring[i][0]);
        if (i < ring.length - 1 && Math.abs(px.x - lastX) < 0.75 && Math.abs(px.y - lastY) < 0.75) continue;
        ctx.lineTo(px.x, px.y);
        lastX = px.x; lastY = px.y;
      }
      ctx.closePath();
      drawn = true;
    }
    if (!drawn) { ctx.restore(); return; }
    ctx.fillStyle = isHighlighted
      ? this._hexToRgba(baseHex, 0.48)
      : (isExcluded ? 'rgba(148,163,184,0.09)' : this._hexToRgba(baseHex, 0.36));
    ctx.fill('evenodd');
    if (isExcluded && !isHighlighted && typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 4]);
    ctx.strokeStyle = isHighlighted ? '#f59e0b' : (isExcluded ? 'rgba(148,163,184,0.58)' : (state ? baseHex : '#1473e6'));
    ctx.lineWidth = isHighlighted ? 3 : (isExcluded ? 1.25 : 2);
    ctx.stroke();
    ctx.restore();
  }
}

if (typeof window !== 'undefined' && window) window.GeoJSONLayer = GeoJSONLayer;
if (typeof module !== 'undefined' && module.exports) module.exports = GeoJSONLayer;
