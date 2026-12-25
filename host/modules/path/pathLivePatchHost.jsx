// ============================================================================
// OpenGeo ExtendScript Host: Ground Path Universal In-Place Live Patch Helpers
// Ring 2 (11-path-studio) - Strict ES3, Pure ASCII, Zero Layer Deletion
// ============================================================================

function opengeoPathClearVectorChildren(container) {
  if (!container) return;
  for (var i = container.numProperties; i >= 1; i--) {
    try {
      var child = container.property(i);
      if (child && typeof child.remove === 'function') child.remove();
    } catch (eRm) {}
  }
}

function opengeoPathClearPropertyKeys(prop) {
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

function opengeoPathBuildDashExpr(val) {
  return 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (' + val + ' / Math.abs(s)) : ' + val + '; } catch(e) { value; }';
}

function opengeoPathGetShapeValueProp(shapeLayer) {
  if (!shapeLayer) return null;
  var contents = shapeLayer.property('ADBE Root Vectors Group') || shapeLayer.property('Contents') || shapeLayer.property(2);
  if (!contents) return null;
  var grp = contents.property(1);
  var grpC = grp ? (grp.property('ADBE Vectors Group') || grp.property('Contents') || grp.property(2)) : null;
  var pathProp = grpC ? (grpC.property('ADBE Vector Shape - Group') || grpC.property('Path 1') || grpC.property(1)) : null;
  return pathProp ? (pathProp.property('ADBE Vector Shape') || pathProp.property('Path') || pathProp.property(2)) : null;
}

function opengeoPathPatchRoadStylingInPlace(primaryShape, comp, p) {
  if (!primaryShape || !p) return;
  try {
    var contents = primaryShape.property('ADBE Root Vectors Group') || primaryShape.property('Contents') || primaryShape.property(2);
    if (!contents) return;
    var stroke = null;
    for (var si = 1; si <= contents.numProperties; si++) {
      var item = contents.property(si);
      if (item && item.matchName === 'ADBE Vector Graphic - Stroke' && item.name !== 'Road Center Lane' && item.name !== 'Road Casing') {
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
            opengeoPathClearVectorChildren(dashes);
            var ls = String(p.lineStyle || 'solid');
            if (ls === 'dashed' || ls === 'dotted') {
              var dashVal = ls === 'dotted' ? 2 : 16;
              var gapVal = ls === 'dotted' ? 10 : 11;
              var dProp = dashes.addProperty('ADBE Vector Stroke Dash 1');
              var gProp = dashes.addProperty('ADBE Vector Stroke Gap 1');
              if (dProp) { dProp.setValue(dashVal); dProp.expression = opengeoPathBuildDashExpr(dashVal); }
              if (gProp) { gProp.setValue(gapVal); gProp.expression = opengeoPathBuildDashExpr(gapVal); }
            }
          }
        } catch (eDash) {}
      }
    }

    if (p.lineStyle !== undefined) {
      try {
        var wantDouble = String(p.lineStyle || '') === 'double-road';
        var lane = contents.property('Road Center Lane');
        if (wantDouble && !lane) {
          lane = contents.addProperty('ADBE Vector Graphic - Stroke');
          if (lane) {
            lane.name = 'Road Center Lane';
            try {
              var baseStr = contents.property('ADBE Vector Graphic - Stroke');
              if (baseStr && baseStr !== lane && typeof lane.moveTo === 'function') lane.moveTo(baseStr.propertyIndex);
            } catch (eMvL2) {}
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
                if (ld) ld.expression = opengeoPathBuildDashExpr(10);
                if (lg) lg.expression = opengeoPathBuildDashExpr(10);
              }
            } catch (lDashErr) {}
          }
        }
        if (lane) lane.enabled = wantDouble;
      } catch (eLane) {}
    }

    if (p.casingEnabled !== undefined || p.lineStyle !== undefined) {
      try {
        var wantCasing = p.casingEnabled === true || String(p.lineStyle || '') === 'double-road';
        var casing = contents.property('Road Casing');
        if (wantCasing && !casing) {
          casing = contents.addProperty('ADBE Vector Graphic - Stroke');
          if (casing) {
            casing.name = 'Road Casing';
            var cCol = casing.property('ADBE Vector Stroke Color') || casing.property(3);
            if (cCol) cCol.setValue([0.04, 0.06, 0.11, 1]);
            var cOp = casing.property('ADBE Vector Stroke Opacity') || casing.property(4);
            if (cOp) cOp.expression = 'try { effect("Show Stroke")(1).value == 1 ? Math.min(90, effect("Stroke Opacity")(1).value) : 0; } catch(e) { value; }';
            var cW = casing.property('ADBE Vector Stroke Width') || casing.property(5);
            if (cW) cW.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (effect("Stroke Width")(1).value * 1.75 + 2.5) / Math.abs(s) : 0; } catch(e) { value; }';
          }
        }
        if (casing) {
          casing.enabled = wantCasing;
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

    var fx = primaryShape.property('ADBE Effect Parade');
    if (fx && p.gradientStroke !== undefined) {
      try {
        var ramp = fx.property('ADBE Ramp') || fx.property('Gradient Ramp');
        if (p.gradientStroke === true && !ramp) {
          ramp = fx.addProperty('ADBE Ramp');
          if (ramp) {
            var rStops = (Object.prototype.toString.call(p.stops) === '[object Array]') ? p.stops : [];
            var sCol = (rStops.length > 0 && Object.prototype.toString.call(rStops[0].discColor) === '[object Array]') ? rStops[0].discColor : [0.06, 0.72, 0.5, 1];
            var lastS = rStops.length > 1 ? rStops[rStops.length - 1] : null;
            var eCol = (lastS && Object.prototype.toString.call(lastS.discColor) === '[object Array]') ? lastS.discColor : [0.96, 0.62, 0.04, 1];
            if (ramp.property(2)) ramp.property(2).setValue([sCol[0], sCol[1], sCol[2], 1]);
            if (ramp.property(4)) ramp.property(4).setValue([eCol[0], eCol[1], eCol[2], 1]);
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
            if (glow.property(3)) glow.property(3).setValue(20);
            if (glow.property(4)) glow.property(4).setValue(0.8);
          }
        }
        if (glow) glow.enabled = p.glowEnabled === true;
      } catch (eGlow) {}
    }
  } catch (styleErr) {}
}

