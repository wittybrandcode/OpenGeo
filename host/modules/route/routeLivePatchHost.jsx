// ============================================================================
// OpenGeo ExtendScript Host: Route Arc Universal In-Place Live Patch Helpers
// Ring 2 (10-route-arc-studio) - Strict ES3, Pure ASCII, Zero Layer Deletion
// ============================================================================

function opengeoRouteClearVectorChildren(container) {
  if (!container) return;
  for (var i = container.numProperties; i >= 1; i--) {
    try {
      var child = container.property(i);
      if (child && typeof child.remove === 'function') child.remove();
    } catch (eRm) {}
  }
}

function opengeoRouteEnsureSlider(fx, name, value) {
  if (!fx) return null;
  var existing = fx.property(name);
  if (existing && existing.property(1)) return existing;
  if (typeof opengeoVectorAddSlider === 'function') return opengeoVectorAddSlider(fx, name, value);
  return null;
}

function opengeoRouteEnsureCheckbox(fx, name, value) {
  if (!fx) return null;
  var existing = fx.property(name);
  if (existing && existing.property(1)) return existing;
  if (typeof opengeoVectorAddCheckbox === 'function') return opengeoVectorAddCheckbox(fx, name, value);
  return null;
}

function opengeoRouteBuildDashExpr(val) {
  return 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (' + val + ' / Math.abs(s)) : ' + val + '; } catch(e) { value; }';
}

