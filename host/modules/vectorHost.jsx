// ==========================================
// OpenGeo ExtendScript Host: Layered Vector Map Synthesis Engine
// ==========================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};
$._opengeo.vector = $._opengeo.vector || {};

function opengeoVectorEscapeExpressionString(value) {
  var str = String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '').replace(/\n/g, ' ');
  return str.replace(/[\u007f-\uffff]/g, function(c) {
    return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
  });
}

function opengeoVectorBuildSafeMapPreamble(safeMapLayerName) {
  return (
    'var map = null;\n' +
    'try {\n' +
    '  var candidate = thisComp.layer("' + safeMapLayerName + '");\n' +
    '  if (candidate && candidate.effect("Latitude") && candidate.effect("Longitude") && candidate.effect("Zoom")) { map = candidate; }\n' +
    '} catch(e) { /* map layer lookup fallback */ }\n' +
    'if (!map) {\n' +
    '  for (var i = 1; i <= thisComp.numLayers; i++) {\n' +
    '    try {\n' +
    '      var l = thisComp.layer(i);\n' +
    '      if (l && l.effect("Latitude") && l.effect("Longitude") && l.effect("Zoom")) { map = l; break; }\n' +
    '    } catch(err) { /* layer scan fallback */ }\n' +
    '  }\n' +
    '}\n'
  );
}

function opengeoVectorCommentMatchesPinId(cmt, cleanId) {
  if (!cleanId) return false;
  var text = String(cmt || '');
  if (text.indexOf('opengeo:pin_child:' + cleanId + ':') === 0 || text === 'opengeo:pin_child:' + cleanId) {
    return true;
  }
  if (text.indexOf('opengeo:pin:') === 0) {
    var parts = text.split(';');
    for (var i = 1; i < parts.length; i++) {
      if (parts[i] === 'id=' + cleanId) return true;
    }
  }
  return false;
}

function opengeoVectorBindToMap(layer, mapLayerName) {
  layer.threeDLayer = true;
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);

  opengeoTransformProp(layer, 'ADBE Position', 'Position').expression =
    resolveMapPreamble +
    'var ox = 0, oy = 0, oz = 0;\n' +
    'try { var pOff = effect("Position Offset")(1).value; ox = pOff[0]; oy = pOff[1]; } catch(e) {}\n' +
    'try { oz = effect("Altitude (Z Offset)")(1).value; } catch(e) {}\n' +
    'if (map && map.transform) { var p = map.transform.position; var pz = (p && p.length > 2) ? p[2] : 0; [p[0] + ox, p[1] + oy, pz - 1 - oz]; } else { [value[0] + ox, value[1] + oy, (value.length > 2 ? value[2] : 0) - oz]; }';

  opengeoTransformProp(layer, 'ADBE Anchor Point', 'Anchor Point').expression =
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
      mapSizeValue: 8192
    }) +
    '    [((worldPos[0] % mapSize) + mapSize) % mapSize, worldPos[1], 0];\n' +
    '  } catch(anchorErr) { value; }\n' +
    '}';

  opengeoTransformProp(layer, 'ADBE Scale', 'Scale').expression =
    resolveMapPreamble +
    'var sm = 1.0;\n' +
    'try { sm = effect("Scale Multiplier %")(1).value / 100; } catch(e) {}\n' +
    'if (!map) { [value[0] * sm, value[1] * sm, (value.length > 2 ? value[2] : 100) * sm]; } else {\n' +
    '  try {\n' +
    '    var zoom = Math.max(0, Math.min(' + maxZ + ', map.effect("Zoom")(1).value));\n' +
    '    var s = 3.125 * Math.pow(2, zoom) * sm;\n' +
    '    [s, s, s];\n' +
    '  } catch(scaleErr) { [value[0] * sm, value[1] * sm, (value.length > 2 ? value[2] : 100) * sm]; }\n' +
    '}';

  try {
    opengeoTransformProp(layer, 'ADBE Rotate Z', 'Z Rotation').expression =
      'var r = 0;\n' +
      'try { r = effect("Rotation Offset")(1).value; } catch(e) {}\n' +
      'value + r;';
  } catch (rotPropErr) {}
}

function opengeoVectorAddCheckbox(fx, name, value) {
  var control = fx.addProperty("ADBE Checkbox Control");
  control.name = name;
  control.property(1).setValue(value ? 1 : 0);
  return control;
}

function opengeoVectorAddSlider(fx, name, value) {
  var control = fx.addProperty("ADBE Slider Control");
  control.name = name;
  control.property(1).setValue(value);
  return control;
}

function opengeoVectorAddColor(fx, name, value) {
  var control = fx.addProperty("ADBE Color Control");
  control.name = name;
  control.property(1).setValue(value);
  return control;
}

function opengeoVectorFindEffect(layer, name) {
  try {
    var effects = layer && layer.property('ADBE Effect Parade');
    return effects ? effects.property(name) : null;
  } catch (error) { return null; }
}

function opengeoVectorReadEffectValue(layer, name, fallback) {
  try {
    var effect = opengeoVectorFindEffect(layer, name);
    return effect && effect.property(1) ? effect.property(1).value : fallback;
  } catch (error) { return fallback; }
}

function opengeoVectorNormalizeFeatureId(value) {
  var normalized = String(value || '').replace(/[^A-Za-z0-9._-]/g, '-');
  return normalized.substring(0, 160);
}

function opengeoVectorFeaturePrefix(featureId) {
  return 'opengeo:feature:' + opengeoVectorNormalizeFeatureId(featureId) + ':';
}

function opengeoVectorCreateController(outerComp, mapLayerName, payload, featureId, prefix, primaryShapeLayerName) {
  var featurePrefix = prefix || opengeoVectorFeaturePrefix(featureId);
  var controller = outerComp.layers.addNull();
  if (!controller) return null;
  controller.name = 'OG - ' + String(payload.displayName || payload.layerName || featureId) + ' - CTRL';
  controller.comment = featurePrefix + 'controller';
  controller.threeDLayer = true;
  try {
    opengeoTransformProp(controller, 'ADBE Anchor Point', 'Anchor Point').setValue([0, 0]);
  } catch (anchorErr) {
    /* anchor point fallback */
  }
  opengeoVectorApplyControllerPositionExpr(controller, mapLayerName, payload, featurePrefix, primaryShapeLayerName);
  try {
    var marker = new MarkerValue(String(payload.displayName || payload.layerName || featureId));
    marker.chapter = String(payload.sourceId || payload.sourceName || '');
    marker.cuePointName = featureId;
    if (payload.routeState && typeof payload.routeState === 'object') {
      try {
        marker.comment = 'opengeo:routeState:' + JSON.stringify(payload.routeState);
      } catch (rsErr) {}
    } else if (payload.pathState && typeof payload.pathState === 'object') {
      try {
        marker.comment = 'opengeo:pathState:' + JSON.stringify(payload.pathState);
      } catch (psErr) {}
    }
    opengeoProp(controller, 'ADBE Marker', 'Marker').setValueAtTime(0, marker);
  } catch (markerError) {
    /* marker creation fallback */
  }
  return controller;
}

function opengeoVectorApplyControllerPositionExpr(controller, mapLayerName, payload, featurePrefix, primaryShapeLayerName) {
  if (!controller) return;
  var anchor = payload.anchor || {};
  var point = anchor.point instanceof Array ? anchor.point : null;
  if (!(point && point.length >= 2)) return;

  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var safePrimaryShapeName = primaryShapeLayerName ? opengeoVectorEscapeExpressionString(primaryShapeLayerName) : '';
  var ptX = Number(point[0]) || 0;
  var ptY = Number(point[1]) || 0;
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var resolveShapeOffsets = safePrimaryShapeName
    ? '    var shp = null;\n' +
      '    try { shp = thisComp.layer("' + safePrimaryShapeName + '"); } catch(eShp) {}\n'
    : '    var shp = null;\n';
  var readShapeEffects =
    '    if (shp) {\n' +
    '      try { var pOff = shp.effect("Position Offset")(1); ox = pOff[0]; oy = pOff[1]; } catch(eOffP) {}\n' +
    '      try { oz = shp.effect("Altitude (Z Offset)")(1); } catch(eOffZ) {}\n' +
    '    }\n';

  opengeoTransformProp(controller, 'ADBE Position', 'Position').expression =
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
      mapSizeValue: 262144
    }) +
    '    var zoom = Math.max(0, Math.min(' + ((typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23) + ', currentZoom));\n' +
    '    var camX = ((worldPos[0] % mapSize) + mapSize) % mapSize;\n' +
    '    var camY = worldPos[1];\n' +
    '    var s = (Math.pow(2, zoom) * 256) / mapSize;\n' +
    '    var pt = [' + ptX + ', ' + ptY + '];\n' +
    '    var rawDx = pt[0] - camX;\n' +
    '    if (rawDx > mapSize / 2) pt = [pt[0] - mapSize, pt[1]];\n' +
    '    else if (rawDx < -mapSize / 2) pt = [pt[0] + mapSize, pt[1]];\n' +
    '    var mapPos = map.transform.position;\n' +
    '    var ox = 0, oy = 0, oz = 0;\n' +
    resolveShapeOffsets +
    readShapeEffects +
    '    var mapZ = (mapPos && mapPos.length > 2) ? mapPos[2] : 0;\n' +
    '    [mapPos[0] + (pt[0] - camX) * s + ox, mapPos[1] + (pt[1] - camY) * s + oy, mapZ - 1 - oz];\n' +
    '  } catch(posErr) { value; }\n' +
    '}';
}

function opengeoVectorCreateShapeLayer(outerComp, mapLayerName, payload, definition, comment) {
  var shapeLayer = outerComp.layers.addShape();
  if (!shapeLayer) return null;
  var baseShapeName = (payload.layerName || 'Vector Map') + ' - ' + (definition.title || definition.id || 'VECTOR');
  var uniqueShapeName = baseShapeName;
  var suffixIdx = 2;
  while (findLayerByName(outerComp, uniqueShapeName)) {
    uniqueShapeName = baseShapeName + ' (' + suffixIdx + ')';
    suffixIdx++;
  }
  shapeLayer.name = uniqueShapeName;
  shapeLayer.comment = comment;
  opengeoVectorBindToMap(shapeLayer, mapLayerName);

  var contents = shapeLayer.property("ADBE Root Vectors Group") || shapeLayer.property("Contents") || shapeLayer.property(2);
  if (!contents) return null;

  var features = definition.features || [];
  var totalPaths = 0;
  for (var i = 0; i < features.length; i++) {
    var feature = features[i] || {};
    var rings = feature.rings || [];
    var featName = feature.name || feature.iso2 || ("Feature " + (i + 1));
    var featGroup = contents.addProperty("ADBE Vector Group");
    if (!featGroup) continue;
    featGroup.name = featName;
    var groupContents = featGroup.property("ADBE Vectors Group") || featGroup.property("Contents") || featGroup.property(2);
    if (!groupContents) continue;

    for (var r = 0; r < rings.length; r++) {
      var ptArray = rings[r];
      if (!ptArray || ptArray.length < 2) continue;
      if ($._opengeo && $._opengeo.vector && $._opengeo.vector.pathBuilder) {
        if ($._opengeo.vector.pathBuilder.addPathToGroup(groupContents, ptArray, definition.isClosed !== false && feature.isClosed !== false)) {
          totalPaths++;
        }
      }
    }

    if (definition.perFeatureStyle === true) {
      var featClosed = definition.isClosed !== false && feature.isClosed !== false;
      if (featClosed) {
        var grpFill = groupContents.addProperty("ADBE Vector Graphic - Fill");
        if (grpFill) {
          var gfCol = grpFill.property("ADBE Vector Fill Color") || grpFill.property("Color") || grpFill.property(4);
          if (gfCol && feature.fillColor instanceof Array) gfCol.setValue(feature.fillColor);
          var gfOp = grpFill.property("ADBE Vector Fill Opacity") || grpFill.property("Opacity") || grpFill.property(5);
          if (gfOp) gfOp.expression = 'try { effect("Show Fill")(1).value == 1 ? effect("Fill Opacity")(1).value : 0; } catch(e) { value; }';
        }
      }
      var grpStroke = groupContents.addProperty("ADBE Vector Graphic - Stroke");
      if (grpStroke) {
        var gsCol = grpStroke.property("ADBE Vector Stroke Color") || grpStroke.property("Color") || grpStroke.property(3);
        if (gsCol) {
          if (!featClosed && feature.strokeColor instanceof Array) gsCol.setValue(feature.strokeColor);
          else gsCol.expression = 'try { effect("Stroke Color")(1).value; } catch(e) { value; }';
        }
        var gsOp = grpStroke.property("ADBE Vector Stroke Opacity") || grpStroke.property("Opacity") || grpStroke.property(4);
        if (gsOp) gsOp.expression = 'try { effect("Show Stroke")(1).value == 1 ? effect("Stroke Opacity")(1).value : 0; } catch(e) { value; }';
        var gsWidth = grpStroke.property("ADBE Vector Stroke Width") || grpStroke.property("Stroke Width") || grpStroke.property(5);
        if (gsWidth) gsWidth.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? effect("Stroke Width")(1).value / Math.abs(s) : 0; } catch(e) { value; }';
      }
    }
  }

  try {
    if ($._opengeo && $._opengeo.vector && $._opengeo.vector.styleEngine) {
      $._opengeo.vector.styleEngine.attachStyleControls(shapeLayer, payload, definition);
      $._opengeo.vector.styleEngine.bindStyleExpressions(shapeLayer, contents, definition.isClosed, definition.perFeatureStyle === true);
    }
  } catch (styleError) {
    hLog('Vector style controls warning: ' + styleError.toString());
  }

  return { layer: shapeLayer, paths: totalPaths };
}