function opengeoPathBuildStopPosExpr(mapLayerName, ptX, ptY) {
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
    '    [mapPos[0] + dx * s, mapPos[1] + (' + ptY + ' - camY) * s, mapZ - ' + ((typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.PATH_STOP_DISC) ? OPENGEO_Z_TIERS.PATH_STOP_DISC : 2.6) + '];\n' +
    '  } catch(e) { value; }\n' +
    '}'
  );
}

function opengeoPathBuildStopLabelPosExpr(mapLayerName, safePrimaryName, ptX, ptY, offX, offY) {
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
    '    var lox = 0, loy = 0, autoOrient = 1, standUp = 0;\n' +
    '    var shp = null;\n' +
    '    try { shp = thisComp.layer("' + safePrimaryName + '"); } catch(eS) {}\n' +
    '    if (shp) {\n' +
    '      try { lox = shp.effect("Label Offset X")(1).value; } catch(eLX) {}\n' +
    '      try { loy = shp.effect("Label Offset Y")(1).value; } catch(eLY) {}\n' +
    '      try { var _ao = shp.effect("Auto-Orient Label to Camera")(1); autoOrient = ((_ao && _ao.value !== undefined) ? _ao.value : _ao) == 1 ? 1 : 0; } catch(eAO) {}\n' +
    '      try { var _su = shp.effect("Stand Upright 90")(1); standUp = ((_su && _su.value !== undefined) ? _su.value : _su) == 1 ? 1 : 0; } catch(eSU) {}\n' +
    '    }\n' +
    '    var basePos = [mapPos[0] + dx * s + ' + offX + ' + lox, mapPos[1] + (' + ptY + ' - camY) * s + ' + offY + ' + loy, mapZ - ' + ((typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.LABEL_PATH_STOP) ? OPENGEO_Z_TIERS.LABEL_PATH_STOP : 6.5) + '];\n' +
    opengeoVectorBuildAntiSinkPositionSuffix('') + '\n' +
    '  } catch(e) { value; }\n' +
    '}'
  );
}

