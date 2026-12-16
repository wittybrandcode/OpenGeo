// ============================================================================
// OpenGeo ExtendScript Host: Ground Path & Vehicle Route Engine (ES3 Strict)
// Builds continuous multi-stop roads/paths, smooth Look-Ahead Vehicle Tracker,
// built-in vector vehicles (car/truck/bus/train/ship/arrow/pin/dot),
// auto-triggered Smart Checkpoints, Dwell Pause timing, IN/STOP/OUT markers,
// and non-destructive Live Patch.
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};
$._opengeo.path = $._opengeo.path || {};

function opengeoPathApplyRoadStyling(primaryShape, payload) {
  if (!primaryShape || !payload) return;
  try {
    var contents = primaryShape.property('ADBE Root Vectors Group') || primaryShape.property('Contents') || primaryShape.property(2);
    if (!contents) return;
    var stroke = contents.property('ADBE Vector Graphic - Stroke');
    if (stroke) {
      try {
        var cap = stroke.property('ADBE Vector Stroke Line Cap');
        if (cap) cap.setValue(2);
        var join = stroke.property('ADBE Vector Stroke Line Join');
        if (join) join.setValue(2);
      } catch (capErr) {}

      var lineStyle = String(payload.lineStyle || 'solid');
      if (lineStyle === 'dashed' || lineStyle === 'dotted') {
        try {
          var dashes = stroke.property('ADBE Vector Stroke Dashes');
          if (dashes) {
            var dashVal = lineStyle === 'dotted' ? 2 : 16;
            var gapVal = lineStyle === 'dotted' ? 10 : 11;
            var dProp = dashes.addProperty('ADBE Vector Stroke Dash 1');
            var gProp = dashes.addProperty('ADBE Vector Stroke Gap 1');
            if (dProp) {
              dProp.setValue(dashVal);
              dProp.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (' + dashVal + ' / Math.abs(s)) : ' + dashVal + '; } catch(e) { value; }';
            }
            if (gProp) {
              gProp.setValue(gapVal);
              gProp.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (' + gapVal + ' / Math.abs(s)) : ' + gapVal + '; } catch(e) { value; }';
            }
          }
        } catch (dashErr) {}
      }
    }

    // Center dashed lane stripe for double-road highway style
    if (String(payload.lineStyle || '') === 'double-road') {
      try {
        var lane = contents.addProperty('ADBE Vector Graphic - Stroke');
        if (lane) {
          lane.name = 'Road Center Lane';
          var lCol = lane.property('ADBE Vector Stroke Color') || lane.property(3);
          if (lCol) lCol.setValue([0.98, 0.99, 1.0, 1]);
          var lOp = lane.property('ADBE Vector Stroke Opacity') || lane.property(4);
          if (lOp) lOp.expression = 'try { effect("Show Stroke")(1).value == 1 ? Math.min(80, effect("Stroke Opacity")(1).value) : 0; } catch(e) { value; }';
          var lW = lane.property('ADBE Vector Stroke Width') || lane.property(5);
          if (lW) lW.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? Math.max(1, effect("Stroke Width")(1).value * 0.24) / Math.abs(s) : 0; } catch(e) { value; }';
          try {
            var lCap = lane.property('ADBE Vector Stroke Line Cap');
            if (lCap) lCap.setValue(2);
            var lDash = lane.property('ADBE Vector Stroke Dashes');
            if (lDash) {
              var ld = lDash.addProperty('ADBE Vector Stroke Dash 1');
              var lg = lDash.addProperty('ADBE Vector Stroke Gap 1');
              if (ld) ld.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (10 / Math.abs(s)) : 10; } catch(e) { 10; }';
              if (lg) lg.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (10 / Math.abs(s)) : 10; } catch(e) { 10; }';
            }
          } catch (lDashErr) {}
        }
      } catch (laneErr) {}
    }

    // Dark road casing behind primary stroke
    if (payload.casingEnabled === true || String(payload.lineStyle || '') === 'double-road') {
      try {
        var casing = contents.addProperty('ADBE Vector Graphic - Stroke');
        if (casing) {
          casing.name = 'Road Casing';
          var cCol = casing.property('ADBE Vector Stroke Color') || casing.property(3);
          if (cCol) cCol.setValue([0.04, 0.06, 0.11, 1]);
          var cOp = casing.property('ADBE Vector Stroke Opacity') || casing.property(4);
          if (cOp) cOp.expression = 'try { effect("Show Stroke")(1).value == 1 ? Math.min(90, effect("Stroke Opacity")(1).value) : 0; } catch(e) { value; }';
          var cW = casing.property('ADBE Vector Stroke Width') || casing.property(5);
          if (cW) cW.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (effect("Stroke Width")(1).value * 1.75 + 2.5) / Math.abs(s) : 0; } catch(e) { value; }';
          try {
            var cCap = casing.property('ADBE Vector Stroke Line Cap');
            if (cCap) cCap.setValue(2);
            var cJoin = casing.property('ADBE Vector Stroke Line Join');
            if (cJoin) cJoin.setValue(2);
          } catch (cCapErr) {}
        }
      } catch (casErr) {}
    }

    var fx = primaryShape.property('ADBE Effect Parade');
    if (payload.gradientStroke === true && fx) {
      try {
        var ramp = fx.addProperty('ADBE Ramp');
        if (ramp) {
          var stops = payload.pathStops instanceof Array ? payload.pathStops : [];
          var sCol = (stops.length > 0 && stops[0].discColor instanceof Array) ? stops[0].discColor : [0.06, 0.72, 0.5, 1];
          var eCol = (stops.length > 1 && stops[stops.length - 1].discColor instanceof Array) ? stops[stops.length - 1].discColor : [0.96, 0.62, 0.04, 1];
          if (ramp.property(2)) ramp.property(2).setValue([sCol[0], sCol[1], sCol[2], 1]);
          if (ramp.property(4)) ramp.property(4).setValue([eCol[0], eCol[1], eCol[2], 1]);
        }
      } catch (rampErr) {}
    }
    if (payload.glowEnabled === true && fx) {
      try {
        var glow = fx.addProperty('ADBE Glo2');
        if (glow) {
          if (glow.property(2)) glow.property(2).setValue(55);
          if (glow.property(3)) glow.property(3).setValue(20);
          if (glow.property(4)) glow.property(4).setValue(0.8);
        }
      } catch (glowErr) {}
    }
  } catch (styleErr) {}
}