function opengeoVectorBuildReadCameraBearingBlock(resolveMapPreamble) {
  return (
    '  var b = 0;\n' +
    '  var hasBearing = false;\n' +
    resolveMapPreamble +
    '  if (map) {\n' +
    '    try {\n' +
    '      var rb = map.effect("Resolved Bearing")(1);\n' +
    '      var rbVal = (rb && rb.value !== undefined) ? rb.value : rb;\n' +
    '      if (typeof rbVal === "number" && isFinite(rbVal)) { b = rbVal; hasBearing = true; }\n' +
    '    } catch(eRb) {}\n' +
    '  }\n' +
    '  if (!hasBearing) {\n' +
    '    try {\n' +
    '      var camB = thisComp.activeCamera;\n' +
    '      if (camB) {\n' +
    '        var cr = camB.toWorldVec([1, 0, 0]);\n' +
    '        b = Math.atan2(cr[1], cr[0]) * 57.29577951308232;\n' +
    '        hasBearing = true;\n' +
    '      }\n' +
    '    } catch(eCamB) {}\n' +
    '  }\n' +
    '  if (!hasBearing) {\n' +
    '    try {\n' +
    '      var orb = thisComp.layer("OpenGeo Camera Orbit");\n' +
    '      if (orb) { var oz = orb.transform.zRotation; b = (oz && oz.value !== undefined) ? oz.value : oz; hasBearing = true; }\n' +
    '    } catch(eOrb) {}\n' +
    '  }\n' +
    '  if (!hasBearing) {\n' +
    '    if (map) { try { var bEff = map.effect("Bearing")(1); b = (bEff && bEff.value !== undefined) ? bEff.value : bEff; } catch(eB) {} }\n' +
    '  }\n'
  );
}

function opengeoVectorBuildReadCameraPitchBlock(resolveMapPreamble) {
  return (
    '  var p = 0;\n' +
    '  var hasPitch = false;\n' +
    resolveMapPreamble +
    '  if (map) {\n' +
    '    try {\n' +
    '      var rp = map.effect("Resolved Pitch")(1);\n' +
    '      var rpVal = (rp && rp.value !== undefined) ? rp.value : rp;\n' +
    '      if (typeof rpVal === "number" && isFinite(rpVal)) { p = rpVal; hasPitch = true; }\n' +
    '    } catch(eRp) {}\n' +
    '  }\n' +
    '  if (!hasPitch) {\n' +
    '    try {\n' +
    '      var camP = thisComp.activeCamera;\n' +
    '      if (camP) {\n' +
    '        var cf = camP.toWorldVec([0, 0, 1]);\n' +
    '        var ch = Math.sqrt(cf[0] * cf[0] + cf[1] * cf[1]);\n' +
    '        if (cf[2] > 0.0001 || ch > 0.0001) {\n' +
    '          p = Math.atan2(ch, Math.max(0.0001, cf[2])) * 57.29577951308232;\n' +
    '          hasPitch = true;\n' +
    '        }\n' +
    '      }\n' +
    '    } catch(eCamP) {}\n' +
    '  }\n' +
    '  if (!hasPitch) {\n' +
    '    if (map) { try { var pEff = map.effect("Pitch")(1); p = (pEff && pEff.value !== undefined) ? pEff.value : pEff; } catch(eP) {} }\n' +
    '  }\n'
  );
}

function opengeoVectorBuildLabelAnchorExpr(safeShapeName, resolveMapPreamble) {
  return (
    'try {\n' +
    '  var r = sourceRectAtTime(0, false);\n' +
    '  var standUp = 0, autoOrient = 1;\n' +
    (safeShapeName
      ? '  var shp = null;\n' +
        '  try { shp = thisComp.layer("' + safeShapeName + '"); } catch(eShp) {}\n' +
        '  if (shp) {\n' +
        '    try { var _su = shp.effect("Stand Upright 90")(1); standUp = ((_su && _su.value !== undefined) ? _su.value : _su) == 1 ? 1 : 0; } catch(eSU) {}\n' +
        '    try { var _ao = shp.effect("Auto-Orient Label to Camera")(1); autoOrient = ((_ao && _ao.value !== undefined) ? _ao.value : _ao) == 1 ? 1 : 0; } catch(eAO) {}\n' +
        '  }\n'
      : '') +
    '  var yFrac = 0.5;\n' +
    '  if (standUp == 1) {\n' +
    '    yFrac = 1.0;\n' +
    '  } else if (autoOrient == 1) {\n' +
    opengeoVectorBuildReadCameraPitchBlock(resolveMapPreamble) +
    '    yFrac = 0.5 + 0.5 * Math.min(1, Math.max(0, p) / 10);\n' +
    '  }\n' +
    '  [r.left + r.width / 2, r.top + r.height * yFrac, 0];\n' +
    '} catch(e) { value; }'
  );
}

function opengeoVectorBuildAntiSinkPositionSuffix(resolveMapPreamble) {
  return (
    'var zClear = 2;\n' +
    'if (standUp == 1) {\n' +
    '  zClear = 4;\n' +
    '} else if (autoOrient == 1) {\n' +
    opengeoVectorBuildReadCameraPitchBlock(resolveMapPreamble) +
    '  var yFrac = 0.5 + 0.5 * Math.min(1, Math.max(0, p) / 10);\n' +
    '  var remFrac = Math.max(0, 1 - yFrac);\n' +
    '  var rH = 28;\n' +
    '  try { var sr = sourceRectAtTime(0, false); if (sr && sr.height > 0) rH = sr.height; } catch(eSr) {}\n' +
    '  var scY = 1;\n' +
    '  try { scY = Math.abs(transform.scale[1]) / 100; } catch(eSc) {}\n' +
    '  var radP = Math.max(0, Math.min(89, p)) * 0.017453292519943295;\n' +
    '  zClear = 4 + (rH * remFrac * scY * Math.sin(radP));\n' +
    '}\n' +
    '[basePos[0], basePos[1], basePos[2] - zClear];'
  );
}

function opengeoVectorBuildLabelOrientationExpr(safeShapeName, resolveMapPreamble) {
  return (
    'var shp = null;\n' +
    'try { shp = thisComp.layer("' + safeShapeName + '"); } catch(e) {}\n' +
    'var autoOrient = 1, standUp = 0;\n' +
    'if (shp) {\n' +
    '  try { var _ao = shp.effect("Auto-Orient Label to Camera")(1); autoOrient = ((_ao && _ao.value !== undefined) ? _ao.value : _ao) == 1 ? 1 : 0; } catch(eAo) {}\n' +
    '  try { var _su = shp.effect("Stand Upright 90")(1); standUp = ((_su && _su.value !== undefined) ? _su.value : _su) == 1 ? 1 : 0; } catch(eSu) {}\n' +
    '}\n' +
    'if (standUp == 1 || autoOrient == 1) {\n' +
    opengeoVectorBuildReadCameraBearingBlock(resolveMapPreamble) +
    '  [0, 0, ((b % 360) + 360) % 360];\n' +
    '} else { value; }'
  );
}

function opengeoVectorBuildLabelRotXExpr(safeShapeName, resolveMapPreamble) {
  return (
    'var shp = null;\n' +
    'try { shp = thisComp.layer("' + safeShapeName + '"); } catch(e) {}\n' +
    'var autoOrient = 1, standUp = 0;\n' +
    'if (shp) {\n' +
    '  try { var _ao = shp.effect("Auto-Orient Label to Camera")(1); autoOrient = ((_ao && _ao.value !== undefined) ? _ao.value : _ao) == 1 ? 1 : 0; } catch(eAo) {}\n' +
    '  try { var _su = shp.effect("Stand Upright 90")(1); standUp = ((_su && _su.value !== undefined) ? _su.value : _su) == 1 ? 1 : 0; } catch(eSu) {}\n' +
    '}\n' +
    'if (standUp == 1) {\n' +
    '  90;\n' +
    '} else if (autoOrient == 1) {\n' +
    opengeoVectorBuildReadCameraPitchBlock(resolveMapPreamble) +
    '  Math.max(0, Math.min(89, p));\n' +
    '} else { value; }'
  );
}

function opengeoVectorCreateLabelLayer(outerComp, mapLayerName, payload, label, index, comment, visibilityLayerName, controller, primaryShapeLayerName) {
  if (!label || !label.name || !label.point || label.point.length < 2) return null;
  var textLayer = outerComp.layers.addText(String(label.name));
  if (!textLayer) return null;
  textLayer.name = (payload.layerName || 'Vector Map') + ' - LABEL - ' + String(label.name);
  textLayer.comment = comment;
  textLayer.threeDLayer = true;
  try {
    var sourceText = textLayer.property("ADBE Text Properties").property("ADBE Text Document");
    var document = sourceText.value;
    document.fontSize = 22;
    var rawColor = (label && label.color) || payload.labelColor || [1.0, 1.0, 1.0];
    document.fillColor = (rawColor instanceof Array && rawColor.length >= 3)
      ? [Number(rawColor[0]) || 0, Number(rawColor[1]) || 0, Number(rawColor[2]) || 0]
      : [1.0, 1.0, 1.0];
    document.justification = ParagraphJustification.CENTER_JUSTIFY;
    sourceText.setValue(document);
  } catch (textStyleError) {
    /* text styling fallback */
  }

  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var mapSizeConst = 262144;
  var rawX = Number(label.point[0]) || 0;
  var x = ((rawX % mapSizeConst) + mapSizeConst) % mapSizeConst;
  var y = Number(label.point[1]) || 0;
  var safeShapeName = visibilityLayerName ? opengeoVectorEscapeExpressionString(visibilityLayerName) : '';

  // Anchor Point: center in 2D flat mode; bottom-center in 3D / Stand Upright 90 mode
  // so every tilted or standing letter rises strictly above the map plane (impossible to sink).
  try {
    opengeoTransformProp(textLayer, 'ADBE Anchor Point', 'Anchor Point').expression =
      opengeoVectorBuildLabelAnchorExpr(safeShapeName, resolveMapPreamble);
  } catch (anchorExprError) {
    /* anchor point expression fallback */
  }
  var resolveShapeBlock = safeShapeName
    ? '    var shp = null;\n' +
      '    try { shp = thisComp.layer("' + safeShapeName + '"); } catch(eShp) {}\n' +
      '    if (shp) {\n' +
      '      try { var pOff = shp.effect("Position Offset")(1); if (pOff && pOff.value !== undefined) pOff = pOff.value; pox = pOff[0]; poy = pOff[1]; } catch(ePO) {}\n' +
      '      try { var _oz = shp.effect("Altitude (Z Offset)")(1); oz = (_oz && _oz.value !== undefined) ? _oz.value : _oz; } catch(eOZ) {}\n' +
      '      try { var _lox = shp.effect("Label Offset X")(1); lox = (_lox && _lox.value !== undefined) ? _lox.value : _lox; } catch(eLOX) {}\n' +
      '      try { var _loy = shp.effect("Label Offset Y")(1); loy = (_loy && _loy.value !== undefined) ? _loy.value : _loy; } catch(eLOY) {}\n' +
      '      try { var _ao = shp.effect("Auto-Orient Label to Camera")(1); autoOrient = ((_ao && _ao.value !== undefined) ? _ao.value : _ao) == 1 ? 1 : 0; } catch(eAO) {}\n' +
      '      try { var _su = shp.effect("Stand Upright 90")(1); standUp = ((_su && _su.value !== undefined) ? _su.value : _su) == 1 ? 1 : 0; } catch(eSU) {}\n' +
      '    }\n'
    : '';

  var anchorPoint = payload && payload.anchor && payload.anchor.point && typeof payload.anchor.point.length === 'number' && payload.anchor.point.length >= 2
    ? payload.anchor.point
    : null;

  if (controller) {
    textLayer.parent = controller;
    opengeoTransformProp(textLayer, 'ADBE Position', 'Position').setValue([0, 0, -1]);
    var anchorX = anchorPoint ? (((Number(anchorPoint[0]) || 0) % mapSizeConst) + mapSizeConst) % mapSizeConst : x;
    var anchorY = anchorPoint ? (Number(anchorPoint[1]) || 0) : y;
    var relDx = x - anchorX;
    if (relDx > mapSizeConst / 2) relDx -= mapSizeConst;
    else if (relDx < -mapSizeConst / 2) relDx += mapSizeConst;
    var relDy = y - anchorY;
    var maxZConst = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
    var safePrimaryName = primaryShapeLayerName ? opengeoVectorEscapeExpressionString(primaryShapeLayerName) : '';
    var hasSeparateShape = !!(safeShapeName && safePrimaryName && safeShapeName !== safePrimaryName);
    var resolveCtrlShapeBlock = hasSeparateShape
      ? '    var ctrlShp = null;\n' +
        '    try { ctrlShp = thisComp.layer("' + safePrimaryName + '"); } catch(eCShp) {}\n' +
        '    if (ctrlShp) {\n' +
        '      try { var cOff = ctrlShp.effect("Position Offset")(1); if (cOff && cOff.value !== undefined) cOff = cOff.value; cox = cOff[0]; coy = cOff[1]; } catch(eCO) {}\n' +
        '      try { var _coz = ctrlShp.effect("Altitude (Z Offset)")(1); coz = (_coz && _coz.value !== undefined) ? _coz.value : _coz; } catch(eCOZ) {}\n' +
        '    }\n'
      : '';
    var positionExprBody = hasSeparateShape
      ? 'var basePos = [' + relDx + ' * s + (pox - cox) + lox, ' + relDy + ' * s + (poy - coy) + loy, -1 - (oz - coz)];\n'
      : 'var basePos = [' + relDx + ' * s + lox, ' + relDy + ' * s + loy, -1];\n';
    // Parented to controller while preserving each feature's exact geographic label.point
    // via live zoom-scaled relative vector (relDx, relDy) + per-shape Position/Altitude delta,
    // lifted along the exact 3D camera sightline so tilted text NEVER sinks into the map plane.
    opengeoTransformProp(textLayer, 'ADBE Position', 'Position').expression =
      resolveMapPreamble +
      'var lox = 0, loy = 0, pox = 0, poy = 0, oz = 0, cox = 0, coy = 0, coz = 0, autoOrient = 1, standUp = 0;\n' +
      resolveShapeBlock +
      resolveCtrlShapeBlock +
      'var s = 0;\n' +
      'if (map) {\n' +
      '  var hasScale = false;\n' +
      '  try {\n' +
      '    var rSc = map.effect("Resolved World Scale")(1);\n' +
      '    var rScVal = (rSc && rSc.value !== undefined) ? rSc.value : rSc;\n' +
      '    if (typeof rScVal === "number" && isFinite(rScVal) && rScVal > 0) { s = rScVal; hasScale = true; }\n' +
      '  } catch(rScErr) {}\n' +
      '  if (!hasScale) {\n' +
      '    try {\n' +
      '      var zVal = Math.max(0, Math.min(' + maxZConst + ', map.effect("Zoom")(1).valueAtTime(time)));\n' +
      '      s = (Math.pow(2, zVal) * 256) / 262144;\n' +
      '    } catch(zErr) {}\n' +
      '  }\n' +
      '}\n' +
      positionExprBody +
      opengeoVectorBuildAntiSinkPositionSuffix('');
  } else {
    opengeoTransformProp(textLayer, 'ADBE Position', 'Position').expression =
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
        mapSizeValue: 262144
      }) +
      '    var zoom = Math.max(0, Math.min(' + ((typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23) + ', currentZoom));\n' +
      '    var camX = ((worldPos[0] % mapSize) + mapSize) % mapSize;\n' +
      '    var camY = worldPos[1];\n' +
      '    var s = (Math.pow(2, zoom) * 256) / mapSize;\n' +
      '    var pt = [' + x + ', ' + y + '];\n' +
      '    var rawDx = pt[0] - camX;\n' +
      '    if (rawDx > mapSize / 2) pt = [pt[0] - mapSize, pt[1]];\n' +
      '    else if (rawDx < -mapSize / 2) pt = [pt[0] + mapSize, pt[1]];\n' +
      '    var mapPos = map.transform.position;\n' +
      '    var mapZ = (mapPos && mapPos.length > 2) ? mapPos[2] : 0;\n' +
      '    var pox = 0, poy = 0, oz = 0, lox = 0, loy = 0, autoOrient = 1, standUp = 0;\n' +
      resolveShapeBlock +
      '    var basePos = [mapPos[0] + (pt[0] - camX) * s + pox + lox, mapPos[1] + (pt[1] - camY) * s + poy + loy, mapZ - 2 - oz];\n' +
      opengeoVectorBuildAntiSinkPositionSuffix('') +
      '  } catch(posErr) { value; }\n' +
      '}';
  }

  opengeoTransformProp(textLayer, 'ADBE Scale', 'Scale').setValue([100, 100, 100]);

  if (visibilityLayerName) {
    opengeoTransformProp(textLayer, 'ADBE Orientation', 'Orientation').expression =
      opengeoVectorBuildLabelOrientationExpr(safeShapeName, resolveMapPreamble);

    opengeoTransformProp(textLayer, 'ADBE Rotate X', 'X Rotation').expression =
      opengeoVectorBuildLabelRotXExpr(safeShapeName, resolveMapPreamble);

    opengeoTransformProp(textLayer, 'ADBE Scale', 'Scale').expression =
      'var shp = null;\n' +
      'try { shp = thisComp.layer("' + safeShapeName + '"); } catch(e) {}\n' +
      'var baseSize = null;\n' +
      'if (shp) { try { var _bs = shp.effect("Label Size")(1); baseSize = (_bs && _bs.value !== undefined) ? _bs.value : _bs; } catch(eSz) {} }\n' +
      'if (baseSize === null) { value; } else {\n' +
      '  var scaleWithZoom = false;\n' +
      '  try { var _swz = shp.effect("Scale with Zoom")(1); scaleWithZoom = ((_swz && _swz.value !== undefined) ? _swz.value : _swz) == 1; } catch(eSwz) {}\n' +
      '  if (!scaleWithZoom) {\n' +
      '    [baseSize, baseSize, baseSize];\n' +
      '  } else {\n' +
      '    var refZoom = 10, minS = 0.25, maxS = 4;\n' +
      '    try { var _rz = shp.effect("Reference Zoom")(1); refZoom = (_rz && _rz.value !== undefined) ? _rz.value : _rz; } catch(eRz) {}\n' +
      '    try { var _mn = shp.effect("Min Zoom Scale")(1); minS = ((_mn && _mn.value !== undefined) ? _mn.value : _mn) / 100; } catch(eMn) {}\n' +
      '    try { var _mx = shp.effect("Max Zoom Scale")(1); maxS = ((_mx && _mx.value !== undefined) ? _mx.value : _mx) / 100; } catch(eMx) {}\n' +
      resolveMapPreamble +
      '    var curZoom = refZoom;\n' +
      '    if (map) { try { curZoom = map.effect("Zoom")(1).value; } catch(eZ) {} }\n' +
      '    var factor = Math.max(minS, Math.min(maxS, Math.pow(2, curZoom - refZoom)));\n' +
      '    var finalS = baseSize * factor;\n' +
      '    [finalS, finalS, finalS];\n' +
      '  }\n' +
      '}';

    opengeoTransformProp(textLayer, 'ADBE Opacity', 'Opacity').expression =
      'var shp = null;\n' +
      'try { shp = thisComp.layer("' + safeShapeName + '"); } catch(e) {}\n' +
      'if (!shp) { value; } else {\n' +
      '  var hasVis = false, vis = true, showLbl = true;\n' +
      '  try { vis = shp.effect("Visible")(1).value == 1; hasVis = true; } catch(eV) {}\n' +
      '  try { showLbl = shp.effect("Show Label")(1).value == 1; } catch(eSL) {}\n' +
      '  hasVis ? ((vis && showLbl) ? 100 : 0) : value;\n' +
      '}';
  }
  return textLayer;
}

