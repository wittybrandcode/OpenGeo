// ==========================================
// OpenGeo ExtendScript Host: Metadata & Sync Modules
// ==========================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

var OPEN_GEO_ACTIVE_STATE_CACHE = {
  activeItemId: null,
  comp: null,
  controller: null,
  emptyScanNumItems: -1,
  nonMapItemId: null
};

function opengeoGetCachedActiveMapState() {
  var activeItem = null;
  try {
    activeItem = app.project ? app.project.activeItem : null;
  } catch (e) {
    return null;
  }
  var cache = OPEN_GEO_ACTIVE_STATE_CACHE;
  var curNumItems = (app.project && app.project.items) ? app.project.items.length : 0;

  if (!activeItem || !opengeoIsValidObject(activeItem)) {
    // When focus leaves AE to the CEP panel, app.project.activeItem is null.
    // Preserve the cached active composition if it is still valid in AE.
    if (cache.comp && opengeoIsValidObject(cache.comp) && cache.controller && opengeoIsValidObject(cache.controller)) {
      try {
        var cachedLayer = cache.comp.layer(cache.controller.index);
        if (cachedLayer === cache.controller) return cache;
      } catch (ignoreCachedState) {
        /* cached layer reference invalidated */
      }
    }
    // Avoid rescanning every project item twice a second when the project has no OpenGeo map.
    if (cache.emptyScanNumItems === curNumItems) {
      return null;
    }
    if (app.project && app.project.items) {
      for (var itemIndex = 1; itemIndex <= app.project.items.length; itemIndex++) {
        try {
          var item = app.project.items[itemIndex];
          if (item && opengeoIsValidObject(item) && (item instanceof CompItem)) {
            var ctrl = findLayerByComment(item, 'opengeo:controller');
            if (ctrl && opengeoIsValidObject(ctrl)) {
              cache.activeItemId = item.id;
              cache.comp = item;
              cache.controller = ctrl;
              cache.emptyScanNumItems = -1;
              cache.nonMapItemId = null;
              return cache;
            }
          }
        } catch (ignoreItem) {
          /* item access fallback */
        }
      }
    }
    cache.emptyScanNumItems = curNumItems;
    return null;
  }

  var activeItemId = null;
  try {
    activeItemId = activeItem.id;
  } catch (e) {
    return null;
  }

  if (cache.nonMapItemId === activeItemId && cache.emptyScanNumItems === curNumItems) {
    return null;
  }

  if (cache.activeItemId === activeItemId && cache.comp && cache.controller) {
    try {
      if (opengeoIsValidObject(cache.comp) && opengeoIsValidObject(cache.controller)) {
        var cachedLayer = cache.comp.layer(cache.controller.index);
        if (cachedLayer === cache.controller) return cache;
      }
    } catch (ignoreCachedState) {
      /* cached layer index fallback */
    }
  }

  var comp = resolveOpenGeoMapComp(activeItem);
  if (!comp || !opengeoIsValidObject(comp) || !(comp instanceof CompItem)) {
    cache.nonMapItemId = activeItemId;
    cache.emptyScanNumItems = curNumItems;
    return null;
  }
  cache.activeItemId = activeItemId;
  cache.comp = comp;
  cache.controller = findLayerByComment(comp, 'opengeo:controller');
  cache.nonMapItemId = null;
  cache.emptyScanNumItems = -1;
  return cache;
}

function opengeoGetSyncRevision(effects) {
  if (!effects) return 0;
  try {
    var revisionEffect = effects.property('OpenGeo Sync Revision');
    if (!revisionEffect) return 0;
    var value = Number(revisionEffect.property(1).value);
    return isFinite(value) && value >= 0 ? value : 0;
  } catch (ignoreRevisionRead) {
    return 0;
  }
}

function opengeoSetSyncRevision(effects, revision) {
  if (!effects) throw new Error('Camera effects are missing');
  var normalizedRevision = Number(revision);
  if (!isFinite(normalizedRevision) || normalizedRevision < 0) normalizedRevision = 0;
  normalizedRevision = Math.floor(normalizedRevision) % 1000000;
  var revisionEffect = effects.property('OpenGeo Sync Revision');
  if (!revisionEffect) {
    revisionEffect = effects.addProperty('ADBE Slider Control');
    revisionEffect.name = 'OpenGeo Sync Revision';
    revisionEffect.enabled = false;
  }
  revisionEffect.property(1).setValue(normalizedRevision);
  return normalizedRevision;
}

