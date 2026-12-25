/** GeoJSON Payload Builder Mixin (Ring 2: 06-search-atlas) */
(function () {
  'use strict';

  const GeoJSONPayloadBuilder = {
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
  },

  _ringArea(ring) {
    if (!Array.isArray(ring) || ring.length < 3) return 0;
    let sum = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const p1 = ring[j];
      const p2 = ring[i];
      sum += (p2[0] - p1[0]) * (p2[1] + p1[1]);
    }
    return Math.abs(sum / 2);
  },

  _isContinentGeoJSON(fileName, features) {
    const rawName = String(fileName || '').trim().toLowerCase();
    if (/(^|[\s—_\-/\\])(continent_[a-z]{2,4}|world_continents)(\.|$|[\s—_\-])/.test(rawName)) {
      return true;
    }
    if (!Array.isArray(features) || !features.length) return false;
    let continentHits = 0;
    for (let i = 0; i < features.length; i++) {
      const p = features[i] && features[i].properties ? features[i].properties : null;
      if (!p) continue;
      if (String(p.category || '').toLowerCase() === 'continent' || p.continentCode) {
        continentHits++;
      } else {
        return false;
      }
    }
    return continentHits > 0;
  },

  _buildGeoJSONPayload(validation, fileName, options = {}) {
    const importConfig = options && options.importConfig;
    if (!importConfig) {
      return this._buildLegacyGeoJSONPayload(validation, fileName);
    }
    return this._buildCustomGeoJSONPayload(validation, fileName, importConfig);
  },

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
    const isContinentGeo = this._isContinentGeoJSON(fileName, validation.features);
    const polyLayerId = isContinentGeo ? 'continent-polygons' : 'geojson-polygons';
    const layers = [];
    if (groups.polygons.length) {
      layers.push({
        id: polyLayerId, title: 'POLYGONS', isClosed: true,
        features: [{ id: polyLayerId, name: 'Polygons', isClosed: true, rings: groups.polygons }],
        fillColor: palC.fill.slice(),
        fillOpacity: palC.fillOpacity,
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
    if (isContinentGeo) payload.elevationRole = 'continent';
    payload.anchor = this._getPayloadAnchor(payload);
    return payload;
  },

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
  },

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
    const isContinentGeo = this._isContinentGeoJSON(fileName, selectedFeatures);
    const polyPrefix = isContinentGeo ? 'continent' : 'geojson';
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
          id: `${polyPrefix}-bloc-poly`,
          title: blocName.toUpperCase(),
          isClosed: true,
          features: [{ id: `${polyPrefix}-bloc-poly`, name: blocName, isClosed: true, rings: groups.polygons }],
          fillColor: [blocColor[0], blocColor[1], blocColor[2], 1.0],
          fillOpacity: palC.fillOpacity,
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
        const blocLayerId = layers.length ? layers[0].id : `${polyPrefix}-bloc-poly`;
        const labelEntry = this._buildGeoJSONLabel(blocName, engine.computeFeatureVisualLabelPosition(geom), blocLayerId, palC);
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
          const labelEntry = this._buildGeoJSONLabel(meta.name, engine.computeFeatureVisualLabelPosition(feat.geometry), null, palC);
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
          if (lbl._targetKind === 'poly') lbl.layerId = `${polyPrefix}-poly-${lbl._featureIdx}`;
          else if (lbl._targetKind === 'line') lbl.layerId = `geojson-line-${lbl._featureIdx}`;
          else if (lbl._targetKind === 'pt') lbl.layerId = `geojson-pt-${lbl._featureIdx}`;
          delete lbl._featureIdx;
          delete lbl._targetKind;
        }
        for (let k = 0; k < polyEntries.length; k++) {
          const e = polyEntries[k];
          layers.push({
            id: `${polyPrefix}-poly-${e.idx}`,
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
          if (lbl._targetKind === 'poly') lbl.layerId = `${polyPrefix}-sep-polys`;
          else if (lbl._targetKind === 'line') lbl.layerId = 'geojson-sep-lines';
          else if (lbl._targetKind === 'pt') lbl.layerId = 'geojson-sep-pts';
          delete lbl._featureIdx;
          delete lbl._targetKind;
        }
        if (polyEntries.length) {
          layers.push({
            id: `${polyPrefix}-sep-polys`,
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
    const featLen = selectedFeatures.length;
    const baseSW = Number.isFinite(Number(palC.strokeWidth)) ? Math.max(0, Number(palC.strokeWidth)) : 2.5;
    const smartStrokeWidth = !isBloc && featLen > 80
      ? Math.min(baseSW, 0.5)
      : (!isBloc && featLen > 12 ? Math.min(baseSW, 1.0) : baseSW);
    const smartScaleStroke = !isBloc && featLen > 12;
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
      scaleStrokeWithZoom: smartScaleStroke,
      studioState: importConfig && importConfig.studioState ? importConfig.studioState : null,
      strokeWidth: smartStrokeWidth,
      strokeJoin: palC.strokeJoin || 'round',
      strokeAlign: palC.strokeAlign || 'center',
      strokeColor: palC.stroke.slice(),
      fillColor: palC.fill.slice(),
      fillOpacity: palC.fillOpacity,
      labelColor: palC.label.slice(),
      layers,
      labels
    };
    if (isContinentGeo) payload.elevationRole = 'continent';
    if (labels.length === 1 && labels[0].point && Number.isFinite(labels[0].lat) && Number.isFinite(labels[0].lng)) {
      payload.anchor = { lat: labels[0].lat, lng: labels[0].lng, point: labels[0].point.slice() };
    } else {
      payload.anchor = this._getPayloadAnchor(payload);
    }
    return payload;
  },

  buildGeoJSONPreviewPayload(validation, fileName, options = {}) {
    if (!validation || !validation.ok || !Array.isArray(validation.features)) throw new Error('GeoJSON must pass validation before preview registration.');
    return this._buildGeoJSONPayload(validation, fileName || 'GeoJSON', options);
  },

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
  },

  _worldPointToLatLng(x, y) {
    if (typeof MercatorProjection !== 'undefined') return MercatorProjection.worldPointToLatLng(x, y, 10, 256);
    const worldSize = 262144;
    const lng = x / worldSize * 360 - 180;
    const n = Math.PI - 2 * Math.PI * y / worldSize;
    return { lat: 180 / Math.PI * Math.atan(Math.sinh(n)), lng };
  },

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
  },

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
    if (projected.length >= (closed ? 3 : 2)) {
      if (target.length > 0 && Array.isArray(target[0]) && target[0].length > 0) {
        let refX = 0;
        for (let ri = 0; ri < target[0].length; ri++) refX += target[0][ri][0];
        refX /= target[0].length;
        let avgX = 0;
        for (let pi = 0; pi < projected.length; pi++) avgX += projected[pi][0];
        avgX /= projected.length;
        const shift = Math.round((refX - avgX) / worldSize) * worldSize;
        target.push(shift ? projected.map(pt => [pt[0] + shift, pt[1]]) : projected);
      } else {
        target.push(this._alignGeoJSONPathToCamera(projected, worldSize));
      }
    }
  },

  _addGeoJSONPointMarker(coordinate, target) {
    const point = this._projectGeoJSONPoint(coordinate);
    if (!point) return;
    const radius = 48;
    target.push(this._alignGeoJSONPathToCamera([
      [point[0], point[1] - radius], [point[0] + radius, point[1]],
      [point[0], point[1] + radius], [point[0] - radius, point[1]]
    ], 262144));
  },

  _projectGeoJSONPoint(coordinate) {
    if (!Array.isArray(coordinate) || coordinate.length < 2) return null;
    const lng = Number(coordinate[0]);
    const lat = Number(coordinate[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    const isPos180 = Math.abs(lng - 180) <= 1e-9;
    if (typeof MercatorProjection !== 'undefined') {
      const point = MercatorProjection.latLngToWorldPoint(lat, lng, 10, 256);
      return [isPos180 ? 262144 : point.x, point.y];
    }
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const sinLat = Math.sin(safeLat * Math.PI / 180);
    return [
      isPos180 ? 262144 : (((lng + 180) / 360) * 262144),
      ((1 - Math.log((1 + sinLat) / (1 - sinLat)) / (2 * Math.PI)) / 2) * 262144
    ];
  },

  _buildGeoJSONLabel(name, pos, layerId = null, cachedPalC = null) {
    if (!pos) return null;
    const rawPt = this._projectGeoJSONPoint([pos.lon, pos.lat]);
    if (!rawPt) return null;
    const aligned = this._alignGeoJSONPathToCamera([rawPt], 262144);
    const palC = cachedPalC || this._getActivePaletteColors();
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
  },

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
  },

  _getGeoJSONLayerName(fileName) {
    const base = String(fileName || 'GeoJSON')
      .replace(/\.(geojson|json)$/i, '')
      .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return (`GeoJSON — ${base || 'Imported Map'}`).slice(0, 160);
  },

  _hashText(value) {
    let hash = 2166136261;
    const text = String(value || '');
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    return hash.toString(36);
  }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GeoJSONPayloadBuilder };
  }
  if (typeof window !== 'undefined') {
    window.GeoJSONPayloadBuilder = GeoJSONPayloadBuilder;
  }
})();
