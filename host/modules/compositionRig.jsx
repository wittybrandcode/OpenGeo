// ============================================================================
// OpenGeo ExtendScript Host: Map controller rig and expressions
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

function opengeoEnsureMapController(containingComp, mapComp, mapcompName, compWidth, compHeight, camera, documentId) {
  var mapLayer = findLayerByComment(containingComp, 'opengeo:controller') || findLayerByName(containingComp, mapcompName);
  if (!mapLayer) {
    mapLayer = containingComp.layers.add(mapComp);
  }
  mapLayer.name = mapcompName;

  mapLayer.collapseTransformation = true;
  mapLayer.threeDLayer = true;
  var mapAnchor = opengeoTransformProp(mapLayer, 'ADBE Anchor Point', 'Anchor Point');
  if (mapAnchor && mapAnchor.numKeys === 0) mapAnchor.setValue([compWidth / 2, compHeight / 2]);
  var mapPos = opengeoTransformProp(mapLayer, 'ADBE Position', 'Position');
  if (mapPos && mapPos.numKeys === 0) mapPos.setValue([compWidth / 2, compHeight / 2]);

  var effects = mapLayer.property('ADBE Effect Parade');
  if (!hasEffect(mapLayer, 'Latitude')) {
    var latCtrl = effects.addProperty('ADBE Angle Control');
    latCtrl.name = 'Latitude';
    latCtrl.property(1).setValue(camera.lat);
  }
  if (!hasEffect(mapLayer, 'Longitude')) {
    var lonCtrl = effects.addProperty('ADBE Angle Control');
    lonCtrl.name = 'Longitude';
    lonCtrl.property(1).setValue(camera.lon);
  }
  if (!hasEffect(mapLayer, 'Zoom')) {
    var zoomCtrl = effects.addProperty('ADBE Slider Control');
    zoomCtrl.name = 'Zoom';
    zoomCtrl.property(1).setValue(camera.zoom);
  }

  if (!hasEffect(mapLayer, 'Pitch')) {
    var pitchCtrl = effects.addProperty('ADBE Angle Control');
    pitchCtrl.name = 'Pitch';
    pitchCtrl.property(1).setValue(camera.pitch || 0);
  }

  if (!hasEffect(mapLayer, 'Bearing')) {
    var bearingCtrl = effects.addProperty('ADBE Angle Control');
    bearingCtrl.name = 'Bearing';
    bearingCtrl.property(1).setValue(camera.bearing || 0);
  }

  // Centralized per-frame camera telemetry sliders computed ONCE on the map
  // controller so dozens of child Vector Shapes, Labels, and Spatial Pins read
  // pitch/bearing/scale in O(1) instead of running toWorldVec/atan2 per layer.
  try {
    var resPitchCtrl = effects.property('Resolved Pitch') || effects.addProperty('ADBE Slider Control');
    if (resPitchCtrl) {
      resPitchCtrl.name = 'Resolved Pitch';
      resPitchCtrl.property(1).expression =
        'var p = 0;\n' +
        'var hasPitch = false;\n' +
        'try {\n' +
        '  var camP = thisComp.activeCamera;\n' +
        '  if (camP) {\n' +
        '    var cf = camP.toWorldVec([0, 0, 1]);\n' +
        '    var ch = Math.sqrt(cf[0] * cf[0] + cf[1] * cf[1]);\n' +
        '    if (cf[2] > 0.0001 || ch > 0.0001) { p = Math.atan2(ch, Math.max(0.0001, cf[2])) * 57.29577951308232; hasPitch = true; }\n' +
        '  }\n' +
        '} catch(eCamP) {}\n' +
        'if (!hasPitch) { try { p = effect("Pitch")(1).value; } catch(eP) {} }\n' +
        'Math.max(0, Math.min(89, p));';
    }
    var resBearingCtrl = effects.property('Resolved Bearing') || effects.addProperty('ADBE Slider Control');
    if (resBearingCtrl) {
      resBearingCtrl.name = 'Resolved Bearing';
      resBearingCtrl.property(1).expression =
        'var b = 0;\n' +
        'var hasBearing = false;\n' +
        'try {\n' +
        '  var camB = thisComp.activeCamera;\n' +
        '  if (camB) { var cr = camB.toWorldVec([1, 0, 0]); b = Math.atan2(cr[1], cr[0]) * 57.29577951308232; hasBearing = true; }\n' +
        '} catch(eCamB) {}\n' +
        'if (!hasBearing) {\n' +
        '  try { var orb = thisComp.layer("OpenGeo Camera Orbit"); if (orb) { b = orb.transform.zRotation.value; hasBearing = true; } } catch(eOrb) {}\n' +
        '}\n' +
        'if (!hasBearing) { try { b = effect("Bearing")(1).value; } catch(eB) {} }\n' +
        '((b % 360) + 360) % 360;';
    }
    var resScaleCtrl = effects.property('Resolved World Scale') || effects.addProperty('ADBE Slider Control');
    if (resScaleCtrl) {
      resScaleCtrl.name = 'Resolved World Scale';
      var maxZCtrl = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
      resScaleCtrl.property(1).expression =
        'try {\n' +
        '  var z = Math.max(0, Math.min(' + maxZCtrl + ', effect("Zoom")(1).value));\n' +
        '  (Math.pow(2, z) * 256) / 262144;\n' +
        '} catch(eSc) { 0; }';
    }
  } catch (derivedCtrlErr) {
    /* centralized derived controls fallback */
  }

  // Ensure real 3D Camera + Orbit Null rig in the containing composition
  var cameraCreated = false;
  if (containingComp.layers && typeof containingComp.layers.addCamera === 'function') {
    try {
      var orbitLayer = opengeoEnsureCameraOrbitNull(containingComp, mapLayer, compWidth, compHeight);
      var cameraLayer = findLayerByComment(containingComp, 'opengeo:camera') || findLayerByName(containingComp, 'OpenGeo Camera');
      if (!cameraLayer) {
        cameraLayer = containingComp.layers.addCamera('OpenGeo Camera', [compWidth / 2, compHeight / 2]);
        cameraLayer.comment = 'opengeo:camera';
        cameraLayer.moveToBeginning();
      }
      if (cameraLayer) {
        cameraCreated = true;
        try { cameraLayer.shy = false; cameraLayer.label = 14; } catch (camLblErr) {}
        opengeoInstallCameraExpressions(cameraLayer, orbitLayer, mapLayer, compWidth, compHeight);
      }
      if (orbitLayer) {
        try { orbitLayer.shy = true; orbitLayer.label = 12; } catch (orbShyErr) {}
        try { containingComp.hideShyLayers = true; } catch (compShyErr) {}
      }
    } catch(camErr) {
      hError('Camera setup failed: ' + camErr);
    }
  }

  try {
    var xRot = opengeoTransformProp(mapLayer, 'ADBE Rotate X', 'X Rotation');
    if (xRot) {
      if (cameraCreated) {
        xRot.expression = '';
        xRot.setValue(0);
      } else {
        xRot.expression =
          'var p = 0;\n' +
          'try { p = effect("Pitch")(1).value; } catch(e) { /* pitch effect fallback */ }\n' +
          'p;\n';
      }
    }
  } catch(ignoreXRot) {
    /* xRot property fallback */
  }
  // A composition rebuild may be the first operation after a restored panel
  // or a provider switch. Synchronize its controller now rather than relying
  // on a later polling round-trip, otherwise CEP and AE can show different
  // framing for a visible moment (or indefinitely when polling is busy).
  opengeoSynchronizeControllerCamera(mapLayer, containingComp.time, camera);
  try { mapLayer.shy = false; mapLayer.label = 8; } catch (mapShyErr) {}
  mapLayer.comment = documentId
    ? opengeoOwnershipComment(documentId, 'controller', null)
    : 'opengeo:controller';
  return mapLayer;
}

