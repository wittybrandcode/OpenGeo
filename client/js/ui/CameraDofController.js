/**
 * OpenGeo — CameraDofController (Ring 1: 01-map-viewport)
 *
 * Manages After Effects 3D Camera Depth of Field (DOF) directly from the main
 * Geo HUD bar with a compact Fill-Only popover, 3 broadcast lens presets,
 * live debounced host updates, automatic focal-plane lock, and 2-way comp sync.
 */
(function () {
  'use strict';

  const DOF_PRESETS = Object.freeze({
    subtle: Object.freeze({ aperture: 32, blurLevel: 85, autoFocus: true, focusOffset: 0 }),
    cinema: Object.freeze({ aperture: 65, blurLevel: 115, autoFocus: true, focusOffset: 0 }),
    tiltshift: Object.freeze({ aperture: 135, blurLevel: 150, autoFocus: true, focusOffset: 0 })
  });

  function clampNum(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function hasOpenBlockingModal() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return false;
    const modals = document.querySelectorAll('.og-studio-overlay.visible, .geojson-modal-overlay.visible, #project-maps-modal.visible, #vector-style-modal.visible, #merge-vector-modal.visible, #opengeo-dialog.visible, .cm-overlay.visible');
    if (modals && modals.length > 0) return true;
    const ids = ['comp-settings-modal', 'provider-settings-modal', 'spatial-pin-modal', 'route-arc-modal', 'path-studio-modal', 'geojson-import-modal', 'og-color-palette-modal', 'og-label-studio-modal', 'opengeo-dialog'];
    for (let i = 0; i < ids.length; i++) {
      const el = document.getElementById(ids[i]);
      if (el && (el.classList.contains('visible') || (el.style && el.style.display && el.style.display !== 'none'))) {
        return true;
      }
    }
    return false;
  }

  class CameraDofController {
    constructor(app) {
      this.app = app || {};
      this.state = {
        enabled: false,
        aperture: 55,
        blurLevel: 100,
        autoFocus: true,
        focusOffset: 0,
        preset: null
      };
      this._isOpen = false;
      this._bound = false;
      this._pushTimer = null;
      this._cleanups = [];
      this._eventUnsubs = [];
      this._els = {};
    }

    _listen(target, eventName, handler, options) {
      if (!target || typeof target.addEventListener !== 'function') return;
      if (this.app.lifecycle && typeof this.app.lifecycle.listen === 'function') {
        const unsub = this.app.lifecycle.listen(target, eventName, handler, options);
        if (typeof unsub === 'function') this._cleanups.push(unsub);
        return;
      }
      target.addEventListener(eventName, handler, options);
      this._cleanups.push(() => target.removeEventListener(eventName, handler, options));
    }

    _emit(topic, payload) {
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
        globalEventBus.emit(topic, payload);
      }
    }

    bind() {
      if (this._bound || typeof document === 'undefined') return;
      this._els = {
        group: document.getElementById('dof-control-group'),
        toggleBtn: document.getElementById('dof-toggle-btn'),
        settingsBtn: document.getElementById('dof-settings-btn'),
        popover: document.getElementById('map-dof-popover'),
        popEnableBtn: document.getElementById('dof-pop-enable-btn'),
        popCloseBtn: document.getElementById('dof-pop-close-btn'),
        apertureSlider: document.getElementById('dof-aperture-slider'),
        apertureVal: document.getElementById('dof-aperture-val'),
        blurSlider: document.getElementById('dof-blur-slider'),
        blurVal: document.getElementById('dof-blur-val'),
        focusOffsetSlider: document.getElementById('dof-focus-offset-slider'),
        focusOffsetVal: document.getElementById('dof-focus-offset-val'),
        focusResetBtn: document.getElementById('dof-focus-reset-btn'),
        autoFocusChk: document.getElementById('dof-autofocus-chk'),
        pitchTip: document.getElementById('dof-pitch-tip'),
        tiltNowBtn: document.getElementById('dof-tilt-now-btn')
      };
      if (!this._els.toggleBtn && !this._els.popover) return;
      this._bound = true;

      if (this._els.toggleBtn) {
        this._listen(this._els.toggleBtn, 'click', () => {
          this.toggleEnabled();
        });
      }
      if (this._els.settingsBtn) {
        this._listen(this._els.settingsBtn, 'click', () => {
          this.setPopoverOpen(!this._isOpen);
        });
      }
      if (this._els.popEnableBtn) {
        this._listen(this._els.popEnableBtn, 'click', () => {
          this.toggleEnabled();
        });
      }
      if (this._els.popCloseBtn) {
        this._listen(this._els.popCloseBtn, 'click', () => {
          this.setPopoverOpen(false);
        });
      }

      if (this._els.popover) {
        this._listen(this._els.popover, 'click', (e) => {
          const btn = e.target && e.target.closest ? e.target.closest('button[data-dof-preset]') : null;
          if (!btn) return;
          this.applyPreset(btn.getAttribute('data-dof-preset'));
        });
      }

      if (this._els.apertureSlider) {
        this._listen(this._els.apertureSlider, 'input', () => {
          this.state.aperture = clampNum(this._els.apertureSlider.value, 0, 500, 55);
          this.state.preset = null;
          this._renderUI();
          this._schedulePush();
        });
      }
      if (this._els.blurSlider) {
        this._listen(this._els.blurSlider, 'input', () => {
          this.state.blurLevel = clampNum(this._els.blurSlider.value, 0, 300, 100);
          this.state.preset = null;
          this._renderUI();
          this._schedulePush();
        });
      }
      if (this._els.focusOffsetSlider) {
        this._listen(this._els.focusOffsetSlider, 'input', () => {
          this.state.focusOffset = clampNum(this._els.focusOffsetSlider.value, -3000, 3000, 0);
          this.state.preset = null;
          this._renderUI();
          this._schedulePush();
        });
      }
      if (this._els.focusResetBtn) {
        this._listen(this._els.focusResetBtn, 'click', () => {
          this.state.focusOffset = 0;
          this.state.preset = null;
          this._renderUI();
          this.applyToHost();
        });
      }
      if (this._els.autoFocusChk) {
        this._listen(this._els.autoFocusChk, 'change', () => {
          this.state.autoFocus = Boolean(this._els.autoFocusChk.checked);
          this._renderUI();
          this.applyToHost();
        });
      }
      if (this._els.tiltNowBtn) {
        this._listen(this._els.tiltNowBtn, 'click', () => {
          if (this.app.viewport && typeof this.app.viewport.setPitch === 'function') {
            this.app.viewport.setPitch(30);
          }
          if (this.app.locationHudController && typeof this.app.locationHudController.updatePitch === 'function') {
            this.app.locationHudController.updatePitch(30);
          }
          this._updatePitchTip();
        });
      }

      this._listen(document, 'pointerdown', (e) => {
        if (!this._isOpen || !this._els.popover) return;
        const target = e.target;
        if (this._els.popover.contains(target)) return;
        if (this._els.group && this._els.group.contains(target)) return;
        this.setPopoverOpen(false);
      });
      this._listen(document, 'keydown', (e) => {
        if (!e || e.key !== 'Escape' || !this._isOpen) return;
        if (hasOpenBlockingModal()) return;
        this.setPopoverOpen(false);
        e.preventDefault();
      });

      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.on === 'function') {
        this._eventUnsubs.push(
          globalEventBus.on('sync:compChanged', (data) => {
            if (this._pushTimer) { clearTimeout(this._pushTimer); this._pushTimer = null; }
            const compId = data && data.newId !== undefined ? data.newId : this.app.activeCompId;
            if (compId) {
              this.syncFromHost(compId);
            } else {
              this.state.enabled = false;
              this._renderUI();
            }
          })
        );
        this._eventUnsubs.push(
          globalEventBus.on('viewport:changed', () => {
            this._updatePitchTip();
          })
        );
      }

      this._renderUI();
      if (this.app.activeCompId) {
        this.syncFromHost(this.app.activeCompId);
      }
    }

    setPopoverOpen(open) {
      this._isOpen = Boolean(open);
      if (this._els.popover) {
        this._els.popover.style.display = this._isOpen ? 'flex' : 'none';
      }
      if (this._els.settingsBtn) {
        this._els.settingsBtn.classList.toggle('is-active', this._isOpen);
        this._els.settingsBtn.setAttribute('aria-expanded', this._isOpen ? 'true' : 'false');
      }
      if (this._isOpen) {
        this._updatePitchTip();
        if (this.app.activeCompId) this.syncFromHost(this.app.activeCompId);
      }
    }

    toggleEnabled() {
      const nextEnabled = !this.state.enabled;
      return this.applyToHost({ enabled: nextEnabled });
    }

    applyPreset(presetId) {
      const preset = DOF_PRESETS[presetId];
      if (!preset) return Promise.resolve(false);
      this.state.aperture = preset.aperture;
      this.state.blurLevel = preset.blurLevel;
      this.state.autoFocus = preset.autoFocus;
      this.state.focusOffset = preset.focusOffset;
      this.state.preset = presetId;
      this.state.enabled = true;
      this._renderUI();
      return this.applyToHost();
    }

    _schedulePush() {
      if (this._pushTimer) clearTimeout(this._pushTimer);
      this._pushTimer = setTimeout(() => {
        this._pushTimer = null;
        if (this.state.enabled) {
          this.applyToHost();
        }
      }, 90);
    }

    _updatePitchTip() {
      if (!this._els.pitchTip) return;
      const pitch = this.app.viewport ? Number(this.app.viewport.pitch) || 0 : 0;
      const show = this.state.enabled && pitch < 3;
      this._els.pitchTip.style.display = show ? 'flex' : 'none';
    }

    _renderUI() {
      const s = this.state;
      if (this._els.toggleBtn) {
        this._els.toggleBtn.classList.toggle('is-active', Boolean(s.enabled));
        this._els.toggleBtn.setAttribute('aria-pressed', s.enabled ? 'true' : 'false');
      }
      if (this._els.popEnableBtn) {
        this._els.popEnableBtn.classList.toggle('is-active', Boolean(s.enabled));
        this._els.popEnableBtn.setAttribute('aria-pressed', s.enabled ? 'true' : 'false');
        this._els.popEnableBtn.textContent = s.enabled ? 'ON' : 'OFF';
      }
      if (this._els.apertureSlider) {
        this._els.apertureSlider.value = String(clampNum(s.aperture, 0, 300, 55));
      }
      if (this._els.apertureVal) {
        this._els.apertureVal.textContent = `${Math.round(s.aperture)} px`;
      }
      if (this._els.blurSlider) {
        this._els.blurSlider.value = String(clampNum(s.blurLevel, 0, 250, 100));
      }
      if (this._els.blurVal) {
        this._els.blurVal.textContent = `${Math.round(s.blurLevel)}%`;
      }
      if (this._els.focusOffsetSlider) {
        this._els.focusOffsetSlider.value = String(clampNum(s.focusOffset, -800, 800, 0));
      }
      if (this._els.focusOffsetVal) {
        const rounded = Math.round(s.focusOffset);
        this._els.focusOffsetVal.textContent = `${rounded > 0 ? '+' : ''}${rounded} px`;
      }
      if (this._els.autoFocusChk) {
        this._els.autoFocusChk.checked = Boolean(s.autoFocus);
      }
      if (this._els.popover && typeof this._els.popover.querySelectorAll === 'function') {
        const presetBtns = this._els.popover.querySelectorAll('button[data-dof-preset]');
        for (let i = 0; i < presetBtns.length; i++) {
          const btn = presetBtns[i];
          btn.classList.toggle('is-active', btn.getAttribute('data-dof-preset') === s.preset);
        }
      }
      this._updatePitchTip();
    }

    _hydrateFromPayload(data) {
      if (!data || typeof data !== 'object') return;
      this.state.enabled = Boolean(data.enabled);
      if (Number.isFinite(Number(data.aperture))) {
        this.state.aperture = clampNum(data.aperture, 0, 500, 55);
      }
      if (Number.isFinite(Number(data.blurLevel))) {
        this.state.blurLevel = clampNum(data.blurLevel, 0, 300, 100);
      }
      if (typeof data.autoFocus === 'boolean') {
        this.state.autoFocus = data.autoFocus;
      }
      if (Number.isFinite(Number(data.focusOffset))) {
        this.state.focusOffset = clampNum(data.focusOffset, -3000, 3000, 0);
      }
      this.state.preset = null;
      const keys = Object.keys(DOF_PRESETS);
      for (let i = 0; i < keys.length; i++) {
        const p = DOF_PRESETS[keys[i]];
        if (Math.round(this.state.aperture) === p.aperture &&
            Math.round(this.state.blurLevel) === p.blurLevel &&
            Math.round(this.state.focusOffset) === p.focusOffset &&
            this.state.autoFocus === p.autoFocus) {
          this.state.preset = keys[i];
          break;
        }
      }
      this._renderUI();
    }

    async syncFromHost(compId) {
      const targetCompId = compId || this.app.activeCompId;
      if (!targetCompId || !this.app.aeBridge || typeof this.app.aeBridge.invoke !== 'function') {
        return null;
      }
      try {
        const res = await this.app.aeBridge.invoke('camera.getDof', { compId: targetCompId });
        if (String(this.app.activeCompId || '') !== String(targetCompId)) return null;
        if (res && res.hasComp) {
          this._hydrateFromPayload(res);
        }
        return res;
      } catch (_err) {
        return null;
      }
    }

    async applyToHost(overrides = {}) {
      const compId = this.app.activeCompId;
      if (!compId) {
        this.state.enabled = false;
        this._renderUI();
        this._emit('toast:show', {
          message: 'Create or open an OpenGeo map composition first to enable Camera DOF.',
          type: 'info'
        });
        return false;
      }
      if (!this.app.aeBridge || typeof this.app.aeBridge.invoke !== 'function') {
        return false;
      }
      const payload = {
        compId,
        enabled: overrides.enabled !== undefined ? Boolean(overrides.enabled) : Boolean(this.state.enabled),
        aperture: clampNum(overrides.aperture !== undefined ? overrides.aperture : this.state.aperture, 0, 500, 55),
        blurLevel: clampNum(overrides.blurLevel !== undefined ? overrides.blurLevel : this.state.blurLevel, 0, 300, 100),
        autoFocus: overrides.autoFocus !== undefined ? Boolean(overrides.autoFocus) : Boolean(this.state.autoFocus),
        focusOffset: clampNum(overrides.focusOffset !== undefined ? overrides.focusOffset : this.state.focusOffset, -3000, 3000, 0)
      };
      try {
        const res = await this.app.aeBridge.invoke('camera.setDof', payload);
        this._hydrateFromPayload(res || payload);
        this._emit('ui:status', {
          message: this.state.enabled
            ? `Camera Depth of Field ON — Aperture ${Math.round(this.state.aperture)}px · Blur ${Math.round(this.state.blurLevel)}%`
            : 'Camera Depth of Field OFF',
          isError: false
        });
        return true;
      } catch (err) {
        this._emit('toast:show', {
          message: `Failed to update Camera DOF: ${err && err.message ? err.message : 'Unknown error'}`,
          type: 'error'
        });
        return false;
      }
    }

    dispose() {
      if (this._pushTimer) {
        clearTimeout(this._pushTimer);
        this._pushTimer = null;
      }
      while (this._eventUnsubs.length) {
        try { this._eventUnsubs.pop()(); } catch (_e) {}
      }
      while (this._cleanups.length) {
        try { this._cleanups.pop()(); } catch (_e) {}
      }
      this._bound = false;
      this._els = {};
    }
  }

  CameraDofController.PRESETS = DOF_PRESETS;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CameraDofController;
  }
  if (typeof window !== 'undefined') {
    window.CameraDofController = CameraDofController;
  }
})();

