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
    this.visible = true;
  }

  setHighlight(countryCode, autoFit = false) {
    const code = String(countryCode || '').trim().toUpperCase();
    if (!code || !this.repository) {
      this.clearHighlight();
      return;
    }

    if (this.activeHighlight && this.activeHighlight.iso3 === code) {
      if (autoFit) this.zoomToHighlight(48);
      return;
    }

    const resolved = this.repository.getCountryOutline(code);
    if (!resolved || !Array.isArray(resolved.features) || !resolved.features.length) {
      this.clearHighlight();
      return;
    }

    const canonicalIso3 = String((resolved.country && resolved.country.iso3) || code).trim().toUpperCase();
    if (this.activeHighlight && this.activeHighlight.iso3 === canonicalIso3) {
      if (autoFit) this.zoomToHighlight(48);
      return;
    }

    const bounds = this._computeBounds(resolved.features);
    this.activeHighlight = {
      iso3: canonicalIso3,
      country: resolved.country || {},
      features: resolved.features,
      bounds: bounds
    };

    if (autoFit && bounds && this.viewport && typeof this.viewport.fitBounds === 'function') {
      this.viewport.fitBounds(bounds.south, bounds.north, bounds.west, bounds.east, 48);
    }
  }

  zoomToHighlight(padding = 48) {
    if (this.activeHighlight && this.activeHighlight.bounds && this.viewport && typeof this.viewport.fitBounds === 'function') {
      const b = this.activeHighlight.bounds;
      this.viewport.fitBounds(b.south, b.north, b.west, b.east, padding);
      return true;
    }
    return false;
  }

  clearHighlight() {
    this.activeHighlight = null;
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

  render(ctx) {
    if (!this.visible || !this.activeHighlight || !ctx || !this.viewport) return;
    if (typeof MercatorProjection === 'undefined') return;

    const { features, country } = this.activeHighlight;
    if (!Array.isArray(features) || !features.length) return;

    const baseWorld = 262144;
    const displayWorld = MercatorProjection.getWorldSize(this.viewport.zoom, this.viewport.tileSize);
    const scale = displayWorld / baseWorld;
    const center = MercatorProjection.latLngToWorldPoint(this.viewport.centerLat, this.viewport.centerLng, 10, 256);

    ctx.save();

    // 1. Draw glowing translucent boundary polygon with evenodd hole support per feature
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

      // Subtle modern glass fill - emerald identity #10b981
      ctx.fillStyle = 'rgba(16, 185, 129, 0.35)';
      ctx.fill('evenodd');

      // High-definition white stroke with subtle emerald glow
      ctx.save();
      ctx.shadowColor = '#10b981';
      ctx.shadowBlur = 8;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // 2. Render floating glassmorphic country identification badge at country.label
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
        const paddingX = 14;
        const badgeWidth = textMetrics.width + (paddingX * 2);
        const badgeHeight = 24;
        const badgeX = cx - (badgeWidth / 2);
        const badgeY = cy - (badgeHeight / 2);
        const radius = 12;

        // Draw pill background
        ctx.beginPath();
        ctx.moveTo(badgeX + radius, badgeY);
        ctx.lineTo(badgeX + badgeWidth - radius, badgeY);
        ctx.quadraticCurveTo(badgeX + badgeWidth, badgeY, badgeX + badgeWidth, badgeY + radius);
        ctx.lineTo(badgeX + badgeWidth, badgeY + badgeHeight - radius);
        ctx.quadraticCurveTo(badgeX + badgeWidth, badgeY + badgeHeight, badgeX + badgeWidth - radius, badgeY + badgeHeight);
        ctx.lineTo(badgeX + radius, badgeY + badgeHeight);
        ctx.quadraticCurveTo(badgeX, badgeY + badgeHeight, badgeX, badgeY + badgeHeight - radius);
        ctx.lineTo(badgeX, badgeY + radius);
        ctx.quadraticCurveTo(badgeX, badgeY, badgeX + radius, badgeY);
        ctx.closePath();

        ctx.fillStyle = 'rgba(10, 16, 26, 0.88)';
        ctx.fill();

        ctx.strokeStyle = 'rgba(16, 185, 129, 0.75)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Draw label text (pure Arabic [space] English with no symbols or bullets)
        ctx.fillStyle = '#ffffff';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillText(labelText, cx, badgeY + (badgeHeight / 2));
        ctx.restore();
      }
    }

    ctx.restore();
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = CountryHighlightLayer;
else if (typeof window !== 'undefined') window.CountryHighlightLayer = CountryHighlightLayer;
