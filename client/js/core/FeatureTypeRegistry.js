/**
 * OpenGeo — FeatureTypeRegistry (Ring 1 Extension Point)
 *
 * Decouples Core (`FeatureManager`, `FeatureOverlayLayer`, `LayersPanel`) from
 * concrete Ring 2 feature studios (`route`, `path`, `geojson`, `pin`, etc.).
 * Studios register typed adapters declaring:
 *   - type, idPrefix, dataset, persistPayload
 *   - hydrateFromHost(host, ctx) -> previewPayload | null
 *   - renderOverlay(ctx, viewport, payload, item, helpers) -> boolean (handled)
 *   - openEditor(featureId, app)
 *   - layersIcon, layersTooltip, canEditStyle
 */
(function () {
  'use strict';

  class FeatureTypeRegistry {
    constructor() {
      this._adapters = new Map();
      this._byDataset = new Map();
      this._registerBuiltinDefaults();
    }

    _registerBuiltinDefaults() {
      this.register({
        type: 'country',
        idPrefix: 'country-',
        dataset: 'country-outline',
        persistPayload: (sourceId) => /-(studio10m|ultra-osm)$/i.test(String(sourceId || '')),
        canEditStyle: true
      });
      this.register({
        type: 'continent',
        idPrefix: 'continent-',
        dataset: 'continent-outline',
        persistPayload: false,
        canEditStyle: true
      });
      this.register({
        type: 'pin',
        idPrefix: 'pin-',
        dataset: 'spatial-pin',
        persistPayload: true,
        canEditStyle: false
      });
      this.register({
        type: 'geojson',
        idPrefix: 'geojson-',
        dataset: 'geojson-import',
        persistPayload: true,
        canEditStyle: true,
        layersIcon: 'map',
        layersTooltip: 'Open in GeoJSON Studio to edit regions'
      });
      this.register({
        type: 'route',
        idPrefix: 'route-',
        dataset: 'geodesic-route',
        persistPayload: true,
        canEditStyle: true,
        layersIcon: 'navigation',
        layersTooltip: 'Open in Route Arc Studio to edit endpoints & arch'
      });
      this.register({
        type: 'path',
        idPrefix: 'path-',
        dataset: 'ground-path',
        persistPayload: true,
        canEditStyle: true,
        layersIcon: 'route',
        layersTooltip: 'Open in Ground Path Studio to edit stops & vehicle'
      });
      this.register({
        type: 'unmanaged',
        idPrefix: '',
        dataset: '',
        persistPayload: true,
        canEditStyle: true
      });
    }

    register(adapter) {
      if (!adapter || !adapter.type) {
        throw new Error('FeatureTypeRegistry.register requires an adapter with a `type` string.');
      }
      const key = String(adapter.type).trim();
      const prev = this._adapters.get(key) || {};
      const merged = Object.assign({}, prev, adapter, { type: key });
      this._adapters.set(key, merged);
      if (merged.dataset) {
        this._byDataset.set(String(merged.dataset), merged);
      }
      return merged;
    }

    get(type) {
      if (!type) return null;
      return this._adapters.get(String(type)) || null;
    }

    resolveByDataset(dataset) {
      if (!dataset) return null;
      return this._byDataset.get(String(dataset)) || null;
    }

    resolveTypeById(id) {
      const text = String(id || '');
      for (const adapter of this._adapters.values()) {
        if (adapter.idPrefix && text.indexOf(adapter.idPrefix) === 0) {
          return adapter.type;
        }
      }
      return 'unmanaged';
    }

    extractSourceId(type, id) {
      const adapter = this.get(type);
      const text = String(id || '');
      if (adapter && typeof adapter.extractSourceId === 'function') {
        return adapter.extractSourceId(text);
      }
      if ((type === 'country' || type === 'continent') && adapter && adapter.idPrefix && text.indexOf(adapter.idPrefix) === 0) {
        return text.substring(adapter.idPrefix.length);
      }
      return '';
    }

    shouldPersist(type, sourceId) {
      const adapter = this.get(type);
      if (!adapter) return true;
      if (typeof adapter.persistPayload === 'function') {
        return !!adapter.persistPayload(sourceId);
      }
      return adapter.persistPayload !== false;
    }

    hydrateFromHost(type, host, context) {
      const adapter = this.get(type);
      if (!adapter || typeof adapter.hydrateFromHost !== 'function') return null;
      try {
        return adapter.hydrateFromHost(host, context) || null;
      } catch (_err) {
        return null;
      }
    }

    list() {
      return Array.from(this._adapters.values());
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FeatureTypeRegistry };
  }
  if (typeof window !== 'undefined') {
    window.FeatureTypeRegistry = FeatureTypeRegistry;
  }
})();