function opengeoPathCreateGuideLayer(outerComp, mapLayerName, primaryShape, payload, featurePrefix) {
  if (!outerComp || !primaryShape || payload.guideLineEnabled !== true) return 0;
  try {
    var defs = payload.layers instanceof Array ? payload.layers : [];
    var def = defs.length > 0 ? defs[0] : null;
    if (!def || !(def.features instanceof Array) || !def.features.length) return 0;
    var ring = (def.features[0].rings instanceof Array && def.features[0].rings.length) ? def.features[0].rings[0] : null;
    if (!ring || ring.length < 2) return 0;

    var guide = outerComp.layers.addShape();
    if (!guide) return 0;
    guide.name = 'OG - ' + String(payload.displayName || payload.layerName || payload.featureId) + ' - BASE GUIDE';
    guide.comment = featurePrefix + 'guide';
    guide.threeDLayer = true;
    try { guide.moveAfter(primaryShape); } catch (mvErr) {}

    var contents = guide.property('ADBE Root Vectors Group') || guide.property('Contents') || guide.property(2);
    if (!contents) return 1;
    var grp = contents.addProperty('ADBE Vector Group');
    grp.name = 'Upcoming Path Guide';
    var gC = grp.property('ADBE Vectors Group') || grp.property('Contents') || grp.property(2);
    if ($._opengeo && $._opengeo.vector && $._opengeo.vector.pathBuilder) {
      $._opengeo.vector.pathBuilder.addPathToGroup(gC, ring, false);
    }

    var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
    var guideOp = Math.max(5, Math.min(80, Number(payload.guideLineOpacity) || 28));
    var stroke = contents.addProperty('ADBE Vector Graphic - Stroke');
    if (stroke) {
      var sCol = stroke.property('ADBE Vector Stroke Color') || stroke.property(3);
      if (sCol) sCol.expression = 'try { thisComp.layer("' + safePrimaryName + '").effect("Stroke Color")(1).value; } catch(e) { [1, 1, 1, 1]; }';
      var sOp = stroke.property('ADBE Vector Stroke Opacity') || stroke.property(4);
      if (sOp) sOp.setValue(guideOp);
      var sW = stroke.property('ADBE Vector Stroke Width') || stroke.property(5);
      if (sW) {
        sW.expression =
          'try {\n' +
          '  var shp = thisComp.layer("' + safePrimaryName + '");\n' +
          '  var s = transform.scale[0] / 100;\n' +
          '  (s > 0.001 || s < -0.001) ? (shp.effect("Stroke Width")(1).value * 0.85) / Math.abs(s) : 0;\n' +
          '} catch(e) { value; }';
      }
      try {
        var cap = stroke.property('ADBE Vector Stroke Line Cap');
        if (cap) cap.setValue(2);
        var dashes = stroke.property('ADBE Vector Stroke Dashes');
        if (dashes) {
          var d1 = dashes.addProperty('ADBE Vector Stroke Dash 1');
          var g1 = dashes.addProperty('ADBE Vector Stroke Gap 1');
          if (d1) d1.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (6 / Math.abs(s)) : 6; } catch(e) { 6; }';
          if (g1) g1.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (8 / Math.abs(s)) : 8; } catch(e) { 8; }';
        }
      } catch (gdErr) {}
    }

    opengeoVectorBindToMap(guide, mapLayerName);
    opengeoTransformProp(guide, 'ADBE Opacity', 'Opacity').expression =
      'try { thisComp.layer("' + safePrimaryName + '").effect("Visible")(1).value == 1 ? 100 : 0; } catch(e) { value; }';
    return 1;
  } catch (gErr) {
    return 0;
  }
}

function opengeoPathSetupTimingAndMarkers(primaryShape, payload, outerComp) {
  var tBase = outerComp ? outerComp.time : 0;
  var travelDur = Math.max(0.3, Math.min(60, Number(payload.revealDuration) || 5.0));
  var stops = payload.pathStops instanceof Array ? payload.pathStops : [];
  var dwellEnabled = payload.dwellAtStops !== false;

  // Compute total dwell pause across intermediate stops
  var totalPause = 0;
  var hasPauses = false;
  if (dwellEnabled) {
    for (var pIdx = 1; pIdx < stops.length - 1; pIdx++) {
      var ps = Math.max(0, Math.min(15, Number(stops[pIdx].pauseSec) || 0));
      if (ps > 0.01) {
        totalPause += ps;
        hasPauses = true;
      }
    }
  }
  var tStart = tBase;
  var tEnd = tStart + travelDur + totalPause;

  // Place IN, intermediate STOP 1..N, and OUT markers on primaryShape
  try {
    var mProp = opengeoProp(primaryShape, 'ADBE Marker', 'Marker');
    if (mProp && typeof MarkerValue !== 'undefined') {
      var mIn = new MarkerValue('IN');
      mIn.duration = 0;
      try { mIn.label = 9; } catch (eL1) {}
      mProp.setValueAtTime(tStart, mIn);

      var accPause = 0;
      for (var si = 1; si < stops.length - 1; si++) {
        var st = stops[si];
        var stPct = Math.max(0.01, Math.min(0.99, Number(st.pct) || 0));
        var stTime = tStart + stPct * travelDur + accPause;
        var stPause = dwellEnabled ? Math.max(0, Math.min(15, Number(st.pauseSec) || 0)) : 0;
        var mStop = new MarkerValue('STOP ' + si + (st.name ? (': ' + st.name) : ''));
        mStop.duration = stPause;
        try { mStop.label = 8; } catch (eLs) {}
        mProp.setValueAtTime(stTime, mStop);
        accPause += stPause;
      }

      var mOut = new MarkerValue('OUT');
      mOut.duration = 0;
      try { mOut.label = 11; } catch (eL2) {}
      mProp.setValueAtTime(Math.max(tStart + 0.2, tEnd), mOut);
    }
  } catch (mkErr) {}

  try {
    var pFx = primaryShape.property('ADBE Effect Parade');
    if (pFx) {
      opengeoVectorAddCheckbox(pFx, 'Use IN/OUT Markers', payload.animateReveal === true && !hasPauses);
    }
    if (payload.animateReveal === true && pFx) {
      var tStartFx = pFx.property('Trim Start');
      var tEndFx = pFx.property('Trim End');
      var easing = String(payload.easing || 'easeInOut');
      var trailMode = String(payload.trailMode || 'draw');
      var easeFn = easing === 'linear' ? 'linear' : (easing === 'easeOut' ? 'easeOut' : 'ease');

      if (tStartFx && tEndFx && tStartFx.property(1) && tEndFx.property(1)) {
        var tsProp = tStartFx.property(1);
        var teProp = tEndFx.property(1);
        tsProp.setValueAtTime(tStart, 0);

        if (hasPauses) {
          // Piecewise keyframes with exact Hold pause at each stop
          var cursorT = tStart;
          var prevPct = 0;
          teProp.setValueAtTime(cursorT, 0);
          for (var k = 1; k < stops.length; k++) {
            var curPct = k === stops.length - 1 ? 1 : Math.max(prevPct, Math.min(1, Number(stops[k].pct) || 0));
            var legDur = Math.max(0.05, (curPct - prevPct) * travelDur);
            cursorT += legDur;
            teProp.setValueAtTime(cursorT, curPct * 100);
            if (k < stops.length - 1) {
              var hold = Math.max(0, Math.min(15, Number(stops[k].pauseSec) || 0));
              if (hold > 0.01) {
                cursorT += hold;
                teProp.setValueAtTime(cursorT, curPct * 100);
              }
            }
            prevPct = curPct;
          }
          for (var ki = 1; ki <= teProp.numKeys; ki++) {
            opengeoRouteApplyEase(teProp, ki, easing);
          }
        } else {
          teProp.setValueAtTime(tStart, 0);
          teProp.setValueAtTime(tEnd, 100);
          opengeoRouteApplyEase(teProp, 1, easing);
          opengeoRouteApplyEase(teProp, 2, easing);

          teProp.expression =
            'var useM = 1;\n' +
            'try { useM = effect("Use IN/OUT Markers")(1).value == 1 ? 1 : 0; } catch(eU) {}\n' +
            'if (!useM) { value; } else {\n' +
            '  var tIn = 0, tOut = 0, ok = false;\n' +
            '  try { tIn = thisLayer.marker.key("IN").time; tOut = thisLayer.marker.key("OUT").time; ok = (tOut > tIn); } catch(eM) {}\n' +
            '  if (!ok) { value; } else { ' + easeFn + '(time, tIn, tOut, 0, 100); }\n' +
            '}';

          if (trailMode === 'comet') {
            var lag = travelDur * 0.25;
            tsProp.setValueAtTime(tStart + lag, 0);
            tsProp.setValueAtTime(tEnd + lag * 0.5, 100);
            tsProp.expression =
              'var useM = 1;\n' +
              'try { useM = effect("Use IN/OUT Markers")(1).value == 1 ? 1 : 0; } catch(eU) {}\n' +
              'if (!useM) { value; } else {\n' +
              '  var tIn = 0, tOut = 0, ok = false;\n' +
              '  try { tIn = thisLayer.marker.key("IN").time; tOut = thisLayer.marker.key("OUT").time; ok = (tOut > tIn); } catch(eM) {}\n' +
              '  if (!ok) { value; } else { var lg = (tOut - tIn) * 0.25; ' + easeFn + '(time, tIn + lg, tOut + lg * 0.5, 0, 100); }\n' +
              '}';
          }
        }
      }
    }
  } catch (timErr) {}

  return { startTime: tStart, endTime: tEnd };
}

