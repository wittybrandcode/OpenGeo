/**
 * OpenGeo — CountryHighlightLayer
 *
 * Renders transient, interactive live vector boundary highlights and glassmorphic
 * country identification badges over both raster and vector map previews.
 * Activated in real-time as users enter country names into the Search input.
 */

class CountryHighlightLayer {
  constructor(viewport, repository) {
    this.viewport = viewport || null;
    this.repository = repository || null;
    this.activeHighlight = null;
    this.hoverHighlight = null;
    this.selectedHighlights = new Map();
    this._entryCache = new Map();
    this.visible = true;
  }

  _resolveCountryEntry(countryCode) {
    const code = String(countryCode || '').trim().toUpperCase();
    if (!code || !this.repository) return null;
    if (this._entryCache.has(code)) return this._entryCache.get(code);
    const resolved = this.repository.getCountryOutline(code);
    if (!resolved || !Array.isArray(resolved.features) || !resolved.features.length) return null;
    const canonicalIso3 = String((resolved.country && resolved.country.iso3) || code).trim().toUpperCase();
    const bounds = this._computeBounds(resolved.features);
    const entry = {
      iso3: canonicalIso3,
      country: resolved.country || {},
      features: resolved.features,
      bounds: bounds
    };
    if (this._entryCache.size > 300) this._entryCache.clear();
    this._entryCache.set(code, entry);
    this._entryCache.set(canonicalIso3, entry);
    return entry;
  }

  setHighlight(countryCode, autoFit = false) {
    const code = String(countryCode || '').trim().toUpperCase();
    if (!code || !this.repository) {
      this.clearHighlight();
      return;
    }

    if (this.activeHighlight && this.activeHighlight.iso3 === code && this.selectedHighlights.size === 1) {
      if (autoFit) this.zoomToHighlight(48);
      return;
    }

    const entry = this._resolveCountryEntry(code);
    if (!entry) {
      this.clearHighlight();
      return;
    }

    this.selectedHighlights.clear();
    this.selectedHighlights.set(entry.iso3, entry);
    this.activeHighlight = entry;

    if (autoFit && entry.bounds && this.viewport && typeof this.viewport.fitBounds === 'function') {
      this.viewport.fitBounds(entry.bounds.south, entry.bounds.north, entry.bounds.west, entry.bounds.east, 48);
    }
  }

  setHover(countryCode) {
    const code = String(countryCode || '').trim().toUpperCase();
    if (!code || !this.repository) {
      return this.clearHover();
    }
    if (this.hoverHighlight && (this.hoverHighlight.iso3 === code || (this.hoverHighlight.country && String(this.hoverHighlight.country.iso2 || '').toUpperCase() === code))) {
      return false;
    }
    const entry = this._resolveCountryEntry(code);
    if (!entry) {
      return this.clearHover();
    }
    if (this.hoverHighlight && this.hoverHighlight.iso3 === entry.iso3) {
      return false;
    }
    this.hoverHighlight = entry;
    return true;
  }

  clearHover() {
    if (!this.hoverHighlight) return false;
    this.hoverHighlight = null;
    return true;
  }

  selectCountry(countryCode, options = {}) {
    const code = String(countryCode || '').trim().toUpperCase();
    const additive = Boolean(options && options.additive);
    if (!code || !this.repository) {
      if (!additive) this.clearSelection();
      return this.getSelectedCountries();
    }

    const entry = this._resolveCountryEntry(code);
    if (!entry) return this.getSelectedCountries();

    if (additive) {
      if (this.selectedHighlights.has(entry.iso3)) {
        this.selectedHighlights.delete(entry.iso3);
      } else {
        this.selectedHighlights.set(entry.iso3, entry);
      }
    } else {
      this.selectedHighlights.clear();
      this.selectedHighlights.set(entry.iso3, entry);
    }

    const remaining = Array.from(this.selectedHighlights.values());
    this.activeHighlight = remaining.length ? remaining[remaining.length - 1] : null;

    if (options && options.autoFit && remaining.length) {
      this.zoomToSelection(48);
    }
    return this.getSelectedCountries();
  }