function opengeoRoutePatchStrokeDecorations(shapeLayer, comp, p) {
  if (!shapeLayer || !p) return;
  try {
    var contents = shapeLayer.property('ADBE Root Vectors Group') || shapeLayer.property('Contents') || shapeLayer.property(2);
    if (!contents) return;
    var stroke = null;
    for (var si = 1; si <= contents.numProperties; si++) {
      var item = contents.property(si);
      if (item && item.matchName === 'ADBE Vector Graphic - Stroke' && item.name !== 'Casing Stroke') {
        stroke = item;
        break;
      }
    }
    var sEng = ($._opengeo && $._opengeo.vector && $._opengeo.vector.styleEngine) ? $._opengeo.vector.styleEngine : null;
    var capCode = (p.strokeCap !== undefined && sEng && typeof sEng.resolveLineCapCode === 'function')
      ? sEng.resolveLineCapCode(p.strokeCap) : (p.strokeCap === 'butt' ? 1 : (p.strokeCap === 'square' || p.strokeCap === 'projecting' ? 3 : 2));
    var joinCode = (p.strokeJoin !== undefined && sEng && typeof sEng.resolveLineJoinCode === 'function')
      ? sEng.resolveLineJoinCode(p.strokeJoin) : (p.strokeJoin === 'miter' ? 1 : (p.strokeJoin === 'bevel' ? 3 : 2));

    if (stroke) {
      if (p.strokeCap !== undefined) {
        try { var cap = stroke.property('ADBE Vector Stroke Line Cap'); if (cap) cap.setValue(capCode); } catch (eCap) {}
      }
      if (p.strokeJoin !== undefined) {
        try {
          var join = stroke.property('ADBE Vector Stroke Line Join');
          if (join) join.setValue(joinCode);
          var ml = stroke.property('ADBE Vector Stroke Miter Limit');
          if (ml) ml.setValue(2.5);
        } catch (eJoin) {}
      }
      if (p.lineStyle !== undefined) {
        try {
          var dashes = stroke.property('ADBE Vector Stroke Dashes');
          if (dashes) {
            opengeoRouteClearVectorChildren(dashes);
            var ls = String(p.lineStyle || 'solid');
            if (ls === 'dashed' || ls === 'dotted') {
              var dashVal = ls === 'dotted' ? 2 : Math.max(2, Math.min(80, Number(p.dashLength) || 16));
              var gapVal = Math.max(2, Math.min(80, Number(p.dashGap) || 10));
              var dProp = dashes.addProperty('ADBE Vector Stroke Dash 1');
              var gProp = dashes.addProperty('ADBE Vector Stroke Gap 1');
              if (dProp) { dProp.setValue(dashVal); dProp.expression = opengeoRouteBuildDashExpr(dashVal); }
              if (gProp) { gProp.setValue(gapVal); gProp.expression = opengeoRouteBuildDashExpr(gapVal); }
            }
          }
        } catch (eDash) {}
      }
      if (p.taperEnabled !== undefined) {
        try {
          var taper = stroke.property('ADBE Vector Stroke Taper');
          if (taper) {
            var stLen = taper.property('ADBE Vector Taper Start Length') || taper.property(2);
            var endLen = taper.property('ADBE Vector Taper End Length') || taper.property(3);
            if (stLen) opengeoSetPropValueSafe(stLen, comp, p.taperEnabled === true ? 40 : 0);
            if (endLen) opengeoSetPropValueSafe(endLen, comp, p.taperEnabled === true ? 12 : 0);
          }
        } catch (eTap) {}
      }
    }

    if (p.casingEnabled !== undefined) {
      try {
        var casing = contents.property('Casing Stroke');
        if (p.casingEnabled === true && !casing) {
          casing = contents.addProperty('ADBE Vector Graphic - Stroke');
          if (casing) {
            casing.name = 'Casing Stroke';
            var cCol = casing.property('ADBE Vector Stroke Color') || casing.property(3);
            if (cCol) cCol.setValue([0.04, 0.06, 0.1, 1]);
            var cOp = casing.property('ADBE Vector Stroke Opacity') || casing.property(4);
            if (cOp) cOp.expression = 'try { effect("Show Stroke")(1).value == 1 ? Math.min(85, effect("Stroke Opacity")(1).value) : 0; } catch(e) { value; }';
            var cW = casing.property('ADBE Vector Stroke Width') || casing.property(5);
            if (cW) cW.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (effect("Stroke Width")(1).value * 1.9 + 2) / Math.abs(s) : 0; } catch(e) { value; }';
          }
        }
        if (casing) {
          casing.enabled = p.casingEnabled === true;
          if (p.strokeCap !== undefined) { try { var cCap = casing.property('ADBE Vector Stroke Line Cap'); if (cCap) cCap.setValue(capCode); } catch (eCc) {} }
          if (p.strokeJoin !== undefined) {
            try {
              var cJoin = casing.property('ADBE Vector Stroke Line Join');
              if (cJoin) cJoin.setValue(joinCode);
              var cMl = casing.property('ADBE Vector Stroke Miter Limit');
              if (cMl) cMl.setValue(2.5);
            } catch (eCj) {}
          }
        }
      } catch (eCas) {}
    }

    var fx = shapeLayer.property('ADBE Effect Parade');
    if (fx && p.gradientStroke !== undefined) {
      try {
        var ramp = fx.property('ADBE Ramp') || fx.property('Gradient Ramp');
        if (p.gradientStroke === true && !ramp) {
          ramp = fx.addProperty('ADBE Ramp');
          if (ramp) {
            var sRgb = (Object.prototype.toString.call(p.startDiscColor) === '[object Array]' && p.startDiscColor.length >= 3) ? p.startDiscColor : [0.06, 0.72, 0.5, 1];
            var eRgb = (Object.prototype.toString.call(p.endDiscColor) === '[object Array]' && p.endDiscColor.length >= 3) ? p.endDiscColor : [0.96, 0.62, 0.04, 1];
            if (ramp.property(2)) ramp.property(2).setValue([sRgb[0], sRgb[1], sRgb[2], 1]);
            if (ramp.property(4)) ramp.property(4).setValue([eRgb[0], eRgb[1], eRgb[2], 1]);
          }
        }
        if (ramp) ramp.enabled = p.gradientStroke === true;
      } catch (eRamp) {}
    }
    if (fx && p.glowEnabled !== undefined) {
      try {
        var glow = fx.property('ADBE Glo2') || fx.property('Glow');
        if (p.glowEnabled === true && !glow) {
          glow = fx.addProperty('ADBE Glo2');
          if (glow) {
            if (glow.property(2)) glow.property(2).setValue(55);
            if (glow.property(3)) glow.property(3).setValue(22);
            if (glow.property(4)) glow.property(4).setValue(0.85);
          }
        }
        if (glow) glow.enabled = p.glowEnabled === true;
      } catch (eGlow) {}
    }
  } catch (decErr) {}
}

function opengeoRouteClearPropertyKeys(prop) {
  if (!prop) return;
  try { prop.expression = ''; } catch (eEx) {}
  try {
    if (prop.numKeys && prop.numKeys > 0 && typeof prop.removeKey === 'function') {
      for (var k = prop.numKeys; k >= 1; k--) {
        try { prop.removeKey(k); } catch (eRk) {}
      }
    }
  } catch (eKeys) {}
}

