/** Coordinates composition feature metadata, preview state and AE host state. */
class FeatureManager {
  constructor(appOrDeps, registry) {
    const isDeps = appOrDeps && (appOrDeps.registry || appOrDeps.jobManager || appOrDeps.session);
    this.app = isDeps && appOrDeps.app ? appOrDeps.app : (appOrDeps || {});
    this.registry = registry || (isDeps && appOrDeps.registry) || (this.app && this.app.featureRegistry) || null;
    this.typeRegistry = (isDeps && appOrDeps.typeRegistry) || (this.app && this.app.featureTypeRegistry)
      || (typeof FeatureTypeRegistry !== 'undefined' ? new FeatureTypeRegistry() : null);
    this.jobManager = (isDeps && appOrDeps.jobManager) || (this.app && this.app.jobManager) || null;
    this.aeBridge = (isDeps && appOrDeps.aeBridge) || (this.app && this.app.aeBridge) || null;
    this.session = (isDeps && appOrDeps.session) || (this.app && this.app.session) || null;
    this.fs = require('fs');
    this.path = require('path');
    const tempRoot = this.jobManager && this.jobManager.tempDir ? this.path.dirname(this.jobManager.tempDir) : null;
    this._fallbackStorageDir = tempRoot
      ? this.path.join(tempRoot, 'features')
      : (typeof StoragePathService !== 'undefined' && typeof StoragePathService.getFallbackFeaturesDir === 'function'
          ? StoragePathService.getFallbackFeaturesDir()
          : null);
    this.storageDir = this._fallbackStorageDir;
    try {
      if (this.storageDir && !this.fs.existsSync(this.storageDir)) this.fs.mkdirSync(this.storageDir, { recursive: true });
    } catch (error) {
      console.warn('[FeatureManager] Managed preview storage is unavailable:', error.message);
      this.storageDir = null;
    }
    this._featureOperations = new Map();
    this._geoJsonSourceCache = new Map();
    this._hydrateRevision = 0;
    this._disposed = false;
    this._unsubscribe = this.registry && typeof this.registry.onChange === 'function'
      ? this.registry.onChange(() => {
          if (this.app && this.app.previewController && typeof this.app.previewController.scheduleRender === 'function') {
            (this.app && this.app.previewController && this.app.previewController.scheduleRender());
          }
        })
      : null;
  }

  _shouldPersistPayload(type, sourceId) {
    if (this.typeRegistry && typeof this.typeRegistry.shouldPersist === 'function') {
      return this.typeRegistry.shouldPersist(type, sourceId);
    }
    if (type === 'geojson' || type === 'route' || type === 'path' || type === 'pin' || type === 'unmanaged') return true;
    return type === 'country' && /-(studio10m|ultra-osm)$/i.test(String(sourceId || ''));
  }

  async _resolveItemPreviewPayload(item) {
    if (!item) return null;
    if (item.sourcePath) {
      try {
        return await this._readManagedPayload(item.sourcePath, item.id);
      } catch (error) {
        console.warn('[FeatureManager] Preview payload rejected:', error.message);
        return null;
      }
    }
    if (item.type === 'country' && this.app.geoDataRepository) {
      const rawSrc = String(item.sourceId || item.id.replace(/^country-/i, ''));
      if (/-studio10m$/i.test(rawSrc) && typeof this.app.geoDataRepository.resolveStudioCountryOutlineAsync === 'function') {
        const cleanIso = rawSrc.replace(/-studio10m$/i, '');
        const resolvedStudio = await this.app.geoDataRepository.resolveStudioCountryOutlineAsync(cleanIso);
        if (resolvedStudio && resolvedStudio.features && resolvedStudio.features.length) {
          return this._buildCountryPayload(item, resolvedStudio);
        }
      }
      const cleanCode = rawSrc.replace(/-(studio10m|ultra-osm)$/i, '');
      const resolved = this.app.geoDataRepository.getCountryOutline(cleanCode);
      if (resolved && resolved.features && resolved.features.length) {
        return this._buildCountryPayload(item, resolved);
      }
    } else if (item.type === 'continent' && this.app.geoDataRepository) {
      const code = String(item.sourceId || item.id).replace(/^continent-/i, '');
      const resolved = this.app.geoDataRepository.getContinentOutline(code);
      if (resolved && resolved.features && resolved.features.length) {
        return this._buildContinentPayload(item, resolved);
      }
    }
    return null;
  }

  async registerImported(payload, type, hostResult) {
    this._validatePreviewPayload(payload);
    const id = payload.featureId || payload.featureSignature;
    const prev = this.registry.get(id);
    const sourceId = payload.sourceId || payload.sourceName || '';
    let sourcePath = prev && prev.sourcePath || null;
    if (payload._forcePersist || this._shouldPersistPayload(type, sourceId)) {
      sourcePath = await this._persistPayload(id, payload);
    }
    const descriptor = {
      id, type, name: payload.displayName || payload.layerName || id,
      sourceId: payload.sourceId || payload.sourceName || '',
      featureSignature: payload.featureSignature || id,
      layerName: payload.layerName || id,
      visible: prev ? prev.visible !== false : true,
      colorLocked: prev ? prev.colorLocked === true : false,
      hostPresent: true, previewPayload: payload,
      sourcePath, bounds: this._boundsFromPayload(payload),
      anchor: payload.anchor && Number.isFinite(payload.anchor.lat) ? payload.anchor : this._anchorFromPayload(payload),
      ae: hostResult || null
    };
    this.registry.upsert(descriptor);
    (this.app && this.app.compositionController && this.app.compositionController.scheduleSave());
    return descriptor;
  }