function opengeoSynchronizeControllerCamera(mapLayer, time, camera) {
  if (!mapLayer || !camera) return;
  var effects = mapLayer.property('ADBE Effect Parade');
  if (!effects) return;
  var latEffect = effects.property('Latitude');
  var latitudeProperty = latEffect ? latEffect.property(1) : null;
  var lonEffect = effects.property('Longitude');
  var longitudeProperty = lonEffect ? lonEffect.property(1) : null;
  var zoomEffect = effects.property('Zoom');
  var zoomProperty = zoomEffect ? zoomEffect.property(1) : null;
  var pitchEffect = effects.property('Pitch');
  var pitchProperty = pitchEffect ? pitchEffect.property(1) : null;
  var bearingEffect = effects.property('Bearing');
  var bearingProperty = bearingEffect ? bearingEffect.property(1) : null;
  // Composition rebuilds and Finalize own map assets, not camera animation.
  // Treat the controls as one transaction: if any control is animated,
  // preserve all keys and values regardless of the CTI when the async build
  // happens to finish. Explicit Add Key/Record/camera.update remain the only
  // commands allowed to edit animated controls.
  var hasCameraAnimation = (latitudeProperty && latitudeProperty.numKeys > 0) ||
    (longitudeProperty && longitudeProperty.numKeys > 0) ||
    (zoomProperty && zoomProperty.numKeys > 0) ||
    (pitchProperty && pitchProperty.numKeys > 0) ||
    (bearingProperty && bearingProperty.numKeys > 0);
  if (hasCameraAnimation) return { applied: false, preservedAnimation: true };
  if (latitudeProperty) latitudeProperty.setValue(camera.lat);
  if (longitudeProperty) longitudeProperty.setValue(camera.lon);
  if (zoomProperty) zoomProperty.setValue(camera.zoom);
  if (pitchProperty && camera.pitch !== undefined && camera.pitch !== null) {
    pitchProperty.setValue(camera.pitch);
  }
  if (bearingProperty && camera.bearing !== undefined && camera.bearing !== null) {
    bearingProperty.setValue(camera.bearing);
  }
  return { applied: true, preservedAnimation: false };
}

