// ============================================================================
// OpenGeo ExtendScript Host: Camera Motion Studio Presets & Timeline Reader
// Supports Keyframes Mode & Draggable Markers (CAM IN / CAM OUT) Mode
// Pure ES3 / ASCII only
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

function opengeoCmIsArray(val) {
  return Object.prototype.toString.call(val) === '[object Array]';
}

function opengeoCmClamp(val, minVal, maxVal) {
  var n = Number(val);
  if (!isFinite(n)) return minVal;
  if (n < minVal) return minVal;
  if (n > maxVal) return maxVal;
  return n;
}

function opengeoCmClearExpression(prop) {
  if (!prop) return;
  try {
    if (prop.expression && String(prop.expression).indexOf('OPENGEO_CAM_MOTION') !== -1) {
      prop.expression = '';
    }
  } catch (clearExprErr) {
    /* expression clear fallback */
  }
}

function opengeoCmRemoveCamMarkers(controller, rangeStart, rangeEnd) {
  if (!controller) return 0;
  var hasRange = (rangeStart !== undefined && rangeEnd !== undefined && isFinite(Number(rangeStart)) && isFinite(Number(rangeEnd)));
  var removed = 0;
  try {
    var mProp = controller.property('ADBE Marker');
    if (!mProp || !mProp.numKeys) return 0;
    for (var k = mProp.numKeys; k >= 1; k--) {
      try {
        var mv = mProp.keyValue(k);
        var cmt = mv && mv.comment ? String(mv.comment) : '';
        if (cmt.indexOf('CAM IN') === 0 || cmt.indexOf('CAM OUT') === 0) {
          if (hasRange) {
            var kt = mProp.keyTime(k);
            if (kt < Number(rangeStart) - 0.001 || kt > Number(rangeEnd) + 0.001) continue;
          }
          mProp.removeKey(k);
          removed++;
        }
      } catch (mvErr) {
        /* ignore single marker error */
      }
    }
  } catch (mErr) {
    /* marker property fallback */
  }
  return removed;
}

function opengeoCmBuildKeyframeLinkExpression(kStart, kEnd) {
  var s = Number(kStart);
  var e = Number(kEnd);
  var span = Math.max(0.01, e - s);
  var lines = [
    '// OPENGEO_CAM_MOTION_LINK',
    'try {',
    '  if (numKeys < 2) { value; }',
    '  else {',
    '    var tIn = ' + s.toFixed(4) + ';',
    '    var tOut = ' + e.toFixed(4) + ';',
    '    var mk = thisLayer.marker;',
    '    var foundIn = false;',
    '    var foundOut = false;',
    '    if (mk && mk.numKeys > 0) {',
    '      for (var m = 1; m <= mk.numKeys; m++) {',
    '        var mc = String(mk.key(m).comment || "");',
    '        if (!foundIn && mc.indexOf("CAM IN") === 0) { tIn = mk.key(m).time; foundIn = true; }',
    '        else if (!foundOut && mc.indexOf("CAM OUT") === 0) { tOut = mk.key(m).time; foundOut = true; }',
    '      }',
    '    }',
    '    var kS = (typeof key === "function" && numKeys >= 2) ? key(1).time : ' + s.toFixed(4) + ';',
    '    var kE = (typeof key === "function" && numKeys >= 2) ? key(numKeys).time : ' + e.toFixed(4) + ';',
    '    var kSpan = Math.max(0.01, kE - kS);',
    '    if (!foundIn || !foundOut) { value; }',
    '    else {',
    '      if (tOut <= tIn + 0.01) { tOut = tIn + 0.01; }',
    '      var u = (time - tIn) / (tOut - tIn);',
    '      if (u < 0) u = 0;',
    '      if (u > 1) u = 1;',
    '      valueAtTime(kS + u * kSpan);',
    '    }',
    '  }',
    '} catch (ogLinkErr) { value; }'
  ];
  return lines.join('\n');
}

function opengeoCmReadMarkerRange(controller) {
  if (!controller) return null;
  try {
    var mProp = controller.property('ADBE Marker');
    if (!mProp || !mProp.numKeys) return null;
    var tIn = null;
    var tOut = null;
    for (var k = 1; k <= mProp.numKeys; k++) {
      var mv = mProp.keyValue(k);
      var cmt = mv && mv.comment ? String(mv.comment) : '';
      var kt = mProp.keyTime(k);
      if (tIn === null && cmt.indexOf('CAM IN') === 0) tIn = kt;
      else if (tOut === null && cmt.indexOf('CAM OUT') === 0) tOut = kt;
    }
    if (tIn !== null && tOut !== null && tOut >= tIn) {
      return { start: tIn, end: tOut };
    }
  } catch (mrErr) {
    /* marker scan fallback */
  }
  return null;
}