  async registerPreview(payload, type) {
    this._assertFeatureMutationAllowed();
    this._validatePreviewPayload(payload);
    const id = payload.featureId || payload.featureSignature;
    const existing = this.registry.get(id);
    const sourceId = payload.sourceId || payload.sourceName || '';
    let sourcePath = existing && existing.sourcePath || null;
    if (payload._forcePersist || this._shouldPersistPayload(type, sourceId)) {
      sourcePath = await this._persistPayload(id, payload);
    }
    const descriptor = {
      id, type, name: payload.displayName || payload.layerName || id,
      sourceId: payload.sourceId || payload.sourceName || '',
      featureSignature: payload.featureSignature || id,
      layerName: payload.layerName || id,
      visible: existing ? existing.visible !== false : true,
      colorLocked: existing ? existing.colorLocked === true : false,
      hostPresent: false, previewPayload: payload,
      sourcePath, bounds: this._boundsFromPayload(payload),
      anchor: payload.anchor && Number.isFinite(payload.anchor.lat) ? payload.anchor : this._anchorFromPayload(payload),
      ae: null
    };
    this.registry.upsert(descriptor);
    return descriptor;
  }

  async importPreviewToAE(id) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const compId = this.app.compositionController
        ? await this.app.compositionController.resolveActiveMapTarget()
        : this.app.activeCompId;
      if (!compId) throw new Error('Create or open an OpenGeo composition first.');
      const item = this.registry.get(id);
      if (!item) throw new Error('The selected preview map no longer exists.');
      let payload = item.previewPayload;
      if (!payload && item.sourcePath) payload = await this._readManagedPayload(item.sourcePath, item.id);
      if (!payload) throw new Error('Preview geometry is unavailable and cannot be drawn in AE.');
      const result = await this._drawPayloadInCurrentComp(payload, item.type, compId);
      if (!result.registryDeferred) {
        globalEventBus.emit('toast:show', { message: `${item.name} was drawn in After Effects.`, type: 'success' });
      }
      return result;
    });
  }

  /**
   * Single transaction boundary for every vector entry point. The target
   * composition is captured once; a late host response can never register its
   * feature in a composition that became active while AE was drawing.
   */
  async drawPayloadInAE(payload, type) {
    this._validatePreviewPayload(payload);
    const id = String(payload.featureId || payload.featureSignature);
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const compId = this.app.activeCompId;
      if (!compId) throw new Error('Create or open an OpenGeo composition first.');
      return this._drawPayloadInCurrentComp(payload, type, compId);
    });
  }

  async _drawPayloadInCurrentComp(payload, type, compId) {
    this._validatePreviewPayload(payload);
    if (this.app.activeCompId !== compId) throw new Error('The active composition changed before vector import.');
    const lblCtx = this.app && this.app.systemContext && this.app.systemContext.labels;
    const palCtx = this.app && this.app.systemContext && this.app.systemContext.palette;
    if (lblCtx && typeof lblCtx.getProfile === 'function') {
      const catId = type === 'route' ? 'routeEndpoint' : (type === 'path' ? 'pathStop' : 'region');
      if (!payload.labelProfile) payload.labelProfile = lblCtx.getProfile(catId);
      if ((type === 'route' || type === 'path') && !payload.hudProfile) payload.hudProfile = lblCtx.getProfile('routeHud');
    }
    if (palCtx && typeof palCtx.getTokens === 'function' && typeof ColorPaletteCatalog !== 'undefined') {
      const pt = palCtx.getTokens();
      const strictPal = typeof palCtx.isStrictEnforcement === 'function' ? palCtx.isStrictEnforcement() : true;
      if ((strictPal || !payload.plateBg) && pt.plateBg) payload.plateBg = ColorPaletteCatalog.hexToRgb01Alpha(pt.plateBg, 1, '#0b0f17');
      if ((strictPal || !payload.plateText) && pt.plateText) payload.plateText = ColorPaletteCatalog.hexToRgb01Alpha(pt.plateText, 1, '#ffffff');
      if (type !== 'route' && type !== 'path' && (strictPal || !payload.labelColor) && Array.isArray(payload.plateText)) {
        payload.labelColor = payload.plateText.slice(0, 3);
      }
    }
    // Persist managed geometry before handing work to AE. If the user changes
    // compositions during the host call, reconciliation can still recover the
    // original composition's descriptor from managed storage.
    if (payload._forcePersist || this._shouldPersistPayload(type, payload.sourceId || payload.sourceName || '')) {
      await this._persistPayload(payload.featureId || payload.featureSignature, payload);
    }
    const jobId = this.app.jobManager && this.app.jobManager.startJob('feature_vector_import');
    if (!jobId) throw new Error('Could not start the vector import job.');
    let timedOut = false;
    try {
      const tempFile = this.app.jobManager.createTempFile(jobId, '.json');
      await this.fs.promises.writeFile(tempFile, JSON.stringify(payload), 'utf8');
      const result = await this.app.aeBridge.invoke('vector.import', {
        compId, filePath: tempFile, layerName: payload.layerName,
        featureSignature: payload.featureSignature
      }, { timeoutMs: 120000 });
      if (this.app.activeCompId !== compId) {
        return Object.assign({}, result || {}, { registryDeferred: true, compId });
      }
      await this.registerImported(payload, type, result);
      return Object.assign({}, result || {}, { registryDeferred: false, compId });
    } catch (drawErr) {
      if (drawErr && drawErr.code === 'BRIDGE_TIMEOUT') timedOut = true;
      throw drawErr;
    } finally {
      if (timedOut) {
        const cleanupTimer = setTimeout(() => {
          try { this.app.jobManager.finishJob(jobId); } catch (_e) {}
        }, 15000);
        if (cleanupTimer && typeof cleanupTimer.unref === 'function') cleanupTimer.unref();
      } else {
        this.app.jobManager.finishJob(jobId);
      }
    }
  }

  async hydrate(items, preservedPayloadsOrOptions = null) {
    const preservedPayloads = (preservedPayloadsOrOptions && preservedPayloadsOrOptions.preservedPayloads)
      ? preservedPayloadsOrOptions.preservedPayloads
      : preservedPayloadsOrOptions;
    const revision = ++this._hydrateRevision;
    const compId = this.app.activeCompId || null;
    this.registry.replaceAll(items || [], { silent: true });
    const current = this.registry.list();
    const previews = {};
    const attemptedPreviewIds = new Set();
    for (let index = 0; index < current.length; index++) {
      const item = current[index];
      attemptedPreviewIds.add(item.id);
      let payload = await this._resolveItemPreviewPayload(item);
      if (!payload && preservedPayloads && preservedPayloads[item.id]) {
        payload = preservedPayloads[item.id];
      }
      if (revision !== this._hydrateRevision || this.app.activeCompId !== compId) return false;
      previews[item.id] = payload;
    }
    for (let index = 0; index < current.length; index++) this.registry.attachPreview(current[index].id, previews[current[index].id], { silent: true });
    await this.reconcileHost({ compId, hydrateRevision: revision });
    if (revision !== this._hydrateRevision || this.app.activeCompId !== compId) return false;
    // Resolve preview payloads for any newly discovered host features not already hydrated
    const postReconcile = this.registry.list();
    for (let index = 0; index < postReconcile.length; index++) {
      const item = postReconcile[index];
      if (!item.previewPayload && !attemptedPreviewIds.has(item.id)) {
        const discoveredPayload = await this._resolveItemPreviewPayload(item);
        if (revision !== this._hydrateRevision || this.app.activeCompId !== compId) return false;
        if (discoveredPayload) {
          this.registry.attachPreview(item.id, discoveredPayload, { silent: true });
        }
      }
    }
    // Publish one settled hydration snapshot after preview loading and host
    // reconciliation so the panel never renders an intermediate stale state.
    this.registry.replaceAll(this.registry.list());
    (this.app && this.app.previewController && this.app.previewController.scheduleRender());
    return true;
  }

  async reconcileHost(options = {}) {
    const compId = options.compId === undefined ? this.app.activeCompId : options.compId;
    if (!compId) return true;
    let response;
    try {
      await this.app.aeBridge.invoke('feature.normalizeControls', { compId });
    } catch (normalizationError) {
      // A stale in-memory Host may not know the migration command until AE is
      // restarted. Keep read-only reconciliation available in that session.
      console.warn('[FeatureManager] Vector control normalization deferred:', normalizationError.message);
    }
    try { response = await this.app.aeBridge.invoke('feature.list', { compId }); }
    catch (error) { console.warn('[FeatureManager] Host reconciliation deferred:', error.message); return false; }
    if (this.app.activeCompId !== compId || (options.hydrateRevision && options.hydrateRevision !== this._hydrateRevision)) return false;
    const hostItems = response && Array.isArray(response.features) ? response.features : [];
    const seen = {};
    for (let index = 0; index < hostItems.length; index++) {
      const host = hostItems[index];
      seen[host.id] = true;
      if (this._featureOperations && this._featureOperations.has(host.id)) continue;
      if (this.registry.get(host.id)) this.registry.setHostState(host.id, host, { silent: true });
      else {
        const type = this.typeRegistry && typeof this.typeRegistry.resolveTypeById === 'function'
          ? this.typeRegistry.resolveTypeById(host.id)
          : (host.id.indexOf('country-') === 0
              ? 'country'
              : (host.id.indexOf('continent-') === 0
                  ? 'continent'
                  : (host.id.indexOf('route-') === 0
                      ? 'route'
                      : (host.id.indexOf('path-') === 0
                          ? 'path'
                          : (host.id.indexOf('pin-') === 0
                              ? 'pin'
                              : (host.id.indexOf('geojson-') === 0 ? 'geojson' : 'unmanaged'))))));
        const sourceId = this.typeRegistry && typeof this.typeRegistry.extractSourceId === 'function'
          ? this.typeRegistry.extractSourceId(type, host.id)
          : (type === 'country'
              ? host.id.substring('country-'.length)
              : (type === 'continent' ? host.id.substring('continent-'.length) : ''));
        const sourcePath = this._shouldPersistPayload(type, sourceId) ? this._getPayloadPath(host.id) : null;
        this.registry.upsert({ id: host.id, type, name: host.name || host.id, sourceId, sourcePath, visible: host.visible, hostPresent: true, wasHostPresent: true, ae: host }, { silent: true });
      }
      const existingItem = this.registry.get(host.id);
      if (existingItem && typeof host.followTheme === 'boolean') {
        this.registry.setColorLocked(host.id, !host.followTheme, { silent: true });
      }
      if (existingItem && existingItem.previewPayload && host.liveStyle && host.followTheme === false) {
        const ls = host.liveStyle;
        const pCopy = Object.assign({}, existingItem.previewPayload);
        if (Array.isArray(ls.fillColor)) pCopy.fillColor = ls.fillColor.slice();
        if (Array.isArray(ls.strokeColor)) pCopy.strokeColor = ls.strokeColor.slice();
        if (Number.isFinite(ls.fillOpacity)) pCopy.fillOpacity = ls.fillOpacity;
        if (Number.isFinite(ls.strokeWidth)) pCopy.strokeWidth = ls.strokeWidth;
        if (Array.isArray(pCopy.layers)) {
          pCopy.layers = pCopy.layers.map(l => Object.assign({}, l, {
            fillColor: Array.isArray(ls.fillColor) && !l.perFeatureStyle ? ls.fillColor.slice() : l.fillColor,
            strokeColor: Array.isArray(ls.strokeColor) ? ls.strokeColor.slice() : l.strokeColor,
            fillOpacity: Number.isFinite(ls.fillOpacity) && !l.perFeatureStyle ? ls.fillOpacity : l.fillOpacity
          }));
        }
        this.registry.attachPreview(host.id, pCopy, { silent: true });
      } else if (existingItem && existingItem.type === 'pin' && host.livePinColor && host.followTheme === false) {
        const nextPinMeta = Object.assign({}, existingItem.pinMeta || {}, { color: host.livePinColor });
        this.registry.upsert(Object.assign({}, existingItem, { pinMeta: nextPinMeta }), { silent: true });
      }
      if (existingItem && !existingItem.previewPayload) {
        const adapterHydrated = this.typeRegistry && typeof this.typeRegistry.hydrateFromHost === 'function'
          ? this.typeRegistry.hydrateFromHost(existingItem.type, host, this)
          : null;
        if (adapterHydrated) {
          this.registry.attachPreview(host.id, adapterHydrated, { silent: true });
        } else if (host.routeMeta && host.routeMeta.routeState && typeof GeoRouteMath !== 'undefined' && typeof GeoRouteMath.buildRoutePayload === 'function') {
          try {
            const rs = Object.assign({}, host.routeMeta.routeState);
            const live = host.routeMeta.liveEffects || {};
            if (Number.isFinite(live.curvature)) {
              if (rs.arcMode === 'arch3d') rs.archCurvature = live.curvature;
              else rs.curveBend = live.curvature;
            }
            if (Number.isFinite(live.archTilt)) rs.archTilt = live.archTilt;
            if (Number.isFinite(live.strokeWidth) && live.strokeWidth > 0) rs.strokeWidth = live.strokeWidth;
            if (live.strokeColorHex) rs.color = live.strokeColorHex;
            if (host.routeMeta.startDisc && host.routeMeta.startDisc.discColorHex) rs.startDiscColor = host.routeMeta.startDisc.discColorHex;
            if (host.routeMeta.endDisc && host.routeMeta.endDisc.discColorHex) rs.endDiscColor = host.routeMeta.endDisc.discColorHex;
            if (Number.isFinite(live.labelCornerRadius)) {
              rs.labelCornerRadius = live.labelCornerRadius;
              rs.labelRounded = live.labelCornerRadius > 0;
            }
            if (Number.isFinite(live.labelRotation)) rs.labelRotation = live.labelRotation;
            if (typeof live.labelAutoOrient === 'boolean') rs.labelAutoOrient = live.labelAutoOrient;
            if (Number.isFinite(live.startLabelOffsetX)) rs.startLabelOffsetX = live.startLabelOffsetX;
            if (Number.isFinite(live.startLabelOffsetY)) rs.startLabelOffsetY = live.startLabelOffsetY;
            if (Number.isFinite(live.endLabelOffsetX)) rs.endLabelOffsetX = live.endLabelOffsetX;
            if (Number.isFinite(live.endLabelOffsetY)) rs.endLabelOffsetY = live.endLabelOffsetY;
            const recoveredPayload = GeoRouteMath.buildRoutePayload(rs);
            this.registry.attachPreview(host.id, recoveredPayload, { silent: true });
          } catch (_recErr) {}
        } else if (host.pathMeta && host.pathMeta.pathState && typeof GeoPathMath !== 'undefined' && typeof GeoPathMath.buildPathPayload === 'function') {
          try {
            const ps = Object.assign({}, host.pathMeta.pathState, { featureId: host.id });
            const liveP = host.pathMeta.liveEffects || {};
            if (Number.isFinite(liveP.strokeWidth) && liveP.strokeWidth > 0) ps.strokeWidth = liveP.strokeWidth;
            if (liveP.strokeColorHex) ps.color = liveP.strokeColorHex;
            if (Number.isFinite(liveP.labelCornerRadius)) {
              ps.labelCornerRadius = liveP.labelCornerRadius;
              ps.labelRounded = liveP.labelCornerRadius > 0;
            }
            if (Number.isFinite(liveP.labelRotation)) ps.labelRotation = liveP.labelRotation;
            if (typeof liveP.labelAutoOrient === 'boolean') ps.labelAutoOrient = liveP.labelAutoOrient;
            if (typeof liveP.standUpright === 'boolean') ps.standUpright = liveP.standUpright;
            if (Number.isFinite(liveP.turnSmoothing)) ps.turnSmoothing = liveP.turnSmoothing;
            if (Number.isFinite(liveP.vehicleAngleOffset)) ps.vehicleAngleOffset = liveP.vehicleAngleOffset;
            const recoveredPath = GeoPathMath.buildPathPayload(ps);
            this.registry.attachPreview(host.id, recoveredPath, { silent: true });
          } catch (_recPathErr) {}
        }
      }
    }
    this.registry.list().forEach(item => {
      if (this._featureOperations && this._featureOperations.has(item.id)) return;
      if (!seen[item.id]) {
        this.registry.setHostState(item.id, null, { silent: true });
      }
    });
    if (options.notify !== false && !options.hydrateRevision) {
      this.registry.replaceAll(this.registry.list());
      if (this.app && this.app.previewController && typeof this.app.previewController.scheduleRender === 'function') {
        (this.app && this.app.previewController && this.app.previewController.scheduleRender());
      }
    }
    return true;
  }

  async setFeatureColorLock(id, locked) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const item = this.registry.get(id);
      if (!item) return false;
      const nextLocked = Boolean(locked);
      this.registry.setColorLocked(id, nextLocked);
      const compId = this.app && this.app.activeCompId;
      const bridge = this.aeBridge || (this.app && this.app.aeBridge);
      if (item.hostPresent && compId && bridge) {
        try {
          await bridge.invoke('feature.setColorLock', { compId, featureId: id, locked: nextLocked });
        } catch (_lockErr) {}
      }
      if (this.app && this.app.compositionController && typeof this.app.compositionController.scheduleSave === 'function') {
        this.app.compositionController.scheduleSave();
      }
      return true;
    });
  }

  async setVisibility(id, visible) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const item = this.registry.get(id);
      if (!item) return false;
      const compId = this.app.activeCompId;
      if (item.hostPresent && compId && this.app && this.app.aeBridge) await this.app.aeBridge.invoke('feature.visibility', { compId, featureId: id, visible: !!visible });
      if (this.app.activeCompId !== compId || !this.registry.get(id)) return false;
      this.registry.setVisibility(id, visible);
      (this.app && this.app.compositionController && this.app.compositionController.scheduleSave());
      return true;
    });
  }

  async reorderFeatures(orderedIdsTopToBottom) {
    return this._queueFeatureOperation('__stack_order__', async () => {
      this._assertFeatureMutationAllowed();
      if (!this.registry || typeof this.registry.reorder !== 'function') return false;
      const updated = this.registry.reorder(orderedIdsTopToBottom);
      const finalIds = updated.map(item => item.id);
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
        globalEventBus.emit('overlay:changed');
      }
      const compId = this.app && this.app.activeCompId;
      const bridge = this.aeBridge || (this.app && this.app.aeBridge);
      if (compId && bridge && finalIds.length) {
        await bridge.invoke('feature.reorderStack', { compId, orderedIds: finalIds });
      }
      (this.app && this.app.compositionController && this.app.compositionController.scheduleSave());
      return true;
    });
  }

  async moveFeatureOrder(id, direction) {
    if (!this.registry || typeof this.registry.listTopFirst !== 'function') return false;
    const topFirst = this.registry.listTopFirst();
    const idx = topFirst.findIndex(item => item && item.id === id);
    if (idx === -1) return false;
    const delta = direction === 'up' ? -1 : (direction === 'down' ? 1 : 0);
    const targetIdx = idx + delta;
    if (!delta || targetIdx < 0 || targetIdx >= topFirst.length) return false;
    const ids = topFirst.map(item => item.id);
    const tmp = ids[idx];
    ids[idx] = ids[targetIdx];
    ids[targetIdx] = tmp;
    return this.reorderFeatures(ids);
  }

  async deleteFeature(id) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const item = this.registry.get(id);
      if (!item) return false;
      const compId = this.app.activeCompId;
      if (item.hostPresent && compId && this.app && this.app.aeBridge) await this.app.aeBridge.invoke('feature.delete', { compId, featureId: id });
      if (this.app.activeCompId !== compId || !this.registry.get(id)) return false;
      this.registry.remove(id);
      if (this._geoJsonSourceCache) {
        const cacheKey = this._getGeoJSONSourceCacheKey(id);
        this._geoJsonSourceCache.delete(cacheKey);
        this._geoJsonSourceCache.delete(String(id || '').trim());
      }
      // Keep managed GeoJSON payloads as recoverable local data for AE Undo.
      (this.app && this.app.compositionController && this.app.compositionController.scheduleSave());
      return true;
    });
  }

  async updateFeatureStyle(id, style = {}) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const item = this.registry.get(id);
      if (!item) return false;
      const compId = this.app.activeCompId;
      if (item.hostPresent && compId && this.app.aeBridge) {
        await this.app.aeBridge.invoke('feature.updateStyle', { compId, featureId: id, style });
      }
      const latest = this.registry.get(id);
      if (this.app.activeCompId !== compId || !latest) return false;

      if (latest.previewPayload) {
        const p = Object.assign({}, latest.previewPayload);
        if (Array.isArray(style.fillColor)) p.fillColor = style.fillColor.slice();
        if (Array.isArray(style.strokeColor)) p.strokeColor = style.strokeColor.slice();
        if (Array.isArray(style.labelColor)) { p.labelColor = style.labelColor.slice(0, 3); if (Array.isArray(p.labels)) p.labels = p.labels.map(lb => Object.assign({}, lb, { color: style.labelColor.slice(0, 3) })); }
        if (style.strokeWidth !== undefined && Number.isFinite(Number(style.strokeWidth))) {
          p.strokeWidth = Math.round(Math.max(0, Math.min(24, Number(style.strokeWidth))) * 100) / 100;
        }
        if (['center', 'outside', 'inside'].includes(style.strokeAlign)) p.strokeAlign = style.strokeAlign;
        if (['round', 'miter', 'bevel'].includes(style.strokeJoin)) p.strokeJoin = style.strokeJoin;
        if (['round', 'butt', 'projecting'].includes(style.strokeCap)) p.strokeCap = style.strokeCap;
        if (['solid', 'dashed', 'dotted'].includes(style.lineStyle)) p.lineStyle = style.lineStyle;
        if (typeof style.scaleStrokeWithZoom === 'boolean') {
          p.scaleStrokeWithZoom = style.scaleStrokeWithZoom;
        }
        const validOpacity = (style.fillOpacity !== undefined && Number.isFinite(Number(style.fillOpacity)))
          ? Math.max(0, Math.min(100, Number(style.fillOpacity)))
          : null;
        if (validOpacity !== null) {
          p.fillOpacity = validOpacity;
        }
        if (style.altitude !== undefined && Number.isFinite(Number(style.altitude))) {
          p.altitude = Math.max(-5000, Math.min(5000, Number(style.altitude)));
        }
        if (typeof style.showLabel === 'boolean') {
          p.showLabel = style.showLabel;
        }
        if (typeof style.standUpright === 'boolean') {
          p.standUpright = style.standUpright;
        }
        if (typeof style.animateReveal === 'boolean') {
          p.animateReveal = style.animateReveal;
        }
        if (style.revealDuration !== undefined && Number.isFinite(Number(style.revealDuration))) {
          p.revealDuration = Math.max(0.2, Math.min(30, Number(style.revealDuration)));
        }
        p.layers = (p.layers || []).map(layer => Object.assign({}, layer, {
          fillColor: Array.isArray(style.fillColor) ? style.fillColor.slice() : layer.fillColor,
          fillOpacity: validOpacity !== null ? validOpacity : layer.fillOpacity,
          strokeColor: Array.isArray(style.strokeColor) ? style.strokeColor.slice() : layer.strokeColor
        }));
        const nextItem = Object.assign({}, latest, { previewPayload: p });
        if (style.followTheme === false) nextItem.colorLocked = true;
        else if (style.followTheme === true) nextItem.colorLocked = false;
        try { const sp = await this._persistPayload(nextItem.id, p); if (sp) nextItem.sourcePath = sp; } catch (_pErr) {}
        this.registry.upsert(nextItem);
        if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
          globalEventBus.emit('overlay:changed');
        }
      }
      (this.app && this.app.compositionController && this.app.compositionController.scheduleSave());
      return true;
    });
  }

  async patchGeoJSONStylesLive(id, previewPayload, opts = {}) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const item = this.registry.get(id), compId = this.app.activeCompId;
      if (!item || !previewPayload || !Array.isArray(previewPayload.layers)) return false;
      const perLayer = {}, perGroup = {};
      for (const l of previewPayload.layers) {
        if (!l || !l.id) continue;
        perLayer[l.id] = { fillColor: Array.isArray(l.fillColor) ? l.fillColor.slice() : undefined, fillOpacity: l.fillOpacity !== undefined ? Number(l.fillOpacity) : undefined, strokeColor: Array.isArray(l.strokeColor) ? l.strokeColor.slice() : undefined, strokeWidth: l.strokeWidth !== undefined ? Number(l.strokeWidth) : undefined };
        if (l.perFeatureStyle === true && Array.isArray(l.features)) {
          perGroup[l.id] = l.features.map(f => ({ fillColor: Array.isArray(f.fillColor) ? f.fillColor.slice() : undefined, fillOpacity: f.fillOpacity !== undefined ? Number(f.fillOpacity) : undefined, strokeColor: Array.isArray(f.strokeColor) ? f.strokeColor.slice() : undefined, visible: f.visible !== undefined ? Boolean(f.visible) : undefined }));
        }
      }
      const style = {
        perLayer, perGroup,
        strokeAlign: ['center', 'outside', 'inside'].includes(opts.strokeAlign || previewPayload.strokeAlign) ? (opts.strokeAlign || previewPayload.strokeAlign) : undefined,
        strokeJoin: ['round', 'miter', 'bevel'].includes(opts.strokeJoin || previewPayload.strokeJoin) ? (opts.strokeJoin || previewPayload.strokeJoin) : undefined,
        showLabel: opts.showLabel !== undefined ? Boolean(opts.showLabel) : undefined,
        standUpright: opts.standUpright !== undefined ? Boolean(opts.standUpright) : undefined,
        labelColor: Array.isArray(opts.labelColor) ? opts.labelColor : undefined,
        plateBg: Array.isArray(opts.plateBg) ? opts.plateBg : (Array.isArray(previewPayload.plateBg) ? previewPayload.plateBg : undefined),
        plateText: Array.isArray(opts.plateText) ? opts.plateText : (Array.isArray(previewPayload.plateText) ? previewPayload.plateText : undefined),
        accentColor: Array.isArray(opts.accentColor) ? opts.accentColor : (Array.isArray(previewPayload.fillColor) ? previewPayload.fillColor : undefined)
      };
      if (item.hostPresent && compId && this.app.aeBridge) {
        const res = await this.app.aeBridge.invoke('feature.updateStyle', { compId, featureId: id, style });
        if (!res || Number(res.updated || 0) <= 0) return false;
      }
      const latest = this.registry.get(id);
      if (this.app.activeCompId !== compId || !latest) return false;
      const nextPayload = Object.assign({}, previewPayload, { featureId: id });
      const nextItem = Object.assign({}, latest, { name: nextPayload.displayName || latest.name, previewPayload: nextPayload });
      try { const sp = await this._persistPayload(nextItem.id, nextPayload); if (sp) nextItem.sourcePath = sp; } catch (_pErr) {}
      this.registry.upsert(nextItem);
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') globalEventBus.emit('overlay:changed');
      (this.app && this.app.compositionController && this.app.compositionController.scheduleSave());
      return true;
    });
  }


  async refresh() {
    const preservedPayloads = {};
    const existing = this.registry.list();
    for (let i = 0; i < existing.length; i++) {
      if (existing[i] && existing[i].previewPayload) {
        preservedPayloads[existing[i].id] = existing[i].previewPayload;
      }
    }
    await this.hydrate(this.registry.serialize(), preservedPayloads);
    (this.app && this.app.compositionController && this.app.compositionController.scheduleSave());
  }

  async getFeaturePayload(id) {
    const item = this.registry.get(id);
    if (!item) return null;
    if (item.previewPayload) return item.previewPayload;
    return this._resolveItemPreviewPayload(item);
  }


  async mergeFeaturesIntoBloc(featureIds, options = {}) {
    this._assertFeatureMutationAllowed();
    if (!Array.isArray(featureIds) || featureIds.length < 2) {
      throw new Error('Select at least 2 vector maps to merge.');
    }
    const compId = this.app.compositionController
      ? await this.app.compositionController.resolveActiveMapTarget()
      : this.app.activeCompId;
    if (!compId) throw new Error('Create or open an OpenGeo composition first.');

    const allGeoFeatures = [];
    const sourceNames = [];
    for (let i = 0; i < featureIds.length; i++) {
      const id = featureIds[i];
      const item = this.registry.get(id);
      if (!item) continue;
      sourceNames.push(item.name);
      const payload = await this.getFeaturePayload(id);
      if (!payload) continue;
      const feats = this.payloadToGeoJSONFeatures(payload, item);
      allGeoFeatures.push(...feats);
    }

    if (allGeoFeatures.length < 2) {
      throw new Error('Selected vector maps do not contain enough geometry to merge.');
    }

    const defaultTitle = `Merged: ${sourceNames.slice(0, 2).join(' + ')}${sourceNames.length > 2 ? ` (+${sourceNames.length - 2})` : ''}`;
    const blocName = (options.name && options.name.trim()) ? options.name.trim() : defaultTitle;
    const palT = this.app && this.app.systemContext && this.app.systemContext.palette && typeof this.app.systemContext.palette.getTokens === 'function' ? this.app.systemContext.palette.getTokens() : {};
    const blocColor = options.color || palT.primary || '#10b981';

    const validation = {
      ok: true,
      features: allGeoFeatures,
      data: { type: 'FeatureCollection', features: allGeoFeatures }
    };
    const importConfig = {
      mode: 'bloc',
      blocName: blocName,
      blocColor: blocColor,
      createLabels: options.createLabels !== false,
      autoSimplify: options.autoSimplify !== false,
      singleShape: options.singleShape !== false,
      selectedFeatures: allGeoFeatures
    };

    if (!this.app.vectorMapManager) throw new Error('VectorMapManager is unavailable.');
    const result = await this.app.vectorMapManager.drawGeoJSONInAE(validation, {
      name: blocName,
      importConfig
    });

    return Object.assign({ blocName, sourceNames, featureCount: allGeoFeatures.length }, result || {});
  }

  focusFeature(id) {
    const item = this.registry.get(id);
    if (!item) return false;
    if (item.bounds) this.app.viewport.fitBounds(item.bounds[0], item.bounds[1], item.bounds[2], item.bounds[3], 50);
    else if (item.anchor) this.app.viewport.setCenter(item.anchor.lat, item.anchor.lng);
    (this.app && this.app.previewController && this.app.previewController.triggerTileUpdate());
    return true;
  }

  dispose() {
    this._disposed = true;
    this._hydrateRevision++;
    if (this._geoJsonSourceCache) this._geoJsonSourceCache.clear();
    if (this._unsubscribe) {
      this._unsubscribe();
      this._unsubscribe = null;
    }
  }

  getGeoJSONFeatures() {
    if (!this.registry || typeof this.registry.list !== 'function') return [];
    const all = this.registry.list();
    const out = [];
    for (let i = all.length - 1; i >= 0; i--) {
      if (all[i] && all[i].type === 'geojson') out.push(all[i]);
    }
    return out;
  }


  async waitForIdle() {
    const pending = Array.from(this._featureOperations.values());
    if (!pending.length) return true;
    await Promise.all(pending.map(operation => Promise.resolve(operation).catch(() => null)));
    return true;
  }

  _assertFeatureMutationAllowed() {
    if (this.app.session && this.app.session.operations && this.app.session.operations.finalize === 'running') {
      const error = new Error('Vector layer changes are unavailable while Finalize is running.');
      error.code = 'FEATURE_MUTATION_DURING_FINALIZE';
      throw error;
    }
  }


  _buildCountryPayload(item, resolved) {
    const point = resolved.country.label || null;
    const latLng = point ? MercatorProjection.worldPointToLatLng(point[0], point[1], 10, 256) : null;
    const currentZoom = (this.app.session && this.app.session.mapState && Number.isFinite(this.app.session.mapState.compZoom))
      ? this.app.session.mapState.compZoom : 6;
    const pc = (this.app.vectorMapManager && typeof this.app.vectorMapManager._getActivePaletteColors === 'function')
      ? this.app.vectorMapManager._getActivePaletteColors()
      : { fill: [16 / 255, 185 / 255, 129 / 255, 1.0], stroke: [1.0, 1.0, 1.0, 1.0], label: [1.0, 1.0, 1.0], fillOpacity: 75, strokeWidth: 3 };
    const fOp = Number.isFinite(pc.fillOpacity) ? pc.fillOpacity : 75;
    const sW = Number.isFinite(pc.strokeWidth) ? pc.strokeWidth : 3;
    return {
      dataset: 'vectors/country-outlines-10m.json', selectionRule: 'country exterior rings only (international land borders + coastline; no EEZ)',
      featureId: item.id, featureSignature: item.featureSignature, layerName: item.layerName, displayName: item.name, sourceId: item.sourceId,
      strokeWidth: sW, strokeColor: pc.stroke.slice(), fillColor: pc.fill.slice(), fillOpacity: fOp, labelColor: pc.label.slice(),
      referenceZoom: currentZoom, anchor: latLng ? { lat: latLng.lat, lng: latLng.lng, point } : null, features: resolved.features,
      layers: [{ id: 'country-outline', title: 'COUNTRY OUTLINE', isClosed: true, features: resolved.features, fillColor: pc.fill.slice(), fillOpacity: fOp, strokeColor: pc.stroke.slice(), strokeOpacity: 100 }],
      labels: point ? [{ name: item.name, point, color: pc.label.slice() }] : []
    };
  }

  _buildContinentPayload(item, resolved) {
    const point = resolved.continent.label || null;
    const latLng = point && typeof MercatorProjection !== 'undefined' ? MercatorProjection.worldPointToLatLng(point[0], point[1], 10, 256) : null;
    const currentZoom = (this.app.session && this.app.session.mapState && Number.isFinite(this.app.session.mapState.compZoom)) ? this.app.session.mapState.compZoom : 3;
    const pc = (this.app.vectorMapManager && typeof this.app.vectorMapManager._getActivePaletteColors === 'function')
      ? this.app.vectorMapManager._getActivePaletteColors()
      : { fill: [16 / 255, 185 / 255, 129 / 255, 1.0], stroke: [1.0, 1.0, 1.0, 1.0], label: [1.0, 1.0, 1.0], fillOpacity: 75, strokeWidth: 3 };
    const fOp = Number.isFinite(pc.fillOpacity) ? pc.fillOpacity : 75;
    const sW = Number.isFinite(pc.strokeWidth) ? pc.strokeWidth : 3;
    return {
      dataset: `vectors/continents/${resolved.continent.code}.json`, selectionRule: 'continent unified landmass exterior rings (no internal country borders)',
      featureId: item.id, featureSignature: item.featureSignature, layerName: item.layerName, displayName: item.name, sourceId: item.sourceId,
      referenceZoom: currentZoom, anchor: latLng ? { lat: latLng.lat, lng: latLng.lng, point } : null,
      strokeWidth: sW, strokeColor: pc.stroke.slice(), fillColor: pc.fill.slice(), fillOpacity: fOp, labelColor: pc.label.slice(),
      features: resolved.features, provenance: resolved.provenance,
      layers: [{ id: 'continent-outline', title: 'CONTINENT OUTLINE', isClosed: true, features: resolved.features, fillColor: pc.fill.slice(), fillOpacity: fOp, strokeColor: pc.stroke.slice(), strokeOpacity: 100 }],
      labels: point ? [{ name: item.name, point, color: pc.label.slice() }] : []
    };
  }


  _queueFeatureOperation(id, callback) {
    const key = String(id || '');
    const previous = this._featureOperations.get(key) || Promise.resolve();
    const operation = previous.catch(() => {}).then(() => {
      if (this._disposed) throw new Error('Feature manager is disposed.');
      return callback();
    });
    let tracked = null;
    tracked = operation.finally(() => {
      if (this._featureOperations.get(key) === tracked) this._featureOperations.delete(key);
    });
    this._featureOperations.set(key, tracked);
    return tracked;
  }


}

if (typeof FeatureLivePatchBridge !== 'undefined') Object.assign(FeatureManager.prototype, FeatureLivePatchBridge);
if (typeof FeatureGeometryConverter !== 'undefined') Object.assign(FeatureManager.prototype, FeatureGeometryConverter);
if (typeof FeatureStorageService !== 'undefined') Object.assign(FeatureManager.prototype, FeatureStorageService);

if (typeof module !== 'undefined' && module.exports) module.exports = FeatureManager;
if (typeof window !== 'undefined') window.FeatureManager = FeatureManager;