function opengeoPathBuildVehicleGraphic(gc, style, sz, safePrimaryName, vehicleColorRgb) {
  var s = sz * 0.5;
  var addPoly = function(verts, fillCol, strokeCol, strokeW) {
    var sp = gc.addProperty('ADBE Vector Shape - Group');
    var sv = sp ? (sp.property('ADBE Vector Shape') || sp.property(2)) : null;
    if (sv) {
      var inT = [];
      var outT = [];
      for (var i = 0; i < verts.length; i++) { inT.push([0, 0]); outT.push([0, 0]); }
      var sh = new Shape();
      sh.vertices = verts;
      sh.inTangents = inT;
      sh.outTangents = outT;
      sh.closed = true;
      sv.setValue(sh);
    }
    if (fillCol) {
      var f = gc.addProperty('ADBE Vector Graphic - Fill');
      if (f) {
        var fc = f.property('ADBE Vector Fill Color') || f.property(4);
        if (fc) fc.setValue(fillCol);
      }
    }
    if (strokeCol && strokeW > 0) {
      var st = gc.addProperty('ADBE Vector Graphic - Stroke');
      if (st) {
        var sc = st.property('ADBE Vector Stroke Color') || st.property(3);
        if (sc) sc.setValue(strokeCol);
        var sw = st.property('ADBE Vector Stroke Width') || st.property(5);
        if (sw) sw.setValue(strokeW);
      }
    }
  };

  if (style === 'dot') {
    var ell = gc.addProperty('ADBE Vector Shape - Ellipse');
    if (ell && ell.property('ADBE Vector Ellipse Size')) ell.property('ADBE Vector Ellipse Size').setValue([sz * 0.72, sz * 0.72]);
    var df = gc.addProperty('ADBE Vector Graphic - Fill');
    if (df && (df.property('ADBE Vector Fill Color') || df.property(4))) (df.property('ADBE Vector Fill Color') || df.property(4)).setValue(vehicleColorRgb);
    var ds = gc.addProperty('ADBE Vector Graphic - Stroke');
    if (ds) {
      if (ds.property('ADBE Vector Stroke Color') || ds.property(3)) (ds.property('ADBE Vector Stroke Color') || ds.property(3)).setValue([1, 1, 1, 1]);
      if (ds.property('ADBE Vector Stroke Width') || ds.property(5)) (ds.property('ADBE Vector Stroke Width') || ds.property(5)).setValue(2);
    }
    return;
  }

  if (style === 'car') {
    // Sleek top-down car pointing along +X
    addPoly([
      [s * 1.0, -s * 0.34], [s * 0.72, -s * 0.52], [-s * 0.78, -s * 0.52], [-s * 0.98, -s * 0.36],
      [-s * 0.98, s * 0.36], [-s * 0.78, s * 0.52], [s * 0.72, s * 0.52], [s * 1.0, s * 0.34]
    ], vehicleColorRgb, [1, 1, 1, 1], 1.5);
    return;
  }

  if (style === 'truck') {
    // Top-down heavy truck pointing along +X
    addPoly([
      [s * 1.05, -s * 0.38], [s * 0.42, -s * 0.46], [s * 0.34, -s * 0.52], [-s * 1.05, -s * 0.52],
      [-s * 1.05, s * 0.52], [s * 0.34, s * 0.52], [s * 0.42, s * 0.46], [s * 1.05, s * 0.38]
    ], vehicleColorRgb, [1, 1, 1, 1], 1.5);
    return;
  }

  if (style === 'bus' || style === 'train') {
    addPoly([
      [s * 1.15, -s * 0.36], [s * 0.95, -s * 0.48], [-s * 1.05, -s * 0.48], [-s * 1.15, -s * 0.34],
      [-s * 1.15, s * 0.34], [-s * 1.05, s * 0.48], [s * 0.95, s * 0.48], [s * 1.15, s * 0.36]
    ], vehicleColorRgb, [1, 1, 1, 1], 1.5);
    return;
  }

  if (style === 'ship') {
    addPoly([
      [s * 1.1, 0], [s * 0.45, s * 0.45], [-s * 0.9, s * 0.45],
      [-s * 1.05, s * 0.2], [-s * 1.05, -s * 0.2], [-s * 0.9, -s * 0.45], [s * 0.45, -s * 0.45]
    ], vehicleColorRgb, [1, 1, 1, 1], 1.5);
    return;
  }

  if (style === 'pin') {
    addPoly([
      [0, s * 0.9], [-s * 0.55, -s * 0.15], [-s * 0.45, -s * 0.65],
      [0, -s * 0.9], [s * 0.45, -s * 0.65], [s * 0.55, -s * 0.15]
    ], vehicleColorRgb, [1, 1, 1, 1], 1.5);
    return;
  }

  // Default: Broadcast arrowhead pointing along +X
  addPoly([
    [s, 0], [-s * 0.65, s * 0.62], [-s * 0.3, 0], [-s * 0.65, -s * 0.62]
  ], vehicleColorRgb, [1, 1, 1, 1], 1.5);
}

