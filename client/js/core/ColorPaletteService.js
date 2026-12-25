/**
 * OpenGeo — ColorPaletteService (Ring 0: 00-platform-kernel)
 *
 * Single source of truth for the active cartographic color palette, custom user
 * brand palettes, JSON import/export, and composition-scoped palette restoration.
 */
(function () {
  'use strict';

  const CUSTOM_STORAGE_KEY = 'opengeo_color_palettes_v1';
  const ACTIVE_STORAGE_KEY = 'opengeo_active_palette_v1';
  const FAVORITES_STORAGE_KEY = 'opengeo_palette_favorites_v1';
  const STRICT_STORAGE_KEY = 'opengeo_palette_strict_v1';
  const MAX_CUSTOM_PALETTES = 32;

  class ColorPaletteService {
    constructor(options = {}) {
      this._catalog = options.catalog || (typeof ColorPaletteCatalog !== 'undefined' ? ColorPaletteCatalog : null);
      this._storage = options.storage !== undefined
        ? options.storage
        : (typeof localStorage !== 'undefined' ? localStorage : null);
      this._events = options.events !== undefined
        ? options.events
        : (typeof globalEventBus !== 'undefined' ? globalEventBus : null);
      this._builtIns = this._catalog ? this._catalog.getBuiltInPalettes() : [];
      this._customs = this._loadCustomPalettes();
      this._favorites = this._loadFavorites();
      this._strictEnforcement = this._loadStrictEnforcement();
      this._activeId = this._loadActiveId();
      this._listeners = new Set();
    }

    _loadFavorites() {
      const set = new Set();
      if (!this._storage || typeof this._storage.getItem !== 'function') return set;
      try {
        const raw = this._storage.getItem(FAVORITES_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          for (let i = 0; i < parsed.length; i++) {
            if (typeof parsed[i] === 'string' && parsed[i]) set.add(parsed[i]);
          }
        }
      } catch (_e) {}
      return set;
    }

    _persistFavorites() {
      if (!this._storage || typeof this._storage.setItem !== 'function') return;
      try { this._storage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(this._favorites))); } catch (_e) {}
    }

    _loadStrictEnforcement() {
      if (!this._storage || typeof this._storage.getItem !== 'function') return true;
      try {
        const raw = this._storage.getItem(STRICT_STORAGE_KEY);
        if (raw === 'false' || raw === '0') return false;
      } catch (_e) {}
      return true;
    }

    isStrictEnforcement() {
      return this._strictEnforcement !== false;
    }

    setStrictEnforcement(enabled) {
      const next = Boolean(enabled);
      if (this._strictEnforcement === next) return next;
      this._strictEnforcement = next;
      if (this._storage && typeof this._storage.setItem === 'function') {
        try { this._storage.setItem(STRICT_STORAGE_KEY, next ? 'true' : 'false'); } catch (_e) {}
      }
      this._emitChange('strict-toggle');
      return next;
    }

    isFavorite(id) {
      return this._favorites.has(String(id || ''));
    }

    getFavorites() {
      return Array.from(this._favorites);
    }

    toggleFavorite(id) {
      const key = String(id || '');
      if (!key || !this._findRaw(key)) return false;
      if (this._favorites.has(key)) this._favorites.delete(key);
      else this._favorites.add(key);
      this._persistFavorites();
      this._emitChange('favorite');
      return this._favorites.has(key);
    }

    _loadCustomPalettes() {
      const out = [];
      if (!this._storage || !this._catalog || typeof this._storage.getItem !== 'function') return out;
      try {
        const raw = this._storage.getItem(CUSTOM_STORAGE_KEY);
        if (!raw) return out;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return out;
        const seen = new Set(this._builtIns.map((p) => p.id));
        for (let i = 0; i < parsed.length && out.length < MAX_CUSTOM_PALETTES; i++) {
          const norm = this._catalog.normalizePalette(parsed[i], { builtIn: false });
          if (norm && !seen.has(norm.id)) {
            seen.add(norm.id);
            out.push(norm);
          }
        }
      } catch (_e) {}
      return out;
    }

    _persistCustomPalettes() {
      if (!this._storage || typeof this._storage.setItem !== 'function') return;
      try {
        this._storage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(this._customs));
      } catch (_e) {}
    }

    _loadActiveId() {
      const fallback = (this._catalog && this._catalog.DEFAULT_PALETTE_ID) || 'broadcast-news';
      try {
        if (this._storage && typeof this._storage.getItem === 'function') {
          const saved = this._storage.getItem(ACTIVE_STORAGE_KEY);
          if (saved && this._findRaw(saved)) return saved;
        }
      } catch (_e) {}
      return fallback;
    }

    _persistActiveId() {
      if (!this._storage || typeof this._storage.setItem !== 'function') return;
      try {
        this._storage.setItem(ACTIVE_STORAGE_KEY, this._activeId);
      } catch (_e) {}
    }

    _findRaw(id) {
      const key = String(id || '');
      if (this._compScopedOverride && this._compScopedOverride.id === key) return this._compScopedOverride;
      return this._builtIns.find((p) => p.id === key) || this._customs.find((p) => p.id === key) || null;
    }

    _clone(p) {
      if (!p) return null;
      return this._catalog ? this._catalog.clonePalette(p) : JSON.parse(JSON.stringify(p));
    }

    _emitChange(reason = 'change') {
      const active = this.getActive();
      const payload = { paletteId: active ? active.id : null, palette: active, reason };
      this._listeners.forEach((fn) => {
        try { fn(payload); } catch (_e) {}
      });
      if (this._events && typeof this._events.emit === 'function') {
        try { this._events.emit('palette:changed', payload); } catch (_e) {}
      }
    }

    list() {
      return this._builtIns.concat(this._customs).map((p) => this._clone(p));
    }

    get(id) {
      return this._clone(this._findRaw(id));
    }

    getActive() {
      const hit = this._compScopedOverride || this._findRaw(this._activeId) || this._builtIns[0] || null;
      return this._clone(hit);
    }

    getActiveId() {
      const active = this.getActive();
      return active ? active.id : 'broadcast-news';
    }

    getTokens() {
      const active = this.getActive();
      if (active && active.tokens) return Object.assign({}, active.tokens);
      return this._catalog ? Object.assign({}, this._catalog.DEFAULT_TOKENS) : {};
    }

    getCategorical() {
      const active = this.getActive();
      if (active && Array.isArray(active.categorical) && active.categorical.length) {
        return active.categorical.slice();
      }
      return this._catalog ? this._catalog.DEFAULT_CATEGORICAL.slice() : ['#10b981'];
    }

    getSwatches() {
      return this.getCategorical();
    }

    getStyleDna() {
      const active = this.getActive();
      if (active && active.styleDna) return Object.assign({}, active.styleDna);
      return this._catalog && this._catalog.DEFAULT_STYLE_DNA
        ? Object.assign({}, this._catalog.DEFAULT_STYLE_DNA)
        : { regionFillOpacity: 65, regionStrokeWidth: 2.5, routeStrokeWidth: 4.5, labelStyle: 'pill', labelCornerRadius: 12, labelBgOpacity: 88, glowEnabled: true, casingEnabled: false };
    }

    getMapStyle() {
      const active = this.getActive();
      if (active && active.mapStyle) {
        return {
          tileSource: active.mapStyle.tileSource,
          grade: Object.assign({}, active.mapStyle.grade)
        };
      }
      return this._catalog && this._catalog.DEFAULT_MAP_STYLE
        ? { tileSource: this._catalog.DEFAULT_MAP_STYLE.tileSource, grade: Object.assign({}, this._catalog.DEFAULT_MAP_STYLE.grade) }
        : { tileSource: 'esri', grade: { enabled: false, saturation: 0, brightness: 0, tintColor: '#0b192c', tintAmount: 0 } };
    }

    getChoropleth() {
      const active = this.getActive();
      if (active && active.choropleth && Array.isArray(active.choropleth.stops)) {
        return { stops: active.choropleth.stops.slice(), noData: active.choropleth.noData || '#4b5563' };
      }
      return this._catalog
        ? { stops: this._catalog.DEFAULT_CHOROPLETH.stops.slice(), noData: this._catalog.DEFAULT_CHOROPLETH.noData }
        : { stops: ['#ecfdf5', '#6ee7b7', '#10b981', '#047857', '#064e3b'], noData: '#4b5563' };
    }

    setActive(id, opts = {}) {
      const hit = this._findRaw(id);
      if (!hit) return null;
      const hadOverride = Boolean(this._compScopedOverride && this._compScopedOverride !== hit);
      if (hit !== this._compScopedOverride) this._compScopedOverride = null;
      const changed = this._activeId !== hit.id || hadOverride;
      this._activeId = hit.id;
      if (!opts.skipPersist) this._persistActiveId();
      if (changed || opts.forceEmit) this._emitChange(opts.reason || 'select');
      return this._clone(hit);
    }

    isEphemeralDraft() {
      return Boolean(this._compScopedOverride);
    }

    setEphemeralDraft(rawPalette, opts = {}) {
      if (!this._catalog || !rawPalette) return null;
      const norm = this._catalog.normalizePalette(rawPalette, { builtIn: false });
      if (!norm) return null;
      this._compScopedOverride = norm;
      this._activeId = norm.id;
      this._emitChange(opts.reason || 'draft');
      return this._clone(norm);
    }

    saveCustom(rawPalette, opts = {}) {
      if (!this._catalog) return null;
      const norm = this._catalog.normalizePalette(rawPalette, { builtIn: false });
      if (!norm) return null;
      this._compScopedOverride = null;

      // Never overwrite a built-in palette ID; fork into custom-* namespace if colliding
      if (this._builtIns.some((p) => p.id === norm.id)) {
        this._idSeq = (this._idSeq || 0) + 1;
        norm.id = this._catalog.sanitizeId(`custom-${norm.id}-${Date.now().toString(36)}-${this._idSeq}`);
      }
      const existingIdx = this._customs.findIndex((p) => p.id === norm.id);
      if (existingIdx >= 0) {
        this._customs[existingIdx] = norm;
      } else {
        if (this._customs.length >= MAX_CUSTOM_PALETTES) {
          throw new Error(`Maximum of ${MAX_CUSTOM_PALETTES} custom palettes reached.`);
        }
        this._customs.push(norm);
      }
      this._persistCustomPalettes();
      if (opts.activate !== false) {
        this._activeId = norm.id;
        this._persistActiveId();
      }
      this._emitChange(opts.reason || (existingIdx >= 0 ? 'update' : 'create'));
      return this._clone(norm);
    }

    duplicate(id, newName) {
      const src = this._findRaw(id) || this._findRaw(this._activeId) || this._builtIns[0];
      if (!src || !this._catalog) return null;
      const copy = this._clone(src);
      copy.builtIn = false;
      copy.category = 'custom';
      copy.name = String(newName || `${src.name} Copy`).slice(0, 48);
      this._idSeq = (this._idSeq || 0) + 1;
      copy.id = this._catalog.sanitizeId(`custom-${copy.name}-${Date.now().toString(36)}-${this._idSeq}`);
      return this.saveCustom(copy, { activate: true });
    }

    deleteCustom(id) {
      const idx = this._customs.findIndex((p) => p.id === String(id || ''));
      if (idx < 0) return false;
      const removed = this._customs.splice(idx, 1)[0];
      this._persistCustomPalettes();
      if (this._favorites && this._favorites.delete(removed.id)) {
        this._persistFavorites();
      }
      if (this._activeId === removed.id) {
        this._activeId = (this._catalog && this._catalog.DEFAULT_PALETTE_ID) || 'broadcast-news';
        this._persistActiveId();
      }
      this._emitChange('delete');
      return true;
    }

    exportJson(id) {
      const target = this.get(id || this._activeId) || this.getActive();
      if (!target) return null;
      const out = Object.assign({}, target, { builtIn: false });
      return JSON.stringify(out, null, 2);
    }

    exportBundleJson() {
      const all = this._customs.length ? this._customs : this.list();
      return JSON.stringify({
        format: 2,
        bundle: true,
        palettes: all.map((p) => Object.assign({}, this._clone(p), { builtIn: false }))
      }, null, 2);
    }

    importJson(rawJson, opts = {}) {
      if (!this._catalog) throw new Error('ColorPaletteCatalog unavailable.');
      if (typeof rawJson === 'string' && rawJson.length > 262144) {
        throw new Error('Palette JSON file exceeds 256 KB limit.');
      }
      const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
      if (parsed && parsed.bundle === true && Array.isArray(parsed.palettes) && parsed.palettes.length) {
        let last = null;
        for (let i = 0; i < parsed.palettes.length; i++) {
          const item = parsed.palettes[i];
          if (!item || !item.tokens) continue;
          last = this.importJson(item, { activate: i === parsed.palettes.length - 1 && opts.activate !== false });
        }
        if (!last) throw new Error('Invalid OpenGeo palette bundle: no valid palettes found.');
        return last;
      }
      if (!parsed || typeof parsed !== 'object' || !parsed.tokens || typeof parsed.tokens !== 'object') {
        throw new Error('Invalid OpenGeo palette JSON: missing tokens object.');
      }
      const norm = this._catalog.normalizePalette(parsed, { builtIn: false });
      if (!norm) throw new Error('Could not normalize imported palette.');
      if (this._builtIns.some((p) => p.id === norm.id) || this._customs.some((p) => p.id === norm.id)) {
        this._idSeq = (this._idSeq || 0) + 1;
        norm.id = this._catalog.sanitizeId(`${norm.id}-${Date.now().toString(36)}-${this._idSeq}`);
      }
      return this.saveCustom(norm, { activate: opts.activate !== false });
    }

    async syncAEController(app, palette, opts = {}) {
      if (!app || !app.activeCompId || !app.aeBridge) return null;
      const pal = palette || this.getActive();
      if (!pal) return null;
      const themePayload = {
        id: pal.id,
        name: pal.name,
        tone: pal.tone,
        tokens: pal.tokens,
        styleDna: pal.styleDna,
        syncMapGrade: opts.syncMapGrade === true
      };
      if (opts.syncMapGrade === true) themePayload.mapStyle = pal.mapStyle;
      try {
        return await app.aeBridge.invoke('theme.syncController', {
          compId: app.activeCompId,
          theme: themePayload
        });
      } catch (_e) {
        return null;
      }
    }

    async applyMapGradeToAE(app, palette) {
      if (!app || !app.activeCompId || !app.aeBridge) return null;
      const pal = palette || this.getActive();
      if (!pal || !pal.mapStyle) return null;
      try {
        return await app.aeBridge.invoke('theme.applyMapGrade', {
          compId: app.activeCompId,
          grade: pal.mapStyle.grade || { enabled: false }
        });
      } catch (_e) {
        return null;
      }
    }

    async readFromAEController(app) {
      if (!app || !app.activeCompId || !app.aeBridge) return null;
      try {
        const res = await app.aeBridge.invoke('theme.readController', { compId: app.activeCompId });
        return res && res.found ? res : null;
      } catch (_e) {
        return null;
      }
    }

    restoreForComposition(paletteMeta) {
      if (!paletteMeta) {
        const defId = (this._catalog && this._catalog.DEFAULT_PALETTE_ID) || 'broadcast-news';
        return this.setActive(defId, { reason: 'composition-restore', skipPersist: true });
      }
      const id = typeof paletteMeta === 'string' ? paletteMeta : paletteMeta.id;
      const known = id ? (this._builtIns.find((p) => p.id === id) || this._customs.find((p) => p.id === id)) : null;
      if (known && (typeof paletteMeta === 'string' || !paletteMeta.tokens)) {
        return this.setActive(known.id, { reason: 'composition-restore', skipPersist: true });
      }
      if (paletteMeta && typeof paletteMeta === 'object' && paletteMeta.tokens) {
        // Check if tokens match known preset/custom verbatim; otherwise load as comp-scoped override without polluting global localStorage
        if (known && JSON.stringify(known.tokens) === JSON.stringify(paletteMeta.tokens)) {
          return this.setActive(known.id, { reason: 'composition-restore', skipPersist: true });
        }
        return this.setEphemeralDraft(paletteMeta, { reason: 'composition-restore' });
      }
      return null;
    }

    onChange(listener) {
      if (typeof listener !== 'function') return () => {};
      this._listeners.add(listener);
      return () => { this._listeners.delete(listener); };
    }

    async applyToComposition(app, palette, scope = {}) {
      if (!app || !app.featureRegistry || !app.featureManager) return { updated: 0, skipped: 0 };
      const pal = palette || this.getActive();
      if (!pal || !pal.tokens) return { updated: 0, skipped: 0 };
      const cat = this._catalog;
      const toRgba = (hex, fb) => (cat && typeof cat.hexToRgb01Alpha === 'function')
        ? cat.hexToRgb01Alpha(hex, 1, fb)
        : [0.06, 0.72, 0.5, 1];
      const t = pal.tokens;
      const swatches = Array.isArray(pal.categorical) && pal.categorical.length ? pal.categorical : [t.primary];
      const primaryRgba = toRgba(t.primary, '#10b981');
      const secondaryRgba = toRgba(t.secondary, '#f59e0b');
      const originRgba = toRgba(t.origin, '#10b981');
      const destRgba = toRgba(t.destination, '#ef4444');
      const waypointRgba = toRgba(t.waypoint, '#38bdf8');
      const actorRgba = toRgba(t.actor, '#ffffff');
      const strokeRgba = toRgba(t.stroke, '#ffffff');
      const plateBgRgba = toRgba(t.plateBg, '#0b0f17');
      const plateTextRgba = toRgba(t.plateText, '#ffffff');
      const safeAccentHex = (this._catalog && typeof this._catalog.resolveContrastingAccent === 'function')
        ? this._catalog.resolveContrastingAccent(t.primary, t.plateBg, t.plateText)
        : t.primary;
      const safeAccentRgba = toRgba(safeAccentHex, t.plateText || '#10b981');
      const fm = app.featureManager;
      const dna = pal.styleDna || this.getStyleDna();
      const applyDna = scope.styleDna !== false;
      const targetCompId = app.activeCompId || null;
      const isCompStillActive = () => !targetCompId || String(app.activeCompId || '') === String(targetCompId);
      if (targetCompId && app.aeBridge) {
        await this.syncAEController(app, pal, { syncMapGrade: scope.mapStyle === true });
      }
      if (!isCompStillActive()) return { updated: 0, skipped: 0, failed: 0, aborted: true };
      if (targetCompId && typeof fm.reconcileHost === 'function' && app.featureRegistry.list().length === 0) {
        try { await fm.reconcileHost(); } catch (_recErr) {}
      }
      if (!isCompStillActive()) return { updated: 0, skipped: 0, failed: 0, aborted: true };
      const items = app.featureRegistry.list();
      let updated = 0;
      let skipped = 0;
      let failed = 0;
      let pinIdx = 0;

      for (let i = 0; i < items.length; i++) {
        if (!isCompStillActive()) break;
        const item = items[i];
        if (!item || item.colorLocked === true) { skipped++; continue; }

        try {
          if ((item.type === 'country' || item.type === 'continent') && scope.regions !== false) {
            const styleUpdater = typeof fm.updateFeatureStyle === 'function'
              ? fm.updateFeatureStyle.bind(fm)
              : (typeof fm.updateStyle === 'function' ? fm.updateStyle.bind(fm) : null);
            if (styleUpdater) {
              const stPatch = {
                fillColor: primaryRgba, strokeColor: strokeRgba,
                labelColor: plateTextRgba.slice(0, 3),
                plateBg: plateBgRgba, plateText: plateTextRgba, accentColor: safeAccentRgba
              };
              if (applyDna && dna) {
                stPatch.fillOpacity = dna.regionFillOpacity;
                stPatch.strokeWidth = dna.regionStrokeWidth;
                if (dna.regionStrokeAlign) stPatch.strokeAlign = dna.regionStrokeAlign;
                if (dna.regionStrokeJoin) stPatch.strokeJoin = dna.regionStrokeJoin;
              }
              await styleUpdater(item.id, stPatch);
              updated++;
            } else {
              skipped++;
            }
          } else if (item.type === 'geojson' && scope.regions !== false) {
            if (item.previewPayload && Array.isArray(item.previewPayload.layers) && typeof fm.patchGeoJSONStylesLive === 'function') {
              const nextPayload = JSON.parse(JSON.stringify(item.previewPayload));
              const hasChoropleth = Boolean(nextPayload.studioState && nextPayload.studioState.choropleth && nextPayload.studioState.choropleth.enabled);
              const choroStops = (pal.choropleth && Array.isArray(pal.choropleth.stops) && pal.choropleth.stops.length) ? pal.choropleth.stops : swatches;
              if (applyDna && dna) {
                nextPayload.strokeWidth = dna.regionStrokeWidth;
                if (dna.regionStrokeAlign) nextPayload.strokeAlign = dna.regionStrokeAlign;
                if (dna.regionStrokeJoin) nextPayload.strokeJoin = dna.regionStrokeJoin;
              }
              for (let li = 0; li < nextPayload.layers.length; li++) {
                const l = nextPayload.layers[li];
                const lid = String(l.id || '');
                const isBloc = lid.indexOf('geojson-bloc') === 0 || lid.indexOf('continent-bloc') === 0;
                const rampList = hasChoropleth ? choroStops : swatches;
                const lColor = isBloc ? primaryRgba : toRgba(rampList[li % rampList.length], t.primary);
                if (applyDna && dna) l.strokeWidth = dna.regionStrokeWidth;
                if (l.isClosed !== false) {
                  l.fillColor = lColor.slice();
                  if (applyDna && dna) l.fillOpacity = dna.regionFillOpacity;
                }
                l.strokeColor = l.isClosed === false ? lColor.slice() : strokeRgba.slice();
                if (l.perFeatureStyle === true && Array.isArray(l.features)) {
                  const totalF = Math.max(1, l.features.length - 1);
                  for (let fi = 0; fi < l.features.length; fi++) {
                    const rampIdx = hasChoropleth
                      ? Math.min(rampList.length - 1, Math.round((fi / totalF) * (rampList.length - 1)))
                      : (fi % rampList.length);
                    const fColor = toRgba(rampList[rampIdx], t.primary);
                    l.features[fi].fillColor = fColor.slice();
                    if (l.isClosed === false) {
                      l.features[fi].strokeColor = fColor.slice();
                    } else {
                      if (applyDna && dna) l.features[fi].fillOpacity = dna.regionFillOpacity;
                      l.features[fi].strokeColor = strokeRgba.slice();
                    }
                  }
                }
              }
              nextPayload.plateBg = plateBgRgba.slice();
              nextPayload.plateText = plateTextRgba.slice();
              if (nextPayload.studioState && typeof nextPayload.studioState === 'object') {
                nextPayload.studioState.blocColor = t.primary;
                nextPayload.studioState.strokeColor = t.stroke;
                if (applyDna && dna) nextPayload.studioState.fillOpacity = dna.regionFillOpacity;
                if (typeof fm.saveGeoJSONStudioSource === 'function') {
                  try {
                    const existingSrc = typeof fm.loadGeoJSONStudioSource === 'function' ? await fm.loadGeoJSONStudioSource(item.id) : null;
                    if (existingSrc && existingSrc.studioState) {
                      existingSrc.studioState = Object.assign({}, existingSrc.studioState, {
                        blocColor: t.primary, strokeColor: t.stroke
                      });
                      await fm.saveGeoJSONStudioSource(item.id, existingSrc);
                    }
                  } catch (_sidecarErr) {}
                }
              }
              if (Array.isArray(nextPayload.labels)) {
                for (let lb = 0; lb < nextPayload.labels.length; lb++) {
                  if (nextPayload.labels[lb]) nextPayload.labels[lb].color = plateTextRgba.slice(0, 3);
                }
              }
              if (await fm.patchGeoJSONStylesLive(item.id, nextPayload, {
                labelColor: plateTextRgba.slice(0, 3),
                plateBg: plateBgRgba,
                plateText: plateTextRgba,
                accentColor: safeAccentRgba,
                strokeAlign: (applyDna && dna && dna.regionStrokeAlign) ? dna.regionStrokeAlign : undefined,
                strokeJoin: (applyDna && dna && dna.regionStrokeJoin) ? dna.regionStrokeJoin : undefined
              })) updated++;
              else skipped++;
            } else if (item.hostPresent && isCompStillActive() && targetCompId && app.aeBridge) {
              const gjStyle = {
                fillColor: primaryRgba, strokeColor: strokeRgba,
                labelColor: plateTextRgba.slice(0, 3),
                plateBg: plateBgRgba, plateText: plateTextRgba, accentColor: safeAccentRgba
              };
              if (applyDna && dna) {
                gjStyle.fillOpacity = dna.regionFillOpacity;
                gjStyle.strokeWidth = dna.regionStrokeWidth;
                if (dna.regionStrokeAlign) gjStyle.strokeAlign = dna.regionStrokeAlign;
                if (dna.regionStrokeJoin) gjStyle.strokeJoin = dna.regionStrokeJoin;
              }
              await app.aeBridge.invoke('feature.updateStyle', { compId: targetCompId, featureId: item.id, style: gjStyle });
              updated++;
            } else {
              skipped++;
            }
          } else if (item.type === 'route' && scope.routes !== false) {
            if (item.previewPayload && item.previewPayload.routeState && typeof fm.patchRouteLive === 'function') {
              const nextRoute = Object.assign({}, item.previewPayload.routeState, {
                color: t.secondary,
                startDiscColor: t.origin,
                endDiscColor: t.destination,
                actorColor: t.actor,
                rimStrokeColor: t.stroke,
                plateBg: plateBgRgba,
                plateText: plateTextRgba
              });
              if (applyDna && dna) {
                nextRoute.strokeWidth = dna.routeStrokeWidth;
                nextRoute.glowEnabled = Boolean(dna.glowEnabled);
                nextRoute.casingEnabled = Boolean(dna.casingEnabled);
              }
              if (await fm.patchRouteLive(item.id, nextRoute)) updated++;
              else skipped++;
            } else if (item.hostPresent && isCompStillActive() && targetCompId && app.aeBridge) {
              const rPatch = {
                strokeColor: secondaryRgba,
                startDiscColor: originRgba,
                endDiscColor: destRgba,
                actorColor: actorRgba,
                rimStrokeColor: strokeRgba,
                plateBg: plateBgRgba,
                plateText: plateTextRgba
              };
              if (applyDna && dna) {
                rPatch.strokeWidth = dna.routeStrokeWidth;
              }
              await app.aeBridge.invoke('route.patchLive', { compId: targetCompId, featureId: item.id, patch: rPatch });
              updated++;
            } else {
              skipped++;
            }
          } else if (item.type === 'path' && scope.paths !== false) {
            if (item.previewPayload && item.previewPayload.pathState && typeof fm.rebuildPathPayload === 'function' && typeof fm.patchPathLive === 'function') {
              const nextState = JSON.parse(JSON.stringify(item.previewPayload.pathState));
              nextState.color = t.secondary;
              nextState.vehicleColor = t.actor;
              nextState.rimStrokeColor = strokeRgba;
              nextState.plateBg = plateBgRgba;
              nextState.plateText = plateTextRgba;
              if (applyDna && dna) {
                nextState.strokeWidth = dna.routeStrokeWidth;
                nextState.glowEnabled = Boolean(dna.glowEnabled);
                nextState.casingEnabled = Boolean(dna.casingEnabled);
              }
              if (Array.isArray(nextState.nodes)) {
                for (let ni = 0; ni < nextState.nodes.length; ni++) {
                  nextState.nodes[ni].color = ni === 0 ? t.origin : (ni === nextState.nodes.length - 1 ? t.destination : t.waypoint);
                }
              }
              const nextPayload = fm.rebuildPathPayload(item.id, nextState);
              if (nextPayload) {
                nextPayload.plateBg = plateBgRgba;
                nextPayload.plateText = plateTextRgba;
                nextPayload.rimStrokeColor = strokeRgba;
                if (await fm.patchPathLive(item.id, nextPayload)) updated++;
                else skipped++;
              } else {
                skipped++;
              }
            } else if (item.hostPresent && isCompStillActive() && targetCompId && app.aeBridge) {
              const pPatch = {
                strokeColor: secondaryRgba,
                vehicleColor: actorRgba,
                originColor: originRgba,
                destinationColor: destRgba,
                waypointColor: waypointRgba,
                rimStrokeColor: strokeRgba,
                plateBg: plateBgRgba,
                plateText: plateTextRgba
              };
              if (applyDna && dna) {
                pPatch.strokeWidth = dna.routeStrokeWidth;
              }
              await app.aeBridge.invoke('path.patchLive', { compId: targetCompId, featureId: item.id, patch: pPatch });
              updated++;
            } else {
              skipped++;
            }
          } else if (item.type === 'pin' && scope.pins !== false) {
            const nextPinHex = t.primary;
            pinIdx++;
            const patch = { color: nextPinHex, strokeColor: t.stroke, plateBg: t.plateBg, plateText: t.plateText };
            let pinUpdated = false;
            if (item.hostPresent && isCompStillActive() && targetCompId && app.spatialPin && typeof app.spatialPin.patchPinLive === 'function') {
              await app.spatialPin.patchPinLive(targetCompId, item.id, patch);
              pinUpdated = true;
            } else if (!item.hostPresent) {
              pinUpdated = true;
            }
            if (isCompStillActive() && typeof fm.registerPin === 'function') {
              fm.registerPin({
                featureId: item.id,
                name: item.name,
                lat: item.anchor ? item.anchor.lat : 0,
                lng: item.anchor ? item.anchor.lng : 0,
                color: nextPinHex,
                strokeColor: t.stroke,
                hostPresent: item.hostPresent !== false
              });
            }
            if (pinUpdated) updated++;
            else skipped++;
          } else {
            skipped++;
          }
        } catch (_layerErr) {
          failed++;
          skipped++;
        }
      }

      // Optional Map Tile Source switch (AE Map Grade was already applied atomically inside syncAEController)
      if (scope.mapStyle === true && pal.mapStyle) {
        const targetSrc = pal.mapStyle.tileSource;
        if (targetSrc && typeof document !== 'undefined') {
          const sel = document.getElementById('tile-source');
          if (sel && sel.value !== targetSrc && Array.from(sel.options || []).some((o) => o.value === targetSrc)) {
            sel.value = targetSrc;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      }

      if (isCompStillActive() && app.compositionController && typeof app.compositionController.scheduleSave === 'function') {
        app.compositionController.scheduleSave();
      }
      if (app.systemContext && app.systemContext.camera && typeof app.systemContext.camera.schedulePreviewRender === 'function') {
        app.systemContext.camera.schedulePreviewRender();
      }
      return { updated, skipped, failed, paletteId: pal.id };
    }

    dispose() {
      this._listeners.clear();
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ColorPaletteService };
  }
  if (typeof window !== 'undefined') {
    window.ColorPaletteService = ColorPaletteService;
  }
})();
