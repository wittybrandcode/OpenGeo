// OpenGeo Ground Path Vehicle Graphic & Tracker Rig (ES3)
function opengeoPathBuildVehicleGraphic(gc, style, sz, safePrimaryName, vehicleColorRgb) {
  var s = sz * 0.5;
  var vehFillExpr = (safePrimaryName && typeof opengeoThemeFollowOnLayerExpr === 'function')
    ? opengeoThemeFollowOnLayerExpr('Theme Actor', 'Vehicle Color', 'thisComp.layer("' + safePrimaryName + '")')
    : 'try { effect("Vehicle Color")(1).value; } catch(e) { value; }';
  var vehRimExpr = (safePrimaryName && typeof opengeoThemeContrastRimExpr === 'function')
    ? opengeoThemeContrastRimExpr('(function(){ var c = [0.96,0.62,0.04,1]; try { c = effect("Vehicle Color")(1).value; } catch(e){} try { if (thisComp.layer("' + safePrimaryName + '").effect("Follow Theme Palette")(1).value == 1) c = thisComp.layer("OpenGeo Theme Controller").effect("Theme Actor")(1).value; } catch(eT){} return c; })()', 'thisComp.layer("' + safePrimaryName + '")')
    : 'try { var c = effect("Vehicle Color")(1).value; (0.299*c[0]+0.587*c[1]+0.114*c[2]) > 0.72 ? [0.06,0.07,0.09,1] : [1,1,1,1]; } catch(e) { [1,1,1,1]; }';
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
        if (fc) {
          fc.setValue(fillCol);
          try { fc.expression = vehFillExpr; } catch (vfExprErr) {}
        }
      }
    }
    if (strokeCol && strokeW > 0) {
      var st = gc.addProperty('ADBE Vector Graphic - Stroke');
      if (st) {
        var sc = st.property('ADBE Vector Stroke Color') || st.property(3);
        if (sc) {
          sc.setValue(strokeCol);
          try { sc.expression = vehRimExpr; } catch (vrExprErr) {}
        }
        var sw = st.property('ADBE Vector Stroke Width') || st.property(5);
        if (sw) sw.setValue(strokeW);
      }
    }
  };

  if (style === 'dot') {
    var ell = gc.addProperty('ADBE Vector Shape - Ellipse');
    if (ell && ell.property('ADBE Vector Ellipse Size')) ell.property('ADBE Vector Ellipse Size').setValue([sz * 0.72, sz * 0.72]);
    var df = gc.addProperty('ADBE Vector Graphic - Fill');
    if (df && (df.property('ADBE Vector Fill Color') || df.property(4))) {
      var dfc = df.property('ADBE Vector Fill Color') || df.property(4);
      dfc.setValue(vehicleColorRgb);
      try { dfc.expression = vehFillExpr; } catch (dfExprErr) {}
    }
    var ds = gc.addProperty('ADBE Vector Graphic - Stroke');
    if (ds) {
      var dsc = ds.property('ADBE Vector Stroke Color') || ds.property(3);
      if (dsc) {
        dsc.setValue([1, 1, 1, 1]);
        try { dsc.expression = vehRimExpr; } catch (drExprErr) {}
      }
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
    '      try { sm = Math.max(0, Math.min(100, (hasParent ? parent.effect("Turn Smoothing %")(1).value : effect("Turn Smoothing %")(1).value))); } catch(eSm) {}\n' +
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
    '      [wPos[0], wPos[1], (wPos.length > 2 ? wPos[2] : 0) - ' + ((typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.VEHICLE_TRACKER_DELTA) ? OPENGEO_Z_TIERS.VEHICLE_TRACKER_DELTA : 1.5) + '];\n' +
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
        var vSz = Math.max(10, Math.min(80, Number(payload.vehicleSize) || 26));
        var vehLocalZ = (oriMode === 'side-flip' || oriMode === 'upright') ? -(Math.round((vSz * 0.45 + 1) * 100) / 100) : -0.5;
        // CRITICAL: Reset ALL transforms AFTER setting veh.parent = tracker to clear AE auto-compensation!
        try { opengeoTransformProp(veh, 'ADBE Anchor Point', 'Anchor Point').setValue([0, 0, 0]); } catch (vaErr) {}
        try { opengeoTransformProp(veh, 'ADBE Position', 'Position').setValue([0, 0, vehLocalZ]); } catch (vpErr) {}
        try { opengeoTransformProp(veh, 'ADBE Scale', 'Scale').setValue([100, 100, 100]); } catch (vsErr) {}
        try { opengeoTransformProp(veh, 'ADBE Orientation', 'Orientation').setValue([0, 0, 0]); } catch (voErr) {}
        try { opengeoTransformProp(veh, 'ADBE Rotate X', 'X Rotation').setValue(0); } catch (vrxErr) {}
        try { opengeoTransformProp(veh, 'ADBE Rotate Y', 'Y Rotation').setValue(0); } catch (vryErr) {}
        try { opengeoTransformProp(veh, 'ADBE Rotate Z', 'Z Rotation').setValue(0); } catch (vrzErr) {}
        var vCol = ((Object.prototype.toString.call(payload.vehicleColor) === '[object Array]') && payload.vehicleColor.length >= 3)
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

// Checkpoint stop discs & callout plates live in host/modules/path/pathStopsHost.jsx

