/**
 * OpenGeo — SystemContext (Ring 0 Public Service Facade)
 *
 * Provides Ring 2 feature studios with a narrow, frozen contract over Core
 * platform services so studios never reach into private `app._*` methods or
 * directly reference peer Ring 2 globals.
 */
(function () {
  'use strict';

  class SystemContext {
    constructor(app, options = {}) {
      this._app = app || {};
      this._studios = new Map();
      this._geoParser = options.geoParser || null;
      this._placeSearch = options.placeSearch || null;
    }

    setGeoParser(parserFn) {
      this._geoParser = typeof parserFn === 'function' ? parserFn : null;
    }

    setPlaceSearch(searchFn) {
      this._placeSearch = typeof searchFn === 'function' ? searchFn : null;
    }

    registerStudio(name, controller) {
      if (!name || !controller) return;
      this._studios.set(String(name), controller);
    }

    getStudio(name) {
      return this._studios.get(String(name || '')) || null;
    }

    openStudio(name, featureId) {
      const ctrl = this.getStudio(name);
      if (!ctrl) return false;
      if (featureId && typeof ctrl.openForFeature === 'function') {
        ctrl.openForFeature(featureId);
        return true;
      }
      if (typeof ctrl.open === 'function') {
        ctrl.open(featureId ? { editFeatureId: featureId } : undefined);
        return true;
      }
      return false;
    }

    createFacade() {
      const self = this;
      const app = this._app;
      const events = typeof globalEventBus !== 'undefined' ? globalEventBus : null;

      return Object.freeze({
        events,
        bridge: Object.freeze({
          invoke(command, args, opts) {
            if (!app.aeBridge || typeof app.aeBridge.invoke !== 'function') {
              return Promise.reject(new Error('AEBridge is unavailable.'));
            }
            return app.aeBridge.invoke(command, args, opts);
          },
          invokeWithPayloadFile(command, payload, opts) {
            if (!app.aeBridge || typeof app.aeBridge.invokeWithPayloadFile !== 'function') {
              return Promise.reject(new Error('AEBridge is unavailable.'));
            }
            return app.aeBridge.invokeWithPayloadFile(command, payload, opts);
          }
        }),
        dialog: Object.freeze({
          confirm(opts) {
            return app.dialog && typeof app.dialog.confirm === 'function'
              ? app.dialog.confirm(opts)
              : Promise.resolve(false);
          }
        }),
        toast(message, type = 'info') {
          if (events && typeof events.emit === 'function') {
            events.emit('toast:show', { message: String(message || ''), type });
          }
        },
        status(message, isError = false) {
          if (events && typeof events.emit === 'function') {
            events.emit('ui:status', { message: String(message || ''), isError: !!isError });
          }
        },
        comp: Object.freeze({
          getActiveId() { return app.activeCompId || null; },
          getZoom() { return app.viewport ? Number(app.viewport.zoom) || 2 : 2; },
          getCenter() {
            return app.viewport
              ? { lat: Number(app.viewport.centerLat) || 0, lng: Number(app.viewport.centerLng) || 0 }
              : { lat: 0, lng: 0 };
          },
          scheduleMetadataSave() {
            if (app.compositionController && typeof app.compositionController.scheduleSave === 'function') {
              app.compositionController.scheduleSave();
            } else if (typeof app.scheduleMetadataSave === 'function') {
              app.scheduleMetadataSave();
            }
          }
        }),
        camera: Object.freeze({
          getViewport() { return app.viewport || null; },
          getTileManager() { return app.tileManager || null; },
          getTileUrls(source, x, y, z) {
            if (typeof app.getTileUrls === 'function') return app.getTileUrls(source, x, y, z);
            if (app.providerManager && typeof app.providerManager.buildTileUrl === 'function') {
              const url = app.providerManager.buildTileUrl(source, x, y, z);
              return url ? [{ source, url }] : [];
            }
            return [];
          },
          schedulePreviewRender(tiles) {
            if (app.previewController && typeof app.previewController.scheduleRender === 'function') {
              app.previewController.scheduleRender(tiles);
            }
          },
          setPreviewMode(mode, opts) {
            if (app.previewController && typeof app.previewController.setMode === 'function') {
              return app.previewController.setMode(mode, opts);
            }
            return null;
          }
        }),
        features: Object.freeze({
          list() { return app.featureRegistry && typeof app.featureRegistry.list === 'function' ? app.featureRegistry.list() : []; },
          get(id) { return app.featureRegistry && typeof app.featureRegistry.get === 'function' ? app.featureRegistry.get(id) : null; },
          reconcileHost(opts) {
            return app.featureManager && typeof app.featureManager.reconcileHost === 'function'
              ? app.featureManager.reconcileHost(opts)
              : Promise.resolve(false);
          },
          draw(payload, type) {
            if (!app.featureManager || typeof app.featureManager.drawPayloadInAE !== 'function') {
              return Promise.reject(new Error('FeatureManager is unavailable.'));
            }
            return app.featureManager.drawPayloadInAE(payload, type);
          },
          registerPreview(payload, type) {
            if (!app.featureManager || typeof app.featureManager.registerPreview !== 'function') {
              return Promise.reject(new Error('FeatureManager is unavailable.'));
            }
            return app.featureManager.registerPreview(payload, type);
          },
          setVisibility(id, visible) {
            return app.featureManager && typeof app.featureManager.setVisibility === 'function'
              ? app.featureManager.setVisibility(id, visible)
              : Promise.resolve(false);
          },
          delete(id) {
            return app.featureManager && typeof app.featureManager.deleteFeature === 'function'
              ? app.featureManager.deleteFeature(id)
              : Promise.resolve(false);
          },
          focus(id) {
            if (app.featureManager && typeof app.featureManager.focusFeature === 'function') {
              return app.featureManager.focusFeature(id);
            }
            return false;
          },
          registerType(adapter) {
            return app.featureTypeRegistry && typeof app.featureTypeRegistry.register === 'function'
              ? app.featureTypeRegistry.register(adapter)
              : null;
          },
          getType(type) {
            return app.featureTypeRegistry && typeof app.featureTypeRegistry.get === 'function'
              ? app.featureTypeRegistry.get(type)
              : null;
          }
        }),
        search: Object.freeze({
          parseGeoInput(query) {
            if (typeof self._geoParser === 'function') {
              try { return self._geoParser(query); } catch (_e) { return null; }
            }
            return null;
          },
          searchLocalPlaces(query, limit) {
            if (typeof self._placeSearch === 'function') {
              try { return self._placeSearch(query, limit); } catch (_e) { return []; }
            }
            if (app.geoDataRepository && typeof app.geoDataRepository.searchPlaces === 'function') {
              return app.geoDataRepository.searchPlaces(query, limit);
            }
            return [];
          }
        }),
        studios: Object.freeze({
          register(name, ctrl) { self.registerStudio(name, ctrl); },
          get(name) { return self.getStudio(name); },
          open(name, featureId) { return self.openStudio(name, featureId); }
        })
      });
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SystemContext };
  }
  if (typeof window !== 'undefined') {
    window.SystemContext = SystemContext;
  }
})();

