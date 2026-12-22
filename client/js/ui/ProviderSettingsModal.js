/**
 * OpenGeo — ProviderSettingsModal (Ring 2: 12-settings-providers)
 * Manages Tile Provider API keys, custom tile URLs, outline toggles, and disk cache settings.
 */
(function () {
  'use strict';

  class ProviderSettingsModal {
    constructor(app, listenFn) {
      this.app = app || {};
      this._bound = false;
      this._cleanups = [];
      this._externalListen = typeof listenFn === 'function' ? listenFn : null;
      this._listen = (target, eventName, cb, opts) => {
        if (!target || typeof target.addEventListener !== 'function') return;
        if (this._externalListen) {
          const unsub = this._externalListen(target, eventName, cb, opts);
          if (typeof unsub === 'function') this._cleanups.push(unsub);
          return;
        }
        target.addEventListener(eventName, cb, opts);
        this._cleanups.push(() => target.removeEventListener(eventName, cb, opts));
      };
    }

    renderKeyFields(container) {
      if (!container || !this.app.providerManager) return;
      while (container.firstChild) container.removeChild(container.firstChild);
      const schema = this.app.providerManager.getProviderSchema();
      for (const provider of schema) {
        if (!provider.requiresKey) continue;
        const group = document.createElement('div');
        group.className = 'settings-group provider-key-group';
        group.style.cssText = 'margin-bottom:12px;padding-bottom:12px;border-bottom:1px solid var(--border-color);';
        const label = document.createElement('label');
        label.className = 'settings-label';
        label.style.marginBottom = '4px';
        label.textContent = provider.name + ' (API Key)';
        const input = document.createElement('input');
        input.type = 'password';
        input.className = 'search-input';
        input.id = 'provider-key-' + provider.id;
        input.autocomplete = 'off';
        input.placeholder = 'Enter ' + provider.name + ' key...';
        input.style.cssText = 'width:100%;padding:4px 8px;';
        group.appendChild(label);
        group.appendChild(input);
        container.appendChild(group);
      }
    }

    readKeys() {
      const keys = {};
      if (!this.app.providerManager) return keys;
      for (const id of this.app.providerManager.getKeyProviderIds()) {
        const input = document.getElementById('provider-key-' + id);
        keys[id] = input ? input.value : '';
      }
      return keys;
    }

    fillKeys(settings) {
      if (!this.app.providerManager) return;
      for (const id of this.app.providerManager.getKeyProviderIds()) {
        const input = document.getElementById('provider-key-' + id);
        if (input) input.value = (settings && settings.keys && settings.keys[id]) || '';
      }
    }

    bind() {
      if (this._bound) return;
      const app = this.app;
      const manager = app.providerManager;
      const modal = document.getElementById('provider-settings-modal');
      const fields = document.getElementById('provider-key-fields');
      const customUrl = document.getElementById('provider-custom-url');
      const studioToggle = document.getElementById('setting-studio-outlines-toggle');
      const ultraToggle = document.getElementById('setting-ultra-osm-outlines-toggle');
      const cacheUsageEl = document.getElementById('disk-cache-usage');
      const cacheLimitInput = document.getElementById('disk-cache-limit-mb');
      const clearCacheBtn = document.getElementById('clear-tile-cache-btn');
      this.renderKeyFields(fields);
      if (!modal || !manager) return;
      this._bound = true;

      const refreshCacheUsage = () => {
        if (!cacheUsageEl) return;
        try {
          if (typeof OpenGeo !== 'undefined' && OpenGeo.Engine && typeof OpenGeo.Engine.getDiskCacheStats === 'function') {
            const stats = OpenGeo.Engine.getDiskCacheStats(OpenGeo.Engine.getDefaultCacheDir());
            const mb = ((stats.bytes || 0) / (1024 * 1024)).toFixed(1);
            cacheUsageEl.textContent = mb + ' MB (' + (stats.files || 0) + ' cached tiles)';
            return;
          }
        } catch (_statsErr) {}
        cacheUsageEl.textContent = 'Unavailable in this environment';
      };

      const close = () => { modal.style.display = 'none'; };
      this._listen(document.getElementById('provider-settings-btn'), 'click', () => {
        const settings = manager.getSettings();
        this.fillKeys(settings);
        if (customUrl) customUrl.value = settings.customUrl || '';
        if (cacheLimitInput) {
          let savedMb = 512;
          try {
            if (typeof localStorage !== 'undefined') {
              const rawMb = Number(localStorage.getItem('opengeo_tile_cache_limit_mb'));
              if (isFinite(rawMb) && rawMb >= 64) savedMb = Math.round(rawMb);
            }
          } catch (_limitErr) {}
          cacheLimitInput.value = String(savedMb);
        }
        refreshCacheUsage();
        if (studioToggle) {
          let isStudioEnabled = true;
          try {
            if (typeof localStorage !== 'undefined') {
              const saved = localStorage.getItem('opengeo_studio_outlines_enabled');
              if (saved !== null) isStudioEnabled = saved === 'true';
            }
          } catch (_e) {}
          if (typeof OpenGeoConfig !== 'undefined' && OpenGeoConfig.features && typeof OpenGeoConfig.features.studioCountryOutlinesEnabled === 'boolean') {
            isStudioEnabled = OpenGeoConfig.features.studioCountryOutlinesEnabled;
          }
          studioToggle.checked = isStudioEnabled;
        }
        if (ultraToggle) {
          let isUltraEnabled = true;
          try {
            if (typeof localStorage !== 'undefined') {
              const saved = localStorage.getItem('opengeo_ultra_osm_outlines_enabled');
              if (saved !== null) isUltraEnabled = saved === 'true';
            }
          } catch (_e) {}
          if (typeof OpenGeoConfig !== 'undefined' && OpenGeoConfig.features && typeof OpenGeoConfig.features.ultraOsmCountryOutlinesEnabled === 'boolean') {
            isUltraEnabled = OpenGeoConfig.features.ultraOsmCountryOutlinesEnabled;
          }
          ultraToggle.checked = isUltraEnabled;
        }
        modal.style.display = 'flex';
        if (typeof lucide !== 'undefined') {
          lucide.createIcons({ root: modal });
        }
      });

      this._listen(clearCacheBtn, 'click', () => {
        let clearedTiles = 0;
        let clearedBytes = 0;
        try {
          if (typeof OpenGeo !== 'undefined' && OpenGeo.Engine && typeof OpenGeo.Engine.clearDiskCache === 'function') {
            const res = OpenGeo.Engine.clearDiskCache(OpenGeo.Engine.getDefaultCacheDir());
            clearedTiles = res.files || 0;
            clearedBytes = res.bytes || 0;
          }
        } catch (_clearTileErr) {}
        try {
          if (app.osmBoundaryService && typeof app.osmBoundaryService.clearCache === 'function') {
            app.osmBoundaryService.clearCache();
          }
        } catch (_clearOsmErr) {}
        try {
          if (app.tileManager && typeof app.tileManager.clearCache === 'function') {
            app.tileManager.clearCache();
          }
        } catch (_clearMemErr) {}
        refreshCacheUsage();
        if (typeof globalEventBus !== 'undefined') {
          const mb = (clearedBytes / (1024 * 1024)).toFixed(1);
          globalEventBus.emit('toast:show', {
            message: 'Cleared ' + clearedTiles + ' cached tiles (' + mb + ' MB)',
            type: 'info'
          });
        }
      });

      this._listen(document.getElementById('provider-settings-close'), 'click', close);
      this._listen(document.getElementById('provider-settings-cancel'), 'click', close);
      this._listen(document.getElementById('provider-settings-save'), 'click', () => {
        const result = manager.saveSettings({
          keys: this.readKeys(),
          customUrl: customUrl ? customUrl.value : ''
        });
        if (!result.ok) {
          if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
            globalEventBus.emit('toast:show', { message: result.message, type: 'error' });
          }
          return;
        }
        if (cacheLimitInput) {
          const parsedMb = Math.max(64, Math.min(8192, Math.round(Number(cacheLimitInput.value) || 512)));
          cacheLimitInput.value = String(parsedMb);
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem('opengeo_tile_cache_limit_mb', String(parsedMb));
            }
          } catch (_limitSaveErr) {}
        }
        if (studioToggle) {
          const isEnabled = !!studioToggle.checked;
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem('opengeo_studio_outlines_enabled', isEnabled ? 'true' : 'false');
            }
          } catch (_err) {}
          if (typeof OpenGeoConfig !== 'undefined' && OpenGeoConfig.features) {
            OpenGeoConfig.features.studioCountryOutlinesEnabled = isEnabled;
          }
        }
        if (ultraToggle) {
          const isEnabled = !!ultraToggle.checked;
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem('opengeo_ultra_osm_outlines_enabled', isEnabled ? 'true' : 'false');
            }
          } catch (_err) {}
          if (typeof OpenGeoConfig !== 'undefined' && OpenGeoConfig.features) {
            OpenGeoConfig.features.ultraOsmCountryOutlinesEnabled = isEnabled;
          }
        }
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', {
            message: 'Settings saved successfully',
            type: 'info'
          });
        }
        close();
      });
    }

    dispose() {
      while (this._cleanups.length) {
        try { this._cleanups.pop()(); } catch (_e) {}
      }
      this._bound = false;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ProviderSettingsModal };
  }
  if (typeof window !== 'undefined') {
    window.ProviderSettingsModal = ProviderSettingsModal;
  }
})();

