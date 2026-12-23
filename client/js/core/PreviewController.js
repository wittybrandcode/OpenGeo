/** Owns raster/vector preview mode and frame-coalesced rendering. */
class PreviewController {
  constructor(app, initialMode) {
    this.app = app;
    this.mode = initialMode === 'raster' ? 'raster' : 'vector';
    this._renderFrameId = null;
    this._pendingRenderTiles = null;
  }

  _updateZoomHint() {
    if (typeof document === 'undefined' || !document.getElementById) return;
    const hint = document.getElementById('map-vector-zoom-hint');
    if (!hint) return;
    const zoom = this.app && this.app.viewport ? Number(this.app.viewport.zoom) : 0;
    const show = this.mode === 'vector' && Number.isFinite(zoom) && zoom >= 9;
    hint.style.display = show ? 'flex' : 'none';
  }

  triggerTileUpdate() {
    this._updateZoomHint();
    if (this.mode === 'vector') {
      this.scheduleRender();
      return;
    }
    this.app.tileManager.update(this.app.viewport, this.app.getTileUrls.bind(this.app));
  }

  render(tiles) {
    this._updateZoomHint();
    if (this.mode === 'vector') {
      const overlays = [this.app.vectorPreviewLayer, this.app.geoJSONLayer, this.app.featureOverlayLayer, this.app.countryHighlightLayer, this.app.markerLayer].filter(Boolean);
      this.app.mapRenderer.renderVector(overlays);
      return;
    }
    const overlays = [this.app.geoJSONLayer, this.app.featureOverlayLayer, this.app.countryHighlightLayer, this.app.markerLayer].filter(Boolean);
    this.app.mapRenderer.render(tiles || this.app.tileManager.getTilesForRender(), overlays);
  }

  scheduleRender(tiles) {
    if (tiles) this._pendingRenderTiles = tiles;
    if (this._renderFrameId !== null) return;
    const flush = () => {
      this._renderFrameId = null;
      const pendingTiles = this._pendingRenderTiles;
      this._pendingRenderTiles = null;
      this.render(pendingTiles);
    };
    this._renderFrameId = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(flush)
      : setTimeout(flush, 16);
  }

  setMode(mode, options = {}) {
    const nextMode = mode === 'vector' ? 'vector' : 'raster';
    if (nextMode === 'vector' && (!this.app.vectorPreviewLayer || !this.app.vectorPreviewLayer.load())) {
      if (this.mode === 'vector') {
        this.mode = 'raster';
        this.app.previewMode = 'raster';
        try { localStorage.setItem('opengeo_preview_mode', 'raster'); } catch (_e) {}
      }
      const fallbackButton = typeof document !== 'undefined' && document.getElementById ? document.getElementById('preview-mode-btn') : null;
      if (fallbackButton) {
        fallbackButton.classList.toggle('active', false);
        fallbackButton.setAttribute('aria-pressed', 'false');
        fallbackButton.title = 'Switch to offline vector preview';
      }
      if (!options.silent) globalEventBus.emit('toast:show', { message: 'Offline vector boundaries are unavailable.', type: 'error' });
      return false;
    }
    this.mode = nextMode;
    this.app.previewMode = nextMode;
    try { localStorage.setItem('opengeo_preview_mode', nextMode); } catch (_e) {}
    const button = typeof document !== 'undefined' && document.getElementById ? document.getElementById('preview-mode-btn') : null;
    if (button) {
      const vector = nextMode === 'vector';
      button.classList.toggle('active', vector);
      button.setAttribute('aria-pressed', vector ? 'true' : 'false');
      button.title = vector ? 'Switch to satellite tile preview' : 'Switch to offline vector preview';
    }
    if (nextMode === 'vector' && this.app.tileManager) {
      if (typeof this.app.tileManager.cancelPendingTiles === 'function') {
        this.app.tileManager.cancelPendingTiles();
      } else if (this.app.tileManager.downloader) {
        this.app.tileManager.downloader.cancelAll();
      }
    }
    this.triggerTileUpdate();
    this._updateZoomHint();
    if (!options.silent) globalEventBus.emit('ui:status', {
      message: nextMode === 'vector' ? 'Offline Vector Atlas — 0 tile quota used.' : 'Satellite Preview enabled.',
      isError: false
    });
    return true;
  }

  dispose() {
    if (this._renderFrameId !== null) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._renderFrameId);
      else clearTimeout(this._renderFrameId);
    }
    this._renderFrameId = null;
    this._pendingRenderTiles = null;
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = PreviewController;

if (typeof window !== 'undefined') window.PreviewController = PreviewController;
