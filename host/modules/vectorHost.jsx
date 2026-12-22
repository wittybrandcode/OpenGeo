// ==========================================
// OpenGeo ExtendScript Host: Layered Vector Map Synthesis Engine
// ==========================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};
$._opengeo.vector = $._opengeo.vector || {};

var OPENGEO_VECTOR_RIG_HANDLERS = {};
var OPENGEO_FEATURE_LIST_EXTRACTORS = [];

function opengeoVectorRegisterRigHandler(dataset, handlerFn) {
  if (!dataset || typeof handlerFn !== 'function') return;
  OPENGEO_VECTOR_RIG_HANDLERS[String(dataset)] = handlerFn;
}

function opengeoVectorRegisterListExtractor(extractor) {
  if (!extractor || !extractor.prefix) return;
  for (var i = 0; i < OPENGEO_FEATURE_LIST_EXTRACTORS.length; i++) {
    if (OPENGEO_FEATURE_LIST_EXTRACTORS[i].prefix === extractor.prefix) {
      OPENGEO_FEATURE_LIST_EXTRACTORS[i] = extractor;
      return;
    }
  }
  OPENGEO_FEATURE_LIST_EXTRACTORS.push(extractor);
}

function opengeoVectorFindListExtractor(featureId) {
  var idStr = String(featureId || '');
  for (var i = 0; i < OPENGEO_FEATURE_LIST_EXTRACTORS.length; i++) {
    var ext = OPENGEO_FEATURE_LIST_EXTRACTORS[i];
    if (ext && ext.prefix && idStr.indexOf(ext.prefix) === 0) return ext;
  }
  return null;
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
  var point = (Object.prototype.toString.call(anchor.point) === '[object Array]') ? anchor.point : null;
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
          if (gfCol && (Object.prototype.toString.call(feature.fillColor) === '[object Array]')) gfCol.setValue(feature.fillColor);
          var gfOp = grpFill.property("ADBE Vector Fill Opacity") || grpFill.property("Opacity") || grpFill.property(5);
          if (gfOp) gfOp.expression = 'try { effect("Show Fill")(1).value == 1 ? effect("Fill Opacity")(1).value : 0; } catch(e) { value; }';
        }
      }
      var grpStroke = groupContents.addProperty("ADBE Vector Graphic - Stroke");
      if (grpStroke) {
        var gsCol = grpStroke.property("ADBE Vector Stroke Color") || grpStroke.property("Color") || grpStroke.property(3);
        if (gsCol) {
          if (!featClosed && (Object.prototype.toString.call(feature.strokeColor) === '[object Array]')) gsCol.setValue(feature.strokeColor);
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


function opengeoVectorCreateLabelLayer(outerComp, mapLayerName, payload, label, index, comment, visibilityLayerName, controller, primaryShapeLayerName) {
  if (!label || !label.name || !label.point || label.point.length < 2) return null;
  var textLayer = outerComp.layers.addText(String(label.name));
  if (!textLayer) return null;
  textLayer.name = (payload.layerName || 'Vector Map') + ' - LABEL - ' + String(label.name);
  textLayer.comment = comment;
  textLayer.threeDLayer = true;
  try {
    var sourceText = typeof opengeoProp === 'function' ? opengeoProp(opengeoProp(textLayer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') : textLayer.property("ADBE Text Properties").property("ADBE Text Document");
    if (!sourceText) throw new Error('Source Text unavailable');
    var document = sourceText.value;
    document.fontSize = 22;
    var rawColor = (label && label.color) || payload.labelColor || [1.0, 1.0, 1.0];
    document.fillColor = ((Object.prototype.toString.call(rawColor) === '[object Array]') && rawColor.length >= 3)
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
  if (typeof opengeoLabelAttachToTextLayer === 'function' && payload && payload.labelProfile) {
    try {
      var rBgCmt = String(comment || '').replace(':label:', ':label_bg:');
      opengeoLabelAttachToTextLayer(outerComp, textLayer, {
        category: 'region', bgComment: rBgCmt, bgName: textLayer.name + ' BG',
        profile: payload.labelProfile, plateBg: payload.plateBg, plateText: payload.plateText || payload.labelColor,
        accentColor: payload.fillColor, borderColor: payload.fillColor, addMarkers: true, applyOwnMotion: false
      });
    } catch (rLblBgErr) {}
  }
  return textLayer;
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

      var outerComp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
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
      var shapeLayerRefs = [];
      for (var layerIndex = 0; layerIndex < definitions.length; layerIndex++) {
        var definition = definitions[layerIndex];
        if (!definition || !definition.features || !definition.features.length) continue;
        featureCount += definition.features.length;
        var result = opengeoVectorCreateShapeLayer(outerComp, mapLayerName, payload, definition, featurePrefix + 'shape:' + (definition.id || layerIndex));
        if (result) {
          if (result.layer) {
            if (!visibilityLayerName) visibilityLayerName = result.layer.name;
            shapeLayerRefs.push(result.layer);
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

      // Dispatch registered studio rig handler via OPENGEO_VECTOR_RIG_HANDLERS
      var rigDataset = payload.dataset ? String(payload.dataset) : '';
      var rigHandler = rigDataset && OPENGEO_VECTOR_RIG_HANDLERS[rigDataset] ? OPENGEO_VECTOR_RIG_HANDLERS[rigDataset] : null;
      if (!rigHandler && (payload.animateReveal === true || Number(payload.zArchElevation) > 0 || payload.trackPathNull === true || payload.routeNodes)) {
        rigHandler = OPENGEO_VECTOR_RIG_HANDLERS['geodesic-route'] || (typeof opengeoRouteSetupRig === 'function' ? opengeoRouteSetupRig : null);
      }
      if (typeof rigHandler === 'function') {
        try {
          var primaryShape = visibilityLayerName ? outerComp.layer(visibilityLayerName) : null;
          if (primaryShape) {
            createdLayers += rigHandler(outerComp, mapLayerName, primaryShape, payload, featurePrefix);
          }
        } catch (rigFxErr) { /* studio rig setup fallback */ }
      }

      var labels = prepared.labels;
      var standardLabelLayers = [];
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
        var createdLabel = opengeoVectorCreateLabelLayer(outerComp, mapLayerName, payload, lblObj, labelIndex, featurePrefix + 'label:' + labelIndex, matchedShapeName, controller, visibilityLayerName);
        if (createdLabel) {
          standardLabelLayers.push(createdLabel);
          createdLayers++;
        }
      }

      // Unified AE timeline hygiene for standard vector features (Country, Continent, GeoJSON)
      // plus any trailing standard labels: keep Shape control layer(s) visible, shy CTRL & labels.
      if (typeof opengeoVectorApplyTimelineHygiene === 'function') {
        if (typeof rigHandler !== 'function') {
          opengeoVectorApplyTimelineHygiene(outerComp, featurePrefix, shapeLayerRefs, {
            dataset: rigDataset,
            aeLabelColorIndex: payload.aeLabelColorIndex,
            autoShy: payload.autoShy !== false
          });
        } else if (standardLabelLayers.length > 0 && payload.autoShy !== false) {
          opengeoVectorApplyTimelineHygiene(outerComp, null, [], {
            dataset: rigDataset,
            aeLabelColorIndex: payload.aeLabelColorIndex,
            autoShy: true,
            subLayers: standardLabelLayers
          });
        }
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
  escapeExpressionString: opengeoVectorEscapeExpressionString,
  registerRigHandler: opengeoVectorRegisterRigHandler,
  registerListExtractor: opengeoVectorRegisterListExtractor
};
