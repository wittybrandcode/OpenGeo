// ============================================================================
// OpenGeo ExtendScript Host: Route Arc 3D Arch, Decorations & Rig Synthesis
// Ring 2 (10-route-arc-studio)
// ============================================================================

function opengeoRouteApplyStrokeDecorations(shapeLayer, payload) {
  if (!shapeLayer || !payload) return;
  try {
    var contents = shapeLayer.property('ADBE Root Vectors Group') || shapeLayer.property('Contents') || shapeLayer.property(2);
    if (!contents) return;
    var stroke = contents.property('ADBE Vector Graphic - Stroke');
    if (!stroke) return;

    var sEng = ($._opengeo && $._opengeo.vector && $._opengeo.vector.styleEngine) ? $._opengeo.vector.styleEngine : null;
    var capCode = (sEng && typeof sEng.resolveLineCapCode === 'function') ? sEng.resolveLineCapCode(payload.strokeCap) : 2;
    var joinCode = (sEng && typeof sEng.resolveLineJoinCode === 'function') ? sEng.resolveLineJoinCode(payload.strokeJoin) : 2;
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
          var dashVal = lineStyle === 'dotted' ? 2 : Math.max(2, Math.min(80, Number(payload.dashLength) || 16));
          var gapVal = Math.max(2, Math.min(80, Number(payload.dashGap) || 10));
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

    if (payload.taperEnabled === true) {
      try {
        var taper = stroke.property('ADBE Vector Stroke Taper');
        if (taper) {
          var stLen = taper.property('ADBE Vector Taper Start Length') || taper.property(2);
          var endLen = taper.property('ADBE Vector Taper End Length') || taper.property(3);
          if (stLen) stLen.setValue(40);
          if (endLen) endLen.setValue(12);
        }
      } catch (taperErr) {}
    }

    // A4: High-contrast adaptive casing stroke behind main stroke
    if (payload.casingEnabled === true) {
      try {
        var casing = contents.addProperty('ADBE Vector Graphic - Stroke');
        if (casing) {
          casing.name = 'Casing Stroke';
          var cCol = casing.property('ADBE Vector Stroke Color') || casing.property(3);
          if (cCol) {
            cCol.setValue([0.04, 0.06, 0.1, 1]);
            cCol.expression = typeof opengeoThemeContrastCasingExpr === 'function'
              ? opengeoThemeContrastCasingExpr('Theme Secondary', 'Stroke Color')
              : 'try { var c = effect("Stroke Color")(1).value; (0.299*c[0]+0.587*c[1]+0.114*c[2]) < 0.22 ? [0.94,0.95,0.97,1] : [0.04,0.06,0.1,1]; } catch(e) { [0.04,0.06,0.1,1]; }';
          }
          var cOp = casing.property('ADBE Vector Stroke Opacity') || casing.property(4);
          if (cOp) cOp.expression = 'try { effect("Show Stroke")(1).value == 1 ? Math.min(85, effect("Stroke Opacity")(1).value) : 0; } catch(e) { value; }';
          var cW = casing.property('ADBE Vector Stroke Width') || casing.property(5);
          if (cW) cW.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (effect("Stroke Width")(1).value * 1.9 + 2) / Math.abs(s) : 0; } catch(e) { value; }';
          try {
            var cCap = casing.property('ADBE Vector Stroke Line Cap');
            if (cCap) cCap.setValue(capCode);
            var cJoin = casing.property('ADBE Vector Stroke Line Join');
            if (cJoin) cJoin.setValue(joinCode);
            var cMl = casing.property('ADBE Vector Stroke Miter Limit');
            if (cMl) cMl.setValue(2.5);
          } catch (cCapErr) {}
        }
      } catch (casingErr) {}
    }

    var fx = shapeLayer.property('ADBE Effect Parade');
    // A2: Gradient Ramp A -> B aligned to route endpoints and bound to Theme Origin/Destination
    if (payload.gradientStroke === true && fx) {
      try {
        var ramp = fx.addProperty('ADBE Ramp');
        if (ramp) {
          var sColRgb = (payload.routeNodes && payload.routeNodes.start && (Object.prototype.toString.call(payload.routeNodes.start.discColor) === '[object Array]'))
            ? payload.routeNodes.start.discColor : [0.06, 0.72, 0.5, 1];
          var eColRgb = (payload.routeNodes && payload.routeNodes.end && (Object.prototype.toString.call(payload.routeNodes.end.discColor) === '[object Array]'))
            ? payload.routeNodes.end.discColor : [0.96, 0.62, 0.04, 1];
          if (ramp.property(1)) {
            ramp.property(1).expression = 'try { var r = sourceRectAtTime(time, false); [r.left, r.top + r.height * 0.5]; } catch(e) { value; }';
          }
          if (ramp.property(3)) {
            ramp.property(3).expression = 'try { var r = sourceRectAtTime(time, false); [r.left + r.width, r.top + r.height * 0.5]; } catch(e) { value; }';
          }
          if (ramp.property(2)) {
            ramp.property(2).setValue([sColRgb[0], sColRgb[1], sColRgb[2], 1]);
            if (typeof opengeoThemeColorExpr === 'function') ramp.property(2).expression = opengeoThemeColorExpr('Theme Origin', 'Stroke Color');
          }
          if (ramp.property(4)) {
            ramp.property(4).setValue([eColRgb[0], eColRgb[1], eColRgb[2], 1]);
            if (typeof opengeoThemeColorExpr === 'function') ramp.property(4).expression = opengeoThemeColorExpr('Theme Destination', 'Stroke Color');
          }
        }
      } catch (rampErr) {}
    }

    // A4: Native AE Glow
    if (payload.glowEnabled === true && fx) {
      try {
        var glow = fx.addProperty('ADBE Glo2');
        if (glow) {
          if (glow.property(2)) glow.property(2).setValue(55);
          if (glow.property(3)) glow.property(3).setValue(22);
          if (glow.property(4)) glow.property(4).setValue(0.85);
        }
      } catch (glowErr) {}
    }
  } catch (decErr) {}
}

