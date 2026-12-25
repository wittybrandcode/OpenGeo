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
      this._sceneRenderer = options.sceneRenderer || null;
      this._scenePopover = options.scenePopover || null;
      this._workspace = options.workspace || null;
      this._busyOverlay = options.busyOverlay || null;
      this._livePatcher = options.livePatcher || null;
      this._colorPalette = options.colorPalette || null;
      this._colorPaletteModal = options.colorPaletteModal || null;
      this._labelStyle = options.labelStyle || null;
      this._labelStudioModal = options.labelStudioModal || null;
    }

    setSceneServices(renderer, popover) {
      this._sceneRenderer = renderer || null;
      this._scenePopover = popover || null;
    }

    setWorkspaceController(workspace) {
      this._workspace = workspace || null;
    }

    setBusyOverlay(busyOverlay) {
      this._busyOverlay = busyOverlay || null;
    }

    setLivePatcher(livePatcher) {
      this._livePatcher = livePatcher || null;
    }

    setColorPaletteService(paletteService, paletteModal) {
      this._colorPalette = paletteService || null;
      if (paletteModal !== undefined) this._colorPaletteModal = paletteModal || null;
    }

    setLabelStyleService(labelService, labelModal) {
      this._labelStyle = labelService || null;
      if (labelModal !== undefined) this._labelStudioModal = labelModal || null;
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
            return app.aeBridge.invokeWithPayloadFile(command, payload, app.jobManager, opts);
          }
        }),
        dialog: Object.freeze({
          confirm(opts) {
            return app.dialog && typeof app.dialog.confirm === 'function'
              ? app.dialog.confirm(opts)
              : Promise.resolve(false);
          },
          prompt(opts) {
            return app.dialog && typeof app.dialog.prompt === 'function'
              ? app.dialog.prompt(opts)
              : Promise.resolve(null);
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
          getCompZoom() {
            const ms = app.mapState;
            if (ms && typeof ms.getCompZoom === 'function') return Number(ms.getCompZoom()) || 2;
            if (ms && Number.isFinite(ms.compZoom)) return Number(ms.compZoom);
            return app.viewport ? Number(app.viewport.zoom) || 2 : 2;
          },
          getSize() {
            const ms = app.mapState;
            return {
              width: (ms && Number(ms.compWidth)) || 1920,
              height: (ms && Number(ms.compHeight)) || 1080
            };
          },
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
          triggerTileUpdate() {
            if (app.previewController && typeof app.previewController.triggerTileUpdate === 'function') {
              app.previewController.triggerTileUpdate();
            }
          },
          getPreviewMode() {
            return app.previewMode === 'raster' ? 'raster' : 'vector';
          },
          renderVectorBasemap(ctx, targetViewport) {
            if (!app.vectorPreviewLayer || !ctx || !targetViewport) return false;
            const prevVp = app.vectorPreviewLayer.viewport;
            const prevRect = ctx._opengeoViewRect;
            ctx._opengeoViewRect = {
              minX: 0,
              minY: 0,
              maxX: targetViewport.width,
              maxY: targetViewport.height,
              width: targetViewport.width,
              height: targetViewport.height
            };
            app.vectorPreviewLayer.viewport = targetViewport;
            try {
              app.vectorPreviewLayer.render(ctx);
              return true;
            } finally {
              app.vectorPreviewLayer.viewport = prevVp;
              if (prevRect === undefined) delete ctx._opengeoViewRect;
              else ctx._opengeoViewRect = prevRect;
            }
          },
          setPreviewMode(mode, opts) {
            if (app.previewController && typeof app.previewController.setMode === 'function') {
              return app.previewController.setMode(mode, opts);
            }
            return null;
          },
          previewPose(cam) {
            if (!app.session || typeof app.session.setCamera !== 'function') return false;
            const run = () => {
              if (app.syncEngine) app.syncEngine.isApplyingAeState = true;
              try { app.session.setCamera(cam, { origin: 'preview' }); }
              finally { if (app.syncEngine) app.syncEngine.isApplyingAeState = false; }
            };
            if (app.coordinator && typeof app.coordinator.withViewportSuppressed === 'function') {
              app.coordinator.withViewportSuppressed(run);
            } else {
              run();
            }
            return true;
          },
          queueTrajectoryPreview() {
            if (app.syncManager && typeof app.syncManager.queueTrajectoryPreview === 'function') {
              app.syncManager.queueTrajectoryPreview();
              return true;
            }
            return false;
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
          },
          buildGeoJSONPreviewPayload(validation, name, opts) {
            if (typeof GeoJSONPayloadBuilder !== 'undefined' && typeof GeoJSONPayloadBuilder.buildGeoJSONPreviewPayload === 'function') {
              return GeoJSONPayloadBuilder.buildGeoJSONPreviewPayload(validation, name, opts);
            }
            if (app.vectorMapManager && typeof app.vectorMapManager.buildGeoJSONPreviewPayload === 'function') {
              return app.vectorMapManager.buildGeoJSONPreviewPayload(validation, name, opts);
            }
            return null;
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
          },
          findNearestCity(lat, lng, maxDeg) {
            if (app.geoDataRepository && typeof app.geoDataRepository.findNearestCity === 'function') {
              try { return app.geoDataRepository.findNearestCity(lat, lng, maxDeg); } catch (_e) { return null; }
            }
            return null;
          },
          resolveOfflineCountry(lat, lng) {
            const hud = app.locationHudController;
            if (hud && typeof hud.resolveOfflineCountry === 'function') {
              try { return hud.resolveOfflineCountry(lat, lng); } catch (_e) { return null; }
            }
            return null;
          },
          listCountries() {
            const repo = app.geoDataRepository;
            if (!repo || typeof repo.loadDataset !== 'function') return [];
            try {
              const index = repo.loadDataset('vectors/country-index-10m.json');
              if (!index || !index.countries || typeof index.countries !== 'object') return [];
              return Object.keys(index.countries)
                .map((iso3) => {
                  const c = index.countries[iso3] || {};
                  return {
                    iso3: String(iso3).toUpperCase(),
                    name: String(c.name || iso3),
                    nameAr: String(c.nameAr || '')
                  };
                })
                .sort((a, b) => a.name.localeCompare(b.name));
            } catch (_e) {
              return [];
            }
          },
          listContinents() {
            const repo = app.geoDataRepository;
            if (!repo || typeof repo.loadDataset !== 'function') return [];
            try {
              const index = repo.loadDataset('vectors/continents-index-10m.json');
              if (!index || !index.continents || typeof index.continents !== 'object') return [];
              const order = ['AFR', 'EUR', 'ASI', 'NAM', 'SAM', 'OCE', 'ATA', 'WLD'];
              return Object.keys(index.continents)
                .map((code) => {
                  const c = index.continents[code] || {};
                  return {
                    code: String(code).toUpperCase(),
                    name: String(c.name || code),
                    nameAr: String(c.nameAr || ''),
                    aliases: Array.isArray(c.aliases) ? c.aliases.slice() : [],
                    pointCount: Number(c.pointCount) || 0,
                    ringCount: Number(c.ringCount) || 0
                  };
                })
                .sort((a, b) => {
                  const ia = order.indexOf(a.code);
                  const ib = order.indexOf(b.code);
                  return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
                });
            } catch (_e) {
              return [];
            }
          },
          async loadContinentGeoJSON(continentCode) {
            const repo = app.geoDataRepository;
            if (!repo || typeof repo.resolveContinentOutlineAsync !== 'function') {
              return { ok: false, message: 'Offline continent data is unavailable.' };
            }
            const rawCode = String(continentCode || '').trim().toUpperCase();
            if (!rawCode) return { ok: false, message: 'Continent code is required.' };
            const codes = rawCode === 'ALL' ? ['AFR', 'EUR', 'ASI', 'NAM', 'SAM', 'OCE', 'ATA'] : [rawCode];
            const MAP_SIZE = 262144;
            const unprojectRing = (ring) => {
              if (!Array.isArray(ring) || ring.length < 3) return null;
              const out = [];
              for (let i = 0; i < ring.length; i++) {
                const pt = ring[i];
                if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
                const lng = Math.max(-180, Math.min(180, (pt[0] / MAP_SIZE) * 360 - 180));
                const n = Math.PI - (2 * Math.PI * pt[1]) / MAP_SIZE;
                const lat = Math.max(-85.05, Math.min(85.05, (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))));
                out.push([Math.round(lng * 10000) / 10000, Math.round(lat * 10000) / 10000]);
              }
              if (out.length < 3) return null;
              const first = out[0];
              const last = out[out.length - 1];
              if (first[0] !== last[0] || first[1] !== last[1]) out.push([first[0], first[1]]);
              return out;
            };
            try {
              const features = [];
              let primaryName = rawCode === 'ALL' ? 'All Continents' : rawCode;
              let primaryNameAr = rawCode === 'ALL' ? 'كل القارات' : '';
              for (let ci = 0; ci < codes.length; ci++) {
                const resolved = await repo.resolveContinentOutlineAsync(codes[ci]);
                if (!resolved || !resolved.continent || !Array.isArray(resolved.features)) continue;
                const polygons = [];
                for (let fi = 0; fi < resolved.features.length; fi++) {
                  const rings = (resolved.features[fi] && resolved.features[fi].rings) || [];
                  for (let ri = 0; ri < rings.length; ri++) {
                    const closed = unprojectRing(rings[ri]);
                    if (closed) polygons.push([closed]);
                  }
                }
                if (!polygons.length) continue;
                const c = resolved.continent;
                if (codes.length === 1) {
                  primaryName = c.name || codes[ci];
                  primaryNameAr = c.nameAr || '';
                }
                features.push({
                  type: 'Feature',
                  properties: {
                    name: c.name || codes[ci],
                    NAME: c.name || codes[ci],
                    nameAr: c.nameAr || '',
                    continentCode: c.code || codes[ci],
                    category: 'continent'
                  },
                  geometry: { type: 'MultiPolygon', coordinates: polygons }
                });
              }
              if (!features.length) return { ok: false, message: `Continent outline not found: ${rawCode}` };
              const geojson = { type: 'FeatureCollection', features };
              const rawText = JSON.stringify(geojson);
              return {
                ok: true,
                code: rawCode,
                name: primaryName,
                nameAr: primaryNameAr,
                fileName: `${rawCode === 'ALL' ? 'world_continents' : ('continent_' + rawCode.toLowerCase())}.geojson`,
                bytes: rawText.length,
                rawText,
                geojson,
                featureCount: features.length
              };
            } catch (err) {
              return { ok: false, message: (err && err.message) || 'Failed to load continent outline.' };
            }
          }
        }),
        studios: Object.freeze({
          register(name, ctrl) { self.registerStudio(name, ctrl); },
          get(name) { return self.getStudio(name); },
          open(name, featureId) { return self.openStudio(name, featureId); }
        }),
        scene: Object.freeze({
          getPrefs() {
            return self._sceneRenderer && typeof self._sceneRenderer.getPrefs === 'function'
              ? self._sceneRenderer.getPrefs()
              : { enabled: true, routes: true, paths: true, regions: true, pins: true, labels: true, snap: true, opacity: 0.58 };
          },
          setPrefs(partial) {
            return self._sceneRenderer && typeof self._sceneRenderer.setPrefs === 'function'
              ? self._sceneRenderer.setPrefs(partial)
              : null;
          },
          getSummary(excludeFeatureId) {
            return self._sceneRenderer && typeof self._sceneRenderer.getSummary === 'function'
              ? self._sceneRenderer.getSummary(excludeFeatureId)
              : { routes: 0, paths: 0, regions: 0, pins: 0, total: 0 };
          },
          renderBackdrop(ctx2d, viewport, opts) {
            return self._sceneRenderer && typeof self._sceneRenderer.renderBackdrop === 'function'
              ? self._sceneRenderer.renderBackdrop(ctx2d, viewport, opts)
              : { snapNodes: [], hitTargets: [] };
          },
          findSnapNode(snapNodes, pt, radiusPx) {
            return self._sceneRenderer && typeof self._sceneRenderer.findSnapNode === 'function'
              ? self._sceneRenderer.findSnapNode(snapNodes, pt, radiusPx)
              : null;
          },
          renderSnapIndicator(ctx2d, snapNode) {
            if (self._sceneRenderer && typeof self._sceneRenderer.renderSnapIndicator === 'function') {
              self._sceneRenderer.renderSnapIndicator(ctx2d, snapNode);
            }
          },
          hitTestFeature(hitTargets, pt, radiusPx) {
            return self._sceneRenderer && typeof self._sceneRenderer.hitTestFeature === 'function'
              ? self._sceneRenderer.hitTestFeature(hitTargets, pt, radiusPx)
              : null;
          },
          getSceneBounds(excludeFeatureId) {
            return self._sceneRenderer && typeof self._sceneRenderer.getSceneBounds === 'function'
              ? self._sceneRenderer.getSceneBounds(excludeFeatureId)
              : null;
          },
          getActiveSceneGeoPrimitives(excludeFeatureId) {
            return self._sceneRenderer && typeof self._sceneRenderer.getActiveSceneGeoPrimitives === 'function'
              ? self._sceneRenderer.getActiveSceneGeoPrimitives(excludeFeatureId)
              : { points: [], polylines: [] };
          },
          togglePopover(anchorBtn, opts) {
            if (self._scenePopover && typeof self._scenePopover.toggle === 'function') {
              self._scenePopover.toggle(anchorBtn, opts);
            }
          },
          closePopover() {
            if (self._scenePopover && typeof self._scenePopover.close === 'function') {
              self._scenePopover.close();
            }
          }
        }),
        workspace: Object.freeze({
          registerTab(def) {
            return self._workspace && typeof self._workspace.registerTab === 'function'
              ? self._workspace.registerTab(def) : null;
          },
          openTab(tabId, opts) {
            return self._workspace && typeof self._workspace.openTab === 'function'
              ? self._workspace.openTab(tabId, opts) : false;
          },
          switchTab(tabId) {
            return self._workspace && typeof self._workspace.switchTab === 'function'
              ? self._workspace.switchTab(tabId) : false;
          },
          closeAll(opts) {
            if (self._workspace && typeof self._workspace.closeAll === 'function') {
              self._workspace.closeAll(opts);
            }
          },
          getActiveTabId() {
            return self._workspace && typeof self._workspace.getActiveTabId === 'function'
              ? self._workspace.getActiveTabId() : null;
          },
          syncCameraFrom(tabId, camera) {
            if (self._workspace && typeof self._workspace.syncCameraFrom === 'function') {
              self._workspace.syncCameraFrom(tabId, camera);
            }
          },
          getSharedCamera() {
            return self._workspace && typeof self._workspace.getSharedCamera === 'function'
              ? self._workspace.getSharedCamera() : null;
          },
          jumpToFeature(featureId) {
            return self._workspace && typeof self._workspace.jumpToFeature === 'function'
              ? self._workspace.jumpToFeature(featureId) : false;
          },
          refreshTabStrips() {
            if (self._workspace && typeof self._workspace.refreshTabStrips === 'function') {
              self._workspace.refreshTabStrips();
            }
          }
        }),
        busy: Object.freeze({
          show(opts) {
            if (self._busyOverlay && typeof self._busyOverlay.show === 'function') self._busyOverlay.show(opts);
          },
          update(opts) {
            if (self._busyOverlay && typeof self._busyOverlay.update === 'function') self._busyOverlay.update(opts);
          },
          hide(force) {
            if (self._busyOverlay && typeof self._busyOverlay.hide === 'function') self._busyOverlay.hide(force);
          },
          isVisible() {
            return Boolean(self._busyOverlay && typeof self._busyOverlay.isVisible === 'function' && self._busyOverlay.isVisible());
          },
          run(opts, taskFn) {
            if (self._busyOverlay && typeof self._busyOverlay.run === 'function') {
              return self._busyOverlay.run(opts, taskFn);
            }
            const fn = typeof opts === 'function' ? opts : taskFn;
            return typeof fn === 'function' ? Promise.resolve(fn({ update: () => {} })) : Promise.resolve(null);
          }
        }),
        livePatch: Object.freeze({
          isEnabled() {
            return Boolean(self._livePatcher && typeof self._livePatcher.isEnabled === 'function' && self._livePatcher.isEnabled());
          },
          setEnabled(enabled) {
            return self._livePatcher && typeof self._livePatcher.setEnabled === 'function'
              ? self._livePatcher.setEnabled(enabled) : false;
          },
          toggle() {
            return self._livePatcher && typeof self._livePatcher.toggle === 'function'
              ? self._livePatcher.toggle() : false;
          },
          isSyncing() {
            return Boolean(self._livePatcher && typeof self._livePatcher.isSyncing === 'function' && self._livePatcher.isSyncing());
          },
          schedule(key, patchFn, opts) {
            return self._livePatcher && typeof self._livePatcher.schedule === 'function'
              ? self._livePatcher.schedule(key, patchFn, opts) : Promise.resolve(false);
          },
          cancel(key) {
            if (self._livePatcher && typeof self._livePatcher.cancel === 'function') self._livePatcher.cancel(key);
          },
          cancelAll() {
            if (self._livePatcher && typeof self._livePatcher.cancelAll === 'function') self._livePatcher.cancelAll();
          },
          setRebuildNeeded(channelKey, needed) {
            if (self._livePatcher && typeof self._livePatcher.setRebuildNeeded === 'function') {
              self._livePatcher.setRebuildNeeded(channelKey, needed);
            }
          },
          isRebuildNeeded(channelKey) {
            return Boolean(self._livePatcher && typeof self._livePatcher.isRebuildNeeded === 'function'
              && self._livePatcher.isRebuildNeeded(channelKey));
          },
          clearAllRebuildNeeded() {
            if (self._livePatcher && typeof self._livePatcher.clearAllRebuildNeeded === 'function') {
              self._livePatcher.clearAllRebuildNeeded();
            }
          },
          onChange(listener) {
            return self._livePatcher && typeof self._livePatcher.onChange === 'function'
              ? self._livePatcher.onChange(listener) : (() => {});
          }
        }),
        palette: Object.freeze({
          list() {
            return self._colorPalette && typeof self._colorPalette.list === 'function'
              ? self._colorPalette.list() : [];
          },
          get(id) {
            return self._colorPalette && typeof self._colorPalette.get === 'function'
              ? self._colorPalette.get(id) : null;
          },
          getActive() {
            return self._colorPalette && typeof self._colorPalette.getActive === 'function'
              ? self._colorPalette.getActive() : null;
          },
          getActiveId() {
            return self._colorPalette && typeof self._colorPalette.getActiveId === 'function'
              ? self._colorPalette.getActiveId() : 'broadcast-news';
          },
          getTokens() {
            return self._colorPalette && typeof self._colorPalette.getTokens === 'function'
              ? self._colorPalette.getTokens() : {};
          },
          getCategorical() {
            return self._colorPalette && typeof self._colorPalette.getCategorical === 'function'
              ? self._colorPalette.getCategorical() : [];
          },
          getSwatches() {
            return self._colorPalette && typeof self._colorPalette.getSwatches === 'function'
              ? self._colorPalette.getSwatches() : [];
          },
          getStyleDna() {
            return self._colorPalette && typeof self._colorPalette.getStyleDna === 'function'
              ? self._colorPalette.getStyleDna() : {};
          },
          getMapStyle() {
            return self._colorPalette && typeof self._colorPalette.getMapStyle === 'function'
              ? self._colorPalette.getMapStyle() : {};
          },
          isStrictEnforcement() {
            return Boolean(self._colorPalette && typeof self._colorPalette.isStrictEnforcement === 'function' && self._colorPalette.isStrictEnforcement());
          },
          setStrictEnforcement(enabled) {
            return self._colorPalette && typeof self._colorPalette.setStrictEnforcement === 'function'
              ? self._colorPalette.setStrictEnforcement(enabled) : false;
          },
          getChoropleth() {
            return self._colorPalette && typeof self._colorPalette.getChoropleth === 'function'
              ? self._colorPalette.getChoropleth() : null;
          },
          setActive(id, opts) {
            return self._colorPalette && typeof self._colorPalette.setActive === 'function'
              ? self._colorPalette.setActive(id, opts) : null;
          },
          saveCustom(raw, opts) {
            return self._colorPalette && typeof self._colorPalette.saveCustom === 'function'
              ? self._colorPalette.saveCustom(raw, opts) : null;
          },
          duplicate(id, name) {
            return self._colorPalette && typeof self._colorPalette.duplicate === 'function'
              ? self._colorPalette.duplicate(id, name) : null;
          },
          deleteCustom(id) {
            return self._colorPalette && typeof self._colorPalette.deleteCustom === 'function'
              ? self._colorPalette.deleteCustom(id) : false;
          },
          exportJson(id) {
            return self._colorPalette && typeof self._colorPalette.exportJson === 'function'
              ? self._colorPalette.exportJson(id) : null;
          },
          importJson(raw, opts) {
            return self._colorPalette && typeof self._colorPalette.importJson === 'function'
              ? self._colorPalette.importJson(raw, opts) : null;
          },
          onChange(listener) {
            return self._colorPalette && typeof self._colorPalette.onChange === 'function'
              ? self._colorPalette.onChange(listener) : (() => {});
          },
          openManager() {
            if (self._colorPaletteModal && typeof self._colorPaletteModal.open === 'function') {
              self._colorPaletteModal.open();
              return true;
            }
            return false;
          }
        }),
        labels: Object.freeze({
          getAll() {
            return self._labelStyle && typeof self._labelStyle.getAllProfiles === 'function'
              ? self._labelStyle.getAllProfiles() : {};
          },
          getProfile(categoryId) {
            return self._labelStyle && typeof self._labelStyle.getProfile === 'function'
              ? self._labelStyle.getProfile(categoryId) : {};
          },
          updateProfile(categoryId, patch, opts) {
            return self._labelStyle && typeof self._labelStyle.updateProfile === 'function'
              ? self._labelStyle.updateProfile(categoryId, patch, opts) : null;
          },
          isSyncWithTheme() {
            return Boolean(self._labelStyle && typeof self._labelStyle.isSyncWithTheme === 'function' && self._labelStyle.isSyncWithTheme());
          },
          onChange(listener) {
            return self._labelStyle && typeof self._labelStyle.onChange === 'function'
              ? self._labelStyle.onChange(listener) : (() => {});
          },
          openStudio(categoryId) {
            if (self._labelStudioModal && typeof self._labelStudioModal.open === 'function') {
              self._labelStudioModal.open(categoryId);
              return true;
            }
            return false;
          }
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

