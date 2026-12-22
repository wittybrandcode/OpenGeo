// ==========================================
// OpenGeo ExtendScript Host: Trajectory & Baking Module
// ==========================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

function opengeoGetCameraProperties(controller) {
  if (!controller) return null;
  var effects = controller.property("ADBE Effect Parade");
  if (!effects) return null;
  var latEffect = effects.property('Latitude');
  var lonEffect = effects.property('Longitude');
  var zoomEffect = effects.property('Zoom');
  if (!latEffect || !lonEffect || !zoomEffect) return null;
  var latProp = (typeof latEffect.property === 'function') ? latEffect.property(1) : null;
  var lonProp = (typeof lonEffect.property === 'function') ? lonEffect.property(1) : null;
  var zoomProp = (typeof zoomEffect.property === 'function') ? zoomEffect.property(1) : null;
  if (!latProp || !lonProp || !zoomProp) return null;
  var pitchEffect = effects.property('Pitch');
  var pitchProp = (pitchEffect && typeof pitchEffect.property === 'function') ? pitchEffect.property(1) : null;
  var bearingEffect = effects.property('Bearing');
  var bearingProp = (bearingEffect && typeof bearingEffect.property === 'function') ? bearingEffect.property(1) : null;
  return {
    lat: latProp,
    lon: lonProp,
    zoom: zoomProp,
    pitch: pitchProp,
    bearing: bearingProp
  };
}