function opengeoPathPatchGeometryInPlace(comp, primaryShape, refs, mapLayerName, p) {
  if (!primaryShape || !p || p.geometryChanged !== true) return;
  try {
    var pathBuilder = ($._opengeo && $._opengeo.vector && $._opengeo.vector.pathBuilder) ? $._opengeo.vector.pathBuilder : null;
    if (Object.prototype.toString.call(p.ring) === '[object Array]' && p.ring.length >= 2 && pathBuilder && typeof pathBuilder.buildBezierShape === 'function') {
      var shapeVal = opengeoPathGetShapeValueProp(primaryShape);
      if (shapeVal) {
        shapeVal.expression = '';
        var nextShp = pathBuilder.buildBezierShape(p.ring, false, null);
        if (nextShp) shapeVal.setValue(nextShp);
      }
      if (refs && refs.guide) {
        var gVal = opengeoPathGetShapeValueProp(refs.guide);
        if (gVal) {
          gVal.expression = '';
          var nextGShp = pathBuilder.buildBezierShape(p.ring, false, null);
          if (nextGShp) gVal.setValue(nextGShp);
        }
      }
    }

    var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
    var stopList = (Object.prototype.toString.call(p.pathStops) === '[object Array]') ? p.pathStops : [];
    var stopLayers = (refs && refs.stopLayers) ? refs.stopLayers : {};
    var popEnabled = p.animateStops !== false && p.animateReveal !== false;
    for (var i = 0; i < stopList.length; i++) {
      var st = stopList[i];
      var sl = stopLayers[i];
      if (!st || !sl || Object.prototype.toString.call(st.point) !== '[object Array]' || st.point.length < 2) continue;
      var ptX = Number(st.point[0]) || 0;
      var ptY = Number(st.point[1]) || 0;
      var arrivePct = Math.max(0, Math.min(100, (Number(st.pct) || 0) * 100));
      var trigThreshold = st.role === 'start' ? 0.1 : Math.max(0.5, arrivePct - 0.8);
      if (sl.disc) {
        opengeoTransformProp(sl.disc, 'ADBE Position', 'Position').expression = opengeoPathBuildStopPosExpr(mapLayerName, ptX, ptY);
        opengeoTransformProp(sl.disc, 'ADBE Scale', 'Scale').expression = popEnabled
          ? 'var te = 100;\n' +
            'try { te = thisComp.layer("' + safePrimaryName + '").effect("Trim End")(1).value; } catch(e) {}\n' +
            'var p = easeOut(te, ' + trigThreshold.toFixed(2) + ', ' + Math.min(100, trigThreshold + 3.5).toFixed(2) + ', 0, 100);\n' +
            '[p, p, p];'
          : '[100, 100, 100];';
      }
      if (sl.label) {
        var off = (Object.prototype.toString.call(st.labelOffset) === '[object Array]' && st.labelOffset.length >= 2) ? st.labelOffset : [0, -28];
        opengeoTransformProp(sl.label, 'ADBE Position', 'Position').expression =
          opengeoPathBuildStopLabelPosExpr(mapLayerName, safePrimaryName, ptX, ptY, Number(off[0]) || 0, Number(off[1]) || 0);
        var slOpProp = opengeoTransformProp(sl.label, 'ADBE Opacity', 'Opacity');
        var curSlOpExpr = slOpProp ? String(slOpProp.expression || '') : '';
        if (slOpProp && curSlOpExpr.indexOf('Use Label IN/OUT Markers') === -1) {
          slOpProp.expression =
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
        }
      }
    }
  } catch (geoErr) {}
}