function opengeoCmBuildMarkerExpression(stops, fallbackStart, fallbackEnd, curveMode) {
  var safeCurve = String(curveMode || 'smooth').toLowerCase();
  var stopsCode = '[';
  for (var i = 0; i < stops.length; i++) {
    if (i > 0) stopsCode += ',';
    stopsCode += '[' + Number(stops[i][0]).toFixed(5) + ',' + Number(stops[i][1]).toFixed(6) + ']';
  }
  stopsCode += ']';

  var lines = [
    '// OPENGEO_CAM_MOTION',
    'try {',
    '  var pts = ' + stopsCode + ';',
    '  var tIn = ' + Number(fallbackStart).toFixed(4) + ';',
    '  var tOut = ' + Number(fallbackEnd).toFixed(4) + ';',
    '  var mk = thisLayer.marker;',
    '  if (mk && mk.numKeys > 0) {',
    '    var foundIn = false;',
    '    var foundOut = false;',
    '    for (var m = 1; m <= mk.numKeys; m++) {',
    '      var mc = String(mk.key(m).comment || "");',
    '      if (!foundIn && mc.indexOf("CAM IN") === 0) { tIn = mk.key(m).time; foundIn = true; }',
    '      else if (!foundOut && mc.indexOf("CAM OUT") === 0) { tOut = mk.key(m).time; foundOut = true; }',
    '    }',
    '  }',
    '  if (tOut <= tIn + 0.01) { tOut = tIn + 0.01; }',
    '  var u = (time - tIn) / (tOut - tIn);',
    '  if (u < 0) u = 0;',
    '  if (u > 1) u = 1;',
    '  var n = pts.length;',
    '  if (n < 1) { value; }',
    '  else if (n === 1 || u <= pts[0][0]) { pts[0][1]; }',
    '  else if (u >= pts[n - 1][0]) { pts[n - 1][1]; }',
    '  else {',
    '    var mode = "' + safeCurve + '";',
    '    var eu = u;',
    '    if (n === 2) {',
    '      if (mode === "expo-out") { eu = (u === 1) ? 1 : (1 - Math.pow(2, -8 * u)); }',
    '      else if (mode === "whip") { eu = (u < 0.5) ? (8 * u * u * u * u) : (1 - Math.pow(-2 * u + 2, 4) / 2); }',
    '      else if (mode === "smooth") { eu = u * u * (3 - 2 * u); }',
    '    }',
    '    var outVal = pts[n - 1][1];',
    '    for (var s = 0; s < n - 1; s++) {',
    '      var u0 = pts[s][0]; var u1 = pts[s + 1][0];',
    '      if (eu >= u0 && eu <= u1) {',
    '        var span = u1 - u0; if (span < 0.0001) span = 0.0001;',
    '        var lf = (eu - u0) / span;',
    '        if (n > 2 && mode !== "linear") { lf = lf * lf * (3 - 2 * lf); }',
    '        outVal = pts[s][1] + (pts[s + 1][1] - pts[s][1]) * lf;',
    '        break;',
    '      }',
    '    }',
    '    outVal;',
    '  }',
    '} catch (ogCamErr) { value; }'
  ];
  return lines.join('\n');
}