function opengeoSetCompMetadata(compId, dataString) {
  try {
    if (typeof dataString !== 'string') return 'error: [METADATA_INVALID] Composition metadata must be a JSON string';
    if (dataString.length > 262144) return 'error: [METADATA_SIZE_LIMIT] Composition metadata exceeds 256 KB';
    var parsedMetadata = null;
    try { parsedMetadata = JSON.parse(dataString); } catch (parseError) {
      return 'error: [METADATA_INVALID] Composition metadata is not valid JSON';
    }
    if (!parsedMetadata || typeof parsedMetadata !== 'object' || !parsedMetadata.opengeo || typeof parsedMetadata.opengeo !== 'object') {
      return 'error: [METADATA_INVALID] OpenGeo metadata root is missing';
    }
    if (parsedMetadata.opengeo.features !== undefined && (!((Object.prototype.toString.call(parsedMetadata.opengeo.features) === '[object Array]')) || parsedMetadata.opengeo.features.length > 500)) {
      return 'error: [METADATA_FEATURE_LIMIT] Composition feature registry is invalid';
    }
    var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
    if (!comp) return 'error: comp not found';
    comp.comment = dataString;
    return 'success';
  } catch (e) {
    return 'error: ' + e.toString();
  }
}

function opengeoGetCompMetadata(compId) {
  try {
    var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
    if (!comp) return 'error: comp not found';
    var metadata = {};
    try {
      metadata = JSON.parse(comp.comment || '{}');
    } catch (ignoreInvalidComment) {
      return 'error: [METADATA_INVALID] Composition metadata is not valid JSON';
    }
    if (!metadata || typeof metadata !== 'object') metadata = {};
    if (!metadata.opengeo || typeof metadata.opengeo !== 'object') metadata.opengeo = {};
    // Ground-truth fallback: if camera or provider values are missing in comp comment,
    // recover them directly from the controller layer effects parade and precomp comment.
    var controller = findLayerByComment(comp, 'opengeo:controller');
    if (controller && opengeoIsValidObject(controller)) {
      try {
        var effects = controller.property("ADBE Effect Parade");
        if (effects && opengeoIsValidObject(effects)) {
          var latProp = effects.property('Latitude');
          var lngProp = effects.property('Longitude');
          var zoomProp = effects.property('Zoom');
          if (latProp && lngProp && zoomProp) {
            if (metadata.opengeo.centerLat === undefined) metadata.opengeo.centerLat = latProp.property(1).valueAtTime(comp.time, false);
            if (metadata.opengeo.centerLng === undefined) metadata.opengeo.centerLng = lngProp.property(1).valueAtTime(comp.time, false);
            if (metadata.opengeo.zoom === undefined) metadata.opengeo.zoom = zoomProp.property(1).valueAtTime(comp.time, false);
          }
        }
      } catch (cameraErr) {
        /* camera effect query fallback */
      }
      if (metadata.opengeo.source === undefined && controller.source && controller.source.comment) {
        var ownership = opengeoReadOwnership(controller.source.comment);
        if (ownership && ownership.source) metadata.opengeo.source = ownership.source;
      }
    }
    // The CompItem is authoritative for format. Persisted dimensions may be
    // stale after a rapid composition switch or a manual AE resize.
    metadata.opengeo.compWidth = comp.width;
    metadata.opengeo.compHeight = comp.height;
    return JSON.stringify(metadata);
  } catch (e) {
    return 'error: ' + e.toString();
  }
}