function opengeoPathCreateVehicleRig(outerComp, mapLayerName, primaryShape, payload, featurePrefix) {
  var needsTracker = payload.trackPathNull !== false ||
    (payload.vehicleStyle && String(payload.vehicleStyle) !== 'none') ||
    payload.showDistanceCounter === true;
  if (!needsTracker || !outerComp || !primaryShape) return { count: 0, tracker: null };

  var created = 0;
  var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var tracker = outerComp.layers.addNull();
  if (!tracker) return { count: 0, tracker: null };

  tracker.name = 'OG - ' + String(payload.displayName || payload.layerName || payload.featureId) + ' - VEHICLE TRACKER';
  tracker.comment = featurePrefix + 'tracker';
  tracker.threeDLayer = true;
  try { opengeoTransformProp(tracker, 'ADBE Anchor Point', 'Anchor Point').setValue([0, 0, 0]); } catch (taErr) {}
  try { opengeoTransformProp(tracker, 'ADBE Scale', 'Scale').setValue([100, 100, 100]); } catch (tsErr) {}

  var smoothVal = Math.max(0, Math.min(100, payload.turnSmoothing !== undefined ? Number(payload.turnSmoothing) : 30));
  var angleOffVal = Math.max(-180, Math.min(180, Number(payload.vehicleAngleOffset) || 0));
  var oriMode = String(payload.orientationMode || 'top-down');
  var oriModeCode = oriMode === 'side-flip' ? 1 : (oriMode === 'upright' ? 2 : 0);

  try {
    var trFx = tracker.property('ADBE Effect Parade');
    if (trFx) {
      opengeoVectorAddSlider(trFx, 'Turn Smoothing %', smoothVal);
      opengeoVectorAddSlider(trFx, 'Heading Offset', angleOffVal);
      opengeoVectorAddSlider(trFx, 'Orientation Mode (0=Top 1=Flip 2=Up)', oriModeCode);
    }
  } catch (trFxErr) {}

  // Inline Look-Ahead tangent sampling block (zero corner jitter!)
  var buildLookAheadTangent =
    '  var v = null;\n' +
    '  var shp = null;\n' +
    '  try { shp = thisComp.layer("' + safePrimaryName + '"); } catch(e) {}\n' +
    '  if (shp) {\n' +
    '    var pct = 1;\n' +
    '    try { pct = Math.max(0, Math.min(1, shp.effect("Trim End")(1).value / 100)); } catch(eTe) {}\n' +
    '    var grp = shp.content(1);\n' +
    '    var pth = null;\n' +
    '    if (grp) { try { pth = grp.content("Path 1"); } catch(eP1) { try { pth = grp.content(1); } catch(eP2) {} } }\n' +
    '    if (pth && pth.path) {\n' +
    '      var sm = ' + smoothVal + ';\n' +
    '      try { sm = Math.max(0, Math.min(100, effect("Turn Smoothing %")(1).value)); } catch(eSm) {}\n' +
    '      var halfWin = 0.004 + (sm / 100) * 0.025;\n' +
    '      var pA = Math.max(0, pct - halfWin);\n' +
    '      var pB = Math.min(1, pct + halfWin);\n' +
    '      if (pB - pA < 0.004) {\n' +
    '        if (pct < 0.5) { pA = 0; pB = Math.min(1, halfWin * 2); }\n' +
    '        else { pA = Math.max(0, 1 - halfWin * 2); pB = 1; }\n' +
    '      }\n' +
    '      var ptA = pth.path.pointOnPath(pA);\n' +
    '      var ptB = pth.path.pointOnPath(pB);\n' +
    '      var wA = shp.toWorld([ptA[0], ptA[1], 0]);\n' +
    '      var wB = shp.toWorld([ptB[0], ptB[1], 0]);\n' +
    '      v = [wB[0] - wA[0], wB[1] - wA[1], (wB.length > 2 ? wB[2] : 0) - (wA.length > 2 ? wA[2] : 0)];\n' +
    '    }\n' +
    '  }\n';

  opengeoTransformProp(tracker, 'ADBE Position', 'Position').expression =
    'var shp = null;\n' +
    'try { shp = thisComp.layer("' + safePrimaryName + '"); } catch(e) {}\n' +
    'if (!shp) { value; } else {\n' +
    '  try {\n' +
    '    var pct = 1;\n' +
    '    try { pct = Math.max(0, Math.min(1, shp.effect("Trim End")(1).value / 100)); } catch(eTrEnd) {}\n' +
    '    var grp = shp.content(1);\n' +
    '    var pth = null;\n' +
    '    if (grp) { try { pth = grp.content("Path 1"); } catch(eP1) { try { pth = grp.content(1); } catch(eP2) {} } }\n' +
    '    if (!pth || !pth.path) { value; } else {\n' +
    '      var pt2 = pth.path.pointOnPath(pct);\n' +
    '      var wPos = shp.toWorld([pt2[0], pt2[1], 0]);\n' +
    '      [wPos[0], wPos[1], (wPos.length > 2 ? wPos[2] : 0) - 1.5];\n' +
    '    }\n' +
    '  } catch(trErr) { value; }\n' +
    '}';

  if (oriMode === 'side-flip' || oriMode === 'upright') {
    // Face camera upright; side-flip flips Scale X on vehicle layer
    opengeoTransformProp(tracker, 'ADBE Orientation', 'Orientation').expression =
      opengeoVectorBuildLabelOrientationExpr(safePrimaryName, resolveMapPreamble);
    opengeoTransformProp(tracker, 'ADBE Rotate X', 'X Rotation').expression =
      opengeoVectorBuildLabelRotXExpr(safePrimaryName, resolveMapPreamble);
    try { opengeoTransformProp(tracker, 'ADBE Rotate Y', 'Y Rotation').setValue(0); } catch (ryErr) {}
    opengeoTransformProp(tracker, 'ADBE Rotate Z', 'Z Rotation').expression =
      'try { effect("Heading Offset")(1).value; } catch(e) { 0; }';
  } else {
    // Top-Down smooth heading along ground path
    opengeoTransformProp(tracker, 'ADBE Orientation', 'Orientation').expression =
      'try {\n' +
      buildLookAheadTangent +
      '  if (!v || (v[0] * v[0] + v[1] * v[1]) < 0.0000001) { value; } else {\n' +
      '    var heading = Math.atan2(v[1], v[0]) * 57.29577951308232;\n' +
      '    [0, 0, ((heading % 360) + 360) % 360];\n' +
      '  }\n' +
      '} catch(oErr) { value; }';
    try { opengeoTransformProp(tracker, 'ADBE Rotate X', 'X Rotation').setValue(0); } catch (rxErr) {}
    try { opengeoTransformProp(tracker, 'ADBE Rotate Y', 'Y Rotation').setValue(0); } catch (ry2Err) {}
    opengeoTransformProp(tracker, 'ADBE Rotate Z', 'Z Rotation').expression =
      'try { effect("Heading Offset")(1).value; } catch(e) { 0; }';
  }

  created++;

  // Optional built-in Vector Vehicle shape layer
  var vStyle = String(payload.vehicleStyle || 'none');
  if (vStyle !== 'none') {
    try {
      var veh = outerComp.layers.addShape();
      if (veh) {
        veh.name = 'OG - ' + String(payload.displayName || payload.layerName || payload.featureId) + ' - VEHICLE';
        veh.comment = featurePrefix + 'vehicle';
        veh.threeDLayer = true;
        veh.parent = tracker;
        // CRITICAL: Reset ALL transforms AFTER setting veh.parent = tracker to clear AE auto-compensation!
        try { opengeoTransformProp(veh, 'ADBE Anchor Point', 'Anchor Point').setValue([0, 0, 0]); } catch (vaErr) {}
        try { opengeoTransformProp(veh, 'ADBE Position', 'Position').setValue([0, 0, -0.5]); } catch (vpErr) {}
        try { opengeoTransformProp(veh, 'ADBE Scale', 'Scale').setValue([100, 100, 100]); } catch (vsErr) {}
        try { opengeoTransformProp(veh, 'ADBE Orientation', 'Orientation').setValue([0, 0, 0]); } catch (voErr) {}
        try { opengeoTransformProp(veh, 'ADBE Rotate X', 'X Rotation').setValue(0); } catch (vrxErr) {}
        try { opengeoTransformProp(veh, 'ADBE Rotate Y', 'Y Rotation').setValue(0); } catch (vryErr) {}
        try { opengeoTransformProp(veh, 'ADBE Rotate Z', 'Z Rotation').setValue(0); } catch (vrzErr) {}

        var vSz = Math.max(10, Math.min(80, Number(payload.vehicleSize) || 26));
        var vCol = (payload.vehicleColor instanceof Array && payload.vehicleColor.length >= 3)
          ? [payload.vehicleColor[0], payload.vehicleColor[1], payload.vehicleColor[2], 1]
          : [0.96, 0.62, 0.04, 1];
        var vFx = veh.property('ADBE Effect Parade');
        if (vFx) {
          opengeoVectorAddSlider(vFx, 'Vehicle Size', vSz);
          opengeoVectorAddColor(vFx, 'Vehicle Color', vCol);
        }

        var vContents = veh.property('ADBE Root Vectors Group') || veh.property('Contents') || veh.property(2);
        if (vContents) {
          var vGrp = vContents.addProperty('ADBE Vector Group');
          vGrp.name = 'Vehicle Graphic';
          var vGC = vGrp.property('ADBE Vectors Group') || vGrp.property('Contents') || vGrp.property(2);
          opengeoPathBuildVehicleGraphic(vGC, vStyle, vSz, safePrimaryName, vCol);
          try {
            var fillProp = vGC.property('ADBE Vector Graphic - Fill');
            if (fillProp && (fillProp.property('ADBE Vector Fill Color') || fillProp.property(4))) {
              (fillProp.property('ADBE Vector Fill Color') || fillProp.property(4)).expression =
                'try { effect("Vehicle Color")(1).value; } catch(e) { value; }';
            }
          } catch (vfErr) {}
        }

        if (oriMode === 'side-flip') {
          opengeoTransformProp(veh, 'ADBE Scale', 'Scale').expression =
            'var s = 100;\n' +
            'try { s = (effect("Vehicle Size")(1).value / ' + vSz + ') * 100; } catch(e) {}\n' +
            'var flip = 1;\n' +
            'try {\n' +
            buildLookAheadTangent +
            '  if (v && v[0] < -0.001) flip = -1;\n' +
            '} catch(eFl) {}\n' +
            '[s * flip, s, s];';
        } else {
          opengeoTransformProp(veh, 'ADBE Scale', 'Scale').expression =
            'var s = 100;\n' +
            'try { s = (effect("Vehicle Size")(1).value / ' + vSz + ') * 100; } catch(e) {}\n' +
            '[s, s, s];';
        }

        opengeoTransformProp(veh, 'ADBE Opacity', 'Opacity').expression =
          'try {\n' +
          '  var shp = thisComp.layer("' + safePrimaryName + '");\n' +
          '  var vis = shp.effect("Visible")(1).value == 1;\n' +
          '  var te = shp.effect("Trim End")(1).value;\n' +
          '  (vis && te > 0.1) ? linear(te, 0.1, 1.5, 0, 100) : 0;\n' +
          '} catch(e) { 100; }';
        created++;
      }
    } catch (vehErr) {}
  }

  return { count: created, tracker: tracker };
}

