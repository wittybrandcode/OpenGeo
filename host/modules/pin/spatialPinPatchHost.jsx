// OpenGeo Spatial Pin Live Property Patcher (ES3)
function opengeoPatchSpatialPinLive(compId, featureId, patch) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = String(featureId || '').replace(/[^A-Za-z0-9._-]/g, '-').substring(0, 160);
  if (!cleanId) return 'error: invalid pin featureId.';
  var p = patch && typeof patch === 'object' ? patch : {};

  var setFxVal = function(fx, effName, val) {
    if (!fx) return;
    try {
      var eff = fx.property(effName);
      if (eff && eff.property(1)) {
        if (typeof opengeoSafeSetPropValue === 'function') opengeoSafeSetPropValue(eff.property(1), comp, val);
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
        if (p.followTheme !== undefined && fx) {
          try {
            var ftEff = fx.property('Follow Theme Palette') || fx.addProperty('ADBE Checkbox Control');
            if (ftEff) {
              ftEff.name = 'Follow Theme Palette';
              if (ftEff.property(1)) {
                if (typeof opengeoSafeSetPropValue === 'function') opengeoSafeSetPropValue(ftEff.property(1), comp, p.followTheme === true ? 1 : 0);
                else ftEff.property(1).setValue(p.followTheme === true ? 1 : 0);
              }
            }
          } catch (eFtP) {}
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
          try {
            var mRoot = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
            if (mRoot && typeof p.iconStyle === 'string' && p.iconStyle && typeof opengeoPinBuildMarkerGeometry === 'function') {
              var isCurDot = Boolean(mRoot.property('Pin Ring'));
              var wantDot = (p.iconStyle === 'classic-dot');
              if (isCurDot !== wantDot) {
                for (var rmi = mRoot.numProperties; rmi >= 1; rmi--) {
                  try { var mc = mRoot.property(rmi); if (mc && typeof mc.remove === 'function') mc.remove(); } catch (eRmc) {}
                }
                var swapCol = p.color !== undefined ? opengeoParseRgbColor(p.color, [0.078, 0.45, 0.9, 1]) : [0.078, 0.45, 0.9, 1];
                var swapRim = p.strokeColor !== undefined ? opengeoParseRgbColor(p.strokeColor, [1, 1, 1, 1]) : [1, 1, 1, 1];
                opengeoPinBuildMarkerGeometry(mRoot, p.iconStyle, swapCol, swapRim);
              }
            }
            if (p.strokeColor !== undefined && mRoot) {
              var mRim = opengeoParseRgbColor(p.strokeColor, [1, 1, 1, 1]);
              var mFillRef = p.color !== undefined ? opengeoParseRgbColor(p.color, [0.06, 0.72, 0.5, 1]) : null;
              if (mFillRef) {
                var fLum = 0.299 * mFillRef[0] + 0.587 * mFillRef[1] + 0.114 * mFillRef[2];
                var rLum = 0.299 * mRim[0] + 0.587 * mRim[1] + 0.114 * mRim[2];
                if (Math.abs(rLum - fLum) < 0.22) mRim = fLum > 0.72 ? [0.05, 0.05, 0.06, 1] : [1, 1, 1, 1];
              }
              var mBody = mRoot.property('Pin Teardrop') || mRoot.property('Pin Ring');
              var mBodyC = mBody && (mBody.property('ADBE Vectors Group') || mBody.property('Contents'));
              var mStr = mBodyC && mBodyC.property('ADBE Vector Graphic - Stroke');
              var mStrC = mStr && (mStr.property('ADBE Vector Stroke Color') || mStr.property(3));
              if (mStrC) {
                if (typeof opengeoSafeSetPropValue === 'function') opengeoSafeSetPropValue(mStrC, comp, mRim);
                else mStrC.setValue(mRim);
              }
            }
          } catch (eRim) {}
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
                if (typeof opengeoSafeSetPropValue === 'function') opengeoSafeSetPropValue(srcText, comp, td);
                else srcText.setValue(td);
              }
            } catch (eTxt) {}
          }
          if (p.attachLabel !== undefined) { try { layer.enabled = p.attachLabel !== false; } catch (eLg) {} }
          try {
            var lblFx = layer.property('ADBE Effect Parade');
            if (lblFx) {
              if (p.animateMarkers !== undefined) setFxVal(lblFx, 'Use Label IN/OUT Markers', p.animateMarkers ? 1 : 0);
              if (typeof p.popDuration === 'number' && isFinite(p.popDuration)) setFxVal(lblFx, 'Label Motion Duration', Math.max(0.1, Math.min(3.0, p.popDuration)));
              if (typeof p.pinDuration === 'number' && isFinite(p.pinDuration)) setFxVal(lblFx, 'Label Display Duration (s)', Math.max(0.5, Math.min(60.0, p.pinDuration)));
            }
            if (typeof p.pinDuration === 'number' && isFinite(p.pinDuration) && typeof opengeoLabelEnsureMarkers === 'function') {
              opengeoLabelEnsureMarkers(layer, comp, Math.max(0.5, Math.min(60.0, p.pinDuration)), undefined, true);
            }
          } catch (ePinLblTim) {}
          if (typeof opengeoLabelPatchTextColorsInPlace === 'function') {
            opengeoLabelPatchTextColorsInPlace(layer, comp, p.plateText, p.plateBg, p.color, p.color);
          }
        } else if (role === 'label_bg') {
          if (nextName) { try { layer.name = nextName + ' Label BG'; } catch (eB) {} }
          if (p.attachLabel !== undefined) { try { layer.enabled = p.attachLabel !== false; } catch (eBg) {} }
          if (typeof opengeoLabelPatchPlateColorsInPlace === 'function') {
            opengeoLabelPatchPlateColorsInPlace(layer, comp, p.plateBg, p.color, p.color);
          }
          if (p.plateBg !== undefined) {
            try {
              var bgRgb = opengeoParseRgbColor(p.plateBg, [0.043, 0.059, 0.09, 1]);
              var lbgC = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
              var lbgG = lbgC && (lbgC.property('Label Box') || lbgC.property(1));
              var lbgGC = lbgG && (lbgG.property('ADBE Vectors Group') || lbgG.property('Contents'));
              var lbgF = lbgGC && lbgGC.property('ADBE Vector Graphic - Fill');
              var lbgFC = lbgF && (lbgF.property('ADBE Vector Fill Color') || lbgF.property(4));
              if (lbgFC) {
                if (typeof opengeoSafeSetPropValue === 'function') opengeoSafeSetPropValue(lbgFC, comp, bgRgb);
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

