// ============================================================================
// OpenGeo ExtendScript Host: Shared Vector Rig Timeline & Counter Utilities
// Ring 1 (07-feature-registry): Shared by Route Arc Studio & Ground Path Studio
// ============================================================================

function opengeoRouteRgbToHex(rgb, fallbackHex) {
  if (!((Object.prototype.toString.call(rgb) === '[object Array]')) || rgb.length < 3) return fallbackHex || '#f59e0b';
  var hex = '#';
  for (var i = 0; i < 3; i++) {
    var n = Math.max(0, Math.min(255, Math.round((Number(rgb[i]) || 0) * 255)));
    var h = n.toString(16);
    hex += (h.length < 2 ? '0' : '') + h;
  }
  return hex;
}

function opengeoVectorRgbToHex(rgb, fallbackHex) {
  return opengeoRouteRgbToHex(rgb, fallbackHex);
}

function opengeoRouteApplyEase(prop, keyIdx, easing) {
  if (!prop || easing === 'linear') return;
  try {
    if (typeof KeyframeEase === 'undefined') return;
    var infIn = easing === 'easeOut' ? 75 : 65;
    var infOut = easing === 'easeOut' ? 15 : 65;
    var eIn = new KeyframeEase(0, infIn);
    var eOut = new KeyframeEase(0, infOut);
    prop.setTemporalEaseAtKey(keyIdx, [eIn], [eOut]);
  } catch (easeErr) {}
}