var OPENGEO_VECTOR_LIMITS = {
  fileBytes: 25 * 1024 * 1024,
  layers: 20,
  features: 500,
  points: 100000,
  labels: 500,
  stringLength: 512,
  depth: 12
};

function opengeoVectorValidationError(code, message) {
  return { ok: false, code: code, message: message };
}

function opengeoVectorValidateTree(value, depth) {
  if (depth > OPENGEO_VECTOR_LIMITS.depth) return opengeoVectorValidationError('VECTOR_DEPTH_LIMIT', 'payload nesting exceeds ' + OPENGEO_VECTOR_LIMITS.depth + ' levels');
  if (typeof value === 'string' && value.length > OPENGEO_VECTOR_LIMITS.stringLength) return opengeoVectorValidationError('VECTOR_STRING_LIMIT', 'payload text exceeds ' + OPENGEO_VECTOR_LIMITS.stringLength + ' characters');
  if (typeof value === 'number' && !isFinite(value)) return opengeoVectorValidationError('VECTOR_NUMBER_INVALID', 'payload contains a non-finite number');
  if (!value || typeof value !== 'object') return { ok: true };
  var key;
  if (value instanceof Array) {
    for (var arrayIndex = 0; arrayIndex < value.length; arrayIndex++) {
      var itemResult = opengeoVectorValidateTree(value[arrayIndex], depth + 1);
      if (!itemResult.ok) return itemResult;
    }
  } else {
    for (key in value) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
      if (String(key).length > OPENGEO_VECTOR_LIMITS.stringLength) return opengeoVectorValidationError('VECTOR_STRING_LIMIT', 'payload property name is too long');
      var propertyResult = opengeoVectorValidateTree(value[key], depth + 1);
      if (!propertyResult.ok) return propertyResult;
    }
  }
  return { ok: true };
}

function opengeoVectorValidatePayload(payload) {
  if (!payload || typeof payload !== 'object') return opengeoVectorValidationError('VECTOR_PAYLOAD_INVALID', 'vector payload must be an object');
  var treeResult = opengeoVectorValidateTree(payload, 0);
  if (!treeResult.ok) return treeResult;

  var definitions;
  if (payload.layers !== undefined) {
    if (!(payload.layers instanceof Array)) return opengeoVectorValidationError('VECTOR_LAYERS_INVALID', 'layers must be an array');
    if (payload.layers.length > OPENGEO_VECTOR_LIMITS.layers) return opengeoVectorValidationError('VECTOR_LAYER_LIMIT', 'payload exceeds ' + OPENGEO_VECTOR_LIMITS.layers + ' vector layers');
    definitions = payload.layers;
  } else {
    if (!(payload.features instanceof Array)) return opengeoVectorValidationError('VECTOR_FEATURES_INVALID', 'features must be an array');
    definitions = [{ id: 'legacy', title: 'VECTOR', isClosed: true, features: payload.features, fillOpacity: payload.fillOpacity, strokeOpacity: 100 }];
  }
  if (!definitions.length) return opengeoVectorValidationError('VECTOR_LAYERS_EMPTY', 'payload has no vector layers');

  var featureCount = 0;
  var pointCount = 0;
  for (var layerIndex = 0; layerIndex < definitions.length; layerIndex++) {
    var definition = definitions[layerIndex];
    if (!definition || !(definition.features instanceof Array)) return opengeoVectorValidationError('VECTOR_FEATURES_INVALID', 'every vector layer requires a features array');
    featureCount += definition.features.length;
    if (featureCount > OPENGEO_VECTOR_LIMITS.features) return opengeoVectorValidationError('VECTOR_FEATURE_LIMIT', 'payload exceeds ' + OPENGEO_VECTOR_LIMITS.features + ' features');
    for (var featureIndex = 0; featureIndex < definition.features.length; featureIndex++) {
      var feature = definition.features[featureIndex];
      if (!feature || !(feature.rings instanceof Array) || !feature.rings.length) return opengeoVectorValidationError('VECTOR_RINGS_INVALID', 'every vector feature requires at least one ring');
      for (var ringIndex = 0; ringIndex < feature.rings.length; ringIndex++) {
        var ring = feature.rings[ringIndex];
        if (!(ring instanceof Array) || ring.length < 2) return opengeoVectorValidationError('VECTOR_RING_TOO_SHORT', 'every vector ring requires at least two points');
        pointCount += ring.length;
        if (pointCount > OPENGEO_VECTOR_LIMITS.points) return opengeoVectorValidationError('VECTOR_POINT_LIMIT', 'payload exceeds ' + OPENGEO_VECTOR_LIMITS.points + ' points');
        for (var pointIndex = 0; pointIndex < ring.length; pointIndex++) {
          var point = ring[pointIndex];
          if (!(point instanceof Array) || point.length < 2 || typeof point[0] !== 'number' || typeof point[1] !== 'number' || !isFinite(point[0]) || !isFinite(point[1])) {
            return opengeoVectorValidationError('VECTOR_POINT_INVALID', 'every vector point requires two finite numbers');
          }
        }
      }
    }
  }

  var labels = payload.labels === undefined ? [] : payload.labels;
  if (!(labels instanceof Array) || labels.length > OPENGEO_VECTOR_LIMITS.labels) return opengeoVectorValidationError('VECTOR_LABEL_LIMIT', 'payload labels are invalid or exceed ' + OPENGEO_VECTOR_LIMITS.labels);
  for (var labelIndex = 0; labelIndex < labels.length; labelIndex++) {
    var label = labels[labelIndex];
    if (!label || typeof label.name !== 'string' || !(label.point instanceof Array) || label.point.length < 2 ||
        typeof label.point[0] !== 'number' || typeof label.point[1] !== 'number' || !isFinite(label.point[0]) || !isFinite(label.point[1])) {
      return opengeoVectorValidationError('VECTOR_LABEL_INVALID', 'every vector label requires a name and two finite point values');
    }
  }
  return { ok: true, definitions: definitions, labels: labels, featureCount: featureCount, pointCount: pointCount };
}

function opengeoVectorReadPayload(filePath) {
  var file = new File(filePath);
  if (!opengeoIsManagedPayloadFile(file)) return opengeoVectorValidationError('VECTOR_FILE_PATH', 'payload file is outside OpenGeo managed temporary storage');
  if (!file.exists) return opengeoVectorValidationError('VECTOR_FILE_MISSING', 'temp file was not found');
  if (file.length > OPENGEO_VECTOR_LIMITS.fileBytes) return opengeoVectorValidationError('VECTOR_FILE_LIMIT', 'vector payload exceeds the 25 MB limit');
  file.encoding = 'UTF-8';
  if (!file.open('r')) return opengeoVectorValidationError('VECTOR_FILE_READ', 'vector payload could not be opened');
  var raw = '';
  try {
    raw = file.read();
  } catch (readError) {
    return opengeoVectorValidationError('VECTOR_FILE_READ', 'vector payload could not be read');
  } finally {
    try { file.close(); } catch (closeErr) {}
  }
  var payload = null;
  try { payload = JSON.parse(raw); } catch (parseError) {
    return opengeoVectorValidationError('VECTOR_PARSE_ERROR', 'vector payload contains invalid JSON');
  }
  var validation = opengeoVectorValidatePayload(payload);
  if (!validation.ok) return validation;
  validation.payload = payload;
  return validation;
}

