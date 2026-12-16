/**
 * OpenGeo — SpatialPinModal (Ring 2: 08-spatial-pins)
 * Manages the 3D Spatial Pin creation dialog, color pills, and AE host creation.
 */
(function () {
  'use strict';

  class SpatialPinModal {
    constructor(app, listenFn) {
      this.app = app || {};
      this._selectedPinColor = '#1473e6';
      this._listen = typeof listenFn === 'function'
        ? listenFn
        : (target, eventName, cb, opts) => {
            if (target && typeof target.addEventListener === 'function') {
              target.addEventListener(eventName, cb, opts);
            }
          };
    }

    bind() {
      const modal = document.getElementById('spatial-pin-modal');
      if (!modal) return;
      const closeBtn = document.getElementById('pin-modal-close');
      const cancelBtn = document.getElementById('pin-modal-cancel');
      const createBtn = document.getElementById('pin-modal-create');
      const palette = document.getElementById('pin-color-palette');

      const hide = () => {
        modal.style.display = 'none';
        modal.classList.remove('visible');
      };

      if (closeBtn) this._listen(closeBtn, 'click', hide);
      if (cancelBtn) this._listen(cancelBtn, 'click', hide);

      if (palette) {
        this._listen(palette, 'click', (e) => {
          const pill = e.target.closest('.pin-color-pill');
          if (!pill) return;
          palette.querySelectorAll('.pin-color-pill').forEach(p => p.classList.remove('active'));
          pill.classList.add('active');
          this._selectedPinColor = pill.getAttribute('data-color') || '#1473e6';
        });
      }

      if (createBtn) {
        this._listen(createBtn, 'click', async () => {
          const app = this.app;
          if (!app.activeCompId) {
            globalEventBus.emit('toast:show', { message: 'No active comp! Create one first.', type: 'error' });
            hide();
            return;
          }
          const nameInput = document.getElementById('pin-name-input');
          const name = (nameInput && nameInput.value.trim()) || 'Spatial Pin';
          const optGraphic = document.getElementById('pin-opt-graphic');
          const optLabel = document.getElementById('pin-opt-label');
          const optSelected = document.getElementById('pin-opt-selected');
          const optOrient = document.getElementById('pin-opt-orient');
          const altInput = document.getElementById('pin-altitude-input');
          const scaleRadio = document.querySelector('input[name="pin-scale-mode"]:checked');
          const pinSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pin';
          const pinFeatureId = `pin-${pinSlug}-${Date.now().toString(36)}`;
          const pinAltitude = altInput ? (Number(altInput.value) || 0) : 0;

          const options = {
            featureId: pinFeatureId,
            attachGraphic: optGraphic ? optGraphic.checked : true,
            attachLabel: optLabel ? optLabel.checked : true,
            attachSelected: optSelected ? optSelected.checked : false,
            autoOrient: optOrient ? optOrient.checked : false,
            maintainScreenSize: scaleRadio ? scaleRadio.value === 'maintain' : true,
            altitude: pinAltitude,
            color: this._selectedPinColor || '#1473e6'
          };

          hide();
          try {
            const pinLat = app.mapState.latitude;
            const pinLng = app.mapState.longitude;
            const pinLayerId = await app.spatialPin.addPin(app.activeCompId, pinLat, pinLng, name, options);
            if (app.featureManager && typeof app.featureManager.registerPin === 'function') {
              app.featureManager.registerPin({
                featureId: pinFeatureId,
                name,
                lat: pinLat,
                lng: pinLng,
                color: options.color,
                altitude: pinAltitude,
                pinLayerId,
                hostPresent: true
              });
            }
            globalEventBus.emit('toast:show', { message: `Spatial Pin "${name}" created in AE!`, type: 'success' });
          } catch (error) {
            globalEventBus.emit('toast:show', { message: 'Failed to add Spatial Pin: ' + error.message, type: 'error' });
          }
        });
      }
    }

    async open() {
      const app = this.app;
      if (!app.activeCompId) {
        globalEventBus.emit('toast:show', { message: 'No active comp! Create one first.', type: 'error' });
        return;
      }

      const modal = document.getElementById('spatial-pin-modal');
      if (modal) {
        const nameInput = document.getElementById('pin-name-input');
        if (nameInput) nameInput.value = 'Spatial Pin';
        const coordsBadge = document.getElementById('pin-coords-badge');
        if (coordsBadge && app.mapState) {
          const lat = typeof app.mapState.latitude === 'number' ? app.mapState.latitude.toFixed(4) : '0.0000';
          const lng = typeof app.mapState.longitude === 'number' ? app.mapState.longitude.toFixed(4) : '0.0000';
          coordsBadge.textContent = `${lat}°, ${lng}°`;
        }
        modal.style.display = 'block';
        modal.classList.add('visible');
        if (window.lucide && typeof window.lucide.createIcons === 'function') {
          window.lucide.createIcons({ root: modal });
        }
        if (nameInput && typeof nameInput.focus === 'function') {
          setTimeout(() => { nameInput.focus(); nameInput.select(); }, 50);
        }
        return;
      }

      const requestedName = await app.dialog.prompt({
        title: 'Create spatial pin',
        message: 'Name the Null/label that will be created at the current map position.',
        defaultValue: 'Spatial Pin', confirmLabel: 'Create Pin', cancelLabel: 'Cancel'
      });
      if (requestedName === null) return;
      const name = String(requestedName).trim() || 'Spatial Pin';
      try {
        const featureId = `pin-quick-${Date.now().toString(36)}`;
        const pinLayerId = await app.spatialPin.addPin(app.activeCompId, app.mapState.latitude, app.mapState.longitude, name, { featureId });
        if (app.featureManager && typeof app.featureManager.registerPin === 'function') {
          app.featureManager.registerPin({
            featureId,
            name,
            lat: app.mapState.latitude,
            lng: app.mapState.longitude,
            color: '#1473e6',
            altitude: 0,
            pinLayerId,
            hostPresent: true
          });
        }
        globalEventBus.emit('toast:show', { message: `Spatial Pin "${name}" created in AE!`, type: 'success' });
      } catch (error) {
        globalEventBus.emit('toast:show', { message: 'Failed to add Spatial Pin: ' + error.message, type: 'error' });
      }
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SpatialPinModal };
  }
  if (typeof window !== 'undefined') {
    window.SpatialPinModal = SpatialPinModal;
  }
})();

