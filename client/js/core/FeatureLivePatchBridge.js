/** Feature Manager — Route/Path Live Patch, Batch & Pin Registration Mixin (Ring 1: 07-feature-registry) */
(function () {
  'use strict';

  const FeatureLivePatchBridge = {
  async patchRouteLive(id, routeState, options = {}) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const item = this.registry.get(id);
      if (!item || typeof GeoRouteMath === 'undefined') return false;
      const compId = this.app.activeCompId;
      const nextState = Object.assign({}, routeState, { featureId: id });
      const payload = GeoRouteMath.buildRoutePayload(nextState);

      if (item.hostPresent && compId && this.app.aeBridge) {
        const curvature = payload.arcMode === 'arch3d' ? payload.archCurvature : (payload.arcMode === 'curved2d' ? payload.curveBend : 0);
        const sn = payload.routeNodes && payload.routeNodes.start, en = payload.routeNodes && payload.routeNodes.end;
        const patchObj = {
          curvature, archTilt: payload.archTilt, strokeColor: payload.strokeColor, strokeWidth: payload.strokeWidth,
          arcMode: payload.arcMode, lineStyle: payload.lineStyle, dashLength: payload.dashLength, dashGap: payload.dashGap,
          strokeCap: payload.strokeCap, strokeJoin: payload.strokeJoin, taperEnabled: payload.taperEnabled,
          casingEnabled: payload.casingEnabled, glowEnabled: payload.glowEnabled, gradientStroke: payload.gradientStroke,
          groundShadow: payload.groundShadow, autoArchHeight: payload.autoArchHeight, zArchElevation: payload.zArchElevation,
          referenceZoom: payload.referenceZoom, headStyle: payload.headStyle, headSize: payload.headSize,
          startDiscStyle: sn ? sn.discStyle : undefined, endDiscStyle: en ? en.discStyle : undefined,
          startDiscStyleChanged: Boolean(options && options.startDiscStyleChanged),
          endDiscStyleChanged: Boolean(options && options.endDiscStyleChanged),
          revealDuration: payload.revealDuration, animateReveal: payload.animateReveal,
          animateRevealChanged: Boolean(options && options.animateRevealChanged),
          easing: payload.easing, trailMode: payload.trailMode, cometLength: payload.cometLength,
          showDistanceCounter: payload.showDistanceCounter, distanceUnit: payload.distanceUnit, distanceKm: payload.distanceKm,
          trackPathNull: payload.trackPathNull,
          standUpright: payload.standUpright, labelAutoOrient: payload.labelAutoOrient,
          labelCornerRadius: payload.labelRounded === false ? 0 : payload.labelCornerRadius,
          labelPaddingX: payload.labelPaddingX, labelPaddingY: payload.labelPaddingY, labelBgOpacity: payload.labelBgOpacity, labelRotation: payload.labelRotation,
          startLabelOffsetX: sn ? sn.labelOffsetX : 0, startLabelOffsetY: sn ? sn.labelOffsetY : 0,
          endLabelOffsetX: en ? en.labelOffsetX : 0, endLabelOffsetY: en ? en.labelOffsetY : 0,
          showStartDisc: sn ? sn.showDisc : true, startDiscSize: sn ? sn.discSize : 18, startDiscColor: sn ? sn.discColor : undefined, showStartLabel: sn ? sn.showLabel : true,
          showEndDisc: en ? en.showDisc : true, endDiscSize: en ? en.discSize : 18, endDiscColor: en ? en.discColor : undefined, showEndLabel: en ? en.showLabel : true,
          startName: sn ? sn.name : undefined, endName: en ? en.name : undefined, autoShy: payload.autoShy,
          actorColor: Array.isArray(payload.actorColor) ? payload.actorColor : undefined,
          rimStrokeColor: Array.isArray(payload.rimStrokeColor) ? payload.rimStrokeColor : undefined,
          plateBg: Array.isArray(routeState && routeState.plateBg) ? routeState.plateBg : payload.plateBg,
          plateText: Array.isArray(routeState && routeState.plateText) ? routeState.plateText : payload.plateText,
          routeState: payload.routeState
        };
        if (options && options.geometryChanged === true) {
          patchObj.geometryChanged = true;
          patchObj.chord = payload.chord;
          patchObj.groundRing = (payload.layers && payload.layers[0] && payload.layers[0].features && payload.layers[0].features[0] && payload.layers[0].features[0].rings)
            ? payload.layers[0].features[0].rings[0] : null;
          patchObj.layers = payload.layers;
          patchObj.routeNodes = payload.routeNodes;
          patchObj.displayName = payload.displayName;
          patchObj.layerName = payload.layerName;
          patchObj.featureId = id;
        }
        await this.app.aeBridge.invoke('route.patchLive', {
          compId, featureId: id,
          patch: patchObj
        });
      }
      if (this.app.activeCompId !== compId || !this.registry.get(id)) return false;
      this.registry.attachPreview(id, payload, { silent: false });
      try { await this._persistPayload(id, payload); } catch (_pErr) {}
      if (this.app.previewController && typeof this.app.previewController.scheduleRender === 'function') this.app.previewController.scheduleRender();
      if (this.app.compositionController && typeof this.app.compositionController.scheduleSave === 'function') this.app.compositionController.scheduleSave();
      return true;
    });
  },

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
  },

  async selectRouteInAE(id) {
    const compId = this.app && this.app.activeCompId;
    if (!compId || !this.app.aeBridge) return null;
    return this.app.aeBridge.invoke('route.select', { compId, featureId: id });
  },

  async staggerRoutes(featureIds, gapSeconds = 0.4) {
    const compId = this.app && this.app.activeCompId;
    if (!compId || !this.app.aeBridge || !Array.isArray(featureIds) || !featureIds.length) return null;
    return this.app.aeBridge.invoke('route.stagger', { compId, featureIds, gapSeconds });
  },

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
  },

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
  },

  async patchPathLive(id, payload, options = {}) {
    return this._queueFeatureOperation(id, async () => {
      this._assertFeatureMutationAllowed();
      const item = this.registry.get(id);
      if (!item || !payload) return false;
      const compId = this.app.activeCompId;
      if (item.hostPresent && compId && this.app.aeBridge) {
        const stopList = Array.isArray(payload.pathStops) ? payload.pathStops : (Array.isArray(payload.stops) ? payload.stops : null);
        const discFlags = Array.isArray(options && options.discStyleChangedFlags) ? options.discStyleChangedFlags : [];
        const patchObj = {
          strokeColor: payload.strokeColor, strokeWidth: payload.strokeWidth, turnSmoothing: payload.turnSmoothing,
          lineStyle: payload.lineStyle, strokeCap: payload.strokeCap, strokeJoin: payload.strokeJoin,
          casingEnabled: payload.casingEnabled, glowEnabled: payload.glowEnabled, gradientStroke: payload.gradientStroke,
          guideLineEnabled: payload.guideLineEnabled, guideLineOpacity: payload.guideLineOpacity,
          vehicleAngleOffset: payload.vehicleAngleOffset, vehicleSize: payload.vehicleSize, vehicleColor: payload.vehicleColor,
          vehicleStyle: payload.vehicleStyle, vehicleStyleChanged: Boolean(options && options.vehicleStyleChanged),
          orientationMode: payload.orientationMode, orientationModeChanged: Boolean(options && options.orientationModeChanged),
          revealDuration: payload.revealDuration, animateReveal: payload.animateReveal, animateStops: payload.animateStops,
          dwellAtStops: payload.dwellAtStops, easing: payload.easing, trailMode: payload.trailMode,
          timingChanged: Boolean(options && options.timingChanged),
          showDistanceCounter: payload.showDistanceCounter, distanceUnit: payload.distanceUnit, distanceKm: payload.distanceKm,
          trackPathNull: payload.trackPathNull,
          rimStrokeColor: Array.isArray(payload.rimStrokeColor) ? payload.rimStrokeColor : undefined,
          standUpright: payload.standUpright, labelAutoOrient: payload.labelAutoOrient,
          labelCornerRadius: payload.labelRounded === false ? 0 : payload.labelCornerRadius,
          labelPaddingX: payload.labelPaddingX, labelPaddingY: payload.labelPaddingY, labelBgOpacity: payload.labelBgOpacity, labelRotation: payload.labelRotation,
          autoShy: payload.autoShy,
          plateBg: Array.isArray(payload.plateBg) ? payload.plateBg : undefined,
          plateText: Array.isArray(payload.plateText) ? payload.plateText : undefined,
          pathStops: stopList || undefined,
          stops: stopList ? stopList.map((st, idx) => ({
            name: st.name, discColor: st.discColor, discSize: st.discSize, discStyle: st.discStyle,
            discStyleChanged: Boolean(discFlags[idx]),
            showDisc: st.showDisc, showLabel: st.showLabel, pauseSec: st.pauseSec, pct: st.pct,
            labelOffset: st.labelOffset, point: st.point, role: st.role
          })) : undefined,
          pathState: payload.pathState
        };
        if (options && options.geometryChanged === true) {
          patchObj.geometryChanged = true;
          patchObj.ring = (payload.layers && payload.layers[0] && payload.layers[0].features && payload.layers[0].features[0] && payload.layers[0].features[0].rings)
            ? payload.layers[0].features[0].rings[0] : null;
          patchObj.layers = payload.layers;
          patchObj.displayName = payload.displayName;
          patchObj.layerName = payload.layerName;
          patchObj.featureId = id;
        }
        await this.app.aeBridge.invoke('path.patchLive', {
          compId, featureId: id,
          patch: patchObj
        });
      }
      if (this.app.activeCompId !== compId || !this.registry.get(id)) return false;
      this.registry.attachPreview(id, payload, { silent: false });
      try { await this._persistPayload(id, payload); } catch (_pErr) {}
      if (this.app.previewController && typeof this.app.previewController.scheduleRender === 'function') this.app.previewController.scheduleRender();
      if (this.app.compositionController && typeof this.app.compositionController.scheduleSave === 'function') this.app.compositionController.scheduleSave();
      return true;
    });
  },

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
  },

  async selectPathInAE(id) {
    const compId = this.app && this.app.activeCompId;
    if (!compId || !this.app.aeBridge) return null;
    return this.app.aeBridge.invoke('path.select', { compId, featureId: id });
  },

  async staggerPaths(featureIds, gapSeconds = 0.5) {
    const compId = this.app && this.app.activeCompId;
    if (!compId || !this.app.aeBridge || !Array.isArray(featureIds) || !featureIds.length) return null;
    return this.app.aeBridge.invoke('path.stagger', { compId, featureIds, gapSeconds });
  },

  async flyCameraAlongPath(keyframes) {
    const compId = this.app && this.app.activeCompId;
    if (!compId || !this.app.aeBridge) {
      throw new Error('Create or open an OpenGeo composition first.');
    }
    if (!Array.isArray(keyframes) || !keyframes.length) {
      throw new Error('Invalid ground path coordinates for Chase Camera.');
    }
    return this.app.aeBridge.invoke('path.flyCamera', { compId, keyframes });
  },

  async applyPaletteToComposition(palette, scope = {}) {
    const svc = this.app && this.app.colorPaletteService;
    return svc && typeof svc.applyToComposition === 'function' ? svc.applyToComposition(this.app, palette, scope) : { updated: 0, skipped: 0 };
  },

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
    if (typeof this._assertFeatureMutationAllowed === 'function') this._assertFeatureMutationAllowed();
    const descriptor = {
      id,
      type: 'pin',
      name,
      sourceId: `${lat.toFixed(4)},${lng.toFixed(4)}`,
      featureSignature: id,
      layerName: name,
      visible: prev ? prev.visible !== false : true,
      colorLocked: prev ? prev.colorLocked === true : false,
      sourcePath: prev && prev.sourcePath || null,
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
        if (this.app.compositionController && typeof this.app.compositionController.scheduleSave === 'function') this.app.compositionController.scheduleSave();
      }
    }).catch(() => {});
    if (this.app.compositionController && typeof this.app.compositionController.scheduleSave === 'function') this.app.compositionController.scheduleSave();
    return descriptor;
  },

  rebuildPathPayload(id, nextState) {
    if (typeof GeoPathMath === 'undefined' || typeof GeoPathMath.buildPathPayload !== 'function') {
      return null;
    }
    return GeoPathMath.buildPathPayload(Object.assign({}, nextState, { featureId: id }));
  },

  _buildDuplicateName(baseName) {
    const raw = String(baseName || 'Layer').trim();
    const match = /^(.*?)\s*\(Copy(?:\s+(\d+))?\)$/i.exec(raw);
    const stem = match ? match[1].trim() : raw;
    const existingNames = new Set(
      (this.registry && typeof this.registry.list === 'function' ? this.registry.list() : [])
        .map(it => String((it && it.name) || '').toLowerCase())
    );
    let candidate = `${stem} (Copy)`.slice(0, 120);
    if (!existingNames.has(candidate.toLowerCase())) return candidate;
    for (let n = 2; n < 200; n++) {
      candidate = `${stem} (Copy ${n})`.slice(0, 120);
      if (!existingNames.has(candidate.toLowerCase())) return candidate;
    }
    return `${stem} (${Date.now().toString(36).slice(-4)})`.slice(0, 120);
  },

  async duplicateFeature(id) {
    this._assertFeatureMutationAllowed();
    const item = this.registry ? this.registry.get(id) : null;
    if (!item) throw new Error('The selected layer no longer exists.');

    const prevTopOrder = typeof this.registry.listTopFirst === 'function'
      ? this.registry.listTopFirst().map(it => it.id)
      : this.registry.list().reverse().map(it => it.id);
    const origTopIdx = prevTopOrder.indexOf(id);
    const copyName = this._buildDuplicateName(item.name || item.id);
    const suffix = `copy-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
    const hasComp = Boolean(this.app && this.app.activeCompId);
    const shouldDrawInAE = hasComp && item.hostPresent !== false;
    let newId = null;

    if (item.type === 'route' && item.previewPayload && item.previewPayload.routeState && typeof GeoRouteMath !== 'undefined') {
      const uniqueId = `route-${suffix}`;
      const baseState = JSON.parse(JSON.stringify(item.previewPayload.routeState));
      const payload = GeoRouteMath.buildRoutePayload(Object.assign({}, baseState, { featureId: uniqueId, name: copyName }));
      if (shouldDrawInAE) await this.drawPayloadInAE(payload, 'route');
      else await this.registerPreview(payload, 'route');
      newId = uniqueId;
    } else if (item.type === 'path' && item.previewPayload && item.previewPayload.pathState && typeof GeoPathMath !== 'undefined') {
      const uniqueId = `path-${suffix}`;
      const baseState = JSON.parse(JSON.stringify(item.previewPayload.pathState));
      const payload = GeoPathMath.buildPathPayload(Object.assign({}, baseState, { featureId: uniqueId, name: copyName }));
      if (shouldDrawInAE) await this.drawPayloadInAE(payload, 'path');
      else await this.registerPreview(payload, 'path');
      newId = uniqueId;
    } else if (item.type === 'pin') {
      const uniqueId = `pin-${suffix}`;
      const lat = item.anchor && Number.isFinite(Number(item.anchor.lat)) ? Number(item.anchor.lat) : 0;
      const lng = item.anchor && Number.isFinite(Number(item.anchor.lng)) ? Number(item.anchor.lng) : 0;
      const meta = item.pinMeta && typeof item.pinMeta === 'object' ? Object.assign({}, item.pinMeta) : {};
      const palCtx = this.app && this.app.systemContext && this.app.systemContext.palette;
      const palTok = palCtx && typeof palCtx.getTokens === 'function' ? palCtx.getTokens() : {};
      const lblCtx = this.app && this.app.systemContext && this.app.systemContext.labels;
      const pinOpts = {
        featureId: uniqueId,
        color: meta.color || palTok.primary || '#10b981',
        strokeColor: palTok.stroke || '#ffffff',
        plateBg: palTok.plateBg || '#0b0f17',
        plateText: palTok.plateText || '#ffffff',
        altitude: Number.isFinite(Number(meta.altitude)) ? Number(meta.altitude) : 0,
        attachGraphic: meta.attachGraphic !== false,
        attachLabel: meta.attachLabel !== false,
        autoOrient: Boolean(meta.autoOrient),
        animateMarkers: meta.animateMarkers !== false,
        pinDuration: Number.isFinite(Number(meta.pinDuration)) ? Number(meta.pinDuration) : 4,
        autoShy: meta.autoShy !== false,
        maintainScreenSize: meta.maintainScreenSize !== false,
        iconStyle: meta.iconStyle || 'teardrop',
        labelProfile: (lblCtx && typeof lblCtx.getProfile === 'function') ? lblCtx.getProfile('spatialPin') : undefined
      };
      let pinLayerId = null;
      if (shouldDrawInAE) {
        const bridge = this.aeBridge || (this.app && this.app.aeBridge);
        if (this.app && this.app.spatialPin && typeof this.app.spatialPin.addPin === 'function') {
          pinLayerId = await this.app.spatialPin.addPin(this.app.activeCompId, lat, lng, copyName, pinOpts);
        } else if (bridge && typeof bridge.invoke === 'function') {
          pinLayerId = await bridge.invoke('pin.add', Object.assign({ compId: this.app.activeCompId, lat, lng, name: copyName }, pinOpts));
        }
      }
      this.registerPin(Object.assign({}, meta, {
        featureId: uniqueId,
        name: copyName,
        lat,
        lng,
        color: pinOpts.color,
        strokeColor: pinOpts.strokeColor,
        pinLayerId,
        hostPresent: shouldDrawInAE
      }));
      newId = uniqueId;
    } else {
      const sourcePayload = await this.getFeaturePayload(id);
      if (!sourcePayload) {
        throw new Error(`Geometry for "${item.name || item.id}" is unavailable and cannot be duplicated.`);
      }
      const copyPayload = JSON.parse(JSON.stringify(sourcePayload));
      const adapter = this.typeRegistry && typeof this.typeRegistry.get === 'function' ? this.typeRegistry.get(item.type) : null;
      const typePrefix = (adapter && adapter.idPrefix) ? adapter.idPrefix : (item.type === 'unmanaged' ? 'layer-' : `${item.type}-`);
      const uniqueId = `${typePrefix}${suffix}`.slice(0, 160);
      copyPayload.featureId = uniqueId;
      copyPayload.featureSignature = uniqueId;
      copyPayload.displayName = copyName;
      copyPayload.layerName = copyName;
      copyPayload._forcePersist = true;
      if (copyPayload.studioState && typeof copyPayload.studioState === 'object') {
        delete copyPayload.studioState.editingFeatureId;
      }
      if (shouldDrawInAE) {
        await this.drawPayloadInAE(copyPayload, item.type);
      } else {
        await this.registerPreview(copyPayload, item.type);
      }
      newId = uniqueId;
    }

    if (newId && item.colorLocked === true && typeof this.registry.setColorLocked === 'function') {
      this.registry.setColorLocked(newId, true, { silent: true });
    }

    // Place duplicate immediately ABOVE original in stack order (Preview + AE Timeline + Micro-Z)
    if (newId && origTopIdx >= 0 && typeof this.reorderFeatures === 'function') {
      const nextOrder = prevTopOrder.slice();
      nextOrder.splice(origTopIdx, 0, newId);
      try {
        await this.reorderFeatures(nextOrder);
      } catch (_ordErr) {
        if (typeof this.registry.reorder === 'function') this.registry.reorder(nextOrder);
      }
    }

    if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
      globalEventBus.emit('toast:show', { message: `Duplicated "${item.name || item.id}" → "${copyName}".`, type: 'success', duration: 2400 });
    }
    return this.registry.get(newId);
  }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FeatureLivePatchBridge };
  }
  if (typeof window !== 'undefined') {
    window.FeatureLivePatchBridge = FeatureLivePatchBridge;
  }
})();