function opengeoCmApplyChannelEase(prop, keyIndex, easeSpec) {
  if (!prop || keyIndex < 1 || keyIndex > prop.numKeys) return;
  try {
    var mode = easeSpec && easeSpec.type ? String(easeSpec.type).toUpperCase() : 'BEZIER';
    if (mode === 'LINEAR') {
      prop.setInterpolationTypeAtKey(keyIndex, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
      return;
    }
    if (mode === 'AUTO_BEZIER') {
      prop.setInterpolationTypeAtKey(keyIndex, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
      try {
        if (typeof prop.setTemporalContinuousAtKey === 'function') {
          prop.setTemporalContinuousAtKey(keyIndex, true);
        }
        if (typeof prop.setTemporalAutoBezierAtKey === 'function') {
          prop.setTemporalAutoBezierAtKey(keyIndex, true);
        }
      } catch (autoErr) {
        /* fallback for older AE or mock properties */
      }
      return;
    }
    var inInf = easeSpec && isFinite(Number(easeSpec.inInfluence)) ? opengeoCmClamp(easeSpec.inInfluence, 0.1, 100) : 65;
    var outInf = easeSpec && isFinite(Number(easeSpec.outInfluence)) ? opengeoCmClamp(easeSpec.outInfluence, 0.1, 100) : 65;
    var inSpeed = easeSpec && isFinite(Number(easeSpec.inSpeed)) ? Number(easeSpec.inSpeed) : 0;
    var outSpeed = easeSpec && isFinite(Number(easeSpec.outSpeed)) ? Number(easeSpec.outSpeed) : 0;
    var inEase = new KeyframeEase(inSpeed, inInf);
    var outEase = new KeyframeEase(outSpeed, outInf);
    prop.setInterpolationTypeAtKey(keyIndex, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
    prop.setTemporalEaseAtKey(keyIndex, [inEase], [outEase]);
  } catch (easeErr) {
    if (typeof hError === 'function') hError('Camera motion ease error: ' + easeErr);
  }
}

function opengeoCmRemoveKeysInRange(prop, startTime, endTime, removeAll) {
  if (!prop || prop.numKeys < 1) return;
  for (var k = prop.numKeys; k >= 1; k--) {
    if (removeAll) {
      prop.removeKey(k);
    } else {
      var kt = prop.keyTime(k);
      if (kt >= startTime - 0.001 && kt <= endTime + 0.001) {
        prop.removeKey(k);
      }
    }
  }
}

function opengeoCmUnwrapRelative(prevVal, nextVal) {
  var delta = ((nextVal - prevVal) % 360 + 540) % 360 - 180;
  if (delta === -180) delta = 180;
  return prevVal + delta;
}

function opengeoApplyCameraMotionPreset(args) {
  var payload = args || {};
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(payload.compId) : ensureComp(payload.compId);
  if (!comp) return 'error: [MAP_NOT_FOUND] Target OpenGeo composition was not found.';

  var controller = findLayerByComment(comp, 'opengeo:controller');
  if (!controller) return 'error: [MAP_CONTROLLER_MISSING] OpenGeo map controller layer was not found.';

  var cam = typeof opengeoGetCameraProperties === 'function' ? opengeoGetCameraProperties(controller) : null;
  if (!cam || !cam.lat || !cam.lon || !cam.zoom) {
    return 'error: [CAMERA_CONTROLS_MISSING] Controller missing Latitude, Longitude, or Zoom effects.';
  }

  var keyframes = payload.keyframes;
  if (!opengeoCmIsArray(keyframes) || keyframes.length < 2) {
    return 'error: [INVALID_KEYFRAMES] At least 2 camera keyframes are required.';
  }

  var presetLabel = String(payload.label || payload.presetId || 'Camera Motion');
  var controlMode = String(payload.controlMode || 'keyframes').toLowerCase();
  var previewCurve = String(payload.previewCurve || 'smooth').toLowerCase();
  var applyMode = String(payload.applyMode || 'replace-all').toLowerCase();
  var addMarkers = controlMode === 'markers' ? true : (payload.addMarkers !== false);
  var baseTime = (payload.startTime !== undefined && payload.startTime !== null && isFinite(Number(payload.startTime)))
    ? Math.max(0, Number(payload.startTime))
    : Math.max(0, Number(comp.time) || 0);

  var maxRelTime = 0;
  for (var mi = 0; mi < keyframes.length; mi++) {
    var relT = Number(keyframes[mi] && keyframes[mi].time);
    if (isFinite(relT) && relT > maxRelTime) maxRelTime = relT;
  }
  var totalSpan = Math.max(0.1, maxRelTime);
  var endTime = baseTime + totalSpan;

  return withUndoGroup('OpenGeo: Apply Camera Motion', function() {
    try {
      var props = [cam.lat, cam.lon, cam.zoom];
      if (cam.pitch) props.push(cam.pitch);
      if (cam.bearing) props.push(cam.bearing);

      var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
      var keyMap = [
        { prop: cam.lat, ch: 'lat', min: -85.05112878, max: 85.05112878 },
        { prop: cam.lon, ch: 'lng', min: -1080, max: 1080 },
        { prop: cam.zoom, ch: 'zoom', min: 0, max: maxZ },
        { prop: cam.pitch, ch: 'pitch', min: 0, max: 45 },
        { prop: cam.bearing, ch: 'bearing', min: -36000, max: 36000 }
      ];

      // MARKERS MODE: Zero keyframes, expression-driven by draggable CAM IN / CAM OUT markers
      if (controlMode === 'markers') {
        for (var mp = 0; mp < props.length; mp++) {
          opengeoCmRemoveKeysInRange(props[mp], 0, 0, true);
          opengeoCmClearExpression(props[mp]);
        }
        opengeoCmRemoveCamMarkers(controller);

        var expressionsApplied = 0;
        for (var mc = 0; mc < keyMap.length; mc++) {
          var mEntry = keyMap[mc];
          if (!mEntry.prop) continue;
          var stops = [];
          for (var mk = 0; mk < keyframes.length; mk++) {
            var kfM = keyframes[mk];
            if (!kfM) continue;
            var rawM = mEntry.ch === 'lng' ? (kfM.lng !== undefined ? kfM.lng : kfM.lon) : kfM[mEntry.ch];
            if (rawM === undefined || rawM === null || !isFinite(Number(rawM))) continue;
            var uPos = opengeoCmClamp((Number(kfM.time) || 0) / totalSpan, 0, 1);
            var clampedVal = mEntry.ch === 'bearing' ? Number(rawM) : opengeoCmClamp(rawM, mEntry.min, mEntry.max);
            stops.push([uPos, clampedVal]);
          }
          if (stops.length < 1) continue;
          try { mEntry.prop.setValue(stops[0][1]); } catch (svErr) {}
          mEntry.prop.expression = opengeoCmBuildMarkerExpression(stops, baseTime, endTime, previewCurve);
          expressionsApplied++;
        }

        var markerCount = 0;
        try {
          var markerPropM = controller.property('ADBE Marker');
          if (markerPropM && typeof MarkerValue === 'function') {
            var mIn = new MarkerValue('CAM IN: ' + presetLabel);
            var mOut = new MarkerValue('CAM OUT: ' + presetLabel);
            try { mIn.label = 9; mOut.label = 11; } catch (lblErr) {}
            markerPropM.setValueAtTime(baseTime, mIn);
            markerPropM.setValueAtTime(endTime, mOut);
            markerCount = 2;
          }
        } catch (mkWriteErr) {}

        return JSON.stringify({
          status: 'success',
          controlMode: 'markers',
          presetId: String(payload.presetId || ''),
          label: presetLabel,
          keyframesWritten: 0,
          expressionsApplied: expressionsApplied,
          startTime: baseTime,
          endTime: endTime,
          markersAdded: markerCount
        });
      }

      // KEYFRAMES MODE: Always clear any prior marker expression before writing keys
      for (var ce = 0; ce < props.length; ce++) {
        opengeoCmClearExpression(props[ce]);
      }

      if (applyMode === 'replace-all') {
        for (var ra = 0; ra < props.length; ra++) {
          opengeoCmRemoveKeysInRange(props[ra], 0, 0, true);
        }
        opengeoCmRemoveCamMarkers(controller);
      } else if (applyMode === 'replace-range') {
        for (var rr = 0; rr < props.length; rr++) {
          opengeoCmRemoveKeysInRange(props[rr], baseTime, endTime, false);
        }
        opengeoCmRemoveCamMarkers(controller, baseTime, endTime);
      } else {
        var isStatic = cam.lat.numKeys === 0 && cam.lon.numKeys === 0 && cam.zoom.numKeys === 0 &&
          (!cam.pitch || cam.pitch.numKeys === 0) && (!cam.bearing || cam.bearing.numKeys === 0);
        if (isStatic && baseTime > 0.001) {
          cam.lat.setValueAtTime(0, cam.lat.valueAtTime(0, false));
          cam.lon.setValueAtTime(0, cam.lon.valueAtTime(0, false));
          cam.zoom.setValueAtTime(0, cam.zoom.valueAtTime(0, false));
          if (cam.pitch) cam.pitch.setValueAtTime(0, cam.pitch.valueAtTime(0, false));
          if (cam.bearing) cam.bearing.setValueAtTime(0, cam.bearing.valueAtTime(0, false));
        }
      }

      var written = 0;
      var prevBearing = null;
      var bearingOffset = 0;
      var bearingOffsetInitialized = false;
      if (cam.bearing) {
        try {
          prevBearing = Number(cam.bearing.valueAtTime(baseTime, false));
          if (!isFinite(prevBearing)) prevBearing = 0;
        } catch (pbErr) {
          prevBearing = 0;
        }
      }

      // Two-pass keyframe write: write ALL values first so subsequent keys
      // never reset temporal Bezier / AUTO_BEZIER easing on earlier keys.
      var easeQueue = [];
      for (var i = 0; i < keyframes.length; i++) {
        var kf = keyframes[i];
        if (!kf) continue;
        var t = baseTime + Math.max(0, Number(kf.time) || 0);
        var easeObj = kf.ease || {};

        for (var c = 0; c < keyMap.length; c++) {
          var entry = keyMap[c];
          if (!entry.prop) continue;
          var rawVal = entry.ch === 'lng'
            ? (kf.lng !== undefined ? kf.lng : kf.lon)
            : kf[entry.ch];
          if (rawVal === undefined || rawVal === null || !isFinite(Number(rawVal))) continue;

          var value = Number(rawVal);
          if (entry.ch === 'bearing') {
            if (!bearingOffsetInitialized) {
              bearingOffsetInitialized = true;
              if (applyMode === 'insert' && cam.bearing && cam.bearing.numKeys > 0 && prevBearing !== null) {
                bearingOffset = opengeoCmUnwrapRelative(prevBearing, value) - value;
              }
            }
            value = value + bearingOffset;
          } else {
            value = opengeoCmClamp(value, entry.min, entry.max);
          }

          entry.prop.setValueAtTime(t, value);
          easeQueue.push({ prop: entry.prop, time: t, spec: easeObj[entry.ch] });
        }
        written++;
      }

      for (var eq = 0; eq < easeQueue.length; eq++) {
        var item = easeQueue[eq];
        try {
          var kIdx = item.prop.nearestKeyIndex(item.time);
          if (kIdx >= 1) opengeoCmApplyChannelEase(item.prop, kIdx, item.spec);
        } catch (kEaseErr) {
          /* ignore ease failure on single key */
        }
      }

      var markersAdded = 0;
      if (addMarkers) {
        try {
          var markerProp = controller.property('ADBE Marker');
          if (markerProp && typeof MarkerValue === 'function') {
            var inMarker = new MarkerValue('CAM IN: ' + presetLabel);
            var outMarker = new MarkerValue('CAM OUT: ' + presetLabel);
            try { inMarker.label = 9; outMarker.label = 11; } catch (lErr) {}
            markerProp.setValueAtTime(baseTime, inMarker);
            markerProp.setValueAtTime(endTime, outMarker);
            markersAdded = 2;
          }
        } catch (mErr) {
          /* markers are optional */
        }
      }

      // Link CAM IN / CAM OUT markers directly to native AE keyframes when this
      // motion owns the timeline (preserves Bezier/Graph Editor curves while
      // letting dragged markers move and stretch the keyframed animation).
      var markersLinked = false;
      if (markersAdded === 2) {
        var ownsTimeline = (applyMode === 'replace-all');
        if (!ownsTimeline) {
          ownsTimeline = true;
          for (var op = 0; op < props.length; op++) {
            var prChk = props[op];
            if (!prChk || prChk.numKeys < 1) continue;
            if (prChk.keyTime(1) < baseTime - 0.002 || prChk.keyTime(prChk.numKeys) > endTime + 0.002) {
              ownsTimeline = false;
              break;
            }
          }
        }
        if (ownsTimeline) {
          var linkExpr = opengeoCmBuildKeyframeLinkExpression(baseTime, endTime);
          for (var lp = 0; lp < props.length; lp++) {
            if (props[lp] && props[lp].numKeys >= 2) {
              try { props[lp].expression = linkExpr; markersLinked = true; } catch (lkErr) {}
            }
          }
        }
      }

      return JSON.stringify({
        status: 'success',
        controlMode: 'keyframes',
        presetId: String(payload.presetId || ''),
        label: presetLabel,
        applyMode: applyMode,
        keyframesWritten: written,
        startTime: baseTime,
        endTime: endTime,
        markersAdded: markersAdded,
        markersLinked: markersLinked
      });
    } catch (err) {
      var errMsg = err.toString().replace(/"/g, '\\"').replace(/\n/g, '\\n');
      return 'error: [CAMERA_MOTION_APPLY_FAILED] ' + errMsg;
    }
  });
}

function opengeoReadCameraKeyframes(compId) {
  try {
    var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
    if (!comp) return 'error: [MAP_NOT_FOUND] Target OpenGeo composition was not found.';

    var controller = findLayerByComment(comp, 'opengeo:controller');
    if (!controller) return 'error: [MAP_CONTROLLER_MISSING] OpenGeo map controller layer was not found.';

    var cam = typeof opengeoGetCameraProperties === 'function' ? opengeoGetCameraProperties(controller) : null;
    if (!cam || !cam.lat || !cam.lon || !cam.zoom) {
      return 'error: [CAMERA_CONTROLS_MISSING] Controller missing camera effects.';
    }

    var props = [cam.lat, cam.lon, cam.zoom];
    if (cam.pitch) props.push(cam.pitch);
    if (cam.bearing) props.push(cam.bearing);

    var hasLinkedExpr = false;
    var hasMarkerExpr = false;
    var rawTimes = [];
    for (var p = 0; p < props.length; p++) {
      var pr = props[p];
      if (!pr) continue;
      try {
        if (pr.expression && pr.expressionEnabled !== false) {
          var exprStr = String(pr.expression);
          if (exprStr.indexOf('OPENGEO_CAM_MOTION_LINK') !== -1) {
            hasLinkedExpr = true;
          } else if (exprStr.indexOf('OPENGEO_CAM_MOTION') !== -1) {
            hasMarkerExpr = true;
          }
        }
      } catch (exprErr) {}
      if (pr.numKeys < 1) continue;
      for (var k = 1; k <= pr.numKeys; k++) {
        rawTimes.push(pr.keyTime(k));
      }
    }
    rawTimes.sort(function(a, b) { return a - b; });

    var uniqueTimes = [];
    for (var u = 0; u < rawTimes.length; u++) {
      if (uniqueTimes.length === 0 || Math.abs(rawTimes[u] - uniqueTimes[uniqueTimes.length - 1]) > 0.0005) {
        uniqueTimes.push(rawTimes[u]);
      }
    }

    var markerRange = opengeoCmReadMarkerRange(controller);
    var detectedMode = hasLinkedExpr
      ? 'keyframes-linked'
      : (hasMarkerExpr ? 'markers' : (uniqueTimes.length > 0 ? 'keyframes' : 'static'));
    if (hasMarkerExpr && markerRange && uniqueTimes.length === 0) {
      uniqueTimes.push(markerRange.start);
      uniqueTimes.push(markerRange.end);
    }

    var resultKeys = [];
    var rawCount = uniqueTimes.length;
    var kMin = rawCount > 0 ? uniqueTimes[0] : 0;
    var kSpan = rawCount >= 2 ? (uniqueTimes[rawCount - 1] - kMin) : 0;
    var remapLinked = hasLinkedExpr && markerRange && rawCount >= 2 && kSpan > 0.0005;
    for (var i = 0; i < rawCount; i++) {
      var rawT = uniqueTimes[i];
      var outT = remapLinked
        ? (markerRange.start + ((rawT - kMin) / kSpan) * (markerRange.end - markerRange.start))
        : rawT;
      var preExpr = remapLinked ? true : false;
      resultKeys.push({
        time: outT,
        lat: Number(cam.lat.valueAtTime(rawT, preExpr)),
        lng: Number(cam.lon.valueAtTime(rawT, preExpr)),
        zoom: Number(cam.zoom.valueAtTime(rawT, preExpr)),
        pitch: cam.pitch ? Number(cam.pitch.valueAtTime(rawT, preExpr)) : 0,
        bearing: cam.bearing ? Number(cam.bearing.valueAtTime(rawT, preExpr)) : 0
      });
    }

    return JSON.stringify({
      compTime: Number(comp.time) || 0,
      duration: Number(comp.duration) || 10,
      frameRate: Number(comp.frameRate) || 30,
      width: Number(comp.width) || 1920,
      height: Number(comp.height) || 1080,
      controlMode: detectedMode,
      markerRange: markerRange,
      keyframes: resultKeys
    });
  } catch (err) {
    return 'error: [CAMERA_KEYFRAMES_READ_FAILED] ' + err.toString();
  }
}

$._opengeo.cameraMotion = {
  applyPreset: opengeoApplyCameraMotionPreset,
  readKeyframes: opengeoReadCameraKeyframes
};