function opengeoPathCreateStopNode(outerComp, mapLayerName, primaryShape, payload, stop, stopIdx, featurePrefix) {
  if (!outerComp || !primaryShape || !stop || !(stop.point instanceof Array) || stop.point.length < 2) return 0;
  var added = 0;
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
  var ptX = Number(stop.point[0]) || 0;
  var ptY = Number(stop.point[1]) || 0;
  var stopName = String(stop.name || ('Stop ' + (stopIdx + 1)));
  var roleTag = String(stop.role || 'stop').toUpperCase();
  var discColor = (stop.discColor instanceof Array && stop.discColor.length >= 3)
    ? [stop.discColor[0], stop.discColor[1], stop.discColor[2], 1]
    : [0.22, 0.74, 0.97, 1];
  var discSize = Math.max(6, Math.min(64, Number(stop.discSize) || 16));
  var discStyle = String(stop.discStyle || 'dot-ring');
  var arrivePct = Math.max(0, Math.min(100, (Number(stop.pct) || 0) * 100));
  var popEnabled = payload.animateStops !== false && payload.animateReveal !== false;
  var trigThreshold = stop.role === 'start' ? 0.1 : Math.max(0.5, arrivePct - 0.8);

  // 1. Stop Disc
  if (stop.showDisc !== false) {
    try {
      var disc = outerComp.layers.addShape();
      if (disc) {
        disc.name = 'OG - ' + stopName + ' - ' + roleTag + ' DISC';
        disc.comment = featurePrefix + 'stop_' + stopIdx + '_disc';
        disc.threeDLayer = true;

        var dFx = disc.property('ADBE Effect Parade');
        if (dFx) {
          opengeoVectorAddColor(dFx, 'Disc Color', discColor);
          opengeoVectorAddSlider(dFx, 'Disc Size', discSize);
        }

        var dContents = disc.property('ADBE Root Vectors Group') || disc.property('Contents') || disc.property(2);
        if (dContents) {
          var coreGrp = dContents.addProperty('ADBE Vector Group');
          coreGrp.name = 'Disc Core';
          var cC = coreGrp.property('ADBE Vectors Group') || coreGrp.property('Contents') || coreGrp.property(2);

          if (discStyle === 'square' || discStyle === 'diamond') {
            var cRect = cC.addProperty('ADBE Vector Shape - Rect');
            if (cRect && cRect.property('ADBE Vector Rect Size')) {
              cRect.property('ADBE Vector Rect Size').expression = discStyle === 'diamond'
                ? 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [s * 0.86, s * 0.86];'
                : 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [s, s];';
            }
            if (cRect && cRect.property('ADBE Vector Rect Roundness')) {
              cRect.property('ADBE Vector Rect Roundness').expression = discStyle === 'diamond'
                ? 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} s * 0.12;'
                : 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} s * 0.22;';
            }
            if (discStyle === 'diamond') {
              try {
                var dTf = coreGrp.property('ADBE Vector Transform Group');
                if (dTf && dTf.property('ADBE Vector Rotation')) dTf.property('ADBE Vector Rotation').setValue(45);
              } catch (dRotErr) {}
            }
          } else if (discStyle === 'location') {
            // Classic map Location Pin teardrop anchored at exact tip [0, 0]
            var pinPath = cC.addProperty('ADBE Vector Shape - Group');
            if (pinPath && pinPath.property('ADBE Vector Shape')) {
              var pr = Math.max(8, discSize * 0.56);
              var ph = pr * 2.55;
              var pShp = new Shape();
              pShp.vertices = [
                [0, 0],
                [-pr, -ph * 0.62],
                [0, -ph],
                [pr, -ph * 0.62]
              ];
              pShp.inTangents = [
                [pr * 0.35, -ph * 0.22],
                [0, pr * 0.55],
                [-pr * 0.58, 0],
                [0, -pr * 0.55]
              ];
              pShp.outTangents = [
                [-pr * 0.35, -ph * 0.22],
                [0, -pr * 0.55],
                [pr * 0.58, 0],
                [0, pr * 0.55]
              ];
              pShp.closed = true;
              pinPath.property('ADBE Vector Shape').setValue(pShp);
            }
            try {
              var lTf = coreGrp.property('ADBE Vector Transform Group');
              if (lTf && lTf.property('ADBE Vector Scale')) {
                lTf.property('ADBE Vector Scale').expression =
                  'var s = ' + discSize + '; try { s = effect("Disc Size")(1).value; } catch(e) {} var k = (s / ' + discSize + ') * 100; [k, k];';
              }
            } catch (lScErr) {}
          } else {
            var cEll = cC.addProperty('ADBE Vector Shape - Ellipse');
            if (cEll && cEll.property('ADBE Vector Ellipse Size')) {
              cEll.property('ADBE Vector Ellipse Size').expression = 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [s, s];';
            }
          }

          if (discStyle !== 'ring') {
            var cFill = cC.addProperty('ADBE Vector Graphic - Fill');
            if (cFill && (cFill.property('ADBE Vector Fill Color') || cFill.property(4))) {
              (cFill.property('ADBE Vector Fill Color') || cFill.property(4)).expression = 'try { effect("Disc Color")(1).value; } catch(e) { [1, 1, 1, 1]; }';
            }
          }
          var cStr = cC.addProperty('ADBE Vector Graphic - Stroke');
          if (cStr) {
            var csC = cStr.property('ADBE Vector Stroke Color') || cStr.property(3);
            if (csC) {
              if (discStyle === 'ring') csC.expression = 'try { effect("Disc Color")(1).value; } catch(e) { [1, 1, 1, 1]; }';
              else csC.setValue([1, 1, 1, 1]);
            }
            var csW = cStr.property('ADBE Vector Stroke Width') || cStr.property(5);
            if (csW) csW.setValue(discStyle === 'ring' ? 3.5 : 2.5);
          }

          // Inner white cutout circle for Location Pin icon
          if (discStyle === 'location') {
            var holeGrp = dContents.addProperty('ADBE Vector Group');
            holeGrp.name = 'Pin Inner Dot';
            var hC = holeGrp.property('ADBE Vectors Group') || holeGrp.property('Contents') || holeGrp.property(2);
            var hEll = hC.addProperty('ADBE Vector Shape - Ellipse');
            if (hEll && hEll.property('ADBE Vector Ellipse Size')) {
              hEll.property('ADBE Vector Ellipse Size').expression = 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [s * 0.42, s * 0.42];';
            }
            if (hEll && hEll.property('ADBE Vector Ellipse Position')) {
              hEll.property('ADBE Vector Ellipse Position').expression = 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [0, -s * 0.90];';
            }
            var hFill = hC.addProperty('ADBE Vector Graphic - Fill');
            if (hFill && (hFill.property('ADBE Vector Fill Color') || hFill.property(4))) {
              (hFill.property('ADBE Vector Fill Color') || hFill.property(4)).setValue([1, 1, 1, 1]);
            }
          }

          if (discStyle === 'pulse' || discStyle === 'target') {
            var pGrp = dContents.addProperty('ADBE Vector Group');
            pGrp.name = 'Pulse Ring';
            var pC = pGrp.property('ADBE Vectors Group') || pGrp.property('Contents') || pGrp.property(2);
            var pEll = pC.addProperty('ADBE Vector Shape - Ellipse');
            if (pEll && pEll.property('ADBE Vector Ellipse Size')) {
              pEll.property('ADBE Vector Ellipse Size').expression = discStyle === 'pulse'
                ? 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} var cyc = (time % 1.4) / 1.4; var k = 1.0 + cyc * 1.9; [s * k, s * k];'
                : 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [s * 1.85, s * 1.85];';
            }
            var pStr = pC.addProperty('ADBE Vector Graphic - Stroke');
            if (pStr) {
              var psC = pStr.property('ADBE Vector Stroke Color') || pStr.property(3);
              if (psC) psC.expression = 'try { effect("Disc Color")(1).value; } catch(e) { [1, 1, 1, 1]; }';
              var psO = pStr.property('ADBE Vector Stroke Opacity') || pStr.property(4);
              if (psO) psO.expression = discStyle === 'pulse' ? 'var cyc = (time % 1.4) / 1.4; Math.max(0, (1 - cyc) * 85);' : '75;';
              var psW = pStr.property('ADBE Vector Stroke Width') || pStr.property(5);
              if (psW) psW.setValue(2.0);
            }
          }
        }

        opengeoTransformProp(disc, 'ADBE Position', 'Position').expression =
          resolveMapPreamble +
          'if (!map) { value; } else {\n' +
          '  try {\n' +
          '    var myTime = time;\n' +
          '    var latEff = map.effect("Latitude")(1);\n' +
          '    var lonEff = map.effect("Longitude")(1);\n' +
          '    var zoomEff = map.effect("Zoom")(1);\n' +
          opengeoBuildCameraFollowExpression({
            latVar: 'latEff', lonVar: 'lonEff', zoomVar: 'zoomEff', timeVar: 'myTime', mapSizeValue: 262144
          }) +
          '    var zoom = Math.max(0, Math.min(' + maxZ + ', currentZoom));\n' +
          '    var camX = ((worldPos[0] % mapSize) + mapSize) % mapSize;\n' +
          '    var camY = worldPos[1];\n' +
          '    var s = (Math.pow(2, zoom) * 256) / mapSize;\n' +
          '    var dx = ' + ptX + ' - camX;\n' +
          '    if (dx > mapSize / 2) dx -= mapSize;\n' +
          '    else if (dx < -mapSize / 2) dx += mapSize;\n' +
          '    var mapPos = map.transform.position;\n' +
          '    var mapZ = (mapPos && mapPos.length > 2) ? mapPos[2] : 0;\n' +
          '    [mapPos[0] + dx * s, mapPos[1] + (' + ptY + ' - camY) * s, mapZ - 2.5];\n' +
          '  } catch(e) { value; }\n' +
          '}';

        opengeoTransformProp(disc, 'ADBE Scale', 'Scale').expression = popEnabled
          ? 'var te = 100;\n' +
            'try { te = thisComp.layer("' + safePrimaryName + '").effect("Trim End")(1).value; } catch(e) {}\n' +
            'var p = easeOut(te, ' + trigThreshold.toFixed(2) + ', ' + Math.min(100, trigThreshold + 3.5).toFixed(2) + ', 0, 100);\n' +
            '[p, p, p];'
          : '[100, 100, 100];';

        opengeoTransformProp(disc, 'ADBE Opacity', 'Opacity').expression =
          'try { thisComp.layer("' + safePrimaryName + '").effect("Visible")(1).value == 1 ? 100 : 0; } catch(e) { value; }';
        added++;
      }
    } catch (discErr) {}
  }

  // 2. Stop Label + Optional Callout Plate BG
  if (stop.showLabel !== false && stopName) {
    try {
      var lbl = outerComp.layers.addText(stopName);
      if (lbl) {
        lbl.name = 'OG - ' + stopName + ' - ' + roleTag + ' LABEL';
        lbl.comment = featurePrefix + 'stop_' + stopIdx + '_label';
        lbl.threeDLayer = true;
        try {
          var srcText = lbl.property('Source Text');
          var doc = srcText.value;
          doc.fontSize = 24;
          doc.fillColor = [1, 1, 1];
          doc.applyStroke = true;
          doc.strokeColor = [0.06, 0.09, 0.14];
          doc.strokeWidth = 3.5;
          doc.strokeOverFill = false;
          doc.justification = ParagraphJustification.CENTER_JUSTIFY;
          srcText.setValue(doc);
        } catch (txtErr) {}

        var off = (stop.labelOffset instanceof Array && stop.labelOffset.length >= 2) ? stop.labelOffset : [0, -28];
        var offX = Number(off[0]) || 0;
        var offY = Number(off[1]) || 0;

        opengeoTransformProp(lbl, 'ADBE Anchor Point', 'Anchor Point').expression =
          opengeoVectorBuildLabelAnchorExpr(safePrimaryName, resolveMapPreamble);

        opengeoTransformProp(lbl, 'ADBE Position', 'Position').expression =
          resolveMapPreamble +
          'if (!map) { value; } else {\n' +
          '  try {\n' +
          '    var myTime = time;\n' +
          '    var latEff = map.effect("Latitude")(1);\n' +
          '    var lonEff = map.effect("Longitude")(1);\n' +
          '    var zoomEff = map.effect("Zoom")(1);\n' +
          opengeoBuildCameraFollowExpression({
            latVar: 'latEff', lonVar: 'lonEff', zoomVar: 'zoomEff', timeVar: 'myTime', mapSizeValue: 262144
          }) +
          '    var zoom = Math.max(0, Math.min(' + maxZ + ', currentZoom));\n' +
          '    var camX = ((worldPos[0] % mapSize) + mapSize) % mapSize;\n' +
          '    var camY = worldPos[1];\n' +
          '    var s = (Math.pow(2, zoom) * 256) / mapSize;\n' +
          '    var dx = ' + ptX + ' - camX;\n' +
          '    if (dx > mapSize / 2) dx -= mapSize;\n' +
          '    else if (dx < -mapSize / 2) dx += mapSize;\n' +
          '    var mapPos = map.transform.position;\n' +
          '    var mapZ = (mapPos && mapPos.length > 2) ? mapPos[2] : 0;\n' +
          '    var lox = 0, loy = 0, autoOrient = 1, standUp = 0;\n' +
          '    var shp = null;\n' +
          '    try { shp = thisComp.layer("' + safePrimaryName + '"); } catch(eS) {}\n' +
          '    if (shp) {\n' +
          '      try { lox = shp.effect("Label Offset X")(1).value; } catch(eLX) {}\n' +
          '      try { loy = shp.effect("Label Offset Y")(1).value; } catch(eLY) {}\n' +
          '      try { var _ao = shp.effect("Auto-Orient Label to Camera")(1); autoOrient = ((_ao && _ao.value !== undefined) ? _ao.value : _ao) == 1 ? 1 : 0; } catch(eAO) {}\n' +
          '      try { var _su = shp.effect("Stand Upright 90")(1); standUp = ((_su && _su.value !== undefined) ? _su.value : _su) == 1 ? 1 : 0; } catch(eSU) {}\n' +
          '    }\n' +
          '    var basePos = [mapPos[0] + dx * s + ' + offX + ' + lox, mapPos[1] + (' + ptY + ' - camY) * s + ' + offY + ' + loy, mapZ - 4];\n' +
          opengeoVectorBuildAntiSinkPositionSuffix(resolveMapPreamble) + '\n' +
          '  } catch(e) { value; }\n' +
          '}';

        opengeoTransformProp(lbl, 'ADBE Scale', 'Scale').expression =
          'var sc = 100;\n' +
          'try { sc = thisComp.layer("' + safePrimaryName + '").effect("Label Size")(1).value; } catch(e) {}\n' +
          '[sc, sc, sc];';

        opengeoTransformProp(lbl, 'ADBE Orientation', 'Orientation').expression =
          opengeoVectorBuildLabelOrientationExpr(safePrimaryName, resolveMapPreamble);
        opengeoTransformProp(lbl, 'ADBE Rotate X', 'X Rotation').expression =
          opengeoVectorBuildLabelRotXExpr(safePrimaryName, resolveMapPreamble);
        try {
          var lrz = opengeoTransformProp(lbl, 'ADBE Rotate Z', 'Z Rotation');
          if (lrz) lrz.expression = 'try { value + thisComp.layer("' + safePrimaryName + '").effect("Label Rotation")(1).value; } catch(e) { value; }';
        } catch (lrzErr) {}

        opengeoTransformProp(lbl, 'ADBE Opacity', 'Opacity').expression =
          'var vis = 1, showLbl = 1, te = 100;\n' +
          'try {\n' +
          '  var shp = thisComp.layer("' + safePrimaryName + '");\n' +
          '  vis = shp.effect("Visible")(1).value == 1 ? 1 : 0;\n' +
          '  showLbl = shp.effect("Show Label")(1).value == 1 ? 1 : 0;\n' +
          '  te = shp.effect("Trim End")(1).value;\n' +
          '} catch(e) {}\n' +
          'if (!vis || !showLbl) { 0; } else {\n' +
          (popEnabled
            ? '  linear(te, ' + trigThreshold.toFixed(2) + ', ' + Math.min(100, trigThreshold + 3.0).toFixed(2) + ', 0, 100);\n'
            : '  100;\n') +
          '}';

        var lblStyle = String(payload.labelStyle || 'pill');
        if (lblStyle === 'pill' || lblStyle === 'tag') {
          try {
            var bg = outerComp.layers.addShape();
            if (bg) {
              bg.name = 'OG - ' + stopName + ' - ' + roleTag + ' BG';
              bg.comment = featurePrefix + 'stop_' + stopIdx + '_bg';
              bg.threeDLayer = true;
              bg.parent = lbl;
              try { bg.moveAfter(lbl); } catch (bgMvErr) {}
              try { opengeoTransformProp(bg, 'ADBE Anchor Point', 'Anchor Point').setValue([0, 0, 0]); } catch (bgaErr) {}
              opengeoTransformProp(bg, 'ADBE Position', 'Position').setValue([0, 0, 1.5]);
              opengeoTransformProp(bg, 'ADBE Scale', 'Scale').setValue([100, 100, 100]);
              try { opengeoTransformProp(bg, 'ADBE Orientation', 'Orientation').setValue([0, 0, 0]); } catch (bgoErr) {}
              try { opengeoTransformProp(bg, 'ADBE Rotate X', 'X Rotation').setValue(0); } catch (bgrxErr) {}
              try { opengeoTransformProp(bg, 'ADBE Rotate Y', 'Y Rotation').setValue(0); } catch (bgryErr) {}
              try { opengeoTransformProp(bg, 'ADBE Rotate Z', 'Z Rotation').setValue(0); } catch (bgrzErr) {}
              opengeoTransformProp(bg, 'ADBE Opacity', 'Opacity').expression = 'try { parent.transform.opacity; } catch(e) { 100; }';

              var defPadX2 = Math.max(8, Math.min(96, (Number(payload.labelPaddingX) || 14) * 2));
              var defPadY2 = Math.max(4, Math.min(64, (Number(payload.labelPaddingY) || 7) * 2));
              var defCornerR = payload.labelRounded === false
                ? 0
                : Math.max(0, Math.min(40, payload.labelCornerRadius !== undefined ? Number(payload.labelCornerRadius) : 12));
              var defBgOp = Math.max(0, Math.min(100, payload.labelBgOpacity !== undefined ? Number(payload.labelBgOpacity) : 88));

              var bgContents = bg.property('ADBE Root Vectors Group') || bg.property('Contents') || bg.property(2);
              if (bgContents) {
                var bgGrp = bgContents.addProperty('ADBE Vector Group');
                bgGrp.name = 'Callout Plate';
                var bgC = bgGrp.property('ADBE Vectors Group') || bgGrp.property('Contents') || bgGrp.property(2);
                var rect = bgC.addProperty('ADBE Vector Shape - Rect');
                if (rect) {
                  var rSz = rect.property('ADBE Vector Rect Size') || rect.property(2);
                  var rPos = rect.property('ADBE Vector Rect Position') || rect.property(3);
                  var rRnd = rect.property('ADBE Vector Rect Roundness') || rect.property(4);
                  if (rSz) {
                    rSz.expression =
                      'try {\n' +
                      '  var r = parent.sourceRectAtTime(0, false);\n' +
                      '  var px = ' + defPadX2 + ', py = ' + defPadY2 + ';\n' +
                      '  try { var shp = thisComp.layer("' + safePrimaryName + '"); px = Math.max(4, shp.effect("Label Padding X")(1).value); py = Math.max(2, shp.effect("Label Padding Y")(1).value); } catch(eP) {}\n' +
                      '  [r.width + px, r.height + py];\n' +
                      '} catch(e) { [110, 34]; }';
                  }
                  if (rPos) rPos.expression = 'try { var r = parent.sourceRectAtTime(0, false); [r.left + r.width / 2, r.top + r.height / 2]; } catch(e) { [0, 0]; }';
                  if (rRnd) {
                    rRnd.setValue(defCornerR);
                    rRnd.expression = 'try { Math.max(0, thisComp.layer("' + safePrimaryName + '").effect("Label Corner Radius")(1).value); } catch(e) { ' + defCornerR + '; }';
                  }
                }
                var bgStr = bgC.addProperty('ADBE Vector Graphic - Stroke');
                if (bgStr) {
                  if (bgStr.property('ADBE Vector Stroke Color') || bgStr.property(3)) (bgStr.property('ADBE Vector Stroke Color') || bgStr.property(3)).setValue(discColor);
                  if (bgStr.property('ADBE Vector Stroke Width') || bgStr.property(5)) (bgStr.property('ADBE Vector Stroke Width') || bgStr.property(5)).setValue(1.5);
                }
                var bgFill = bgC.addProperty('ADBE Vector Graphic - Fill');
                if (bgFill) {
                  if (bgFill.property('ADBE Vector Fill Color') || bgFill.property(4)) (bgFill.property('ADBE Vector Fill Color') || bgFill.property(4)).setValue([0.05, 0.08, 0.14, 1]);
                  var bfo = bgFill.property('ADBE Vector Fill Opacity') || bgFill.property(5);
                  if (bfo) {
                    bfo.setValue(defBgOp);
                    bfo.expression = 'try { Math.max(0, Math.min(100, thisComp.layer("' + safePrimaryName + '").effect("Label BG Opacity")(1).value)); } catch(e) { ' + defBgOp + '; }';
                  }
                }
              }
              added++;
            }
          } catch (bgErr) {}
        }
        added++;
      }
    } catch (lblErr) {}
  }
  return added;
}

