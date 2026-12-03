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

function opengeoVectorBindToMap(layer, mapLayerName) {
  layer.threeDLayer = true;
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
  var resolveMapPreamble =
    'var map = null;\n' +
    'try { map = thisComp.layer("' + safeMapLayerName + '"); } catch(e) { /* map layer lookup fallback */ }\n' +
    'if (!map || !map.effect || !map.effect("Latitude")) {\n' +
    '  for (var i = 1; i <= thisComp.numLayers; i++) {\n' +
    '    try {\n' +
    '      var l = thisComp.layer(i);\n' +
    '      if (l.effect("Latitude") && l.effect("Longitude") && l.effect("Zoom")) { map = l; break; }\n' +
    '      if (l.comment && (l.comment.indexOf("opengeo:controller") !== -1 || l.comment.indexOf("role=controller") !== -1)) { map = l; break; }\n' +
    '    } catch(err) { /* layer scan fallback */ }\n' +
    '  }\n' +
    '}\n';

  opengeoTransformProp(layer, 'ADBE Position', 'Position').expression =
    resolveMapPreamble +
    'var ox = 0, oy = 0, oz = 0;\n' +
    'try { var pOff = effect("Position Offset")(1); ox = pOff[0]; oy = pOff[1]; } catch(e) {}\n' +
    'try { oz = effect("Altitude (Z Offset)")(1); } catch(e) {}\n' +
    'if (map && map.transform) { var p = map.transform.position; var pz = (p && p.length > 2) ? p[2] : 0; [p[0] + ox, p[1] + oy, pz - 1 - oz]; } else { [value[0] + ox, value[1] + oy, (value.length > 2 ? value[2] : 0) - oz]; }';

  opengeoTransformProp(layer, 'ADBE Anchor Point', 'Anchor Point').expression =
    resolveMapPreamble +
    'if (!map || !map.effect || !map.effect("Latitude")) { value; } else {\n' +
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
    'try { sm = effect("Scale Multiplier %")(1) / 100; } catch(e) {}\n' +
    'if (!map || !map.effect || !map.effect("Zoom")) { value * sm; } else {\n' +
    '  var zoom = Math.max(0, Math.min(' + maxZ + ', map.effect("Zoom")(1).value));\n' +
    '  var s = 3.125 * Math.pow(2, zoom) * sm;\n' +
    '  [s, s, s];\n' +
    '}';

  try {
    opengeoTransformProp(layer, 'ADBE Rotate Z', 'Z Rotation').expression =
      'var r = 0;\n' +
      'try { r = effect("Rotation Offset")(1); } catch(e) {}\n' +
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
  var resolveMapPreamble =
    'var map = null;\n' +
    'try { map = thisComp.layer("' + safeMapLayerName + '"); } catch(e) { /* map layer lookup fallback */ }\n' +
    'if (!map || !map.effect || !map.effect("Latitude")) {\n' +
    '  for (var i = 1; i <= thisComp.numLayers; i++) {\n' +
    '    try {\n' +
    '      var l = thisComp.layer(i);\n' +
    '      if (l.effect("Latitude") && l.effect("Longitude") && l.effect("Zoom")) { map = l; break; }\n' +
    '      if (l.comment && (l.comment.indexOf("opengeo:controller") !== -1 || l.comment.indexOf("role=controller") !== -1)) { map = l; break; }\n' +
    '    } catch(err) { /* layer scan fallback */ }\n' +
    '  }\n' +
    '}\n';
  var resolveShapeOffsets = safePrimaryShapeName
    ? '    var shp = null;\n' +
      '    try { shp = thisComp.layer("' + safePrimaryShapeName + '"); } catch(eShp) {}\n' +
      '    if (!shp || !shp.comment || shp.comment.indexOf("' + featurePrefix + 'shape") === -1) {\n' +
      '      shp = null;\n' +
      '      try {\n' +
      '        for (var k = 1; k <= thisComp.numLayers; k++) {\n' +
      '          var l = thisComp.layer(k);\n' +
      '          if (l && l.comment && l.comment.indexOf("' + featurePrefix + 'shape") !== -1) { shp = l; break; }\n' +
      '        }\n' +
      '      } catch(e) {}\n' +
      '    }\n'
    : '    var shp = null;\n' +
      '    try {\n' +
      '      for (var k = 1; k <= thisComp.numLayers; k++) {\n' +
      '        var l = thisComp.layer(k);\n' +
      '        if (l && l.comment && l.comment.indexOf("' + featurePrefix + 'shape") !== -1) { shp = l; break; }\n' +
      '      }\n' +
      '    } catch(e) {}\n';
  var readShapeEffects =
    '    try {\n' +
    '      if (shp) {\n' +
    '        if (shp.effect && shp.effect("Position Offset")) { var pOff = shp.effect("Position Offset")(1); ox = pOff[0]; oy = pOff[1]; }\n' +
    '        if (shp.effect && shp.effect("Altitude (Z Offset)")) { oz = shp.effect("Altitude (Z Offset)")(1); }\n' +
    '      }\n' +
    '    } catch(eOff) {}\n';

  opengeoTransformProp(controller, 'ADBE Position', 'Position').expression =
    resolveMapPreamble +
    'if (!map || !map.effect || !map.effect("Latitude")) { value; } else {\n' +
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
          if (gfOp) gfOp.expression = 'effect("Show Fill")(1) == 1 ? effect("Fill Opacity")(1) : 0';
        }
      }
      var grpStroke = groupContents.addProperty("ADBE Vector Graphic - Stroke");
      if (grpStroke) {
        var gsCol = grpStroke.property("ADBE Vector Stroke Color") || grpStroke.property("Color") || grpStroke.property(3);
        if (gsCol) {
          if (!featClosed && feature.strokeColor instanceof Array) gsCol.setValue(feature.strokeColor);
          else gsCol.expression = 'effect("Stroke Color")(1)';
        }
        var gsOp = grpStroke.property("ADBE Vector Stroke Opacity") || grpStroke.property("Opacity") || grpStroke.property(4);
        if (gsOp) gsOp.expression = 'effect("Show Stroke")(1) == 1 ? effect("Stroke Opacity")(1) : 0';
        var gsWidth = grpStroke.property("ADBE Vector Stroke Width") || grpStroke.property("Stroke Width") || grpStroke.property(5);
        if (gsWidth) gsWidth.expression = 'var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? effect("Stroke Width")(1) / Math.abs(s) : 0;';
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

function opengeoVectorCreateLabelLayer(outerComp, mapLayerName, payload, label, index, comment, visibilityLayerName, controller) {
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
    document.fillColor = (label && label.color) || payload.labelColor || [1.0, 1.0, 1.0];
    document.justification = ParagraphJustification.CENTER_JUSTIFY;
    sourceText.setValue(document);
  } catch (textStyleError) {
    /* text styling fallback */
  }

  if (controller) {
    textLayer.parent = controller;
    opengeoTransformProp(textLayer, 'ADBE Position', 'Position').setValue([0, 0]);
    opengeoTransformProp(textLayer, 'ADBE Scale', 'Scale').setValue([100, 100]);
    if (visibilityLayerName) {
      var safeShapeName = opengeoVectorEscapeExpressionString(visibilityLayerName);
      var safeMapName = opengeoVectorEscapeExpressionString(mapLayerName);
      opengeoTransformProp(textLayer, 'ADBE Position', 'Position').expression =
        'var shp = null;\n' +
        'try { shp = thisComp.layer("' + safeShapeName + '"); } catch(e) {}\n' +
        'if (shp && shp.effect && shp.effect("Label Offset X") && shp.effect("Label Offset Y")) {\n' +
        '  var ox = shp.effect("Label Offset X")(1);\n' +
        '  var oy = shp.effect("Label Offset Y")(1);\n' +
        '  [ox, oy];\n' +
        '} else { value; }';

      opengeoTransformProp(textLayer, 'ADBE Orientation', 'Orientation').expression =
        'var shp = null;\n' +
        'try { shp = thisComp.layer("' + safeShapeName + '"); } catch(e) {}\n' +
        'var autoOrient = (shp && shp.effect && shp.effect("Auto-Orient Label to Camera")) ? (shp.effect("Auto-Orient Label to Camera")(1) == 1 ? 1 : 0) : 1;\n' +
        'if (autoOrient == 1) {\n' +
        '  var cam = thisComp.activeCamera;\n' +
        '  if (cam && cam.hasVideo) {\n' +
        '    lookAt(toWorld(anchorPoint), cam.toWorld([0,0,0]));\n' +
        '  } else { value; }\n' +
        '} else { value; }';

      opengeoTransformProp(textLayer, 'ADBE Scale', 'Scale').expression =
        'var shp = null;\n' +
        'try { shp = thisComp.layer("' + safeShapeName + '"); } catch(e) {}\n' +
        'if (!shp || !shp.effect || !shp.effect("Label Size")) { value; } else {\n' +
        '  var baseSize = shp.effect("Label Size")(1);\n' +
        '  var scaleWithZoom = shp.effect("Scale with Zoom") && shp.effect("Scale with Zoom")(1) == 1;\n' +
        '  if (!scaleWithZoom) {\n' +
        '    [baseSize, baseSize];\n' +
        '  } else {\n' +
        '    var refZoom = shp.effect("Reference Zoom") ? shp.effect("Reference Zoom")(1) : 10;\n' +
        '    var minS = shp.effect("Min Zoom Scale") ? shp.effect("Min Zoom Scale")(1) / 100 : 0.25;\n' +
        '    var maxS = shp.effect("Max Zoom Scale") ? shp.effect("Max Zoom Scale")(1) / 100 : 4;\n' +
        '    var map = null;\n' +
        '    try { map = thisComp.layer("' + safeMapName + '"); } catch(eM) {}\n' +
        '    var curZoom = (map && map.effect && map.effect("Zoom")) ? map.effect("Zoom")(1).value : refZoom;\n' +
        '    var factor = Math.max(minS, Math.min(maxS, Math.pow(2, curZoom - refZoom)));\n' +
        '    var finalS = baseSize * factor;\n' +
        '    [finalS, finalS];\n' +
        '  }\n' +
        '}';
    }
  } else {
    var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
    var x = Number(label.point[0]) || 0;
    var y = Number(label.point[1]) || 0;
    var resolveMapPreamble =
      'var map = null;\n' +
      'try { map = thisComp.layer("' + safeMapLayerName + '"); } catch(e) { /* map layer lookup fallback */ }\n' +
      'if (!map || !map.effect || !map.effect("Latitude")) {\n' +
      '  for (var i = 1; i <= thisComp.numLayers; i++) {\n' +
      '    try {\n' +
      '      var l = thisComp.layer(i);\n' +
      '      if (l.effect("Latitude") && l.effect("Longitude") && l.effect("Zoom")) { map = l; break; }\n' +
      '      if (l.comment && (l.comment.indexOf("opengeo:controller") !== -1 || l.comment.indexOf("role=controller") !== -1)) { map = l; break; }\n' +
      '    } catch(err) { /* layer scan fallback */ }\n' +
      '  }\n' +
      '}\n';
    opengeoTransformProp(textLayer, 'ADBE Position', 'Position').expression =
      resolveMapPreamble +
      'if (!map || !map.effect || !map.effect("Latitude")) { value; } else {\n' +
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
      '    var mapPos = map.transform.position;\n' +
      '    [mapPos[0] + (pt[0] - camX) * s, mapPos[1] + (pt[1] - camY) * s, -1];\n' +
      '  } catch(posErr) { value; }\n' +
      '}';
    opengeoTransformProp(textLayer, 'ADBE Scale', 'Scale').setValue([100, 100]);
    if (visibilityLayerName) {
      var safeShapeName2 = opengeoVectorEscapeExpressionString(visibilityLayerName);
      opengeoTransformProp(textLayer, 'ADBE Orientation', 'Orientation').expression =
        'var shp = null;\n' +
        'try { shp = thisComp.layer("' + safeShapeName2 + '"); } catch(e) {}\n' +
        'var autoOrient = (shp && shp.effect && shp.effect("Auto-Orient Label to Camera")) ? (shp.effect("Auto-Orient Label to Camera")(1) == 1 ? 1 : 0) : 1;\n' +
        'if (autoOrient == 1) {\n' +
        '  var cam = thisComp.activeCamera;\n' +
        '  if (cam && cam.hasVideo) {\n' +
        '    lookAt(toWorld(anchorPoint), cam.toWorld([0,0,0]));\n' +
        '  } else { value; }\n' +
        '} else { value; }';
    }
  }
  if (visibilityLayerName) {
    var safeVisibilityLayerName = opengeoVectorEscapeExpressionString(visibilityLayerName);
    opengeoTransformProp(textLayer, 'ADBE Opacity', 'Opacity').expression =
      'var shp = null;\n' +
      'try { shp = thisComp.layer("' + safeVisibilityLayerName + '"); } catch(e) {}\n' +
      'if (!shp || !shp.effect || !shp.effect("Visible")) { value; } else {\n' +
      '  var vis = shp.effect("Visible")(1) == 1;\n' +
      '  var showLbl = (!shp.effect("Show Label")) ? true : (shp.effect("Show Label")(1) == 1);\n' +
      '  (vis && showLbl) ? 100 : 0;\n' +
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
      if (!value.hasOwnProperty(key)) continue;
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
  try { raw = file.read(); } catch (readError) {
    file.close();
    return opengeoVectorValidationError('VECTOR_FILE_READ', 'vector payload could not be read');
  }
  file.close();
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
      var innerCompName = mapLayer.source.name;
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

      // Route Arcs & Reveal Trim Animation + Optional 3D Path Tracker Null
      if (payload.animateReveal === true || Number(payload.zArchElevation) > 0 || payload.trackPathNull === true) {
        try {
          var primaryShape = visibilityLayerName ? outerComp.layer(visibilityLayerName) : null;
          if (primaryShape) {
            var pFx = primaryShape.property('ADBE Effect Parade');
            var tStartFx = pFx ? pFx.property('Trim Start') : null;
            var tEndFx = pFx ? pFx.property('Trim End') : null;
            if (payload.animateReveal === true && tStartFx && tEndFx && tStartFx.property(1) && tEndFx.property(1)) {
              var revDur = Math.max(0.2, Math.min(30, Number(payload.revealDuration) || 2.5));
              var t0 = outerComp.time;
              tStartFx.property(1).setValueAtTime(t0, 0);
              tEndFx.property(1).setValueAtTime(t0, 0);
              tEndFx.property(1).setValueAtTime(t0 + revDur, 100);
            }
            if (Number(payload.zArchElevation) > 0 && pFx && pFx.property('Altitude (Z Offset)') && pFx.property('Altitude (Z Offset)').property(1)) {
              pFx.property('Altitude (Z Offset)').property(1).setValue(Number(payload.zArchElevation) * 0.15);
            }
            if (payload.trackPathNull === true) {
              var tracker = outerComp.layers.addNull();
              if (tracker) {
                tracker.name = 'OG - ' + String(payload.displayName || payload.layerName || payload.featureId) + ' - TRACKER';
                tracker.comment = featurePrefix + 'tracker';
                tracker.threeDLayer = true;
                var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
                var archZ = Number(payload.zArchElevation) || 0;
                opengeoTransformProp(tracker, 'ADBE Position', 'Position').expression =
                  'var shp = null;\n' +
                  'try { shp = thisComp.layer("' + safePrimaryName + '"); } catch(e) {}\n' +
                  'if (!shp) { value; } else {\n' +
                  '  try {\n' +
                  '    var pct = 1;\n' +
                  '    if (shp.effect("Trim End")) pct = Math.max(0, Math.min(1, shp.effect("Trim End")(1).value / 100));\n' +
                  '    var grp = shp.content(1);\n' +
                  '    var pth = grp ? (grp.content("Path 1") || grp.content(1)) : null;\n' +
                  '    var pt2 = (pth && pth.path) ? pth.path.pointOnPath(pct) : [0, 0];\n' +
                  '    var wPos = shp.toWorld(pt2);\n' +
                  '    var arch = ' + archZ + ' * Math.sin(Math.PI * pct);\n' +
                  '    [wPos[0], wPos[1], wPos[2] - arch - 2];\n' +
                  '  } catch(trErr) { value; }\n' +
                  '}';
              }
            }
          }
        } catch (routeFxErr) { /* route animation setup fallback */ }
      }

      var labels = prepared.labels;
      for (var labelIndex = 0; labelIndex < labels.length; labelIndex++) {
        var lblObj = labels[labelIndex];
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
        if (opengeoVectorCreateLabelLayer(outerComp, mapLayerName, payload, lblObj, labelIndex, featurePrefix + 'label:' + labelIndex, matchedShapeName, controller)) createdLayers++;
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

function opengeoVectorEnsureShapeControl(layer, name, kind, value) {
  var effects = layer.property('ADBE Effect Parade');
  if (!effects) return null;
  var effect = effects.property(name);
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
    valueProperty.setValue(value);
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
    'Show Label', 'Auto-Orient Label to Camera', 'Label Size', 'Label Offset X', 'Label Offset Y',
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
        opengeoVectorEnsureShapeControl(shape, 'Stroke Color', 'color', strokeColor);
        opengeoVectorEnsureShapeControl(shape, 'Stroke Width', 'slider', strokeWidth);
        opengeoVectorEnsureShapeControl(shape, 'Fill Color', 'color', fillColor);
        opengeoVectorEnsureShapeControl(shape, 'Fill Opacity', 'slider', fillOpacity);
        opengeoVectorEnsureShapeControl(shape, 'Show Label', 'checkbox', 1);
        opengeoVectorEnsureShapeControl(shape, 'Auto-Orient Label to Camera', 'checkbox', 1);
        opengeoVectorEnsureShapeControl(shape, 'Label Size', 'slider', 100);
        opengeoVectorEnsureShapeControl(shape, 'Label Offset X', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Label Offset Y', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Scale with Zoom', 'checkbox', 0);
        opengeoVectorEnsureShapeControl(shape, 'Reference Zoom', 'slider', 6);
        opengeoVectorEnsureShapeControl(shape, 'Min Zoom Scale', 'slider', 25);
        opengeoVectorEnsureShapeControl(shape, 'Max Zoom Scale', 'slider', 400);
        try { opengeoTransformProp(shape, 'ADBE Opacity', 'Opacity').expression = 'effect("Visible")(1) == 1 ? 100 : 0'; } catch (opacityError) { /* opacity expression fallback */ }
        shape.enabled = true;
        opengeoVectorOrderShapeControls(shape);
      }

      var safeShapeName = opengeoVectorEscapeExpressionString(firstShape.name);
      for (var labelIndex = 0; labelIndex < group.labels.length; labelIndex++) {
        try {
          group.labels[labelIndex].threeDLayer = true;
          opengeoTransformProp(group.labels[labelIndex], 'ADBE Opacity', 'Opacity').expression = 'var s = null; try { s = thisComp.layer("' + safeShapeName + '"); } catch(e) {} (s && s.effect("Visible")) ? (s.effect("Visible")(1) == 1 ? 100 : 0) : 100';
          group.labels[labelIndex].enabled = true;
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

function opengeoFeatureList(compId) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var prefix = 'opengeo:feature:';
  var features = {};
  for (var index = 1; index <= comp.numLayers; index++) {
    var layer = comp.layer(index);
    var comment = layer && layer.comment ? String(layer.comment) : '';
    if (comment.indexOf('opengeo:pin:') === 0 && comment.indexOf(';id=') !== -1) {
      var pinId = comment.substring(comment.indexOf(';id=') + 4).split(':')[0];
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
      if (childPinId && features[childPinId]) features[childPinId].layerCount++;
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
    } else if (role.indexOf('shape:') === 0) {
      try {
        var shapeVisible = layer.property('ADBE Effect Parade').property('Visible').property(1).value === 1;
        features[id].visible = features[id].shapeVisibilityFound ? features[id].visible && shapeVisible : shapeVisible;
        features[id].shapeVisibilityFound = true;
      } catch (shapeVisibilityError) { features[id].visible = features[id].visible && layer.enabled === true; }
    }
  }
  var result = [];
  for (var key in features) if (features.hasOwnProperty(key)) {
    if (!features[key].shapeVisibilityFound && features[key].legacyControllerVisible !== null) features[key].visible = features[key].legacyControllerVisible;
    delete features[key].shapeVisibilityFound;
    delete features[key].legacyControllerVisible;
    result.push(features[key]);
  }
  return JSON.stringify({ features: result });
}

function opengeoFeatureSetVisibility(compId, featureId, visible) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  var prefix = opengeoVectorFeaturePrefix(featureId);
  var changed = 0;
  return withUndoGroup('OpenGeo: Feature Visibility', function() {
    for (var index = 1; index <= comp.numLayers; index++) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (cmt.indexOf('opengeo:pin:') === 0 && cmt.indexOf(';id=' + cleanId) !== -1) {
        layer.enabled = visible === true;
        changed++;
        continue;
      }
      if (cmt.indexOf('opengeo:pin_child:' + cleanId) === 0) {
        layer.enabled = visible === true;
        changed++;
        continue;
      }
      if (cmt.indexOf(prefix) !== 0) continue;
      var role = cmt.substring(prefix.length);
      if (role === 'controller') {
        try { layer.property('ADBE Effect Parade').property('Visible').property(1).setValue(visible ? 1 : 0); } catch (visibilityError) { /* legacy visibility fallback */ }
        layer.enabled = true;
      } else if (role.indexOf('shape:') === 0) {
        try { layer.property('ADBE Effect Parade').property('Visible').property(1).setValue(visible ? 1 : 0); } catch (shapeVisibilityError) { /* shape visibility fallback */ }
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
  var prefix = opengeoVectorFeaturePrefix(featureId);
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
              fx.property('Fill Color').property(1).setValue(s.fillColor);
            }
          } catch (eFc) {}
          try {
            if (s.fillOpacity !== undefined && fx.property('Fill Opacity') && fx.property('Fill Opacity').property(1)) {
              fx.property('Fill Opacity').property(1).setValue(Number(s.fillOpacity));
            }
            if (s.fillOpacity !== undefined && fx.property('Show Fill') && fx.property('Show Fill').property(1)) {
              fx.property('Show Fill').property(1).setValue(Number(s.fillOpacity) > 0 ? 1 : 0);
            }
          } catch (eFo) {}
          try {
            if (s.strokeColor instanceof Array && fx.property('Stroke Color') && fx.property('Stroke Color').property(1)) {
              fx.property('Stroke Color').property(1).setValue(s.strokeColor);
            }
          } catch (eSc) {}
          try {
            if (s.strokeWidth !== undefined && fx.property('Stroke Width') && fx.property('Stroke Width').property(1)) {
              fx.property('Stroke Width').property(1).setValue(Math.max(0, Number(s.strokeWidth)));
            }
          } catch (eSw) {}
          try {
            if (s.showLabel !== undefined && fx.property('Show Label') && fx.property('Show Label').property(1)) {
              fx.property('Show Label').property(1).setValue(s.showLabel ? 1 : 0);
            }
          } catch (eSl) {}
          try {
            if (s.altitude !== undefined && fx.property('Altitude (Z Offset)') && fx.property('Altitude (Z Offset)').property(1)) {
              fx.property('Altitude (Z Offset)').property(1).setValue(Number(s.altitude) || 0);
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
  var prefix = opengeoVectorFeaturePrefix(featureId);
  return withUndoGroup('OpenGeo: Delete Feature', function() {
    var removed = 0;
    for (var index = comp.numLayers; index >= 1; index--) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (cmt.indexOf(prefix) === 0 ||
          cmt.indexOf('opengeo:pin_child:' + cleanId) === 0 ||
          (cmt.indexOf('opengeo:pin:') === 0 && cmt.indexOf(';id=' + cleanId) !== -1)) {
        layer.remove();
        removed++;
      }
    }
    return JSON.stringify({ featureId: cleanId, removed: removed });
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
