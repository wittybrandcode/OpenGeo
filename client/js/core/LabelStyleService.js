/**
 * OpenGeo — LabelStyleService (Ring 0: 00-platform-kernel)
 *
 * Centralized state, persistence, Theme Studio pairing, JSON import/export,
 * and After Effects live composition application for all 5 independent label
 * categories (region, location, routeEndpoint, pathStop, routeHud).
 */
(function () {
  'use strict';

  const PROFILES_STORAGE_KEY = 'opengeo_label_profiles_v1';
  const SYNC_THEME_STORAGE_KEY = 'opengeo_label_sync_theme_v1';

  class LabelStyleService {
    constructor(options = {}) {
      this._catalog = options.catalog || (typeof LabelStyleCatalog !== 'undefined' ? LabelStyleCatalog : null);
      this._storage = options.storage !== undefined
        ? options.storage
        : (typeof localStorage !== 'undefined' ? localStorage : null);
      this._events = options.events !== undefined
        ? options.events
        : (typeof globalEventBus !== 'undefined' ? globalEventBus : null);
      this._paletteService = options.paletteService || null;
      this._syncWithTheme = this._loadSyncWithTheme();
      this._profiles = this._loadProfiles();
      this._listeners = new Set();
      this._paletteUnsub = null;

      if (this._paletteService && typeof this._paletteService.onChange === 'function') {
        this._paletteUnsub = this._paletteService.onChange((ev) => {
          if (!this._syncWithTheme || !ev || !ev.paletteId) return;
          if (ev.reason !== 'select') return;
          this.applyThemePairing(ev.paletteId, { reason: 'theme-pair' });
        });
      }
    }

    _loadSyncWithTheme() {
      if (!this._storage || typeof this._storage.getItem !== 'function') return true;
      try {
        const raw = this._storage.getItem(SYNC_THEME_STORAGE_KEY);
        if (raw === 'false' || raw === '0') return false;
      } catch (_e) {}
      return true;
    }

    isSyncWithTheme() {
      return this._syncWithTheme !== false;
    }

    setSyncWithTheme(enabled) {
      const next = Boolean(enabled);
      if (this._syncWithTheme === next) return next;
      this._syncWithTheme = next;
      if (this._storage && typeof this._storage.setItem === 'function') {
        try { this._storage.setItem(SYNC_THEME_STORAGE_KEY, next ? 'true' : 'false'); } catch (_e) {}
      }
      this._emitChange('all', 'sync-toggle');
      return next;
    }

    _loadProfiles() {
      if (!this._catalog) return {};
      try {
        if (this._storage && typeof this._storage.getItem === 'function') {
          const raw = this._storage.getItem(PROFILES_STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              return this._catalog.normalizeProfileSet(parsed);
            }
          }
        }
      } catch (_e) {}
      return this._catalog.getDefaultProfileSet();
    }

    _persistProfiles() {
      if (!this._storage || typeof this._storage.setItem !== 'function') return;
      try { this._storage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(this._profiles)); } catch (_e) {}
    }

    _emitChange(categoryId = 'all', reason = 'update') {
      const snapshot = this.getAllProfiles();
      const payload = { categoryId, profiles: snapshot, reason };
      this._listeners.forEach((fn) => { try { fn(payload); } catch (_e) {} });
      if (this._events && typeof this._events.emit === 'function') {
        try { this._events.emit('label:profileChanged', payload); } catch (_e) {}
      }
    }

    getAllProfiles() {
      if (!this._catalog) return JSON.parse(JSON.stringify(this._profiles || {}));
      return this._catalog.normalizeProfileSet(this._profiles);
    }

    getProfile(categoryId) {
      const key = String(categoryId || 'region');
      if (!this._catalog) return Object.assign({}, this._profiles[key] || {});
      return this._catalog.normalizeCategoryProfile(key, this._profiles[key]);
    }

    updateProfile(categoryId, patch = {}, opts = {}) {
      if (!this._catalog || !this._catalog.CATEGORY_IDS.includes(categoryId)) return null;
      const merged = Object.assign({}, this._profiles[categoryId], patch || {});
      const norm = this._catalog.normalizeCategoryProfile(categoryId, merged);
      this._profiles[categoryId] = norm;
      if (!opts.skipPersist) this._persistProfiles();
      if (!opts.silent) this._emitChange(categoryId, opts.reason || 'update');
      return Object.assign({}, norm);
    }

    resetCategory(categoryId) {
      if (!this._catalog || !this._catalog.CATEGORY_IDS.includes(categoryId)) return null;
      this._profiles[categoryId] = Object.assign({}, this._catalog.DEFAULT_PROFILES[categoryId]);
      this._persistProfiles();
      this._emitChange(categoryId, 'reset');
      return Object.assign({}, this._profiles[categoryId]);
    }

    applyThemePairing(paletteId, opts = {}) {
      if (!this._catalog) return null;
      const paired = this._catalog.getThemePairing(paletteId);
      if (!paired) return null;
      this._profiles = paired;
      if (!opts.skipPersist) this._persistProfiles();
      if (!opts.silent) this._emitChange('all', opts.reason || 'theme-pair');
      return this.getAllProfiles();
    }

    restoreForComposition(savedProfiles) {
      if (!this._catalog || !savedProfiles || typeof savedProfiles !== 'object') return null;
      this._profiles = this._catalog.normalizeProfileSet(savedProfiles);
      this._emitChange('all', 'composition-restore');
      return this.getAllProfiles();
    }

    exportJson() {
      return JSON.stringify({
        format: 1,
        kind: 'opengeo-label-profiles',
        profiles: this.getAllProfiles()
      }, null, 2);
    }

    importJson(rawJson) {
      if (!this._catalog) throw new Error('LabelStyleCatalog unavailable.');
      if (typeof rawJson === 'string' && rawJson.length > 65536) {
        throw new Error('Label profile JSON exceeds 64 KB limit.');
      }
      const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
      const src = (parsed && parsed.profiles && typeof parsed.profiles === 'object') ? parsed.profiles : parsed;
      if (!src || typeof src !== 'object') throw new Error('Invalid OpenGeo label profile JSON.');
      const hasAnyCategory = this._catalog.CATEGORY_IDS.some((id) => src[id] && typeof src[id] === 'object');
      if (!hasAnyCategory) throw new Error('Invalid OpenGeo label profile JSON: no valid categories found.');
      this._profiles = this._catalog.normalizeProfileSet(src);
      this._persistProfiles();
      this._emitChange('all', 'import');
      return this.getAllProfiles();
    }

    onChange(listener) {
      if (typeof listener !== 'function') return () => {};
      this._listeners.add(listener);
      return () => { this._listeners.delete(listener); };
    }

    _resolvePaletteColors(app) {
      const pal = this._paletteService || (app && app.colorPaletteService) || (app && app.systemContext && app.systemContext.palette);
      const t = pal && typeof pal.getTokens === 'function' ? pal.getTokens() : {};
      const cat = (pal && pal._catalog) || (typeof ColorPaletteCatalog !== 'undefined' ? ColorPaletteCatalog : null);
      const toRgba = (hex, fbHex) => (cat && typeof cat.hexToRgb01Alpha === 'function')
        ? cat.hexToRgb01Alpha(hex, 1, fbHex)
        : [1, 1, 1, 1];
      const safeContrast = (hex, fbHex) => (cat && typeof cat.resolveContrastingAccent === 'function')
        ? cat.resolveContrastingAccent(hex || fbHex, t.plateBg || '#0b0f17', t.plateText || '#ffffff')
        : (hex || fbHex);
      return {
        primary: toRgba(safeContrast(t.primary, '#10b981'), '#10b981'),
        secondary: toRgba(safeContrast(t.secondary, '#f59e0b'), '#f59e0b'),
        origin: toRgba(safeContrast(t.origin, '#10b981'), '#10b981'),
        destination: toRgba(safeContrast(t.destination, '#ef4444'), '#ef4444'),
        waypoint: toRgba(safeContrast(t.waypoint, '#38bdf8'), '#38bdf8'),
        stroke: toRgba(safeContrast(t.stroke, '#ffffff'), '#ffffff'),
        plateBg: toRgba(t.plateBg, '#0b0f17'),
        plateText: toRgba(t.plateText, '#ffffff')
      };
    }

    async applyCategoryToComposition(app, categoryId, opts = {}) {
      if (!app || !app.activeCompId || !app.aeBridge) return { updated: 0, skipped: 0, categoryId };
      if (this._catalog && !this._catalog.CATEGORY_IDS.includes(categoryId)) {
        return { updated: 0, skipped: 0, categoryId };
      }
      const profile = this.getProfile(categoryId);
      const colors = this._resolvePaletteColors(app);
      const lockedIds = [];
      if (opts.respectLocks !== false && app.featureRegistry && typeof app.featureRegistry.list === 'function') {
        const items = app.featureRegistry.list();
        for (let i = 0; i < items.length; i++) {
          if (items[i] && items[i].colorLocked === true) lockedIds.push(items[i].id);
        }
      }
      const res = await app.aeBridge.invoke('label.applyCategory', {
        compId: app.activeCompId,
        categoryId,
        profile,
        colors,
        lockedIds
      });
      if (app.systemContext && app.systemContext.comp && typeof app.systemContext.comp.scheduleMetadataSave === 'function') {
        app.systemContext.comp.scheduleMetadataSave();
      }
      return res || { updated: 0, skipped: 0, categoryId };
    }

    async applyAllToComposition(app, opts = {}) {
      if (!this._catalog) return { updated: 0, skipped: 0 };
      let totalUpdated = 0;
      let totalSkipped = 0;
      for (let i = 0; i < this._catalog.CATEGORY_IDS.length; i++) {
        const catId = this._catalog.CATEGORY_IDS[i];
        try {
          const r = await this.applyCategoryToComposition(app, catId, opts);
          totalUpdated += Number(r && r.updated) || 0;
          totalSkipped += Number(r && r.skipped) || 0;
        } catch (_e) {
          totalSkipped++;
        }
      }
      return { updated: totalUpdated, skipped: totalSkipped };
    }

    dispose() {
      if (this._paletteUnsub) {
        try { this._paletteUnsub(); } catch (_e) {}
        this._paletteUnsub = null;
      }
      this._listeners.clear();
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LabelStyleService };
  }
  if (typeof window !== 'undefined') {
    window.LabelStyleService = LabelStyleService;
  }
})();

