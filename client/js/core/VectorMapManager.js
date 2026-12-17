/**
 * Local high-detail country-outline drawing service.
 * Search → Draw is intentionally the only entry point. It never fetches or
 * renders OSM polygons: each AE path comes from the local Natural Earth 10m
 * source's country exterior rings. The result includes the coastline that
 * bounds the country's land, never EEZ or maritime-political boundaries.
 */
class VectorMapManager {
  constructor(appOrDeps) {
    const isDeps = appOrDeps && (appOrDeps.geoDataRepository || appOrDeps.session);
    this.app = isDeps && appOrDeps.app ? appOrDeps.app : (appOrDeps || {});
    this.geoDataRepository = (isDeps && appOrDeps.geoDataRepository) || (this.app && this.app.geoDataRepository) || null;
    this.session = (isDeps && appOrDeps.session) || (this.app && this.app.session) || null;
    this.featureManager = (isDeps && appOrDeps.featureManager) || (this.app && this.app.featureManager) || null;
    this.aeBridge = (isDeps && appOrDeps.aeBridge) || (this.app && this.app.aeBridge) || null;
    this.fs = require('fs');
    this._unsubscribeDraw = typeof globalEventBus !== 'undefined'
      ? globalEventBus.on('search:drawCountryOutline', data => this.drawCountryOutlineFromSearch(data))
      : null;
    this._unsubscribeStudioDraw = typeof globalEventBus !== 'undefined'
      ? globalEventBus.on('search:drawStudioCountryOutline', data => this.drawStudioCountryOutlineFromSearch(data))
      : null;
    this._unsubscribeUltraDraw = typeof globalEventBus !== 'undefined'
      ? globalEventBus.on('search:drawUltraOsmCountryOutline', data => this.drawUltraOsmCountryOutlineFromSearch(data))
      : null;
    this._unsubscribeContinentDraw = typeof globalEventBus !== 'undefined'
      ? globalEventBus.on('search:drawContinentOutline', data => this.drawContinentOutlineFromSearch(data))
      : null;
  }

  _getActivePaletteColors() {
    const pal = this.app && this.app.systemContext && this.app.systemContext.palette;
    const t = pal && typeof pal.getTokens === 'function' ? pal.getTokens() : {};
    const dna = pal && typeof pal.getStyleDna === 'function' ? pal.getStyleDna() : {};
    const toRgba = (hex, fbHex, fbArr) => (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.hexToRgb01Alpha === 'function')
      ? ColorPaletteCatalog.hexToRgb01Alpha(hex, 1, fbHex)
      : fbArr;
    return {
      primaryHex: t.primary || '#10b981',
      strokeHex: t.stroke || '#ffffff',
      categorical: pal && typeof pal.getCategorical === 'function' ? pal.getCategorical() : null,
      fill: toRgba(t.primary, '#10b981', [16 / 255, 185 / 255, 129 / 255, 1.0]),
      stroke: toRgba(t.stroke, '#ffffff', [1.0, 1.0, 1.0, 1.0]),
      label: toRgba(t.plateText, '#ffffff', [1.0, 1.0, 1.0, 1.0]).slice(0, 3),
      fillOpacity: Number.isFinite(dna.regionFillOpacity) ? dna.regionFillOpacity : 75,
      strokeWidth: Number.isFinite(dna.regionStrokeWidth) ? dna.regionStrokeWidth : 3
    };
  }

  destroy() {
    if (typeof this._unsubscribeDraw === 'function') {
      this._unsubscribeDraw();
      this._unsubscribeDraw = null;
    }
    if (typeof this._unsubscribeContinentDraw === 'function') {
      this._unsubscribeContinentDraw();
      this._unsubscribeContinentDraw = null;
    }
    if (typeof this._unsubscribeStudioDraw === 'function') {
      this._unsubscribeStudioDraw();
      this._unsubscribeStudioDraw = null;
    }
    if (typeof this._unsubscribeUltraDraw === 'function') {
      this._unsubscribeUltraDraw();
      this._unsubscribeUltraDraw = null;
    }
  }

  async drawContinentOutlineFromSearch(data) {
    if (!this.app.geoDataRepository) {
      globalEventBus.emit('toast:show', { message: 'Local continent-outline data is unavailable.', type: 'error' });
      return;
    }

    const continentCode = data && data.continentCode;
    const resolved = await this.app.geoDataRepository.resolveContinentOutlineAsync(continentCode);
    if (!resolved || !resolved.continent) {
      globalEventBus.emit('toast:show', { message: 'Continent outline is unavailable.', type: 'error' });
      return;
    }

    const continent = resolved.continent;
    const continentName = continent.nameAr || continent.name || continent.code;
    const layerName = continentName;
    const currentZoom = (this.app.session && this.app.session.mapState && Number.isFinite(this.app.session.mapState.compZoom))
      ? this.app.session.mapState.compZoom : 3;

    const labelPoint = continent.label || null;
    const labelLatLng = labelPoint ? this._worldPointToLatLng(labelPoint[0], labelPoint[1]) : null;

    const palC = this._getActivePaletteColors();
    const payload = {
      dataTier: 'continent50m',
      dataset: `vectors/continents/${continent.code}.json`,
      selectionRule: 'continent unified landmass exterior rings (no internal country borders)',
      layerName: layerName,
      displayName: layerName,
      featureId: `continent-${continent.code}`,
      sourceId: `continent-${continent.code}`,
      featureSignature: `continent-${continent.code}-unified`,
      referenceZoom: currentZoom,
      anchor: labelLatLng ? { lat: labelLatLng.lat, lng: labelLatLng.lng, point: labelPoint } : null,
      strokeWidth: palC.strokeWidth,
      strokeColor: palC.stroke.slice(),
      fillColor: palC.fill.slice(),
      fillOpacity: palC.fillOpacity,
      labelColor: palC.label.slice(),
      features: resolved.features,
      provenance: resolved.provenance,
      layers: [{
        id: 'continent-outline',
        title: 'CONTINENT OUTLINE',
        isClosed: true,
        features: resolved.features,
        fillColor: palC.fill.slice(),
        fillOpacity: 75,
        strokeColor: palC.stroke.slice(),
        strokeOpacity: 100
      }],
      labels: continent.label ? [{ name: layerName, point: continent.label, color: palC.label.slice() }] : []
    };

    const activeMapCompId = this.app.compositionController
      ? await this.app.compositionController.resolveActiveMapTarget()
      : this.app.activeCompId;
    if (!activeMapCompId) {
      if (this.app.featureManager) await this.app.featureManager.registerPreview(payload, 'continent');
      globalEventBus.emit('toast:show', { message: `${layerName} added as a preview map. Create a composition to draw it in AE.`, type: 'info', duration: 5000 });
      globalEventBus.emit('ui:status', { message: 'Continent outline preview only — no active Map composition.', isError: false });
      return { previewOnly: true, featureId: payload.featureId };
    }

    try {
      globalEventBus.emit('ui:status', { message: `Drawing unified continent outline for ${layerName}...`, isError: false });
      if (!this.app.featureManager) throw new Error('FeatureManager is missing.');
      const result = await this.app.featureManager.drawPayloadInAE(payload, 'continent');
      if (result.registryDeferred) {
        globalEventBus.emit('toast:show', { message: `${layerName} was drawn in the original composition. Reopen it to refresh Layers.`, type: 'info', duration: 6000 });
        return result;
      }
      globalEventBus.emit('toast:show', { message: `Continent outline created: ${layerName}`, type: 'success' });
      globalEventBus.emit('ui:status', { message: `Continent outline created for ${layerName}.`, isError: false });
      return result;
    } catch (err) {
      globalEventBus.emit('toast:show', { message: `Failed to draw continent outline: ${err.message}`, type: 'error' });
      globalEventBus.emit('ui:status', { message: `Vector import failed: ${err.message}`, isError: true });
      throw err;
    }
  }

