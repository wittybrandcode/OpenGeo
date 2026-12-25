class MapRenderer {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.width = 300;
    this.height = 500;
    this._frameTime = 0;
    this._is3DTransform = false;
    this.bufferX = 1.0;
    this.bufferY = 1.0;
  }

  set3DTransform(active) {
    const next = !!active;
    if (this._is3DTransform === next) return;
    this._is3DTransform = next;
    if (this.width > 0 && this.height > 0) {
      this.resize(this.width, this.height);
    }
    if (!next && typeof globalEventBus !== 'undefined') {
      globalEventBus.emit('overlay:changed');
    }
  }

  attachCanvas(canvas) {
    this.canvas = canvas;
    try {
      this.ctx = canvas.getContext('2d');
    } catch (e) {
      this.ctx = null;
      if (canvas) {
        try {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#1a1a1a';
            ctx.fillRect(0, 0, canvas.width || 300, canvas.height || 200);
            ctx.fillStyle = '#e34850';
            ctx.font = '11px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('Render error: ' + e.message, (canvas.width || 300) / 2, (canvas.height || 200) / 2);
          }
        } catch (_fallbackErr) {}
      }
    }
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    
    // Frustum horizon buffer: allocate 2.2x2.8 overscan ONLY when 3D pitch/bearing is active.
    // Flat 2D mode uses exact 1:1 viewport pixels (~6x fewer pixels cleared/composited per frame).
    this.bufferX = this._is3DTransform ? 2.2 : 1.0;
    this.bufferY = this._is3DTransform ? 2.8 : 1.0;

    const canvasW = Math.round(width * this.bufferX);
    const canvasH = Math.round(height * this.bufferY);
    this.canvasW = canvasW;
    this.canvasH = canvasH;
    this.offsetX = Math.round((canvasW - width) / 2);
    this.offsetY = Math.round((canvasH - height) / 2);
    this.viewRect = {
      minX: -this.offsetX,
      minY: -this.offsetY,
      maxX: width + this.offsetX,
      maxY: height + this.offsetY,
      width: canvasW,
      height: canvasH
    };

    if (this.canvas && this.ctx) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.canvas.width = canvasW * dpr;
      this.canvas.height = canvasH * dpr;
      this.canvas.style.width = canvasW + 'px';
      this.canvas.style.height = canvasH + 'px';
      this.canvas.style.position = 'absolute';
      this.canvas.style.left = '50%';
      this.canvas.style.top = '50%';
      this.canvas.style.transformOrigin = 'center center';
      this.ctx.setTransform(dpr, 0, 0, dpr, this.offsetX * dpr, this.offsetY * dpr);
    }
  }

  render(tiles = [], overlays = []) {
    if (!this.ctx || !this.canvas) return;

    this._frameTime++;

    try {
      this.ctx.save();
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.restore();

      if (tiles.length === 0) {
        this._drawPlaceholder(this.ctx, this.width, this.height);
        return;
      }

      // Live Map Grade preview on raster tiles (keeps overlays crisp & un-filtered, matching AE)
      const grade = this._getActiveMapGrade();
      const applyFilter = Boolean(grade && grade.enabled);
      this.ctx.save();
      if (applyFilter && 'filter' in this.ctx) {
        const satPct = Math.max(0, Math.min(200, 100 + (Number(grade.saturation) || 0)));
        const briPct = Math.max(20, Math.min(180, 100 + (Number(grade.brightness) || 0)));
        this.ctx.filter = `saturate(${satPct}%) brightness(${briPct}%)`;
      }

      // Draw tiles (with 0.5px subpixel dilation and smooth crossfade over parent fallback)
      const now = Date.now();
      let needsFadeTick = false;
      for (const tile of tiles) {
        const renderSize = tile.drawSize + 0.5;
        if (tile.bitmap) {
          const fade = tile.crossfadeParent;
          const elapsed = fade ? (now - fade.arrivedAt) : 120;
          if (fade && fade.bitmap && elapsed < 120) {
            try {
              this.ctx.drawImage(
                fade.bitmap,
                fade.cropX, fade.cropY,
                fade.cropSize, fade.cropSize,
                tile.screenX, tile.screenY,
                renderSize, renderSize
              );
            } catch (_parentErr) {}
            const alpha = Math.max(0.05, Math.min(1, elapsed / 120));
            this.ctx.save();
            this.ctx.globalAlpha = alpha;
            this.ctx.drawImage(tile.bitmap, tile.screenX, tile.screenY, renderSize, renderSize);
            this.ctx.restore();
            needsFadeTick = true;
          } else {
            if (fade) tile.crossfadeParent = null;
            this.ctx.drawImage(tile.bitmap, tile.screenX, tile.screenY, renderSize, renderSize);
          }
        } else if (tile.parentBitmap && tile.parentCropSize > 0) {
          // Parent-tile scaled fallback: crop the sub-quadrant and draw scaled
          try {
            this.ctx.drawImage(
              tile.parentBitmap,
              tile.parentCropX, tile.parentCropY,
              tile.parentCropSize, tile.parentCropSize,
              tile.screenX, tile.screenY,
              renderSize, renderSize
            );
          } catch (e) {
            // Fallback to shimmer if parent draw fails
            this._drawShimmer(this.ctx, tile.screenX, tile.screenY, tile.drawSize, tile.drawSize);
          }
        } else if (tile.error) {
          // If tile request failed (like ESRI 404 ocean tiles), draw a subtle deep blue/dark base
          this.ctx.fillStyle = '#061324';
          this.ctx.fillRect(tile.screenX, tile.screenY, renderSize, renderSize);
        } else {
          // No tile and no parent — show loading shimmer
          this._drawShimmer(this.ctx, tile.screenX, tile.screenY, tile.drawSize, tile.drawSize);
        }
      }
      if (applyFilter && Number(grade.tintAmount) > 0 && grade.tintColor) {
        const vr = this.viewRect || { minX: 0, minY: 0, width: this.width, height: this.height };
        this.ctx.filter = 'none';
        this.ctx.globalAlpha = Math.max(0, Math.min(0.65, (Number(grade.tintAmount) / 100) * 0.65));
        this.ctx.fillStyle = grade.tintColor;
        this.ctx.fillRect(vr.minX || 0, vr.minY || 0, vr.width || this.width, vr.height || this.height);
      }
      this.ctx.restore();

      // Draw overlays (GeoJSON, Markers) with 3D overscan viewRect metadata
      this.ctx._opengeoViewRect = this.viewRect || { minX: 0, minY: 0, maxX: this.width, maxY: this.height, width: this.width, height: this.height };
      for (const overlay of overlays) {
        overlay.render(this.ctx);
      }

      if (needsFadeTick && !this._fadeRafPending && typeof requestAnimationFrame === 'function' && typeof globalEventBus !== 'undefined') {
        this._fadeRafPending = true;
        this._fadeRafId = requestAnimationFrame(() => {
          this._fadeRafPending = false;
          this._fadeRafId = null;
          globalEventBus.emit('overlay:changed');
        });
      }

    } catch (e) {
      this._renderError(e);
    }
  }

  _getActiveMapGrade() {
    try {
      const appRef = typeof window !== 'undefined' ? (window.app || window.openGeoApp) : null;
      const pal = appRef && (appRef.colorPaletteService || (appRef.systemContext && appRef.systemContext.palette));
      if (pal && typeof pal.getMapStyle === 'function') {
        const ms = pal.getMapStyle();
        return ms && ms.grade ? ms.grade : null;
      }
    } catch (_e) {}
    return null;
  }

  renderVector(overlays = []) {
    if (!this.ctx || !this.canvas) return;
    this._frameTime++;
    try {
      this.ctx.save();
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.restore();
      this.ctx._opengeoViewRect = this.viewRect || { minX: 0, minY: 0, maxX: this.width, maxY: this.height, width: this.width, height: this.height };
      for (const overlay of overlays) overlay.render(this.ctx);
    } catch (e) {
      this._renderError(e);
    }
  }

  dispose() {
    if (this._fadeRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._fadeRafId);
    }
    this._fadeRafId = null;
    this._fadeRafPending = false;
    this.ctx = null;
    this.canvas = null;
  }

  _drawShimmer(ctx, x, y, w, h) {
    ctx.fillStyle = '#24262b';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#33363d';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  _drawPlaceholder(ctx, w, h) {
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1;
    const step = 40;
    for (let x = 0; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    ctx.fillStyle = '#555';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('OpenGeo', w / 2, h / 2 - 6);
    ctx.fillStyle = '#444';
    ctx.font = '10px sans-serif';
    ctx.fillText('Drag the map to start loading', w / 2, h / 2 + 14);
  }

  _renderError(e) {
    if (!this.ctx) return;
    try {
      this.ctx.fillStyle = '#e34850';
      this.ctx.font = '10px sans-serif';
      this.ctx.textAlign = 'left';
      this.ctx.fillText('Err: ' + e.message.substring(0, 40), 4, 20);
    } catch (ex) {
      /* canvas text draw fallback */
    }
  }
}