  deselectCountry(countryCode) {
    const code = String(countryCode || '').trim().toUpperCase();
    if (!code) return false;
    const removed = this.selectedHighlights.delete(code);
    if (removed) {
      const remaining = Array.from(this.selectedHighlights.values());
      this.activeHighlight = remaining.length ? remaining[remaining.length - 1] : null;
    }
    return removed;
  }

  clearSelection() {
    this.selectedHighlights.clear();
    this.activeHighlight = null;
  }

  getSelectedCountries() {
    return Array.from(this.selectedHighlights.values()).map((entry) => ({
      iso3: entry.iso3,
      country: entry.country,
      bounds: entry.bounds
    }));
  }

  zoomToSelection(padding = 48) {
    if (!this.viewport || typeof this.viewport.fitBounds !== 'function') return false;
    const entries = this.selectedHighlights.size
      ? Array.from(this.selectedHighlights.values())
      : (this.activeHighlight ? [this.activeHighlight] : []);
    if (!entries.length) return false;
    if (entries.length === 1 && entries[0].bounds) {
      const b = entries[0].bounds;
      this.viewport.fitBounds(b.south, b.north, b.west, b.east, padding);
      return true;
    }
    let south = Infinity;
    let north = -Infinity;
    let west = Infinity;
    let east = -Infinity;
    for (let i = 0; i < entries.length; i++) {
      const b = entries[i].bounds;
      if (!b) continue;
      if (b.south < south) south = b.south;
      if (b.north > north) north = b.north;
      if (b.west < west) west = b.west;
      if (b.east > east) east = b.east;
    }
    if (![south, north, west, east].every(Number.isFinite)) return false;
    this.viewport.fitBounds(south, north, west, east, padding);
    return true;
  }

  zoomToHighlight(padding = 48) {
    return this.zoomToSelection(padding);
  }

  clearHighlight() {
    this.activeHighlight = null;
    this.selectedHighlights.clear();
  }

  getHighlight() {
    return this.activeHighlight;
  }

  _computeBounds(features) {
    if (!Array.isArray(features)) return null;
    const baseWorld = 262144;
    const halfWorld = baseWorld / 2;
    let minX = Infinity;
    let maxX = -Infinity;
    let minShiftedX = Infinity;
    let maxShiftedX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (let f = 0; f < features.length; f++) {
      const rings = features[f] && features[f].rings;
      if (!Array.isArray(rings)) continue;
      for (let r = 0; r < rings.length; r++) {
        const ring = rings[r];
        if (!Array.isArray(ring)) continue;
        for (let p = 0; p < ring.length; p++) {
          const pt = ring[p];
          if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
          if (pt[0] < minX) minX = pt[0];
          if (pt[0] > maxX) maxX = pt[0];
          const shiftedX = pt[0] < halfWorld ? pt[0] + baseWorld : pt[0];
          if (shiftedX < minShiftedX) minShiftedX = shiftedX;
          if (shiftedX > maxShiftedX) maxShiftedX = shiftedX;
          if (pt[1] < minY) minY = pt[1];
          if (pt[1] > maxY) maxY = pt[1];
        }
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minY) || !Number.isFinite(maxY)) {
      return null;
    }

    if (typeof MercatorProjection === 'undefined' || typeof MercatorProjection.worldPointToLatLng !== 'function') {
      return null;
    }

    const useShifted = Number.isFinite(minShiftedX) && Number.isFinite(maxShiftedX) && (maxShiftedX - minShiftedX) < (maxX - minX);
    const effMinX = useShifted ? minShiftedX : minX;
    const effMaxX = useShifted ? maxShiftedX : maxX;

    const sw = MercatorProjection.worldPointToLatLng(((effMinX % baseWorld) + baseWorld) % baseWorld, maxY, 10, 256);
    const ne = MercatorProjection.worldPointToLatLng(((effMaxX % baseWorld) + baseWorld) % baseWorld, minY, 10, 256);
    const rawWest = (effMinX / baseWorld) * 360 - 180;
    const rawEast = (effMaxX / baseWorld) * 360 - 180;
    const west = Number.isFinite(rawWest) ? rawWest : sw.lng;
    const east = Number.isFinite(rawEast) ? rawEast : ne.lng;
    return {
      minX: effMinX, maxX: effMaxX, minY, maxY,
      south: sw.lat,
      north: ne.lat,
      west,
      east
    };
  }