function opengeoRouteCreateDistanceCounter(outerComp, mapLayerName, primaryShape, tracker, payload, featurePrefix) {
  if (!outerComp || !primaryShape || !tracker || payload.showDistanceCounter !== true) return 0;
  try {
    var totalKm = Number(payload.distanceKm) || 0;
    var isMi = String(payload.distanceUnit || 'km') === 'mi';
    var totalVal = isMi ? (totalKm * 0.621371) : totalKm;
    var unitLabel = isMi ? ' mi' : ' km';
    var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
    var safeTrackerName = opengeoVectorEscapeExpressionString(tracker.name);
    var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
    var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);

    var counter = outerComp.layers.addText('0' + unitLabel);
    if (!counter) return 0;
    counter.name = 'OG - ' + String(payload.displayName || payload.layerName || payload.featureId) + ' - KM COUNTER';
    counter.comment = featurePrefix + 'counter';
    counter.threeDLayer = true;

    try {
      var srcText = opengeoProp(opengeoProp(counter, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || counter.property('Source Text');
      if (srcText) {
        var doc = srcText.value;
        var cntFill = ((Object.prototype.toString.call(payload.plateText) === '[object Array]') && payload.plateText.length >= 3)
          ? [payload.plateText[0], payload.plateText[1], payload.plateText[2]]
          : [1, 1, 1];
        var cntStroke = ((Object.prototype.toString.call(payload.plateBg) === '[object Array]') && payload.plateBg.length >= 3)
          ? [payload.plateBg[0], payload.plateBg[1], payload.plateBg[2]]
          : [0.05, 0.08, 0.14];
        doc.fontSize = 22;
        doc.applyFill = true;
        doc.fillColor = cntFill;
        doc.applyStroke = true;
        doc.strokeColor = cntStroke;
        doc.strokeWidth = 3.5;
        doc.strokeOverFill = false;
        doc.justification = ParagraphJustification.CENTER_JUSTIFY;
        srcText.setValue(doc);
        srcText.expression =
          'var pct = 1;\n' +
          'try { pct = Math.max(0, Math.min(1, thisComp.layer("' + safePrimaryName + '").effect("Trim End")(1).value / 100)); } catch(e) {}\n' +
          'var v = Math.round(' + totalVal.toFixed(1) + ' * pct);\n' +
          'v.toString().replace(/\\B(?=(\\d{3})+(?!\\d))/g, ",") + "' + unitLabel + '";';
      }
    } catch (cntTxtErr) {}

    opengeoTransformProp(counter, 'ADBE Position', 'Position').expression =
      'try {\n' +
      '  var tp = thisComp.layer("' + safeTrackerName + '").transform.position;\n' +
      '  [tp[0], tp[1] - 26, (tp.length > 2 ? tp[2] : 0) - 6];\n' +
      '} catch(e) { value; }';
    opengeoTransformProp(counter, 'ADBE Orientation', 'Orientation').expression =
      opengeoVectorBuildLabelOrientationExpr(safePrimaryName, resolveMapPreamble);
    opengeoTransformProp(counter, 'ADBE Rotate X', 'X Rotation').expression =
      opengeoVectorBuildLabelRotXExpr(safePrimaryName, resolveMapPreamble);
    opengeoTransformProp(counter, 'ADBE Opacity', 'Opacity').expression =
      'try {\n' +
      '  var shp = thisComp.layer("' + safePrimaryName + '");\n' +
      '  var vis = shp.effect("Visible")(1).value == 1;\n' +
      '  var te = shp.effect("Trim End")(1).value;\n' +
      '  (vis && te > 1) ? 100 : 0;\n' +
      '} catch(e) { 100; }';
    if (typeof opengeoLabelAttachToTextLayer === 'function' && payload && payload.hudProfile) {
      try {
        opengeoLabelAttachToTextLayer(outerComp, counter, {
          category: 'routeHud',
          bgComment: featurePrefix + 'counter_bg',
          bgName: counter.name + ' BG',
          profile: payload.hudProfile,
          plateBg: payload.plateBg,
          plateText: payload.plateText,
          accentColor: payload.strokeColor,
          borderColor: payload.strokeColor,
          addMarkers: false,
          applyOwnMotion: false
        });
      } catch (cntBgErr) {}
    }
    return 1;
  } catch (cntErr) {
    return 0;
  }
}

function opengeoVectorResolveLabelColorIndex(datasetOrType, explicitIdx) {
  var explicit = Number(explicitIdx);
  if (isFinite(explicit) && explicit >= 1 && explicit <= 16) return Math.round(explicit);
  var key = String(datasetOrType || '').toLowerCase();
  if (key === 'geodesic-route' || key === 'route') return 11; // Orange
  if (key === 'ground-path' || key === 'path') return 14; // Cyan
  if (key === 'pin' || key === 'spatial-pin') return 10; // Purple
  if (key === 'uploaded-geojson' || key === 'geojson' || key === 'geojson-import') return 9; // Green
  if (key.indexOf('continent') !== -1) return 3; // Aqua
  if (key.indexOf('country') !== -1 || key.indexOf('osm-boundaries') !== -1) return 7; // Sea Foam
  if (key === 'controller' || key === 'map') return 8; // Blue
  return 9;
}

function opengeoVectorAddInOutMarkers(layer, tIn, tOut) {
  if (!layer) return false;
  try {
    var mProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
    if (!mProp || typeof MarkerValue === 'undefined') return false;
    var safeIn = Math.max(0, isFinite(Number(tIn)) ? Number(tIn) : 0);
    var safeOut = Math.max(safeIn + 0.2, isFinite(Number(tOut)) ? Number(tOut) : (safeIn + 2.5));

    var mIn = new MarkerValue('IN');
    mIn.duration = 0;
    try { mIn.label = 9; } catch (lInErr) {}
    mProp.setValueAtTime(safeIn, mIn);

    var mOut = new MarkerValue('OUT');
    mOut.duration = 0;
    try { mOut.label = 11; } catch (lOutErr) {}
    mProp.setValueAtTime(safeOut, mOut);
    return true;
  } catch (mkErr) {
    return false;
  }
}

function opengeoVectorIsArray(val) {
  return !!(val && ((Object.prototype.toString.call(val) === '[object Array]') || Object.prototype.toString.call(val) === '[object Array]'));
}

function opengeoVectorIsInLayerList(layer, list) {
  if (!layer || !opengeoVectorIsArray(list)) return false;
  for (var i = 0; i < list.length; i++) {
    if (list[i] === layer) return true;
  }
  return false;
}

function opengeoVectorApplyTimelineHygiene(outerComp, featurePrefix, visibleLayers, options) {
  if (!outerComp) return;
  var opts = options && typeof options === 'object' ? options : {};
  var labelIdx = opengeoVectorResolveLabelColorIndex(opts.dataset || opts.type || '', opts.aeLabelColorIndex);
  var shySub = opts.autoShy !== false;
  var keepList = opengeoVectorIsArray(visibleLayers) ? visibleLayers : (visibleLayers ? [visibleLayers] : []);
  var explicitSubLayers = opengeoVectorIsArray(opts.subLayers) ? opts.subLayers : null;
  var pinId = opts.pinId ? String(opts.pinId) : '';

  if (featurePrefix || pinId) {
    for (var i = 1; i <= outerComp.numLayers; i++) {
      var lyr = outerComp.layer(i);
      if (!lyr) continue;
      var cmt = lyr.comment ? String(lyr.comment) : '';
      var matched = false;
      if (featurePrefix && cmt.indexOf(featurePrefix) === 0) matched = true;
      else if (pinId && (cmt.indexOf('opengeo:pin_child:' + pinId + ':') === 0 || (cmt.indexOf('opengeo:pin:') === 0 && (typeof opengeoVectorCommentMatchesPinId === 'function' ? opengeoVectorCommentMatchesPinId(cmt, pinId) : cmt.indexOf(';id=' + pinId) !== -1)))) matched = true;
      if (!matched) continue;
      var keepVisible = opengeoVectorIsInLayerList(lyr, keepList);
      try { lyr.label = labelIdx; } catch (lblColErr) {}
      try { lyr.shy = shySub ? (!keepVisible) : false; } catch (shyErr) {}
    }
  }

  for (var k = 0; k < keepList.length; k++) {
    if (!keepList[k]) continue;
    try { keepList[k].label = labelIdx; } catch (kLblErr) {}
    try { keepList[k].shy = false; } catch (kShyErr) {}
  }

  if (explicitSubLayers) {
    for (var s = 0; s < explicitSubLayers.length; s++) {
      var sub = explicitSubLayers[s];
      if (!sub || opengeoVectorIsInLayerList(sub, keepList)) continue;
      try { sub.label = labelIdx; } catch (sLblErr) {}
      try { sub.shy = shySub; } catch (sShyErr) {}
    }
  }

  if (shySub) {
    try { outerComp.hideShyLayers = true; } catch (compShyErr) {}
  }
}

function opengeoRouteApplyTimelineHygiene(outerComp, featurePrefix, primaryShape, payload, extraVisibleLayers) {
  if (!outerComp || !featurePrefix) return;
  var p = payload && typeof payload === 'object' ? payload : {};
  var keep = [];
  if (primaryShape) keep.push(primaryShape);
  if (opengeoVectorIsArray(extraVisibleLayers)) {
    for (var i = 0; i < extraVisibleLayers.length; i++) {
      if (extraVisibleLayers[i]) keep.push(extraVisibleLayers[i]);
    }
  } else if (extraVisibleLayers) {
    keep.push(extraVisibleLayers);
  }
  opengeoVectorApplyTimelineHygiene(outerComp, featurePrefix, keep, {
    dataset: p.dataset || 'geodesic-route',
    aeLabelColorIndex: p.aeLabelColorIndex,
    autoShy: p.autoShy !== false
  });
}

function opengeoRouteFlyCamera(compId, keyframes) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  if (!((Object.prototype.toString.call(keyframes) === '[object Array]')) || keyframes.length < 2) return 'error: at least 2 camera keyframes are required.';
  var mapLayer = findLayerByComment(comp, 'opengeo:controller');
  if (!mapLayer) return 'error: OpenGeo map controller layer not found.';
  var fx = mapLayer.property('ADBE Effect Parade');
  if (!fx) return 'error: OpenGeo controller effects missing.';

  return withUndoGroup('OpenGeo: Auto-Fly Camera Along Route', function() {
    var baseTime = Math.max(0, Number(comp.time) || 0);
    var props = [
      { key: 'lat', fx: fx.property('Latitude') },
      { key: 'lng', fx: fx.property('Longitude') },
      { key: 'zoom', fx: fx.property('Zoom') },
      { key: 'pitch', fx: fx.property('Pitch') },
      { key: 'bearing', fx: fx.property('Bearing') }
    ];
    var written = 0;
    for (var i = 0; i < keyframes.length; i++) {
      var kf = keyframes[i];
      if (!kf) continue;
      var t = baseTime + Math.max(0, Number(kf.time) || 0);
      for (var p = 0; p < props.length; p++) {
        var entry = props[p];
        if (!entry.fx || !entry.fx.property(1) || kf[entry.key] === undefined) continue;
        var prop = entry.fx.property(1);
        prop.setValueAtTime(t, Number(kf[entry.key]));
        try {
          var kIdx = prop.nearestKeyIndex(t);
          if (kIdx >= 1) opengeoRouteApplyEase(prop, kIdx, 'easeInOut');
        } catch (kfEaseErr) {}
      }
      written++;
    }
    return JSON.stringify({ keyframesWritten: written, startTime: baseTime });
  });
}

