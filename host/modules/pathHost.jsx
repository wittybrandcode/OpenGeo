// ============================================================================
// OpenGeo ExtendScript Host: Ground Path & Vehicle Route Engine (ES3 Strict)
// Builds continuous multi-stop roads/paths, smooth Look-Ahead Vehicle Tracker,
// built-in vector vehicles (car/truck/bus/train/ship/arrow/pin/dot),
// auto-triggered Smart Checkpoints, Dwell Pause timing, IN/STOP/OUT markers,
// and non-destructive Live Patch.
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};
$._opengeo.path = $._opengeo.path || {};


function opengeoPathSetupRig(outerComp, mapLayerName, primaryShape, payload, featurePrefix) {
  var created = 0;
  // 1. Road stroke styling (double-road, casing, dashes, gradient, glow)
  opengeoPathApplyRoadStyling(primaryShape, payload);

  // 1b. Attach live Label controls on primaryShape
  try {
    var pFx = primaryShape.property('ADBE Effect Parade');
    if (pFx) {
      var aoCtrl = pFx.property('Auto-Orient Label to Camera');
      if (aoCtrl && aoCtrl.property(1) && payload.labelAutoOrient !== undefined) {
        aoCtrl.property(1).setValue(payload.labelAutoOrient === false ? 0 : 1);
      }
      var initR = payload.labelRounded === false ? 0 : Math.max(0, Math.min(40, payload.labelCornerRadius !== undefined ? Number(payload.labelCornerRadius) : 12));
      opengeoVectorAddSlider(pFx, 'Label Corner Radius', initR);
      opengeoVectorAddSlider(pFx, 'Label Padding X', Math.max(8, Math.min(96, (Number(payload.labelPaddingX) || 14) * 2)));
      opengeoVectorAddSlider(pFx, 'Label Padding Y', Math.max(4, Math.min(64, (Number(payload.labelPaddingY) || 7) * 2)));
      opengeoVectorAddSlider(pFx, 'Label BG Opacity', Math.max(0, Math.min(100, payload.labelBgOpacity !== undefined ? Number(payload.labelBgOpacity) : 88)));
      opengeoVectorAddSlider(pFx, 'Label Rotation', Math.max(-180, Math.min(180, Number(payload.labelRotation) || 0)));
    }
  } catch (fxErr) {}

  // 2. Optional translucent upcoming guide line
  created += opengeoPathCreateGuideLayer(outerComp, mapLayerName, primaryShape, payload, featurePrefix);

  // 3. Timing, Dwell Pause & Interactive IN / STOP / OUT Markers
  opengeoPathSetupTimingAndMarkers(primaryShape, payload, outerComp);

  // 4. Smart Checkpoints (Start + Stops + End)
  var stops = (Object.prototype.toString.call(payload.pathStops) === '[object Array]') ? payload.pathStops : [];
  for (var i = 0; i < stops.length; i++) {
    created += opengeoPathCreateStopNode(outerComp, mapLayerName, primaryShape, payload, stops[i], i, featurePrefix);
  }

  // 5. Smooth Look-Ahead Vehicle Tracker + Built-in Vehicle + Live Distance HUD
  var vehRes = opengeoPathCreateVehicleRig(outerComp, mapLayerName, primaryShape, payload, featurePrefix);
  created += Number(vehRes.count) || 0;
  if (vehRes.tracker && payload.showDistanceCounter === true && typeof opengeoRouteCreateDistanceCounter === 'function') {
    created += opengeoRouteCreateDistanceCounter(outerComp, mapLayerName, primaryShape, vehRes.tracker, payload, featurePrefix);
  }

  // 6. Timeline hygiene (unified label color + auto-shy supporting sub-layers;
  // keep primaryShape + user-requested Vehicle Tracker Null visible as control layers)
  if (typeof opengeoRouteApplyTimelineHygiene === 'function') {
    var pathExtraVisible = (payload.trackPathNull === true && vehRes.tracker) ? [vehRes.tracker] : null;
    opengeoRouteApplyTimelineHygiene(outerComp, featurePrefix, primaryShape, payload, pathExtraVisible);
  }
  return created;
}