  _toScreenPath(ring, scale, center, baseWorld) {
    if (!Array.isArray(ring)) return [];
    const points = [];
    const halfWidth = this.viewport.width / 2;
    const halfHeight = this.viewport.height / 2;
    const halfWorld = baseWorld / 2;
    let prevRawX = null;
    let prevDx = 0;

    for (let i = 0; i < ring.length; i++) {
      const pt = ring[i];
      if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
      let dx;
      if (prevRawX === null) {
        dx = pt[0] - center.x;
        while (dx > halfWorld) dx -= baseWorld;
        while (dx < -halfWorld) dx += baseWorld;
      } else {
        let step = pt[0] - prevRawX;
        while (step > halfWorld) step -= baseWorld;
        while (step < -halfWorld) step += baseWorld;
        dx = prevDx + step;
      }
      prevRawX = pt[0];
      prevDx = dx;
      points.push({
        x: halfWidth + dx * scale,
        y: halfHeight + (pt[1] - center.y) * scale
      });
    }
    return points;
  }

  _pointToScreen(point, scale, center, baseWorld) {
    let dx = point[0] - center.x;
    while (dx > baseWorld / 2) dx -= baseWorld;
    while (dx < -baseWorld / 2) dx += baseWorld;
    return {
      x: this.viewport.width / 2 + dx * scale,
      y: this.viewport.height / 2 + (point[1] - center.y) * scale
    };
  }

  _renderEntry(ctx, entry, scale, center, baseWorld, style) {
    if (!entry || !Array.isArray(entry.features) || !entry.features.length) return;
    const { features, country } = entry;

    for (let f = 0; f < features.length; f++) {
      const rings = features[f] && features[f].rings;
      if (!Array.isArray(rings)) continue;

      ctx.beginPath();
      let hasPath = false;
      for (let r = 0; r < rings.length; r++) {
        const points = this._toScreenPath(rings[r], scale, center, baseWorld);
        if (points.length < 3) continue;
        hasPath = true;
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x, points[i].y);
        }
        ctx.closePath();
      }
      if (!hasPath) continue;

      ctx.fillStyle = style.fill;
      ctx.fill('evenodd');