function opengeoImportVectorMapFromFile(compId, filePath, layerName, featureSignature) {
  // All untrusted file parsing and resource validation happens before an Undo
  // group is opened or any composition/layer is mutated.
  var prepared = opengeoVectorReadPayload(filePath);
  if (!prepared.ok) return 'error: [' + prepared.code + '] ' + prepared.message;
  if (layerName && String(layerName).length > OPENGEO_VECTOR_LIMITS.stringLength) return 'error: [VECTOR_STRING_LIMIT] layer name is too long';
  if (featureSignature && String(featureSignature).length > OPENGEO_VECTOR_LIMITS.stringLength) return 'error: [VECTOR_STRING_LIMIT] feature signature is too long';

  var payload = prepared.payload;
  payload.layerName = layerName || payload.layerName || 'Vector Map';
  payload.featureSignature = featureSignature || payload.featureSignature || payload.layerName;
  payload.featureId = opengeoVectorNormalizeFeatureId(payload.featureId || payload.featureSignature);
  if (!payload.featureId) return 'error: [VECTOR_FEATURE_ID_INVALID] vector feature identity is invalid';

  return withUndoGroup('OpenGeo: Synthesize Vector Map', function() {
    try {

      var outerComp = ensureComp(compId);
      if (!outerComp) return 'error: target map composition was not found.';
      var mapLayer = findLayerByComment(outerComp, 'opengeo:controller');
      if (!mapLayer || !mapLayer.source) return 'error: OpenGeo map controller layer not found in the target composition.';
      var mapLayerName = mapLayer.name;
      var vectorComment = 'opengeo:vector:' + payload.featureSignature;
      var featurePrefix = opengeoVectorFeaturePrefix(payload.featureId);

      var replacedLayers = 0;
      for (var previousIndex = outerComp.numLayers; previousIndex >= 1; previousIndex--) {
        var priorLayer = outerComp.layer(previousIndex);
        if (priorLayer && priorLayer.comment && (priorLayer.comment.indexOf(featurePrefix) === 0 || priorLayer.comment === vectorComment || priorLayer.comment.indexOf(vectorComment + ':') === 0)) {
          priorLayer.remove();
          replacedLayers++;
        }
      }

      var definitions = prepared.definitions;
      var controller = opengeoVectorCreateController(outerComp, mapLayerName, payload, payload.featureId, featurePrefix);
      var totalPaths = 0;
      var createdLayers = 0;
      var featureCount = 0;
      var visibilityLayerName = null;
      var shapeLayers = [];
      for (var layerIndex = 0; layerIndex < definitions.length; layerIndex++) {
        var definition = definitions[layerIndex];
        if (!definition || !definition.features || !definition.features.length) continue;
        featureCount += definition.features.length;
        var result = opengeoVectorCreateShapeLayer(outerComp, mapLayerName, payload, definition, featurePrefix + 'shape:' + (definition.id || layerIndex));
        if (result) {
          if (result.layer) {
            if (!visibilityLayerName) visibilityLayerName = result.layer.name;
            shapeLayers.push({
              name: result.layer.name,
              id: String(definition.id || ''),
              featName: definition.features[0] && definition.features[0].name ? String(definition.features[0].name).toLowerCase() : ''
            });
          }
          totalPaths += result.paths;
          createdLayers++;
        }
      }
      if (visibilityLayerName) {
        opengeoVectorApplyControllerPositionExpr(controller, mapLayerName, payload, featurePrefix, visibilityLayerName);
      }

      // Ground Paths & Vehicles (pathHost.jsx) OR Route Arcs (vectorHost.jsx)
      if (payload.dataset === 'ground-path' && typeof opengeoPathSetupRig === 'function') {
        try {
          var pathPrimaryShape = visibilityLayerName ? outerComp.layer(visibilityLayerName) : null;
          if (pathPrimaryShape) {
            createdLayers += opengeoPathSetupRig(outerComp, mapLayerName, pathPrimaryShape, payload, featurePrefix);
          }
        } catch (pathFxErr) { /* path rig setup fallback */ }
      } else if (payload.dataset === 'geodesic-route' || payload.animateReveal === true || Number(payload.zArchElevation) > 0 || payload.trackPathNull === true || payload.routeNodes) {
        try {
          var primaryShape = visibilityLayerName ? outerComp.layer(visibilityLayerName) : null;
          if (primaryShape) {
            createdLayers += opengeoRouteSetupRig(outerComp, mapLayerName, primaryShape, payload, featurePrefix);
          }
        } catch (routeFxErr) { /* route animation setup fallback */ }
      }

      var labels = prepared.labels;
      for (var labelIndex = 0; labelIndex < labels.length; labelIndex++) {
        var lblObj = labels[labelIndex];
        if (lblObj && (lblObj.handledByRouteRig === true || lblObj.handledByPathRig === true)) continue;
        var matchedShapeName = visibilityLayerName;
        var lblTargetName = lblObj && lblObj.name ? String(lblObj.name).toLowerCase() : '';
        for (var sl = 0; sl < shapeLayers.length; sl++) {
          if ((lblObj && lblObj.layerId && shapeLayers[sl].id === String(lblObj.layerId)) ||
              (lblTargetName && shapeLayers[sl].featName === lblTargetName)) {
            matchedShapeName = shapeLayers[sl].name;
            break;
          }
        }
        if (matchedShapeName === visibilityLayerName && shapeLayers.length === labels.length && shapeLayers[labelIndex]) {
          matchedShapeName = shapeLayers[labelIndex].name;
        }
        if (opengeoVectorCreateLabelLayer(outerComp, mapLayerName, payload, lblObj, labelIndex, featurePrefix + 'label:' + labelIndex, matchedShapeName, controller, visibilityLayerName)) createdLayers++;
      }

      hLog('Vector Map Engine: generated ' + totalPaths + ' paths across ' + featureCount + ' features and ' + createdLayers + ' AE layers.');
      return JSON.stringify({
        status: 'success',
        compId: outerComp.id.toString(),
        featureId: payload.featureId,
        controllerId: controller ? controller.index : null,
        features: featureCount,
        paths: totalPaths,
        layers: createdLayers,
        replaced: replacedLayers
      });
    } catch (error) {
      hError('importVectorMapFromFile: ' + error.toString());
      return 'error: ' + error.toString();
    }
  });
}

function opengeoVectorEnsureShapeControl(layer, name, kind, value, overwriteExisting) {
  var effects = layer.property('ADBE Effect Parade');
  if (!effects) return null;
  var effect = effects.property(name);
  var existed = !!effect;
  if (!effect) {
    if (kind === 'checkbox') effect = opengeoVectorAddCheckbox(effects, name, value === 1 || value === true);
    else if (kind === 'color') effect = opengeoVectorAddColor(effects, name, value);
    else if (kind === 'point') {
      try {
        effect = effects.addProperty("ADBE Point Control");
        if (effect) effect.name = name;
      } catch (pErr) {}
    } else if (kind === 'angle') {
      try {
        effect = effects.addProperty("ADBE Angle Control");
        if (effect) effect.name = name;
      } catch (aErr) {}
    } else effect = opengeoVectorAddSlider(effects, name, value);
  }
  try {
    var valueProperty = effect.property(1);
    if (valueProperty.expression) valueProperty.expression = '';
    if (!existed || overwriteExisting === true) {
      valueProperty.setValue(value);
    }
  } catch (setError) {
    /* control value assignment fallback */
  }
  return effect;
}

function opengeoVectorOrderShapeControls(layer) {
  var order = [
    'Visible', 'Position Offset', 'Altitude (Z Offset)', 'Scale Multiplier %', 'Rotation Offset',
    'Anchor Latitude', 'Anchor Longitude',
    'Show Fill', 'Fill Color', 'Fill Opacity',
    'Show Stroke', 'Stroke Color', 'Stroke Width', 'Stroke Opacity',
    'Trim Start', 'Trim End', 'Trim Offset',
    'Show Label', 'Auto-Orient Label to Camera', 'Stand Upright 90', 'Label Size', 'Label Offset X', 'Label Offset Y',
    'Scale with Zoom', 'Reference Zoom', 'Min Zoom Scale', 'Max Zoom Scale'
  ];
  var effects = layer.property('ADBE Effect Parade');
  if (!effects) return;
  for (var index = order.length - 1; index >= 0; index--) {
    try {
      var effect = effects.property(order[index]);
      if (effect && typeof effect.moveTo === 'function') effect.moveTo(1);
    } catch (moveError) {
      /* effect reorder fallback */
    }
  }
}

function opengeoVectorCollectFeatureLayers(comp) {
  var prefix = 'opengeo:feature:';
  var groups = {};
  for (var index = 1; index <= comp.numLayers; index++) {
    var layer = comp.layer(index);
    var comment = String(layer && layer.comment || '');
    if (comment.indexOf(prefix) !== 0) continue;
    var rest = comment.substring(prefix.length);
    var separator = rest.indexOf(':');
    if (separator < 1) continue;
    var id = rest.substring(0, separator);
    var role = rest.substring(separator + 1);
    if (!groups[id]) groups[id] = { id: id, controller: null, shapes: [], labels: [] };
    if (role === 'controller') groups[id].controller = layer;
    else if (role.indexOf('shape:') === 0) groups[id].shapes.push(layer);
    else if (role.indexOf('label:') === 0) groups[id].labels.push(layer);
  }
  return groups;
}

function opengeoVectorFeatureNeedsControlNormalization(group) {
  if (!group || !group.shapes.length) return false;
  try {
    var controllerEffects = group.controller && group.controller.property('ADBE Effect Parade');
    if (controllerEffects && controllerEffects.numProperties > 0) return true;
  } catch (controllerError) {
    /* controller effect detection fallback */
  }
  for (var shapeIndex = 0; shapeIndex < group.shapes.length; shapeIndex++) {
    var shape = group.shapes[shapeIndex];
    if (!opengeoVectorFindEffect(shape, 'Visible')) return true;
    var names = ['Fill Color', 'Fill Opacity', 'Stroke Color', 'Stroke Width'];
    for (var nameIndex = 0; nameIndex < names.length; nameIndex++) {
      try {
        var effect = opengeoVectorFindEffect(shape, names[nameIndex]);
        var expression = effect && effect.property(1) ? String(effect.property(1).expression || '') : '';
        if (expression.indexOf('thisComp.layer') !== -1) return true;
      } catch (expressionError) {
        /* expression detection fallback */
      }
    }
  }
  return false;
}

