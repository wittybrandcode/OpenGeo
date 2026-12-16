// ==========================================
// OpenGeo ExtendScript Host: Spatial Pin & Boundaries Module
// ==========================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

function opengeoParseRgbColor(color, defaultRgb) {
  var fallback = defaultRgb || [0.078, 0.45, 0.9, 1];
  if (color && typeof color === 'object' && color.length >= 3) {
    var cr = Number(color[0]);
    var cg = Number(color[1]);
    var cb = Number(color[2]);
    var ca = color.length > 3 ? Number(color[3]) : 1;
    if (isFinite(cr) && isFinite(cg) && isFinite(cb)) {
      return [
        Math.max(0, Math.min(1, cr)),
        Math.max(0, Math.min(1, cg)),
        Math.max(0, Math.min(1, cb)),
        isFinite(ca) ? Math.max(0, Math.min(1, ca)) : 1
      ];
    }
    return fallback;
  }
  if (typeof color === 'string') {
    var hex = color.replace('#', '');
    if (hex.length === 3) hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
    if (hex.length === 6) {
      var r = parseInt(hex.substring(0, 2), 16) / 255;
      var g = parseInt(hex.substring(2, 4), 16) / 255;
      var b = parseInt(hex.substring(4, 6), 16) / 255;
      if (isFinite(r) && isFinite(g) && isFinite(b)) return [r, g, b, 1];
    }
  }
  return fallback; // #1473e6
}

function opengeoPinBuildMarkerAnimExprBlock(targetPrefix, mode) {
  var p = targetPrefix || '';
  return (
    'var showPin = 1;\n' +
    'try { showPin = ' + p + 'effect("Show Pin")(1).value == 1 ? 1 : 0; } catch(eSp) {}\n' +
    'var animVal = showPin ? ' + (mode === 'opacity' ? '100' : '1') + ' : 0;\n' +
    'if (showPin) {\n' +
    '  var useM = 0;\n' +
    '  try { useM = ' + p + 'effect("Use IN/OUT Markers")(1).value == 1 ? 1 : 0; } catch(eUm) {}\n' +
    '  if (useM) {\n' +
    '    var hasIn = false, hasOut = false, tIn = 0, tOut = 0;\n' +
    '    try { tIn = ' + p + 'marker.key("IN").time; hasIn = true; } catch(eIn) {}\n' +
    '    try { tOut = ' + p + 'marker.key("OUT").time; hasOut = true; } catch(eOut) {}\n' +
    '    var popD = 0.35;\n' +
    '    try { popD = Math.max(0.05, Math.min(3.0, ' + p + 'effect("Pop Duration (s)")(1).value)); } catch(ePd) {}\n' +
    '    if (hasIn && hasOut && tOut > tIn) {\n' +
    '      popD = Math.min(popD, Math.max(0.02, (tOut - tIn) * 0.45));\n' +
    '    }\n' +
    '    var fIn = 1, fOut = 1;\n' +
    '    if (hasIn) {\n' +
    '      if (time <= tIn) {\n' +
    '        fIn = 0;\n' +
    '      } else if (time < tIn + popD) {\n' +
    '        var uIn = (time - tIn) / popD;\n' +
    (mode === 'opacity'
      ? '        fIn = Math.min(1, uIn / 0.45);\n'
      : '        if (uIn < 0.68) { var a = uIn / 0.68; fIn = (1 - Math.pow(1 - a, 3)) * 1.14; }\n' +
        '        else { var b = (uIn - 0.68) / 0.32; fIn = 1.14 - 0.14 * (b * b * (3 - 2 * b)); }\n') +
    '      }\n' +
    '    }\n' +
    '    if (hasOut && (!hasIn || tOut > tIn)) {\n' +
    '      if (time >= tOut) {\n' +
    '        fOut = 0;\n' +
    '      } else if (time > tOut - popD) {\n' +
    '        var uOut = (tOut - time) / popD;\n' +
    (mode === 'opacity'
      ? '        fOut = Math.min(1, uOut / 0.85);\n'
      : '        fOut = uOut * uOut * (3 - 2 * uOut);\n') +
    '      }\n' +
    '    }\n' +
    '    animVal = ' + (mode === 'opacity' ? '(fIn * fOut * 100)' : '(fIn * fOut)') + ';\n' +
    '  }\n' +
    '}\n'
  );
}