      ctx.save();
      if (style.shadowBlur > 0) {
        ctx.shadowColor = style.shadowColor || '#10b981';
        ctx.shadowBlur = style.shadowBlur;
      }
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = style.lineWidth;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Sharp 0px OpenGeo country label tag with 3D Bearing counter-rotation
    if (country && Array.isArray(country.label) && country.label.length >= 2) {
      const labelScreen = this._pointToScreen(country.label, scale, center, baseWorld);
      const vr = ctx._opengeoViewRect || { minX: 0, minY: 0, maxX: this.viewport.width, maxY: this.viewport.height };
      const isVisible = (
        labelScreen.x >= vr.minX - 60 && labelScreen.x <= vr.maxX + 60 &&
        labelScreen.y >= vr.minY - 30 && labelScreen.y <= vr.maxY + 30
      );

      if (isVisible) {
        const nameAr = (country.nameAr || '').trim();
        const nameEn = (country.name || country.iso3 || '').trim();
        const labelText = nameAr && nameEn && nameAr !== nameEn ? `${nameAr} ${nameEn}` : (nameAr || nameEn);

        const rawBearing = Number(this.viewport && this.viewport.bearing) || 0;
        const bNorm = ((rawBearing % 360) + 360) % 360;
        const needsCounterRotate = Math.min(bNorm, 360 - bNorm) > 0.05 && typeof ctx.translate === 'function' && typeof ctx.rotate === 'function';

        ctx.save();
        if (needsCounterRotate) {
          ctx.translate(labelScreen.x, labelScreen.y);
          ctx.rotate((rawBearing * Math.PI) / 180);
        }
        const cx = needsCounterRotate ? 0 : labelScreen.x;
        const cy = needsCounterRotate ? 0 : labelScreen.y;

        ctx.font = '600 11px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        const textMetrics = ctx.measureText(labelText);
        const paddingX = 10;
        const badgeWidth = textMetrics.width + (paddingX * 2);
        const badgeHeight = 22;
        const badgeX = cx - (badgeWidth / 2);
        const badgeY = cy - (badgeHeight / 2);

        ctx.fillStyle = style.badgeBg;
        ctx.fillRect(badgeX, badgeY, badgeWidth, badgeHeight);

        ctx.strokeStyle = style.badgeBorder;
        ctx.lineWidth = 1;
        ctx.strokeRect(badgeX, badgeY, badgeWidth, badgeHeight);

        ctx.fillStyle = style.badgeText;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillText(labelText, cx, badgeY + (badgeHeight / 2));
        ctx.restore();
      }
    }
  }

  render(ctx) {
    if (!this.visible || !ctx || !this.viewport) return;
    if (typeof MercatorProjection === 'undefined') return;
    const hasSelected = this.selectedHighlights.size > 0 || Boolean(this.activeHighlight);
    if (!this.hoverHighlight && !hasSelected) return;

    const baseWorld = 262144;
    const displayWorld = MercatorProjection.getWorldSize(this.viewport.zoom, this.viewport.tileSize);
    const scale = displayWorld / baseWorld;
    const center = MercatorProjection.latLngToWorldPoint(this.viewport.centerLat, this.viewport.centerLng, 10, 256);

    ctx.save();

    let palPrimary = '#10b981';
    let palStroke = '#ffffff';
    let palPlateBg = 'rgba(17, 20, 22, 0.92)';
    let palPlateText = '#ffffff';
    let palBadgeBorder = '#10b981';
    try {
      const appRef = typeof window !== 'undefined' ? (window.app || window.openGeoApp) : null;
      const palSvc = appRef && (appRef.colorPaletteService || (appRef.systemContext && appRef.systemContext.palette));
      const activePal = palSvc && typeof palSvc.getActive === 'function' ? palSvc.getActive() : null;
      if (activePal && activePal.tokens) {
        palPrimary = activePal.tokens.primary || palPrimary;
        palStroke = activePal.tokens.stroke || palStroke;
        palPlateBg = activePal.tokens.plateBg || palPlateBg;
        palPlateText = activePal.tokens.plateText || palPlateText;
        palBadgeBorder = (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.resolveContrastingAccent === 'function')
          ? ColorPaletteCatalog.resolveContrastingAccent(palPrimary, palPlateBg, palPlateText)
          : palPrimary;
      }
    } catch (_eHlPal) {}
    const hexToAlpha = (hex, a) => {
      const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
      if (!m) return `rgba(16, 185, 129, ${a})`;
      const n = parseInt(m[1], 16);
      return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
    };

    // 1. Render hovered country first (unless already selected)
    if (this.hoverHighlight && !this.selectedHighlights.has(this.hoverHighlight.iso3) &&
        (!this.activeHighlight || this.activeHighlight.iso3 !== this.hoverHighlight.iso3)) {
      this._renderEntry(ctx, this.hoverHighlight, scale, center, baseWorld, {
        fill: hexToAlpha(palPrimary, 0.18),
        stroke: palBadgeBorder,
        lineWidth: 1.5,
        shadowColor: palPrimary,
        shadowBlur: 0,
        badgeBg: palPlateBg,
        badgeBorder: palBadgeBorder,
        badgeText: palPlateText
      });
    }

    // 2. Render selected country/countries on top
    const selectedEntries = this.selectedHighlights.size
      ? Array.from(this.selectedHighlights.values())
      : (this.activeHighlight ? [this.activeHighlight] : []);

    for (let i = 0; i < selectedEntries.length; i++) {
      this._renderEntry(ctx, selectedEntries[i], scale, center, baseWorld, {
        fill: hexToAlpha(palPrimary, 0.34),
        stroke: palStroke,
        lineWidth: 2.0,
        shadowColor: palPrimary,
        shadowBlur: 7,
        badgeBg: palPlateBg,
        badgeBorder: palBadgeBorder,
        badgeText: palPlateText
      });
    }

    ctx.restore();
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = CountryHighlightLayer;

if (typeof window !== 'undefined') window.CountryHighlightLayer = CountryHighlightLayer;
