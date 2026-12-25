// OpenGeo Vector Expressions & Map Binding Helpers (ES3)

// Canonical Precision Micro-Z 3D Elevation Ladder (z = mapZ - tier)
// Sub-pixel/tight Z separation keeps every ground layer glued to satellite coastlines
// at steep 3D camera pitch (zero floating parallax) while strictly preventing Z-fighting:
// Map(0) < Continents(-0.25) < Countries(-0.5) < GeoJSON(-0.8..-1.1) < Shadow(-1.2)
// < PathGuide(-1.5) < GroundPath(-1.8) < Route(-2.2) < PathDisc(-2.6) < RouteDisc(-2.9)
// < Vehicle(-3.3) < SpatialPin(-3.5) < RegionLabel(-5.5) < PathLabel(-6.5)
// < RouteLabel(-7.5) < CounterHUD(-9.0)
var OPENGEO_Z_TIERS = {
  MAP: 0,
  CONTINENT: 0.25,
  COUNTRY: 0.5,
  GEOJSON: 0.8,
  GEOJSON_STEP: 0.05,
  GEOJSON_MAX_EXTRA: 0.3,
  ROUTE_SHADOW: 1.2,
  PATH_GUIDE: 1.5,
  GROUND_PATH: 1.8,
  ROUTE_PLANAR: 2.2,
  ROUTE_ARCH_BASE: 2.2,
  PATH_STOP_DISC: 2.6,
  ROUTE_ENDPOINT_DISC: 2.9,
  VEHICLE_TRACKER_DELTA: 1.5,
  ROUTE_HEAD_LOCAL_Z: -0.6,
  SPATIAL_PIN: 3.5,
  SPATIAL_PIN_LABEL_LOCAL_Z: -2.0,
  LABEL_REGION: 5.5,
  LABEL_PATH_STOP: 6.5,
  LABEL_ROUTE_ENDPOINT: 7.5,
  COUNTER_HUD: 9.0
};

function opengeoResolveVectorZOffset(payload, definition, outerComp) {
  if (definition && definition.zOffset !== undefined && isFinite(Number(definition.zOffset))) {
    return Math.max(0.1, Number(definition.zOffset));
  }
  var ds = String((payload && payload.dataset) || '').toLowerCase();
  var fid = String((payload && payload.featureId) || '').toLowerCase();
  var elevRole = String((payload && payload.elevationRole) || '').toLowerCase();
  var defId = String((definition && definition.id) || '').toLowerCase();
  var srcName = String((payload && (payload.sourceName || payload.sourceId || payload.layerName)) || '').toLowerCase();
  if (ds === 'geodesic-route' || fid.indexOf('route-') === 0) return OPENGEO_Z_TIERS.ROUTE_PLANAR;
  if (ds === 'ground-path' || fid.indexOf('path-') === 0) return OPENGEO_Z_TIERS.GROUND_PATH;
  var isContinentLayer = elevRole === 'continent'
    || ds.indexOf('continent') !== -1
    || fid.indexOf('continent-') === 0
    || defId.indexOf('continent-') === 0
    || /(^|[^a-z0-9])(continent_[a-z]{2,4}|world_continents)($|[^a-z0-9])/.test(srcName);
  if (isContinentLayer) return OPENGEO_Z_TIERS.CONTINENT;
  if (ds === 'uploaded-geojson' || fid.indexOf('geojson-') === 0) {
    var extra = 0;
    if (outerComp && outerComp.numLayers) {
      var gjCount = 0;
      var curPrefix = (payload && payload.featureId && typeof opengeoVectorFeaturePrefix === 'function')
        ? opengeoVectorFeaturePrefix(payload.featureId) : '';
      for (var i = 1; i <= outerComp.numLayers; i++) {
        try {
          var lyr = outerComp.layer(i);
          var cmt = lyr && lyr.comment ? String(lyr.comment) : '';
          if (cmt.indexOf('opengeo:feature:geojson-') === 0 && cmt.indexOf(':shape:') !== -1 && cmt.indexOf(':shape:continent-') === -1) {
            if (!curPrefix || cmt.indexOf(curPrefix) !== 0) gjCount++;
          }
        } catch (eScan) {}
      }
      extra = Math.min(OPENGEO_Z_TIERS.GEOJSON_MAX_EXTRA, gjCount * OPENGEO_Z_TIERS.GEOJSON_STEP);
    }
    return OPENGEO_Z_TIERS.GEOJSON + extra;
  }
  if (ds.indexOf('country') !== -1 || ds.indexOf('osm-boundaries') !== -1 || fid.indexOf('country-') === 0) return OPENGEO_Z_TIERS.COUNTRY;
  return OPENGEO_Z_TIERS.COUNTRY;
}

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