function opengeoAddSpatialPin(compId, lat, lng, name, options) {
  options = options || {};
  var comp = ensureComp(compId);
  if (!comp) return 'error: comp not found';
  if (typeof lat !== 'number' || typeof lng !== 'number' || !isFinite(lat) || !isFinite(lng)) return 'error: invalid pin coordinates';
  var mapLayer = findLayerByComment(comp, 'opengeo:controller');
  if (!mapLayer || !mapLayer.source) return 'error: OpenGeo map controller layer not found';

  return withUndoGroup('OpenGeo: Add Spatial Pin', function() {
    try {
      var mapLayerName = (typeof opengeoVectorEscapeExpressionString === 'function')
        ? opengeoVectorEscapeExpressionString(mapLayer.name)
        : String(mapLayer.name).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '').replace(/\n/g, ' ');
      var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
      
      var pin = comp.layers.addNull();
      pin.name = name || 'Spatial Pin';
      var cleanPinId = options.featureId
        ? String(options.featureId).replace(/[^A-Za-z0-9._-]/g, '-').substring(0, 160)
        : '';
      pin.comment = cleanPinId
        ? ('opengeo:pin:' + lat + ',' + lng + ';id=' + cleanPinId)
        : ('opengeo:pin:' + lat + ',' + lng);
      pin.threeDLayer = true;

      var markerColor = opengeoParseRgbColor(options.color, [0.078, 0.45, 0.9, 1]);
      var animateMarkers = options.animateMarkers !== false;
      var popDuration = isFinite(Number(options.popDuration))
        ? Math.max(0.05, Math.min(3.0, Number(options.popDuration)))
        : 0.35;
      var pinDuration = isFinite(Number(options.pinDuration))
        ? Math.max(0.5, Math.min(60.0, Number(options.pinDuration)))
        : 4.0;
      var autoShy = options.autoShy !== false;

      // Add interactive Effect Controls to the Pin Null
      var effects = pin.property('ADBE Effect Parade');
      if (effects) {
        var showPinCtrl = effects.addProperty('ADBE Checkbox Control');
        showPinCtrl.name = 'Show Pin';
        showPinCtrl.property(1).setValue(1);

        var latCtrl = effects.addProperty('ADBE Angle Control');
        latCtrl.name = 'Latitude';
        latCtrl.property(1).setValue(lat);

        var lonCtrl = effects.addProperty('ADBE Angle Control');
        lonCtrl.name = 'Longitude';
        lonCtrl.property(1).setValue(lng);

        var sizeCtrl = effects.addProperty('ADBE Slider Control');
        sizeCtrl.name = 'Size';
        sizeCtrl.property(1).setValue(typeof options.scale === 'number' ? options.scale : 100);

        var colorCtrl = effects.addProperty('ADBE Color Control');
        colorCtrl.name = 'Marker Color';
        colorCtrl.property(1).setValue(markerColor);

        var useMarkersCtrl = effects.addProperty('ADBE Checkbox Control');
        useMarkersCtrl.name = 'Use IN/OUT Markers';
        useMarkersCtrl.property(1).setValue(animateMarkers ? 1 : 0);

        var popDurCtrl = effects.addProperty('ADBE Slider Control');
        popDurCtrl.name = 'Pop Duration (s)';
        popDurCtrl.property(1).setValue(popDuration);

        var keepCtrl = effects.addProperty('ADBE Checkbox Control');
        keepCtrl.name = 'Maintain Screen Size';
        keepCtrl.property(1).setValue(options.maintainScreenSize !== false ? 1 : 0);

        var orientCtrl = effects.addProperty('ADBE Checkbox Control');
        orientCtrl.name = 'Auto-Orient to Camera';
        orientCtrl.property(1).setValue(options.autoOrient !== false ? 1 : 0);

        var uprightCtrl = effects.addProperty('ADBE Checkbox Control');
        uprightCtrl.name = 'Stand Upright 90';
        uprightCtrl.property(1).setValue(options.standUpright === true ? 1 : 0);

        var altCtrl = effects.addProperty('ADBE Slider Control');
        altCtrl.name = 'Altitude (Z)';
        altCtrl.property(1).setValue(typeof options.altitude === 'number' ? options.altitude : 0);

        var offsetCtrl = effects.addProperty('ADBE Point Control');
        offsetCtrl.name = 'Label Offset';
        var defOffset = (options.labelOffset && options.labelOffset.length >= 2) ? options.labelOffset : [0, -45];
        offsetCtrl.property(1).setValue(defOffset);
      }

      // Always place interactive IN and OUT markers on the Pin Control Null
      var tPinIn = Math.max(0, Number(comp.time) || 0);
      var tPinOut = tPinIn + pinDuration;
      if (typeof opengeoVectorAddInOutMarkers === 'function') {
        opengeoVectorAddInOutMarkers(pin, tPinIn, tPinOut);
      } else {
        try {
          var pinMProp = opengeoProp(pin, 'ADBE Marker', 'Marker');
          if (pinMProp && typeof MarkerValue !== 'undefined') {
            var mIn = new MarkerValue('IN');
            mIn.duration = 0;
            try { mIn.label = 9; } catch (lInE) {}
            pinMProp.setValueAtTime(tPinIn, mIn);
            var mOut = new MarkerValue('OUT');
            mOut.duration = 0;
            try { mOut.label = 11; } catch (lOutE) {}
            pinMProp.setValueAtTime(tPinOut, mOut);
          }
        } catch (pinMkErr) {}
      }

      var resolveCtrlPreamble =
        'var ctrl = null;\n' +
        'try {\n' +
        '  var cand = thisComp.layer("' + mapLayerName + '");\n' +
        '  if (cand && cand.effect("Latitude") && cand.effect("Longitude") && cand.effect("Zoom")) { ctrl = cand; }\n' +
        '} catch(e) { /* layer lookup fallback */ }\n' +
        'if (!ctrl) {\n' +
        '  for (var i = 1; i <= thisComp.numLayers; i++) {\n' +
        '    try {\n' +
        '      var l = thisComp.layer(i);\n' +
        '      if (l && l.effect("Latitude") && l.effect("Longitude") && l.effect("Zoom")) { ctrl = l; break; }\n' +
        '    } catch(err) { /* layer scan fallback */ }\n' +
        '  }\n' +
        '}\n';

      // Generate the position expression referencing the map controller and Pin's own controls
      opengeoTransformProp(pin, 'ADBE Position', 'Position').expression =
        resolveCtrlPreamble +
        'if (!ctrl) { value; } else {\n' +
        '  var pinLat = ' + lat + ';\n' +
        '  var pinLng = ' + lng + ';\n' +
        '  try { pinLat = effect("Latitude")(1).value; } catch(eLat) {}\n' +
        '  try { pinLng = effect("Longitude")(1).value; } catch(eLon) {}\n' +
        '  pinLat = Math.max(-85.05112878, Math.min(85.05112878, pinLat));\n' +
        '  pinLng = ((((pinLng + 180) % 360) + 360) % 360) - 180;\n' +
        '  var sinLat = Math.sin(pinLat * 0.017453292519943295);\n' +
        '  var worldX = ((pinLng + 180) / 360) * 262144;\n' +
        '  var worldY = ((1 - Math.log((1 + sinLat) / (1 - sinLat)) / (2 * Math.PI)) / 2) * 262144;\n' +
        '  try {\n' +
        '    var myTime = time;\n' +
        '    var ctrlLatEff = ctrl.effect("Latitude")(1);\n' +
        '    var ctrlLonEff = ctrl.effect("Longitude")(1);\n' +
        '    var ctrlZoomEff = ctrl.effect("Zoom")(1);\n' +
        opengeoBuildCameraFollowExpression({
          latVar: 'ctrlLatEff',
          lonVar: 'ctrlLonEff',
          zoomVar: 'ctrlZoomEff',
          timeVar: 'myTime',
          mapSizeValue: 262144
        }) +
        '    var zoom = Math.max(0, Math.min(' + maxZ + ', currentZoom));\n' +
        '    var camX = ((worldPos[0] % mapSize) + mapSize) % mapSize;\n' +
        '    var camY = worldPos[1];\n' +
        '    var s = (Math.pow(2, zoom) * 256) / mapSize;\n' +
        '    var ctrlPos = ctrl.transform.position;\n' +
        '    var ctrlZ = (ctrlPos && ctrlPos.length > 2) ? ctrlPos[2] : 0;\n' +
        '    var dx = worldX - camX;\n' +
        '    if (dx > mapSize / 2) dx -= mapSize;\n' +
        '    else if (dx < -mapSize / 2) dx += mapSize;\n' +
        '    var alt = 0;\n' +
        '    try { alt = effect("Altitude (Z)")(1).value; } catch(eAlt) {}\n' +
        '    var zOff = -(alt !== 0 ? alt : 2);\n' +
        '    var basePos = [ctrlPos[0] + dx * s, ctrlPos[1] + (worldY - camY) * s, ctrlZ + zOff];\n' +
        '    var aoPin = 0, suPin = 0;\n' +
        '    try { aoPin = effect("Auto-Orient to Camera")(1).value; } catch(eAoP) {}\n' +
        '    try { suPin = effect("Stand Upright 90")(1).value; } catch(eSuP) {}\n' +
        '    var zLift = 0;\n' +
        '    var pinScaleFactor = 1;\n' +
        '    try { pinScaleFactor = Math.max(0.1, Math.abs(effect("Size")(1).value) / 100); } catch(eSzP) {}\n' +
        '    if (suPin == 1) {\n' +
        '      zLift = (18 * pinScaleFactor) + 4;\n' +
        '    } else if (aoPin == 1) {\n' +
        '      var pDeg = 0;\n' +
        '      var hasPinPitch = false;\n' +
        '      try { var rpPin = ctrl.effect("Resolved Pitch")(1).value; if (typeof rpPin === "number" && isFinite(rpPin)) { pDeg = rpPin; hasPinPitch = true; } } catch(eRpP) {}\n' +
        '      if (!hasPinPitch) {\n' +
        '        try {\n' +
        '          var camP = thisComp.activeCamera;\n' +
        '          if (camP) {\n' +
        '            var cf = camP.toWorldVec([0, 0, 1]);\n' +
        '            var ch = Math.sqrt(cf[0] * cf[0] + cf[1] * cf[1]);\n' +
        '            if (cf[2] > 0.0001 || ch > 0.0001) { pDeg = Math.atan2(ch, Math.max(0.0001, cf[2])) * 57.29577951308232; hasPinPitch = true; }\n' +
        '          }\n' +
        '        } catch(eCamP) {}\n' +
        '      }\n' +
        '      if (!hasPinPitch) { try { pDeg = ctrl.effect("Pitch")(1).value; } catch(eMp) {} }\n' +
        '      var radP = Math.max(0, Math.min(89, pDeg)) * 0.017453292519943295;\n' +
        '      zLift = (18 * pinScaleFactor * Math.sin(radP)) + 4;\n' +
        '    }\n' +
        '    [basePos[0], basePos[1], basePos[2] - zLift];\n' +
        '  } catch(pinErr) { value; }\n' +
        '}';

      // Scale expression supporting Constant Screen Size vs World Scale with map zoom
      var baseZoom = 6;
      try {
        var mapFx = mapLayer.property('ADBE Effect Parade');
        var mapZoomFx = mapFx ? mapFx.property('Zoom') : null;
        if (mapZoomFx && mapZoomFx.property(1)) {
          baseZoom = Math.round(Number(mapZoomFx.property(1).value));
          if (!isFinite(baseZoom)) baseZoom = 6;
        }
      } catch (zErr) {
        /* zoom effect lookup fallback */
      }

      opengeoTransformProp(pin, 'ADBE Scale', 'Scale').expression =
        opengeoPinBuildMarkerAnimExprBlock('', 'scale') +
        'var baseScale = 100;\n' +
        'var maintain = 1;\n' +
        'try { baseScale = effect("Size")(1).value; } catch(eSz) {}\n' +
        'try { maintain = effect("Maintain Screen Size")(1).value; } catch(eM) {}\n' +
        'var effScale = baseScale * animVal;\n' +
        'if (maintain == 1) {\n' +
        '  var cam = null;\n' +
        '  try { cam = thisComp.activeCamera; } catch(eCam) {}\n' +
        '  if (cam && cam.active) {\n' +
        '    var camPos = cam.toWorld([0,0,0]);\n' +
        '    var myPos = toWorld(anchorPoint);\n' +
        '    var dist = length(myPos, camPos);\n' +
        '    var refDist = 1874;\n' +
        '    try { if (cam.cameraOption && cam.cameraOption.zoom) refDist = cam.cameraOption.zoom.value; } catch(eOpt) {}\n' +
        '    var mult = dist / Math.max(1, refDist);\n' +
        '    var sc = effScale * mult;\n' +
        '    [sc, sc, sc];\n' +
        '  } else {\n' +
        '    [effScale, effScale, effScale];\n' +
        '  }\n' +
        '} else {\n' +
        resolveCtrlPreamble +
        '  if (!ctrl) {\n' +
        '    [effScale, effScale, effScale];\n' +
        '  } else {\n' +
        '    try {\n' +
        '      var curZ = ctrl.effect("Zoom")(1).value;\n' +
        '      var zFactor = Math.pow(2, curZ - ' + baseZoom + ');\n' +
        '      var sc = effScale * zFactor;\n' +
        '      [sc, sc, sc];\n' +
        '    } catch(eScaleZ) { [effScale, effScale, effScale]; }\n' +
        '  }\n' +
        '}';

      // Orientation expression for 3D Camera Billboarding
      opengeoTransformProp(pin, 'ADBE Orientation', 'Orientation').expression =
        'var autoOrient = 0, standUp = 0;\n' +
        'try { autoOrient = effect("Auto-Orient to Camera")(1).value; } catch(eAo) {}\n' +
        'try { standUp = effect("Stand Upright 90")(1).value; } catch(eSu) {}\n' +
        'if (standUp == 1 || autoOrient == 1) {\n' +
        '  var b = 0;\n' +
        '  var hasBearing = false;\n' +
        resolveCtrlPreamble +
        '  if (ctrl) { try { var rbPin = ctrl.effect("Resolved Bearing")(1).value; if (typeof rbPin === "number" && isFinite(rbPin)) { b = rbPin; hasBearing = true; } } catch(eRbP) {} }\n' +
        '  if (!hasBearing) {\n' +
        '    try {\n' +
        '      var camB = thisComp.activeCamera;\n' +
        '      if (camB) { var cr = camB.toWorldVec([1, 0, 0]); b = Math.atan2(cr[1], cr[0]) * 57.29577951308232; hasBearing = true; }\n' +
        '    } catch(eCamB) {}\n' +
        '  }\n' +
        '  if (!hasBearing) {\n' +
        '    try {\n' +
        '      var orb = thisComp.layer("OpenGeo Camera Orbit");\n' +
        '      if (orb) { b = orb.transform.zRotation.value; hasBearing = true; }\n' +
        '    } catch(eOrb) {}\n' +
        '  }\n' +
        '  if (!hasBearing && ctrl) { try { b = ctrl.effect("Bearing")(1).value; } catch(eB) {} }\n' +
        '  [0, 0, ((b % 360) + 360) % 360];\n' +
        '} else { value; }';

      opengeoTransformProp(pin, 'ADBE Rotate X', 'X Rotation').expression =
        'var autoOrient = 0, standUp = 0;\n' +
        'try { autoOrient = effect("Auto-Orient to Camera")(1).value; } catch(eAo) {}\n' +
        'try { standUp = effect("Stand Upright 90")(1).value; } catch(eSu) {}\n' +
        'if (standUp == 1) {\n' +
        '  90;\n' +
        '} else if (autoOrient == 1) {\n' +
        '  var p = 0;\n' +
        '  var hasPitch = false;\n' +
        resolveCtrlPreamble +
        '  if (ctrl) { try { var rpX = ctrl.effect("Resolved Pitch")(1).value; if (typeof rpX === "number" && isFinite(rpX)) { p = rpX; hasPitch = true; } } catch(eRpX) {} }\n' +
        '  if (!hasPitch) {\n' +
        '    try {\n' +
        '      var camP = thisComp.activeCamera;\n' +
        '      if (camP) {\n' +
        '        var cf = camP.toWorldVec([0, 0, 1]);\n' +
        '        var ch = Math.sqrt(cf[0] * cf[0] + cf[1] * cf[1]);\n' +
        '        if (cf[2] > 0.0001 || ch > 0.0001) { p = Math.atan2(ch, Math.max(0.0001, cf[2])) * 57.29577951308232; hasPitch = true; }\n' +
        '      }\n' +
        '    } catch(eCamP) {}\n' +
        '  }\n' +
        '  if (!hasPitch && ctrl) { try { p = ctrl.effect("Pitch")(1).value; } catch(eP) {} }\n' +
        '  Math.max(0, Math.min(89, p));\n' +
        '} else { value; }';

      var pinSubLayers = [];
      var childOpacityExpr = opengeoPinBuildMarkerAnimExprBlock('parent.', 'opacity') + 'animVal;';

      // Attach Built-in Vector Shape Graphic Marker
      if (options.attachGraphic !== false) {
        try {
          var marker = comp.layers.addShape();
          marker.name = (name || 'Spatial Pin') + ' Marker';
          if (cleanPinId) marker.comment = 'opengeo:pin_child:' + cleanPinId + ':marker';
          marker.threeDLayer = true;
          marker.parent = pin;
          opengeoTransformProp(marker, 'ADBE Position', 'Position').setValue([0, 0, 0]);
          opengeoTransformProp(marker, 'ADBE Opacity', 'Opacity').expression = childOpacityExpr;

          var contents = marker.property("ADBE Root Vectors Group") || marker.property("Contents") || marker.property(2);
          if (contents) {
            // Group 1: Outer Marker Ring
            var outerGroup = contents.addProperty("ADBE Vector Group");
            outerGroup.name = "Pin Ring";
            var outerContents = outerGroup.property("ADBE Vectors Group") || outerGroup.property("Contents") || outerGroup.property(2);

            var outerEllipse = outerContents.addProperty("ADBE Vector Shape - Ellipse");
            outerEllipse.property("ADBE Vector Ellipse Size").setValue([26, 26]);

            var outerStroke = outerContents.addProperty("ADBE Vector Graphic - Stroke");
            outerStroke.property("ADBE Vector Stroke Color").setValue([1, 1, 1, 1]);
            outerStroke.property("ADBE Vector Stroke Width").setValue(2.5);

            var outerFill = outerContents.addProperty("ADBE Vector Graphic - Fill");
            var outerFillColorProp = outerFill.property("ADBE Vector Fill Color");
            outerFillColorProp.setValue(markerColor);
            try {
              outerFillColorProp.expression = 'try { parent.effect("Marker Color")(1).value; } catch(e) { value; }';
            } catch (fcExprErr) {}

            // Group 2: Inner Core Dot
            var innerGroup = contents.addProperty("ADBE Vector Group");
            innerGroup.name = "Core Dot";
            var innerContents = innerGroup.property("ADBE Vectors Group") || innerGroup.property("Contents") || innerGroup.property(2);

            var innerEllipse = innerContents.addProperty("ADBE Vector Shape - Ellipse");
            innerEllipse.property("ADBE Vector Ellipse Size").setValue([9, 9]);

            var innerFill = innerContents.addProperty("ADBE Vector Graphic - Fill");
            innerFill.property("ADBE Vector Fill Color").setValue([1, 1, 1, 1]);
          }
          pinSubLayers.push(marker);
        } catch (markerErr) {
          hError('addSpatialPin marker: ' + markerErr.toString());
        }
      }

      // Attach Built-in Styled Text Label
      if (options.attachLabel !== false) {
        try {
          var textLayer = comp.layers.addText(name || 'Pin Label');
          textLayer.name = (name || 'Spatial Pin') + ' Label';
          if (cleanPinId) textLayer.comment = 'opengeo:pin_child:' + cleanPinId + ':label';
          textLayer.parent = pin;
          textLayer.threeDLayer = true;
          try {
            opengeoTransformProp(textLayer, 'ADBE Anchor Point', 'Anchor Point').expression =
              'try { var r = sourceRectAtTime(time, false); [r.left + r.width / 2, r.top + r.height / 2, 0]; } catch(e) { value; }';
          } catch (pinAnchorErr) { /* anchor fallback */ }
          opengeoTransformProp(textLayer, 'ADBE Position', 'Position').expression =
            'try { var off = parent.effect("Label Offset")(1).value; [off[0], off[1], 0]; } catch(e) { [0, -45, 0]; }';
          opengeoTransformProp(textLayer, 'ADBE Opacity', 'Opacity').expression = childOpacityExpr;

          var sourceText = opengeoProp(opengeoProp(textLayer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || textLayer.property('Source Text');
          if (sourceText) {
            var textDoc = sourceText.value;
            textDoc.fontSize = 30;
            textDoc.fillColor = [1, 1, 1];
            textDoc.applyFill = true;
            try {
              textDoc.justification = ParagraphJustification.CENTER_JUSTIFY;
            } catch (jErr) {
              /* text justification property fallback */
            }
            sourceText.setValue(textDoc);
          }
          pinSubLayers.push(textLayer);
        } catch (textErr) {
          hError('addSpatialPin text: ' + textErr.toString());
        }
      }

      // Attach Any Selected AE Layers to the Pin Null
      if (options.attachSelected === true) {
        try {
          var selected = comp.selectedLayers;
          if (selected && selected.length > 0) {
            for (var sIdx = 0; sIdx < selected.length; sIdx++) {
              try {
                var sel = selected[sIdx];
                if (!sel || sel === pin) continue;
                sel.threeDLayer = true;
                sel.parent = pin;
                if (options.zeroSelectedOffset) {
                  var selPos = opengeoTransformProp(sel, 'ADBE Position', 'Position');
                  if (selPos && selPos.numKeys === 0) selPos.setValue([0, 0, 0]);
                }
              } catch (selItemErr) {}
            }
          }
        } catch (selErr) {
          hError('addSpatialPin attachSelected: ' + selErr.toString());
        }
      }

      // Apply unified AE timeline hygiene: keep Pin Control Null visible, shy generated sub-layers
      if (typeof opengeoVectorApplyTimelineHygiene === 'function') {
        opengeoVectorApplyTimelineHygiene(comp, null, [pin], {
          type: 'pin',
          pinId: cleanPinId,
          aeLabelColorIndex: options.aeLabelColorIndex,
          autoShy: autoShy,
          subLayers: pinSubLayers
        });
      } else {
        var pinLblIdx = isFinite(Number(options.aeLabelColorIndex)) ? Math.max(1, Math.min(16, Math.round(Number(options.aeLabelColorIndex)))) : 10;
        try { pin.label = pinLblIdx; pin.shy = false; } catch (pLblE) {}
        for (var psI = 0; psI < pinSubLayers.length; psI++) {
          try { pinSubLayers[psI].label = pinLblIdx; pinSubLayers[psI].shy = autoShy; } catch (subLblE) {}
        }
        if (autoShy) {
          try { comp.hideShyLayers = true; } catch (cShyE) {}
        }
      }

      comp.openInViewer();
      return String(pin.id !== undefined ? pin.id : pin.index);
    } catch (e) {
      hError('addSpatialPin: ' + e.toString());
      return 'error: ' + e.toString();
    }
  });
}

// Register spatial pin helpers on $._opengeo namespace
$._opengeo.spatialPin = {
  parseRgbColor: opengeoParseRgbColor,
  addSpatialPin: opengeoAddSpatialPin
};