function opengeoPathSetupRig(outerComp, mapLayerName, primaryShape, payload, featurePrefix) {
  var created = 0;
  // 1. Road stroke styling (double-road, casing, dashes, gradient, glow)
  opengeoPathApplyRoadStyling(primaryShape, payload);

  // 1b. Attach live Label controls on primaryShape
  try {
    var pFx = primaryShape.property('ADBE Effect Parade');
    if (pFx) {
      var aoCtrl = pFx.property('Auto-Orient Label to Camera');
      if (aoCtrl && aoCtrl.property(1) && payload.labelAutoOrient !== undefined) {
        aoCtrl.property(1).setValue(payload.labelAutoOrient === false ? 0 : 1);
      }
      var initR = payload.labelRounded === false ? 0 : Math.max(0, Math.min(40, payload.labelCornerRadius !== undefined ? Number(payload.labelCornerRadius) : 12));
      opengeoVectorAddSlider(pFx, 'Label Corner Radius', initR);
      opengeoVectorAddSlider(pFx, 'Label Padding X', Math.max(8, Math.min(96, (Number(payload.labelPaddingX) || 14) * 2)));
      opengeoVectorAddSlider(pFx, 'Label Padding Y', Math.max(4, Math.min(64, (Number(payload.labelPaddingY) || 7) * 2)));
      opengeoVectorAddSlider(pFx, 'Label BG Opacity', Math.max(0, Math.min(100, payload.labelBgOpacity !== undefined ? Number(payload.labelBgOpacity) : 88)));
      opengeoVectorAddSlider(pFx, 'Label Rotation', Math.max(-180, Math.min(180, Number(payload.labelRotation) || 0)));
    }
  } catch (fxErr) {}

  // 2. Optional translucent upcoming guide line
  created += opengeoPathCreateGuideLayer(outerComp, mapLayerName, primaryShape, payload, featurePrefix);

  // 3. Timing, Dwell Pause & Interactive IN / STOP / OUT Markers
  opengeoPathSetupTimingAndMarkers(primaryShape, payload, outerComp);

  // 4. Smart Checkpoints (Start + Stops + End)
  var stops = payload.pathStops instanceof Array ? payload.pathStops : [];
  for (var i = 0; i < stops.length; i++) {
    created += opengeoPathCreateStopNode(outerComp, mapLayerName, primaryShape, payload, stops[i], i, featurePrefix);
  }

  // 5. Smooth Look-Ahead Vehicle Tracker + Built-in Vehicle + Live Distance HUD
  var vehRes = opengeoPathCreateVehicleRig(outerComp, mapLayerName, primaryShape, payload, featurePrefix);
  created += Number(vehRes.count) || 0;
  if (vehRes.tracker && payload.showDistanceCounter === true && typeof opengeoRouteCreateDistanceCounter === 'function') {
    created += opengeoRouteCreateDistanceCounter(outerComp, mapLayerName, primaryShape, vehRes.tracker, payload, featurePrefix);
  }

  // 6. Timeline hygiene (unified label color + auto-shy supporting sub-layers;
  // keep primaryShape + user-requested Vehicle Tracker Null visible as control layers)
  if (typeof opengeoRouteApplyTimelineHygiene === 'function') {
    var pathExtraVisible = (payload.trackPathNull === true && vehRes.tracker) ? [vehRes.tracker] : null;
    opengeoRouteApplyTimelineHygiene(outerComp, featurePrefix, primaryShape, payload, pathExtraVisible);
  }
  return created;
}