function opengeoEscapeDoubleQuoteString(value) {
  var str = String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '').replace(/\n/g, ' ');
  return str.replace(/[\u007f-\uffff]/g, function(c) {
    return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
  });
}

function opengeoInstallCameraExpressions(cameraLayer, orbitLayer, mapLayer, compWidth, compHeight) {
  if (!cameraLayer || !mapLayer) return;
  var ctrlNameEscaped = opengeoEscapeDoubleQuoteString(mapLayer.name);
  var defaultZoom = 1874;
  try {
    var camOpts = opengeoProp(cameraLayer, 'ADBE Camera Options Group', 'Camera Options');
    var camZoomProp = opengeoProp(camOpts, 'ADBE Camera Zoom', 'Zoom');
    if (camZoomProp) {
      defaultZoom = camZoomProp.value;
    }
  } catch (zErr) {
    /* camera zoom property lookup fallback */
  }

  if (orbitLayer && cameraLayer.parent !== orbitLayer) {
    try { cameraLayer.parent = orbitLayer; } catch (parentErr) { /* parent assignment fallback */ }
  }

  var camPoi = opengeoTransformProp(cameraLayer, 'ADBE Anchor Point', 'Point of Interest');
  if (camPoi) {
    if (orbitLayer) {
      camPoi.expression = '[0, 0, 0];\n';
    } else {
      camPoi.expression =
        'var ctrl = null;\n' +
        'try { ctrl = thisComp.layer("' + ctrlNameEscaped + '"); } catch(e) { /* layer lookup fallback */ }\n' +
        'if (ctrl && ctrl.transform && ctrl.transform.position) {\n' +
        '  var p = ctrl.transform.position;\n' +
        '  [p[0], p[1], 0];\n' +
        '} else {\n' +
        '  [' + (compWidth / 2) + ', ' + (compHeight / 2) + ', 0];\n' +
        '}\n';
    }
  }

  var camPos = opengeoTransformProp(cameraLayer, 'ADBE Position', 'Position');
  if (camPos) {
    if (orbitLayer) {
      camPos.expression =
        'var ctrl = null;\n' +
        'try { ctrl = thisComp.layer("' + ctrlNameEscaped + '"); } catch(e) { /* layer lookup fallback */ }\n' +
        'var hasPitch = false, p = 0;\n' +
        'if (ctrl) { try { p = ctrl.effect("Pitch")(1).value; hasPitch = true; } catch(eP) {} }\n' +
        'if (!hasPitch) {\n' +
        '  [0, 0, -' + defaultZoom + '];\n' +
        '} else {\n' +
        '  var rad = Math.max(0, Math.min(45, p)) * 0.017453292519943295;\n' +
        '  var d = ' + defaultZoom + ';\n' +
        '  try { d = cameraOption.zoom.value; } catch(err) {\n' +
        '    try { d = cameraOption.zoom; } catch(err2) { /* zoom option fallback */ }\n' +
        '  }\n' +
        '  [0, d * Math.sin(rad), -d * Math.cos(rad)];\n' +
        '}\n';
    } else {
      camPos.expression =
        'var ctrl = null;\n' +
        'try { ctrl = thisComp.layer("' + ctrlNameEscaped + '"); } catch(e) { /* layer lookup fallback */ }\n' +
        'var hasPitch = false, p = 0;\n' +
        'if (ctrl) { try { p = ctrl.effect("Pitch")(1).value; hasPitch = true; } catch(eP) {} }\n' +
        'if (!hasPitch) {\n' +
        '  value;\n' +
        '} else {\n' +
        '  var rad = Math.max(0, Math.min(45, p)) * 0.017453292519943295;\n' +
        '  var b = 0;\n' +
        '  try { b = ctrl.effect("Bearing")(1).value; } catch(bErr) {}\n' +
        '  var radB = b * 0.017453292519943295;\n' +
        '  var d = ' + defaultZoom + ';\n' +
        '  try { d = cameraOption.zoom.value; } catch(err) {\n' +
        '    try { d = cameraOption.zoom; } catch(err2) { /* zoom option fallback */ }\n' +
        '  }\n' +
        '  var poi = [thisComp.width / 2, thisComp.height / 2, 0];\n' +
        '  try { poi = pointOfInterest; } catch(poiErr) { /* 1-node camera fallback */ }\n' +
        '  [poi[0] - d * Math.sin(rad) * Math.sin(radB), poi[1] + d * Math.sin(rad) * Math.cos(radB), -d * Math.cos(rad)];\n' +
        '}\n';
    }
  }
}