function opengeoVectorBindToMap(layer, mapLayerName, localFrame, zOffset) {
  layer.threeDLayer = true;
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var useLocal = localFrame && !isNaN(Number(localFrame.divisor)) && Number(localFrame.divisor) > 0;
  var baseZOff = (zOffset !== undefined && isFinite(Number(zOffset))) ? Math.max(0.1, Number(zOffset)) : OPENGEO_Z_TIERS.COUNTRY;
  var zLit = (Math.round(baseZOff * 1000) / 1000);

  if (useLocal) {
    var origX = Number(localFrame.originX) || 0;
    var origY = Number(localFrame.originY) || 0;
    var wrappedOrigX = ((origX % 262144) + 262144) % 262144;
    var div = Number(localFrame.divisor);
    var scaleFactor = (div * 100) / 1024;
    var anchorProp = opengeoTransformProp(layer, 'ADBE Anchor Point', 'Anchor Point');
    if (anchorProp) {
      try { if (anchorProp.expression) anchorProp.expression = ''; } catch (clrAnchorErr) {}
      try { anchorProp.setValue([0, 0, 0]); } catch (setAnchorErr) {}
    }

    opengeoTransformProp(layer, 'ADBE Position', 'Position').expression =
      resolveMapPreamble +
      'var ox = 0, oy = 0, oz = 0;\n' +
      'try { var pOff = effect("Position Offset")(1).value; ox = pOff[0]; oy = pOff[1]; } catch(e) {}\n' +
      'try { oz = effect("Altitude (Z Offset)")(1).value; } catch(e) {}\n' +
      'if (!map || !map.transform) { [value[0] + ox, value[1] + oy, (value.length > 2 ? value[2] : 0) - oz]; } else {\n' +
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
      '    var dx = ' + wrappedOrigX + ' - camX;\n' +
      '    if (dx > 131072) dx -= 262144;\n' +
      '    else if (dx < -131072) dx += 262144;\n' +
      '    var dy = ' + origY + ' - camY;\n' +
      '    var sWorld = (Math.pow(2, zoom) * 256) / 262144;\n' +
      '    var p = map.transform.position;\n' +
      '    var pz = (p && p.length > 2) ? p[2] : 0;\n' +
      '    [p[0] + dx * sWorld + ox, p[1] + dy * sWorld + oy, pz - ' + zLit + ' - oz];\n' +
      '  } catch(posErr) { [value[0] + ox, value[1] + oy, (value.length > 2 ? value[2] : 0) - oz]; }\n' +
      '}';

    opengeoTransformProp(layer, 'ADBE Scale', 'Scale').expression =
      resolveMapPreamble +
      'var sm = 1.0;\n' +
      'try { sm = effect("Scale Multiplier %")(1).value / 100; } catch(e) {}\n' +
      'if (!map) { [value[0] * sm, value[1] * sm, (value.length > 2 ? value[2] : 100) * sm]; } else {\n' +
      '  try {\n' +
      '    var zoom = Math.max(0, Math.min(' + maxZ + ', map.effect("Zoom")(1).value));\n' +
      '    var s = ' + scaleFactor + ' * Math.pow(2, zoom) * sm;\n' +
      '    [s, s, s];\n' +
      '  } catch(scaleErr) { [value[0] * sm, value[1] * sm, (value.length > 2 ? value[2] : 100) * sm]; }\n' +
      '}';
  } else {
    opengeoTransformProp(layer, 'ADBE Position', 'Position').expression =
      resolveMapPreamble +
      'var ox = 0, oy = 0, oz = 0;\n' +
      'try { var pOff = effect("Position Offset")(1).value; ox = pOff[0]; oy = pOff[1]; } catch(e) {}\n' +
      'try { oz = effect("Altitude (Z Offset)")(1).value; } catch(e) {}\n' +
      'if (map && map.transform) { var p = map.transform.position; var pz = (p && p.length > 2) ? p[2] : 0; [p[0] + ox, p[1] + oy, pz - ' + zLit + ' - oz]; } else { [value[0] + ox, value[1] + oy, (value.length > 2 ? value[2] : 0) - oz]; }';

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
        ctrlVar: 'map',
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
  }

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