function opengeoRouteAddInOutMarkers(layer, tIn, tOut) {
  if (typeof opengeoVectorAddInOutMarkers === 'function') {
    return opengeoVectorAddInOutMarkers(layer, tIn, tOut);
  }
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

function opengeoRouteApplyRevealKeyframes(primaryShape, payload, outerComp) {
  var tBase = outerComp ? outerComp.time : 0;
  var revDur = Math.max(0.2, Math.min(30, Number(payload.revealDuration) || 2.5));
  var hasStartPop = payload.routeNodes && payload.routeNodes.start && payload.routeNodes.start.popIn === true;
  var tStart = tBase + (hasStartPop ? 0.14 : 0);
  var tArrive = tStart + revDur;

  // Always add IN and OUT layer markers on the main Arc control layer
  opengeoRouteAddInOutMarkers(primaryShape, tStart, tArrive);

  try {
    var ctrlFx = primaryShape.property('ADBE Effect Parade');
    if (ctrlFx) {
      opengeoVectorAddCheckbox(ctrlFx, 'Use IN/OUT Markers', payload.animateReveal === true);
    }
  } catch (chkErr) {}

  if (payload.animateReveal !== true) {
    return { baseTime: tBase, startTime: tBase, arriveTime: tArrive };
  }

  try {
    var pFx = primaryShape.property('ADBE Effect Parade');
    var tStartFx = pFx ? pFx.property('Trim Start') : null;
    var tEndFx = pFx ? pFx.property('Trim End') : null;
    var easing = String(payload.easing || 'easeInOut');
    var trailMode = String(payload.trailMode || 'draw');
    var easeFn = easing === 'linear' ? 'linear' : (easing === 'easeOut' ? 'easeOut' : 'ease');

    if (tStartFx && tEndFx && tStartFx.property(1) && tEndFx.property(1)) {
      var tsProp = tStartFx.property(1);
      var teProp = tEndFx.property(1);
      if (trailMode === 'comet') {
        var tailFrac = Math.max(0.1, Math.min(0.8, (Number(payload.cometLength) || 28) / 100));
        var tailLag = revDur * tailFrac;
        tsProp.setValueAtTime(tStart, 0);
        tsProp.setValueAtTime(tStart + tailLag, 0);
        tsProp.setValueAtTime(tArrive + tailLag * 0.6, 100);
        teProp.setValueAtTime(tStart, 0);
        teProp.setValueAtTime(tArrive, 100);
        opengeoRouteApplyEase(teProp, 1, easing);
        opengeoRouteApplyEase(teProp, 2, easing);
        opengeoRouteApplyEase(tsProp, 2, easing);
        opengeoRouteApplyEase(tsProp, 3, easing);

        tsProp.expression =
          'var useM = 1;\n' +
          'try { useM = effect("Use IN/OUT Markers")(1).value == 1 ? 1 : 0; } catch(eU) {}\n' +
          'if (!useM) { value; } else {\n' +
          '  var tIn = 0, tOut = 0, ok = false;\n' +
          '  try { tIn = thisLayer.marker.key("IN").time; tOut = thisLayer.marker.key("OUT").time; ok = (tOut > tIn); } catch(eM) {}\n' +
          '  if (!ok) { value; } else {\n' +
          '    var lag = (tOut - tIn) * ' + tailFrac.toFixed(3) + ';\n' +
          '    ' + easeFn + '(time, tIn + lag, tOut + lag * 0.6, 0, 100);\n' +
          '  }\n' +
          '}';
      } else {
        tsProp.setValueAtTime(tStart, 0);
        teProp.setValueAtTime(tStart, 0);
        teProp.setValueAtTime(tArrive, 100);
        opengeoRouteApplyEase(teProp, 1, easing);
        opengeoRouteApplyEase(teProp, 2, easing);
      }

      teProp.expression =
        'var useM = 1;\n' +
        'try { useM = effect("Use IN/OUT Markers")(1).value == 1 ? 1 : 0; } catch(eU) {}\n' +
        'if (!useM) { value; } else {\n' +
        '  var tIn = 0, tOut = 0, ok = false;\n' +
        '  try { tIn = thisLayer.marker.key("IN").time; tOut = thisLayer.marker.key("OUT").time; ok = (tOut > tIn); } catch(eM) {}\n' +
        '  if (!ok) { value; } else {\n' +
        '    ' + easeFn + '(time, tIn, tOut, 0, 100);\n' +
        '  }\n' +
        '}';
    }
  } catch (revErr) {}

  return { baseTime: tBase, startTime: tStart, arriveTime: tArrive };
}

function opengeoRouteCreateGroundShadow(outerComp, mapLayerName, primaryShape, payload, featurePrefix) {
  if (!outerComp || !primaryShape || payload.groundShadow !== true) return 0;
  try {
    var defs = (Object.prototype.toString.call(payload.layers) === '[object Array]') ? payload.layers : [];
    var def = defs.length > 0 ? defs[0] : null;
    if (!def || !((Object.prototype.toString.call(def.features) === '[object Array]')) || !def.features.length) return 0;
    var ring = ((Object.prototype.toString.call(def.features[0].rings) === '[object Array]') && def.features[0].rings.length) ? def.features[0].rings[0] : null;
    if (!ring || ring.length < 2) return 0;

    var shadow = outerComp.layers.addShape();
    if (!shadow) return 0;
    shadow.name = 'OG - ' + String(payload.displayName || payload.layerName || payload.featureId) + ' - SHADOW';
    shadow.comment = featurePrefix + 'shadow';
    shadow.threeDLayer = true;
    try { shadow.moveAfter(primaryShape); } catch (mvErr) {}

    var contents = shadow.property('ADBE Root Vectors Group') || shadow.property('Contents') || shadow.property(2);
    if (!contents) return 1;
    var grp = contents.addProperty('ADBE Vector Group');
    grp.name = 'Ground Shadow';
    var gContents = grp.property('ADBE Vectors Group') || grp.property('Contents') || grp.property(2);
    if ($._opengeo && $._opengeo.vector && $._opengeo.vector.pathBuilder) {
      $._opengeo.vector.pathBuilder.addPathToGroup(gContents, ring, false);
    }

    var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
    var stroke = contents.addProperty('ADBE Vector Graphic - Stroke');
    if (stroke) {
      var sCol = stroke.property('ADBE Vector Stroke Color') || stroke.property(3);
      if (sCol) sCol.setValue([0, 0, 0, 1]);
      var sOp = stroke.property('ADBE Vector Stroke Opacity') || stroke.property(4);
      if (sOp) sOp.setValue(38);
      var sW = stroke.property('ADBE Vector Stroke Width') || stroke.property(5);
      if (sW) {
        sW.expression =
          'try {\n' +
          '  var shp = thisComp.layer("' + safePrimaryName + '");\n' +
          '  var s = transform.scale[0] / 100;\n' +
          '  (s > 0.001 || s < -0.001) ? (shp.effect("Stroke Width")(1).value * 1.15) / Math.abs(s) : 0;\n' +
          '} catch(e) { value; }';
      }
      try {
        var cap = stroke.property('ADBE Vector Stroke Line Cap');
        if (cap) cap.setValue(2);
      } catch (capErr) {}
    }

    var trim = contents.addProperty('ADBE Vector Filter - Trim');
    if (trim) {
      var ts = trim.property('ADBE Vector Trim Start') || trim.property(1);
      var te = trim.property('ADBE Vector Trim End') || trim.property(2);
      var to = trim.property('ADBE Vector Trim Offset') || trim.property(3);
      if (ts) ts.expression = 'try { thisComp.layer("' + safePrimaryName + '").effect("Trim Start")(1).value; } catch(e) { value; }';
      if (te) te.expression = 'try { thisComp.layer("' + safePrimaryName + '").effect("Trim End")(1).value; } catch(e) { value; }';
      if (to) to.expression = 'try { thisComp.layer("' + safePrimaryName + '").effect("Trim Offset")(1).value; } catch(e) { value; }';
    }

    var shadowZ = (typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.ROUTE_SHADOW) ? OPENGEO_Z_TIERS.ROUTE_SHADOW : 1.2;
    opengeoVectorBindToMap(shadow, mapLayerName, null, shadowZ);
    var opProp = opengeoTransformProp(shadow, 'ADBE Opacity', 'Opacity');
    if (opProp) opProp.expression = 'try { thisComp.layer("' + safePrimaryName + '").effect("Visible")(1).value == 1 ? 100 : 0; } catch(e) { value; }';

    try {
      var sFx = shadow.property('ADBE Effect Parade');
      if (sFx) {
        var blur = sFx.addProperty('ADBE Gaussian Blur 2');
        if (blur && blur.property(1)) blur.property(1).setValue(7);
      }
    } catch (blurErr) {}

    return { count: 1, layer: shadow };
  } catch (shErr) {
    return { count: 0, layer: null };
  }
}

function opengeoRouteGetPathValueProp(shapeLayer) {
  if (!shapeLayer) return null;
  var contents = shapeLayer.property('ADBE Root Vectors Group') || shapeLayer.property('Contents') || shapeLayer.property(2);
  if (!contents) return null;
  var grp = contents.property(1);
  var grpContents = grp ? (grp.property('ADBE Vectors Group') || grp.property('Contents') || grp.property(2)) : null;
  var pathProp = grpContents
    ? (grpContents.property('ADBE Vector Shape - Group') || grpContents.property('Path 1') || grpContents.property(1))
    : null;
  return pathProp ? (pathProp.property('ADBE Vector Shape') || pathProp.property('Path') || pathProp.property(2)) : null;
}

function opengeoRouteInstallPlanarCurvature(primaryShape, shadowLayer, payload) {
  if (!primaryShape || !payload) return false;
  var chord = payload.chord;
  if (!chord || !isFinite(Number(chord.length)) || Number(chord.length) <= 0.001) return false;
  if (!isFinite(Number(chord.nx)) || !isFinite(Number(chord.ny))) return false;
  var baseRing = ((Object.prototype.toString.call(chord.baseRing) === '[object Array]') && chord.baseRing.length >= 2) ? chord.baseRing : null;
  if (!baseRing) {
    var defs = (Object.prototype.toString.call(payload.layers) === '[object Array]') ? payload.layers : [];
    var def = defs.length > 0 ? defs[0] : null;
    if (def && (Object.prototype.toString.call(def.features) === '[object Array]') && def.features.length && (Object.prototype.toString.call(def.features[0].rings) === '[object Array]')) {
      baseRing = def.features[0].rings[0];
    }
  }
  if (!baseRing || baseRing.length < 2) return false;

  try {
    var pFx = primaryShape.property('ADBE Effect Parade');
    var initCurv = String(payload.arcMode || '') === 'line' ? 0 : (Number(payload.curveBend) || 0);
    if (pFx) {
      opengeoVectorAddSlider(pFx, 'Curvature %', initCurv);
    }

    var shapeValProp = opengeoRouteGetPathValueProp(primaryShape);
    if (!shapeValProp) return false;

    // Sample up to 33 points in 8192-space (262144 / 32) for fast live path bending
    var steps = Math.min(32, baseRing.length - 1);
    var ptLiterals = [];
    for (var i = 0; i <= steps; i++) {
      var idx = Math.round((i / steps) * (baseRing.length - 1));
      var pt = baseRing[idx];
      ptLiterals.push('[' + (Number(pt[0]) / 32).toFixed(3) + ',' + (Number(pt[1]) / 32).toFixed(3) + ']');
    }
    var maxOff8192 = (Number(chord.length) * 0.35) / 32;
    var offX = (Number(chord.nx) * maxOff8192).toFixed(4);
    var offY = (Number(chord.ny) * maxOff8192).toFixed(4);
    var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);

    var buildExpr = function(readTarget) {
      return (
        'try {\n' +
        '  var c = ' + initCurv + ';\n' +
        '  try { c = ' + readTarget + 'effect("Curvature %")(1).value; } catch(eC) {}\n' +
        '  var bp = [' + ptLiterals.join(',') + '];\n' +
        '  var n = bp.length - 1;\n' +
        '  var k = c / 100;\n' +
        '  var pts = [];\n' +
        '  for (var i = 0; i <= n; i++) {\n' +
        '    var l = Math.sin(Math.PI * (i / n)) * k;\n' +
        '    pts.push([bp[i][0] + (' + offX + ') * l, bp[i][1] + (' + offY + ') * l]);\n' +
        '  }\n' +
        '  createPath(pts, [], [], false);\n' +
        '} catch(eCp) { value; }'
      );
    };

    shapeValProp.expression = buildExpr('');
    if (shadowLayer) {
      var shadowValProp = opengeoRouteGetPathValueProp(shadowLayer);
      if (shadowValProp) {
        shadowValProp.expression = buildExpr('thisComp.layer("' + safePrimaryName + '").');
      }
    }
    return true;
  } catch (plErr) {
    return false;
  }
}