function opengeoPathPatchStopDiscStyleInPlace(discLayer, st, p) {
  if (!discLayer || !st) return;
  try {
    var dContents = discLayer.property('ADBE Root Vectors Group') || discLayer.property('Contents') || discLayer.property(2);
    if (!dContents) return;
    opengeoPathClearVectorChildren(dContents);

    var discSize = Math.max(6, Math.min(64, Number(st.discSize) || 16));
    var discStyle = String(st.discStyle || 'dot-ring');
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
        } catch (eDrot) {}
      }
    } else if (discStyle === 'location') {
      var pinPath = cC.addProperty('ADBE Vector Shape - Group');
      if (pinPath && pinPath.property('ADBE Vector Shape')) {
        var pr = Math.max(8, discSize * 0.56);
        var ph = pr * 2.55;
        var pShp = new Shape();
        pShp.vertices = [[0, 0], [-pr, -ph * 0.62], [0, -ph], [pr, -ph * 0.62]];
        pShp.inTangents = [[pr * 0.35, -ph * 0.22], [0, pr * 0.55], [-pr * 0.58, 0], [0, -pr * 0.55]];
        pShp.outTangents = [[-pr * 0.35, -ph * 0.22], [0, -pr * 0.55], [pr * 0.58, 0], [0, pr * 0.55]];
        pShp.closed = true;
        pinPath.property('ADBE Vector Shape').setValue(pShp);
      }
      try {
        var lTf = coreGrp.property('ADBE Vector Transform Group');
        if (lTf && lTf.property('ADBE Vector Scale')) {
          lTf.property('ADBE Vector Scale').expression = 'var s = ' + discSize + '; try { s = effect("Disc Size")(1).value; } catch(e) {} var k = (s / ' + discSize + ') * 100; [k, k];';
        }
      } catch (eLsc) {}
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
    var rimCol = (p && Object.prototype.toString.call(p.rimStrokeColor) === '[object Array]' && p.rimStrokeColor.length >= 3)
      ? [p.rimStrokeColor[0], p.rimStrokeColor[1], p.rimStrokeColor[2], 1] : [1, 1, 1, 1];
    var cStr = cC.addProperty('ADBE Vector Graphic - Stroke');
    if (cStr) {
      var csC = cStr.property('ADBE Vector Stroke Color') || cStr.property(3);
      if (csC) {
        if (discStyle === 'ring') csC.expression = 'try { effect("Disc Color")(1).value; } catch(e) { [1, 1, 1, 1]; }';
        else csC.setValue(rimCol);
      }
      var csW = cStr.property('ADBE Vector Stroke Width') || cStr.property(5);
      if (csW) csW.setValue(discStyle === 'ring' ? 3.5 : 2.5);
    }

    if (discStyle === 'location') {
      var holeGrp = dContents.addProperty('ADBE Vector Group');
      holeGrp.name = 'Pin Inner Dot';
      try { if (typeof holeGrp.moveTo === 'function') holeGrp.moveTo(1); } catch (eMvH2) {}
      var hC = holeGrp.property('ADBE Vectors Group') || holeGrp.property('Contents') || holeGrp.property(2);
      var hEll = hC.addProperty('ADBE Vector Shape - Ellipse');
      if (hEll && hEll.property('ADBE Vector Ellipse Size')) hEll.property('ADBE Vector Ellipse Size').expression = 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [s * 0.42, s * 0.42];';
      if (hEll && hEll.property('ADBE Vector Ellipse Position')) hEll.property('ADBE Vector Ellipse Position').expression = 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [0, -s * 0.90];';
      var hFill = hC.addProperty('ADBE Vector Graphic - Fill');
      if (hFill && (hFill.property('ADBE Vector Fill Color') || hFill.property(4))) (hFill.property('ADBE Vector Fill Color') || hFill.property(4)).setValue([1, 1, 1, 1]);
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
  } catch (sdErr) {}
}

