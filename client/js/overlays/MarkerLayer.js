class MarkerLayer {
  constructor(viewport) {
    this.viewport = viewport;
    this.markers = [];
    
    if (typeof globalEventBus !== 'undefined') {
      this._unsubscribeAdd = globalEventBus.on('marker:add', (data) => this.addMarker(data.lat, data.lng, data.label));
      this._unsubscribeClear = globalEventBus.on('marker:clear', () => this.clearMarkers());
    }
  }

  addMarker(lat, lng, label = '') {
    this.markers.push({ lat, lng, label });
    if (typeof globalEventBus !== 'undefined') {
      globalEventBus.emit('overlay:changed');
    }
  }

  removeMarker(index) {
    if (index >= 0 && index < this.markers.length) {
      this.markers.splice(index, 1);
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('overlay:changed');
      }
    }
  }

  clearMarkers() {
    this.markers = [];
    if (typeof globalEventBus !== 'undefined') {
      globalEventBus.emit('overlay:changed');
    }
  }

  getMarkers() {
    return this.markers.slice();
  }

  dispose() {
    if (this._unsubscribeAdd) this._unsubscribeAdd();
    if (this._unsubscribeClear) this._unsubscribeClear();
    this._unsubscribeAdd = null;
    this._unsubscribeClear = null;
  }

  render(ctx) {
    if (!this.viewport || !ctx) return;
    ctx.save();
    try {
      const rawBearing = Number(this.viewport && this.viewport.bearing) || 0;
      const bNorm = ((rawBearing % 360) + 360) % 360;
      const needsCounterRotate = Math.min(bNorm, 360 - bNorm) > 0.05 && typeof ctx.translate === 'function' && typeof ctx.rotate === 'function';
      const counterRotateRad = (rawBearing * Math.PI) / 180;

      for (let i = 0; i < this.markers.length; i++) {
        const m = this.markers[i];
        const px = this.viewport.latLngToScreen(m.lat, m.lng);
        
        // Overscan-aware culling
        const vr = ctx._opengeoViewRect || { minX: 0, minY: 0, maxX: this.viewport.width, maxY: this.viewport.height };
        if (px.x < vr.minX - 20 || px.x > vr.maxX + 20 ||
            px.y < vr.minY - 20 || px.y > vr.maxY + 20) continue;

        ctx.save();
        if (needsCounterRotate) {
          ctx.translate(px.x, px.y);
          ctx.rotate(counterRotateRad);
        }
        const mx = needsCounterRotate ? 0 : px.x;
        const my = needsCounterRotate ? 0 : px.y;
            
        ctx.beginPath();
        ctx.arc(mx, my - 6, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#e34850';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        
        if (m.label) {
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(mx - 30, my + 4, 60, 14);
          ctx.fillStyle = '#fff';
          ctx.font = '9px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(m.label.substring(0, 12), mx, my + 15);
        }
        ctx.restore();
      }
    } finally {
      ctx.restore();
    }
  }
}