function opengeoRouteConvertTo3DArch(primaryShape, mapLayerName, payload) {
  if (!primaryShape || !payload) return false;
  if (String(payload.arcMode || '') !== 'arch3d') return false;
  var archHeight = Number(payload.zArchElevation) || 0;
  var chord = payload.chord;
  if (archHeight <= 0 || !chord || !isFinite(Number(chord.length)) || Number(chord.length) <= 0.001) return false;
  if (!((Object.prototype.toString.call(chord.midpoint) === '[object Array]')) || chord.midpoint.length < 2) return false;

  try {
    // Ground Shadow and all map-bound shape layers operate in 8192-space (262144 / 32)
    // paired with Scale = 3.125 * Math.pow(2, zoom) so strokes and bounds match AE limits.
    var L = Number(chord.length) / 32;
    var halfL = L * 0.5;
    var refZoom = Number(payload.referenceZoom);
    if (!isFinite(refZoom)) refZoom = 4;
    var refScale8192 = 0.03125 * Math.pow(2, refZoom);
    var archLocalH = payload.autoArchHeight === true
      ? Math.max(4, Math.min(16000, L * 0.28))
      : Math.max(2, Math.min(16000, archHeight / Math.max(0.0001, refScale8192)));
    var curvVal = (payload.archCurvature !== undefined && isFinite(Number(payload.archCurvature)))
      ? Math.max(0, Math.min(250, Number(payload.archCurvature)))
      : 100;
    var initialH = archLocalH * (curvVal / 100);

    var shapeValProp = opengeoRouteGetPathValueProp(primaryShape);
    if (!shapeValProp) return false;

    var segs = 64;
    var verts = [];
    var inT = [];
    var outT = [];
    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var lx = -halfL + L * t;
      var ly = -initialH * Math.sin(Math.PI * t);
      verts.push([lx, ly]);
      inT.push([0, 0]);
      outT.push([0, 0]);
    }
    var archShape = new Shape();
    archShape.vertices = verts;
    archShape.inTangents = inT;
    archShape.outTangents = outT;
    archShape.closed = false;
    shapeValProp.setValue(archShape);

    var pFx = primaryShape.property('ADBE Effect Parade');
    var tiltVal = Math.max(0, Math.min(90, Number(payload.archTilt) || 68));
    if (pFx) {
      opengeoVectorAddSlider(pFx, 'Curvature %', curvVal);
      opengeoVectorAddSlider(pFx, 'Arch Tilt', tiltVal);
    }

    shapeValProp.expression =
      'try {\n' +
      '  var c = ' + curvVal + ';\n' +
      '  try { c = effect("Curvature %")(1).value; } catch(eC) {}\n' +
      '  var h = ' + archLocalH.toFixed(4) + ' * (c / 100);\n' +
      '  var pts = [];\n' +
      '  var n = 48;\n' +
      '  for (var i = 0; i <= n; i++) {\n' +
      '    var t = i / n;\n' +
      '    pts.push([' + (-halfL).toFixed(4) + ' + ' + L.toFixed(4) + ' * t, -h * Math.sin(Math.PI * t)]);\n' +
      '  }\n' +
      '  createPath(pts, [], [], false);\n' +
      '} catch(eCp) { value; }';

    var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
    var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
    var rawMidX = Number(chord.midpoint[0]) || 0;
    var midX = ((rawMidX % 262144) + 262144) % 262144;
    var midY = Number(chord.midpoint[1]) || 0;
    var angleDeg = Number(chord.angleDeg) || 0;
    var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;

    // Must clear Anchor Point expression inherited from opengeoVectorBindToMap BEFORE setting [0, 0, 0].
    try {
      var anchorProp = opengeoTransformProp(primaryShape, 'ADBE Anchor Point', 'Anchor Point');
      if (anchorProp) {
        anchorProp.expression = '';
        anchorProp.setValue([0, 0, 0]);
      }
    } catch (aErr) {}
    opengeoTransformProp(primaryShape, 'ADBE Position', 'Position').expression =
      resolveMapPreamble +
      'if (!map) { value; } else {\n' +
      '  try {\n' +
      '    var myTime = time;\n' +
      '    var latEff = map.effect("Latitude")(1);\n' +
      '    var lonEff = map.effect("Longitude")(1);\n' +
      '    var zoomEff = map.effect("Zoom")(1);\n' +
      opengeoBuildCameraFollowExpression({
        latVar: 'latEff',
        lonVar: 'lonEff',
        zoomVar: 'zoomEff',
        timeVar: 'myTime',
        ctrlVar: 'map',
        mapSizeValue: 262144
      }) +
      '    var zoom = Math.max(0, Math.min(' + maxZ + ', currentZoom));\n' +
      '    var camX = ((worldPos[0] % mapSize) + mapSize) % mapSize;\n' +
      '    var camY = worldPos[1];\n' +
      '    var s = (Math.pow(2, zoom) * 256) / mapSize;\n' +
      '    var dx = ' + midX + ' - camX;\n' +
      '    if (dx > mapSize / 2) dx -= mapSize;\n' +
      '    else if (dx < -mapSize / 2) dx += mapSize;\n' +
      '    var mapPos = map.transform.position;\n' +
      '    var mapZ = (mapPos && mapPos.length > 2) ? mapPos[2] : 0;\n' +
      '    var ox = 0, oy = 0, oz = 0;\n' +
      '    try { var pOff = effect("Position Offset")(1); ox = pOff[0]; oy = pOff[1]; } catch(ePO) {}\n' +
      '    try { oz = effect("Altitude (Z Offset)")(1).value; } catch(eOZ) {}\n' +
      '    [mapPos[0] + dx * s + ox, mapPos[1] + (' + midY + ' - camY) * s + oy, mapZ - ' + ((typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.ROUTE_ARCH_BASE) ? OPENGEO_Z_TIERS.ROUTE_ARCH_BASE : 2.2) + ' - oz];\n' +
      '  } catch(archPosErr) { value; }\n' +
      '}';

    opengeoTransformProp(primaryShape, 'ADBE Orientation', 'Orientation').setValue([0, 0, ((angleDeg % 360) + 360) % 360]);
    opengeoTransformProp(primaryShape, 'ADBE Rotate X', 'X Rotation').expression =
      'try { effect("Arch Tilt")(1).value; } catch(e) { ' + tiltVal + '; }';

    return true;
  } catch (archErr) {
    return false;
  }
}