  async drawCountryOutlineFromSearch(data) {
    if (!this.app.geoDataRepository) {
      globalEventBus.emit('toast:show', { message: 'Local country-outline data is unavailable.', type: 'error' });
      return;
    }

    const resolved = this.app.geoDataRepository.getCountryOutline(data && data.countryCode);
    if (!resolved || !resolved.country) {
      globalEventBus.emit('toast:show', { message: 'This search result has no supported local country identity.', type: 'error' });
      return;
    }
    if (!resolved.features.length) {
      globalEventBus.emit('toast:show', { message: `${resolved.country.name} has no local land outline.`, type: 'info' });
      return;
    }

    const vectorLimits = this._validateVectorComplexity(resolved.features);
    if (!vectorLimits.ok) {
      globalEventBus.emit('toast:show', { message: vectorLimits.message, type: 'error', duration: 6000 });
      return;
    }

    const countryName = this._formatCountryName(resolved.country);
    const layerName = countryName;
    const featureSignature = this._getFeatureSignature(resolved.country, resolved.features);
    const labelPoint = resolved.country.label || null;
    const labelLatLng = labelPoint ? this._worldPointToLatLng(labelPoint[0], labelPoint[1]) : null;
    const currentZoom = (this.app.session && this.app.session.mapState && Number.isFinite(this.app.session.mapState.compZoom))
      ? this.app.session.mapState.compZoom : 6;
    const palC = this._getActivePaletteColors();
    const payload = {
      dataset: 'vectors/country-outlines-10m.json',
      selectionRule: 'country exterior rings only (international land borders + coastline; no EEZ)',
      layerName: layerName,
      displayName: layerName,
      featureId: `country-${resolved.country.iso3}`,
      sourceId: resolved.country.iso3,
      featureSignature: featureSignature,
      referenceZoom: currentZoom,
      anchor: labelLatLng ? { lat: labelLatLng.lat, lng: labelLatLng.lng, point: labelPoint } : null,
      strokeWidth: palC.strokeWidth,
      strokeColor: palC.stroke.slice(),
      fillColor: palC.fill.slice(),
      fillOpacity: palC.fillOpacity,
      labelColor: palC.label.slice(),
      features: resolved.features,
      layers: [{
        id: 'country-outline',
        title: 'COUNTRY OUTLINE',
        isClosed: true,
        features: resolved.features,
        fillColor: palC.fill.slice(),
        fillOpacity: 75,
        strokeColor: palC.stroke.slice(),
        strokeOpacity: 100
      }],
      labels: resolved.country.label ? [{ name: layerName, point: resolved.country.label, color: palC.label.slice() }] : []
    };

    const activeMapCompId = this.app.compositionController
      ? await this.app.compositionController.resolveActiveMapTarget()
      : this.app.activeCompId;
    if (!activeMapCompId) {
      if (this.app.featureManager) await this.app.featureManager.registerPreview(payload, 'country');
      globalEventBus.emit('toast:show', { message: `${layerName} added as a preview map. Create a composition to draw it in AE.`, type: 'info', duration: 5000 });
      globalEventBus.emit('ui:status', { message: 'Country outline preview only — no active Map composition.', isError: false });
      return { previewOnly: true, featureId: payload.featureId };
    }

    try {
      globalEventBus.emit('ui:status', { message: `Drawing local 10m country outline for ${layerName}...`, isError: false });
      if (!this.app.featureManager) throw new Error('FeatureManager is missing.');
      const result = await this.app.featureManager.drawPayloadInAE(payload, 'country');
      if (result.registryDeferred) {
        globalEventBus.emit('toast:show', { message: `${layerName} was drawn in the original composition. Reopen it to refresh Layers.`, type: 'info', duration: 6000 });
        return result;
      }

      globalEventBus.emit('toast:show', { message: `${layerName}: ${resolved.features.length} local country-outline paths created.`, type: 'success' });
      globalEventBus.emit('ui:status', { message: 'Local country outline complete.', isError: false });
      return result;
    } catch (error) {
      globalEventBus.emit('toast:show', { message: `Failed to draw local country outline: ${error.message}`, type: 'error' });
      throw error;
    }
  }

