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
      strokeWidth: Number.isFinite(dna.regionStrokeWidth) ? dna.regionStrokeWidth : 3,
      strokeJoin: dna.regionStrokeJoin || 'round',
      strokeAlign: dna.regionStrokeAlign || 'center'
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
    if (!resolved || !resolved.continent) { globalEventBus.emit('toast:show', { message: 'Continent outline is unavailable.', type: 'error' }); return; }
    const cValid = this._validateVectorComplexity(resolved.features);
    if (!cValid.ok) { globalEventBus.emit('toast:show', { message: cValid.message, type: 'error' }); return; }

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
      strokeJoin: palC.strokeJoin,
      strokeAlign: palC.strokeAlign,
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
        fillOpacity: palC.fillOpacity,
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
      strokeJoin: palC.strokeJoin,
      strokeAlign: palC.strokeAlign,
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
        fillOpacity: palC.fillOpacity,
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
      strokeJoin: palC.strokeJoin,
      strokeAlign: palC.strokeAlign,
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
        fillOpacity: palC.fillOpacity,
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
      strokeJoin: palC.strokeJoin,
      strokeAlign: palC.strokeAlign,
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
        fillOpacity: palC.fillOpacity,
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


  _getFeatureSignature(country, features, tier = 'country-outlines-10m-v1') {
    const material = `${country.iso3}|${features.map(feature => feature.id).sort().join('|')}|${tier}`;
    let hash = 2166136261;
    for (let index = 0; index < material.length; index++) {
      hash ^= material.charCodeAt(index);
      hash = Math.imul(hash, 16777619) >>> 0;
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

if (typeof GeoJSONPayloadBuilder !== 'undefined') Object.assign(VectorMapManager.prototype, GeoJSONPayloadBuilder);

if (typeof module !== 'undefined' && module.exports) module.exports = VectorMapManager;
if (typeof window !== 'undefined') window.VectorMapManager = VectorMapManager;