function opengeoRouteSelectLayers(compId, featureId) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  var selectedCount = 0;
  for (var index = 1; index <= comp.numLayers; index++) {
    var layer = comp.layer(index);
    if (!layer) continue;
    var cmt = String(layer.comment || '');
    var matches = cmt.indexOf(prefix) === 0 || (typeof opengeoVectorCommentMatchesPinId === 'function' && opengeoVectorCommentMatchesPinId(cmt, cleanId));
    try {
      layer.selected = matches;
      if (matches) selectedCount++;
    } catch (selErr) {}
  }
  return JSON.stringify({ featureId: cleanId, selectedCount: selectedCount });
}

function opengeoRouteShiftPropertyKeys(prop, deltaSec) {
  if (!prop || !prop.numKeys || Math.abs(deltaSec) < 0.0001) return 0;
  var count = prop.numKeys;
  var saved = [];
  for (var k = 1; k <= count; k++) {
    var item = { time: prop.keyTime(k) + deltaSec, val: prop.keyValue(k) };
    try { item.inEase = prop.keyInTemporalEase(k); item.outEase = prop.keyOutTemporalEase(k); } catch (eEase) {}
    saved.push(item);
  }
  for (var r = count; r >= 1; r--) {
    prop.removeKey(r);
  }
  for (var i = 0; i < saved.length; i++) {
    var nk = prop.addKey(Math.max(0, saved[i].time));
    prop.setValueAtKey(nk, saved[i].val);
    try {
      if (saved[i].inEase && saved[i].outEase) {
        prop.setTemporalEaseAtKey(nk, saved[i].inEase, saved[i].outEase);
      }
    } catch (eSetEase) {}
  }
  return count;
}