function opengeoGetTimelineTrajectory(compId, sampleStepFrames) {
  try {
    var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
    if (!comp) return 'error: comp not found';
    
    var controller = findLayerByComment(comp, 'opengeo:controller');
    if (!controller) return 'error: controller not found. Please select the OpenGeo Map composition.';
    
    var cam = opengeoGetCameraProperties(controller);
    if (!cam) return 'error: controller missing Latitude, Longitude, or Zoom controls.';
    var latProp = cam.lat;
    var lonProp = cam.lon;
    var zoomProp = cam.zoom;
    var pitchProp = cam.pitch;
    var bearingProp = cam.bearing;
    
    var fps = (comp.frameRate && comp.frameRate > 0) ? comp.frameRate : 30;
    var workStart = comp.workAreaStart;
    var workEnd = comp.workAreaStart + comp.workAreaDuration;
    var firstKeyTime = null;
    var lastKeyTime = null;
    var hasActiveExpression = false;
    var hasLinkedMarkerExpr = false;
    var cameraProperties = [latProp, lonProp, zoomProp];
    if (pitchProp) cameraProperties.push(pitchProp);
    if (bearingProp) cameraProperties.push(bearingProp);
    for (var propertyIndex = 0; propertyIndex < cameraProperties.length; propertyIndex++) {
      var cameraProperty = cameraProperties[propertyIndex];
      try {
        if (cameraProperty.expressionEnabled === true && cameraProperty.expression && String(cameraProperty.expression).length > 0) {
          hasActiveExpression = true;
          if (String(cameraProperty.expression).indexOf('OPENGEO_CAM_MOTION_LINK') !== -1) {
            hasLinkedMarkerExpr = true;
          }
        }
      } catch (exprCheckErr) {}
      if (cameraProperty.numKeys < 1) continue;
      var propertyFirst = cameraProperty.keyTime(1);
      var propertyLast = cameraProperty.keyTime(cameraProperty.numKeys);
      if (firstKeyTime === null || propertyFirst < firstKeyTime) firstKeyTime = propertyFirst;
      if (lastKeyTime === null || propertyLast > lastKeyTime) lastKeyTime = propertyLast;
    }

    // Expression/Marker-driven camera motions either have numKeys === 0 or
    // retime native keyframes via OPENGEO_CAM_MOTION_LINK. Follow [CAM IN, CAM OUT].
    if (hasActiveExpression) {
      var exprRange = (typeof opengeoCmReadMarkerRange === 'function')
        ? opengeoCmReadMarkerRange(controller)
        : null;
      if (exprRange) {
        if (hasLinkedMarkerExpr) {
          firstKeyTime = exprRange.start;
          lastKeyTime = exprRange.end;
        } else {
          if (firstKeyTime === null || exprRange.start < firstKeyTime) firstKeyTime = exprRange.start;
          if (lastKeyTime === null || exprRange.end > lastKeyTime) lastKeyTime = exprRange.end;
        }
      } else if (!hasLinkedMarkerExpr) {
        firstKeyTime = workStart;
        lastKeyTime = workEnd;
      }
    }

    // Static regions before the first key and after the last key repeat the
    // same viewport and add no spatial coverage. Scan only the animated range
    // intersecting the Work Area. If there are no keys (or no intersection),
    // one sample is sufficient for the visible static map.
    var start = workStart;
    var end = workStart;
    if (firstKeyTime !== null && lastKeyTime !== null) {
      start = Math.max(workStart, firstKeyTime);
      end = Math.min(workEnd, lastKeyTime);
      if (end < start) {
        start = workStart;
        end = workStart;
      }
    }
    
    var frames = [];
    var stepFrames = Math.max(1, Math.round(parseFloat(sampleStepFrames) || 1));
    var step = stepFrames / fps;
    var maxSamples = 5000;
    var expectedSamples = Math.ceil(Math.max(0, end - start) / step) + 1;
    if (expectedSamples > maxSamples) {
      return 'error: Work Area produces ' + expectedSamples + ' camera samples; limit is ' + maxSamples + '. Reduce the Work Area or increase the sample step.';
    }
    var lastSampleTime = null;
    for (var t = start; t <= end + (step * 0.001); t += step) {
      var sampleTime = Math.min(t, end);
      if (lastSampleTime !== null && Math.abs(sampleTime - lastSampleTime) < 0.000001) continue;
      var lat = latProp.valueAtTime(sampleTime, false);
      var lon = lonProp.valueAtTime(sampleTime, false);
      var zoom = zoomProp.valueAtTime(sampleTime, false);
      var pitch = pitchProp ? pitchProp.valueAtTime(sampleTime, false) : 0;
      var bearing = bearingProp ? bearingProp.valueAtTime(sampleTime, false) : 0;
      if (isFinite(lat) && isFinite(lon) && isFinite(zoom) && isFinite(pitch) && isFinite(bearing)) {
        frames.push({ lat: lat, lon: lon, zoom: zoom, pitch: pitch, bearing: bearing, time: sampleTime });
      }
      lastSampleTime = sampleTime;
    }
    if (lastSampleTime === null || Math.abs(lastSampleTime - end) >= 0.000001) {
      var endLat = latProp.valueAtTime(end, false);
      var endLon = lonProp.valueAtTime(end, false);
      var endZoom = zoomProp.valueAtTime(end, false);
      var endPitch = pitchProp ? pitchProp.valueAtTime(end, false) : 0;
      var endBearing = bearingProp ? bearingProp.valueAtTime(end, false) : 0;
      if (isFinite(endLat) && isFinite(endLon) && isFinite(endZoom) && isFinite(endPitch) && isFinite(endBearing)) {
        frames.push({ lat: endLat, lon: endLon, zoom: endZoom, pitch: endPitch, bearing: endBearing, time: end });
      }
    }

    var zoomKeyframes = [];
    if (zoomProp && zoomProp.numKeys > 1) {
      var rawKeyTimes = [];
      var keyProps = [zoomProp, latProp, lonProp];
      for (var kp = 0; kp < keyProps.length; kp++) {
        var propObj = keyProps[kp];
        if (!propObj || propObj.numKeys <= 0) continue;
        for (var kIdx = 1; kIdx <= propObj.numKeys; kIdx++) {
          try {
            var kt = propObj.keyTime(kIdx);
            if (isFinite(kt)) rawKeyTimes.push(kt);
          } catch (kfErr) { /* keyframe read fallback */ }
        }
      }
      rawKeyTimes.sort(function(a, b) { return a - b; });
      var uniqueKeyTimes = [];
      for (var uk = 0; uk < rawKeyTimes.length; uk++) {
        if (uniqueKeyTimes.length === 0 || Math.abs(rawKeyTimes[uk] - uniqueKeyTimes[uniqueKeyTimes.length - 1]) > 0.00001) {
          uniqueKeyTimes.push(rawKeyTimes[uk]);
        }
      }
      if (uniqueKeyTimes.length > 1) {
        var zkMin = uniqueKeyTimes[0];
        var zkSpan = uniqueKeyTimes[uniqueKeyTimes.length - 1] - zkMin;
        var remapZoomKeys = hasLinkedMarkerExpr && exprRange && zkSpan > 0.0005;
        for (var uIdx = 0; uIdx < uniqueKeyTimes.length; uIdx++) {
          try {
            var uTime = uniqueKeyTimes[uIdx];
            var mappedTime = remapZoomKeys
              ? (exprRange.start + ((uTime - zkMin) / zkSpan) * (exprRange.end - exprRange.start))
              : uTime;
            var zPreExpr = remapZoomKeys ? true : false;
            zoomKeyframes.push({
              time: mappedTime,
              lat: latProp.valueAtTime(uTime, zPreExpr),
              lon: lonProp.valueAtTime(uTime, zPreExpr),
              zoom: zoomProp.valueAtTime(uTime, zPreExpr)
            });
          } catch (uErr) { /* keyframe sample fallback */ }
        }
      }
    } else if (hasActiveExpression && !hasLinkedMarkerExpr && exprRange) {
      zoomKeyframes.push({
        time: exprRange.start,
        lat: latProp.valueAtTime(exprRange.start, false),
        lon: lonProp.valueAtTime(exprRange.start, false),
        zoom: zoomProp.valueAtTime(exprRange.start, false)
      });
      zoomKeyframes.push({
        time: exprRange.end,
        lat: latProp.valueAtTime(exprRange.end, false),
        lon: lonProp.valueAtTime(exprRange.end, false),
        zoom: zoomProp.valueAtTime(exprRange.end, false)
      });
    }

    return JSON.stringify({ frames: frames, keyframes: zoomKeyframes });
  } catch (e) {
    var errStr = e.toString().replace(/"/g, '\\"').replace(/\n/g, '\\n');
    return 'error: ' + errStr;
  }
}

function opengeoAddKeyframe(compId, lat, lon, zoom, pitch, bearing) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: comp not found';
  var controller = findLayerByComment(comp, 'opengeo:controller');
  if (!controller) return 'error: controller not found. Please select the OpenGeo Map composition.';
  var cam = opengeoGetCameraProperties(controller);
  if (!cam) return 'error: controller missing Latitude, Longitude, or Zoom controls.';
  var parsedLat = parseFloat(lat);
  var parsedLon = parseFloat(lon);
  var parsedZoom = parseFloat(zoom);
  if (!isFinite(parsedLat) || !isFinite(parsedLon) || !isFinite(parsedZoom)) {
    return 'error: invalid camera keyframe values.';
  }
  return withUndoGroup("OpenGeo: Add Keyframe", function() {
    try {
    var latProp = cam.lat;
    var lonProp = cam.lon;
    var zoomProp = cam.zoom;
    var pitchProp = cam.pitch;
    var bearingProp = cam.bearing;
    var allCamProps = [latProp, lonProp, zoomProp];
    if (pitchProp) allCamProps.push(pitchProp);
    if (bearingProp) allCamProps.push(bearingProp);
    var clearedExpr = false;
    for (var cp = 0; cp < allCamProps.length; cp++) {
      try {
        if (allCamProps[cp].expression && String(allCamProps[cp].expression).indexOf('OPENGEO_CAM_MOTION') !== -1) {
          allCamProps[cp].expression = '';
          clearedExpr = true;
        }
      } catch (ceErr) {}
    }
    if (clearedExpr && typeof opengeoCmRemoveCamMarkers === 'function') {
      opengeoCmRemoveCamMarkers(controller);
    }
    
    var t = comp.time;
    
    // Atomic keyframe seeding: If the camera was static (no keyframes) and the
    // new keyframe is being added at t > 0, preserve the initial framing by
    // setting an anchor keyframe at t = 0 first.
    var isStatic = latProp.numKeys === 0 && lonProp.numKeys === 0 && zoomProp.numKeys === 0 &&
      (!pitchProp || pitchProp.numKeys === 0) && (!bearingProp || bearingProp.numKeys === 0);
    if (isStatic && t > 0.001) {
      latProp.setValueAtTime(0, latProp.valueAtTime(0, false));
      lonProp.setValueAtTime(0, lonProp.valueAtTime(0, false));
      zoomProp.setValueAtTime(0, zoomProp.valueAtTime(0, false));
      if (pitchProp) pitchProp.setValueAtTime(0, pitchProp.valueAtTime(0, false));
      if (bearingProp) bearingProp.setValueAtTime(0, bearingProp.valueAtTime(0, false));
    }
    
    var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
    var clampedLat = Math.max(-85.05112878, Math.min(85.05112878, parsedLat));
    var clampedZoom = Math.max(0, Math.min(maxZ, parsedZoom));
    latProp.setValueAtTime(t, clampedLat);
    lonProp.setValueAtTime(t, parsedLon);
    zoomProp.setValueAtTime(t, clampedZoom);
    if (pitchProp && pitch !== undefined && pitch !== null && isFinite(parseFloat(pitch))) {
      var clampedPitch = Math.max(0, Math.min(45, parseFloat(pitch)));
      pitchProp.setValueAtTime(t, clampedPitch);
    }
    if (bearingProp && bearing !== undefined && bearing !== null && isFinite(parseFloat(bearing))) {
      var unwrappedBearing = typeof opengeoUnwrapTargetBearing === 'function'
        ? opengeoUnwrapTargetBearing(bearingProp, t, bearing)
        : (((parseFloat(bearing) % 360) + 360) % 360);
      bearingProp.setValueAtTime(t, unwrappedBearing);
    }
    
    return 'success';
    } catch (e) {
      var errStr = e.toString().replace(/"/g, '\\"').replace(/\n/g, '\\n');
      return 'error: ' + errStr;
    }
  });
}

function opengeoClearCameraKeyframes(compId) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: comp not found';
  var controller = findLayerByComment(comp, 'opengeo:controller');
  if (!controller) return 'error: controller not found. Please select the OpenGeo Map composition.';
  var cam = opengeoGetCameraProperties(controller);
  if (!cam) return 'error: controller missing Latitude, Longitude, or Zoom controls.';
  return withUndoGroup("OpenGeo: Clear Camera Keyframes", function() {
    try {
      var latProp = cam.lat;
      var lonProp = cam.lon;
      var zoomProp = cam.zoom;
      var pitchProp = cam.pitch;
      var bearingProp = cam.bearing;
      var properties = [latProp, lonProp, zoomProp];
      var values = [
        latProp.valueAtTime(comp.time, false),
        lonProp.valueAtTime(comp.time, false),
        zoomProp.valueAtTime(comp.time, false)
      ];
      if (pitchProp) {
        properties.push(pitchProp);
        values.push(pitchProp.valueAtTime(comp.time, false));
      }
      if (bearingProp) {
        properties.push(bearingProp);
        values.push(bearingProp.valueAtTime(comp.time, false));
      }
      var removed = 0;

      for (var propertyIndex = 0; propertyIndex < properties.length; propertyIndex++) {
        var property = properties[propertyIndex];
        removed += property.numKeys;
        for (var keyIndex = property.numKeys; keyIndex >= 1; keyIndex--) property.removeKey(keyIndex);
        try {
          if (property.expression && String(property.expression).indexOf('OPENGEO_CAM_MOTION') !== -1) {
            property.expression = '';
          }
        } catch (clearExprErr) {}
        property.setValue(values[propertyIndex]);
      }
      if (typeof opengeoCmRemoveCamMarkers === 'function') {
        opengeoCmRemoveCamMarkers(controller);
      }

      return JSON.stringify({
        status: 'success',
        keysRemoved: removed,
        camera: {
          lat: values[0],
          lng: values[1],
          zoom: values[2],
          pitch: pitchProp ? values[3] : 0,
          bearing: bearingProp ? values[pitchProp ? 4 : 3] : 0
        }
      });
    } catch (e) {
      var errStr = e.toString().replace(/"/g, '\\"').replace(/\n/g, '\\n');
      return 'error: ' + errStr;
    }
  });
}

function opengeoSynchronizeKeyframeEasing(compId, easingType, customInfluence) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: comp not found';
  var controller = findLayerByComment(comp, 'opengeo:controller');
  if (!controller) return 'error: controller not found';
  var cam = opengeoGetCameraProperties(controller);
  if (!cam) return 'error: controller missing Latitude, Longitude, or Zoom controls.';
  return withUndoGroup("OpenGeo: Synchronize Camera Easing", function() {
    try {
      var latProp = cam.lat;
      var lonProp = cam.lon;
      var zoomProp = cam.zoom;
      var pitchProp = cam.pitch;
      var bearingProp = cam.bearing;
      var properties = [latProp, lonProp, zoomProp];
      if (pitchProp) properties.push(pitchProp);
      if (bearingProp) properties.push(bearingProp);

      var type = String(easingType || 'EASY_EASE').toUpperCase();
      var defaultInf = (type === 'CINEMATIC') ? 75 : 33.333333;
      var influence = (customInfluence !== undefined && customInfluence !== null && isFinite(Number(customInfluence)))
        ? Math.max(0.1, Math.min(100, Number(customInfluence)))
        : defaultInf;

      var keysUpdated = 0;
      var expressionDriven = false;
      for (var pIdx = 0; pIdx < properties.length; pIdx++) {
        var prop = properties[pIdx];
        if (!prop) continue;
        try {
          if (prop.expression && prop.expressionEnabled !== false && String(prop.expression).indexOf('OPENGEO_CAM_MOTION') !== -1) {
            expressionDriven = true;
          }
        } catch (exCheckErr) {}
        if (prop.numKeys < 1) continue;

        for (var k = 1; k <= prop.numKeys; k++) {
          try {
            if (type === 'LINEAR') {
              prop.setInterpolationTypeAtKey(k, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
            } else {
              var inEase = new KeyframeEase(0, (type === 'EASE_OUT' ? 0.1 : influence));
              var outEase = new KeyframeEase(0, (type === 'EASE_IN' ? 0.1 : influence));
              prop.setInterpolationTypeAtKey(k, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
              prop.setTemporalEaseAtKey(k, [inEase], [outEase]);
            }
            keysUpdated++;
          } catch (easeErr) {
            hError('Failed to apply keyframe ease at key ' + k + ': ' + easeErr);
          }
        }
      }

      return JSON.stringify({
        status: 'success',
        easingType: type,
        influence: influence,
        keysUpdated: keysUpdated,
        expressionDriven: expressionDriven
      });
    } catch (e) {
      var errStr = e.toString().replace(/"/g, '\\"').replace(/\n/g, '\\n');
      return 'error: ' + errStr;
    }
  });
}

// Register trajectory helpers on $._opengeo namespace
$._opengeo.trajectory = {
  getTimelineTrajectory: opengeoGetTimelineTrajectory,
  addKeyframe: opengeoAddKeyframe,
  clearCameraKeyframes: opengeoClearCameraKeyframes,
  synchronizeKeyframeEasing: opengeoSynchronizeKeyframeEasing
};