function opengeoEnsureCameraOrbitNull(containingComp, mapLayer, compWidth, compHeight) {
  if (!containingComp || !containingComp.layers || !mapLayer) return null;
  try {
    var orbitLayer = findLayerByComment(containingComp, 'opengeo:camera_orbit') || findLayerByName(containingComp, 'OpenGeo Camera Orbit');
    if (!orbitLayer) {
      orbitLayer = containingComp.layers.addNull();
      orbitLayer.name = 'OpenGeo Camera Orbit';
      orbitLayer.comment = 'opengeo:camera_orbit';
    }
    if (!orbitLayer.threeDLayer) orbitLayer.threeDLayer = true;
    if (orbitLayer.enabled !== false) orbitLayer.enabled = false;
    var ctrlNameEscaped = opengeoEscapeDoubleQuoteString(mapLayer.name);
    var orbitPos = opengeoTransformProp(orbitLayer, 'ADBE Position', 'Position');
    if (orbitPos) {
      var expectedOrbitPosExpr =
        'var ctrl = null;\n' +
        'try { ctrl = thisComp.layer("' + ctrlNameEscaped + '"); } catch(e) {}\n' +
        'if (ctrl && ctrl.transform && ctrl.transform.position) {\n' +
        '  var p = ctrl.transform.position;\n' +
        '  [p[0], p[1], 0];\n' +
        '} else {\n' +
        '  [' + (compWidth / 2) + ', ' + (compHeight / 2) + ', 0];\n' +
        '}\n';
      if (orbitPos.expression !== expectedOrbitPosExpr) {
        orbitPos.expression = expectedOrbitPosExpr;
      }
    }
    var zRot = opengeoTransformProp(orbitLayer, 'ADBE Rotate Z', 'Z Rotation');
    if (zRot) {
      var expectedOrbitZExpr =
        'var ctrl = null;\n' +
        'try { ctrl = thisComp.layer("' + ctrlNameEscaped + '"); } catch(e) {}\n' +
        'var b = 0;\n' +
        'if (ctrl) { try { b = ctrl.effect("Bearing")(1).value; } catch(eB) {} }\n' +
        'b;\n';
      if (zRot.expression !== expectedOrbitZExpr) {
        zRot.expression = expectedOrbitZExpr;
      }
    }
    return orbitLayer;
  } catch (orbitErr) {
    return null;
  }
}