function opengeoRoutePatchTimingInPlace(primaryShape, comp, p) {
  if (!primaryShape || !p) return;
  var hasTiming = (p.revealDuration !== undefined) || (p.animateReveal !== undefined) ||
    (p.easing !== undefined) || (p.trailMode !== undefined) || (p.cometLength !== undefined);
  if (!hasTiming) return;

  try {
    var fx = primaryShape.property('ADBE Effect Parade');
    var tIn = Math.max(0, Number(comp ? comp.time : 0) || 0);
    var tOutPrev = tIn + 2.5;
    var mProp = opengeoProp(primaryShape, 'ADBE Marker', 'Marker');
    if (mProp && mProp.numKeys > 0) {
      var outIdx = -1;
      for (var mk = 1; mk <= mProp.numKeys; mk++) {
        var mkV = mProp.keyValue(mk);
        var mkC = mkV && mkV.comment ? String(mkV.comment).toUpperCase() : '';
        if (mkC === 'IN') tIn = mProp.keyTime(mk);
        else if (mkC === 'OUT') { outIdx = mk; tOutPrev = mProp.keyTime(mk); }
      }
      if (typeof p.revealDuration === 'number' && isFinite(p.revealDuration) && p.revealDuration > 0 && typeof MarkerValue !== 'undefined') {
        var dur = Math.max(0.2, Math.min(60, p.revealDuration));
        if (outIdx > 0 && typeof mProp.removeKey === 'function') mProp.removeKey(outIdx);
        var newOut = new MarkerValue('OUT');
        newOut.duration = 0;
        try { newOut.label = 11; } catch (lE) {}
        mProp.setValueAtTime(tIn + dur, newOut);
        tOutPrev = tIn + dur;
      }
    }

    var shouldUpdateTrim = (p.animateRevealChanged === true) || (p.animateReveal !== undefined) ||
      (p.easing !== undefined) || (p.trailMode !== undefined) || (p.cometLength !== undefined);
    if (!shouldUpdateTrim || !fx) return;

    var useAnim = p.animateReveal !== false;
    var useCtrl = opengeoRouteEnsureCheckbox(fx, 'Use IN/OUT Markers', useAnim);
    if (useCtrl && useCtrl.property(1)) opengeoSetPropValueSafe(useCtrl.property(1), comp, useAnim ? 1 : 0);

    var tsFx = fx.property('Trim Start');
    var teFx = fx.property('Trim End');
    if (!tsFx || !teFx || !tsFx.property(1) || !teFx.property(1)) return;
    var tsProp = tsFx.property(1);
    var teProp = teFx.property(1);

    if (!useAnim) {
      opengeoRouteClearPropertyKeys(tsProp);
      opengeoRouteClearPropertyKeys(teProp);
      tsProp.setValue(0);
      teProp.setValue(100);
      return;
    }

    var easing = String(p.easing || 'easeInOut');
    var trailMode = String(p.trailMode || 'draw');
    var easeFn = easing === 'linear' ? 'linear' : (easing === 'easeOut' ? 'easeOut' : 'ease');
    var tailFrac = Math.max(0.1, Math.min(0.8, (Number(p.cometLength) || 28) / 100));

    if (trailMode === 'comet') {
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
      opengeoRouteClearPropertyKeys(tsProp);
      tsProp.setValue(0);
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
  } catch (timErr) {}
}

function opengeoRoutePatchHeadGraphicInPlace(headLayer, primaryShape, p) {
  if (!headLayer || !p) return;
  try {
    var style = String(p.headStyle || 'none');
    if (style === 'none') {
      headLayer.enabled = false;
      return;
    }
    headLayer.enabled = true;
    var contents = headLayer.property('ADBE Root Vectors Group') || headLayer.property('Contents') || headLayer.property(2);
    if (!contents) return;
    var grp = contents.property('Head Graphic') || contents.property(1);
    if (!grp) {
      grp = contents.addProperty('ADBE Vector Group');
      if (grp) grp.name = 'Head Graphic';
    }
    var gc = grp ? (grp.property('ADBE Vectors Group') || grp.property('Contents') || grp.property(2)) : null;
    if (!gc) return;
    opengeoRouteClearVectorChildren(gc);

    var sz = Math.max(8, Math.min(64, Number(p.headSize) || 22));
    var safePrimaryName = primaryShape ? opengeoVectorEscapeExpressionString(primaryShape.name) : '';
    var headColInit = ((Object.prototype.toString.call(p.actorColor) === '[object Array]') && p.actorColor.length >= 3)
      ? [p.actorColor[0], p.actorColor[1], p.actorColor[2], 1]
      : (((Object.prototype.toString.call(p.strokeColor) === '[object Array]') && p.strokeColor.length >= 3)
        ? [p.strokeColor[0], p.strokeColor[1], p.strokeColor[2], 1] : [1, 1, 1, 1]);
    var headRimInit = ((Object.prototype.toString.call(p.rimStrokeColor) === '[object Array]') && p.rimStrokeColor.length >= 3)
      ? [p.rimStrokeColor[0], p.rimStrokeColor[1], p.rimStrokeColor[2], 1]
      : [1, 1, 1, 1];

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
        hfCol.expression = 'try { effect("Head Color")(1).value; } catch(eH) { try { thisComp.layer("' + safePrimaryName + '").effect("Stroke Color")(1).value; } catch(e) { [1, 1, 1, 1]; } }';
      }
    }
    var hStr = gc.addProperty('ADBE Vector Graphic - Stroke');
    try {
      var hScProp = opengeoTransformProp(headLayer, 'ADBE Scale', 'Scale');
      if (hScProp) {
        hScProp.expression = 'var s = 100;\ntry { s = (effect("Head Size")(1).value / ' + sz + ') * 100; } catch(e) {}\n[s, s, s];';
      }
    } catch (eHsc) {}
    if (hStr) {
      var hsCol = hStr.property('ADBE Vector Stroke Color') || hStr.property(3);
      if (hsCol) hsCol.setValue(headRimInit);
      var hsW = hStr.property('ADBE Vector Stroke Width') || hStr.property(5);
      if (hsW) hsW.setValue(1.5);
    }
  } catch (headErr) {}
}

