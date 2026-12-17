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
          if (this.app && typeof this.app._schedulePreviewRender === 'function') {
            this.app._schedulePreviewRender();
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
    const sourceId = payload.sourceId || payload.sourceName || '';
    let sourcePath = null;
    if (this.storageDir && this._shouldPersistPayload(type, sourceId)) {
      sourcePath = await this._persistPayload(id, payload);
    }
    const descriptor = {
      id, type, name: payload.displayName || payload.layerName || id,
      sourceId: payload.sourceId || payload.sourceName || '',
      featureSignature: payload.featureSignature || id,
      layerName: payload.layerName || id,
      visible: true, hostPresent: true, previewPayload: payload,
      sourcePath, bounds: this._boundsFromPayload(payload),
      anchor: payload.anchor && Number.isFinite(payload.anchor.lat) ? payload.anchor : this._anchorFromPayload(payload),
      ae: hostResult || null
    };
    this.registry.upsert(descriptor);
    this.app._scheduleMetadataSave();
    return descriptor;
  }

  async registerPreview(payload, type) {
    this._assertFeatureMutationAllowed();
    this._validatePreviewPayload(payload);
    const id = payload.featureId || payload.featureSignature;
    const existing = this.registry.get(id);
    const sourceId = payload.sourceId || payload.sourceName || '';
    let sourcePath = existing && existing.sourcePath || null;
    if (this.storageDir && this._shouldPersistPayload(type, sourceId)) {
      sourcePath = await this._persistPayload(id, payload);
    }
    const descriptor = {
      id, type, name: payload.displayName || payload.layerName || id,
      sourceId: payload.sourceId || payload.sourceName || '',
      featureSignature: payload.featureSignature || id,
      layerName: payload.layerName || id,
      visible: true, hostPresent: false, previewPayload: payload,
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
      if (!payload.plateBg && pt.plateBg) payload.plateBg = ColorPaletteCatalog.hexToRgb01Alpha(pt.plateBg, 1, '#0b0f17');
      if (!payload.plateText && pt.plateText) payload.plateText = ColorPaletteCatalog.hexToRgb01Alpha(pt.plateText, 1, '#ffffff');
    }
    // Persist managed geometry before handing work to AE. If the user changes
    // compositions during the host call, reconciliation can still recover the
    // original composition's descriptor from managed storage.
    if (this._shouldPersistPayload(type, payload.sourceId || payload.sourceName || '')) {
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
    this.app._schedulePreviewRender();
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
      if (this.app && typeof this.app._schedulePreviewRender === 'function') {
        this.app._schedulePreviewRender();
      }
    }
    return true;
  }

  async setVisibility(id, visible) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const item = this.registry.get(id);
      if (!item) return false;
      const compId = this.app.activeCompId;
      if (item.hostPresent) await this.app.aeBridge.invoke('feature.visibility', { compId, featureId: id, visible: !!visible });
      if (this.app.activeCompId !== compId || !this.registry.get(id)) return false;
      this.registry.setVisibility(id, visible);
      this.app._scheduleMetadataSave();
      return true;
    });
  }

  async deleteFeature(id) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const item = this.registry.get(id);
      if (!item) return false;
      const compId = this.app.activeCompId;
      if (item.hostPresent) await this.app.aeBridge.invoke('feature.delete', { compId, featureId: id });
      if (this.app.activeCompId !== compId || !this.registry.get(id)) return false;
      this.registry.remove(id);
      if (this._geoJsonSourceCache) {
        const cacheKey = this._getGeoJSONSourceCacheKey(id);
        this._geoJsonSourceCache.delete(cacheKey);
        this._geoJsonSourceCache.delete(String(id || '').trim());
      }
      // Keep managed GeoJSON payloads as recoverable local data for AE Undo.
      this.app._scheduleMetadataSave();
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
          p.strokeWidth = Math.max(0, Math.min(24, Number(style.strokeWidth)));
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
        if (this.storageDir) {
          try { nextItem.sourcePath = await this._persistPayload(nextItem.id, p); } catch (_pErr) {}
        }
        this.registry.upsert(nextItem);
        if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
          globalEventBus.emit('overlay:changed');
        }
      }
      this.app._scheduleMetadataSave();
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
          perGroup[l.id] = l.features.map(f => ({ fillColor: Array.isArray(f.fillColor) ? f.fillColor.slice() : undefined, fillOpacity: f.fillOpacity !== undefined ? Number(f.fillOpacity) : undefined, strokeColor: Array.isArray(f.strokeColor) ? f.strokeColor.slice() : undefined }));
        }
      }
      const style = { perLayer, perGroup, showLabel: opts.showLabel !== undefined ? Boolean(opts.showLabel) : undefined, standUpright: opts.standUpright !== undefined ? Boolean(opts.standUpright) : undefined, labelColor: Array.isArray(opts.labelColor) ? opts.labelColor : undefined };
      if (item.hostPresent && compId && this.app.aeBridge) {
        const res = await this.app.aeBridge.invoke('feature.updateStyle', { compId, featureId: id, style });
        if (!res || Number(res.updated || 0) <= 0) return false;
      }
      const latest = this.registry.get(id);
      if (this.app.activeCompId !== compId || !latest) return false;
      const nextPayload = Object.assign({}, previewPayload, { featureId: id });
      const nextItem = Object.assign({}, latest, { name: nextPayload.displayName || latest.name, previewPayload: nextPayload });
      if (this.storageDir) { try { nextItem.sourcePath = await this._persistPayload(nextItem.id, nextPayload); } catch (_pErr) {} }
      this.registry.upsert(nextItem);
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') globalEventBus.emit('overlay:changed');
      this.app._scheduleMetadataSave();
      return true;
    });
  }

  async patchRouteLive(id, routeState) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const item = this.registry.get(id);
      if (!item || typeof GeoRouteMath === 'undefined') return false;
      const compId = this.app.activeCompId;
      const nextState = Object.assign({}, routeState, { featureId: id });
      const payload = GeoRouteMath.buildRoutePayload(nextState);

      if (item.hostPresent && compId && this.app.aeBridge) {
        const curvature = payload.arcMode === 'arch3d' ? payload.archCurvature : (payload.arcMode === 'line' ? 0 : payload.curveBend);
        const sn = payload.routeNodes && payload.routeNodes.start, en = payload.routeNodes && payload.routeNodes.end;
        await this.app.aeBridge.invoke('route.patchLive', {
          compId, featureId: id,
          patch: {
            curvature, archTilt: payload.archTilt, strokeColor: payload.strokeColor, strokeWidth: payload.strokeWidth,
            standUpright: payload.standUpright, labelAutoOrient: payload.labelAutoOrient,
            labelCornerRadius: payload.labelRounded === false ? 0 : payload.labelCornerRadius,
            labelPaddingX: payload.labelPaddingX, labelPaddingY: payload.labelPaddingY, labelBgOpacity: payload.labelBgOpacity, labelRotation: payload.labelRotation,
            startLabelOffsetX: sn ? sn.labelOffsetX : 0, startLabelOffsetY: sn ? sn.labelOffsetY : 0,
            endLabelOffsetX: en ? en.labelOffsetX : 0, endLabelOffsetY: en ? en.labelOffsetY : 0,
            showStartDisc: sn ? sn.showDisc : true, startDiscSize: sn ? sn.discSize : 18, startDiscColor: sn ? sn.discColor : undefined, showStartLabel: sn ? sn.showLabel : true,
            showEndDisc: en ? en.showDisc : true, endDiscSize: en ? en.discSize : 18, endDiscColor: en ? en.discColor : undefined, showEndLabel: en ? en.showLabel : true,
            startName: sn ? sn.name : undefined, endName: en ? en.name : undefined, headSize: payload.headSize, revealDuration: payload.revealDuration, autoShy: payload.autoShy,
            actorColor: Array.isArray(payload.actorColor) ? payload.actorColor : undefined,
            rimStrokeColor: Array.isArray(payload.rimStrokeColor) ? payload.rimStrokeColor : undefined,
            plateBg: Array.isArray(routeState && routeState.plateBg) ? routeState.plateBg : payload.plateBg,
            plateText: Array.isArray(routeState && routeState.plateText) ? routeState.plateText : payload.plateText,
            routeState: payload.routeState
          }
        });
      }
      if (this.app.activeCompId !== compId || !this.registry.get(id)) return false;
      this.registry.attachPreview(id, payload, { silent: false });
      if (this.storageDir) { try { await this._persistPayload(id, payload); } catch (_pErr) {} }
      this.app._schedulePreviewRender();
      this.app._scheduleMetadataSave();
      return true;
    });
  }

  async duplicateRoute(id) {
    const item = this.registry.get(id);
    if (!item || item.type !== 'route' || typeof GeoRouteMath === 'undefined') return null;
    const baseState = (item.previewPayload && item.previewPayload.routeState)
      ? Object.assign({}, item.previewPayload.routeState)
      : null;
    if (!baseState) return null;
    const copyName = `${baseState.name || item.name || 'Route'} (Copy)`.slice(0, 80);
    const uniqueId = `route-copy-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`;
    const payload = GeoRouteMath.buildRoutePayload(Object.assign({}, baseState, {
      featureId: uniqueId,
      name: copyName
    }));
    if (this.app.activeCompId) {
      await this.drawPayloadInAE(payload, 'route');
    } else {
      await this.registerPreview(payload, 'route');
    }
    return payload;
  }

  async selectRouteInAE(id) {
    const compId = this.app && this.app.activeCompId;
    if (!compId || !this.app.aeBridge) return null;
    return this.app.aeBridge.invoke('route.select', { compId, featureId: id });
  }

  async staggerRoutes(featureIds, gapSeconds = 0.4) {
    const compId = this.app && this.app.activeCompId;
    if (!compId || !this.app.aeBridge || !Array.isArray(featureIds) || !featureIds.length) return null;
    return this.app.aeBridge.invoke('route.stagger', { compId, featureIds, gapSeconds });
  }

  async flyCameraAlongRoute(routeState, options = {}) {
    const compId = this.app && this.app.activeCompId;
    if (!compId || !this.app.aeBridge) {
      throw new Error('Create or open an OpenGeo composition first.');
    }
    if (typeof GeoRouteMath === 'undefined' || typeof GeoRouteMath.computeCameraFlyoverKeyframes !== 'function') {
      throw new Error('GeoRouteMath camera flyover engine unavailable.');
    }
    const keyframes = GeoRouteMath.computeCameraFlyoverKeyframes(routeState, options);
    if (!keyframes.length) {
      throw new Error('Invalid route coordinates for camera flyover.');
    }
    return this.app.aeBridge.invoke('route.flyCamera', { compId, keyframes });
  }

  async drawBatchRoutes(payloads, staggerGapSeconds = 0.25) {
    if (!Array.isArray(payloads) || !payloads.length) return [];
    const createdIds = [];
    for (let i = 0; i < payloads.length; i++) {
      const payload = payloads[i];
      if (!payload) continue;
      if (this.app && this.app.activeCompId) {
        await this.drawPayloadInAE(payload, 'route');
      } else {
        await this.registerPreview(payload, 'route');
      }
      if (payload.featureId) createdIds.push(payload.featureId);
    }
    if (this.app && this.app.activeCompId && createdIds.length >= 2 && staggerGapSeconds >= 0) {
      try {
        await this.staggerRoutes(createdIds, staggerGapSeconds);
      } catch (_staggerErr) {}
    }
    return createdIds;
  }

  async patchPathLive(id, payload) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const item = this.registry.get(id);
      if (!item || !payload) return false;
      const compId = this.app.activeCompId;
      if (item.hostPresent && compId && this.app.aeBridge) {
        const stopList = Array.isArray(payload.pathStops) ? payload.pathStops : (Array.isArray(payload.stops) ? payload.stops : null);
        await this.app.aeBridge.invoke('path.patchLive', {
          compId, featureId: id,
          patch: {
            strokeColor: payload.strokeColor, strokeWidth: payload.strokeWidth, turnSmoothing: payload.turnSmoothing,
            vehicleAngleOffset: payload.vehicleAngleOffset, vehicleSize: payload.vehicleSize, vehicleColor: payload.vehicleColor,
            standUpright: payload.standUpright, labelAutoOrient: payload.labelAutoOrient,
            labelCornerRadius: payload.labelRounded === false ? 0 : payload.labelCornerRadius,
            labelPaddingX: payload.labelPaddingX, labelPaddingY: payload.labelPaddingY, labelBgOpacity: payload.labelBgOpacity, labelRotation: payload.labelRotation,
            autoShy: payload.autoShy,
            plateBg: Array.isArray(payload.plateBg) ? payload.plateBg : undefined,
            plateText: Array.isArray(payload.plateText) ? payload.plateText : undefined,
            stops: stopList ? stopList.map(st => ({ name: st.name, discColor: st.discColor, discSize: st.discSize, showDisc: st.showDisc, showLabel: st.showLabel })) : undefined,
            pathState: payload.pathState
          }
        });
      }
      if (this.app.activeCompId !== compId || !this.registry.get(id)) return false;
      this.registry.attachPreview(id, payload, { silent: false });
      if (this.storageDir) { try { await this._persistPayload(id, payload); } catch (_pErr) {} }
      this.app._schedulePreviewRender();
      this.app._scheduleMetadataSave();
      return true;
    });
  }

  async duplicatePath(id) {
    const item = this.registry.get(id);
    if (!item || item.type !== 'path' || typeof GeoPathMath === 'undefined') return null;
    const baseState = (item.previewPayload && item.previewPayload.pathState)
      ? JSON.parse(JSON.stringify(item.previewPayload.pathState))
      : null;
    if (!baseState) return null;
    const copyName = `${baseState.name || item.name || 'Road Route'} (Copy)`.slice(0, 80);
    const uniqueId = `path-copy-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`;
    const payload = GeoPathMath.buildPathPayload(Object.assign({}, baseState, {
      featureId: uniqueId,
      name: copyName
    }));
    if (this.app.activeCompId) {
      await this.drawPayloadInAE(payload, 'path');
    } else {
      await this.registerPreview(payload, 'path');
    }
    return payload;
  }

  async selectPathInAE(id) {
    const compId = this.app && this.app.activeCompId;
    if (!compId || !this.app.aeBridge) return null;
    return this.app.aeBridge.invoke('path.select', { compId, featureId: id });
  }

  async staggerPaths(featureIds, gapSeconds = 0.5) {
    const compId = this.app && this.app.activeCompId;
    if (!compId || !this.app.aeBridge || !Array.isArray(featureIds) || !featureIds.length) return null;
    return this.app.aeBridge.invoke('path.stagger', { compId, featureIds, gapSeconds });
  }

  async flyCameraAlongPath(keyframes) {
    const compId = this.app && this.app.activeCompId;
    if (!compId || !this.app.aeBridge) {
      throw new Error('Create or open an OpenGeo composition first.');
    }
    if (!Array.isArray(keyframes) || !keyframes.length) {
      throw new Error('Invalid ground path coordinates for Chase Camera.');
    }
    return this.app.aeBridge.invoke('path.flyCamera', { compId, keyframes });
  }

  async applyPaletteToComposition(palette, scope = {}) {
    const svc = this.app && this.app.colorPaletteService;
    return svc && typeof svc.applyToComposition === 'function' ? svc.applyToComposition(this.app, palette, scope) : { updated: 0, skipped: 0 };
  }

  registerPin(pinSpec = {}) {
    const id = String(pinSpec.featureId || `pin-${Date.now().toString(36)}`).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 160);
    const lat = Number(pinSpec.lat) || 0;
    const lng = Number(pinSpec.lng) || 0;
    const name = String(pinSpec.name || 'Spatial Pin').slice(0, 160);
    const pt = (typeof MercatorProjection !== 'undefined' && MercatorProjection.latLngToWorldPoint)
      ? MercatorProjection.latLngToWorldPoint(lat, lng, 10, 256)
      : { x: ((lng + 180) / 360) * 262144, y: 131072 };
    const r = 18;
    const ring = [
      [pt.x - r, pt.y - r], [pt.x + r, pt.y - r],
      [pt.x + r, pt.y + r], [pt.x - r, pt.y + r], [pt.x - r, pt.y - r]
    ];
    const palCtx = this.app && this.app.systemContext && this.app.systemContext.palette;
    const palTok = palCtx && typeof palCtx.getTokens === 'function' ? palCtx.getTokens() : {};
    const toRgb4 = (c, fb) => { const h = String(c || '').replace('#', ''); return /^[0-9a-fA-F]{6}$/.test(h) ? [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255, 1.0] : fb; };
    const pinColorHex = pinSpec.color || palTok.primary || '#1473e6';
    const rgb = toRgb4(pinColorHex, [0.08, 0.45, 0.9, 1.0]);
    const strokeRgb = Array.isArray(pinSpec.strokeColor) ? pinSpec.strokeColor.slice() : toRgb4(pinSpec.strokeColor || palTok.stroke, [1, 1, 1, 1]);
    const prev = this.registry.get(id);
    const descriptor = {
      id,
      type: 'pin',
      name,
      sourceId: `${lat.toFixed(4)},${lng.toFixed(4)}`,
      featureSignature: id,
      layerName: name,
      visible: prev ? prev.visible !== false : true,
      hostPresent: pinSpec.hostPresent !== false,
      anchor: { lat, lng },
      bounds: [lat - 0.1, lat + 0.1, lng - 0.1, lng + 0.1],
      pinMeta: {
        color: pinColorHex || (prev && prev.pinMeta && prev.pinMeta.color) || '#1473e6',
        altitude: Number.isFinite(Number(pinSpec.altitude)) ? Number(pinSpec.altitude) : ((prev && prev.pinMeta && prev.pinMeta.altitude) || 0),
        attachGraphic: pinSpec.attachGraphic !== undefined ? Boolean(pinSpec.attachGraphic) : (prev && prev.pinMeta ? prev.pinMeta.attachGraphic !== false : true),
        attachLabel: pinSpec.attachLabel !== undefined ? Boolean(pinSpec.attachLabel) : (prev && prev.pinMeta ? prev.pinMeta.attachLabel !== false : true),
        autoOrient: pinSpec.autoOrient !== undefined ? Boolean(pinSpec.autoOrient) : (prev && prev.pinMeta ? Boolean(prev.pinMeta.autoOrient) : false),
        animateMarkers: pinSpec.animateMarkers !== undefined ? Boolean(pinSpec.animateMarkers) : (prev && prev.pinMeta ? prev.pinMeta.animateMarkers !== false : true),
        pinDuration: Number.isFinite(Number(pinSpec.pinDuration)) ? Number(pinSpec.pinDuration) : ((prev && prev.pinMeta && prev.pinMeta.pinDuration) || 4),
        autoShy: pinSpec.autoShy !== undefined ? Boolean(pinSpec.autoShy) : (prev && prev.pinMeta ? prev.pinMeta.autoShy !== false : true),
        maintainScreenSize: pinSpec.maintainScreenSize !== undefined ? Boolean(pinSpec.maintainScreenSize) : (prev && prev.pinMeta ? prev.pinMeta.maintainScreenSize !== false : true),
        iconStyle: pinSpec.iconStyle || (prev && prev.pinMeta && prev.pinMeta.iconStyle) || 'teardrop'
      },
      previewPayload: {
        featureId: id,
        displayName: name,
        layerName: name,
        strokeWidth: 2.5,
        strokeColor: strokeRgb,
        fillColor: rgb,
        fillOpacity: 90,
        anchor: { lat, lng, point: [pt.x, pt.y] },
        layers: [{
          id: 'pin-marker',
          title: 'PIN',
          isClosed: true,
          features: [{ id, name, isClosed: true, rings: [ring] }],
          fillColor: rgb,
          fillOpacity: 90,
          strokeColor: strokeRgb,
          strokeOpacity: 100
        }]
      },
      ae: pinSpec.pinLayerId ? { controllerId: Number(pinSpec.pinLayerId) || null, layerCount: 1 } : (prev ? prev.ae : null)
    };
    const expectedCompId = this.app.activeCompId;
    const expectedDocId = this.app.session ? this.app.session.documentId : null;
    this.registry.upsert(descriptor);
    this._persistPayload(id, descriptor.previewPayload).then((persistedPath) => {
      if (!persistedPath) return;
      if (this.app.activeCompId !== expectedCompId) return;
      if (expectedDocId && this.app.session && this.app.session.documentId !== expectedDocId) return;
      const current = this.registry.get(id);
      if (current) {
        this.registry.upsert(Object.assign({}, current, { sourcePath: persistedPath }), { silent: true });
        this.app._scheduleMetadataSave();
      }
    }).catch(() => {});
    this.app._scheduleMetadataSave();
    return descriptor;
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
    this.app._scheduleMetadataSave();
  }

  async getFeaturePayload(id) {
    const item = this.registry.get(id);
    if (!item) return null;
    if (item.previewPayload) return item.previewPayload;
    return this._resolveItemPreviewPayload(item);
  }

  payloadToGeoJSONFeatures(payload, item = {}) {
    if (!payload || typeof payload !== 'object') return [];
    if (Array.isArray(payload.features) && payload.features.length && payload.features[0] && payload.features[0].geometry) {
      return payload.features;
    }
    const result = [];
    const layers = Array.isArray(payload.layers) ? payload.layers : [];
    for (let l = 0; l < layers.length; l++) {
      const layer = layers[l];
      const feats = Array.isArray(layer.features) ? layer.features : [];
      for (let f = 0; f < feats.length; f++) {
        const feat = feats[f];
        if (!feat || !Array.isArray(feat.rings) || !feat.rings.length) continue;
        const isClosed = feat.isClosed !== false && layer.isClosed !== false;
        if (!isClosed) {
          const lines = [];
          for (let r = 0; r < feat.rings.length; r++) {
            const ring = feat.rings[r];
            if (!Array.isArray(ring) || ring.length < 2) continue;
            const geoLine = [];
            for (let p = 0; p < ring.length; p++) {
              const pt = ring[p];
              if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
              const ll = this._worldPointToLatLng(pt[0], pt[1]);
              geoLine.push([Number(ll.lng.toFixed(6)), Number(ll.lat.toFixed(6))]);
            }
            if (geoLine.length >= 2) lines.push(geoLine);
          }
          if (lines.length) {
            result.push({
              type: 'Feature',
              properties: {
                name: feat.name || item.name || payload.displayName || payload.layerName || 'Vector Line',
                id: feat.id || item.id || payload.featureId
              },
              geometry: lines.length === 1
                ? { type: 'LineString', coordinates: lines[0] }
                : { type: 'MultiLineString', coordinates: lines }
            });
          }
          continue;
        }

        const convertedRings = [];
        for (let r = 0; r < feat.rings.length; r++) {
          const ring = feat.rings[r];
          if (!Array.isArray(ring) || ring.length < 2) continue;
          const geoRing = [];
          for (let p = 0; p < ring.length; p++) {
            const pt = ring[p];
            if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
            const ll = this._worldPointToLatLng(pt[0], pt[1]);
            geoRing.push([Number(ll.lng.toFixed(6)), Number(ll.lat.toFixed(6))]);
          }
          if (geoRing.length >= 3) {
            const first = geoRing[0];
            const last = geoRing[geoRing.length - 1];
            if (first[0] !== last[0] || first[1] !== last[1]) {
              geoRing.push([first[0], first[1]]);
            }
            const area = Math.abs(this._geoRingSignedArea(geoRing));
            if (geoRing.length >= 4 && area > 0) {
              convertedRings.push({ ring: geoRing, area });
            }
          }
        }
        if (!convertedRings.length) continue;

        // Sort largest-first so exterior boundaries are processed before interior holes/islands
        convertedRings.sort((a, b) => b.area - a.area);
        const polygons = [];
        const acceptedRings = [];
        for (let i = 0; i < convertedRings.length; i++) {
          const candidate = convertedRings[i].ring;
          const samplePt = this._getRingSamplePoint(candidate);
          let containingDepth = 0;
          let hostPolygonIndex = -1;
          for (let j = 0; j < acceptedRings.length; j++) {
            if (this._isPointInGeoRing(samplePt, acceptedRings[j].ring)) {
              containingDepth++;
              if (acceptedRings[j].polyIndex >= 0 && acceptedRings[j].isOuter) {
                hostPolygonIndex = acceptedRings[j].polyIndex;
              }
            }
          }
          if (containingDepth % 2 === 1 && hostPolygonIndex >= 0) {
            polygons[hostPolygonIndex].push(candidate);
            acceptedRings.push({ ring: candidate, isOuter: false, polyIndex: hostPolygonIndex });
          } else {
            const newPolyIdx = polygons.length;
            polygons.push([candidate]);
            acceptedRings.push({ ring: candidate, isOuter: true, polyIndex: newPolyIdx });
          }
        }

        if (polygons.length) {
          result.push({
            type: 'Feature',
            properties: {
              name: feat.name || item.name || payload.displayName || payload.layerName || 'Vector Feature',
              id: feat.id || item.id || payload.featureId
            },
            geometry: polygons.length === 1
              ? { type: 'Polygon', coordinates: polygons[0] }
              : { type: 'MultiPolygon', coordinates: polygons }
          });
        }
      }
    }
    return result;
  }

  _geoRingSignedArea(ring) {
    let sum = 0;
    for (let i = 0, len = ring.length, j = len - 1; i < len; j = i++) {
      sum += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
    }
    return sum / 2;
  }

  _getRingSamplePoint(ring) {
    if (!Array.isArray(ring) || ring.length < 3) return ring && ring[0];
    const n = ring.length - 1;
    // Try centroids of consecutive triplets (ear triangles) to locate a guaranteed interior point
    for (let i = 0; i < n; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % n];
      const c = ring[(i + 2) % n];
      if (!a || !b || !c) continue;
      const candidate = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
      if (this._isPointInGeoRing(candidate, ring)) return candidate;
    }
    // Fallback to opposing vertex midpoint
    const mid = [(ring[0][0] + ring[Math.floor(n / 2)][0]) / 2, (ring[0][1] + ring[Math.floor(n / 2)][1]) / 2];
    if (this._isPointInGeoRing(mid, ring)) return mid;
    return ring[0];
  }

  _isPointInGeoRing(point, ring) {
    const x = point[0];
    const y = point[1];
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  _worldPointToLatLng(wx, wy) {
    if (typeof MercatorProjection !== 'undefined') {
      return MercatorProjection.worldPointToLatLng(wx, wy, 10, 256);
    }
    const worldSize = 262144;
    const lng = (wx / worldSize) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / worldSize;
    return { lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lng };
  }

  /**
   * Merges selected vector map layers into a new unified bloc layer in AE.
   * Non-destructive: original source maps remain intact in registry and AE.
   */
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
    this.app._triggerTileUpdate();
    return true;
  }

  dispose() {
    this._disposed = true;
    this._hydrateRevision++;
    if (this._geoJsonSourceCache) this._geoJsonSourceCache.clear();
    if (this._unsubscribe) this._unsubscribe();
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

  _getActiveStorageDir() {
    if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.getActiveProjectPath === 'function') {
      const activeProj = StoragePathService.getActiveProjectPath();
      if (activeProj && typeof StoragePathService.getFeaturesDir === 'function') {
        return StoragePathService.getFeaturesDir(activeProj);
      }
    }
    return this.storageDir;
  }

  _getManagedStorageRoots() {
    const roots = [];
    const seen = new Set();
    const pushRoot = (dir) => {
      if (!dir || typeof dir !== 'string') return;
      const resolved = this.path.resolve(dir);
      const key = resolved.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      roots.push(resolved);
    };
    pushRoot(this._getActiveStorageDir());
    pushRoot(this.storageDir);
    if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.getAllFeatureStorageReadDirs === 'function') {
      for (const d of StoragePathService.getAllFeatureStorageReadDirs()) pushRoot(d);
    }
    return roots;
  }

  _getGeoJSONSourcePath(id, rootDir = null) {
    const baseDir = rootDir || this._getActiveStorageDir();
    if (!baseDir) return null;
    const safeId = String(id).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 160);
    const docId = (this.app && this.app.session && this.app.session.documentId) || 'document';
    const safeDocumentId = String(docId).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80);
    return this.path.join(baseDir, `${safeDocumentId}--${safeId}.geojson-source.json`);
  }

  _getGeoJSONSourceCacheKey(id, docIdOverride = null) {
    const cleanId = String(id || '').trim();
    const docId = docIdOverride || (this.app && this.app.session && this.app.session.documentId) || 'document';
    return `${String(docId)}::${cleanId}`;
  }

  _setGeoJSONSourceCache(cacheKey, record) {
    if (!this._geoJsonSourceCache || !cacheKey || !record) return;
    if (this._geoJsonSourceCache.has(cacheKey)) this._geoJsonSourceCache.delete(cacheKey);
    this._geoJsonSourceCache.set(cacheKey, record);
    while (this._geoJsonSourceCache.size > 10) {
      const oldestKey = this._geoJsonSourceCache.keys().next().value;
      if (oldestKey !== undefined) this._geoJsonSourceCache.delete(oldestKey);
      else break;
    }
  }

  async saveGeoJSONStudioSource(id, validation, fileInfo, studioState, options = {}) {
    const cleanId = String(id || '').trim();
    if (!cleanId || !validation || !Array.isArray(validation.features)) return false;
    const docIdOverride = options && options.documentId ? String(options.documentId) : null;
    const record = {
      featureId: cleanId,
      fileInfo: fileInfo ? { name: String(fileInfo.name || 'GeoJSON'), size: Number(fileInfo.size) || 0 } : { name: 'GeoJSON', size: 0 },
      studioState: studioState || null,
      validation
    };
    this._setGeoJSONSourceCache(this._getGeoJSONSourceCacheKey(cleanId, docIdOverride), record);
    const target = this._getGeoJSONSourcePath(cleanId);
    if (!target || !this.fs || !this.fs.promises) return true;
    try {
      await this.fs.promises.mkdir(this.path.dirname(target), { recursive: true });
      await this.fs.promises.writeFile(target, JSON.stringify(record), 'utf8');
    } catch (err) {
      console.warn('[FeatureManager] Could not persist GeoJSON Studio source:', err.message);
    }
    return true;
  }

  async loadGeoJSONStudioSession(featureId) {
    const cleanId = String(featureId || '').trim();
    const item = this.registry ? this.registry.get(cleanId) : null;
    const cacheKey = this._getGeoJSONSourceCacheKey(cleanId);
    let cached = this._geoJsonSourceCache ? this._geoJsonSourceCache.get(cacheKey) : null;

    if (!cached && this.fs && this.fs.promises) {
      const roots = this._getManagedStorageRoots();
      for (let r = 0; r < roots.length && !cached; r++) {
        const rootDir = roots[r];
        const candidate = this._getGeoJSONSourcePath(cleanId, rootDir);
        if (!candidate) continue;
        try {
          const root = this.path.resolve(rootDir).toLowerCase() + this.path.sep;
          const resolved = this.path.resolve(candidate);
          if (resolved.toLowerCase().indexOf(root) !== 0) continue;
          const stats = await this.fs.promises.stat(resolved);
          if (stats.isFile() && stats.size <= 25 * 1024 * 1024) {
            const realRootPath = await this.fs.promises.realpath(rootDir);
            const realFilePath = await this.fs.promises.realpath(resolved);
            if (realFilePath.toLowerCase().indexOf(realRootPath.toLowerCase() + this.path.sep) === 0) {
              const parsed = JSON.parse(await this.fs.promises.readFile(realFilePath, 'utf8'));
              if (parsed && parsed.validation && Array.isArray(parsed.validation.features)) {
                cached = parsed;
                this._setGeoJSONSourceCache(cacheKey, cached);
              }
            }
          }
        } catch (_readErr) { /* missing or unreadable source tries next root cleanly */ }
      }
    }

    const payload = item && item.previewPayload ? item.previewPayload : null;
    const baseState = (cached && cached.studioState) || (payload && payload.studioState) || {};
    const mergedState = Object.assign({}, baseState);
    if (payload) {
      if (typeof payload.showLabel === 'boolean') mergedState.createLabels = payload.showLabel;
      if (typeof payload.standUpright === 'boolean') mergedState.standUpright = payload.standUpright;
    }

    const fileInfo = (cached && cached.fileInfo) ||
      (mergedState && mergedState.fileInfo) ||
      { name: (payload && payload.sourceName) || (item && item.name) || 'GeoJSON', size: 0 };

    return {
      featureId: cleanId,
      item: item || null,
      validation: (cached && cached.validation) || null,
      fileInfo,
      studioState: mergedState,
      missingSource: !(cached && cached.validation)
    };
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

  async _persistPayload(id, payload) {
    const activeDir = this._getActiveStorageDir();
    if (!activeDir) return null;
    this._validatePreviewPayload(payload);
    const target = this._getPayloadPath(id, activeDir);
    await this.fs.promises.mkdir(this.path.dirname(target), { recursive: true });
    await this.fs.promises.writeFile(target, JSON.stringify(payload), 'utf8');
    return target;
  }

  async _readManagedPayload(filePath, expectedId) {
    const roots = this._getManagedStorageRoots();
    if (!roots.length || !filePath) throw new Error('Managed preview storage is unavailable.');
    const resolved = this.path.resolve(String(filePath));
    let matchedRoot = null;
    for (let i = 0; i < roots.length; i++) {
      const rootPrefix = roots[i].toLowerCase() + this.path.sep;
      if (resolved.toLowerCase().indexOf(rootPrefix) === 0) {
        matchedRoot = roots[i];
        break;
      }
    }
    if (!matchedRoot) throw new Error('Preview source path is outside OpenGeo managed storage.');
    const stats = await this.fs.promises.stat(resolved);
    if (!stats.isFile() || stats.size > 25 * 1024 * 1024) throw new Error('Preview source is invalid or exceeds 25 MB.');
    const realRootPath = await this.fs.promises.realpath(matchedRoot);
    const realFilePath = await this.fs.promises.realpath(resolved);
    const realRoot = realRootPath.toLowerCase() + this.path.sep;
    if (realFilePath.toLowerCase().indexOf(realRoot) !== 0) throw new Error('Preview source resolves outside OpenGeo managed storage.');
    const payload = JSON.parse(await this.fs.promises.readFile(realFilePath, 'utf8'));
    this._validatePreviewPayload(payload);
    const payloadId = String(payload.featureId || payload.featureSignature || '');
    if (expectedId && payloadId !== String(expectedId)) throw new Error('Preview source identity does not match its registry descriptor.');
    return payload;
  }

  _getPayloadPath(id, rootDir = null) {
    const baseDir = rootDir || this._getActiveStorageDir();
    if (!baseDir) return null;
    const safeId = String(id).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 160);
    const docId = (this.app && this.app.session && this.app.session.documentId) || 'document';
    const safeDocumentId = String(docId).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80);
    return this.path.join(baseDir, `${safeDocumentId}--${safeId}.json`);
  }

  async pruneStorage(options = {}) {
    const targetDir = options.dir || this._fallbackStorageDir || this.storageDir;
    if (!targetDir || !this.fs || !this.fs.promises) return { removed: 0, freedBytes: 0 };
    const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : 250 * 1024 * 1024;
    const maxAgeMs = (Number(options.maxAgeDays) > 0 ? Number(options.maxAgeDays) : 30) * 24 * 60 * 60 * 1000;
    const cutoff = Date.now() - maxAgeMs;
    const activeIds = new Set(
      (this.registry && typeof this.registry.list === 'function' ? this.registry.list() : [])
        .map(it => String((it && it.id) || '').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 160))
        .filter(Boolean)
    );
    let names;
    try {
      names = await this.fs.promises.readdir(targetDir);
    } catch (_err) {
      return { removed: 0, freedBytes: 0 };
    }
    const entries = [];
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      if (!/\.json$/i.test(name)) continue;
      let isActive = false;
      for (const activeId of activeIds) {
        if (name.indexOf(`--${activeId}.`) !== -1) { isActive = true; break; }
      }
      if (isActive) continue;
      const fullPath = this.path.join(targetDir, name);
      try {
        const st = await this.fs.promises.stat(fullPath);
        if (st.isFile()) entries.push({ fullPath, size: st.size || 0, mtimeMs: st.mtimeMs || 0 });
      } catch (_stErr) {}
    }
    entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let totalBytes = entries.reduce((sum, e) => sum + e.size, 0);
    let removed = 0;
    let freedBytes = 0;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.mtimeMs >= cutoff && totalBytes <= maxBytes) break;
      try {
        await this.fs.promises.unlink(entry.fullPath);
        removed++;
        freedBytes += entry.size;
        totalBytes -= entry.size;
      } catch (_unlinkErr) {}
    }
    return { removed, freedBytes };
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

  _validatePreviewPayload(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Preview payload must be an object.');
    const id = String(payload.featureId || payload.featureSignature || '');
    if (!id || !/^[A-Za-z0-9._-]{1,160}$/.test(id)) throw new Error('Preview payload identity is invalid.');
    if (!Array.isArray(payload.layers) || !payload.layers.length || payload.layers.length > 20) throw new Error('Preview payload layers are invalid.');
    let featureCount = 0;
    let pointCount = 0;
    for (let layerIndex = 0; layerIndex < payload.layers.length; layerIndex++) {
      const features = payload.layers[layerIndex] && payload.layers[layerIndex].features;
      if (!Array.isArray(features)) throw new Error('Preview payload features are invalid.');
      featureCount += features.length;
      if (featureCount > 500) throw new Error('Preview payload exceeds 500 features.');
      for (let featureIndex = 0; featureIndex < features.length; featureIndex++) {
        const rings = features[featureIndex] && features[featureIndex].rings;
        if (!Array.isArray(rings) || !rings.length) throw new Error('Preview payload rings are invalid.');
        for (let ringIndex = 0; ringIndex < rings.length; ringIndex++) {
          const ring = rings[ringIndex];
          if (!Array.isArray(ring) || ring.length < 2) throw new Error('Preview payload contains a short ring.');
          pointCount += ring.length;
          if (pointCount > 100000) throw new Error('Preview payload exceeds 100,000 points.');
          for (let pointIndex = 0; pointIndex < ring.length; pointIndex++) {
            const point = ring[pointIndex];
            if (!Array.isArray(point) || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
              throw new Error('Preview payload contains invalid coordinates.');
            }
          }
        }
      }
    }
    if (payload.labels !== undefined && (!Array.isArray(payload.labels) || payload.labels.length > 500)) throw new Error('Preview payload labels are invalid.');
    return true;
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

  _boundsFromPayload(payload) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    (payload.layers || []).forEach(layer => (layer.features || []).forEach(feature => (feature.rings || []).forEach(ring => ring.forEach(point => {
      if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return;
      minX = Math.min(minX, point[0]); maxX = Math.max(maxX, point[0]); minY = Math.min(minY, point[1]); maxY = Math.max(maxY, point[1]);
    }))));
    if (!Number.isFinite(minX)) return null;
    const northWest = MercatorProjection.worldPointToLatLng(minX, minY, 10, 256);
    const southEast = MercatorProjection.worldPointToLatLng(maxX, maxY, 10, 256);
    return [southEast.lat, northWest.lat, northWest.lng, southEast.lng];
  }

  _anchorFromPayload(payload) {
    const bounds = this._boundsFromPayload(payload);
    return bounds ? { lat: (bounds[0] + bounds[1]) / 2, lng: (bounds[2] + bounds[3]) / 2 } : null;
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = FeatureManager;
else if (typeof window !== 'undefined') window.FeatureManager = FeatureManager;
