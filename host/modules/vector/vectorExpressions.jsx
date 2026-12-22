// OpenGeo Vector Expressions & Map Binding Helpers (ES3)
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