function opengeoEscapeExpressionString(value) {
  var str = String(value || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '').replace(/\n/g, ' ');
  return str.replace(/[\u007f-\uffff]/g, function(c) {
    return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
  });
}

function opengeoInstallMapPivotExpressions(mapPivot, containingCompName, mapcompName, compWidth, compHeight) {
  var safeContainingComp = opengeoEscapeExpressionString(containingCompName);
  var safeMapcompName = opengeoEscapeExpressionString(mapcompName);

  var preamble =
    'var ctrl = null;\n' +
    'try { ctrl = comp(\'' + safeContainingComp + '\').layer(\'' + safeMapcompName + '\'); } catch(e) { /* mapcomp lookup fallback */ }\n';

  var scaleExpr =
    preamble +
    'if (!ctrl) {\n' +
    '  value;\n' +
    '} else {\n' +
    '  try {\n' +
    '    var diffTime = ctrl.startTime;\n' +
    '    var myTime = time + diffTime;\n' +
    '    var zoomEff = ctrl.effect("Zoom")(1);\n' +
    '    var zoom = zoomEff ? zoomEff.valueAtTime(myTime) : 0;\n' +
    '    var s = (100 * Math.pow(2, Math.max(0, Math.min(' + MAX_ZOOM + ', zoom))) * ' + TILE_REF_SIZE + ') / ' + MAP_SIZE + ';\n' +
    '    [s, s, s];\n' +
    '  } catch(scaleErr) { value; }\n' +
    '}';
  opengeoTransformProp(mapPivot, 'ADBE Scale', 'Scale').expression = scaleExpr;

  var anchorExpr =
    preamble +
    'if (!ctrl) {\n' +
    '  value;\n' +
    '} else {\n' +
    '  try {\n' +
    '    var diffTime = ctrl.startTime;\n' +
    '    var myTime = time + diffTime;\n' +
    '    var latEff = ctrl.effect("Latitude")(1);\n' +
    '    var lonEff = ctrl.effect("Longitude")(1);\n' +
    '    var zoomEff = ctrl.effect("Zoom")(1);\n' +
    opengeoBuildCameraFollowExpression({
      latVar: 'latEff',
      lonVar: 'lonEff',
      zoomVar: 'zoomEff',
      timeVar: 'myTime',
      mapSizeValue: MAP_SIZE
    }) +
    '    [((worldPos[0] % mapSize) + mapSize) % mapSize, worldPos[1], 0];\n' +
    '  } catch(anchorErr) { value; }\n' +
    '}';
  opengeoTransformProp(mapPivot, 'ADBE Anchor Point', 'Anchor Point').expression = anchorExpr;
  mapPivot.threeDLayer = true;
  try {
    opengeoTransformProp(mapPivot, 'ADBE Position', 'Position').expression = '';
  } catch (ignoreExpression) {
    /* expression clear fallback */
  }
  opengeoTransformProp(mapPivot, 'ADBE Position', 'Position').setValue([compWidth / 2, compHeight / 2, 0]);
}