function opengeoRouteCreateHeadLayer(outerComp, primaryShape, tracker, payload, featurePrefix) {
  if (!outerComp || !primaryShape || !tracker || !payload) return 0;
  var style = String(payload.headStyle || 'none');
  if (style === 'none') return 0;
  try {
    var head = outerComp.layers.addShape();
    if (!head) return 0;
    head.name = 'OG - ' + String(payload.displayName || payload.layerName || payload.featureId) + ' - HEAD';
    head.comment = featurePrefix + 'head';
    head.threeDLayer = true;
    head.parent = tracker;
    // CRITICAL: Reset ALL transforms AFTER setting head.parent = tracker to clear AE's automatic
    // inverse-compensation angles/offsets that AE injects when parenting to an already-oriented layer!
    try { opengeoTransformProp(head, 'ADBE Anchor Point', 'Anchor Point').setValue([0, 0, 0]); } catch (haErr) {}
    try { opengeoTransformProp(head, 'ADBE Position', 'Position').setValue([0, 0, (typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.ROUTE_HEAD_LOCAL_Z) ? OPENGEO_Z_TIERS.ROUTE_HEAD_LOCAL_Z : -0.6]); } catch (hpErr) {}
    try { opengeoTransformProp(head, 'ADBE Scale', 'Scale').setValue([100, 100, 100]); } catch (hsErr) {}
    try { opengeoTransformProp(head, 'ADBE Orientation', 'Orientation').setValue([0, 0, 0]); } catch (hoErr) {}
    try { opengeoTransformProp(head, 'ADBE Rotate X', 'X Rotation').setValue(0); } catch (hrxErr) {}
    try { opengeoTransformProp(head, 'ADBE Rotate Y', 'Y Rotation').setValue(0); } catch (hryErr) {}
    try { opengeoTransformProp(head, 'ADBE Rotate Z', 'Z Rotation').setValue(0); } catch (hrzInitErr) {}

    var sz = Math.max(8, Math.min(64, Number(payload.headSize) || 22));
    var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
    var hFx = head.property('ADBE Effect Parade');
    var headColInit = ((Object.prototype.toString.call(payload.actorColor) === '[object Array]') && payload.actorColor.length >= 3)
      ? [payload.actorColor[0], payload.actorColor[1], payload.actorColor[2], 1]
      : (((Object.prototype.toString.call(payload.strokeColor) === '[object Array]') && payload.strokeColor.length >= 3) ? [payload.strokeColor[0], payload.strokeColor[1], payload.strokeColor[2], 1] : [1, 1, 1, 1]);
    var headRimInit = ((Object.prototype.toString.call(payload.rimStrokeColor) === '[object Array]') && payload.rimStrokeColor.length >= 3)
      ? [payload.rimStrokeColor[0], payload.rimStrokeColor[1], payload.rimStrokeColor[2], 1]
      : [1, 1, 1, 1];
    if (hFx) {
      opengeoVectorAddSlider(hFx, 'Head Size', sz);
      opengeoVectorAddSlider(hFx, 'Head Angle Offset', 0);
      opengeoVectorAddColor(hFx, 'Head Color', headColInit);
    }

    var contents = head.property('ADBE Root Vectors Group') || head.property('Contents') || head.property(2);
    if (contents) {
      var grp = contents.addProperty('ADBE Vector Group');
      grp.name = 'Head Graphic';
      var gc = grp.property('ADBE Vectors Group') || grp.property('Contents') || grp.property(2);

      if (style === 'dot') {
        var ell = gc.addProperty('ADBE Vector Shape - Ellipse');
        if (ell && ell.property('ADBE Vector Ellipse Size')) ell.property('ADBE Vector Ellipse Size').setValue([sz * 0.75, sz * 0.75]);
      } else {
        var sp = gc.addProperty('ADBE Vector Shape - Group');
        var sv = sp ? (sp.property('ADBE Vector Shape') || sp.property(2)) : null;
        if (sv) {
          var s = sz * 0.5;
          var verts;
          if (style === 'plane') {
            verts = [[s, 0], [s * 0.2, s * 0.18], [-s * 0.25, s * 0.95], [-s * 0.45, s * 0.95], [-s * 0.15, s * 0.18], [-s * 0.78, s * 0.14], [-s, s * 0.42], [-s, -s * 0.42], [-s * 0.78, -s * 0.14], [-s * 0.15, -s * 0.18], [-s * 0.45, -s * 0.95], [-s * 0.25, -s * 0.95], [s * 0.2, -s * 0.18]];
          } else if (style === 'ship') {
            verts = [[s, 0], [s * 0.45, s * 0.42], [-s * 0.85, s * 0.42], [-s, s * 0.18], [-s, -s * 0.18], [-s * 0.85, -s * 0.42], [s * 0.45, -s * 0.42]];
          } else {
            // Crisp broadcast arrowhead pointing along +X
            verts = [[s, 0], [-s * 0.65, s * 0.62], [-s * 0.3, 0], [-s * 0.65, -s * 0.62]];
          }
          var inT = [];
          var outT = [];
          for (var vi = 0; vi < verts.length; vi++) { inT.push([0, 0]); outT.push([0, 0]); }
          var shp = new Shape();
          shp.vertices = verts;
          shp.inTangents = inT;
          shp.outTangents = outT;
          shp.closed = true;
          sv.setValue(shp);
        }
      }

      var hFill = gc.addProperty('ADBE Vector Graphic - Fill');
      if (hFill) {
        var hfCol = hFill.property('ADBE Vector Fill Color') || hFill.property(4);
        if (hfCol) {
          hfCol.setValue(headColInit);
          hfCol.expression = typeof opengeoThemeFollowOnLayerExpr === 'function'
            ? opengeoThemeFollowOnLayerExpr('Theme Actor', 'Head Color', 'thisComp.layer("' + safePrimaryName + '")')
            : 'try { effect("Head Color")(1).value; } catch(eH) { [1, 1, 1, 1]; }';
        }
      }
      var hStr = gc.addProperty('ADBE Vector Graphic - Stroke');
      if (hStr) {
        var hsCol = hStr.property('ADBE Vector Stroke Color') || hStr.property(3);
        if (hsCol) {
          hsCol.setValue(headRimInit);
          if (typeof opengeoThemeContrastRimExpr === 'function') {
            hsCol.expression = opengeoThemeContrastRimExpr('thisProperty.propertyGroup(2).content("Fill 1").color', 'thisComp.layer("' + safePrimaryName + '")');
          }
        }
        var hsW = hStr.property('ADBE Vector Stroke Width') || hStr.property(5);
        if (hsW) hsW.setValue(1.5);
      }
    }

    opengeoTransformProp(head, 'ADBE Scale', 'Scale').expression =
      'var s = 100;\n' +
      'try { s = (effect("Head Size")(1).value / ' + sz + ') * 100; } catch(e) {}\n' +
      '[s, s, s];';
    try {
      var hRotZ = opengeoTransformProp(head, 'ADBE Rotate Z', 'Z Rotation');
      if (hRotZ) hRotZ.expression = 'try { effect("Head Angle Offset")(1).value; } catch(e) { 0; }';
    } catch (hrzErr) {}
    opengeoTransformProp(head, 'ADBE Opacity', 'Opacity').expression =
      'try {\n' +
      '  var shp = thisComp.layer("' + safePrimaryName + '");\n' +
      '  var vis = shp.effect("Visible")(1).value == 1;\n' +
      '  var te = shp.effect("Trim End")(1).value;\n' +
      '  (vis && te > 0.1) ? linear(te, 0.1, 2.0, 0, 100) : 0;\n' +
      '} catch(e) { 100; }';
    return 1;
  } catch (headErr) {
    return 0;
  }
}