function opengeoPathPatchVehicleInPlace(comp, primaryShape, trackerLayer, vehicleLayer, mapLayerName, p) {
  if (!primaryShape || !p) return;
  var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var smoothVal = Math.max(0, Math.min(100, p.turnSmoothing !== undefined ? Number(p.turnSmoothing) : 30));

  if (p.vehicleStyleChanged === true && vehicleLayer) {
    try {
      var vStyle = String(p.vehicleStyle || 'none');
      if (vStyle === 'none') {
        vehicleLayer.enabled = false;
      } else {
        vehicleLayer.enabled = true;
        var vContents = vehicleLayer.property('ADBE Root Vectors Group') || vehicleLayer.property('Contents') || vehicleLayer.property(2);
        var vGrp = vContents && (vContents.property('Vehicle Graphic') || vContents.property(1));
        if (!vGrp && vContents) {
          vGrp = vContents.addProperty('ADBE Vector Group');
          if (vGrp) vGrp.name = 'Vehicle Graphic';
        }
        var vGC = vGrp && (vGrp.property('ADBE Vectors Group') || vGrp.property('Contents') || vGrp.property(2));
        if (vGC && typeof opengeoPathBuildVehicleGraphic === 'function') {
          opengeoPathClearVectorChildren(vGC);
          var vSz = Math.max(10, Math.min(80, Number(p.vehicleSize) || 26));
          var vCol = (Object.prototype.toString.call(p.vehicleColor) === '[object Array]' && p.vehicleColor.length >= 3)
            ? [p.vehicleColor[0], p.vehicleColor[1], p.vehicleColor[2], 1] : [0.96, 0.62, 0.04, 1];
          opengeoPathBuildVehicleGraphic(vGC, vStyle, vSz, safePrimaryName, vCol);
          try {
            var vScProp = opengeoTransformProp(vehicleLayer, 'ADBE Scale', 'Scale');
            if (vScProp && vScProp.expression) {
              vScProp.expression = String(vScProp.expression).replace(/\/\s*[0-9.]+\s*\)\s*\*\s*100/, '/ ' + vSz + ') * 100');
            }
          } catch (eVscDenom) {}
        }
      }
    } catch (eVs) {}
  }

  if (p.orientationModeChanged === true && trackerLayer) {
    try {
      var oriMode = String(p.orientationMode || 'top-down');
      var oriCode = oriMode === 'side-flip' ? 1 : (oriMode === 'upright' ? 2 : 0);
      var trFx = trackerLayer.property('ADBE Effect Parade');
      if (trFx && trFx.property('Orientation Mode (0=Top 1=Flip 2=Up)')) {
        opengeoSetPropValueSafe(trFx.property('Orientation Mode (0=Top 1=Flip 2=Up)').property(1), comp, oriCode);
      }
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
        '      try { sm = Math.max(0, Math.min(100, (hasParent ? parent.effect("Turn Smoothing %")(1).value : effect("Turn Smoothing %")(1).value))); } catch(eSm) {}\n' +
        '      var halfWin = 0.004 + (sm / 100) * 0.025;\n' +
        '      var pA = Math.max(0, pct - halfWin);\n' +
        '      var pB = Math.min(1, pct + halfWin);\n' +
        '      if (pB - pA < 0.004) { if (pct < 0.5) { pA = 0; pB = Math.min(1, halfWin * 2); } else { pA = Math.max(0, 1 - halfWin * 2); pB = 1; } }\n' +
        '      var ptA = pth.path.pointOnPath(pA);\n' +
        '      var ptB = pth.path.pointOnPath(pB);\n' +
        '      var wA = shp.toWorld([ptA[0], ptA[1], 0]);\n' +
        '      var wB = shp.toWorld([ptB[0], ptB[1], 0]);\n' +
        '      v = [wB[0] - wA[0], wB[1] - wA[1], (wB.length > 2 ? wB[2] : 0) - (wA.length > 2 ? wA[2] : 0)];\n' +
        '    }\n' +
        '  }\n';
      if (oriMode === 'side-flip' || oriMode === 'upright') {
        opengeoTransformProp(trackerLayer, 'ADBE Orientation', 'Orientation').expression = opengeoVectorBuildLabelOrientationExpr(safePrimaryName, resolveMapPreamble);
        opengeoTransformProp(trackerLayer, 'ADBE Rotate X', 'X Rotation').expression = opengeoVectorBuildLabelRotXExpr(safePrimaryName, resolveMapPreamble);
      } else {
        opengeoTransformProp(trackerLayer, 'ADBE Orientation', 'Orientation').expression =
          'try {\n' + buildLookAheadTangent +
          '  if (!v || (v[0] * v[0] + v[1] * v[1]) < 0.0000001) { value; } else {\n' +
          '    var heading = Math.atan2(v[1], v[0]) * 57.29577951308232;\n' +
          '    [0, 0, ((heading % 360) + 360) % 360];\n' +
          '  }\n' +
          '} catch(oErr) { value; }';
        try { var rx = opengeoTransformProp(trackerLayer, 'ADBE Rotate X', 'X Rotation'); rx.expression = ''; rx.setValue(0); } catch (eRx) {}
      }
      if (vehicleLayer) {
        var vScCurProp = opengeoTransformProp(vehicleLayer, 'ADBE Scale', 'Scale');
        var vDenomMatch = vScCurProp && vScCurProp.expression ? /\/\s*([0-9.]+)\s*\)\s*\*\s*100/.exec(String(vScCurProp.expression)) : null;
        var vSz2 = (p.vehicleStyleChanged !== true && vDenomMatch && Number(vDenomMatch[1]) > 0)
          ? Number(vDenomMatch[1])
          : Math.max(10, Math.min(80, Number(p.vehicleSize) || 26));
        if (oriMode === 'side-flip') {
          opengeoTransformProp(vehicleLayer, 'ADBE Scale', 'Scale').expression =
            'var s = 100;\n' +
            'try { s = (effect("Vehicle Size")(1).value / ' + vSz2 + ') * 100; } catch(e) {}\n' +
            'var flip = 1;\n' +
            'try {\n' + buildLookAheadTangent + '  if (v && v[0] < -0.001) flip = -1;\n' +
            '} catch(eFl) {}\n' +
            '[s * flip, s, s];';
        } else {
          opengeoTransformProp(vehicleLayer, 'ADBE Scale', 'Scale').expression =
            'var s = 100;\n' +
            'try { s = (effect("Vehicle Size")(1).value / ' + vSz2 + ') * 100; } catch(e) {}\n' +
            '[s, s, s];';
        }
      }
    } catch (eOri) {}
  }
}