function opengeoRoutePatchDiscStyleInPlace(discLayer, p, role) {
  if (!discLayer || !p) return;
  try {
    var dContents = discLayer.property('ADBE Root Vectors Group') || discLayer.property('Contents') || discLayer.property(2);
    if (!dContents) return;
    opengeoRouteClearVectorChildren(dContents);

    var isStart = role === 'start';
    var discStyle = String((isStart ? p.startDiscStyle : p.endDiscStyle) || 'dot-ring');
    var discSize = Math.max(6, Math.min(64, Number(isStart ? p.startDiscSize : p.endDiscSize) || 18));
    var discRimInit = ((Object.prototype.toString.call(p.rimStrokeColor) === '[object Array]') && p.rimStrokeColor.length >= 3)
      ? [p.rimStrokeColor[0], p.rimStrokeColor[1], p.rimStrokeColor[2], 1]
      : [1, 1, 1, 1];

    if (discStyle === 'pulse' || discStyle === 'target') {
      var pGrp = dContents.addProperty('ADBE Vector Group');
      pGrp.name = discStyle === 'pulse' ? 'Pulse Ring' : 'Target Ring';
      var pC = pGrp.property('ADBE Vectors Group') || pGrp.property('Contents') || pGrp.property(2);
      var pEll = pC.addProperty('ADBE Vector Shape - Ellipse');
      if (pEll && pEll.property('ADBE Vector Ellipse Size')) {
        pEll.property('ADBE Vector Ellipse Size').expression =
          'try { var d = effect("Disc Size")(1).value; [d * 1.9, d * 1.9]; } catch(e) { [' + (discSize * 1.9) + ', ' + (discSize * 1.9) + ']; }';
      }
      var pStr = pC.addProperty('ADBE Vector Graphic - Stroke');
      if (pStr) {
        var pCol = pStr.property('ADBE Vector Stroke Color') || pStr.property(3);
        if (pCol) pCol.expression = 'try { effect("Disc Color")(1).value; } catch(e) { value; }';
        var pW = pStr.property('ADBE Vector Stroke Width') || pStr.property(5);
        if (pW) pW.setValue(2);
      }
      if (discStyle === 'pulse') {
        var pTr = pGrp.property('ADBE Vector Transform Group') || pGrp.property('Transform');
        if (pTr) {
          var pSc = pTr.property('ADBE Vector Scale') || pTr.property('Scale');
          var pOp = pTr.property('ADBE Vector Group Opacity') || pTr.property('Opacity');
          if (pSc) pSc.expression = 'var p = ((Math.max(0, time) * 0.75) % 1); var v = 60 + p * 180; [v, v];';
          if (pOp) pOp.expression = 'var p = ((Math.max(0, time) * 0.75) % 1); (1 - p) * 75;';
        }
      }
    }

    var coreGrp = dContents.addProperty('ADBE Vector Group');
    coreGrp.name = 'Core Disc';
    var coreC = coreGrp.property('ADBE Vectors Group') || coreGrp.property('Contents') || coreGrp.property(2);
    var cEll = coreC.addProperty('ADBE Vector Shape - Ellipse');
    if (cEll && cEll.property('ADBE Vector Ellipse Size')) {
      cEll.property('ADBE Vector Ellipse Size').expression =
        'try { var d = effect("Disc Size")(1).value; [d, d]; } catch(e) { [' + discSize + ', ' + discSize + ']; }';
    }
    var cStr = coreC.addProperty('ADBE Vector Graphic - Stroke');
    if (cStr) {
      var csCol = cStr.property('ADBE Vector Stroke Color') || cStr.property(3);
      if (csCol) {
        if (discStyle === 'ring') csCol.expression = 'try { effect("Disc Color")(1).value; } catch(e) { value; }';
        else csCol.setValue(discRimInit);
      }
      var csW = cStr.property('ADBE Vector Stroke Width') || cStr.property(5);
      if (csW) csW.setValue(discStyle === 'ring' ? 3.5 : 2.5);
    }
    var cFill = coreC.addProperty('ADBE Vector Graphic - Fill');
    if (cFill) {
      var cfCol = cFill.property('ADBE Vector Fill Color') || cFill.property(4);
      if (cfCol) {
        if (discStyle === 'ring') cfCol.setValue([0.05, 0.08, 0.12, 1]);
        else cfCol.expression = 'try { effect("Disc Color")(1).value; } catch(e) { value; }';
      }
    }
  } catch (discErr) {}
}