  async drawStudioCountryOutlineFromSearch(data) {
    if (!this.app.geoDataRepository) {
      globalEventBus.emit('toast:show', { message: 'Studio 10m country-outline data is unavailable.', type: 'error' });
      return;
    }

    const countryCode = data && data.countryCode;
    const resolved = await this.app.geoDataRepository.resolveStudioCountryOutlineAsync(countryCode);
    if (!resolved || !resolved.country) {
      globalEventBus.emit('toast:show', { message: 'Studio 10m outline is unavailable for this country.', type: 'error' });
      return;
    }
    if (!resolved.features.length) {
      globalEventBus.emit('toast:show', { message: `${resolved.country.name} has no Studio 10m land outline.`, type: 'info' });
      return;
    }

    const vectorLimits = this._validateVectorComplexity(resolved.features);
    if (!vectorLimits.ok) {
      globalEventBus.emit('toast:show', { message: vectorLimits.message, type: 'error', duration: 6000 });
      return;
    }

    const countryName = this._formatCountryName(resolved.country);
    const layerName = countryName;
    const featureSignature = this._getFeatureSignature(resolved.country, resolved.features, 'studio10m');
    const labelPoint = resolved.country.label || null;
    const labelLatLng = labelPoint ? this._worldPointToLatLng(labelPoint[0], labelPoint[1]) : null;
    const currentZoom = (this.app.session && this.app.session.mapState && Number.isFinite(this.app.session.mapState.compZoom))
      ? this.app.session.mapState.compZoom : 6;
    const palC = this._getActivePaletteColors();
    const payload = {
      dataTier: 'studio10m',
      dataset: `vectors/country-outlines-studio10m/${resolved.country.iso3}.json`,
      selectionRule: 'country exterior rings only (high-definition 10m land borders + coastline; no EEZ)',
      layerName: layerName,
      displayName: layerName,
      featureId: `country-${resolved.country.iso3}-studio10m`,
      sourceId: `${resolved.country.iso3}-studio10m`,
      featureSignature: featureSignature,
      referenceZoom: currentZoom,
      anchor: labelLatLng ? { lat: labelLatLng.lat, lng: labelLatLng.lng, point: labelPoint } : null,
      strokeWidth: palC.strokeWidth,
      strokeColor: palC.stroke.slice(),
      fillColor: palC.fill.slice(),
      fillOpacity: palC.fillOpacity,
      labelColor: palC.label.slice(),
      features: resolved.features,
      provenance: resolved.provenance,
      layers: [{
        id: 'country-outline-studio10m',
        title: 'COUNTRY OUTLINE',
        isClosed: true,
        features: resolved.features,
        fillColor: palC.fill.slice(),
        fillOpacity: 75,
        strokeColor: palC.stroke.slice(),
        strokeOpacity: 100
      }],
      labels: resolved.country.label ? [{ name: layerName, point: resolved.country.label, color: palC.label.slice() }] : []
    };

    const activeMapCompId = this.app.compositionController
      ? await this.app.compositionController.resolveActiveMapTarget()
      : this.app.activeCompId;
    if (!activeMapCompId) {
      if (this.app.featureManager) await this.app.featureManager.registerPreview(payload, 'country');
      globalEventBus.emit('toast:show', { message: `${layerName} added as a preview map. Create a composition to draw it in AE.`, type: 'info', duration: 5000 });
      globalEventBus.emit('ui:status', { message: 'Country outline preview only — no active Map composition.', isError: false });
      return { previewOnly: true, featureId: payload.featureId };
    }

    try {
      globalEventBus.emit('ui:status', { message: `Drawing Studio 10m country outline for ${layerName}...`, isError: false });
      if (!this.app.featureManager) throw new Error('FeatureManager is missing.');
      const result = await this.app.featureManager.drawPayloadInAE(payload, 'country');
      if (result.registryDeferred) {
        globalEventBus.emit('toast:show', { message: `${layerName} was drawn in the original composition. Reopen it to refresh Layers.`, type: 'info', duration: 6000 });
        return result;
      }
      globalEventBus.emit('toast:show', { message: `Studio 10m outline created: ${layerName}`, type: 'success' });
      globalEventBus.emit('ui:status', { message: `Studio 10m outline created for ${layerName}.`, isError: false });
      return result;
    } catch (err) {
      globalEventBus.emit('toast:show', { message: `Failed to draw Studio 10m country outline: ${err.message}`, type: 'error' });
      globalEventBus.emit('ui:status', { message: `Vector import failed: ${err.message}`, isError: true });
      throw err;
    }
  }

