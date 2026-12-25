// OpenGeo Ground Path Road Styling, Guide & Markers (ES3)
function opengeoPathApplyRoadStyling(primaryShape, payload) {
  if (!primaryShape || !payload) return;
  try {
    var contents = primaryShape.property('ADBE Root Vectors Group') || primaryShape.property('Contents') || primaryShape.property(2);
    if (!contents) return;
    var stroke = contents.property('ADBE Vector Graphic - Stroke');
    var sEng = ($._opengeo && $._opengeo.vector && $._opengeo.vector.styleEngine) ? $._opengeo.vector.styleEngine : null;
    var capCode = (sEng && typeof sEng.resolveLineCapCode === 'function') ? sEng.resolveLineCapCode(payload.strokeCap) : 2;
    var joinCode = (sEng && typeof sEng.resolveLineJoinCode === 'function') ? sEng.resolveLineJoinCode(payload.strokeJoin) : 2;
    if (stroke) {
      try {
        var cap = stroke.property('ADBE Vector Stroke Line Cap');
        if (cap) cap.setValue(capCode);
        var join = stroke.property('ADBE Vector Stroke Line Join');
        if (join) join.setValue(joinCode);
        var ml = stroke.property('ADBE Vector Stroke Miter Limit');
        if (ml) ml.setValue(2.5);
      } catch (capErr) {}

      var lineStyle = String(payload.lineStyle || 'solid');
      if (lineStyle === 'dashed' || lineStyle === 'dotted') {
        try {
          var dashes = stroke.property('ADBE Vector Stroke Dashes');
          if (dashes) {
            var dashVal = lineStyle === 'dotted' ? 2 : 16;
            var gapVal = lineStyle === 'dotted' ? 10 : 11;
            var dProp = dashes.property('ADBE Vector Stroke Dash 1') || dashes.addProperty('ADBE Vector Stroke Dash 1');
            var gProp = dashes.property('ADBE Vector Stroke Gap 1') || dashes.addProperty('ADBE Vector Stroke Gap 1');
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
          try { if (stroke && typeof lane.moveTo === 'function') lane.moveTo(stroke.propertyIndex); } catch (eMvL) {}
          var lCol = lane.property('ADBE Vector Stroke Color') || lane.property(3);
          if (lCol) {
            lCol.setValue([0.98, 0.99, 1.0, 1]);
            lCol.expression = 'try { var c = effect("Stroke Color")(1).value; try { if (effect("Follow Theme Palette")(1).value == 1) c = thisComp.layer("OpenGeo Theme Controller").effect("Theme Secondary")(1).value; } catch(eT) {} var lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; lum > 0.72 ? [0.06, 0.06, 0.08, 1] : [0.98, 0.99, 1.0, 1]; } catch(e) { [0.98, 0.99, 1.0, 1]; }';
          }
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

    // Adaptive contrast road casing behind primary stroke
    if (payload.casingEnabled === true || String(payload.lineStyle || '') === 'double-road') {
      try {
        var casing = contents.addProperty('ADBE Vector Graphic - Stroke');
        if (casing) {
          casing.name = 'Road Casing';
          var cCol = casing.property('ADBE Vector Stroke Color') || casing.property(3);
          if (cCol) {
            cCol.setValue([0.04, 0.06, 0.11, 1]);
            cCol.expression = typeof opengeoThemeContrastCasingExpr === 'function'
              ? opengeoThemeContrastCasingExpr('Theme Secondary', 'Stroke Color')
              : 'try { var c = effect("Stroke Color")(1).value; (0.299*c[0]+0.587*c[1]+0.114*c[2]) < 0.22 ? [0.94,0.95,0.97,1] : [0.04,0.06,0.11,1]; } catch(e) { [0.04,0.06,0.11,1]; }';
          }
          var cOp = casing.property('ADBE Vector Stroke Opacity') || casing.property(4);
          if (cOp) cOp.expression = 'try { effect("Show Stroke")(1).value == 1 ? Math.min(90, effect("Stroke Opacity")(1).value) : 0; } catch(e) { value; }';
          var cW = casing.property('ADBE Vector Stroke Width') || casing.property(5);
          if (cW) cW.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (effect("Stroke Width")(1).value * 1.75 + 2.5) / Math.abs(s) : 0; } catch(e) { value; }';
          try {
            var cCap = casing.property('ADBE Vector Stroke Line Cap');
            if (cCap) cCap.setValue(capCode);
            var cJoin = casing.property('ADBE Vector Stroke Line Join');
            if (cJoin) cJoin.setValue(joinCode);
            var cMl = casing.property('ADBE Vector Stroke Miter Limit');
            if (cMl) cMl.setValue(2.5);
          } catch (cCapErr) {}
        }
      } catch (casErr) {}
    }

    var fx = primaryShape.property('ADBE Effect Parade');
    if (payload.gradientStroke === true && fx) {
      try {
        var ramp = fx.addProperty('ADBE Ramp');
        if (ramp) {
          var stops = (Object.prototype.toString.call(payload.pathStops) === '[object Array]') ? payload.pathStops : [];
          var sCol = (stops.length > 0 && (Object.prototype.toString.call(stops[0].discColor) === '[object Array]')) ? stops[0].discColor : [0.06, 0.72, 0.5, 1];
          var lastStop = stops.length > 1 ? stops[stops.length - 1] : null;
          var eCol = (lastStop && Object.prototype.toString.call(lastStop.discColor) === '[object Array]') ? lastStop.discColor : [0.96, 0.62, 0.04, 1];
          if (ramp.property(1)) ramp.property(1).expression = 'try { var r = sourceRectAtTime(time, false); [r.left, r.top + r.height * 0.5]; } catch(e) { value; }';
          if (ramp.property(3)) ramp.property(3).expression = 'try { var r = sourceRectAtTime(time, false); [r.left + r.width, r.top + r.height * 0.5]; } catch(e) { value; }';
          if (ramp.property(2)) {
            ramp.property(2).setValue([sCol[0], sCol[1], sCol[2], 1]);
            if (typeof opengeoThemeColorExpr === 'function') ramp.property(2).expression = opengeoThemeColorExpr('Theme Origin', 'Stroke Color');
          }
          if (ramp.property(4)) {
            ramp.property(4).setValue([eCol[0], eCol[1], eCol[2], 1]);
            if (typeof opengeoThemeColorExpr === 'function') ramp.property(4).expression = opengeoThemeColorExpr('Theme Destination', 'Stroke Color');
          }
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
    var defs = (Object.prototype.toString.call(payload.layers) === '[object Array]') ? payload.layers : [];
    var def = defs.length > 0 ? defs[0] : null;
    if (!def || !((Object.prototype.toString.call(def.features) === '[object Array]')) || !def.features.length) return 0;
    var ring = ((Object.prototype.toString.call(def.features[0].rings) === '[object Array]') && def.features[0].rings.length) ? def.features[0].rings[0] : null;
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

    var guideZ = (typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.PATH_GUIDE) ? OPENGEO_Z_TIERS.PATH_GUIDE : 1.5;
    opengeoVectorBindToMap(guide, mapLayerName, null, guideZ);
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
  var stops = (Object.prototype.toString.call(payload.pathStops) === '[object Array]') ? payload.pathStops : [];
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
      var uEff = pFx.property('Use IN/OUT Markers');
      if (uEff && uEff.property(1)) {
        uEff.property(1).setValue((payload.animateReveal === true && !hasPauses) ? 1 : 0);
      } else {
        opengeoVectorAddCheckbox(pFx, 'Use IN/OUT Markers', payload.animateReveal === true && !hasPauses);
      }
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