function opengeoRouteBuildEndpointPosExpr(mapLayerName, ptX, ptY) {
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
  return (
    resolveMapPreamble +
    'if (!map) { value; } else {\n' +
    '  try {\n' +
    '    var myTime = time;\n' +
    '    var latEff = map.effect("Latitude")(1);\n' +
    '    var lonEff = map.effect("Longitude")(1);\n' +
    '    var zoomEff = map.effect("Zoom")(1);\n' +
    opengeoBuildCameraFollowExpression({
      latVar: 'latEff', lonVar: 'lonEff', zoomVar: 'zoomEff', timeVar: 'myTime', ctrlVar: 'map', mapSizeValue: 262144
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
    '    [mapPos[0] + dx * s, mapPos[1] + (' + ptY + ' - camY) * s, mapZ - ' + ((typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.ROUTE_ENDPOINT_DISC) ? OPENGEO_Z_TIERS.ROUTE_ENDPOINT_DISC : 2.9) + '];\n' +
    '  } catch(e) { value; }\n' +
    '}'
  );
}

function opengeoRouteBuildLabelPosExpr(mapLayerName, safePrimaryName, ptX, ptY, offX, offY, role) {
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
  var roleFxPrefix = role === 'start' ? 'Start' : 'End';
  return (
    resolveMapPreamble +
    'if (!map) { value; } else {\n' +
    '  try {\n' +
    '    var myTime = time;\n' +
    '    var latEff = map.effect("Latitude")(1);\n' +
    '    var lonEff = map.effect("Longitude")(1);\n' +
    '    var zoomEff = map.effect("Zoom")(1);\n' +
    opengeoBuildCameraFollowExpression({
      latVar: 'latEff', lonVar: 'lonEff', zoomVar: 'zoomEff', timeVar: 'myTime', ctrlVar: 'map', mapSizeValue: 262144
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
    '    var lox = 0, loy = 0, nox = 0, noy = 0, autoOrient = 1, standUp = 0;\n' +
    '    var shp = null;\n' +
    '    try { shp = thisComp.layer("' + safePrimaryName + '"); } catch(eS) {}\n' +
    '    if (shp) {\n' +
    '      try { lox = shp.effect("Label Offset X")(1).value; } catch(eLX) {}\n' +
    '      try { loy = shp.effect("Label Offset Y")(1).value; } catch(eLY) {}\n' +
    '      try { nox = shp.effect("' + roleFxPrefix + ' Label Offset X")(1).value; } catch(eNX) {}\n' +
    '      try { noy = shp.effect("' + roleFxPrefix + ' Label Offset Y")(1).value; } catch(eNY) {}\n' +
    '      try { var _ao = shp.effect("Auto-Orient Label to Camera")(1); autoOrient = ((_ao && _ao.value !== undefined) ? _ao.value : _ao) == 1 ? 1 : 0; } catch(eAO) {}\n' +
    '      try { var _su = shp.effect("Stand Upright 90")(1); standUp = ((_su && _su.value !== undefined) ? _su.value : _su) == 1 ? 1 : 0; } catch(eSU) {}\n' +
    '    }\n' +
    '    var basePos = [mapPos[0] + dx * s + ' + offX + ' + lox + nox, mapPos[1] + (' + ptY + ' - camY) * s + ' + offY + ' + loy + noy, mapZ - ' + ((typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.LABEL_ROUTE_ENDPOINT) ? OPENGEO_Z_TIERS.LABEL_ROUTE_ENDPOINT : 7.5) + '];\n' +
    opengeoVectorBuildAntiSinkPositionSuffix('') + '\n' +
    '  } catch(e) { value; }\n' +
    '}'
  );
}

function opengeoRoutePatchGeometryInPlace(comp, primaryShape, refs, mapLayerName, p) {
  if (!primaryShape || !p || p.geometryChanged !== true) return;
  var chord = p.chord;
  var ring = (Object.prototype.toString.call(p.groundRing) === '[object Array]' && p.groundRing.length >= 2) ? p.groundRing : null;
  if (!ring && chord && (Object.prototype.toString.call(chord.baseRing) === '[object Array]') && chord.baseRing.length >= 2) {
    ring = chord.baseRing;
  }
  var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
  var pFx = primaryShape.property('ADBE Effect Parade');
  var shapeValProp = typeof opengeoRouteGetPathValueProp === 'function' ? opengeoRouteGetPathValueProp(primaryShape) : null;
  var shadowLayer = refs ? refs.shadow : null;
  var pathBuilder = ($._opengeo && $._opengeo.vector && $._opengeo.vector.pathBuilder) ? $._opengeo.vector.pathBuilder : null;

  try {
    if (String(p.arcMode || '') === 'arch3d' && chord && isFinite(Number(chord.length)) && Number(chord.length) > 0.001) {
      var L = Number(chord.length) / 32;
      var halfL = L * 0.5;
      var refZoom = Number(p.referenceZoom);
      if (!isFinite(refZoom)) refZoom = 4;
      var refScale8192 = 0.03125 * Math.pow(2, refZoom);
      var archHeight = Number(p.zArchElevation) || 180;
      var archLocalH = p.autoArchHeight === true
        ? Math.max(4, Math.min(16000, L * 0.28))
        : Math.max(2, Math.min(16000, archHeight / Math.max(0.0001, refScale8192)));
      var curvVal = (p.curvature !== undefined && isFinite(Number(p.curvature)))
        ? Math.max(0, Math.min(250, Number(p.curvature)))
        : 100;
      var initialH = archLocalH * (curvVal / 100);

      if (shapeValProp) {
        shapeValProp.expression = '';
        var segs = 64;
        var verts = [];
        var inT = [];
        var outT = [];
        for (var i = 0; i <= segs; i++) {
          var t = i / segs;
          verts.push([-halfL + L * t, -initialH * Math.sin(Math.PI * t)]);
          inT.push([0, 0]);
          outT.push([0, 0]);
        }
        var archShape = new Shape();
        archShape.vertices = verts;
        archShape.inTangents = inT;
        archShape.outTangents = outT;
        archShape.closed = false;
        shapeValProp.setValue(archShape);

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
      }

      if (pFx) {
        var cCtrl = opengeoRouteEnsureSlider(pFx, 'Curvature %', curvVal);
        if (cCtrl && cCtrl.property(1)) opengeoSetPropValueSafe(cCtrl.property(1), comp, curvVal);
        var tiltVal = Math.max(0, Math.min(90, Number(p.archTilt) || 68));
        var tCtrl = opengeoRouteEnsureSlider(pFx, 'Arch Tilt', tiltVal);
        if (tCtrl && tCtrl.property(1)) opengeoSetPropValueSafe(tCtrl.property(1), comp, tiltVal);
      }

      if (chord.midpoint && chord.midpoint.length >= 2) {
        var rawMidX = Number(chord.midpoint[0]) || 0;
        var midX = ((rawMidX % 262144) + 262144) % 262144;
        var midY = Number(chord.midpoint[1]) || 0;
        var angleDeg = Number(chord.angleDeg) || 0;
        var archTiltVal = Math.max(0, Math.min(90, Number(p.archTilt) || 68));
        try {
          var anchorProp3d = opengeoTransformProp(primaryShape, 'ADBE Anchor Point', 'Anchor Point');
          if (anchorProp3d) {
            anchorProp3d.expression = '';
            anchorProp3d.setValue([0, 0, 0]);
          }
        } catch (a3dErr) {}
        opengeoTransformProp(primaryShape, 'ADBE Position', 'Position').expression =
          resolveMapPreamble +
          'if (!map) { value; } else {\n' +
          '  try {\n' +
          '    var myTime = time;\n' +
          '    var latEff = map.effect("Latitude")(1);\n' +
          '    var lonEff = map.effect("Longitude")(1);\n' +
          '    var zoomEff = map.effect("Zoom")(1);\n' +
          opengeoBuildCameraFollowExpression({
            latVar: 'latEff', lonVar: 'lonEff', zoomVar: 'zoomEff', timeVar: 'myTime', ctrlVar: 'map', mapSizeValue: 262144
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
        try {
          var rotX3d = opengeoTransformProp(primaryShape, 'ADBE Rotate X', 'X Rotation');
          if (rotX3d) {
            rotX3d.setValue(archTiltVal);
            rotX3d.expression = 'try { effect("Arch Tilt")(1).value; } catch(e) { ' + archTiltVal + '; }';
          }
        } catch (rx3dErr) {}
      }

      if (shadowLayer && ring && pathBuilder && typeof pathBuilder.buildBezierShape === 'function') {
        var shProp3d = typeof opengeoRouteGetPathValueProp === 'function' ? opengeoRouteGetPathValueProp(shadowLayer) : null;
        if (shProp3d) {
          shProp3d.expression = '';
          var shShape = pathBuilder.buildBezierShape(ring, false, null);
          if (shShape) shProp3d.setValue(shShape);
        }
      }
    } else if (ring && chord && isFinite(Number(chord.length)) && Number(chord.length) > 0.001) {
      var baseRing = (Object.prototype.toString.call(chord.baseRing) === '[object Array]' && chord.baseRing.length >= 2) ? chord.baseRing : ring;
      var initCurv = String(p.arcMode || '') === 'line' ? 0 : (Number(p.curvature) || 0);
      try {
        var planarRouteZ = (typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.ROUTE_PLANAR) ? OPENGEO_Z_TIERS.ROUTE_PLANAR : 2.2;
        if (typeof opengeoVectorBindToMap === 'function') opengeoVectorBindToMap(primaryShape, mapLayerName, null, planarRouteZ);
        var oriPlanar = opengeoTransformProp(primaryShape, 'ADBE Orientation', 'Orientation');
        if (oriPlanar) { oriPlanar.expression = ''; oriPlanar.setValue([0, 0, 0]); }
        var rxPlanar = opengeoTransformProp(primaryShape, 'ADBE Rotate X', 'X Rotation');
        if (rxPlanar) { rxPlanar.expression = ''; rxPlanar.setValue(0); }
      } catch (plRigErr) {}
      if (pFx) {
        var pCurvCtrl = opengeoRouteEnsureSlider(pFx, 'Curvature %', initCurv);
        if (pCurvCtrl && pCurvCtrl.property(1)) opengeoSetPropValueSafe(pCurvCtrl.property(1), comp, initCurv);
      }
      if (shapeValProp && pathBuilder && typeof pathBuilder.buildBezierShape === 'function') {
        shapeValProp.expression = '';
        var planarShp = pathBuilder.buildBezierShape(baseRing, false, null);
        if (planarShp) shapeValProp.setValue(planarShp);
      }
      var steps = Math.min(32, baseRing.length - 1);
      var ptLiterals = [];
      for (var pi = 0; pi <= steps; pi++) {
        var idx = Math.round((pi / steps) * (baseRing.length - 1));
        var bpt = baseRing[idx];
        ptLiterals.push('[' + (Number(bpt[0]) / 32).toFixed(3) + ',' + (Number(bpt[1]) / 32).toFixed(3) + ']');
      }
      var maxOff8192 = (Number(chord.length) * 0.35) / 32;
      var offX = (Number(chord.nx) * maxOff8192).toFixed(4);
      var offY = (Number(chord.ny) * maxOff8192).toFixed(4);
      var buildPlanarExpr = function(readTarget) {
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
      if (shapeValProp) shapeValProp.expression = buildPlanarExpr('');
      if (shadowLayer) {
        var shProp2d = typeof opengeoRouteGetPathValueProp === 'function' ? opengeoRouteGetPathValueProp(shadowLayer) : null;
        if (shProp2d) shProp2d.expression = buildPlanarExpr('thisComp.layer("' + safePrimaryName + '").');
      }
    }

    if (p.routeNodes && refs) {
      var updateNodeCoords = function(node, discLayer, lblLayer, role) {
        if (!node || Object.prototype.toString.call(node.point) !== '[object Array]' || node.point.length < 2) return;
        var nx = Number(node.point[0]) || 0;
        var ny = Number(node.point[1]) || 0;
        if (discLayer) {
          opengeoTransformProp(discLayer, 'ADBE Position', 'Position').expression =
            opengeoRouteBuildEndpointPosExpr(mapLayerName, nx, ny);
        }
        if (lblLayer) {
          var baseOff = (Object.prototype.toString.call(node.labelBaseOffset) === '[object Array]' && node.labelBaseOffset.length >= 2)
            ? node.labelBaseOffset
            : ((Object.prototype.toString.call(node.labelOffset) === '[object Array]' && node.labelOffset.length >= 2) ? node.labelOffset : [0, -28]);
          opengeoTransformProp(lblLayer, 'ADBE Position', 'Position').expression =
            opengeoRouteBuildLabelPosExpr(mapLayerName, safePrimaryName, nx, ny, Number(baseOff[0]) || 0, Number(baseOff[1]) || 0, role);
        }
      };
      updateNodeCoords(p.routeNodes.start, refs.startDisc, refs.startLbl, 'start');
      updateNodeCoords(p.routeNodes.end, refs.endDisc, refs.endLbl, 'end');
    }
  } catch (geoErr) {}
}

function opengeoRoutePatchOptionalSubLayers(comp, mapLayerName, primaryShape, refs, prefix, p) {
  if (!comp || !primaryShape || !refs || !p) return;
  try {
    if (p.groundShadow !== undefined) {
      if (p.groundShadow === true && !refs.shadow && typeof opengeoRouteCreateGroundShadow === 'function') {
        var shRes = opengeoRouteCreateGroundShadow(comp, mapLayerName, primaryShape, p, prefix);
        if (shRes && shRes.layer) refs.shadow = shRes.layer;
      } else if (refs.shadow) {
        refs.shadow.enabled = p.groundShadow !== false;
      }
    }

    if (p.headStyle !== undefined) {
      if (p.headStyle && p.headStyle !== 'none' && !refs.head && refs.tracker && typeof opengeoRouteCreateHeadLayer === 'function') {
        opengeoRouteCreateHeadLayer(comp, primaryShape, refs.tracker, p, prefix);
      } else if (refs.head) {
        opengeoRoutePatchHeadGraphicInPlace(refs.head, primaryShape, p);
      }
    }

    if (p.showDistanceCounter !== undefined || p.distanceKm !== undefined || p.distanceUnit !== undefined) {
      if (p.showDistanceCounter === true && !refs.counter && refs.tracker && typeof opengeoRouteCreateDistanceCounter === 'function') {
        opengeoRouteCreateDistanceCounter(comp, mapLayerName, primaryShape, refs.tracker, p, prefix);
      } else if (refs.counter) {
        if (p.showDistanceCounter !== undefined) {
          refs.counter.enabled = p.showDistanceCounter === true;
          if (refs.counterBg) { try { refs.counterBg.enabled = p.showDistanceCounter === true; } catch (eCbgEn) {} }
        }
        if (p.distanceKm !== undefined || p.distanceUnit !== undefined) {
          var totalKm = Number(p.distanceKm) || 0;
          var isMi = String(p.distanceUnit || 'km') === 'mi';
          var totalVal = isMi ? (totalKm * 0.621371) : totalKm;
          var unitLabel = isMi ? ' mi' : ' km';
          var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
          var cSrc = opengeoProp(opengeoProp(refs.counter, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || refs.counter.property('Source Text');
          if (cSrc) {
            cSrc.expression =
              'var pct = 1;\n' +
              'try { pct = Math.max(0, Math.min(1, thisComp.layer("' + safePrimaryName + '").effect("Trim End")(1).value / 100)); } catch(e) {}\n' +
              'var v = Math.round(' + totalVal.toFixed(1) + ' * pct);\n' +
              'v.toString().replace(/\\B(?=(\\d{3})+(?!\\d))/g, ",") + "' + unitLabel + '";';
          }
        }
      }
    }

    if (refs.tracker && p.trackPathNull !== undefined) {
      try {
        refs.tracker.shy = (p.trackPathNull === true) ? false : (p.autoShy !== false);
      } catch (eTrShy) {}
    }
  } catch (optErr) {}
}