function opengeoPathPatchLive(compId, featureId, patch) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  var p = patch && typeof patch === 'object' ? patch : {};

  return withUndoGroup('OpenGeo: Live Patch Path', function() {
    var updated = 0;
    var maxStopIdx = -1;
    var refs = { primaryShape: null, guide: null, tracker: null, vehicle: null, counter: null, counterBg: null, stopLayers: {} };
    for (var scanIdx = 1; scanIdx <= comp.numLayers; scanIdx++) {
      var scanLayer = comp.layer(scanIdx);
      if (!scanLayer) continue;
      var scanCmt = String(scanLayer.comment || '');
      if (scanCmt.indexOf(prefix + 'stop_') === 0) {
        var sm = /^stop_(\d+)_/.exec(scanCmt.substring(prefix.length));
        if (sm) {
          var sNum = parseInt(sm[1], 10);
          if (sNum > maxStopIdx) maxStopIdx = sNum;
        }
      }
    }
    for (var index = 1; index <= comp.numLayers; index++) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (cmt.indexOf(prefix) !== 0) continue;
      var role = cmt.substring(prefix.length);
      var fx = layer.property('ADBE Effect Parade');
      if (role.indexOf('shape:') === 0 && !refs.primaryShape) refs.primaryShape = layer;
      else if (role === 'guide') refs.guide = layer;
      else if (role === 'tracker') refs.tracker = layer;
      else if (role === 'vehicle') refs.vehicle = layer;
      else if (role === 'counter') refs.counter = layer;
      else if (role === 'counter_bg') refs.counterBg = layer;

      if (role === 'controller' && p.pathState && typeof p.pathState === 'object') {
        try {
          var mProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
          var mVal = new MarkerValue(String(p.pathState.name || layer.name || cleanId));
          mVal.cuePointName = cleanId;
          mVal.comment = 'opengeo:pathState:' + JSON.stringify(p.pathState);
          mProp.setValueAtTime(0, mVal);
          updated++;
        } catch (mErr) {}
      } else if (role.indexOf('shape:') === 0 && fx) {
        try { if ((Object.prototype.toString.call(p.strokeColor) === '[object Array]') && fx.property('Stroke Color')) opengeoSetPropValueSafe(fx.property('Stroke Color').property(1), comp, p.strokeColor); } catch (e1) {}
        try {
          var pRamp = fx.property('ADBE Ramp') || fx.property('Gradient Ramp');
          if (pRamp) {
            var pStops = (Object.prototype.toString.call(p.stops) === '[object Array]') ? p.stops : [];
            var psC = (pStops.length > 0 && (Object.prototype.toString.call(pStops[0].discColor) === '[object Array]')) ? pStops[0].discColor : (((Object.prototype.toString.call(p.originColor) === '[object Array]')) ? p.originColor : ((Object.prototype.toString.call(p.strokeColor) === '[object Array]') ? p.strokeColor : null));
            var pLastStop = pStops.length > 1 ? pStops[pStops.length - 1] : null;
            var peC = (pLastStop && Object.prototype.toString.call(pLastStop.discColor) === '[object Array]') ? pLastStop.discColor : ((Object.prototype.toString.call(p.destinationColor) === '[object Array]') ? p.destinationColor : ((Object.prototype.toString.call(p.strokeColor) === '[object Array]') ? p.strokeColor : null));
            if (psC && pRamp.property(2)) opengeoSetPropValueSafe(pRamp.property(2), comp, [psC[0], psC[1], psC[2], 1]);
            if (peC && pRamp.property(4)) opengeoSetPropValueSafe(pRamp.property(4), comp, [peC[0], peC[1], peC[2], 1]);
          }
        } catch (ePRamp) {}
        try { if (p.strokeWidth !== undefined && fx.property('Stroke Width')) opengeoSetPropValueSafe(fx.property('Stroke Width').property(1), comp, Math.max(0.5, Number(p.strokeWidth))); } catch (e2) {}
        try { if (p.standUpright !== undefined && fx.property('Stand Upright 90')) opengeoSetPropValueSafe(fx.property('Stand Upright 90').property(1), comp, p.standUpright === true ? 1 : 0); } catch (e3) {}
        try { if (p.labelAutoOrient !== undefined && fx.property('Auto-Orient Label to Camera')) opengeoSetPropValueSafe(fx.property('Auto-Orient Label to Camera').property(1), comp, p.labelAutoOrient === false ? 0 : 1); } catch (e4) {}
        try { if (p.labelCornerRadius !== undefined && fx.property('Label Corner Radius')) opengeoSetPropValueSafe(fx.property('Label Corner Radius').property(1), comp, Math.max(0, Math.min(40, Number(p.labelCornerRadius)))); } catch (e5) {}
        try { if (p.labelPaddingX !== undefined && fx.property('Label Padding X')) opengeoSetPropValueSafe(fx.property('Label Padding X').property(1), comp, Math.max(8, Math.min(96, Number(p.labelPaddingX) * 2))); } catch (e6) {}
        try { if (p.labelPaddingY !== undefined && fx.property('Label Padding Y')) opengeoSetPropValueSafe(fx.property('Label Padding Y').property(1), comp, Math.max(4, Math.min(64, Number(p.labelPaddingY) * 2))); } catch (e7) {}
        try { if (p.labelBgOpacity !== undefined && fx.property('Label BG Opacity')) opengeoSetPropValueSafe(fx.property('Label BG Opacity').property(1), comp, Math.max(0, Math.min(100, Number(p.labelBgOpacity)))); } catch (e8) {}
        try { if (p.labelRotation !== undefined && fx.property('Label Rotation')) opengeoSetPropValueSafe(fx.property('Label Rotation').property(1), comp, Math.max(-180, Math.min(180, Number(p.labelRotation)))); } catch (e9) {}
        updated++;
      } else if (role === 'tracker' && fx) {
        try { if (p.turnSmoothing !== undefined && fx.property('Turn Smoothing %')) opengeoSetPropValueSafe(fx.property('Turn Smoothing %').property(1), comp, Math.max(0, Math.min(100, Number(p.turnSmoothing)))); } catch (eTs) {}
        try { if (p.vehicleAngleOffset !== undefined && fx.property('Heading Offset')) opengeoSetPropValueSafe(fx.property('Heading Offset').property(1), comp, Math.max(-180, Math.min(180, Number(p.vehicleAngleOffset)))); } catch (eHo) {}
        updated++;
      } else if (role === 'vehicle' && fx) {
        try { if (p.vehicleSize !== undefined && fx.property('Vehicle Size')) opengeoSetPropValueSafe(fx.property('Vehicle Size').property(1), comp, Math.max(10, Math.min(80, Number(p.vehicleSize)))); } catch (eVs) {}
        try {
          if ((Object.prototype.toString.call(p.vehicleColor) === '[object Array]') && p.vehicleColor.length >= 3) {
            var vRgba = [p.vehicleColor[0], p.vehicleColor[1], p.vehicleColor[2], 1];
            if (fx.property('Vehicle Color')) opengeoSetPropValueSafe(fx.property('Vehicle Color').property(1), comp, vRgba);
            else if (typeof opengeoVectorAddColor === 'function') opengeoVectorAddColor(fx, 'Vehicle Color', vRgba);
            // Also directly update Fill on legacy vehicle layers created before expression binding
            var vRoot = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
            var vGrp = vRoot && (vRoot.property('Vehicle Graphic') || vRoot.property(1));
            var vGC = vGrp && (vGrp.property('ADBE Vectors Group') || vGrp.property('Contents'));
            if (vGC) {
              for (var vci = 1; vci <= vGC.numProperties; vci++) {
                var vIt = vGC.property(vci);
                if (vIt && vIt.matchName === 'ADBE Vector Graphic - Fill') {
                  var vfc = vIt.property('ADBE Vector Fill Color') || vIt.property(4);
                  if (vfc) {
                    opengeoSetPropValueSafe(vfc, comp, vRgba);
                    if (!vfc.expression || String(vfc.expression).indexOf('Vehicle Color') === -1) {
                      try { vfc.expression = 'try { effect("Vehicle Color")(1).value; } catch(e) { value; }'; } catch (vfe) {}
                    }
                  }
                }
              }
            }
          }
        } catch (eVc) {}
        if (p.autoShy !== undefined) { try { layer.shy = p.autoShy !== false; } catch (eShyV) {} }
        updated++;
      } else if (role === 'counter') {
        if ((Object.prototype.toString.call(p.plateText) === '[object Array]') && p.plateText.length >= 3) {
          try {
            var pCntSrc = opengeoProp(opengeoProp(layer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || layer.property('Source Text');
            if (pCntSrc) {
              var pCntDoc = pCntSrc.value;
              pCntDoc.applyFill = true;
              pCntDoc.fillColor = [p.plateText[0], p.plateText[1], p.plateText[2]];
              opengeoSetPropValueSafe(pCntSrc, comp, pCntDoc);
            }
          } catch (ePCnt) {}
        }
        if (typeof opengeoLabelPatchTextColorsInPlace === 'function') {
          opengeoLabelPatchTextColorsInPlace(layer, comp, p.plateText, p.plateBg, p.strokeColor, p.strokeColor);
        }
        if (p.autoShy !== undefined) { try { layer.shy = p.autoShy !== false; } catch (eShyPC) {} }
        updated++;
      } else if (role === 'counter_bg') {
        if (typeof opengeoLabelPatchPlateColorsInPlace === 'function') {
          opengeoLabelPatchPlateColorsInPlace(layer, comp, p.plateBg, p.strokeColor, p.strokeColor);
        }
        if (p.autoShy !== undefined) { try { layer.shy = p.autoShy !== false; } catch (eShyPCBg) {} }
        updated++;
      } else if (role.indexOf('stop_') === 0) {
        var stopMatch = /^stop_(\d+)_(disc|label|bg)$/.exec(role);
        if (stopMatch) {
          var sIdx = parseInt(stopMatch[1], 10);
          var sKind = stopMatch[2];
          if (!refs.stopLayers[sIdx]) refs.stopLayers[sIdx] = {};
          refs.stopLayers[sIdx][sKind] = layer;
          var hasStops = (Object.prototype.toString.call(p.stops) === '[object Array]');
          var st = (hasStops && sIdx >= 0 && sIdx < p.stops.length) ? p.stops[sIdx] : null;
          var fbDiscCol = (st && (Object.prototype.toString.call(st.discColor) === '[object Array]'))
            ? st.discColor
            : (sIdx === 0
              ? p.originColor
              : (maxStopIdx > 0 && sIdx === maxStopIdx ? (p.destinationColor || p.waypointColor) : (p.waypointColor || p.destinationColor)));
          if (sKind === 'disc' && fx) {
            try { if ((Object.prototype.toString.call(fbDiscCol) === '[object Array]') && fx.property('Disc Color')) opengeoSetPropValueSafe(fx.property('Disc Color').property(1), comp, fbDiscCol); } catch (eSdc) {}
            if ((Object.prototype.toString.call(p.rimStrokeColor) === '[object Array]') && p.rimStrokeColor.length >= 3) {
              try {
                var sdRoot = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
                var sdCore = sdRoot && (sdRoot.property('Disc Core') || sdRoot.property('Core Disc') || sdRoot.property(1));
                var sdC = sdCore && (sdCore.property('ADBE Vectors Group') || sdCore.property('Contents'));
                var sdStr = sdC && sdC.property('ADBE Vector Graphic - Stroke');
                var sdStrC = sdStr && (sdStr.property('ADBE Vector Stroke Color') || sdStr.property(3));
                if (sdStrC && !sdStrC.expression) opengeoSetPropValueSafe(sdStrC, comp, [p.rimStrokeColor[0], p.rimStrokeColor[1], p.rimStrokeColor[2], 1]);
              } catch (eSrim) {}
            }
            if (st) {
              try { if (st.discSize !== undefined && fx.property('Disc Size')) opengeoSetPropValueSafe(fx.property('Disc Size').property(1), comp, Math.max(6, Math.min(64, Number(st.discSize)))); } catch (eSds) {}
              try { if (st.showDisc !== undefined) layer.enabled = st.showDisc !== false; } catch (eSde) {}
            }
          } else if (sKind === 'label') {
            if (st) { try { if (st.showLabel !== undefined) layer.enabled = st.showLabel !== false; } catch (eSle) {} }
            if ((st && typeof st.name === 'string' && st.name.replace(/^\s+|\s+$/g, '')) || ((Object.prototype.toString.call(p.plateText) === '[object Array]') && p.plateText.length >= 3)) {
              try {
                var stSrc = opengeoProp(opengeoProp(layer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || layer.property('Source Text');
                if (stSrc) {
                  var stDoc = stSrc.value;
                  if (st && typeof st.name === 'string' && st.name.replace(/^\s+|\s+$/g, '')) stDoc.text = st.name.replace(/^\s+|\s+$/g, '');
                  if ((Object.prototype.toString.call(p.plateText) === '[object Array]') && p.plateText.length >= 3) { stDoc.applyFill = true; stDoc.fillColor = [p.plateText[0], p.plateText[1], p.plateText[2]]; }
                  opengeoSetPropValueSafe(stSrc, comp, stDoc);
                }
              } catch (eStTxt) {}
            }
            if (fx) {
              try { if (p.labelCornerRadius !== undefined && fx.property('Label Corner Radius')) opengeoSetPropValueSafe(fx.property('Label Corner Radius').property(1), comp, Math.max(0, Math.min(40, Number(p.labelCornerRadius)))); } catch (ePlcr) {}
              try { if (p.labelPaddingX !== undefined && fx.property('Label Padding X')) opengeoSetPropValueSafe(fx.property('Label Padding X').property(1), comp, Math.max(2, Math.min(48, Number(p.labelPaddingX)))); } catch (ePlpx) {}
              try { if (p.labelPaddingY !== undefined && fx.property('Label Padding Y')) opengeoSetPropValueSafe(fx.property('Label Padding Y').property(1), comp, Math.max(2, Math.min(32, Number(p.labelPaddingY)))); } catch (ePlpy) {}
              try { if (p.labelBgOpacity !== undefined && fx.property('Label BG Opacity')) opengeoSetPropValueSafe(fx.property('Label BG Opacity').property(1), comp, Math.max(0, Math.min(100, Number(p.labelBgOpacity)))); } catch (ePlbo) {}
            }
            if (typeof opengeoLabelPatchTextColorsInPlace === 'function') {
              opengeoLabelPatchTextColorsInPlace(layer, comp, p.plateText, p.plateBg, fbDiscCol, fbDiscCol);
            }
          } else if (sKind === 'bg') {
            if (st) { try { if (st.showLabel !== undefined) layer.enabled = st.showLabel !== false; } catch (eSbe) {} }
            if (typeof opengeoLabelPatchPlateColorsInPlace === 'function') {
              opengeoLabelPatchPlateColorsInPlace(layer, comp, p.plateBg, fbDiscCol, fbDiscCol);
            }
            try {
              var pbgC = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
              var pbgG = pbgC && (pbgC.property('Callout Plate') || pbgC.property(1));
              var pbgGC = pbgG && (pbgG.property('ADBE Vectors Group') || pbgG.property('Contents'));
              if (pbgGC) {
                if ((Object.prototype.toString.call(p.plateBg) === '[object Array]') && p.plateBg.length >= 3) {
                  var pbgF = pbgGC.property('ADBE Vector Graphic - Fill');
                  var pbgFC = pbgF && (pbgF.property('ADBE Vector Fill Color') || pbgF.property(4));
                  if (pbgFC) opengeoSetPropValueSafe(pbgFC, comp, [p.plateBg[0], p.plateBg[1], p.plateBg[2], 1]);
                }
                if ((Object.prototype.toString.call(fbDiscCol) === '[object Array]') && fbDiscCol.length >= 3) {
                  var pbgS = pbgGC.property('ADBE Vector Graphic - Stroke');
                  var pbgSC = pbgS && (pbgS.property('ADBE Vector Stroke Color') || pbgS.property(3));
                  if (pbgSC) opengeoSetPropValueSafe(pbgSC, comp, [fbDiscCol[0], fbDiscCol[1], fbDiscCol[2], 1]);
                }
              }
            } catch (ePbgCol) {}
          }
          updated++;
        }
        if (p.autoShy !== undefined) { try { layer.shy = p.autoShy !== false; } catch (eShySt) {} }
      } else if (p.autoShy !== undefined && role !== 'tracker') {
        try { layer.shy = p.autoShy !== false; } catch (eShyP) {}
      }
    }
    if (refs.primaryShape) {
      var mapCtrlP = typeof findLayerByComment === 'function' ? findLayerByComment(comp, 'opengeo:controller') : null;
      var mapLayerNameP = mapCtrlP ? mapCtrlP.name : 'Map';
      if (typeof opengeoPathPatchRoadStylingInPlace === 'function') opengeoPathPatchRoadStylingInPlace(refs.primaryShape, comp, p);
      if (p.geometryChanged === true && typeof opengeoPathPatchGeometryInPlace === 'function') opengeoPathPatchGeometryInPlace(comp, refs.primaryShape, refs, mapLayerNameP, p);
      if (typeof opengeoPathPatchVehicleInPlace === 'function') opengeoPathPatchVehicleInPlace(comp, refs.primaryShape, refs.tracker, refs.vehicle, mapLayerNameP, p);
      if (p.timingChanged === true && typeof opengeoPathPatchTimingInPlace === 'function') opengeoPathPatchTimingInPlace(refs.primaryShape, comp, p);
      if (Object.prototype.toString.call(p.stops) === '[object Array]' && typeof opengeoPathPatchStopDiscStyleInPlace === 'function') {
        for (var dsi = 0; dsi < p.stops.length; dsi++) {
          if (p.stops[dsi] && p.stops[dsi].discStyleChanged === true && refs.stopLayers[dsi] && refs.stopLayers[dsi].disc) {
            opengeoPathPatchStopDiscStyleInPlace(refs.stopLayers[dsi].disc, p.stops[dsi], p);
          }
        }
      }
      if (typeof opengeoPathPatchOptionalSubLayers === 'function') opengeoPathPatchOptionalSubLayers(comp, mapLayerNameP, refs.primaryShape, refs, prefix, p);
    }
    if (p.autoShy === true) { try { comp.hideShyLayers = true; } catch (eCompShyP) {} }
    return JSON.stringify({ featureId: cleanId, updated: updated });
  });
}

if (typeof opengeoVectorRegisterRigHandler === 'function') {
  opengeoVectorRegisterRigHandler('ground-path', opengeoPathSetupRig);
}
if (typeof opengeoVectorRegisterListExtractor === 'function') {
  opengeoVectorRegisterListExtractor({
    prefix: 'path-',
    onController: function(entry, layer) {
      if (!entry.pathMeta) entry.pathMeta = { pathState: null, liveEffects: {} };
      try {
        var mProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
        if (mProp && mProp.numKeys >= 1) {
          var mVal = mProp.keyValue(1);
          var mCmt = mVal && mVal.comment ? String(mVal.comment) : '';
          if (mCmt.indexOf('opengeo:pathState:') === 0) entry.pathMeta.pathState = JSON.parse(mCmt.substring('opengeo:pathState:'.length));
        }
      } catch (psErr) {}
    },
    onShape: function(entry, layer) {
      if (!entry.pathMeta) entry.pathMeta = { pathState: null, liveEffects: {} };
      try {
        var fx = layer.property('ADBE Effect Parade');
        if (!fx) return;
        var e1 = fx.property('Stroke Width'); if (e1 && e1.property(1)) entry.pathMeta.liveEffects.strokeWidth = Number(e1.property(1).value);
        var e2 = fx.property('Stroke Color'); if (e2 && e2.property(1)) { entry.pathMeta.liveEffects.strokeColor = e2.property(1).value; entry.pathMeta.liveEffects.strokeColorHex = opengeoVectorRgbToHex(e2.property(1).value, '#f59e0b'); }
        var e3 = fx.property('Label Corner Radius'); if (e3 && e3.property(1)) entry.pathMeta.liveEffects.labelCornerRadius = Number(e3.property(1).value);
        var e4 = fx.property('Label Rotation'); if (e4 && e4.property(1)) entry.pathMeta.liveEffects.labelRotation = Number(e4.property(1).value);
        var e5 = fx.property('Auto-Orient Label to Camera'); if (e5 && e5.property(1)) entry.pathMeta.liveEffects.labelAutoOrient = Number(e5.property(1).value) === 1;
        var e6 = fx.property('Stand Upright 90'); if (e6 && e6.property(1)) entry.pathMeta.liveEffects.standUpright = Number(e6.property(1).value) === 1;
      } catch (pfxErr) {}
    },
    onRole: function(entry, layer, id, role) {
      if (role !== 'tracker') return;
      if (!entry.pathMeta) entry.pathMeta = { pathState: null, liveEffects: {} };
      entry.pathMeta.hasTracker = true;
      try {
        var fx = layer.property('ADBE Effect Parade');
        if (!fx) return;
        var sm = fx.property('Turn Smoothing %'); if (sm && sm.property(1)) entry.pathMeta.liveEffects.turnSmoothing = Number(sm.property(1).value);
        var hd = fx.property('Heading Offset'); if (hd && hd.property(1)) entry.pathMeta.liveEffects.vehicleAngleOffset = Number(hd.property(1).value);
      } catch (ptxErr) {}
    }
  });
}

$._opengeo.path.host = {
  setupRig: opengeoPathSetupRig,
  patchLive: opengeoPathPatchLive
};