function opengeoGetActiveState() {
  try {
    if (!app.project) return '{}';
    var cachedState = opengeoGetCachedActiveMapState();
    if (!cachedState) return '{}';
    var comp = cachedState.comp;
    var controller = cachedState.controller;
    // A regular AE composition is not an OpenGeo target. Returning its compId
    // without a controller leaves the panel pointing at a composition that can
    // never accept vector imports.
    if (!comp || !opengeoIsValidObject(comp) || !controller || !opengeoIsValidObject(controller)) return '{}';

    try {
      var effects = controller.property("ADBE Effect Parade");
      if (!effects || !opengeoIsValidObject(effects)) return '{}';
      var latProp = effects.property('Latitude');
      var lngProp = effects.property('Longitude');
      var zoomProp = effects.property('Zoom');
      if (!latProp || !lngProp || !zoomProp) return '{}';
      var lat = latProp.property(1).value;
      var lng = lngProp.property(1).value;
      var zoom = zoomProp.property(1).value;
      var pitchProp = effects.property('Pitch');
      var pitch = (pitchProp && pitchProp.property(1)) ? pitchProp.property(1).value : 0;
      var bearingProp = effects.property('Bearing');
      var bearing = (bearingProp && bearingProp.property(1)) ? bearingProp.property(1).value : 0;

      // Two-way AE Camera Sync: derive pitch from cameraLayer / bearing from orbitLayer if moved manually
      var orbitLayer = findLayerByComment(comp, 'opengeo:camera_orbit') || findLayerByName(comp, 'OpenGeo Camera Orbit');
      if (orbitLayer && opengeoIsValidObject(orbitLayer)) {
        try {
          var zRotProp = opengeoTransformProp(orbitLayer, 'ADBE Rotate Z', 'Z Rotation');
          if (zRotProp) {
            var rotVal = zRotProp.value;
            var bearingStatic = !bearingProp || (bearingProp.property(1) && bearingProp.property(1).numKeys === 0 && !bearingProp.property(1).expressionEnabled);
            if (isFinite(rotVal) && bearingStatic && Math.abs(rotVal - bearing) > 0.5) {
              bearing = rotVal;
            }
          }
        } catch (oErr) {}
      }
      var cameraLayer = findLayerByComment(comp, 'opengeo:camera') || findLayerByName(comp, 'OpenGeo Camera');
      if (cameraLayer && opengeoIsValidObject(cameraLayer)) {
        try {
          var cPos = opengeoTransformProp(cameraLayer, 'ADBE Position', 'Position');
          var cPoi = opengeoTransformProp(cameraLayer, 'ADBE Anchor Point', 'Point of Interest');
          if (cPos && cPoi) {
            var pPos = cPos.value;
            var pPoi = cPoi.value;
            var dx = pPos[0] - pPoi[0];
            var dy = pPos[1] - pPoi[1];
            var horiz = Math.sqrt(dx * dx + dy * dy);
            var dz = -(pPos[2] - pPoi[2]);
            if (dz > 0.001) {
              var derived = Math.round((Math.atan2(horiz, dz) * 180 / Math.PI) * 10) / 10;
              var pitchStatic = !pitchProp || (pitchProp.property(1) && pitchProp.property(1).numKeys === 0 && !pitchProp.property(1).expressionEnabled);
              if (isFinite(derived) && derived >= 0 && pitchStatic && Math.abs(derived - pitch) > 0.5) {
                pitch = derived;
              }
            }
          }
        } catch (cErr) {
          /* POI / Position derivation fallback */
        }
      }
      pitch = Math.max(0, Math.min(45, pitch));
      bearing = ((Number(bearing) || 0) % 360 + 360) % 360;

      var camStatePayload = {
        compId: comp.id,
        controllerId: controller.index,
        projectPath: (typeof getProjectPath === 'function' ? (getProjectPath() || '') : ''),
        appliedRevision: opengeoGetSyncRevision(effects),
        camera: {
          lat: isFinite(Number(lat)) ? Number(lat) : 0,
          lng: isFinite(Number(lng)) ? Number(lng) : 0,
          zoom: isFinite(Number(zoom)) ? Number(zoom) : 2,
          pitch: pitch,
          bearing: bearing
        },
        compWidth: comp.width,
        compHeight: comp.height
      };
      return JSON.stringify(camStatePayload);
    } catch (ex) {
      return '{}';
    }
  } catch (e) {
    return 'error: ' + e.toString();
  }
}