function opengeoNormalizeVectorFeatureControls(compId) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var groups = opengeoVectorCollectFeatureLayers(comp);
  var pending = [];
  var key;
  for (key in groups) {
    if (groups.hasOwnProperty(key) && opengeoVectorFeatureNeedsControlNormalization(groups[key])) pending.push(groups[key]);
  }
  if (!pending.length) return JSON.stringify({ normalized: 0, controlsVersion: 2 });

  return withUndoGroup('OpenGeo: Consolidate Vector Controls', function() {
    var normalized = 0;
    for (var groupIndex = 0; groupIndex < pending.length; groupIndex++) {
      var group = pending[groupIndex];
      var controller = group.controller;
      if (controller) {
        try { controller.threeDLayer = true; } catch (ctrl3dErr) { /* controller 3d setting fallback */ }
      }
      var firstShape = group.shapes[0];
      var visible = Number(opengeoVectorReadEffectValue(controller, 'Visible', opengeoVectorReadEffectValue(firstShape, 'Visible', 1))) === 0 ? 0 : 1;
      var anchorLatitude = Number(opengeoVectorReadEffectValue(controller, 'Anchor Latitude', opengeoVectorReadEffectValue(firstShape, 'Anchor Latitude', 0))) || 0;
      var anchorLongitude = Number(opengeoVectorReadEffectValue(controller, 'Anchor Longitude', opengeoVectorReadEffectValue(firstShape, 'Anchor Longitude', 0))) || 0;
      var strokeColor = opengeoVectorReadEffectValue(controller, 'Stroke Color', opengeoVectorReadEffectValue(firstShape, 'Stroke Color', [1.0, 1.0, 1.0, 1.0]));
      var rawStrokeWidth = Number(opengeoVectorReadEffectValue(controller, 'Stroke Width', opengeoVectorReadEffectValue(firstShape, 'Stroke Width', 3)));
      var strokeWidth = (isNaN(rawStrokeWidth) || rawStrokeWidth < 0) ? 3 : rawStrokeWidth;
      var fillColor = opengeoVectorReadEffectValue(controller, 'Fill Color', opengeoVectorReadEffectValue(firstShape, 'Fill Color', [16 / 255, 185 / 255, 129 / 255, 1.0]));
      var rawFillOpacity = Number(opengeoVectorReadEffectValue(controller, 'Fill Opacity', opengeoVectorReadEffectValue(firstShape, 'Fill Opacity', 75)));
      var fillOpacity = (isNaN(rawFillOpacity) || rawFillOpacity < 0) ? 75 : rawFillOpacity;

      for (var shapeIndex = 0; shapeIndex < group.shapes.length; shapeIndex++) {
        var shape = group.shapes[shapeIndex];
        try { shape.threeDLayer = true; } catch (s3dErr) { /* shape 3d setting fallback */ }
        opengeoVectorEnsureShapeControl(shape, 'Visible', 'checkbox', visible);
        opengeoVectorEnsureShapeControl(shape, 'Position Offset', 'point', [0, 0]);
        opengeoVectorEnsureShapeControl(shape, 'Altitude (Z Offset)', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Scale Multiplier %', 'slider', 100);
        opengeoVectorEnsureShapeControl(shape, 'Rotation Offset', 'angle', 0);
        opengeoVectorEnsureShapeControl(shape, 'Anchor Latitude', 'slider', anchorLatitude);
        opengeoVectorEnsureShapeControl(shape, 'Anchor Longitude', 'slider', anchorLongitude);
        opengeoVectorEnsureShapeControl(shape, 'Show Fill', 'checkbox', fillOpacity > 0 ? 1 : 0);
        opengeoVectorEnsureShapeControl(shape, 'Fill Color', 'color', fillColor);
        opengeoVectorEnsureShapeControl(shape, 'Fill Opacity', 'slider', fillOpacity);
        opengeoVectorEnsureShapeControl(shape, 'Show Stroke', 'checkbox', 1);
        opengeoVectorEnsureShapeControl(shape, 'Stroke Color', 'color', strokeColor);
        opengeoVectorEnsureShapeControl(shape, 'Stroke Width', 'slider', strokeWidth);
        opengeoVectorEnsureShapeControl(shape, 'Stroke Opacity', 'slider', 100);
        opengeoVectorEnsureShapeControl(shape, 'Trim Start', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Trim End', 'slider', 100);
        opengeoVectorEnsureShapeControl(shape, 'Trim Offset', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Show Label', 'checkbox', 1);
        opengeoVectorEnsureShapeControl(shape, 'Auto-Orient Label to Camera', 'checkbox', 1);
        opengeoVectorEnsureShapeControl(shape, 'Stand Upright 90', 'checkbox', 0);
        opengeoVectorEnsureShapeControl(shape, 'Label Size', 'slider', 100);
        opengeoVectorEnsureShapeControl(shape, 'Label Offset X', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Label Offset Y', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Scale with Zoom', 'checkbox', 0);
        opengeoVectorEnsureShapeControl(shape, 'Reference Zoom', 'slider', 6);
        opengeoVectorEnsureShapeControl(shape, 'Min Zoom Scale', 'slider', 25);
        opengeoVectorEnsureShapeControl(shape, 'Max Zoom Scale', 'slider', 400);
        try { opengeoTransformProp(shape, 'ADBE Opacity', 'Opacity').expression = 'try { effect("Visible")(1).value == 1 ? 100 : 0; } catch(e) { value; }'; } catch (opacityError) { /* opacity expression fallback */ }
        shape.enabled = true;
        opengeoVectorOrderShapeControls(shape);
      }

      var safeShapeName = opengeoVectorEscapeExpressionString(firstShape.name);
      var mapCtrlLayer = findLayerByComment(comp, 'opengeo:controller');
      var normMapPreamble = opengeoVectorBuildSafeMapPreamble(opengeoVectorEscapeExpressionString(mapCtrlLayer ? mapCtrlLayer.name : 'Map'));
      for (var labelIndex = 0; labelIndex < group.labels.length; labelIndex++) {
        try {
          var lblLayer = group.labels[labelIndex];
          lblLayer.threeDLayer = true;
          var boundShapeName = safeShapeName;
          var lblOp = opengeoTransformProp(group.labels[labelIndex], 'ADBE Opacity', 'Opacity');
          var curOpExpr = lblOp && lblOp.expression ? String(lblOp.expression) : '';
          var boundMatch = curOpExpr.match(/thisComp\.layer\("([^"]+)"\)/);
          if (boundMatch && boundMatch[1]) {
            boundShapeName = boundMatch[1];
          }
          if (lblOp && curOpExpr.indexOf('Show Label') === -1) {
            opengeoTransformProp(group.labels[labelIndex], 'ADBE Opacity', 'Opacity').expression =
              'var shp = null;\n' +
              'try { shp = thisComp.layer("' + boundShapeName + '"); } catch(e) {}\n' +
              'if (!shp) { value; } else {\n' +
              '  var hasVis = false, vis = true, showLbl = true;\n' +
              '  try { var _v = shp.effect("Visible")(1); vis = ((_v && _v.value !== undefined) ? _v.value : _v) == 1; hasVis = true; } catch(eV) {}\n' +
              '  try { var _sl = shp.effect("Show Label")(1); showLbl = ((_sl && _sl.value !== undefined) ? _sl.value : _sl) == 1; } catch(eSL) {}\n' +
              '  hasVis ? ((vis && showLbl) ? 100 : 0) : value;\n' +
              '}';
          }
          // Upgrade Anchor Point, Orientation, X Rotation, and Position to bottom-anchored 3D + Stand Upright 90
          var lblAnchor = opengeoTransformProp(lblLayer, 'ADBE Anchor Point', 'Anchor Point');
          var curAnchorExpr = lblAnchor && lblAnchor.expression ? String(lblAnchor.expression) : '';
          if (lblAnchor && (!curAnchorExpr || curAnchorExpr.indexOf('Stand Upright 90') === -1)) {
            lblAnchor.expression = opengeoVectorBuildLabelAnchorExpr(boundShapeName, normMapPreamble);
          }
          var lblOri = opengeoTransformProp(lblLayer, 'ADBE Orientation', 'Orientation');
          var lblRotX = opengeoTransformProp(lblLayer, 'ADBE Rotate X', 'X Rotation');
          var curOriExpr = lblOri && lblOri.expression ? String(lblOri.expression) : '';
          var curRotXExpr = lblRotX && lblRotX.expression ? String(lblRotX.expression) : '';
          if (lblOri && (!curOriExpr || curOriExpr.indexOf('Stand Upright 90') === -1 || curOriExpr.indexOf('toWorldVec') === -1)) {
            lblOri.expression = opengeoVectorBuildLabelOrientationExpr(boundShapeName, normMapPreamble);
          }
          if (lblRotX && (!curRotXExpr || curRotXExpr.indexOf('Stand Upright 90') === -1 || curRotXExpr.indexOf('toWorldVec') === -1 || curRotXExpr.indexOf('-90;') !== -1 || curRotXExpr.indexOf('-Math.max') !== -1)) {
            lblRotX.expression = opengeoVectorBuildLabelRotXExpr(boundShapeName, normMapPreamble);
          }
          var lblPos = opengeoTransformProp(lblLayer, 'ADBE Position', 'Position');
          var curPosExpr = lblPos && lblPos.expression ? String(lblPos.expression) : '';
          if (lblPos && curPosExpr && curPosExpr.indexOf('zClear') === -1) {
            // Safely inject anti-sink suffix without truncating enclosing try/catch/else blocks
            var isNonControllerExpr = curPosExpr.indexOf('catch(posErr)') !== -1;
            var basePosIdx = curPosExpr.indexOf('var basePos = ');
            if (basePosIdx !== -1 && !isNonControllerExpr) {
              var endLineIdx = curPosExpr.indexOf('\n', basePosIdx);
              if (endLineIdx !== -1) {
                var headWithBase = curPosExpr.substring(0, endLineIdx + 1);
                lblPos.expression =
                  headWithBase +
                  'var autoOrient = 1, standUp = 0;\n' +
                  'try { var aoShp = thisComp.layer("' + boundShapeName + '"); if (aoShp) { autoOrient = aoShp.effect("Auto-Orient Label to Camera")(1).value == 1 ? 1 : 0; standUp = aoShp.effect("Stand Upright 90")(1).value == 1 ? 1 : 0; } } catch(eAO) {}\n' +
                  opengeoVectorBuildAntiSinkPositionSuffix('');
              }
            } else if (basePosIdx !== -1 && isNonControllerExpr) {
              var catchIdx = curPosExpr.indexOf('  } catch(posErr)');
              var baseEndIdx = curPosExpr.indexOf('\n', basePosIdx);
              if (catchIdx !== -1 && baseEndIdx !== -1 && baseEndIdx < catchIdx) {
                lblPos.expression =
                  curPosExpr.substring(0, baseEndIdx + 1) +
                  '    var autoOrient = 1, standUp = 0;\n' +
                  '    try { var aoShp = thisComp.layer("' + boundShapeName + '"); if (aoShp) { autoOrient = aoShp.effect("Auto-Orient Label to Camera")(1).value == 1 ? 1 : 0; standUp = aoShp.effect("Stand Upright 90")(1).value == 1 ? 1 : 0; } } catch(eAO) {}\n' +
                  opengeoVectorBuildAntiSinkPositionSuffix('') + '\n' +
                  curPosExpr.substring(catchIdx);
              }
            } else if (!isNonControllerExpr) {
              var trimmedPos = curPosExpr.replace(/\s+$/, '');
              var lastBracketIdx = trimmedPos.lastIndexOf('\n[');
              if (lastBracketIdx !== -1) {
                var headPos = trimmedPos.substring(0, lastBracketIdx + 1);
                var tailPos = trimmedPos.substring(lastBracketIdx + 1);
                lblPos.expression =
                  headPos +
                  'var basePos = ' + tailPos + '\n' +
                  'var autoOrient = 1, standUp = 0;\n' +
                  'try { var aoShp = thisComp.layer("' + boundShapeName + '"); if (aoShp) { autoOrient = aoShp.effect("Auto-Orient Label to Camera")(1).value == 1 ? 1 : 0; standUp = aoShp.effect("Stand Upright 90")(1).value == 1 ? 1 : 0; } } catch(eAO) {}\n' +
                  opengeoVectorBuildAntiSinkPositionSuffix(normMapPreamble);
              }
            }
          }
          lblLayer.enabled = true;
        } catch (labelError) {
          /* label opacity expression fallback */
        }
      }

      try {
        var controllerEffects = controller && controller.property('ADBE Effect Parade');
        if (controllerEffects) {
          for (var effectIndex = controllerEffects.numProperties; effectIndex >= 1; effectIndex--) controllerEffects.property(effectIndex).remove();
        }
      } catch (removeControlsError) {
        /* controller effect cleanup fallback */
      }
      normalized++;
    }
    return JSON.stringify({ normalized: normalized, controlsVersion: 2 });
  });
}

function opengeoRouteRgbToHex(rgb, fallbackHex) {
  if (!(rgb instanceof Array) || rgb.length < 3) return fallbackHex || '#f59e0b';
  var hex = '#';
  for (var i = 0; i < 3; i++) {
    var n = Math.max(0, Math.min(255, Math.round((Number(rgb[i]) || 0) * 255)));
    var h = n.toString(16);
    hex += (h.length < 2 ? '0' : '') + h;
  }
  return hex;
}

function opengeoRouteMercatorToLatLng(wx, wy) {
  var mapSize = 262144;
  var wrappedX = ((wx % mapSize) + mapSize) % mapSize;
  var lng = (wrappedX / mapSize) * 360 - 180;
  var n = Math.PI - (2 * Math.PI * wy) / mapSize;
  var lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: Math.max(-85.05, Math.min(85.05, Math.round(lat * 10000) / 10000)),
    lng: Math.round(lng * 10000) / 10000
  };
}

function opengeoRouteExtractDiscMeta(layer, role) {
  var info = { lat: null, lng: null, name: null, discSize: 18, discColorHex: null };
  try {
    var suffixRe = role === 'start_disc' ? /\s*-\s*START DISC$/i : /\s*-\s*END DISC$/i;
    var cleanName = String(layer.name || '').replace(/^OG\s*[\u2022\-]\s*/, '').replace(suffixRe, '');
    if (cleanName) info.name = cleanName;
  } catch (nmErr) {}
  try {
    var posProp = opengeoTransformProp(layer, 'ADBE Position', 'Position');
    var expr = posProp && posProp.expression ? String(posProp.expression) : '';
    var mx = /var\s+dx\s*=\s*(-?[0-9]+(?:\.[0-9]+)?)\s*-\s*camX/.exec(expr);
    var my = /\(\s*(-?[0-9]+(?:\.[0-9]+)?)\s*-\s*camY\s*\)/.exec(expr);
    if (mx && my) {
      var ll = opengeoRouteMercatorToLatLng(Number(mx[1]), Number(my[1]));
      info.lat = ll.lat;
      info.lng = ll.lng;
    }
  } catch (posErr) {}
  try {
    var fx = layer.property('ADBE Effect Parade');
    if (fx) {
      var sz = fx.property('Disc Size');
      if (sz && sz.property(1)) info.discSize = Number(sz.property(1).value) || 18;
      var col = fx.property('Disc Color');
      if (col && col.property(1)) info.discColorHex = opengeoRouteRgbToHex(col.property(1).value, role === 'start_disc' ? '#10b981' : '#f59e0b');
    }
  } catch (fxErr) {}
  return info;
}

function opengeoFeatureList(compId) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var prefix = 'opengeo:feature:';
  var features = {};
  var pinChildCounts = {};
  for (var index = 1; index <= comp.numLayers; index++) {
    var layer = comp.layer(index);
    var comment = layer && layer.comment ? String(layer.comment) : '';
    if (comment.indexOf('opengeo:pin:') === 0 && comment.indexOf(';id=') !== -1) {
      var pinId = comment.substring(comment.indexOf(';id=') + 4).split(';')[0].split(':')[0];
      if (pinId) {
        if (!features[pinId]) features[pinId] = { id: pinId, name: layer.name || pinId, visible: layer.enabled === true, controllerId: layer.index, layerCount: 0, shapeVisibilityFound: true, legacyControllerVisible: null };
        features[pinId].layerCount++;
        features[pinId].controllerId = layer.index;
        features[pinId].visible = layer.enabled === true;
      }
      continue;
    }
    if (comment.indexOf('opengeo:pin_child:') === 0) {
      var childPinId = comment.substring('opengeo:pin_child:'.length).split(':')[0];
      if (childPinId) pinChildCounts[childPinId] = (pinChildCounts[childPinId] || 0) + 1;
      continue;
    }
    if (comment.indexOf(prefix) !== 0) continue;
    var rest = comment.substring(prefix.length);
    var separator = rest.indexOf(':');
    if (separator < 1) continue;
    var id = rest.substring(0, separator);
    if (!features[id]) features[id] = { id: id, name: id, visible: true, controllerId: null, layerCount: 0, shapeVisibilityFound: false, legacyControllerVisible: null };
    features[id].layerCount++;
    var role = rest.substring(separator + 1);
    if (role === 'controller') {
      features[id].name = String(layer.name || id).replace(/^OG [\u2022\-] /, '').replace(/ [\u2022\-] CTRL$/, '');
      features[id].controllerId = layer.index;
      try { features[id].legacyControllerVisible = layer.property('ADBE Effect Parade').property('Visible').property(1).value === 1; } catch (visibilityError) { /* legacy controller lookup fallback */ }
      if (id.indexOf('route-') === 0 || id.indexOf('path-') === 0) {
        var isPathId = id.indexOf('path-') === 0;
        if (isPathId && !features[id].pathMeta) features[id].pathMeta = { pathState: null, liveEffects: {} };
        if (!isPathId && !features[id].routeMeta) features[id].routeMeta = { routeState: null, liveEffects: {} };
        try {
          var mProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
          if (mProp && mProp.numKeys >= 1) {
            var mVal = mProp.keyValue(1);
            var mCmt = mVal && mVal.comment ? String(mVal.comment) : '';
            if (mCmt.indexOf('opengeo:routeState:') === 0 && features[id].routeMeta) {
              features[id].routeMeta.routeState = JSON.parse(mCmt.substring('opengeo:routeState:'.length));
            } else if (mCmt.indexOf('opengeo:pathState:') === 0 && features[id].pathMeta) {
              features[id].pathMeta.pathState = JSON.parse(mCmt.substring('opengeo:pathState:'.length));
            }
          }
        } catch (rsParseErr) {}
      }
    } else if (role.indexOf('shape:') === 0) {
      try {
        var shapeVisible = layer.property('ADBE Effect Parade').property('Visible').property(1).value === 1;
        features[id].visible = features[id].shapeVisibilityFound ? features[id].visible && shapeVisible : shapeVisible;
        features[id].shapeVisibilityFound = true;
      } catch (shapeVisibilityError) { features[id].visible = features[id].visible && layer.enabled === true; }
      if (id.indexOf('route-') === 0) {
        if (!features[id].routeMeta) features[id].routeMeta = { routeState: null, liveEffects: {} };
        try {
          var rFx = layer.property('ADBE Effect Parade');
          if (rFx) {
            var curvEff = rFx.property('Curvature %');
            if (curvEff && curvEff.property(1)) features[id].routeMeta.liveEffects.curvature = Number(curvEff.property(1).value);
            var tiltEff = rFx.property('Arch Tilt');
            if (tiltEff && tiltEff.property(1)) {
              features[id].routeMeta.liveEffects.archTilt = Number(tiltEff.property(1).value);
              features[id].routeMeta.hasArchTilt = true;
            }
            var swEff = rFx.property('Stroke Width');
            if (swEff && swEff.property(1)) features[id].routeMeta.liveEffects.strokeWidth = Number(swEff.property(1).value);
            var scEff = rFx.property('Stroke Color');
            if (scEff && scEff.property(1)) {
              features[id].routeMeta.liveEffects.strokeColor = scEff.property(1).value;
              features[id].routeMeta.liveEffects.strokeColorHex = opengeoRouteRgbToHex(scEff.property(1).value, '#f59e0b');
            }
            var teEff = rFx.property('Trim End');
            if (teEff && teEff.property(1) && teEff.property(1).numKeys >= 2) {
              features[id].routeMeta.liveEffects.revealStart = Number(teEff.property(1).keyTime(1));
              features[id].routeMeta.liveEffects.revealEnd = Number(teEff.property(1).keyTime(teEff.property(1).numKeys));
            }
            try {
              var sMProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
              if (sMProp && sMProp.numKeys >= 1) {
                for (var mkI = 1; mkI <= sMProp.numKeys; mkI++) {
                  var mkV = sMProp.keyValue(mkI);
                  var mkC = mkV && mkV.comment ? String(mkV.comment).toUpperCase() : '';
                  if (mkC === 'IN') features[id].routeMeta.liveEffects.revealStart = Number(sMProp.keyTime(mkI));
                  else if (mkC === 'OUT') features[id].routeMeta.liveEffects.revealEnd = Number(sMProp.keyTime(mkI));
                }
              }
            } catch (sMkErr) {}
            var radEff = rFx.property('Label Corner Radius');
            if (radEff && radEff.property(1)) features[id].routeMeta.liveEffects.labelCornerRadius = Number(radEff.property(1).value);
            var rotEff = rFx.property('Label Rotation');
            if (rotEff && rotEff.property(1)) features[id].routeMeta.liveEffects.labelRotation = Number(rotEff.property(1).value);
            var aoEff = rFx.property('Auto-Orient Label to Camera');
            if (aoEff && aoEff.property(1)) features[id].routeMeta.liveEffects.labelAutoOrient = Number(aoEff.property(1).value) === 1;
            var sOxEff = rFx.property('Start Label Offset X');
            if (sOxEff && sOxEff.property(1)) features[id].routeMeta.liveEffects.startLabelOffsetX = Number(sOxEff.property(1).value);
            var sOyEff = rFx.property('Start Label Offset Y');
            if (sOyEff && sOyEff.property(1)) features[id].routeMeta.liveEffects.startLabelOffsetY = Number(sOyEff.property(1).value);
            var eOxEff = rFx.property('End Label Offset X');
            if (eOxEff && eOxEff.property(1)) features[id].routeMeta.liveEffects.endLabelOffsetX = Number(eOxEff.property(1).value);
            var eOyEff = rFx.property('End Label Offset Y');
            if (eOyEff && eOyEff.property(1)) features[id].routeMeta.liveEffects.endLabelOffsetY = Number(eOyEff.property(1).value);
          }
        } catch (rfxErr) {}
      } else if (id.indexOf('path-') === 0) {
        if (!features[id].pathMeta) features[id].pathMeta = { pathState: null, liveEffects: {} };
        try {
          var pFx = layer.property('ADBE Effect Parade');
          if (pFx) {
            var pSwEff = pFx.property('Stroke Width');
            if (pSwEff && pSwEff.property(1)) features[id].pathMeta.liveEffects.strokeWidth = Number(pSwEff.property(1).value);
            var pScEff = pFx.property('Stroke Color');
            if (pScEff && pScEff.property(1)) {
              features[id].pathMeta.liveEffects.strokeColor = pScEff.property(1).value;
              features[id].pathMeta.liveEffects.strokeColorHex = opengeoRouteRgbToHex(pScEff.property(1).value, '#f59e0b');
            }
            var pRadEff = pFx.property('Label Corner Radius');
            if (pRadEff && pRadEff.property(1)) features[id].pathMeta.liveEffects.labelCornerRadius = Number(pRadEff.property(1).value);
            var pRotEff = pFx.property('Label Rotation');
            if (pRotEff && pRotEff.property(1)) features[id].pathMeta.liveEffects.labelRotation = Number(pRotEff.property(1).value);
            var pAoEff = pFx.property('Auto-Orient Label to Camera');
            if (pAoEff && pAoEff.property(1)) features[id].pathMeta.liveEffects.labelAutoOrient = Number(pAoEff.property(1).value) === 1;
            var pUpEff = pFx.property('Stand Upright 90');
            if (pUpEff && pUpEff.property(1)) features[id].pathMeta.liveEffects.standUpright = Number(pUpEff.property(1).value) === 1;
          }
        } catch (pfxErr) {}
      }
    } else if (id.indexOf('route-') === 0) {
      if (!features[id].routeMeta) features[id].routeMeta = { routeState: null, liveEffects: {} };
      if (role === 'shadow') features[id].routeMeta.hasShadow = true;
      else if (role === 'tracker') features[id].routeMeta.hasTracker = true;
      else if (role === 'start_disc') features[id].routeMeta.startDisc = opengeoRouteExtractDiscMeta(layer, role);
      else if (role === 'end_disc') features[id].routeMeta.endDisc = opengeoRouteExtractDiscMeta(layer, role);
    } else if (id.indexOf('path-') === 0) {
      if (!features[id].pathMeta) features[id].pathMeta = { pathState: null, liveEffects: {} };
      if (role === 'tracker') {
        features[id].pathMeta.hasTracker = true;
        try {
          var trFx = layer.property('ADBE Effect Parade');
          if (trFx) {
            var smEff = trFx.property('Turn Smoothing %');
            if (smEff && smEff.property(1)) features[id].pathMeta.liveEffects.turnSmoothing = Number(smEff.property(1).value);
            var hdEff = trFx.property('Heading Offset');
            if (hdEff && hdEff.property(1)) features[id].pathMeta.liveEffects.vehicleAngleOffset = Number(hdEff.property(1).value);
          }
        } catch (ptxErr) {}
      }
    }
  }
  var result = [];
  for (var key in features) if (features.hasOwnProperty(key)) {
    if (pinChildCounts[key]) features[key].layerCount += pinChildCounts[key];
    if (!features[key].shapeVisibilityFound && features[key].legacyControllerVisible !== null) features[key].visible = features[key].legacyControllerVisible;
    // Synthesize routeState for legacy/pre-marker routes directly from their AE disc & shape layers
    if (features[key].routeMeta && !features[key].routeMeta.routeState) {
      var rm = features[key].routeMeta;
      if (rm.startDisc && rm.endDisc && rm.startDisc.lat !== null && rm.endDisc.lat !== null) {
        var live = rm.liveEffects || {};
        var inferredMode = rm.hasArchTilt ? 'arch3d' : ((live.curvature && Math.abs(live.curvature) > 0.5) ? 'curved2d' : 'line');
        rm.routeState = {
          featureId: key,
          name: features[key].name || ((rm.startDisc.name || 'Origin') + ' -> ' + (rm.endDisc.name || 'Destination')),
          startLat: rm.startDisc.lat,
          startLng: rm.startDisc.lng,
          startName: rm.startDisc.name || 'Origin',
          endLat: rm.endDisc.lat,
          endLng: rm.endDisc.lng,
          endName: rm.endDisc.name || 'Destination',
          arcMode: inferredMode,
          archCurvature: inferredMode === 'arch3d' ? (isFinite(live.curvature) ? live.curvature : 100) : 100,
          curveBend: inferredMode === 'curved2d' ? (isFinite(live.curvature) ? live.curvature : 40) : 0,
          archTilt: isFinite(live.archTilt) ? live.archTilt : 68,
          zArchElevation: inferredMode === 'arch3d' ? 180 : 0,
          groundShadow: rm.hasShadow === true,
          trackPathNull: rm.hasTracker === true,
          color: live.strokeColorHex || '#f59e0b',
          strokeWidth: isFinite(live.strokeWidth) ? live.strokeWidth : 4,
          startDiscSize: rm.startDisc.discSize || 18,
          startDiscColor: rm.startDisc.discColorHex || '#10b981',
          endDiscSize: rm.endDisc.discSize || 18,
          endDiscColor: rm.endDisc.discColorHex || '#f59e0b',
          showStartDisc: true,
          showStartLabel: true,
          showEndDisc: true,
          showEndLabel: true
        };
      }
    }
    delete features[key].shapeVisibilityFound;
    delete features[key].legacyControllerVisible;
    result.push(features[key]);
  }
  return JSON.stringify({ features: result });
}