function opengeoPathPatchLive(compId, featureId, patch) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  var p = patch && typeof patch === 'object' ? patch : {};

  return withUndoGroup('OpenGeo: Live Patch Path', function() {
    var updated = 0;
    for (var index = 1; index <= comp.numLayers; index++) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (cmt.indexOf(prefix) !== 0) continue;
      var role = cmt.substring(prefix.length);
      var fx = layer.property('ADBE Effect Parade');

      if (role === 'controller' && p.pathState && typeof p.pathState === 'object') {
        try {
          var mProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
          var mVal = new MarkerValue(String(p.pathState.name || layer.name || cleanId));
          mVal.cuePointName = cleanId;
          mVal.comment = 'opengeo:pathState:' + JSON.stringify(p.pathState);
          mProp.setValueAtTime(0, mVal);
          updated++;
        } catch (mErr) {}
      } else if (role.indexOf('shape:') === 0 && fx) {
        try { if (p.strokeColor instanceof Array && fx.property('Stroke Color')) opengeoSetPropValueSafe(fx.property('Stroke Color').property(1), comp, p.strokeColor); } catch (e1) {}
        try { if (p.strokeWidth !== undefined && fx.property('Stroke Width')) opengeoSetPropValueSafe(fx.property('Stroke Width').property(1), comp, Math.max(0.5, Number(p.strokeWidth))); } catch (e2) {}
        try { if (p.standUpright !== undefined && fx.property('Stand Upright 90')) opengeoSetPropValueSafe(fx.property('Stand Upright 90').property(1), comp, p.standUpright === true ? 1 : 0); } catch (e3) {}
        try { if (p.labelAutoOrient !== undefined && fx.property('Auto-Orient Label to Camera')) opengeoSetPropValueSafe(fx.property('Auto-Orient Label to Camera').property(1), comp, p.labelAutoOrient === false ? 0 : 1); } catch (e4) {}
        try { if (p.labelCornerRadius !== undefined && fx.property('Label Corner Radius')) opengeoSetPropValueSafe(fx.property('Label Corner Radius').property(1), comp, Math.max(0, Math.min(40, Number(p.labelCornerRadius)))); } catch (e5) {}
        try { if (p.labelPaddingX !== undefined && fx.property('Label Padding X')) opengeoSetPropValueSafe(fx.property('Label Padding X').property(1), comp, Math.max(8, Math.min(96, Number(p.labelPaddingX) * 2))); } catch (e6) {}
        try { if (p.labelPaddingY !== undefined && fx.property('Label Padding Y')) opengeoSetPropValueSafe(fx.property('Label Padding Y').property(1), comp, Math.max(4, Math.min(64, Number(p.labelPaddingY) * 2))); } catch (e7) {}
        try { if (p.labelBgOpacity !== undefined && fx.property('Label BG Opacity')) opengeoSetPropValueSafe(fx.property('Label BG Opacity').property(1), comp, Math.max(0, Math.min(100, Number(p.labelBgOpacity)))); } catch (e8) {}
        try { if (p.labelRotation !== undefined && fx.property('Label Rotation')) opengeoSetPropValueSafe(fx.property('Label Rotation').property(1), comp, Math.max(-180, Math.min(180, Number(p.labelRotation)))); } catch (e9) {}
        updated++;
      } else if (role === 'tracker' && fx) {
        try { if (p.turnSmoothing !== undefined && fx.property('Turn Smoothing %')) opengeoSetPropValueSafe(fx.property('Turn Smoothing %').property(1), comp, Math.max(0, Math.min(100, Number(p.turnSmoothing)))); } catch (eTs) {}
        try { if (p.vehicleAngleOffset !== undefined && fx.property('Heading Offset')) opengeoSetPropValueSafe(fx.property('Heading Offset').property(1), comp, Math.max(-180, Math.min(180, Number(p.vehicleAngleOffset)))); } catch (eHo) {}
        updated++;
      } else if (role === 'vehicle' && fx) {
        try { if (p.vehicleSize !== undefined && fx.property('Vehicle Size')) opengeoSetPropValueSafe(fx.property('Vehicle Size').property(1), comp, Math.max(10, Math.min(80, Number(p.vehicleSize)))); } catch (eVs) {}
        try { if (p.vehicleColor instanceof Array && fx.property('Vehicle Color')) opengeoSetPropValueSafe(fx.property('Vehicle Color').property(1), comp, p.vehicleColor); } catch (eVc) {}
        updated++;
      }
    }
    return JSON.stringify({ featureId: cleanId, updated: updated });
  });
}

