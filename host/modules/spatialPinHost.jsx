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
        var defOffset = (options.labelOffset && options.labelOffset.length >= 2) ? options.labelOffset : [0, -76];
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

      // Attach Built-in Vector Shape Graphic Marker (Teardrop Map Pin matching Pin Studio + extensible iconStyle)
      if (options.attachGraphic !== false) {
        try {
          var marker = comp.layers.addShape();
          marker.name = (name || 'Spatial Pin') + ' Marker';
          if (cleanPinId) marker.comment = 'opengeo:pin_child:' + cleanPinId + ':marker';
          marker.threeDLayer = true;
          marker.parent = pin;
          opengeoTransformProp(marker, 'ADBE Position', 'Position').setValue([0, 0, 0]);
          opengeoTransformProp(marker, 'ADBE Opacity', 'Opacity').expression = childOpacityExpr;

          var contents = marker.property('ADBE Root Vectors Group') || marker.property('Contents') || marker.property(2);
          if (contents) {
            var pinRimCol = opengeoParseRgbColor(options.strokeColor, [1, 1, 1, 1]);
            opengeoPinBuildMarkerGeometry(contents, options.iconStyle || 'teardrop', markerColor, pinRimCol);
          }
          pinSubLayers.push(marker);
        } catch (markerErr) {
          hError('addSpatialPin marker: ' + markerErr.toString());
        }
      }

      // Attach Built-in Styled Text Label + Sharp Dark Callout Box matching Pin Studio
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
            'try { var off = parent.effect("Label Offset")(1).value; [off[0], off[1], -0.5]; } catch(e) { [0, -76, -0.5]; }';
          opengeoTransformProp(textLayer, 'ADBE Opacity', 'Opacity').expression = childOpacityExpr;

          var plateBgRgb = opengeoParseRgbColor(options.plateBg, [0.043, 0.059, 0.09, 1]);
          var plateTextRgb = opengeoParseRgbColor(options.plateText, [1, 1, 1, 1]);
          var sourceText = opengeoProp(opengeoProp(textLayer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || textLayer.property('Source Text');
          if (sourceText) {
            var textDoc = sourceText.value;
            textDoc.fontSize = 20;
            textDoc.fillColor = [plateTextRgb[0], plateTextRgb[1], plateTextRgb[2]];
            textDoc.applyFill = true;
            try { textDoc.fauxBold = true; } catch (fbErr) {}
            try {
              textDoc.justification = ParagraphJustification.CENTER_JUSTIFY;
            } catch (jErr) {
              /* text justification property fallback */
            }
            sourceText.setValue(textDoc);
          }
          pinSubLayers.push(textLayer);

          // Dynamic callout plate (delegates to unified Label Engine when options.labelProfile is provided)
          try {
            var labelBg = null;
            if (typeof opengeoLabelAttachToTextLayer === 'function' && options.labelProfile) {
              labelBg = opengeoLabelAttachToTextLayer(comp, textLayer, {
                category: 'location',
                bgComment: cleanPinId ? ('opengeo:pin_child:' + cleanPinId + ':label_bg') : '',
                bgName: (name || 'Spatial Pin') + ' Label BG',
                profile: options.labelProfile,
                plateBg: plateBgRgb,
                plateText: plateTextRgb,
                accentColor: markerColor,
                borderColor: markerColor,
                addMarkers: false,
                applyOwnMotion: false
              });
              if (labelBg) pinSubLayers.push(labelBg);
            } else {
              labelBg = comp.layers.addShape();
              if (labelBg) {
              labelBg.name = (name || 'Spatial Pin') + ' Label BG';
              if (cleanPinId) labelBg.comment = 'opengeo:pin_child:' + cleanPinId + ':label_bg';
              labelBg.threeDLayer = true;
              labelBg.parent = textLayer;
              try { if (typeof labelBg.moveAfter === 'function') labelBg.moveAfter(textLayer); } catch (bgMvErr) {}
              try { opengeoTransformProp(labelBg, 'ADBE Anchor Point', 'Anchor Point').setValue([0, 0, 0]); } catch (bgaErr) {}
              opengeoTransformProp(labelBg, 'ADBE Position', 'Position').setValue([0, 0, 1.5]);
              opengeoTransformProp(labelBg, 'ADBE Scale', 'Scale').setValue([100, 100, 100]);
              try { opengeoTransformProp(labelBg, 'ADBE Orientation', 'Orientation').setValue([0, 0, 0]); } catch (bgoErr) {}
              try { opengeoTransformProp(labelBg, 'ADBE Rotate X', 'X Rotation').setValue(0); } catch (bgrxErr) {}
              try { opengeoTransformProp(labelBg, 'ADBE Rotate Y', 'Y Rotation').setValue(0); } catch (bgryErr) {}
              try { opengeoTransformProp(labelBg, 'ADBE Rotate Z', 'Z Rotation').setValue(0); } catch (bgrzErr) {}
              opengeoTransformProp(labelBg, 'ADBE Opacity', 'Opacity').expression = 'try { parent.transform.opacity; } catch(e) { 100; }';

              var bgContents = labelBg.property('ADBE Root Vectors Group') || labelBg.property('Contents') || labelBg.property(2);
              if (bgContents) {
                var bgGrp = bgContents.addProperty('ADBE Vector Group');
                bgGrp.name = 'Label Box';
                var bgC = bgGrp.property('ADBE Vectors Group') || bgGrp.property('Contents') || bgGrp.property(2);

                var bgRect = bgC.addProperty('ADBE Vector Shape - Rect');
                if (bgRect) {
                  var rSz = bgRect.property('ADBE Vector Rect Size') || bgRect.property(2);
                  var rPos = bgRect.property('ADBE Vector Rect Position') || bgRect.property(3);
                  var rRnd = bgRect.property('ADBE Vector Rect Roundness') || bgRect.property(4);
                  if (rSz) {
                    rSz.expression =
                      'try { var r = parent.sourceRectAtTime(time, false); [Math.max(40, r.width + 24), Math.max(24, r.height + 14)]; } catch(e) { [120, 34]; }';
                  }
                  if (rPos) {
                    rPos.expression =
                      'try { var r = parent.sourceRectAtTime(time, false); [r.left + r.width / 2, r.top + r.height / 2]; } catch(e) { [0, 0]; }';
                  }
                  if (rRnd) rRnd.setValue(0);
                }

                var bgStroke = bgC.addProperty('ADBE Vector Graphic - Stroke');
                if (bgStroke) {
                  var bsCol = bgStroke.property('ADBE Vector Stroke Color') || bgStroke.property(3);
                  if (bsCol) {
                    bsCol.setValue(markerColor);
                    try { bsCol.expression = 'try { parent.parent.effect("Marker Color")(1).value; } catch(e) { value; }'; } catch (bsExprErr) {}
                  }
                  var bsW = bgStroke.property('ADBE Vector Stroke Width') || bgStroke.property(5);
                  if (bsW) bsW.setValue(2);
                }

                var bgFill = bgC.addProperty('ADBE Vector Graphic - Fill');
                if (bgFill) {
                  var bfCol = bgFill.property('ADBE Vector Fill Color') || bgFill.property(4);
                  if (bfCol) bfCol.setValue(plateBgRgb);
                  var bfOp = bgFill.property('ADBE Vector Fill Opacity') || bgFill.property(5);
                  if (bfOp) bfOp.setValue(92);
                }
              }
              pinSubLayers.push(labelBg);
              }
            }
          } catch (labelBgErr) {
            hError('addSpatialPin labelBg: ' + labelBgErr.toString());
          }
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

function opengeoPinBuildMarkerGeometry(contents, iconStyle, markerColor, rimStrokeColor) {
  var style = String(iconStyle || 'teardrop');
  var rimCol = (rimStrokeColor instanceof Array && rimStrokeColor.length >= 3)
    ? [rimStrokeColor[0], rimStrokeColor[1], rimStrokeColor[2], 1]
    : [1, 1, 1, 1];
  var liveColorExpr = 'try { parent.effect("Marker Color")(1).value; } catch(e) { value; }';
  var contrastDotExpr =
    'var c = [0.078, 0.45, 0.9, 1];\n' +
    'try { c = parent.effect("Marker Color")(1).value; } catch(e) {}\n' +
    'var lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];\n' +
    'lum > 0.85 ? [0.10, 0.12, 0.16, 1] : [1, 1, 1, 1];';

  if (style === 'classic-dot') {
    // Legacy flat circle dot (kept for backward-compatible icon library)
    var coreGrp = contents.addProperty('ADBE Vector Group');
    coreGrp.name = 'Core Dot';
    var coreC = coreGrp.property('ADBE Vectors Group') || coreGrp.property('Contents') || coreGrp.property(2);
    var coreEll = coreC.addProperty('ADBE Vector Shape - Ellipse');
    coreEll.property('ADBE Vector Ellipse Size').setValue([9, 9]);
    var coreFill = coreC.addProperty('ADBE Vector Graphic - Fill');
    coreFill.property('ADBE Vector Fill Color').setValue([1, 1, 1, 1]);

    var ringGrp = contents.addProperty('ADBE Vector Group');
    ringGrp.name = 'Pin Ring';
    var ringC = ringGrp.property('ADBE Vectors Group') || ringGrp.property('Contents') || ringGrp.property(2);
    var ringEll = ringC.addProperty('ADBE Vector Shape - Ellipse');
    ringEll.property('ADBE Vector Ellipse Size').setValue([26, 26]);
    var ringStr = ringC.addProperty('ADBE Vector Graphic - Stroke');
    ringStr.property('ADBE Vector Stroke Color').setValue(rimCol);
    ringStr.property('ADBE Vector Stroke Width').setValue(2.5);
    var ringFill = ringC.addProperty('ADBE Vector Graphic - Fill');
    var ringFillCol = ringFill.property('ADBE Vector Fill Color');
    ringFillCol.setValue(markerColor);
    try { ringFillCol.expression = liveColorExpr; } catch (rExprErr) {}
    return;
  }

  // Default: 'teardrop' - Exact Pin Studio map-pin icon (bottom-up AE shape render order: Group 1 = front-most)
  // Group 1 (Front-most): White Inner Dot centered in teardrop head [0, -34]
  var dotGrp = contents.addProperty('ADBE Vector Group');
  dotGrp.name = 'Pin Inner Dot';
  var dotC = dotGrp.property('ADBE Vectors Group') || dotGrp.property('Contents') || dotGrp.property(2);
  var dotEll = dotC.addProperty('ADBE Vector Shape - Ellipse');
  if (dotEll) {
    if (dotEll.property('ADBE Vector Ellipse Size')) dotEll.property('ADBE Vector Ellipse Size').setValue([13, 13]);
    if (dotEll.property('ADBE Vector Ellipse Position')) dotEll.property('ADBE Vector Ellipse Position').setValue([0, -34]);
  }
  var dotFill = dotC.addProperty('ADBE Vector Graphic - Fill');
  if (dotFill) {
    var dotCol = dotFill.property('ADBE Vector Fill Color') || dotFill.property(4);
    if (dotCol) {
      dotCol.setValue([1, 1, 1, 1]);
      try { dotCol.expression = contrastDotExpr; } catch (dcExprErr) {}
    }
  }

  // Group 2: Teardrop Pin Body (sharp tip pinned at [0, 0], head center [0, -34], radius 17.5)
  var bodyGrp = contents.addProperty('ADBE Vector Group');
  bodyGrp.name = 'Pin Teardrop';
  var bodyC = bodyGrp.property('ADBE Vectors Group') || bodyGrp.property('Contents') || bodyGrp.property(2);
  var pinPath = bodyC.addProperty('ADBE Vector Shape - Group');
  if (pinPath && pinPath.property('ADBE Vector Shape') && typeof Shape !== 'undefined') {
    var shp = new Shape();
    shp.vertices = [
      [0, 0],
      [-17.5, -34],
      [0, -51.5],
      [17.5, -34]
    ];
    shp.inTangents = [
      [7.5, -10.0],
      [0, 12.5],
      [-9.665, 0],
      [0, -9.665]
    ];
    shp.outTangents = [
      [-7.5, -10.0],
      [0, -9.665],
      [9.665, 0],
      [0, 12.5]
    ];
    shp.closed = true;
    pinPath.property('ADBE Vector Shape').setValue(shp);
  }
  var bodyStr = bodyC.addProperty('ADBE Vector Graphic - Stroke');
  if (bodyStr) {
    var bsCol = bodyStr.property('ADBE Vector Stroke Color') || bodyStr.property(3);
    if (bsCol) bsCol.setValue(rimCol);
    var bsW = bodyStr.property('ADBE Vector Stroke Width') || bodyStr.property(5);
    if (bsW) bsW.setValue(3.2);
    try {
      var bsJoin = bodyStr.property('ADBE Vector Stroke Line Join');
      if (bsJoin) bsJoin.setValue(2); // Round join keeps sharp tip clean
    } catch (joinErr) {}
  }
  var bodyFill = bodyC.addProperty('ADBE Vector Graphic - Fill');
  if (bodyFill) {
    var bfCol = bodyFill.property('ADBE Vector Fill Color') || bodyFill.property(4);
    if (bfCol) {
      bfCol.setValue(markerColor);
      try { bfCol.expression = liveColorExpr; } catch (bfExprErr) {}
    }
  }

  // Group 3: Ground Halo Ring around tip [0, 0]
  var haloGrp = contents.addProperty('ADBE Vector Group');
  haloGrp.name = 'Ground Halo Ring';
  var haloC = haloGrp.property('ADBE Vectors Group') || haloGrp.property('Contents') || haloGrp.property(2);
  var haloEll = haloC.addProperty('ADBE Vector Shape - Ellipse');
  if (haloEll) {
    if (haloEll.property('ADBE Vector Ellipse Size')) haloEll.property('ADBE Vector Ellipse Size').setValue([46, 46]);
    if (haloEll.property('ADBE Vector Ellipse Position')) haloEll.property('ADBE Vector Ellipse Position').setValue([0, 0]);
  }
  var haloStr = haloC.addProperty('ADBE Vector Graphic - Stroke');
  if (haloStr) {
    var hsCol = haloStr.property('ADBE Vector Stroke Color') || haloStr.property(3);
    if (hsCol) {
      hsCol.setValue(markerColor);
      try { hsCol.expression = liveColorExpr; } catch (hsExprErr) {}
    }
    var hsOp = haloStr.property('ADBE Vector Stroke Opacity') || haloStr.property(4);
    if (hsOp) hsOp.setValue(50);
    var hsW = haloStr.property('ADBE Vector Stroke Width') || haloStr.property(5);
    if (hsW) hsW.setValue(2.6);
  }

  // Group 4 (Back-most): Ground Contact Shadow directly beneath pin tip [0, 2]
  var shadGrp = contents.addProperty('ADBE Vector Group');
  shadGrp.name = 'Ground Shadow';
  var shadC = shadGrp.property('ADBE Vectors Group') || shadGrp.property('Contents') || shadGrp.property(2);
  var shadEll = shadC.addProperty('ADBE Vector Shape - Ellipse');
  if (shadEll) {
    if (shadEll.property('ADBE Vector Ellipse Size')) shadEll.property('ADBE Vector Ellipse Size').setValue([29, 13]);
    if (shadEll.property('ADBE Vector Ellipse Position')) shadEll.property('ADBE Vector Ellipse Position').setValue([0, 2]);
  }
  var shadFill = shadC.addProperty('ADBE Vector Graphic - Fill');
  if (shadFill) {
    var sfCol = shadFill.property('ADBE Vector Fill Color') || shadFill.property(4);
    if (sfCol) sfCol.setValue([0, 0, 0, 1]);
    var sfOp = shadFill.property('ADBE Vector Fill Opacity') || shadFill.property(5);
    if (sfOp) sfOp.setValue(45);
  }
}

function opengeoPatchSpatialPinLive(compId, featureId, patch) {
  var comp = ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = String(featureId || '').replace(/[^A-Za-z0-9._-]/g, '-').substring(0, 160);
  if (!cleanId) return 'error: invalid pin featureId.';
  var p = patch && typeof patch === 'object' ? patch : {};

  var setFxVal = function(fx, effName, val) {
    if (!fx) return;
    try {
      var eff = fx.property(effName);
      if (eff && eff.property(1)) {
        if (typeof opengeoSetPropValueSafe === 'function') opengeoSetPropValueSafe(eff.property(1), comp, val);
        else eff.property(1).setValue(val);
      }
    } catch (eFx) {}
  };

  return withUndoGroup('OpenGeo: Live Patch Spatial Pin', function() {
    var updated = 0;
    var childPrefix = 'opengeo:pin_child:' + cleanId + ':';
    var nextName = (typeof p.name === 'string' && p.name.replace(/^\s+|\s+$/g, '')) ? p.name.replace(/^\s+|\s+$/g, '') : null;

    for (var i = 1; i <= comp.numLayers; i++) {
      var layer = comp.layer(i);
      if (!layer) continue;
      var cmt = String(layer.comment || '');

      var isPinNull = cmt.indexOf('opengeo:pin:') === 0 && (
        cmt.indexOf(';id=' + cleanId) !== -1 && (
          cmt.indexOf(';id=' + cleanId) + 4 + cleanId.length === cmt.length ||
          cmt.charAt(cmt.indexOf(';id=' + cleanId) + 4 + cleanId.length) === ';' ||
          cmt.charAt(cmt.indexOf(';id=' + cleanId) + 4 + cleanId.length) === ':'
        )
      );

      if (isPinNull) {
        var fx = layer.property('ADBE Effect Parade');
        if (nextName) {
          try { layer.name = nextName; } catch (nmE) {}
        }
        if (p.color !== undefined) {
          setFxVal(fx, 'Marker Color', opengeoParseRgbColor(p.color, [0.078, 0.45, 0.9, 1]));
        }
        if (typeof p.lat === 'number' && isFinite(p.lat)) {
          setFxVal(fx, 'Latitude', p.lat);
        }
        if (typeof p.lng === 'number' && isFinite(p.lng)) {
          setFxVal(fx, 'Longitude', p.lng);
        }
        if (typeof p.lat === 'number' && isFinite(p.lat) && typeof p.lng === 'number' && isFinite(p.lng)) {
          try { layer.comment = 'opengeo:pin:' + p.lat + ',' + p.lng + ';id=' + cleanId; } catch (cmtE) {}
        }
        if (typeof p.altitude === 'number' && isFinite(p.altitude)) {
          setFxVal(fx, 'Altitude (Z)', p.altitude);
        }
        if (typeof p.scale === 'number' && isFinite(p.scale)) {
          setFxVal(fx, 'Size', p.scale);
        }
        if (p.maintainScreenSize !== undefined) {
          setFxVal(fx, 'Maintain Screen Size', p.maintainScreenSize ? 1 : 0);
        }
        if (p.autoOrient !== undefined) {
          setFxVal(fx, 'Auto-Orient to Camera', p.autoOrient ? 1 : 0);
        }
        if (p.standUpright !== undefined) {
          setFxVal(fx, 'Stand Upright 90', p.standUpright ? 1 : 0);
        }
        if (p.animateMarkers !== undefined) {
          setFxVal(fx, 'Use IN/OUT Markers', p.animateMarkers ? 1 : 0);
        }
        if (typeof p.popDuration === 'number' && isFinite(p.popDuration)) {
          setFxVal(fx, 'Pop Duration (s)', Math.max(0.05, Math.min(3.0, p.popDuration)));
        }
        if (p.labelOffset && p.labelOffset.length >= 2) {
          var offX = isFinite(Number(p.labelOffset[0])) ? Number(p.labelOffset[0]) : 0;
          var offY = isFinite(Number(p.labelOffset[1])) ? Number(p.labelOffset[1]) : -76;
          setFxVal(fx, 'Label Offset', [offX, offY]);
        }
        if (typeof p.pinDuration === 'number' && isFinite(p.pinDuration)) {
          try {
            var durSec = Math.max(0.5, Math.min(60.0, p.pinDuration));
            var mProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
            if (mProp && typeof MarkerValue !== 'undefined') {
              var tIn = Math.max(0, Number(comp.time) || 0);
              var outKeyIdx = -1;
              for (var mk = 1; mk <= mProp.numKeys; mk++) {
                var mkVal = mProp.keyValue(mk);
                var mkCmt = mkVal && mkVal.comment ? String(mkVal.comment).toUpperCase() : '';
                if (mkCmt === 'IN') tIn = mProp.keyTime(mk);
                else if (mkCmt === 'OUT') outKeyIdx = mk;
              }
              if (outKeyIdx > 0 && typeof mProp.removeKey === 'function') mProp.removeKey(outKeyIdx);
              var newOut = new MarkerValue('OUT');
              newOut.duration = 0;
              try { newOut.label = 11; } catch (loE) {}
              mProp.setValueAtTime(tIn + durSec, newOut);
            }
          } catch (durErr) {}
        }
        updated++;
        continue;
      }

      if (cmt.indexOf(childPrefix) === 0) {
        var role = cmt.substring(childPrefix.length);
        if (role === 'marker') {
          if (nextName) { try { layer.name = nextName + ' Marker'; } catch (eM) {} }
          if (p.attachGraphic !== undefined) { try { layer.enabled = p.attachGraphic !== false; } catch (eMg) {} }
          if (p.strokeColor !== undefined) {
            try {
              var mRim = opengeoParseRgbColor(p.strokeColor, [1, 1, 1, 1]);
              var mRoot = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
              var mBody = mRoot && (mRoot.property('Pin Teardrop') || mRoot.property('Pin Ring'));
              var mBodyC = mBody && (mBody.property('ADBE Vectors Group') || mBody.property('Contents'));
              var mStr = mBodyC && mBodyC.property('ADBE Vector Graphic - Stroke');
              var mStrC = mStr && (mStr.property('ADBE Vector Stroke Color') || mStr.property(3));
              if (mStrC) {
                if (typeof opengeoSetPropValueSafe === 'function') opengeoSetPropValueSafe(mStrC, comp, mRim);
                else mStrC.setValue(mRim);
              }
            } catch (eRim) {}
          }
        } else if (role === 'label') {
          if (nextName) { try { layer.name = nextName + ' Label'; } catch (eL) {} }
          if (nextName || p.plateText !== undefined) {
            try {
              var srcText = opengeoProp(opengeoProp(layer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || layer.property('Source Text');
              if (srcText) {
                var td = srcText.value;
                if (nextName) td.text = nextName;
                if (p.plateText !== undefined) {
                  var ptRgb = opengeoParseRgbColor(p.plateText, [1, 1, 1, 1]);
                  td.applyFill = true;
                  td.fillColor = [ptRgb[0], ptRgb[1], ptRgb[2]];
                }
                if (typeof opengeoSetPropValueSafe === 'function') opengeoSetPropValueSafe(srcText, comp, td);
                else srcText.setValue(td);
              }
            } catch (eTxt) {}
          }
          if (p.attachLabel !== undefined) { try { layer.enabled = p.attachLabel !== false; } catch (eLg) {} }
        } else if (role === 'label_bg') {
          if (nextName) { try { layer.name = nextName + ' Label BG'; } catch (eB) {} }
          if (p.attachLabel !== undefined) { try { layer.enabled = p.attachLabel !== false; } catch (eBg) {} }
          if (p.plateBg !== undefined) {
            try {
              var bgRgb = opengeoParseRgbColor(p.plateBg, [0.043, 0.059, 0.09, 1]);
              var lbgC = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
              var lbgG = lbgC && (lbgC.property('Label Box') || lbgC.property(1));
              var lbgGC = lbgG && (lbgG.property('ADBE Vectors Group') || lbgG.property('Contents'));
              var lbgF = lbgGC && lbgGC.property('ADBE Vector Graphic - Fill');
              var lbgFC = lbgF && (lbgF.property('ADBE Vector Fill Color') || lbgF.property(4));
              if (lbgFC) {
                if (typeof opengeoSetPropValueSafe === 'function') opengeoSetPropValueSafe(lbgFC, comp, bgRgb);
                else lbgFC.setValue(bgRgb);
              }
            } catch (eBgCol) {}
          }
        }
        if (p.autoShy !== undefined) {
          try { layer.shy = p.autoShy !== false; } catch (eShy) {}
        }
        updated++;
      }
    }
    if (p.autoShy === true) {
      try { comp.hideShyLayers = true; } catch (eCompShy) {}
    }
    return JSON.stringify({ featureId: cleanId, updated: updated });
  });
}

// Register spatial pin helpers on $._opengeo namespace
$._opengeo.spatialPin = {
  parseRgbColor: opengeoParseRgbColor,
  buildMarkerGeometry: opengeoPinBuildMarkerGeometry,
  addSpatialPin: opengeoAddSpatialPin,
  patchSpatialPinLive: opengeoPatchSpatialPinLive
};