function opengeoSetPropValueSafe(prop, comp, val) {
  if (!prop) return;
  if (prop.numKeys > 0 && comp) prop.setValueAtTime(comp.time, val);
  else prop.setValue(val);
}

function opengeoFeatureSetVisibility(compId, featureId, visible) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  var changed = 0;
  return withUndoGroup('OpenGeo: Feature Visibility', function() {
    for (var index = 1; index <= comp.numLayers; index++) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (opengeoVectorCommentMatchesPinId(cmt, cleanId)) {
        layer.enabled = visible === true;
        changed++;
        continue;
      }
      if (cmt.indexOf(prefix) !== 0) continue;
      var role = cmt.substring(prefix.length);
      if (role === 'controller') {
        try { opengeoSetPropValueSafe(layer.property('ADBE Effect Parade').property('Visible').property(1), comp, visible ? 1 : 0); } catch (visibilityError) { /* legacy visibility fallback */ }
        layer.enabled = true;
      } else if (role.indexOf('shape:') === 0) {
        try { opengeoSetPropValueSafe(layer.property('ADBE Effect Parade').property('Visible').property(1), comp, visible ? 1 : 0); } catch (shapeVisibilityError) { /* shape visibility fallback */ }
        layer.enabled = true;
      } else layer.enabled = visible === true;
      changed++;
    }
    return JSON.stringify({ featureId: cleanId, visible: visible === true, changed: changed });
  });
}

function opengeoFeatureUpdateStyle(compId, featureId, style) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var s = style || {};
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  var updated = 0;
  return withUndoGroup('OpenGeo: Update Feature Style', function() {
    for (var index = 1; index <= comp.numLayers; index++) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (cmt.indexOf(prefix) !== 0) continue;
      var role = cmt.substring(prefix.length);
      if (role.indexOf('shape:') === 0) {
        var fx = layer.property('ADBE Effect Parade');
        if (fx) {
          try {
            if (s.fillColor instanceof Array && fx.property('Fill Color') && fx.property('Fill Color').property(1)) {
              opengeoSetPropValueSafe(fx.property('Fill Color').property(1), comp, s.fillColor);
            }
          } catch (eFc) {}
          try {
            if (s.fillOpacity !== undefined && fx.property('Fill Opacity') && fx.property('Fill Opacity').property(1)) {
              opengeoSetPropValueSafe(fx.property('Fill Opacity').property(1), comp, Number(s.fillOpacity));
            }
            if (s.fillOpacity !== undefined && fx.property('Show Fill') && fx.property('Show Fill').property(1)) {
              opengeoSetPropValueSafe(fx.property('Show Fill').property(1), comp, Number(s.fillOpacity) > 0 ? 1 : 0);
            }
          } catch (eFo) {}
          try {
            if (s.strokeColor instanceof Array && fx.property('Stroke Color') && fx.property('Stroke Color').property(1)) {
              opengeoSetPropValueSafe(fx.property('Stroke Color').property(1), comp, s.strokeColor);
            }
          } catch (eSc) {}
          try {
            if (s.strokeWidth !== undefined && fx.property('Stroke Width') && fx.property('Stroke Width').property(1)) {
              opengeoSetPropValueSafe(fx.property('Stroke Width').property(1), comp, Math.max(0, Number(s.strokeWidth)));
            }
          } catch (eSw) {}
          try {
            if (s.showLabel !== undefined && fx.property('Show Label') && fx.property('Show Label').property(1)) {
              opengeoSetPropValueSafe(fx.property('Show Label').property(1), comp, s.showLabel ? 1 : 0);
            }
          } catch (eSl) {}
          try {
            if (s.standUpright !== undefined) {
              opengeoVectorEnsureShapeControl(layer, 'Stand Upright 90', 'checkbox', s.standUpright ? 1 : 0, true);
            }
          } catch (eSu) {}
          try {
            if (s.altitude !== undefined && fx.property('Altitude (Z Offset)') && fx.property('Altitude (Z Offset)').property(1)) {
              opengeoSetPropValueSafe(fx.property('Altitude (Z Offset)').property(1), comp, Number(s.altitude) || 0);
            }
          } catch (eAlt) {}
          if (s.animateReveal === true) {
            try {
              var ts = fx.property('Trim Start');
              var te = fx.property('Trim End');
              if (ts && te && ts.property(1) && te.property(1)) {
                var dur = Math.max(0.2, Math.min(30, Number(s.revealDuration) || 2));
                var tStart = comp.time;
                ts.property(1).setValueAtTime(tStart, 0);
                te.property(1).setValueAtTime(tStart, 0);
                te.property(1).setValueAtTime(tStart + dur, 100);
              }
            } catch (eRev) {}
          }
          updated++;
        }
      } else if (role.indexOf('label:') === 0 && s.showLabel !== undefined) {
        layer.enabled = !!s.showLabel;
        updated++;
      }
    }
    return JSON.stringify({ featureId: cleanId, updated: updated });
  });
}

function opengeoFeatureDelete(compId, featureId) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  return withUndoGroup('OpenGeo: Delete Feature', function() {
    var removed = 0;
    for (var index = comp.numLayers; index >= 1; index--) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (cmt.indexOf(prefix) === 0 || opengeoVectorCommentMatchesPinId(cmt, cleanId)) {
        layer.remove();
        removed++;
      }
    }
    return JSON.stringify({ featureId: cleanId, removed: removed });
  });
}