function opengeoRouteShiftMarkers(layer, deltaSec) {
  if (!layer || Math.abs(deltaSec) < 0.0001) return 0;
  try {
    var mProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
    if (!mProp || !mProp.numKeys) return 0;
    var saved = [];
    var indicesToRemove = [];
    for (var k = 1; k <= mProp.numKeys; k++) {
      var mv = mProp.keyValue(k);
      var cmt = mv && mv.comment ? String(mv.comment) : '';
      if (cmt.indexOf('opengeo:routeState:') === 0 || cmt.indexOf('opengeo:pathState:') === 0 || cmt.indexOf('opengeo:pinState:') === 0) continue;
      saved.push({ time: Math.max(0, mProp.keyTime(k) + deltaSec), val: mv });
      indicesToRemove.push(k);
    }
    for (var r = indicesToRemove.length - 1; r >= 0; r--) {
      mProp.removeKey(indicesToRemove[r]);
    }
    for (var i = 0; i < saved.length; i++) {
      mProp.setValueAtTime(saved[i].time, saved[i].val);
    }
    return saved.length;
  } catch (smErr) {
    return 0;
  }
}

function opengeoRouteStagger(compId, featureIds, gapSeconds) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  if (!((Object.prototype.toString.call(featureIds) === '[object Array]')) || !featureIds.length) return 'error: featureIds array is required.';
  var gap = isFinite(Number(gapSeconds)) ? Math.max(0, Math.min(30, Number(gapSeconds))) : 0.4;
  var cursor = Math.max(0, Number(comp.time) || 0);
  var staggered = 0;

  return withUndoGroup('OpenGeo: Stagger Route Timings', function() {
    for (var fIdx = 0; fIdx < featureIds.length; fIdx++) {
      var cleanId = opengeoVectorNormalizeFeatureId(featureIds[fIdx]);
      if (!cleanId) continue;
      var prefix = opengeoVectorFeaturePrefix(cleanId);
      var routeLayers = [];
      var earliestKey = null;
      var latestKey = null;

      for (var index = 1; index <= comp.numLayers; index++) {
        var layer = comp.layer(index);
        if (!layer) continue;
        var cmt = String(layer.comment || '');
        if (cmt.indexOf(prefix) !== 0) continue;
        routeLayers.push({ layer: layer, role: cmt.substring(prefix.length) });
        if (cmt.substring(prefix.length).indexOf('shape:') === 0) {
          try {
            var smProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
            if (smProp && smProp.numKeys >= 2) {
              for (var mi = 1; mi <= smProp.numKeys; mi++) {
                var mv = smProp.keyValue(mi);
                var mc = mv && mv.comment ? String(mv.comment).toUpperCase() : '';
                if (mc === 'IN') earliestKey = smProp.keyTime(mi);
                else if (mc === 'OUT') latestKey = smProp.keyTime(mi);
              }
            }
          } catch (mScanErr) {}
          if (earliestKey === null || latestKey === null) {
            try {
              var fx = layer.property('ADBE Effect Parade');
              var te = fx && fx.property('Trim End') ? fx.property('Trim End').property(1) : null;
              if (te && te.numKeys >= 2) {
                earliestKey = te.keyTime(1);
                latestKey = te.keyTime(te.numKeys);
              }
            } catch (kErr) {}
          }
        }
      }

      if (earliestKey === null || latestKey === null) continue;
      var dur = Math.max(0.2, latestKey - earliestKey);
      var delta = cursor - earliestKey;
      for (var lIdx = 0; lIdx < routeLayers.length; lIdx++) {
        var entry = routeLayers[lIdx];
        if (entry.role.indexOf('shape:') === 0) {
          opengeoRouteShiftMarkers(entry.layer, delta);
        }
        var lFx = entry.layer.property('ADBE Effect Parade');
        if (lFx) {
          try { if (lFx.property('Trim Start')) opengeoRouteShiftPropertyKeys(lFx.property('Trim Start').property(1), delta); } catch (eTs) {}
          try { if (lFx.property('Trim End')) opengeoRouteShiftPropertyKeys(lFx.property('Trim End').property(1), delta); } catch (eTe) {}
          try { if (lFx.property('Pop Scale %')) opengeoRouteShiftPropertyKeys(lFx.property('Pop Scale %').property(1), delta); } catch (ePs) {}
        }
      }
      cursor = cursor + dur + gap;
      staggered++;
    }
    return JSON.stringify({ staggered: staggered, nextCursor: cursor });
  });
}

// Ring-1 canonical aliases shared by Route Arc Studio and Ground Path Studio
function opengeoFeatureSelectLayers(compId, featureId) {
  return opengeoRouteSelectLayers(compId, featureId);
}
function opengeoFeatureStagger(compId, featureIds, gapSeconds) {
  return opengeoRouteStagger(compId, featureIds, gapSeconds);
}
function opengeoFeatureFlyCamera(compId, keyframes) {
  return opengeoRouteFlyCamera(compId, keyframes);
}