function opengeoPathPatchTimingInPlace(primaryShape, comp, p) {
  if (!primaryShape || !p || p.timingChanged !== true) return;
  try {
    var mProp = opengeoProp(primaryShape, 'ADBE Marker', 'Marker');
    var tIn = Math.max(0, Number(comp ? comp.time : 0) || 0);
    if (mProp && mProp.numKeys > 0) {
      for (var mk = 1; mk <= mProp.numKeys; mk++) {
        var mv = mProp.keyValue(mk);
        if (mv && mv.comment && String(mv.comment).toUpperCase() === 'IN') {
          tIn = mProp.keyTime(mk);
          break;
        }
      }
      for (var rm = mProp.numKeys; rm >= 1; rm--) {
        try { mProp.removeKey(rm); } catch (eRm) {}
      }
    }
    var fx = primaryShape.property('ADBE Effect Parade');
    if (fx) {
      var tsFx = fx.property('Trim Start');
      var teFx = fx.property('Trim End');
      if (tsFx && tsFx.property(1)) { opengeoPathClearPropertyKeys(tsFx.property(1)); tsFx.property(1).setValue(0); }
      if (teFx && teFx.property(1)) { opengeoPathClearPropertyKeys(teFx.property(1)); teFx.property(1).setValue(p.animateReveal === false ? 100 : 0); }
    }
    if (typeof opengeoPathSetupTimingAndMarkers === 'function') {
      opengeoPathSetupTimingAndMarkers(primaryShape, p, { time: tIn });
    }
  } catch (timErr) {}
}

function opengeoPathPatchOptionalSubLayers(comp, mapLayerName, primaryShape, refs, prefix, p) {
  if (!comp || !primaryShape || !refs || !p) return;
  try {
    if (p.guideLineEnabled !== undefined) {
      if (p.guideLineEnabled === true && !refs.guide && typeof opengeoPathCreateGuideLayer === 'function') {
        opengeoPathCreateGuideLayer(comp, mapLayerName, primaryShape, p, prefix);
      } else if (refs.guide) {
        refs.guide.enabled = p.guideLineEnabled === true;
      }
    }
    if (p.showDistanceCounter !== undefined || p.distanceKm !== undefined || p.distanceUnit !== undefined) {
      if (p.showDistanceCounter === true && !refs.counter && refs.tracker && typeof opengeoRouteCreateDistanceCounter === 'function') {
        opengeoRouteCreateDistanceCounter(comp, mapLayerName, primaryShape, refs.tracker, p, prefix);
      } else if (refs.counter) {
        if (p.showDistanceCounter !== undefined) {
          refs.counter.enabled = p.showDistanceCounter === true;
          if (refs.counterBg) { try { refs.counterBg.enabled = p.showDistanceCounter === true; } catch (ePCbgEn) {} }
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
      try { refs.tracker.shy = (p.trackPathNull === true) ? false : (p.autoShy !== false); } catch (eTr) {}
    }
  } catch (optErr) {}
}