function opengeoRouteApplyStrokeDecorations(shapeLayer, payload) {
  if (!shapeLayer || !payload) return;
  try {
    var contents = shapeLayer.property('ADBE Root Vectors Group') || shapeLayer.property('Contents') || shapeLayer.property(2);
    if (!contents) return;
    var stroke = contents.property('ADBE Vector Graphic - Stroke');
    if (!stroke) return;

    try {
      var cap = stroke.property('ADBE Vector Stroke Line Cap');
      if (cap) cap.setValue(2);
    } catch (capErr) {}

    var lineStyle = String(payload.lineStyle || 'solid');
    if (lineStyle === 'dashed' || lineStyle === 'dotted') {
      try {
        var dashes = stroke.property('ADBE Vector Stroke Dashes');
        if (dashes) {
          var dashVal = lineStyle === 'dotted' ? 2 : Math.max(2, Math.min(80, Number(payload.dashLength) || 16));
          var gapVal = Math.max(2, Math.min(80, Number(payload.dashGap) || 10));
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

    // A4: High-contrast dark casing stroke behind main stroke
    if (payload.casingEnabled === true) {
      try {
        var casing = contents.addProperty('ADBE Vector Graphic - Stroke');
        if (casing) {
          casing.name = 'Casing Stroke';
          var cCol = casing.property('ADBE Vector Stroke Color') || casing.property(3);
          if (cCol) cCol.setValue([0.04, 0.06, 0.1, 1]);
          var cOp = casing.property('ADBE Vector Stroke Opacity') || casing.property(4);
          if (cOp) cOp.expression = 'try { effect("Show Stroke")(1).value == 1 ? Math.min(85, effect("Stroke Opacity")(1).value) : 0; } catch(e) { value; }';
          var cW = casing.property('ADBE Vector Stroke Width') || casing.property(5);
          if (cW) cW.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? (effect("Stroke Width")(1).value * 1.9 + 2) / Math.abs(s) : 0; } catch(e) { value; }';
          try {
            var cCap = casing.property('ADBE Vector Stroke Line Cap');
            if (cCap) cCap.setValue(2);
          } catch (cCapErr) {}
        }
      } catch (casingErr) {}
    }

    var fx = shapeLayer.property('ADBE Effect Parade');
    // A2: Gradient Ramp A -> B along the route stroke
    if (payload.gradientStroke === true && fx) {
      try {
        var ramp = fx.addProperty('ADBE Ramp');
        if (ramp) {
          var sColRgb = (payload.routeNodes && payload.routeNodes.start && payload.routeNodes.start.discColor instanceof Array)
            ? payload.routeNodes.start.discColor : [0.06, 0.72, 0.5, 1];
          var eColRgb = (payload.routeNodes && payload.routeNodes.end && payload.routeNodes.end.discColor instanceof Array)
            ? payload.routeNodes.end.discColor : [0.96, 0.62, 0.04, 1];
          if (ramp.property(2)) ramp.property(2).setValue([sColRgb[0], sColRgb[1], sColRgb[2], 1]);
          if (ramp.property(4)) ramp.property(4).setValue([eColRgb[0], eColRgb[1], eColRgb[2], 1]);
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

function opengeoRouteAddInOutMarkers(layer, tIn, tOut) {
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
    var defs = payload.layers instanceof Array ? payload.layers : [];
    var def = defs.length > 0 ? defs[0] : null;
    if (!def || !(def.features instanceof Array) || !def.features.length) return 0;
    var ring = (def.features[0].rings instanceof Array && def.features[0].rings.length) ? def.features[0].rings[0] : null;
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

    opengeoVectorBindToMap(shadow, mapLayerName);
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
    ? (grpContents.property('Path 1') || grpContents.property('ADBE Vector Shape - Group') || grpContents.property(1))
    : null;
  return pathProp ? (pathProp.property('ADBE Vector Shape') || pathProp.property('Path') || pathProp.property(2)) : null;
}

function opengeoRouteInstallPlanarCurvature(primaryShape, shadowLayer, payload) {
  if (!primaryShape || !payload) return false;
  var chord = payload.chord;
  if (!chord || !isFinite(Number(chord.length)) || Number(chord.length) <= 0.001) return false;
  if (!isFinite(Number(chord.nx)) || !isFinite(Number(chord.ny))) return false;
  var baseRing = (chord.baseRing instanceof Array && chord.baseRing.length >= 2) ? chord.baseRing : null;
  if (!baseRing) {
    var defs = payload.layers instanceof Array ? payload.layers : [];
    var def = defs.length > 0 ? defs[0] : null;
    if (def && def.features instanceof Array && def.features.length && def.features[0].rings instanceof Array) {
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
  if (!(chord.midpoint instanceof Array) || chord.midpoint.length < 2) return false;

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
      '    [mapPos[0] + dx * s + ox, mapPos[1] + (' + midY + ' - camY) * s + oy, mapZ - 2 - oz];\n' +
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

function opengeoRouteCreateEndpointNode(outerComp, mapLayerName, primaryShape, payload, node, role, timing, featurePrefix) {
  if (!outerComp || !primaryShape || !node || !(node.point instanceof Array) || node.point.length < 2) return 0;
  var added = 0;
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var ptX = Number(node.point[0]) || 0;
  var ptY = Number(node.point[1]) || 0;
  var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
  var roleTag = role === 'start' ? 'START' : 'END';
  var nodeName = String(node.name || (role === 'start' ? 'Origin' : 'Destination'));
  var triggerTime = role === 'start' ? timing.baseTime : timing.arriveTime;
  var popIn = node.popIn === true && payload.animateReveal === true;
  var discColor = (node.discColor instanceof Array && node.discColor.length >= 3)
    ? [node.discColor[0], node.discColor[1], node.discColor[2], 1]
    : [0.06, 0.72, 0.5, 1];

  // 1. Endpoint Disc Shape Layer
  if (node.showDisc !== false) {
    try {
      var disc = outerComp.layers.addShape();
      if (disc) {
        disc.name = 'OG - ' + nodeName + ' - ' + roleTag + ' DISC';
        disc.comment = featurePrefix + role + '_disc';
        disc.threeDLayer = true;
        var discSize = Math.max(6, Math.min(64, Number(node.discSize) || 18));
        var discStyle = String(node.discStyle || 'dot-ring');
        var dFx = disc.property('ADBE Effect Parade');
        if (dFx) {
          opengeoVectorAddSlider(dFx, 'Disc Size', discSize);
          opengeoVectorAddColor(dFx, 'Disc Color', discColor);
          opengeoVectorAddSlider(dFx, 'Pop Scale %', popIn ? 0 : 100);
          if (popIn) {
            var popProp = dFx.property('Pop Scale %').property(1);
            popProp.setValueAtTime(Math.max(0, triggerTime - 0.02), 0);
            popProp.setValueAtTime(triggerTime + 0.18, 118);
            popProp.setValueAtTime(triggerTime + 0.34, 100);
            opengeoRouteApplyEase(popProp, 1, 'easeOut');
            opengeoRouteApplyEase(popProp, 2, 'easeInOut');
            opengeoRouteApplyEase(popProp, 3, 'easeInOut');
          }
        }

        var dContents = disc.property('ADBE Root Vectors Group') || disc.property('Contents') || disc.property(2);
        if (dContents) {
          // Optional Pulse / Target outer ring
          if (discStyle === 'pulse' || discStyle === 'target') {
            var pGrp = dContents.addProperty('ADBE Vector Group');
            pGrp.name = discStyle === 'pulse' ? 'Pulse Ring' : 'Target Ring';
            var pC = pGrp.property('ADBE Vectors Group') || pGrp.property('Contents') || pGrp.property(2);
            var pEll = pC.addProperty('ADBE Vector Shape - Ellipse');
            pEll.property('ADBE Vector Ellipse Size').setValue([discSize * 1.9, discSize * 1.9]);
            var pStr = pC.addProperty('ADBE Vector Graphic - Stroke');
            var pCol = pStr.property('ADBE Vector Stroke Color') || pStr.property(3);
            if (pCol) pCol.expression = 'try { effect("Disc Color")(1).value; } catch(e) { value; }';
            var pW = pStr.property('ADBE Vector Stroke Width') || pStr.property(5);
            if (pW) pW.setValue(2);
            if (discStyle === 'pulse') {
              var pTr = pGrp.property('ADBE Vector Transform Group') || pGrp.property('Transform');
              if (pTr) {
                var pSc = pTr.property('ADBE Vector Scale') || pTr.property('Scale');
                var pOp = pTr.property('ADBE Vector Group Opacity') || pTr.property('Opacity');
                if (pSc) pSc.expression = 'var p = ((Math.max(0, time - ' + triggerTime.toFixed(3) + ') * 0.75) % 1); var v = 60 + p * 180; [v, v];';
                if (pOp) pOp.expression = 'if (time < ' + triggerTime.toFixed(3) + ') { 0; } else { var p = ((Math.max(0, time - ' + triggerTime.toFixed(3) + ') * 0.75) % 1); (1 - p) * 75; }';
              }
            }
          }

          // Main Core Disc
          var coreGrp = dContents.addProperty('ADBE Vector Group');
          coreGrp.name = 'Core Disc';
          var coreC = coreGrp.property('ADBE Vectors Group') || coreGrp.property('Contents') || coreGrp.property(2);
          var cEll = coreC.addProperty('ADBE Vector Shape - Ellipse');
          cEll.property('ADBE Vector Ellipse Size').expression =
            'try { var d = effect("Disc Size")(1).value; [d, d]; } catch(e) { [' + discSize + ', ' + discSize + ']; }';

          var cStr = coreC.addProperty('ADBE Vector Graphic - Stroke');
          if (cStr) {
            var csCol = cStr.property('ADBE Vector Stroke Color') || cStr.property(3);
            if (csCol) {
              if (discStyle === 'ring') csCol.expression = 'try { effect("Disc Color")(1).value; } catch(e) { value; }';
              else csCol.setValue([1, 1, 1, 1]);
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
            latVar: 'latEff',
            lonVar: 'lonEff',
            zoomVar: 'zoomEff',
            timeVar: 'myTime',
            mapSizeValue: 262144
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
          '    [mapPos[0] + dx * s, mapPos[1] + (' + ptY + ' - camY) * s, mapZ - 3];\n' +
          '  } catch(e) { value; }\n' +
          '}';

        var discMarkerKey = role === 'start' ? 'IN' : 'OUT';
        if (popIn) {
          opengeoTransformProp(disc, 'ADBE Scale', 'Scale').expression =
            'var pop = 100, useM = 1, hasM = false, tTrig = ' + triggerTime.toFixed(3) + ';\n' +
            'try {\n' +
            '  var shp = thisComp.layer("' + safePrimaryName + '");\n' +
            '  try { useM = shp.effect("Use IN/OUT Markers")(1).value == 1 ? 1 : 0; } catch(eU) {}\n' +
            '  if (useM == 1) { tTrig = shp.marker.key("' + discMarkerKey + '").time; hasM = true; }\n' +
            '} catch(eM) {}\n' +
            'if (hasM) {\n' +
            '  var dt = time - tTrig;\n' +
            '  if (dt <= 0) { pop = 0; }\n' +
            '  else if (dt < 0.22) { pop = easeOut(dt, 0, 0.22, 0, 122); }\n' +
            '  else if (dt < 0.38) { pop = ease(dt, 0.22, 0.38, 122, 100); }\n' +
            '  else { pop = 100; }\n' +
            '} else {\n' +
            '  try { pop = effect("Pop Scale %")(1).value; } catch(eP) {}\n' +
            '}\n' +
            '[pop, pop, pop];';
        } else {
          opengeoTransformProp(disc, 'ADBE Scale', 'Scale').expression =
            'var pop = 100;\n' +
            'try { pop = effect("Pop Scale %")(1).value; } catch(eP) {}\n' +
            '[pop, pop, pop];';
        }

        opengeoTransformProp(disc, 'ADBE Opacity', 'Opacity').expression =
          'try { thisComp.layer("' + safePrimaryName + '").effect("Visible")(1).value == 1 ? 100 : 0; } catch(e) { value; }';

        added++;
      }
    } catch (discErr) {}
  }

  // 2. Endpoint Label Layer (3D billboarded + synced to popIn / arrival timing)
  if (node.showLabel !== false && nodeName) {
    try {
      var lbl = outerComp.layers.addText(nodeName);
      if (lbl) {
        lbl.name = 'OG - ' + nodeName + ' - ' + roleTag + ' LABEL';
        lbl.comment = featurePrefix + role + '_label';
        lbl.threeDLayer = true;

        try {
          var srcText = lbl.property('Source Text');
          var doc = srcText.value;
          doc.fontSize = 28;
          doc.fillColor = (node.labelColor instanceof Array && node.labelColor.length >= 3)
            ? [node.labelColor[0], node.labelColor[1], node.labelColor[2]]
            : [1, 1, 1];
          doc.applyStroke = true;
          doc.strokeColor = [0.06, 0.09, 0.14];
          doc.strokeWidth = 4;
          doc.strokeOverFill = false;
          doc.justification = ParagraphJustification.CENTER_JUSTIFY;
          srcText.setValue(doc);
        } catch (txtErr) {}

        var baseOff = (node.labelBaseOffset instanceof Array && node.labelBaseOffset.length >= 2)
          ? node.labelBaseOffset
          : ((node.labelOffset instanceof Array && node.labelOffset.length >= 2) ? node.labelOffset : [0, -28]);
        var offX = Number(baseOff[0]) || 0;
        var offY = Number(baseOff[1]) || 0;
        var roleFxPrefix = role === 'start' ? 'Start' : 'End';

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
            latVar: 'latEff',
            lonVar: 'lonEff',
            zoomVar: 'zoomEff',
            timeVar: 'myTime',
            mapSizeValue: 262144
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
          '    var basePos = [mapPos[0] + dx * s + ' + offX + ' + lox + nox, mapPos[1] + (' + ptY + ' - camY) * s + ' + offY + ' + loy + noy, mapZ - 4];\n' +
          opengeoVectorBuildAntiSinkPositionSuffix(resolveMapPreamble) + '\n' +
          '  } catch(e) { value; }\n' +
          '}';

        opengeoTransformProp(lbl, 'ADBE Scale', 'Scale').expression =
          'var sc = ' + Math.max(40, Math.min(250, Number(node.labelSize) || 100)) + ';\n' +
          'try { sc = sc * (thisComp.layer("' + safePrimaryName + '").effect("Label Size")(1).value / 100); } catch(e) {}\n' +
          '[sc, sc, sc];';

        opengeoTransformProp(lbl, 'ADBE Orientation', 'Orientation').expression =
          opengeoVectorBuildLabelOrientationExpr(safePrimaryName, resolveMapPreamble);
        opengeoTransformProp(lbl, 'ADBE Rotate X', 'X Rotation').expression =
          opengeoVectorBuildLabelRotXExpr(safePrimaryName, resolveMapPreamble);
        try {
          var lblRotZ = opengeoTransformProp(lbl, 'ADBE Rotate Z', 'Z Rotation');
          if (lblRotZ) {
            lblRotZ.expression = 'try { value + thisComp.layer("' + safePrimaryName + '").effect("Label Rotation")(1).value; } catch(e) { value; }';
          }
        } catch (lblRotZErr) {}

        var lblMarkerKey = role === 'start' ? 'IN' : 'OUT';
        var opExpr =
          'var vis = 1, showLbl = 1, useM = 1, tTrig = ' + triggerTime.toFixed(3) + ';\n' +
          'try {\n' +
          '  var shp = thisComp.layer("' + safePrimaryName + '");\n' +
          '  vis = shp.effect("Visible")(1).value == 1 ? 1 : 0;\n' +
          '  showLbl = shp.effect("Show Label")(1).value == 1 ? 1 : 0;\n' +
          '  try { useM = shp.effect("Use IN/OUT Markers")(1).value == 1 ? 1 : 0; } catch(eU) {}\n' +
          '  if (useM == 1) { try { tTrig = shp.marker.key("' + lblMarkerKey + '").time; } catch(eMk) {} }\n' +
          '} catch(e) {}\n' +
          'if (!vis || !showLbl) { 0; } else {\n' +
          (popIn
            ? '  linear(time, tTrig, tTrig + 0.3, 0, 100);\n'
            : '  100;\n') +
          '}';
        opengeoTransformProp(lbl, 'ADBE Opacity', 'Opacity').expression = opExpr;

        // A3: Callout Pill / Broadcast Tag dynamic backing plate sized via sourceRectAtTime(0, false)
        var lblStyle = String(payload.labelStyle || 'plain');
        if (lblStyle === 'pill' || lblStyle === 'tag') {
          try {
            var bg = outerComp.layers.addShape();
            if (bg) {
              bg.name = 'OG - ' + nodeName + ' - ' + roleTag + ' BG';
              bg.comment = featurePrefix + role + '_label_bg';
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
              var defPadY2 = Math.max(4, Math.min(64, (Number(payload.labelPaddingY) || 8) * 2));
              var defCornerR = (payload.labelRounded === false)
                ? 0
                : Math.max(0, Math.min(40, payload.labelCornerRadius !== undefined ? Number(payload.labelCornerRadius) : (lblStyle === 'pill' ? 16 : 0)));
              var defBgOp = Math.max(0, Math.min(100, payload.labelBgOpacity !== undefined ? Number(payload.labelBgOpacity) : 86));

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
                      '} catch(e) { [120, 36]; }';
                  }
                  if (rPos) rPos.expression = 'try { var r = parent.sourceRectAtTime(0, false); [r.left + r.width / 2, r.top + r.height / 2]; } catch(e) { [0, 0]; }';
                  if (rRnd) {
                    rRnd.setValue(defCornerR);
                    rRnd.expression =
                      'try {\n' +
                      '  Math.max(0, thisComp.layer("' + safePrimaryName + '").effect("Label Corner Radius")(1).value);\n' +
                      '} catch(e) { ' + defCornerR + '; }';
                  }
                }
                var bgStr = bgC.addProperty('ADBE Vector Graphic - Stroke');
                if (bgStr) {
                  var bsc = bgStr.property('ADBE Vector Stroke Color') || bgStr.property(3);
                  if (bsc) bsc.setValue(discColor);
                  var bsw = bgStr.property('ADBE Vector Stroke Width') || bgStr.property(5);
                  if (bsw) bsw.setValue(1.5);
                }
                var bgFill = bgC.addProperty('ADBE Vector Graphic - Fill');
                if (bgFill) {
                  var bfc = bgFill.property('ADBE Vector Fill Color') || bgFill.property(4);
                  if (bfc) bfc.setValue([0.05, 0.08, 0.14, 1]);
                  var bfo = bgFill.property('ADBE Vector Fill Opacity') || bgFill.property(5);
                  if (bfo) {
                    bfo.setValue(defBgOp);
                    bfo.expression =
                      'try {\n' +
                      '  Math.max(0, Math.min(100, thisComp.layer("' + safePrimaryName + '").effect("Label BG Opacity")(1).value));\n' +
                      '} catch(e) { ' + defBgOp + '; }';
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
    try { opengeoTransformProp(head, 'ADBE Position', 'Position').setValue([0, 0, -0.5]); } catch (hpErr) {}
    try { opengeoTransformProp(head, 'ADBE Scale', 'Scale').setValue([100, 100, 100]); } catch (hsErr) {}
    try { opengeoTransformProp(head, 'ADBE Orientation', 'Orientation').setValue([0, 0, 0]); } catch (hoErr) {}
    try { opengeoTransformProp(head, 'ADBE Rotate X', 'X Rotation').setValue(0); } catch (hrxErr) {}
    try { opengeoTransformProp(head, 'ADBE Rotate Y', 'Y Rotation').setValue(0); } catch (hryErr) {}
    try { opengeoTransformProp(head, 'ADBE Rotate Z', 'Z Rotation').setValue(0); } catch (hrzInitErr) {}

    var sz = Math.max(8, Math.min(64, Number(payload.headSize) || 22));
    var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
    var hFx = head.property('ADBE Effect Parade');
    if (hFx) {
      opengeoVectorAddSlider(hFx, 'Head Size', sz);
      opengeoVectorAddSlider(hFx, 'Head Angle Offset', 0);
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
        if (hfCol) hfCol.expression = 'try { thisComp.layer("' + safePrimaryName + '").effect("Stroke Color")(1).value; } catch(e) { [1, 1, 1, 1]; }';
      }
      var hStr = gc.addProperty('ADBE Vector Graphic - Stroke');
      if (hStr) {
        var hsCol = hStr.property('ADBE Vector Stroke Color') || hStr.property(3);
        if (hsCol) hsCol.setValue([1, 1, 1, 1]);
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
      var srcText = counter.property('Source Text');
      var doc = srcText.value;
      doc.fontSize = 22;
      doc.fillColor = [1, 1, 1];
      doc.applyStroke = true;
      doc.strokeColor = [0.05, 0.08, 0.14];
      doc.strokeWidth = 3.5;
      doc.strokeOverFill = false;
      doc.justification = ParagraphJustification.CENTER_JUSTIFY;
      srcText.setValue(doc);
      srcText.expression =
        'var pct = 1;\n' +
        'try { pct = Math.max(0, Math.min(1, thisComp.layer("' + safePrimaryName + '").effect("Trim End")(1).value / 100)); } catch(e) {}\n' +
        'var v = Math.round(' + totalVal.toFixed(1) + ' * pct);\n' +
        'v.toString().replace(/\\B(?=(\\d{3})+(?!\\d))/g, ",") + "' + unitLabel + '";';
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
    return 1;
  } catch (cntErr) {
    return 0;
  }
}

function opengeoRouteApplyTimelineHygiene(outerComp, featurePrefix, primaryShape, payload) {
  if (!outerComp || !featurePrefix) return;
  var labelIdx = Math.max(1, Math.min(16, Math.round(Number(payload.aeLabelColorIndex) || 9)));
  var shySub = payload.autoShy === true;
  for (var i = 1; i <= outerComp.numLayers; i++) {
    var lyr = outerComp.layer(i);
    if (!lyr || !lyr.comment || String(lyr.comment).indexOf(featurePrefix) !== 0) continue;
    try { lyr.label = labelIdx; } catch (lblColErr) {}
    if (shySub && lyr !== primaryShape) {
      try { lyr.shy = true; } catch (shyErr) {}
    }
  }
  if (shySub) {
    try { outerComp.hideShyLayers = true; } catch (compShyErr) {}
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

  // D4: Timeline hygiene (unified label color + Auto-Shy supporting sub-layers)
  opengeoRouteApplyTimelineHygiene(outerComp, featurePrefix, primaryShape, payload);

  return created;
}

function opengeoRouteFlyCamera(compId, keyframes) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  if (!(keyframes instanceof Array) || keyframes.length < 2) return 'error: at least 2 camera keyframes are required.';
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

function opengeoRoutePatchLive(compId, featureId, patch) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var p = patch || {};
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  var updated = 0;

  return withUndoGroup('OpenGeo: Live Patch Route Arc', function() {
    for (var index = 1; index <= comp.numLayers; index++) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (cmt.indexOf(prefix) !== 0) continue;
      var role = cmt.substring(prefix.length);
      var fx = layer.property('ADBE Effect Parade');

      if (role === 'controller' && p.routeState && typeof p.routeState === 'object') {
        try {
          var mProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
          var mVal = new MarkerValue(String(p.routeState.name || layer.name || cleanId));
          mVal.cuePointName = cleanId;
          mVal.comment = 'opengeo:routeState:' + JSON.stringify(p.routeState);
          mProp.setValueAtTime(0, mVal);
          updated++;
        } catch (mErr) {}
      } else if (role.indexOf('shape:') === 0 && fx) {
        try {
          if (p.curvature !== undefined && fx.property('Curvature %') && fx.property('Curvature %').property(1)) {
            opengeoSetPropValueSafe(fx.property('Curvature %').property(1), comp, Number(p.curvature));
          }
        } catch (eCurv) {}
        try {
          if (p.archTilt !== undefined && fx.property('Arch Tilt') && fx.property('Arch Tilt').property(1)) {
            opengeoSetPropValueSafe(fx.property('Arch Tilt').property(1), comp, Math.max(0, Math.min(90, Number(p.archTilt))));
          }
        } catch (eTilt) {}
        try {
          if (p.strokeColor instanceof Array && fx.property('Stroke Color') && fx.property('Stroke Color').property(1)) {
            opengeoSetPropValueSafe(fx.property('Stroke Color').property(1), comp, p.strokeColor);
          }
        } catch (eSc) {}
        try {
          if (p.strokeWidth !== undefined && fx.property('Stroke Width') && fx.property('Stroke Width').property(1)) {
            opengeoSetPropValueSafe(fx.property('Stroke Width').property(1), comp, Math.max(0.5, Number(p.strokeWidth)));
          }
        } catch (eSw) {}
        try {
          if (p.standUpright !== undefined && fx.property('Stand Upright 90') && fx.property('Stand Upright 90').property(1)) {
            opengeoSetPropValueSafe(fx.property('Stand Upright 90').property(1), comp, p.standUpright === true ? 1 : 0);
          }
        } catch (eSu) {}
        try {
          if (p.labelAutoOrient !== undefined && fx.property('Auto-Orient Label to Camera') && fx.property('Auto-Orient Label to Camera').property(1)) {
            opengeoSetPropValueSafe(fx.property('Auto-Orient Label to Camera').property(1), comp, p.labelAutoOrient === false ? 0 : 1);
          }
        } catch (eAo) {}
        try {
          if (p.labelCornerRadius !== undefined && fx.property('Label Corner Radius') && fx.property('Label Corner Radius').property(1)) {
            opengeoSetPropValueSafe(fx.property('Label Corner Radius').property(1), comp, Math.max(0, Math.min(40, Number(p.labelCornerRadius))));
          }
        } catch (eLcr) {}
        try {
          if (p.labelPaddingX !== undefined && fx.property('Label Padding X') && fx.property('Label Padding X').property(1)) {
            opengeoSetPropValueSafe(fx.property('Label Padding X').property(1), comp, Math.max(8, Math.min(96, Number(p.labelPaddingX) * 2)));
          }
        } catch (eLpx) {}
        try {
          if (p.labelPaddingY !== undefined && fx.property('Label Padding Y') && fx.property('Label Padding Y').property(1)) {
            opengeoSetPropValueSafe(fx.property('Label Padding Y').property(1), comp, Math.max(4, Math.min(64, Number(p.labelPaddingY) * 2)));
          }
        } catch (eLpy) {}
        try {
          if (p.labelBgOpacity !== undefined && fx.property('Label BG Opacity') && fx.property('Label BG Opacity').property(1)) {
            opengeoSetPropValueSafe(fx.property('Label BG Opacity').property(1), comp, Math.max(0, Math.min(100, Number(p.labelBgOpacity))));
          }
        } catch (eLbo) {}
        try {
          if (p.labelRotation !== undefined && fx.property('Label Rotation') && fx.property('Label Rotation').property(1)) {
            opengeoSetPropValueSafe(fx.property('Label Rotation').property(1), comp, Math.max(-180, Math.min(180, Number(p.labelRotation))));
          }
        } catch (eLrot) {}
        try {
          if (p.startLabelOffsetX !== undefined && fx.property('Start Label Offset X') && fx.property('Start Label Offset X').property(1)) {
            opengeoSetPropValueSafe(fx.property('Start Label Offset X').property(1), comp, Number(p.startLabelOffsetX));
          }
          if (p.startLabelOffsetY !== undefined && fx.property('Start Label Offset Y') && fx.property('Start Label Offset Y').property(1)) {
            opengeoSetPropValueSafe(fx.property('Start Label Offset Y').property(1), comp, Number(p.startLabelOffsetY));
          }
          if (p.endLabelOffsetX !== undefined && fx.property('End Label Offset X') && fx.property('End Label Offset X').property(1)) {
            opengeoSetPropValueSafe(fx.property('End Label Offset X').property(1), comp, Number(p.endLabelOffsetX));
          }
          if (p.endLabelOffsetY !== undefined && fx.property('End Label Offset Y') && fx.property('End Label Offset Y').property(1)) {
            opengeoSetPropValueSafe(fx.property('End Label Offset Y').property(1), comp, Number(p.endLabelOffsetY));
          }
        } catch (eLoff) {}
        updated++;
      } else if ((role === 'start_disc' || role === 'end_disc') && fx) {
        var isStart = role === 'start_disc';
        var discSize = isStart ? p.startDiscSize : p.endDiscSize;
        var discCol = isStart ? p.startDiscColor : p.endDiscColor;
        var showDisc = isStart ? p.showStartDisc : p.showEndDisc;
        try {
          if (discSize !== undefined && fx.property('Disc Size') && fx.property('Disc Size').property(1)) {
            opengeoSetPropValueSafe(fx.property('Disc Size').property(1), comp, Math.max(6, Math.min(64, Number(discSize))));
          }
        } catch (eDs) {}
        try {
          if (discCol instanceof Array && fx.property('Disc Color') && fx.property('Disc Color').property(1)) {
            opengeoSetPropValueSafe(fx.property('Disc Color').property(1), comp, discCol);
          }
        } catch (eDc) {}
        try {
          if (showDisc !== undefined) layer.enabled = showDisc !== false;
        } catch (eShowD) {}
        updated++;
      } else if (role === 'start_label' || role === 'end_label') {
        var showLbl = role === 'start_label' ? p.showStartLabel : p.showEndLabel;
        try {
          if (showLbl !== undefined) layer.enabled = showLbl !== false;
        } catch (eShowL) {}
        updated++;
      }
    }
    return JSON.stringify({ featureId: cleanId, updated: updated });
  });
}

function opengeoRouteSelectLayers(compId, featureId) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  var selectedCount = 0;
  for (var index = 1; index <= comp.numLayers; index++) {
    var layer = comp.layer(index);
    if (!layer) continue;
    var cmt = String(layer.comment || '');
    var matches = cmt.indexOf(prefix) === 0;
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
      if (cmt.indexOf('opengeo:routeState:') === 0) continue;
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
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  if (!(featureIds instanceof Array) || !featureIds.length) return 'error: featureIds array is required.';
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

// Register vector host dispatcher & engine on $._opengeo namespace
$._opengeo.vector.host = {
  importVectorMapFromFile: opengeoImportVectorMapFromFile,
  featureList: opengeoFeatureList,
  featureSetVisibility: opengeoFeatureSetVisibility,
  featureUpdateStyle: opengeoFeatureUpdateStyle,
  featureDelete: opengeoFeatureDelete,
  normalizeVectorFeatureControls: opengeoNormalizeVectorFeatureControls,
  bindToMap: opengeoVectorBindToMap,
  createController: opengeoVectorCreateController,
  createShapeLayer: opengeoVectorCreateShapeLayer,
  createLabelLayer: opengeoVectorCreateLabelLayer,
  escapeExpressionString: opengeoVectorEscapeExpressionString
};