function opengeoGetCameraDof(compId) {
  var fallback = {
    hasComp: false,
    hasCamera: false,
    enabled: false,
    aperture: 55,
    blurLevel: 100,
    autoFocus: true,
    focusOffset: 0,
    focusDistance: 1874
  };
  try {
    var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
    if (!comp || !opengeoIsValidObject(comp)) return JSON.stringify(fallback);
    var cameraLayer = findLayerByComment(comp, 'opengeo:camera') || findLayerByName(comp, 'OpenGeo Camera');
    if (!cameraLayer || !opengeoIsValidObject(cameraLayer)) {
      return JSON.stringify({
        hasComp: true,
        compId: comp.id,
        hasCamera: false,
        enabled: false,
        aperture: 55,
        blurLevel: 100,
        autoFocus: true,
        focusOffset: 0,
        focusDistance: 1874
      });
    }
    var camOpts = opengeoProp(cameraLayer, 'ADBE Camera Options Group', 'Camera Options');
    var dofProp = opengeoProp(camOpts, 'ADBE Camera Depth of Field', 'Depth of Field');
    var apertureProp = opengeoProp(camOpts, 'ADBE Camera Aperture', 'Aperture');
    var blurProp = opengeoProp(camOpts, 'ADBE Camera Blur Level', 'Blur Level');
    var focusProp = opengeoProp(camOpts, 'ADBE Camera Focus Distance', 'Focus Distance');

    var enabled = Boolean(dofProp && Number(dofProp.value) === 1);
    var apertureVal = apertureProp && isFinite(Number(apertureProp.value)) ? Number(apertureProp.value) : 55;
    var blurVal = blurProp && isFinite(Number(blurProp.value)) ? Number(blurProp.value) : 100;
    var focusDistance = focusProp && isFinite(Number(focusProp.value)) ? Number(focusProp.value) : 1874;
    var autoFocus = false;
    var focusOffset = 0;

    if (focusProp && focusProp.expression && String(focusProp.expression).indexOf('OPENGEO_AUTO_FOCUS') !== -1) {
      autoFocus = true;
      var match = /\/\*OFF:(-?\d+(?:\.\d+)?)\*\//.exec(String(focusProp.expression));
      if (match && isFinite(Number(match[1]))) {
        focusOffset = Math.round(Number(match[1]) * 10) / 10;
      }
    }

    return JSON.stringify({
      hasComp: true,
      compId: comp.id,
      hasCamera: true,
      enabled: enabled,
      aperture: Math.round(apertureVal * 10) / 10,
      blurLevel: Math.round(blurVal * 10) / 10,
      autoFocus: autoFocus,
      focusOffset: focusOffset,
      focusDistance: Math.round(focusDistance * 10) / 10
    });
  } catch (err) {
    return 'error: [DOF_READ_FAILED] ' + err.toString();
  }
}