if (typeof opengeoVectorRegisterRigHandler === 'function') {
  opengeoVectorRegisterRigHandler('ground-path', opengeoPathSetupRig);
}
if (typeof opengeoVectorRegisterListExtractor === 'function') {
  opengeoVectorRegisterListExtractor({
    prefix: 'path-',
    onController: function(entry, layer) {
      if (!entry.pathMeta) entry.pathMeta = { pathState: null, liveEffects: {} };
      try {
        var mProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
        if (mProp && mProp.numKeys >= 1) {
          var mVal = mProp.keyValue(1);
          var mCmt = mVal && mVal.comment ? String(mVal.comment) : '';
          if (mCmt.indexOf('opengeo:pathState:') === 0) entry.pathMeta.pathState = JSON.parse(mCmt.substring('opengeo:pathState:'.length));
        }
      } catch (psErr) {}
    },
    onShape: function(entry, layer) {
      if (!entry.pathMeta) entry.pathMeta = { pathState: null, liveEffects: {} };
      try {
        var fx = layer.property('ADBE Effect Parade');
        if (!fx) return;
        var e1 = fx.property('Stroke Width'); if (e1 && e1.property(1)) entry.pathMeta.liveEffects.strokeWidth = Number(e1.property(1).value);
        var e2 = fx.property('Stroke Color'); if (e2 && e2.property(1)) { entry.pathMeta.liveEffects.strokeColor = e2.property(1).value; entry.pathMeta.liveEffects.strokeColorHex = opengeoVectorRgbToHex(e2.property(1).value, '#f59e0b'); }
        var e3 = fx.property('Label Corner Radius'); if (e3 && e3.property(1)) entry.pathMeta.liveEffects.labelCornerRadius = Number(e3.property(1).value);
        var e4 = fx.property('Label Rotation'); if (e4 && e4.property(1)) entry.pathMeta.liveEffects.labelRotation = Number(e4.property(1).value);
        var e5 = fx.property('Auto-Orient Label to Camera'); if (e5 && e5.property(1)) entry.pathMeta.liveEffects.labelAutoOrient = Number(e5.property(1).value) === 1;
        var e6 = fx.property('Stand Upright 90'); if (e6 && e6.property(1)) entry.pathMeta.liveEffects.standUpright = Number(e6.property(1).value) === 1;
      } catch (pfxErr) {}
    },
    onRole: function(entry, layer, id, role) {
      if (role !== 'tracker') return;
      if (!entry.pathMeta) entry.pathMeta = { pathState: null, liveEffects: {} };
      entry.pathMeta.hasTracker = true;
      try {
        var fx = layer.property('ADBE Effect Parade');
        if (!fx) return;
        var sm = fx.property('Turn Smoothing %'); if (sm && sm.property(1)) entry.pathMeta.liveEffects.turnSmoothing = Number(sm.property(1).value);
        var hd = fx.property('Heading Offset'); if (hd && hd.property(1)) entry.pathMeta.liveEffects.vehicleAngleOffset = Number(hd.property(1).value);
      } catch (ptxErr) {}
    }
  });
}

$._opengeo.path.host = {
  setupRig: opengeoPathSetupRig,
  patchLive: opengeoPathPatchLive
};