function opengeoUpdateCamera(compId, lat, lng, zoom, recordKeyframe, revision, pitch, bearing) {
  var numLat = parseFloat(lat);
  var numLng = parseFloat(lng);
  var numZoom = parseFloat(zoom);
  if (!isFinite(numLat) || !isFinite(numLng) || !isFinite(numZoom)) {
    return JSON.stringify({
      applied: false,
      disposition: 'invalid-camera',
      reason: 'Camera coordinates must be finite numbers'
    });
  }
  lat = Math.max(-85.05112878, Math.min(85.05112878, numLat));
  lng = ((((numLng + 180) % 360) + 360) % 360) - 180;
  zoom = Math.max(0, Math.min((typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23, numZoom));

  try {
    var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
    if (!comp) {
      return JSON.stringify({
        applied: false,
        disposition: 'comp-not-found',
        reason: 'Composition not found'
      });
    }
    
    var controller = findLayerByComment(comp, 'opengeo:controller');
    if (!controller || !opengeoIsValidObject(controller)) {
      return JSON.stringify({
        applied: false,
        disposition: 'controller-not-found',
        reason: 'Map controller not found'
      });
    }

    var effects = controller.property("ADBE Effect Parade");
    if (!effects || !opengeoIsValidObject(effects)) {
      return JSON.stringify({
        applied: false,
        disposition: 'effects-not-found',
        reason: 'Controller effects parade not found'
      });
    }

    var latEffect = effects.property('Latitude');
    var lngEffect = effects.property('Longitude');
    var zoomEffect = effects.property('Zoom');
    var pitchEffect = effects.property('Pitch');
    var bearingEffect = effects.property('Bearing');

    if (!latEffect || !lngEffect || !zoomEffect) {
      return JSON.stringify({
        applied: false,
        disposition: 'properties-not-found',
        reason: 'Camera control effects not found'
      });
    }

    var latitudeProperty = latEffect.property(1);
    var longitudeProperty = lngEffect.property(1);
    var zoomProperty = zoomEffect.property(1);
    var pitchProperty = pitchEffect ? pitchEffect.property(1) : null;
    var bearingProperty = bearingEffect ? bearingEffect.property(1) : null;
    if (!latitudeProperty || !longitudeProperty || !zoomProperty) {
      return JSON.stringify({
        applied: false,
        disposition: 'properties-not-found',
        reason: 'Camera property values not found'
      });
    }

    var canApplyCamera = opengeoCanSetCameraControlValue(latitudeProperty, comp.time, recordKeyframe === true) &&
      opengeoCanSetCameraControlValue(longitudeProperty, comp.time, recordKeyframe === true) &&
      opengeoCanSetCameraControlValue(zoomProperty, comp.time, recordKeyframe === true) &&
      (!pitchProperty || opengeoCanSetCameraControlValue(pitchProperty, comp.time, recordKeyframe === true)) &&
      (!bearingProperty || opengeoCanSetCameraControlValue(bearingProperty, comp.time, recordKeyframe === true));

    var needsControllerUpgrade = !controller.collapseTransformation || !controller.threeDLayer;
    var existingOrbitLayer = findLayerByComment(comp, 'opengeo:camera_orbit') || findLayerByName(comp, 'OpenGeo Camera Orbit');
    var existingCameraLayer = findLayerByComment(comp, 'opengeo:camera') || findLayerByName(comp, 'OpenGeo Camera');
    var needsStructuralMutation = needsControllerUpgrade || !pitchEffect || !bearingEffect ||
      !existingOrbitLayer || !existingCameraLayer ||
      (existingOrbitLayer && existingCameraLayer && existingCameraLayer.parent !== existingOrbitLayer);

    var isExprBlocked = function(p) {
      if (!p) return false;
      try { return p.expressionEnabled === true && p.expression && String(p.expression).length > 0; } catch (e) { return false; }
    };
    var blockedByExpression = isExprBlocked(latitudeProperty) || isExprBlocked(longitudeProperty) ||
      isExprBlocked(zoomProperty) || isExprBlocked(pitchProperty) || isExprBlocked(bearingProperty);
    var skipDisposition = blockedByExpression ? 'skipped-expression-driven' : 'skipped-keyframed-outside-cti';

    // Avoid opening an AE Undo Group on no-op polls / skipped keyframed updates
    // so continuous camera sync never floods AE's 32-level Undo stack.
    if (!canApplyCamera && !needsStructuralMutation) {
      var skippedRevision = opengeoGetSyncRevision(effects);
      var skippedCamera = {
        lat: latitudeProperty.valueAtTime(comp.time, false),
        lng: longitudeProperty.valueAtTime(comp.time, false),
        zoom: zoomProperty.valueAtTime(comp.time, false),
        pitch: pitchProperty ? pitchProperty.valueAtTime(comp.time, false) : 0,
        bearing: bearingProperty ? bearingProperty.valueAtTime(comp.time, false) : 0
      };
      return JSON.stringify({
        applied: false,
        appliedRevision: skippedRevision,
        disposition: skipDisposition,
        camera: skippedCamera
      });
    }

    var applyMutation = function() {
      // Auto-upgrade legacy pre-v2 compositions once without overwriting v2 layer
      // blending modes (e.g. ALPHA_ADD on 0-gutter fallback tiles) on every pan/zoom.
      try {
        if (needsControllerUpgrade && controller.source && controller.source.layers) {
          var innerComp = controller.source;
          for (var lIdx = 1; lIdx <= innerComp.numLayers; lIdx++) {
            try {
              var innerLayer = innerComp.layer(lIdx);
              if (innerLayer) {
                if (!innerLayer.threeDLayer) innerLayer.threeDLayer = true;
                if (!innerLayer.nullLayer && String(innerLayer.comment || '').indexOf('opengeo:v2;') !== 0) {
                  try { innerLayer.blendingMode = BlendingMode.NORMAL; } catch(bErr) {}
                }
              }
            } catch (innerLayerErr) {
              /* inner layer 3D upgrade fallback */
            }
          }
        }
        if (!controller.collapseTransformation) {
          controller.collapseTransformation = true;
        }
        if (!controller.threeDLayer) {
          controller.threeDLayer = true;
        }
        if (needsControllerUpgrade) {
          for (var cIdx = 1; cIdx <= comp.numLayers; cIdx++) {
            try {
              var cLayer = comp.layer(cIdx);
              if (cLayer && cLayer.comment && (cLayer.comment.indexOf('opengeo:feature:') === 0 || cLayer.comment.indexOf('opengeo:pin:') === 0)) {
                if (!cLayer.threeDLayer) {
                  cLayer.threeDLayer = true;
                }
              }
            } catch (cLayerErr) {
              /* comp layer 3D upgrade fallback */
            }
          }
        }
      } catch (upgradeErr) {
        /* 3D layer upgrade fallback */
      }

      if (!pitchEffect) {
        try {
          pitchEffect = effects.addProperty('ADBE Angle Control');
          pitchEffect.name = 'Pitch';
          pitchEffect.property(1).setValue(0);
          pitchProperty = pitchEffect.property(1);
        } catch (addPitchErr) {
          /* pitch effect creation fallback */
        }
      }
      if (!bearingEffect) {
        try {
          bearingEffect = effects.addProperty('ADBE Angle Control');
          bearingEffect.name = 'Bearing';
          bearingEffect.property(1).setValue(0);
          bearingProperty = bearingEffect.property(1);
        } catch (addBearingErr) {
          /* bearing effect creation fallback */
        }
      }

      // Keyframed properties are evaluated from their timeline values. In
      // normal navigation we therefore leave an existing animation intact;
      // Record mode is the explicit opt-in that writes at the current CTI.
      if (canApplyCamera) {
        opengeoSetCameraControlValue(latitudeProperty, comp.time, lat, recordKeyframe === true);
        opengeoSetCameraControlValue(longitudeProperty, comp.time, lng, recordKeyframe === true);
        opengeoSetCameraControlValue(zoomProperty, comp.time, zoom, recordKeyframe === true);
        if (pitchProperty && pitch !== undefined && pitch !== null && isFinite(parseFloat(pitch))) {
          var clampedPitch = Math.max(0, Math.min(45, parseFloat(pitch)));
          opengeoSetCameraControlValue(pitchProperty, comp.time, clampedPitch, recordKeyframe === true);
        }
        if (bearingProperty && bearing !== undefined && bearing !== null && isFinite(parseFloat(bearing))) {
          var unwrappedBearing = opengeoUnwrapTargetBearing(bearingProperty, comp.time, bearing);
          opengeoSetCameraControlValue(bearingProperty, comp.time, unwrappedBearing, recordKeyframe === true);
        }
      }

      // Ensure and synchronize real After Effects 3D Camera + Orbit Null
      try {
        var orbitLayer = typeof opengeoEnsureCameraOrbitNull === 'function'
          ? opengeoEnsureCameraOrbitNull(comp, controller, comp.width, comp.height)
          : null;
        var cameraLayer = findLayerByComment(comp, 'opengeo:camera') || findLayerByName(comp, 'OpenGeo Camera');
        var newlyCreatedCamera = false;
        if (!cameraLayer && comp.layers && typeof comp.layers.addCamera === 'function') {
          try {
            cameraLayer = comp.layers.addCamera('OpenGeo Camera', [comp.width / 2, comp.height / 2]);
            cameraLayer.comment = 'opengeo:camera';
            cameraLayer.moveToBeginning();
            newlyCreatedCamera = true;
          } catch (addCamErr) {
            /* camera creation fallback */
          }
        }

        if (cameraLayer && opengeoIsValidObject(cameraLayer)) {
          var reparentedCamera = false;
          if (orbitLayer && cameraLayer.parent !== orbitLayer) {
            try {
              cameraLayer.parent = orbitLayer;
              reparentedCamera = true;
            } catch (pErr) {}
          }
          if ((newlyCreatedCamera || reparentedCamera) && typeof opengeoInstallCameraExpressions === 'function') {
            try {
              opengeoInstallCameraExpressions(cameraLayer, orbitLayer, controller, comp.width, comp.height);
            } catch (instCamErr) {}
          }
          var camPos = opengeoTransformProp(cameraLayer, 'ADBE Position', 'Position');
          var camPoi = opengeoTransformProp(cameraLayer, 'ADBE Anchor Point', 'Point of Interest');
          var dZoom = 1874;
          try {
            var camOpts = opengeoProp(cameraLayer, 'ADBE Camera Options Group', 'Camera Options');
            var camZoomProp = opengeoProp(camOpts, 'ADBE Camera Zoom', 'Zoom');
            if (camZoomProp) {
              dZoom = camZoomProp.value;
            }
          } catch (zErr) {
            /* zoom property query fallback */
          }

          var pVal = pitchProperty ? pitchProperty.valueAtTime(comp.time, false) : (pitch || 0);
          var bVal = bearingProperty ? bearingProperty.valueAtTime(comp.time, false) : (bearing || 0);
          var pRad = Math.max(0, Math.min(45, pVal)) * Math.PI / 180;
          if (orbitLayer) {
            if (camPoi && !camPoi.expression) {
              try { camPoi.setValue([0, 0, 0]); } catch (poiSetErr) {}
            }
            if (camPos && camPos.numKeys === 0 && !camPos.expression) {
              camPos.setValue([0, dZoom * Math.sin(pRad), -dZoom * Math.cos(pRad)]);
            }
          } else {
            var bRad = bVal * Math.PI / 180;
            var curPoi = [comp.width / 2, comp.height / 2, 0];
            if (camPoi) {
              try {
                curPoi = camPoi.value;
              } catch (poiErr) {
                /* curPoi value fallback */
              }
            }
            if (camPos && camPos.numKeys === 0) {
              camPos.setValue([
                curPoi[0] - dZoom * Math.sin(pRad) * Math.sin(bRad),
                curPoi[1] + dZoom * Math.sin(pRad) * Math.cos(bRad),
                -dZoom * Math.cos(pRad)
              ]);
            }
          }
        }
      } catch (camSyncErr) {
        /* camera sync fallback */
      }

      var appliedRevision = canApplyCamera
        ? opengeoSetSyncRevision(effects, revision)
        : opengeoGetSyncRevision(effects);
      var actualCamera = {
        lat: latitudeProperty.valueAtTime(comp.time, false),
        lng: longitudeProperty.valueAtTime(comp.time, false),
        zoom: zoomProperty.valueAtTime(comp.time, false),
        pitch: pitchProperty ? pitchProperty.valueAtTime(comp.time, false) : 0,
        bearing: bearingProperty ? bearingProperty.valueAtTime(comp.time, false) : 0
      };
      OPEN_GEO_ACTIVE_STATE_CACHE.activeItemId = null;
      return JSON.stringify({
        applied: canApplyCamera,
        appliedRevision: appliedRevision,
        disposition: canApplyCamera ? (recordKeyframe === true ? 'recorded' : 'updated') : skipDisposition,
        camera: actualCamera
      });
    };

    // Always group camera updates into a single AE Undo entry so multi-property
    // writes (Lat/Lon/Zoom/Pitch/Bearing/Revision) never flood the Undo stack 6x.
    return withUndoGroup('OpenGeo: Update Camera', applyMutation);
  } catch (e) {
    if (String(e).indexOf('Object is invalid') !== -1) {
      OPEN_GEO_ACTIVE_STATE_CACHE.activeItemId = null;
      OPEN_GEO_ACTIVE_STATE_CACHE.comp = null;
      OPEN_GEO_ACTIVE_STATE_CACHE.controller = null;
      return JSON.stringify({
        applied: false,
        disposition: 'target-invalidated',
        reason: 'AE object invalidated during sync'
      });
    }
    return 'error: ' + e.toString();
  }
}

function opengeoFindCameraKeyAtTime(property, time) {
  if (!property || property.numKeys === 0) return 0;
  var keyIndex = property.nearestKeyIndex(time);
  var frameTolerance = 1 / 240;
  if (keyIndex > 0 && Math.abs(property.keyTime(keyIndex) - time) <= frameTolerance) return keyIndex;
  return 0;
}

function opengeoCanSetCameraControlValue(property, time, recordKeyframe) {
  if (!property) return false;
  try {
    if (property.expressionEnabled === true && property.expression && String(property.expression).length > 0) {
      return false;
    }
  } catch (exprGuardErr) {}
  return recordKeyframe === true || property.numKeys === 0 || opengeoFindCameraKeyAtTime(property, time) > 0;
}

function opengeoUnwrapTargetBearing(property, time, targetBearing) {
  var numTarget = parseFloat(targetBearing);
  if (!isFinite(numTarget)) return 0;
  var normTarget = ((numTarget % 360) + 360) % 360;
  if (!property || !property.numKeys || property.numKeys === 0) {
    return normTarget;
  }

  var refVal = null;
  try {
    var nearIdx = property.nearestKeyIndex(time);
    var keyIdx = nearIdx;
    var frameTolerance = 1 / 240;
    if (Math.abs(property.keyTime(nearIdx) - time) > frameTolerance) {
      // New keyframe time: take shortest path from the previous keyframe
      if (property.keyTime(nearIdx) > time && nearIdx > 1) {
        keyIdx = nearIdx - 1;
      }
    }
    refVal = property.keyValue(keyIdx);
  } catch (e) {
    refVal = null;
  }

  if (refVal === null || !isFinite(refVal)) return normTarget;
  var refMod = ((refVal % 360) + 360) % 360;
  var delta = ((normTarget - refMod + 540) % 360) - 180;
  return refVal + delta;
}

function opengeoSetCameraControlValue(property, time, value, recordKeyframe) {
  if (!property) throw new Error('Camera control is missing');
  if (recordKeyframe) {
    property.setValueAtTime(time, value);
  } else if (property.numKeys === 0) {
    property.setValue(value);
  } else {
    // Editing an existing key at the CTI is safe and expected: it keeps the
    // CEP framing and AE Viewer identical without silently creating a new
    // animation key. A new key at another time still requires Record mode.
    var keyIndex = opengeoFindCameraKeyAtTime(property, time);
    if (keyIndex > 0) {
      property.setValueAtKey(keyIndex, value);
    }
  }
}

// Register metadata & sync methods on $._opengeo namespace
$._opengeo.metadata = {
  getCompMetadata: opengeoGetCompMetadata,
  setCompMetadata: opengeoSetCompMetadata,
  getActiveState: opengeoGetActiveState,
  updateCamera: opengeoUpdateCamera,
  cache: OPEN_GEO_ACTIVE_STATE_CACHE
};