function opengeoSetCameraDof(compId, opts) {
  var run = function() {
    var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
    if (!comp || !opengeoIsValidObject(comp)) {
      return 'error: [NO_ACTIVE_COMP] No active OpenGeo map composition found. Create or open a map first.';
    }
    var controller = typeof findLayerByComment === 'function' ? findLayerByComment(comp, 'opengeo:controller') : null;
    var cameraLayer = findLayerByComment(comp, 'opengeo:camera') || findLayerByName(comp, 'OpenGeo Camera');
    var newlyCreated = false;
    if (!cameraLayer && comp.layers && typeof comp.layers.addCamera === 'function') {
      try {
        cameraLayer = comp.layers.addCamera('OpenGeo Camera', [comp.width / 2, comp.height / 2]);
        cameraLayer.comment = 'opengeo:camera';
        cameraLayer.moveToBeginning();
        try { cameraLayer.shy = false; cameraLayer.label = 14; } catch (lblErr) {}
        newlyCreated = true;
      } catch (addErr) {
        return 'error: [CAMERA_CREATE_FAILED] ' + addErr.toString();
      }
    }
    if (!cameraLayer || !opengeoIsValidObject(cameraLayer)) {
      return 'error: [NO_CAMERA_LAYER] OpenGeo Camera layer is unavailable in this composition.';
    }
    if (newlyCreated && controller && opengeoIsValidObject(controller)) {
      try {
        var orbitLayer = typeof opengeoEnsureCameraOrbitNull === 'function'
          ? opengeoEnsureCameraOrbitNull(comp, controller, comp.width, comp.height)
          : null;
        if (typeof opengeoInstallCameraExpressions === 'function') {
          opengeoInstallCameraExpressions(cameraLayer, orbitLayer, controller, comp.width, comp.height);
        }
      } catch (rigErr) {}
    }

    var safeOpts = opts || {};
    var enabled = Boolean(safeOpts.enabled);
    var aperture = Math.max(0, Math.min(500, isFinite(Number(safeOpts.aperture)) ? Number(safeOpts.aperture) : 55));
    var blurLevel = Math.max(0, Math.min(300, isFinite(Number(safeOpts.blurLevel)) ? Number(safeOpts.blurLevel) : 100));
    var autoFocus = !(safeOpts.autoFocus === false);
    var focusOffset = Math.max(-3000, Math.min(3000, isFinite(Number(safeOpts.focusOffset)) ? Number(safeOpts.focusOffset) : 0));

    var camOpts = opengeoProp(cameraLayer, 'ADBE Camera Options Group', 'Camera Options');
    if (!camOpts) {
      return 'error: [NO_CAMERA_OPTIONS] Camera Options group is unavailable.';
    }

    var dofProp = opengeoProp(camOpts, 'ADBE Camera Depth of Field', 'Depth of Field');
    var apertureProp = opengeoProp(camOpts, 'ADBE Camera Aperture', 'Aperture');
    var blurProp = opengeoProp(camOpts, 'ADBE Camera Blur Level', 'Blur Level');
    var focusProp = opengeoProp(camOpts, 'ADBE Camera Focus Distance', 'Focus Distance');
    var camZoomProp = opengeoProp(camOpts, 'ADBE Camera Zoom', 'Zoom');
    var dZoom = camZoomProp && isFinite(Number(camZoomProp.value)) ? Number(camZoomProp.value) : 1874;

    if (dofProp) dofProp.setValue(enabled ? 1 : 0);
    if (apertureProp) apertureProp.setValue(aperture);
    if (blurProp) blurProp.setValue(blurLevel);

    var resolvedFocusDist = Math.max(10, dZoom + focusOffset);
    if (focusProp) {
      if (autoFocus) {
        focusProp.expression =
          '// OPENGEO_AUTO_FOCUS /*OFF:' + focusOffset + '*/\n' +
          'var d = value;\n' +
          'try { d = cameraOption.zoom.value; } catch(e1) {\n' +
          '  try { d = cameraOption.zoom; } catch(e2) {}\n' +
          '}\n' +
          'Math.max(10, d + (' + focusOffset + '));\n';
      } else {
        try { focusProp.expression = ''; } catch (clearExpErr) {}
        focusProp.setValue(resolvedFocusDist);
      }
    }

    return JSON.stringify({
      ok: true,
      hasComp: true,
      compId: comp.id,
      hasCamera: true,
      enabled: enabled,
      aperture: Math.round(aperture * 10) / 10,
      blurLevel: Math.round(blurLevel * 10) / 10,
      autoFocus: autoFocus,
      focusOffset: Math.round(focusOffset * 10) / 10,
      focusDistance: Math.round(resolvedFocusDist * 10) / 10
    });
  };
  return typeof withUndoGroup === 'function'
    ? withUndoGroup('OpenGeo: Camera Depth of Field', run)
    : run();
}

// Register rig helpers on $._opengeo namespace
$._opengeo.rig = {
  ensureMapController: opengeoEnsureMapController,
  synchronizeControllerCamera: opengeoSynchronizeControllerCamera,
  escapeExpressionString: opengeoEscapeExpressionString,
  installCameraExpressions: opengeoInstallCameraExpressions,
  installMapPivotExpressions: opengeoInstallMapPivotExpressions,
  getCameraDof: opengeoGetCameraDof,
  setCameraDof: opengeoSetCameraDof
};