  async drawUltraOsmCountryOutlineFromSearch(data) {
    const countryCode = data && data.countryCode;
    const countryName = data && (data.searchName || (data.identity && data.identity.displayLabel) || countryCode);

    let osmService = (this.app && this.app.osmBoundaryService) || this.osmBoundaryService;
    if (!osmService) {
      const OsmBoundaryServiceClass = typeof OsmBoundaryService !== 'undefined'
        ? OsmBoundaryService
        : (typeof window !== 'undefined' ? window.OsmBoundaryService : null);
      if (!OsmBoundaryServiceClass) {
        throw new Error('OsmBoundaryService is unavailable.');
      }
      osmService = new OsmBoundaryServiceClass(this.app ? this.app.geoDataRepository : this.geoDataRepository);
      this.osmBoundaryService = osmService;
    }

    const mapState = this.app && this.app.session && this.app.session.mapState;
    const currentZoom = (mapState && Number.isFinite(mapState.compZoom)) ? mapState.compZoom : 6;
    const centerLat = (mapState && Number.isFinite(mapState.latitude)) ? mapState.latitude : null;
    const centerLng = (mapState && Number.isFinite(mapState.longitude)) ? mapState.longitude : null;

    if (typeof globalEventBus !== 'undefined') {
      globalEventBus.emit('ui:status', { message: `Fetching Ultra OSM boundary for ${countryName} (adapting to Zoom ${currentZoom.toFixed(1)})...`, isError: false });
    }

    let resolved = await osmService.resolveCountryBoundaryAsync(countryCode, countryName, data && data.item, {
      compZoom: currentZoom,
      centerLat,
      centerLng
    });

    // If Ultra OSM query fails or network is offline, gracefully fall back to Studio 10m Ultra-HD
    if (!resolved || !resolved.ok || !resolved.features || !resolved.features.length) {
      const failureReason = (resolved && resolved.message) || 'Ultra OSM boundary unavailable.';
      console.warn(`[VectorMapManager] Ultra OSM unavailable (${failureReason}). Falling back to Studio 10m Ultra-HD.`);
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', {
          message: `Ultra OSM network unavailable: drawing Studio 10m Ultra-HD (Offline) instead.`,
          type: 'info',
          duration: 6000
        });
        globalEventBus.emit('ui:status', { message: 'Ultra OSM network offline — drawing Studio 10m Ultra-HD.', isError: false });
      }
      return this.drawStudioCountryOutlineFromSearch(data);
    }

    const vectorLimits = this._validateVectorComplexity(resolved.features);
    if (!vectorLimits.ok) {
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', { message: vectorLimits.message, type: 'error', duration: 6000 });
      }
      return;
    }

    const formattedCountryName = this._formatCountryName(resolved.country) || countryName;
    const layerName = formattedCountryName;
    const featureSignature = this._getFeatureSignature(resolved.country, resolved.features, 'ultra-osm');
    const labelPoint = resolved.country.label || null;
    const labelLatLng = labelPoint ? this._worldPointToLatLng(labelPoint[0], labelPoint[1]) : null;

    const canonicalCode = String((resolved.country && resolved.country.iso3) || countryCode || '').trim().toUpperCase();
    const palC = this._getActivePaletteColors();
    const payload = {
      dataTier: 'ultra-osm',
      dataset: `osm-boundaries/${canonicalCode}.json`,
      selectionRule: 'OpenStreetMap Admin Level 2 exterior boundary with high-precision coastline',
      layerName: layerName,
      displayName: layerName,
      featureId: `country-${canonicalCode}-ultra-osm`,
      sourceId: `${canonicalCode}-ultra-osm`,
      featureSignature: featureSignature,
      referenceZoom: currentZoom,
      anchor: labelLatLng ? { lat: labelLatLng.lat, lng: labelLatLng.lng, point: labelPoint } : null,
      strokeWidth: palC.strokeWidth,
      strokeColor: palC.stroke.slice(),
      fillColor: palC.fill.slice(),
      fillOpacity: palC.fillOpacity,
      labelColor: palC.label.slice(),
      features: resolved.features,
      provenance: resolved.provenance,
      layers: [{
        id: 'country-outline-ultra-osm',
        title: 'COUNTRY OUTLINE',
        isClosed: true,
        features: resolved.features,
        fillColor: palC.fill.slice(),
        fillOpacity: 75,
        strokeColor: palC.stroke.slice(),
        strokeOpacity: 100
      }],
      labels: resolved.country.label ? [{ name: layerName, point: resolved.country.label, color: palC.label.slice() }] : []
    };

    const activeMapCompId = this.app && this.app.compositionController
      ? await this.app.compositionController.resolveActiveMapTarget()
      : (this.app ? this.app.activeCompId : null);

    if (!activeMapCompId) {
      if (this.app && this.app.featureManager) await this.app.featureManager.registerPreview(payload, 'country');
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', { message: `${layerName} added as preview map. Create a composition to draw it in AE.`, type: 'info', duration: 5000 });
        globalEventBus.emit('ui:status', { message: 'Country outline preview only — no active Map composition.', isError: false });
      }
      return { previewOnly: true, featureId: payload.featureId };
    }

    try {
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('ui:status', { message: `Drawing Ultra OSM outline for ${layerName}...`, isError: false });
      }
      if (!this.app || !this.app.featureManager) throw new Error('FeatureManager is missing.');
      const result = await this.app.featureManager.drawPayloadInAE(payload, 'country');
      if (result.registryDeferred) {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: `${layerName} drawn in original composition. Reopen it to refresh Layers.`, type: 'info', duration: 6000 });
        }
        return result;
      }
      const ptCount = resolved.pointCount ? ` (${resolved.pointCount.toLocaleString()} points)` : '';
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', { message: `Ultra OSM outline created: ${layerName}${ptCount}`, type: 'success' });
        globalEventBus.emit('ui:status', { message: `Ultra OSM outline created for ${layerName}.`, isError: false });
      }
      return result;
    } catch (err) {
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', { message: `Failed to draw Ultra OSM outline: ${err.message}`, type: 'error' });
        globalEventBus.emit('ui:status', { message: `Vector import failed: ${err.message}`, isError: true });
      }
      throw err;
    }
  }

  /**
   * Draws an already validated GeoJSON document into the active OpenGeo map
   * composition. Preview ownership stays in GeoJSONLayer; this method owns
   * only the bounded, temporary-file-backed AE transaction.
   */
  async drawGeoJSONInAE(validation, fileInfo = {}) {
    const hasResolver = this.app && this.app.compositionController &&
      typeof this.app.compositionController.resolveActiveMapTarget === 'function';
    const compId = hasResolver
      ? await this.app.compositionController.resolveActiveMapTarget()
      : (this.app ? this.app.activeCompId : null);
    if (!compId) {
      const error = new Error('Create a Map composition before drawing GeoJSON in After Effects.');
      error.code = 'GEOJSON_COMP_REQUIRED';
      throw error;
    }
    if (!this.app.activeCompId) this.app.activeCompId = compId;
    if (!validation || !validation.ok || !Array.isArray(validation.features)) {
      const error = new Error('GeoJSON must pass validation before it can be drawn in After Effects.');
      error.code = 'GEOJSON_VALIDATION_REQUIRED';
      throw error;
    }
    if (!this.app.featureManager) throw new Error('FeatureManager is missing.');

    const payload = this._buildGeoJSONPayload(validation, fileInfo.name || 'GeoJSON', fileInfo);
    await new Promise(resolve => setTimeout(resolve, 0));
    const result = await this.app.featureManager.drawPayloadInAE(payload, 'geojson');
    return Object.assign({ layerName: payload.layerName }, result || {});
  }

  _getGeoJSONEngine() {
    if (typeof window !== 'undefined' && window.GeoJSONEngine) return window.GeoJSONEngine;
    if (typeof global !== 'undefined' && global.GeoJSONEngine) return global.GeoJSONEngine;
    if (typeof globalThis !== 'undefined' && globalThis.GeoJSONEngine) return globalThis.GeoJSONEngine;
    if (typeof GeoJSONEngine !== 'undefined') return GeoJSONEngine;
    const req = typeof module !== 'undefined' && module.require ? module.require.bind(module) : (typeof require === 'function' ? require : null);
    if (req) {
      try {
        const path = req('path');
        return req(path.resolve(__dirname, 'GeoJSONEngine.js'));
      } catch (e1) {}
      try {
        return req('./GeoJSONEngine.js');
      } catch (e2) {}
    }
    return null;
  }

  _ringArea(ring) {
    if (!Array.isArray(ring) || ring.length < 3) return 0;
    let sum = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const p1 = ring[j];
      const p2 = ring[i];
      sum += (p2[0] - p1[0]) * (p2[1] + p1[1]);
    }
    return Math.abs(sum / 2);
  }

  _buildGeoJSONPayload(validation, fileName, options = {}) {
    const importConfig = options && options.importConfig;
    if (!importConfig) {
      return this._buildLegacyGeoJSONPayload(validation, fileName);
    }
    return this._buildCustomGeoJSONPayload(validation, fileName, importConfig);
  }

  _buildLegacyGeoJSONPayload(validation, fileName) {
    const layerName = this._getGeoJSONLayerName(fileName);
    // Content participates in identity: two different uploads with the same
    // filename remain independently manageable, while re-importing the exact
    // same document replaces its own AE feature atomically.
    const identityMaterial = `${layerName.toLowerCase()}|${JSON.stringify(validation.data || validation.features)}`;
    const featureSignature = `geojson-${this._hashText(identityMaterial)}`;
    const groups = { polygons: [], lines: [], points: [] };
    for (let index = 0; index < validation.features.length; index++) {
      const feature = validation.features[index];
      if (feature && feature.geometry) this._collectGeoJSONGeometry(feature.geometry, groups);
    }

    const palC = this._getActivePaletteColors();
    const layers = [];
    if (groups.polygons.length) {
      layers.push({
        id: 'geojson-polygons', title: 'POLYGONS', isClosed: true,
        features: [{ id: 'geojson-polygons', name: 'Polygons', isClosed: true, rings: groups.polygons }],
        fillColor: palC.fill.slice(),
        fillOpacity: 75,
        strokeColor: palC.stroke.slice(),
        strokeOpacity: 100
      });
    }
    if (groups.lines.length) {
      layers.push({
        id: 'geojson-lines', title: 'LINES', isClosed: false,
        features: [{ id: 'geojson-lines', name: 'Lines', isClosed: false, rings: groups.lines }],
        fillOpacity: 0,
        strokeColor: palC.fill.slice(),
        strokeOpacity: 100
      });
    }
    if (groups.points.length) {
      layers.push({
        id: 'geojson-points', title: 'POINTS', isClosed: true,
        features: [{ id: 'geojson-points', name: 'Points', isClosed: true, rings: groups.points }],
        fillColor: palC.fill.slice(),
        fillOpacity: 100,
        strokeColor: palC.stroke.slice(),
        strokeOpacity: 100
      });
    }
    if (!layers.length) {
      const error = new Error('GeoJSON contains no drawable geometry.');
      error.code = 'GEOJSON_GEOMETRY_EMPTY';
      throw error;
    }

    const currentZoom = (this.app && this.app.session && this.app.session.mapState && Number.isFinite(this.app.session.mapState.compZoom))
      ? this.app.session.mapState.compZoom : 6;
    const payload = {
      dataset: 'uploaded-geojson',
      selectionRule: 'validated GeoJSON projected to OpenGeo Web Mercator',
      sourceName: String(fileName || 'GeoJSON').slice(0, 512),
      sourceId: String(fileName || 'GeoJSON').slice(0, 160),
      layerName,
      displayName: layerName,
      featureId: featureSignature,
      featureSignature,
      referenceZoom: currentZoom,
      strokeWidth: palC.strokeWidth,
      strokeColor: palC.stroke.slice(),
      fillColor: palC.fill.slice(),
      fillOpacity: palC.fillOpacity,
      labelColor: palC.label.slice(),
      layers,
      labels: []
    };
    payload.anchor = this._getPayloadAnchor(payload);
    return payload;
  }

  _buildSelectedSignatureMaterial(layerName, mode, selectedFeatures, blocColor = '') {
    let fnv = 2166136261;
    const mix = (str) => {
      for (let k = 0; k < str.length; k++) {
        fnv ^= str.charCodeAt(k);
        fnv = Math.imul(fnv, 16777619);
      }
    };
    const sampleCoords = (node) => {
      if (!Array.isArray(node) || !node.length) return '';
      if (typeof node[0] === 'number') return `${Number(node[0]).toFixed(4)},${Number(node[1]).toFixed(4)}`;
      const first = sampleCoords(node[0]);
      const mid = node.length > 2 ? sampleCoords(node[Math.floor(node.length / 2)]) : '';
      const last = node.length > 1 ? sampleCoords(node[node.length - 1]) : '';
      return `${node.length}:${first}:${mid}:${last}`;
    };
    const count = Array.isArray(selectedFeatures) ? selectedFeatures.length : 0;
    for (let i = 0; i < count; i++) {
      const f = selectedFeatures[i];
      if (!f) continue;
      const g = f.geometry || {};
      const p = f.properties || {};
      const name = p.name || p.NAME || f.id || '';
      const coordSig = g.type === 'GeometryCollection' && Array.isArray(g.geometries)
        ? g.geometries.slice(0, 4).map(sub => sub && sub.coordinates ? sampleCoords(sub.coordinates) : '').join(';')
        : sampleCoords(g.coordinates);
      mix(`${i}:${g.type || ''}:${name}:${coordSig}|`);
    }
    const modeColor = mode === 'bloc' && blocColor ? String(blocColor).toLowerCase() : '';
    return `${String(layerName || '').toLowerCase()}|${mode}|${modeColor}|${count}|${(fnv >>> 0).toString(36)}`;
  }

  _buildCustomGeoJSONPayload(validation, fileName, importConfig) {
    const engine = this._getGeoJSONEngine();
    const palC = this._getActivePaletteColors();
    const isBloc = importConfig.mode === 'bloc';
    const layerName = this._getGeoJSONLayerName(isBloc ? (importConfig.blocName || fileName) : fileName);
    if (Array.isArray(importConfig.selectedFeatures) && importConfig.selectedFeatures.length === 0) {
      const emptyErr = new Error('Select at least one feature before importing.');
      emptyErr.code = 'GEOJSON_SELECTION_EMPTY';
      throw emptyErr;
    }
    const selectedFeatures = Array.isArray(importConfig.selectedFeatures) && importConfig.selectedFeatures.length
      ? importConfig.selectedFeatures
      : validation.features;

    const identityMaterial = this._buildSelectedSignatureMaterial(layerName, importConfig.mode, selectedFeatures, importConfig.blocColor);
    const editingId = importConfig && typeof importConfig.editingFeatureId === 'string' && importConfig.editingFeatureId.trim()
      ? importConfig.editingFeatureId.trim()
      : null;
    const featureSignature = editingId || `geojson-${this._hashText(identityMaterial)}`;
    const layers = [];
    const labels = [];

    if (isBloc) {
      // Unified Bloc mode
      let merged = null;
      if (engine && typeof engine.mergeFeaturesAsUnifiedBloc === 'function') {
        merged = engine.mergeFeaturesAsUnifiedBloc(selectedFeatures, {
          snapPrecision: 1e-4,
          removeInternalSlivers: true
        });
      }
      if (!merged) {
        const turfObj = (typeof window !== 'undefined' && window.turf) ||
          (typeof global !== 'undefined' && global.turf) ||
          (typeof globalThis !== 'undefined' && globalThis.turf) ||
          (typeof self !== 'undefined' && self.turf) ||
          (typeof turf !== 'undefined' ? turf : null);
        if (turfObj && typeof turfObj.union === 'function') {
          try {
            const fc = { type: 'FeatureCollection', features: selectedFeatures };
            merged = turfObj.union(fc);
          } catch (tErr) {}
        }
      }
      const groups = { polygons: [], lines: [], points: [] };
      const getArea = (r) => (engine && typeof engine.signedRingArea === 'function')
        ? Math.abs(engine.signedRingArea(r))
        : this._ringArea(r);
      if (merged && merged.geometry) {
        let geomToCollect = merged.geometry;
        if (importConfig.singleShape === true && !importConfig.preserveIslands && geomToCollect.type === 'MultiPolygon' && Array.isArray(geomToCollect.coordinates) && geomToCollect.coordinates.length > 1) {
          let bestPoly = geomToCollect.coordinates[0];
          let bestArea = bestPoly && bestPoly[0] ? getArea(bestPoly[0]) : 0;
          for (let pi = 1; pi < geomToCollect.coordinates.length; pi++) {
            const poly = geomToCollect.coordinates[pi];
            const area = poly && poly[0] ? getArea(poly[0]) : 0;
            if (area > bestArea) {
              bestArea = area;
              bestPoly = poly;
            }
          }
          // Preserve main island exterior AND its inner holes
          geomToCollect = { type: 'Polygon', coordinates: bestPoly || [] };
        }
        this._collectGeoJSONGeometry(geomToCollect, groups);
      } else {
        for (let i = 0; i < selectedFeatures.length; i++) {
          if (selectedFeatures[i] && selectedFeatures[i].geometry) {
            this._collectGeoJSONGeometry(selectedFeatures[i].geometry, groups);
          }
        }
      }
      // Preserve lines and points from original selection when merged only unioned polygons
      if (merged && merged.geometry) {
        for (let i = 0; i < selectedFeatures.length; i++) {
          const g = selectedFeatures[i] && selectedFeatures[i].geometry;
          if (!g) continue;
          if (g.type === 'LineString' || g.type === 'MultiLineString' || g.type === 'Point' || g.type === 'MultiPoint' || g.type === 'GeometryCollection') {
            if (g.type === 'GeometryCollection') {
              const stack = [g];
              while (stack.length) {
                const cur = stack.pop();
                if (!cur) continue;
                if (cur.type === 'GeometryCollection' && Array.isArray(cur.geometries)) {
                  for (let k = 0; k < cur.geometries.length; k++) stack.push(cur.geometries[k]);
                } else if (cur.type === 'LineString' || cur.type === 'MultiLineString' || cur.type === 'Point' || cur.type === 'MultiPoint') {
                  this._collectGeoJSONGeometry(cur, groups);
                }
              }
            } else {
              this._collectGeoJSONGeometry(g, groups);
            }
          }
        }
      }

      if (groups.polygons.length > 1) {
        groups.polygons.sort((a, b) => getArea(b) - getArea(a));
      }

      if (importConfig.autoSimplify && engine && typeof engine.simplifyMercatorRing === 'function') {
        let totalPts = 0;
        for (let r = 0; r < groups.polygons.length; r++) totalPts += groups.polygons[r].length;
        for (let l = 0; l < groups.lines.length; l++) totalPts += groups.lines[l].length;
        if (totalPts > 3500) {
          const tol = Math.max(2, (totalPts - 3500) / 400);
          groups.polygons = groups.polygons.map(ring => engine.simplifyMercatorRing(ring, tol));
          if (typeof engine.douglasPeucker === 'function') {
            const sqTol = tol * tol;
            groups.lines = groups.lines.map(line => (line.length > 8 ? engine.douglasPeucker(line, sqTol) : line));
          }
        }
      }

      const blocColor = (engine && engine.hexToRgb01)
        ? engine.hexToRgb01(importConfig.blocColor || palC.primaryHex)
        : palC.fill.slice(0, 3);
      const blocName = importConfig.blocName || 'Unified Bloc';

      if (groups.polygons.length) {
        layers.push({
          id: 'geojson-bloc-poly',
          title: blocName.toUpperCase(),
          isClosed: true,
          features: [{ id: 'geojson-bloc-poly', name: blocName, isClosed: true, rings: groups.polygons }],
          fillColor: [blocColor[0], blocColor[1], blocColor[2], 1.0],
          fillOpacity: 75,
          strokeColor: palC.stroke.slice(),
          strokeOpacity: 100
        });
      }
      if (groups.lines.length) {
        layers.push({
          id: 'geojson-bloc-lines',
          title: `${blocName} (Lines)`.toUpperCase(),
          isClosed: false,
          features: [{ id: 'geojson-bloc-lines', name: `${blocName} Lines`, isClosed: false, rings: groups.lines }],
          fillOpacity: 0,
          strokeColor: [blocColor[0], blocColor[1], blocColor[2], 1.0],
          strokeOpacity: 100
        });
      }
      if (groups.points.length) {
        layers.push({
          id: 'geojson-bloc-points',
          title: `${blocName} (Points)`.toUpperCase(),
          isClosed: true,
          features: [{ id: 'geojson-bloc-points', name: `${blocName} Points`, isClosed: true, rings: groups.points }],
          fillColor: [blocColor[0], blocColor[1], blocColor[2], 1.0],
          fillOpacity: 100,
          strokeColor: palC.stroke.slice(),
          strokeOpacity: 100
        });
      }

      if (importConfig.createLabels && engine && typeof engine.computeFeatureVisualLabelPosition === 'function') {
        const geom = merged ? merged.geometry : (selectedFeatures[0] && selectedFeatures[0].geometry);
        const blocLayerId = layers.length ? layers[0].id : 'geojson-bloc-poly';
        const labelEntry = this._buildGeoJSONLabel(blocName, engine.computeFeatureVisualLabelPosition(geom), blocLayerId);
        if (labelEntry) labels.push(labelEntry);
      }
    } else {
      // Separate Features mode with global vertex budget auto-simplification
      const metas = importConfig.featureMetas || [];
      let totalSelectedVerts = 0;
      if (importConfig.autoSimplify && engine && typeof engine.countGeometryVertices === 'function') {
        for (let i = 0; i < selectedFeatures.length; i++) {
          totalSelectedVerts += engine.countGeometryVertices(selectedFeatures[i] && selectedFeatures[i].geometry);
        }
      }
      const globalTol = (importConfig.autoSimplify && totalSelectedVerts > 4000)
        ? Math.max(1.5, Math.min(18, (totalSelectedVerts - 4000) / 800))
        : 0;
      const createLabelLimit = 250;

      const polyEntries = [];
      const lineEntries = [];
      const pointEntries = [];

      for (let i = 0; i < selectedFeatures.length; i++) {
        const feat = selectedFeatures[i];
        if (!feat || !feat.geometry) continue;
        const meta = metas[i] || (engine && engine.resolveFeatureMetadata ? engine.resolveFeatureMetadata(feat, i, { palette: palC.categorical, strokeColor: palC.strokeHex }) : {
          name: `Feature ${i + 1}`,
          fillColor: palC.primaryHex,
          fillOpacity: palC.fillOpacity
        });

        const featGroups = { polygons: [], lines: [], points: [] };
        this._collectGeoJSONGeometry(feat.geometry, featGroups);

        if (importConfig.autoSimplify && engine && typeof engine.simplifyMercatorRing === 'function') {
          let pts = 0;
          for (let r = 0; r < featGroups.polygons.length; r++) pts += featGroups.polygons[r].length;
          for (let l = 0; l < featGroups.lines.length; l++) pts += featGroups.lines[l].length;
          const localTol = pts > 4000 ? Math.max(2, (pts - 4000) / 400) : globalTol;
          if (localTol > 0) {
            featGroups.polygons = featGroups.polygons.map(ring => (ring.length > 16 ? engine.simplifyMercatorRing(ring, localTol) : ring));
            if (typeof engine.douglasPeucker === 'function') {
              const sqTol = localTol * localTol;
              featGroups.lines = featGroups.lines.map(line => (line.length > 16 ? engine.douglasPeucker(line, sqTol) : line));
            }
          }
        }

        const colorRgb = (engine && engine.hexToRgb01)
          ? engine.hexToRgb01(meta.fillColor || palC.primaryHex)
          : palC.fill.slice(0, 3);
        const colorVec = [colorRgb[0], colorRgb[1], colorRgb[2], 1.0];
        const fOpacity = meta.fillOpacity !== undefined ? meta.fillOpacity : 65;

        if (featGroups.polygons.length) {
          polyEntries.push({
            idx: i,
            name: meta.name,
            fillColor: colorVec,
            fillOpacity: fOpacity,
            rings: featGroups.polygons
          });
        }
        if (featGroups.lines.length) {
          lineEntries.push({
            idx: i,
            name: `${meta.name} Lines`,
            title: `${meta.name} (Lines)`.toUpperCase(),
            fillColor: colorVec,
            rings: featGroups.lines
          });
        }
        if (featGroups.points.length) {
          pointEntries.push({
            idx: i,
            name: `${meta.name} Points`,
            title: `${meta.name} (Points)`.toUpperCase(),
            fillColor: colorVec,
            rings: featGroups.points
          });
        }

        if (importConfig.createLabels && labels.length < createLabelLimit && engine && typeof engine.computeFeatureVisualLabelPosition === 'function') {
          const targetKind = featGroups.polygons.length
            ? 'poly'
            : (featGroups.lines.length ? 'line' : (featGroups.points.length ? 'pt' : null));
          const labelEntry = this._buildGeoJSONLabel(meta.name, engine.computeFeatureVisualLabelPosition(feat.geometry));
          if (labelEntry) {
            labelEntry._featureIdx = i;
            labelEntry._targetKind = targetKind;
            labels.push(labelEntry);
          }
        }
      }

      const rawLayerCount = polyEntries.length + lineEntries.length + pointEntries.length;
      if (rawLayerCount <= 18) {
        for (let li = 0; li < labels.length; li++) {
          const lbl = labels[li];
          if (lbl._targetKind === 'poly') lbl.layerId = `geojson-poly-${lbl._featureIdx}`;
          else if (lbl._targetKind === 'line') lbl.layerId = `geojson-line-${lbl._featureIdx}`;
          else if (lbl._targetKind === 'pt') lbl.layerId = `geojson-pt-${lbl._featureIdx}`;
          delete lbl._featureIdx;
          delete lbl._targetKind;
        }
        for (let k = 0; k < polyEntries.length; k++) {
          const e = polyEntries[k];
          layers.push({
            id: `geojson-poly-${e.idx}`,
            title: e.name.toUpperCase(),
            isClosed: true,
            features: [{ id: `feat-${e.idx}`, name: e.name, isClosed: true, rings: e.rings }],
            fillColor: e.fillColor,
            fillOpacity: e.fillOpacity,
            strokeColor: palC.stroke.slice(),
            strokeOpacity: 100
          });
        }
        for (let k = 0; k < lineEntries.length; k++) {
          const e = lineEntries[k];
          layers.push({
            id: `geojson-line-${e.idx}`,
            title: e.title,
            isClosed: false,
            features: [{ id: `feat-lines-${e.idx}`, name: e.name, isClosed: false, rings: e.rings }],
            fillOpacity: 0,
            strokeColor: e.fillColor,
            strokeOpacity: 100
          });
        }
        for (let k = 0; k < pointEntries.length; k++) {
          const e = pointEntries[k];
          layers.push({
            id: `geojson-pt-${e.idx}`,
            title: e.title,
            isClosed: true,
            features: [{ id: `feat-pts-${e.idx}`, name: e.name, isClosed: true, rings: e.rings }],
            fillColor: e.fillColor,
            fillOpacity: 100,
            strokeColor: palC.stroke.slice(),
            strokeOpacity: 100
          });
        }
      } else {
        // Group large Separate selections into typed layers with per-feature style metadata to stay well under AE's 20-layer cap
        for (let li = 0; li < labels.length; li++) {
          const lbl = labels[li];
          if (lbl._targetKind === 'poly') lbl.layerId = 'geojson-sep-polys';
          else if (lbl._targetKind === 'line') lbl.layerId = 'geojson-sep-lines';
          else if (lbl._targetKind === 'pt') lbl.layerId = 'geojson-sep-pts';
          delete lbl._featureIdx;
          delete lbl._targetKind;
        }
        if (polyEntries.length) {
          layers.push({
            id: 'geojson-sep-polys',
            title: `${layerName} (Polygons)`.toUpperCase(),
            isClosed: true,
            perFeatureStyle: true,
            features: polyEntries.map(e => ({
              id: `feat-${e.idx}`,
              name: e.name,
              isClosed: true,
              fillColor: e.fillColor,
              fillOpacity: e.fillOpacity,
              strokeColor: palC.stroke.slice(),
              strokeOpacity: 100,
              rings: e.rings
            })),
            fillColor: polyEntries[0].fillColor,
            fillOpacity: polyEntries[0].fillOpacity,
            strokeColor: palC.stroke.slice(),
            strokeOpacity: 100
          });
        }
        if (lineEntries.length) {
          layers.push({
            id: 'geojson-sep-lines',
            title: `${layerName} (Lines)`.toUpperCase(),
            isClosed: false,
            perFeatureStyle: true,
            features: lineEntries.map(e => ({
              id: `feat-lines-${e.idx}`,
              name: e.name,
              isClosed: false,
              fillColor: e.fillColor,
              fillOpacity: 0,
              strokeColor: e.fillColor,
              strokeOpacity: 100,
              rings: e.rings
            })),
            fillOpacity: 0,
            strokeColor: lineEntries[0].fillColor,
            strokeOpacity: 100
          });
        }
        if (pointEntries.length) {
          layers.push({
            id: 'geojson-sep-pts',
            title: `${layerName} (Points)`.toUpperCase(),
            isClosed: true,
            perFeatureStyle: true,
            features: pointEntries.map(e => ({
              id: `feat-pts-${e.idx}`,
              name: e.name,
              isClosed: true,
              fillColor: e.fillColor,
              fillOpacity: 100,
              strokeColor: palC.stroke.slice(),
              strokeOpacity: 100,
              rings: e.rings
            })),
            fillColor: pointEntries[0].fillColor,
            fillOpacity: 100,
            strokeColor: palC.stroke.slice(),
            strokeOpacity: 100
          });
        }
      }
    }

    if (!layers.length) {
      const error = new Error('GeoJSON contains no drawable geometry for the selected features.');
      error.code = 'GEOJSON_GEOMETRY_EMPTY';
      throw error;
    }

    const currentZoom = (this.app && this.app.session && this.app.session.mapState && Number.isFinite(this.app.session.mapState.compZoom))
      ? this.app.session.mapState.compZoom : 6;
    const payload = {
      dataset: 'uploaded-geojson',
      selectionRule: 'custom GeoJSON selection projected to OpenGeo Web Mercator',
      sourceName: String(fileName || 'GeoJSON').slice(0, 512),
      sourceId: String(fileName || 'GeoJSON').slice(0, 160),
      layerName,
      displayName: isBloc ? (importConfig.blocName || layerName) : layerName,
      featureId: featureSignature,
      featureSignature,
      referenceZoom: currentZoom,
      standUpright: Boolean(importConfig.standUpright),
      studioState: importConfig && importConfig.studioState ? importConfig.studioState : null,
      strokeWidth: palC.strokeWidth,
      strokeColor: palC.stroke.slice(),
      fillColor: palC.fill.slice(),
      fillOpacity: palC.fillOpacity,
      labelColor: palC.label.slice(),
      layers,
      labels
    };
    if (labels.length === 1 && labels[0].point && Number.isFinite(labels[0].lat) && Number.isFinite(labels[0].lng)) {
      payload.anchor = { lat: labels[0].lat, lng: labels[0].lng, point: labels[0].point.slice() };
    } else {
      payload.anchor = this._getPayloadAnchor(payload);
    }
    return payload;
  }

  buildGeoJSONPreviewPayload(validation, fileName, options = {}) {
    if (!validation || !validation.ok || !Array.isArray(validation.features)) throw new Error('GeoJSON must pass validation before preview registration.');
    return this._buildGeoJSONPayload(validation, fileName || 'GeoJSON', options);
  }

  _getPayloadAnchor(payload) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    (payload.layers || []).forEach(layer => (layer.features || []).forEach(feature => (feature.rings || []).forEach(ring => ring.forEach(point => {
      if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return;
      minX = Math.min(minX, point[0]); maxX = Math.max(maxX, point[0]); minY = Math.min(minY, point[1]); maxY = Math.max(maxY, point[1]);
    }))));
    if (!Number.isFinite(minX)) return null;
    const point = [(minX + maxX) / 2, (minY + maxY) / 2];
    const latLng = this._worldPointToLatLng(point[0], point[1]);
    return { lat: latLng.lat, lng: latLng.lng, point };
  }

  _worldPointToLatLng(x, y) {
    if (typeof MercatorProjection !== 'undefined') return MercatorProjection.worldPointToLatLng(x, y, 10, 256);
    const worldSize = 262144;
    const lng = x / worldSize * 360 - 180;
    const n = Math.PI - 2 * Math.PI * y / worldSize;
    return { lat: 180 / Math.PI * Math.atan(Math.sinh(n)), lng };
  }

  _collectGeoJSONGeometry(geometry, groups) {
    if (!geometry) return;
    const type = geometry.type;
    const coordinates = geometry.coordinates;
    if (type === 'GeometryCollection') {
      const geometries = geometry.geometries || [];
      for (let index = 0; index < geometries.length; index++) this._collectGeoJSONGeometry(geometries[index], groups);
    } else if (type === 'Point') {
      this._addGeoJSONPointMarker(coordinates, groups.points);
    } else if (type === 'MultiPoint') {
      for (let index = 0; index < coordinates.length; index++) this._addGeoJSONPointMarker(coordinates[index], groups.points);
    } else if (type === 'LineString') {
      this._addGeoJSONPath(coordinates, groups.lines, false);
    } else if (type === 'MultiLineString') {
      for (let index = 0; index < coordinates.length; index++) this._addGeoJSONPath(coordinates[index], groups.lines, false);
    } else if (type === 'Polygon') {
      for (let index = 0; index < coordinates.length; index++) this._addGeoJSONPath(coordinates[index], groups.polygons, true);
    } else if (type === 'MultiPolygon') {
      for (let polygonIndex = 0; polygonIndex < coordinates.length; polygonIndex++) {
        for (let ringIndex = 0; ringIndex < coordinates[polygonIndex].length; ringIndex++) {
          this._addGeoJSONPath(coordinates[polygonIndex][ringIndex], groups.polygons, true);
        }
      }
    }
  }

  _addGeoJSONPath(coordinates, target, closed) {
    if (!Array.isArray(coordinates)) return;
    const projected = [];
    const worldSize = 262144;
    for (let index = 0; index < coordinates.length; index++) {
      const point = this._projectGeoJSONPoint(coordinates[index]);
      if (!point) continue;
      if (projected.length) {
        const previousX = projected[projected.length - 1][0];
        while (point[0] - previousX > worldSize / 2) point[0] -= worldSize;
        while (point[0] - previousX < -worldSize / 2) point[0] += worldSize;
      }
      const previous = projected[projected.length - 1];
      if (!previous || previous[0] !== point[0] || previous[1] !== point[1]) projected.push(point);
    }
    if (closed && projected.length > 1) {
      const first = projected[0];
      const last = projected[projected.length - 1];
      if (first[0] === last[0] && first[1] === last[1]) projected.pop();
    }
    if (projected.length >= (closed ? 3 : 2)) target.push(this._alignGeoJSONPathToCamera(projected, worldSize));
  }

  _addGeoJSONPointMarker(coordinate, target) {
    const point = this._projectGeoJSONPoint(coordinate);
    if (!point) return;
    const radius = 48;
    target.push(this._alignGeoJSONPathToCamera([
      [point[0], point[1] - radius], [point[0] + radius, point[1]],
      [point[0], point[1] + radius], [point[0] - radius, point[1]]
    ], 262144));
  }

  _projectGeoJSONPoint(coordinate) {
    if (!Array.isArray(coordinate) || coordinate.length < 2) return null;
    const lng = Number(coordinate[0]);
    const lat = Number(coordinate[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    if (typeof MercatorProjection !== 'undefined') {
      const point = MercatorProjection.latLngToWorldPoint(lat, lng, 10, 256);
      return [point.x, point.y];
    }
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const sinLat = Math.sin(safeLat * Math.PI / 180);
    return [
      ((lng + 180) / 360) * 262144,
      ((1 - Math.log((1 + sinLat) / (1 - sinLat)) / (2 * Math.PI)) / 2) * 262144
    ];
  }

  _buildGeoJSONLabel(name, pos, layerId = null) {
    if (!pos) return null;
    const rawPt = this._projectGeoJSONPoint([pos.lon, pos.lat]);
    if (!rawPt) return null;
    const aligned = this._alignGeoJSONPathToCamera([rawPt], 262144);
    const palC = this._getActivePaletteColors();
    const entry = {
      name,
      text: name,
      point: aligned[0] || rawPt,
      lat: pos.lat,
      lng: pos.lon,
      color: palC.label.slice()
    };
    if (layerId) entry.layerId = String(layerId);
    return entry;
  }

  _alignGeoJSONPathToCamera(path, worldSize) {
    if (!path.length || !this.app || !this.app.mapState) return path;
    const longitude = Number(this.app.mapState.longitude);
    if (!Number.isFinite(longitude)) return path;
    const centerX = ((longitude + 180) / 360) * worldSize;
    let averageX = 0;
    for (let index = 0; index < path.length; index++) averageX += path[index][0];
    averageX /= path.length;
    const shift = Math.round((centerX - averageX) / worldSize) * worldSize;
    if (!shift) return path;
    return path.map(point => [point[0] + shift, point[1]]);
  }

  _getGeoJSONLayerName(fileName) {
    const base = String(fileName || 'GeoJSON')
      .replace(/\.(geojson|json)$/i, '')
      .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return (`GeoJSON — ${base || 'Imported Map'}`).slice(0, 160);
  }

  _hashText(value) {
    let hash = 2166136261;
    const text = String(value || '');
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = (hash * 16777619) >>> 0;
    }
    return hash.toString(36);
  }

  _getFeatureSignature(country, features, tier = 'country-outlines-10m-v1') {
    const material = `${country.iso3}|${features.map(feature => feature.id).sort().join('|')}|${tier}`;
    let hash = 2166136261;
    for (let index = 0; index < material.length; index++) {
      hash ^= material.charCodeAt(index);
      hash = (hash * 16777619) >>> 0;
    }
    return `outline-${hash.toString(36)}`;
  }

  _validateVectorComplexity(features) {
    const maxFeatures = 100;
    const maxPoints = 100000;
    if (!Array.isArray(features) || !features.length) return { ok: false, message: 'No local country-outline paths were found.' };
    if (features.length > maxFeatures) return { ok: false, message: 'Too many local country-outline features. Narrow the search result.' };
    let points = 0;
    for (let featureIndex = 0; featureIndex < features.length; featureIndex++) {
      const rings = features[featureIndex].rings || [];
      for (let ringIndex = 0; ringIndex < rings.length; ringIndex++) points += rings[ringIndex].length;
    }
    return points <= maxPoints
      ? { ok: true, points: points }
      : { ok: false, message: `Country-outline import exceeds ${maxPoints.toLocaleString()} points.` };
  }

  _formatCountryName(country) {
    if (!country) return '';
    let c = country;
    const iso3 = country.iso3;
    if (this.app && this.app.geoDataRepository && iso3) {
      const canonical = this.app.geoDataRepository.getCountryOutline(iso3);
      if (canonical && canonical.country) {
        c = Object.assign({}, canonical.country, country);
      }
    }
    const nameAr = (c.nameAr || '').trim();
    const nameEn = (c.name || c.nameLong || c.iso3 || '').trim();
    if (nameAr && nameEn && nameAr !== nameEn) {
      return `${nameAr} ${nameEn}`;
    }
    return nameAr || nameEn || '';
  }

  dispose() {
    this.destroy();
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = VectorMapManager;
else if (typeof window !== 'undefined') window.VectorMapManager = VectorMapManager;