function opengeoRouteSetupRig(outerComp, mapLayerName, primaryShape, payload, featurePrefix) {
  var created = 0;
  var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);

  // 1. Stroke styling (Round caps, Dashes/Dots, Taper, Casing, Gradient, Glow)
  opengeoRouteApplyStrokeDecorations(primaryShape, payload);

  // 1b. Attach live Label Callout, Corner Radius, Rotation & Per-Endpoint Offset Effect Controls
  try {
    var lblFx = primaryShape.property('ADBE Effect Parade');
    if (lblFx) {
      var aoCtrl = lblFx.property('Auto-Orient Label to Camera');
      if (aoCtrl && aoCtrl.property(1) && payload.labelAutoOrient !== undefined) {
        aoCtrl.property(1).setValue(payload.labelAutoOrient === false ? 0 : 1);
      }
      var initCornerR = payload.labelRounded === false
        ? 0
        : Math.max(0, Math.min(40, payload.labelCornerRadius !== undefined ? Number(payload.labelCornerRadius) : (String(payload.labelStyle || '') === 'pill' ? 16 : 0)));
      var initPadX = Math.max(8, Math.min(96, (Number(payload.labelPaddingX) || 14) * 2));
      var initPadY = Math.max(4, Math.min(64, (Number(payload.labelPaddingY) || 8) * 2));
      var initBgOp = Math.max(0, Math.min(100, payload.labelBgOpacity !== undefined ? Number(payload.labelBgOpacity) : 86));
      var initRot = Math.max(-180, Math.min(180, Number(payload.labelRotation) || 0));
      var sOx = (payload.routeNodes && payload.routeNodes.start) ? (Number(payload.routeNodes.start.labelOffsetX) || 0) : 0;
      var sOy = (payload.routeNodes && payload.routeNodes.start) ? (Number(payload.routeNodes.start.labelOffsetY) || 0) : 0;
      var eOx = (payload.routeNodes && payload.routeNodes.end) ? (Number(payload.routeNodes.end.labelOffsetX) || 0) : 0;
      var eOy = (payload.routeNodes && payload.routeNodes.end) ? (Number(payload.routeNodes.end.labelOffsetY) || 0) : 0;
      opengeoVectorAddSlider(lblFx, 'Label Corner Radius', initCornerR);
      opengeoVectorAddSlider(lblFx, 'Label Padding X', initPadX);
      opengeoVectorAddSlider(lblFx, 'Label Padding Y', initPadY);
      opengeoVectorAddSlider(lblFx, 'Label BG Opacity', initBgOp);
      opengeoVectorAddSlider(lblFx, 'Label Rotation', initRot);
      opengeoVectorAddSlider(lblFx, 'Start Label Offset X', sOx);
      opengeoVectorAddSlider(lblFx, 'Start Label Offset Y', sOy);
      opengeoVectorAddSlider(lblFx, 'End Label Offset X', eOx);
      opengeoVectorAddSlider(lblFx, 'End Label Offset Y', eOy);
    }
  } catch (lblFxErr) {}

  // 2. Ground Shadow (built BEFORE converting primaryShape path to vertical 3D arch)
  var shadowLayer = null;
  if (payload.groundShadow === true) {
    var shadowRes = opengeoRouteCreateGroundShadow(outerComp, mapLayerName, primaryShape, payload, featurePrefix);
    if (shadowRes && typeof shadowRes === 'object') {
      created += Number(shadowRes.count) || 0;
      shadowLayer = shadowRes.layer || null;
    } else {
      created += Number(shadowRes) || 0;
    }
  }

  // 3. True 3D Vertical Arch conversion (arch3d) OR Live Curvature % expression (line / curved2d / geodesic)
  var isTrue3DArch = opengeoRouteConvertTo3DArch(primaryShape, mapLayerName, payload);
  if (!isTrue3DArch) {
    opengeoRouteInstallPlanarCurvature(primaryShape, shadowLayer, payload);
    if (payload.groundShadow === true) {
      try {
        var pFx2d = primaryShape.property('ADBE Effect Parade');
        var alt2d = pFx2d ? pFx2d.property('Altitude (Z Offset)') : null;
        if (alt2d && alt2d.property(1) && Number(alt2d.property(1).value) === 0) {
          alt2d.property(1).setValue(6);
        }
      } catch (alt2dErr) {}
    }
  }

  // 4. Reveal Animation (Trim Start/End + Easing + Comet Trail)
  var timing = opengeoRouteApplyRevealKeyframes(primaryShape, payload, outerComp);

  // 5. Start (A) and End (B) Discs + Smart Labels (+ optional Callout Pill/Tag BG)
  if (payload.routeNodes) {
    if (payload.routeNodes.start) {
      created += opengeoRouteCreateEndpointNode(outerComp, mapLayerName, primaryShape, payload, payload.routeNodes.start, 'start', timing, featurePrefix);
    }
    if (payload.routeNodes.end) {
      created += opengeoRouteCreateEndpointNode(outerComp, mapLayerName, primaryShape, payload, payload.routeNodes.end, 'end', timing, featurePrefix);
    }
  }

  // 6. 3D Path Tracker Null with 3D Tangent Orientation + optional Built-in Head + Live km Counter
  var needsTracker = payload.trackPathNull === true ||
    (payload.headStyle && String(payload.headStyle) !== 'none') ||
    payload.showDistanceCounter === true;
  var tracker = null;
  if (needsTracker) {
    tracker = outerComp.layers.addNull();
    if (tracker) {
      tracker.name = 'OG - ' + String(payload.displayName || payload.layerName || payload.featureId) + ' - TRACKER';
      tracker.comment = featurePrefix + 'tracker';
      tracker.threeDLayer = true;
      try { opengeoTransformProp(tracker, 'ADBE Anchor Point', 'Anchor Point').setValue([0, 0, 0]); } catch (taErr) {}
      try { opengeoTransformProp(tracker, 'ADBE Scale', 'Scale').setValue([100, 100, 100]); } catch (tsErr) {}
      try {
        var trFx = tracker.property('ADBE Effect Parade');
        if (trFx) {
          opengeoVectorAddCheckbox(trFx, 'Follow 3D Pitch', true);
          opengeoVectorAddSlider(trFx, 'Heading Offset', 0);
        }
      } catch (trFxErr) {}

      // Shared inline path-tangent sampling block (sets var v = [vx, vy, vz] cleanly in both Legacy & JS engines)
      var buildWorldTangentInline =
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
        '      var pA = Math.max(0, pct - 0.012);\n' +
        '      var pB = Math.min(1, pct + 0.012);\n' +
        '      if (pB - pA < 0.012) {\n' +
        '        if (pct < 0.5) { pA = 0; pB = 0.02; }\n' +
        '        else { pA = 0.98; pB = 1; }\n' +
        '      }\n' +
        '      var ptA = pth.path.pointOnPath(pA);\n' +
        '      var ptB = pth.path.pointOnPath(pB);\n' +
        '      var wA = shp.toWorld([ptA[0], ptA[1], 0]);\n' +
        '      var wB = shp.toWorld([ptB[0], ptB[1], 0]);\n' +
        '      v = [wB[0] - wA[0], wB[1] - wA[1], (wB.length > 2 ? wB[2] : 0) - (wA.length > 2 ? wA[2] : 0)];\n' +
        '    }\n' +
        '  }\n';

      // Exact path-tip World Position locked directly to primaryShape path (0 drift in both 3D Arch and 2D modes)
      opengeoTransformProp(tracker, 'ADBE Position', 'Position').expression =
        'var shp = null;\n' +
        'try { shp = thisComp.layer("' + safePrimaryName + '"); } catch(e) {}\n' +
        'if (!shp) { value; } else {\n' +
        '  try {\n' +
        '    var pct = 1;\n' +
        '    try { pct = Math.max(0, Math.min(1, shp.effect("Trim End")(1).value / 100)); } catch(eTrEnd) {}\n' +
        '    var grp = shp.content(1);\n' +
        '    var pth = null;\n' +
        '    if (grp) {\n' +
        '      try { pth = grp.content("Path 1"); } catch(eP1) { try { pth = grp.content(1); } catch(eP2) {} }\n' +
        '    }\n' +
        '    if (!pth || !pth.path) { value; } else {\n' +
        '      var pt2 = pth.path.pointOnPath(pct);\n' +
        '      var wPos = shp.toWorld([pt2[0], pt2[1], 0]);\n' +
        '      [wPos[0], wPos[1], wPos.length > 2 ? wPos[2] : 0];\n' +
        '    }\n' +
        '  } catch(trErr) { value; }\n' +
        '}';

      // True Horizon-Level 3D Flight Orientation:
      // R_AE = R_orientation([0, 0, heading]) * R_x(0) * R_y(pitchY) * R_z(headingOffset)
      // - Nose (+X) points EXACTLY along 3D world tangent T = normalize(wB - wA) (0.000 deg error!)
      // - Wings (+Y) stay 100% level with map horizon (wing.z === 0, zero sideways knife-edge roll!)
      // - Top (-Z) always faces the sky/camera across all 360 deg headings and 3D arch climbs/dives!
      opengeoTransformProp(tracker, 'ADBE Orientation', 'Orientation').expression =
        'try {\n' +
        buildWorldTangentInline +
        '  if (!v || (v[0] * v[0] + v[1] * v[1]) < 0.0000001) { value; } else {\n' +
        '    var heading = Math.atan2(v[1], v[0]) * 57.29577951308232;\n' +
        '    [0, 0, ((heading % 360) + 360) % 360];\n' +
        '  }\n' +
        '} catch(oErr) { value; }';
      try { opengeoTransformProp(tracker, 'ADBE Rotate X', 'X Rotation').setValue(0); } catch (trxErr) {}
      opengeoTransformProp(tracker, 'ADBE Rotate Y', 'Y Rotation').expression =
        'try {\n' +
        '  var followP = 1;\n' +
        '  try { followP = effect("Follow 3D Pitch")(1).value == 1 ? 1 : 0; } catch(eFp) {}\n' +
        '  if (!followP) { 0; } else {\n' +
        buildWorldTangentInline +
        '    if (!v) { 0; } else {\n' +
        '      var horiz = Math.sqrt(v[0] * v[0] + v[1] * v[1]);\n' +
        '      Math.atan2(-v[2], Math.max(0.0001, horiz)) * 57.29577951308232;\n' +
        '    }\n' +
        '  }\n' +
        '} catch(pErr) { 0; }';
      opengeoTransformProp(tracker, 'ADBE Rotate Z', 'Z Rotation').expression =
        'try { effect("Heading Offset")(1).value; } catch(e) { 0; }';
      created++;
      created += opengeoRouteCreateHeadLayer(outerComp, primaryShape, tracker, payload, featurePrefix);
      created += opengeoRouteCreateDistanceCounter(outerComp, mapLayerName, primaryShape, tracker, payload, featurePrefix);
    }
  }

  // D4: Timeline hygiene (unified label color + Auto-Shy supporting sub-layers;
  // keep primaryShape + user-requested 3D Tracker Null visible as control layers)
  var visibleControls = (payload.trackPathNull === true && tracker) ? [tracker] : null;
  opengeoRouteApplyTimelineHygiene(outerComp, featurePrefix, primaryShape, payload, visibleControls);

  return created;
}

if (typeof opengeoVectorRegisterRigHandler === 'function') {
  opengeoVectorRegisterRigHandler('geodesic-route', opengeoRouteSetupRig);
}
