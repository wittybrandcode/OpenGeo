// ============================================================================
// OpenGeo Host Module: Centralized Label & Callout Engine (Ring 0)
// Strict ES3 / Pure ASCII
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

function opengeoLabelSafeSet(prop, comp, val) {
  if (!prop) return;
  try {
    if (typeof opengeoSetPropValueSafe === 'function') opengeoSetPropValueSafe(prop, comp, val);
    else if (prop.numKeys > 0 && comp) prop.setValueAtTime(comp.time, val);
    else prop.setValue(val);
  } catch (eSet) {}
}

function opengeoLabelEnsureEffect(fx, matchName, ctrlName, val, comp) {
  if (!fx) return null;
  var eff = null;
  try { eff = fx.property(ctrlName); } catch (e0) {}
  if (!eff) {
    try {
      eff = fx.addProperty(matchName);
      if (eff) eff.name = ctrlName;
    } catch (eAdd) {
      return null;
    }
  }
  if (eff && eff.property(1) && val !== undefined) {
    opengeoLabelSafeSet(eff.property(1), comp, val);
  }
  return eff;
}

function opengeoLabelIsRtlText(text) {
  var s = String(text || '');
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if ((c >= 1424 && c <= 2303) || (c >= 64336 && c <= 65279)) return true;
  }
  return false;
}

function opengeoLabelParseRgba(val, fb) {
  if ((Object.prototype.toString.call(val) === '[object Array]') && val.length >= 3) {
    return [
      Math.max(0, Math.min(1, Number(val[0]) || 0)),
      Math.max(0, Math.min(1, Number(val[1]) || 0)),
      Math.max(0, Math.min(1, Number(val[2]) || 0)),
      1
    ];
  }
  if (typeof opengeoThemeParseColor === 'function') return opengeoThemeParseColor(val, fb);
  return ((Object.prototype.toString.call(fb) === '[object Array]') && fb.length >= 3) ? [fb[0], fb[1], fb[2], 1] : [1, 1, 1, 1];
}

function opengeoLabelEnsureMarkers(textLayer, comp, durSec, startTimeOpt, forceUpdateOut) {
  try {
    var mProp = opengeoProp(textLayer, 'ADBE Marker', 'Marker');
    if (!mProp || typeof MarkerValue === 'undefined') return;
    var d = Math.max(0.5, Math.min(60, Number(durSec) || 4.0));
    var inIdx = -1;
    var outIdx = -1;
    var tIn = (startTimeOpt !== undefined && isFinite(Number(startTimeOpt)))
      ? Math.max(0, Number(startTimeOpt))
      : Math.max(0, Number(comp && comp.time) || 0);
    var numK = Number(mProp.numKeys) || 0;
    for (var mi = 1; mi <= numK; mi++) {
      var mv = mProp.keyValue(mi);
      var cm = mv && mv.comment ? String(mv.comment).toUpperCase() : '';
      if (cm === 'IN') {
        inIdx = mi;
        tIn = Math.max(0, Number(mProp.keyTime(mi)) || 0);
      } else if (cm === 'OUT') {
        outIdx = mi;
      }
    }
    if (inIdx <= 0) {
      var mkIn = new MarkerValue('IN');
      mkIn.duration = 0;
      try { mkIn.label = 9; } catch (eL1) {}
      mProp.setValueAtTime(tIn, mkIn);
    }
    if (outIdx <= 0 || forceUpdateOut === true) {
      if (outIdx > 0 && typeof mProp.removeKey === 'function') {
        try { mProp.removeKey(outIdx); } catch (eRmOut) {}
      }
      var mkOut = new MarkerValue('OUT');
      mkOut.duration = 0;
      try { mkOut.label = 11; } catch (eL2) {}
      mProp.setValueAtTime(tIn + d, mkOut);
    }
  } catch (eMk) {}
}

function opengeoLabelBuildProgressExprBody(targetPrefix, durSec, motionStyle, defaultHoldSec) {
  var d = Math.max(0.05, Math.min(3.0, Number(durSec) || 0.4)).toFixed(2);
  var h = Math.max(0.5, Math.min(60.0, Number(defaultHoldSec) || 4.0)).toFixed(1);
  var mStyle = String(motionStyle || 'none');
  var fxRef = targetPrefix ? (targetPrefix + 'effect') : 'effect';
  var mkRef = targetPrefix ? (targetPrefix + 'marker') : 'marker';
  var inPtRef = targetPrefix ? (targetPrefix + 'inPoint') : 'inPoint';
  var outPtRef = targetPrefix ? (targetPrefix + 'outPoint') : 'outPoint';
  var calcExpr = (mStyle === 'none')
    ? '  prog = (time < tIn) ? 0 : ((fadeOut && time > tOut) ? 0 : 1);\n'
    : '  var pIn = (time <= tIn) ? 0 : easeOut(time, tIn, tIn + d, 0, 1);\n' +
      '  var pOut = (!fadeOut) ? 1 : ((time >= tOut) ? 0 : easeIn(time, tOut - d, tOut, 1, 0));\n' +
      '  prog = Math.max(0, Math.min(1, Math.min(pIn, pOut)));\n';
  return (
    'var useM = 1, fadeOut = 1, d = ' + d + ', holdD = ' + h + ', prog = 1;\n' +
    'try { useM = ' + fxRef + '("Use Label IN/OUT Markers")(1).value == 1 ? 1 : 0; } catch(eUm) {}\n' +
    'try { fadeOut = ' + fxRef + '("Auto-Hide at OUT Marker")(1).value == 1 ? 1 : 0; } catch(eFo) {}\n' +
    'try { d = Math.max(0.05, ' + fxRef + '("Label Motion Duration")(1).value); } catch(eD) {}\n' +
    'try { holdD = Math.max(0.2, ' + fxRef + '("Label Display Duration (s)")(1).value); } catch(eHd) {}\n' +
    'if (useM == 1) {\n' +
    '  var tIn = ' + inPtRef + ', tOut = ' + outPtRef + ', hasIn = false, hasOut = false;\n' +
    '  try {\n' +
    '    var mp = ' + mkRef + ';\n' +
    '    for (var i = 1; i <= mp.numKeys; i++) {\n' +
    '      var cm = String(mp.key(i).comment || "").toUpperCase();\n' +
    '      if (cm == "IN") { tIn = mp.key(i).time; hasIn = true; }\n' +
    '      else if (cm == "OUT") { tOut = mp.key(i).time; hasOut = true; }\n' +
    '    }\n' +
    '  } catch(eM) {}\n' +
    '  if (hasIn && !hasOut) { tOut = tIn + holdD; }\n' +
    calcExpr +
    '}\n'
  );
}

function opengeoLabelBuildMarkerProgressExpr(durSec, motionStyle, defaultHoldSec) {
  return opengeoLabelBuildProgressExprBody('', durSec, motionStyle, defaultHoldSec);
}

function opengeoLabelBuildParentProgressExpr(durSec, motionStyle, defaultHoldSec) {
  return opengeoLabelBuildProgressExprBody('parent.', durSec, motionStyle, defaultHoldSec);
}

function opengeoLabelBuildBaseOpacityGate(textLayer, category) {
  var cat = String(category || '');
  if (cat === 'location') {
    return (
      'var _baseOp = 100;\n' +
      'if (hasParent) { try { if (parent.effect("Show Pin")(1).value != 1) _baseOp = 0; } catch(eSp) {} }\n'
    );
  }
  var shpName = '';
  try {
    var opP = opengeoTransformProp(textLayer, 'ADBE Opacity', 'Opacity');
    var ex = opP && opP.expression ? String(opP.expression) : '';
    var m = /thisComp\.layer\("([^"]+)"\)/.exec(ex);
    if (m && m[1]) shpName = m[1];
  } catch (eShp) {}
  if (!shpName) return 'var _baseOp = 100;\n';
  if (cat === 'routeHud') {
    return (
      'var _baseOp = 100;\n' +
      'try {\n' +
      '  var _gShp = thisComp.layer("' + shpName + '");\n' +
      '  if (_gShp.effect("Visible")(1).value != 1) _baseOp = 0;\n' +
      '  if (_gShp.effect("Trim End")(1).value <= 1) _baseOp = 0;\n' +
      '} catch(eBg) {}\n'
    );
  }
  return (
    'var _baseOp = 100;\n' +
    'try {\n' +
    '  var _gShp = thisComp.layer("' + shpName + '");\n' +
    '  if (_gShp.effect("Visible")(1).value != 1) _baseOp = 0;\n' +
    '  if (_gShp.effect("Show Label")(1).value != 1) _baseOp = 0;\n' +
    '} catch(eBg) {}\n'
  );
}

function opengeoLabelApplyTextStyling(comp, textLayer, profile, plateBg, plateText) {
  try {
    var srcText = opengeoProp(opengeoProp(textLayer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || textLayer.property('Source Text');
    if (!srcText) return '';
    var doc = srcText.value;
    var rawText = String(doc.text || '');
    if (profile.uppercase === true && !opengeoLabelIsRtlText(rawText)) {
      doc.text = rawText.toUpperCase();
    }
    if (profile.fontSize !== undefined && isFinite(Number(profile.fontSize))) {
      doc.fontSize = Math.max(10, Math.min(96, Number(profile.fontSize)));
    }
    if (profile.tracking !== undefined && isFinite(Number(profile.tracking))) {
      try { doc.tracking = Math.max(-50, Math.min(300, Number(profile.tracking))); } catch (eTrk) {}
    }
    doc.applyFill = true;
    doc.fillColor = [plateText[0], plateText[1], plateText[2]];
    var isNone = String(profile.plateStyle || 'box') === 'none';
    var bgLum = 0.299 * plateBg[0] + 0.587 * plateBg[1] + 0.114 * plateBg[2];
    if (isNone) {
      doc.applyStroke = true;
      doc.strokeColor = bgLum > 0.65 ? [0.95, 0.94, 0.91] : [0.05, 0.08, 0.14];
      doc.strokeWidth = 3.5;
      doc.strokeOverFill = false;
    } else {
      doc.applyStroke = false;
      doc.strokeWidth = 0;
    }
    try { doc.justification = ParagraphJustification.CENTER_JUSTIFY; } catch (eJ) {}
    opengeoLabelSafeSet(srcText, comp, doc);
    return String(doc.text || rawText);
  } catch (eTxt) {
    return '';
  }
}

function opengeoLabelBuildPlateGeometry(bgContents, plateStyle, motionStyle, profile, plateBg, accentCol, borderCol, isRtl) {
  var padX = Math.max(2, Math.min(64, Number(profile.paddingX) || 14));
  var padY = Math.max(2, Math.min(48, Number(profile.paddingY) || 8));
  var cornerR = Math.max(0, Math.min(36, Number(profile.cornerRadius) || 0));
  var bgOp = Math.max(0, Math.min(100, profile.bgOpacity !== undefined ? Number(profile.bgOpacity) : 88));
  var bWidth = Math.max(0, Math.min(8, profile.borderWidth !== undefined ? Number(profile.borderWidth) : 1.5));
  var lx = Number(profile.leaderX) || 48;
  var ly = Number(profile.leaderY) || -44;
  var dur = Math.max(0.1, Math.min(3.0, Number(profile.motionDuration) || 0.4));
  var holdDur = Math.max(0.5, Math.min(60.0, Number(profile.displayDuration) || 4.0));

  var padXExpr = 'var px = ' + padX + '; try { px = Math.max(2, parent.effect("Label Padding X")(1).value); } catch(ePx) {} ';
  var padYExpr = 'var py = ' + padY + '; try { py = Math.max(2, parent.effect("Label Padding Y")(1).value); } catch(ePy) {} ';
  var rectSizeExpr = 'try { var r = parent.sourceRectAtTime(time, false); ' + padXExpr + padYExpr + '[r.width + px * 2, r.height + py * 2]; } catch(e) { [140, 38]; }';
  var rectPosExpr = 'try { var r = parent.sourceRectAtTime(time, false); [r.left + r.width / 2, r.top + r.height / 2]; } catch(e) { [0, 0]; }';
  var cornerExpr = 'try { Math.max(0, parent.effect("Label Corner Radius")(1).value); } catch(e) { ' + cornerR + '; }';
  var opExpr = 'try { Math.max(0, Math.min(100, parent.effect("Label BG Opacity")(1).value)); } catch(e) { ' + bgOp + '; }';
  var bwExpr = 'try { Math.max(0, parent.effect("Label Border Width")(1).value); } catch(e) { ' + bWidth + '; }';
  var plateBgExpr = typeof opengeoThemeColorExpr === 'function'
    ? opengeoThemeColorExpr('Theme Plate BG', 'Label Plate BG', 'parent.')
    : 'try { parent.effect("Label Plate BG")(1).value; } catch(e) { value; }';
  var accentExpr = typeof opengeoThemeContrastAccentExpr === 'function'
    ? opengeoThemeContrastAccentExpr('Label Accent Color', 'parent.')
    : 'try { parent.effect("Label Accent Color")(1).value; } catch(e) { value; }';
  var borderExpr = typeof opengeoThemeContrastAccentExpr === 'function'
    ? opengeoThemeContrastAccentExpr('Label Border Color', 'parent.')
    : 'try { parent.effect("Label Border Color")(1).value; } catch(e) { value; }';

  var sEngLbl = ($._opengeo && $._opengeo.vector && $._opengeo.vector.styleEngine) ? $._opengeo.vector.styleEngine : null;
  var lblJoinCode = (sEngLbl && typeof sEngLbl.resolveLineJoinCode === 'function') ? sEngLbl.resolveLineJoinCode(profile && profile.borderJoin) : 2;
  var lblAlign = String((profile && profile.borderAlign) || 'center').toLowerCase();
  var hasPlateBorder = (plateStyle === 'box' || plateStyle === 'pointer' || plateStyle === 'leader-elbow');
  var borderDelta = hasPlateBorder ? (lblAlign === 'outside' ? bWidth : (lblAlign === 'inside' ? -bWidth : 0)) : 0;

  // Build separate Plate Border group FIRST (above Callout Plate) so adding
  // sibling groups on bgContents never invalidates bgGrp/bgC references in AE.
  if (hasPlateBorder && borderDelta !== 0) {
    var brdGrp = bgContents.addProperty('ADBE Vector Group');
    if (brdGrp) {
      brdGrp.name = 'Plate Border';
      var brdC = brdGrp.property('ADBE Vectors Group') || brdGrp.property('Contents') || brdGrp.property(2);
      var bRect = brdC && brdC.addProperty('ADBE Vector Shape - Rect');
      if (bRect) {
        var bSz = bRect.property('ADBE Vector Rect Size') || bRect.property(2);
        var bPos = bRect.property('ADBE Vector Rect Position') || bRect.property(3);
        var bRnd = bRect.property('ADBE Vector Rect Roundness') || bRect.property(4);
        if (bSz) bSz.expression = 'try { var r = parent.sourceRectAtTime(time, false); ' + padXExpr + padYExpr + ' var bw = ' + bWidth + '; try { bw = parent.effect("Label Border Width")(1).value; } catch(eBw){} var d = ' + (lblAlign === 'outside' ? 'bw' : '-bw') + '; [Math.max(2, r.width + px * 2 + d), Math.max(2, r.height + py * 2 + d)]; } catch(e) { [100, 40]; }';
        if (bPos) bPos.expression = rectPosExpr;
        if (bRnd) {
          bRnd.setValue(plateStyle === 'box' || plateStyle === 'pointer' ? cornerR : 0);
          if (plateStyle === 'box' || plateStyle === 'pointer') {
            bRnd.expression = 'try { var bw = ' + bWidth + '; try { bw = parent.effect("Label Border Width")(1).value; } catch(eBw){} var cr = ' + cornerR + '; try { cr = Math.max(0, parent.effect("Label Corner Radius")(1).value); } catch(eCr){} Math.max(0, cr + ' + (lblAlign === 'outside' ? 'bw * 0.5' : '-bw * 0.5') + '); } catch(e) { 0; }';
          }
        }
      }
      var brdStr = brdC && brdC.addProperty('ADBE Vector Graphic - Stroke');
      if (brdStr) {
        var brdSc = brdStr.property('ADBE Vector Stroke Color') || brdStr.property(3);
        if (brdSc) { brdSc.setValue(borderCol); brdSc.expression = borderExpr; }
        var brdSw = brdStr.property('ADBE Vector Stroke Width') || brdStr.property(5);
        if (brdSw) { brdSw.setValue(bWidth); brdSw.expression = bwExpr; }
        try { var brdSj = brdStr.property('ADBE Vector Stroke Line Join'); if (brdSj) brdSj.setValue(lblJoinCode); } catch (eBj) {}
        try { var brdCap = brdStr.property('ADBE Vector Stroke Line Cap'); if (brdCap) brdCap.setValue(2); } catch (eBc) {}
      }
    }
  }

  // Main Callout Plate Group (built completely before any later sibling groups)
  var bgGrp = bgContents.addProperty('ADBE Vector Group');
  bgGrp.name = 'Callout Plate';
  var bgC = bgGrp.property('ADBE Vectors Group') || bgGrp.property('Contents') || bgGrp.property(2);

  var rect = bgC.addProperty('ADBE Vector Shape - Rect');
  if (rect) {
    var rSz = rect.property('ADBE Vector Rect Size') || rect.property(2);
    var rPos = rect.property('ADBE Vector Rect Position') || rect.property(3);
    var rRnd = rect.property('ADBE Vector Rect Roundness') || rect.property(4);
    if (rSz) rSz.expression = rectSizeExpr;
    if (rPos) rPos.expression = rectPosExpr;
    if (rRnd) {
      rRnd.setValue(plateStyle === 'box' || plateStyle === 'pointer' ? cornerR : 0);
      if (plateStyle === 'box' || plateStyle === 'pointer') rRnd.expression = cornerExpr;
    }
  }

  if (hasPlateBorder && borderDelta === 0) {
    var bgStr = bgC.addProperty('ADBE Vector Graphic - Stroke');
    if (bgStr) {
      var bsc = bgStr.property('ADBE Vector Stroke Color') || bgStr.property(3);
      if (bsc) { bsc.setValue(borderCol); bsc.expression = borderExpr; }
      var bsw = bgStr.property('ADBE Vector Stroke Width') || bgStr.property(5);
      if (bsw) { bsw.setValue(bWidth); bsw.expression = bwExpr; }
      try { var bsj = bgStr.property('ADBE Vector Stroke Line Join'); if (bsj) bsj.setValue(lblJoinCode); } catch (eBsj) {}
      try { var bcap = bgStr.property('ADBE Vector Stroke Line Cap'); if (bcap) bcap.setValue(2); } catch (eBcap) {}
    }
  }

  var bgFill = bgC.addProperty('ADBE Vector Graphic - Fill');
  if (bgFill) {
    var bfc = bgFill.property('ADBE Vector Fill Color') || bgFill.property(4);
    if (bfc) { bfc.setValue(plateBg); bfc.expression = plateBgExpr; }
    var bfo = bgFill.property('ADBE Vector Fill Opacity') || bgFill.property(5);
    if (bfo) { bfo.setValue(bgOp); bfo.expression = opExpr; }
  }

  // Wipe-box horizontal reveal on Callout Plate group
  if (motionStyle === 'wipe-box') {
    try {
      var grpTx = bgGrp.property('ADBE Vector Transform Group');
      if (grpTx) {
        var gScale = grpTx.property('ADBE Vector Scale');
        if (gScale) {
          gScale.expression = opengeoLabelBuildParentProgressExpr(dur, motionStyle, holdDur) + '[Math.max(0.1, prog * 100), 100];';
        }
      }
    } catch (eWipe) {}
  }

  // Accent Bar (Broadcast Tag - RTL right or LTR left)
  if (plateStyle === 'accent-bar') {
    var barGrp = bgContents.addProperty('ADBE Vector Group');
    barGrp.name = 'Accent Bar';
    var barC = barGrp.property('ADBE Vectors Group') || barGrp.property('Contents') || barGrp.property(2);
    var barRect = barC.addProperty('ADBE Vector Shape - Rect');
    if (barRect) {
      var bs = barRect.property('ADBE Vector Rect Size') || barRect.property(2);
      var bp = barRect.property('ADBE Vector Rect Position') || barRect.property(3);
      if (bs) bs.expression = 'try { var r = parent.sourceRectAtTime(time, false); ' + padYExpr + '[5.5, r.height + py * 2]; } catch(e) { [5.5, 38]; }';
      if (bp) {
        bp.expression = isRtl
          ? 'try { var r = parent.sourceRectAtTime(time, false); ' + padXExpr + '[r.left + r.width + px - 2.75, r.top + r.height / 2]; } catch(e) { [70, 0]; }'
          : 'try { var r = parent.sourceRectAtTime(time, false); ' + padXExpr + '[r.left - px + 2.75, r.top + r.height / 2]; } catch(e) { [-70, 0]; }';
      }
    }
    var barFill = barC.addProperty('ADBE Vector Graphic - Fill');
    if (barFill && (barFill.property('ADBE Vector Fill Color') || barFill.property(4))) {
      var barFc = barFill.property('ADBE Vector Fill Color') || barFill.property(4);
      barFc.setValue(accentCol);
      barFc.expression = accentExpr;
    }
  }

  // Location Pointer Triangle below box
  if (plateStyle === 'pointer') {
    var ptrGrp = bgContents.addProperty('ADBE Vector Group');
    ptrGrp.name = 'Location Pointer';
    var ptrC = ptrGrp.property('ADBE Vectors Group') || ptrGrp.property('Contents') || ptrGrp.property(2);
    var ptrPath = ptrC.addProperty('ADBE Vector Shape - Group');
    var ptrShp = ptrPath && (ptrPath.property('ADBE Vector Shape') || ptrPath.property(2));
    if (ptrShp) {
      ptrShp.expression =
        'try {\n' +
        '  var r = parent.sourceRectAtTime(time, false);\n' +
        '  ' + padYExpr + '\n' +
        '  var cx = r.left + r.width / 2;\n' +
        '  var bot = r.top + r.height + py;\n' +
        '  createPath([[cx - 9, bot - 1], [cx + 9, bot - 1], [cx, bot + 11]], [], [], true);\n' +
        '} catch(e) { value; }';
    }
    var ptrFill = ptrC.addProperty('ADBE Vector Graphic - Fill');
    if (ptrFill && (ptrFill.property('ADBE Vector Fill Color') || ptrFill.property(4))) {
      var ptrFc = ptrFill.property('ADBE Vector Fill Color') || ptrFill.property(4);
      ptrFc.setValue(accentCol);
      ptrFc.expression = accentExpr;
    }
  }

  // Underline Tag (sharp accent bar underneath)
  if (plateStyle === 'underline-tag') {
    var ulGrp = bgContents.addProperty('ADBE Vector Group');
    ulGrp.name = 'Underline Rule';
    var ulC = ulGrp.property('ADBE Vectors Group') || ulGrp.property('Contents') || ulGrp.property(2);
    var ulRect = ulC.addProperty('ADBE Vector Shape - Rect');
    if (ulRect) {
      var us = ulRect.property('ADBE Vector Rect Size') || ulRect.property(2);
      var up = ulRect.property('ADBE Vector Rect Position') || ulRect.property(3);
      if (us) us.expression = 'try { var r = parent.sourceRectAtTime(time, false); ' + padXExpr + '[r.width + px * 2, 3.5]; } catch(e) { [140, 3.5]; }';
      if (up) up.expression = 'try { var r = parent.sourceRectAtTime(time, false); ' + padYExpr + '[r.left + r.width / 2, r.top + r.height + py - 1.75]; } catch(e) { [0, 18]; }';
    }
    var ulFill = ulC.addProperty('ADBE Vector Graphic - Fill');
    if (ulFill && (ulFill.property('ADBE Vector Fill Color') || ulFill.property(4))) {
      var ulFc = ulFill.property('ADBE Vector Fill Color') || ulFill.property(4);
      ulFc.setValue(accentCol);
      ulFc.expression = accentExpr;
    }
  }

  // Tactical HUD 4-Corner Brackets [  LABEL  ]
  if (plateStyle === 'hud-brackets') {
    var hudGrp = bgContents.addProperty('ADBE Vector Group');
    hudGrp.name = 'HUD Brackets';
    var hudC = hudGrp.property('ADBE Vectors Group') || hudGrp.property('Contents') || hudGrp.property(2);
    var corners = [
      ['TL', '[[L, T + arm], [L, T], [L + arm, T]]'],
      ['TR', '[[R - arm, T], [R, T], [R, T + arm]]'],
      ['BL', '[[L, B - arm], [L, B], [L + arm, B]]'],
      ['BR', '[[R - arm, B], [R, B], [R, B - arm]]']
    ];
    for (var ci = 0; ci < corners.length; ci++) {
      var cp = hudC.addProperty('ADBE Vector Shape - Group');
      var cs = cp && (cp.property('ADBE Vector Shape') || cp.property(2));
      if (cs) {
        cs.expression =
          'try {\n' +
          '  var r = parent.sourceRectAtTime(time, false);\n' +
          '  ' + padXExpr + padYExpr + '\n' +
          '  var L = r.left - px, R = r.left + r.width + px, T = r.top - py, B = r.top + r.height + py;\n' +
          '  var arm = Math.min(12, Math.min((R - L) * 0.25, (B - T) * 0.4));\n' +
          '  createPath(' + corners[ci][1] + ', [], [], false);\n' +
          '} catch(e) { value; }';
      }
    }
    var hudStr = hudC.addProperty('ADBE Vector Graphic - Stroke');
    if (hudStr) {
      var hsc = hudStr.property('ADBE Vector Stroke Color') || hudStr.property(3);
      if (hsc) { hsc.setValue(accentCol); hsc.expression = accentExpr; }
      var hsw = hudStr.property('ADBE Vector Stroke Width') || hudStr.property(5);
      if (hsw) hsw.setValue(Math.max(2.0, bWidth));
      try { var hsj = hudStr.property('ADBE Vector Stroke Line Join'); if (hsj) hsj.setValue(lblJoinCode); } catch (eHsj) {}
      try { var hcap = hudStr.property('ADBE Vector Stroke Line Cap'); if (hcap) hcap.setValue(2); } catch (eHcap) {}
    }
  }

  // Editorial Leader Elbow Line + Trim Paths + Anchor Dot
  if (plateStyle === 'leader-elbow') {
    var ldGrp = bgContents.addProperty('ADBE Vector Group');
    ldGrp.name = 'Leader Elbow';
    var ldC = ldGrp.property('ADBE Vectors Group') || ldGrp.property('Contents') || ldGrp.property(2);
    var ldPath = ldC.addProperty('ADBE Vector Shape - Group');
    var ldShp = ldPath && (ldPath.property('ADBE Vector Shape') || ldPath.property(2));
    if (ldShp) {
      ldShp.expression =
        'try {\n' +
        '  var r = parent.sourceRectAtTime(time, false);\n' +
        '  ' + padXExpr + padYExpr + '\n' +
        '  var lx = ' + lx + ', ly = ' + ly + ';\n' +
        '  try { lx = parent.effect("Label Leader X")(1).value; ly = parent.effect("Label Leader Y")(1).value; } catch(eL) {}\n' +
        '  var edgeX = lx >= 0 ? (r.left - px) : (r.left + r.width + px);\n' +
        '  var midY = r.top + r.height / 2;\n' +
        '  var elbowX = edgeX - (lx * 0.45);\n' +
        '  var anchorX = edgeX - lx;\n' +
        '  var anchorY = midY - ly;\n' +
        '  createPath([[anchorX, anchorY], [elbowX, midY], [edgeX, midY]], [], [], false);\n' +
        '} catch(e) { value; }';
    }
    var ldStr = ldC.addProperty('ADBE Vector Graphic - Stroke');
    if (ldStr) {
      var lsc = ldStr.property('ADBE Vector Stroke Color') || ldStr.property(3);
      if (lsc) { lsc.setValue(accentCol); lsc.expression = accentExpr; }
      var lsw = ldStr.property('ADBE Vector Stroke Width') || ldStr.property(5);
      if (lsw) lsw.setValue(Math.max(1.8, bWidth));
      try { var lsj = ldStr.property('ADBE Vector Stroke Line Join'); if (lsj) lsj.setValue(lblJoinCode); } catch (eLsj) {}
      try { var lcap = ldStr.property('ADBE Vector Stroke Line Cap'); if (lcap) lcap.setValue(2); } catch (eLcap) {}
    }
    var ldTrim = ldC.addProperty('ADBE Vector Filter - Trim');
    if (ldTrim && motionStyle === 'leader-draw') {
      var ldEnd = ldTrim.property('ADBE Vector Trim End') || ldTrim.property(2);
      if (ldEnd) {
        ldEnd.expression = opengeoLabelBuildParentProgressExpr(dur, motionStyle, holdDur) + 'Math.max(0, Math.min(100, prog * 100));';
      }
    }
    var dotGrp = bgContents.addProperty('ADBE Vector Group');
    dotGrp.name = 'Leader Anchor Dot';
    var dotC = dotGrp.property('ADBE Vectors Group') || dotGrp.property('Contents') || dotGrp.property(2);
    var dotEll = dotC.addProperty('ADBE Vector Shape - Ellipse');
    if (dotEll) {
      if (dotEll.property('ADBE Vector Ellipse Size')) dotEll.property('ADBE Vector Ellipse Size').setValue([8, 8]);
      if (dotEll.property('ADBE Vector Ellipse Position')) {
        dotEll.property('ADBE Vector Ellipse Position').expression =
          'try {\n' +
          '  var r = parent.sourceRectAtTime(time, false);\n' +
          '  ' + padXExpr + '\n' +
          '  var lx = ' + lx + ', ly = ' + ly + ';\n' +
          '  try { lx = parent.effect("Label Leader X")(1).value; ly = parent.effect("Label Leader Y")(1).value; } catch(eL) {}\n' +
          '  var edgeX = lx >= 0 ? (r.left - px) : (r.left + r.width + px);\n' +
          '  [edgeX - lx, (r.top + r.height / 2) - ly];\n' +
          '} catch(e) { [0, 40]; }';
      }
    }
    var dotFill = dotC.addProperty('ADBE Vector Graphic - Fill');
    if (dotFill && (dotFill.property('ADBE Vector Fill Color') || dotFill.property(4))) {
      var dotFc = dotFill.property('ADBE Vector Fill Color') || dotFill.property(4);
      dotFc.setValue(accentCol);
      dotFc.expression = accentExpr;
    }
  }
}

function opengeoLabelApplyMotionToText(textLayer, profile, applyOwnMotion, category) {
  if (applyOwnMotion === false) return;
  var mStyle = String(profile.motionStyle || 'none');
  var dur = Math.max(0.05, Math.min(3.0, Number(profile.motionDuration) || 0.4));
  var holdDur = Math.max(0.5, Math.min(60.0, Number(profile.displayDuration) || 4.0));
  var baseGate = opengeoLabelBuildBaseOpacityGate(textLayer, category);
  var block = opengeoLabelBuildMarkerProgressExpr(dur, mStyle, holdDur);
  try {
    var opP = opengeoTransformProp(textLayer, 'ADBE Opacity', 'Opacity');
    if (opP) {
      opP.expression = baseGate + block + 'Math.max(0, Math.min(100, _baseOp * prog));';
    }
  } catch (eOp) {}
  try {
    var scP = opengeoTransformProp(textLayer, 'ADBE Scale', 'Scale');
    if (scP) {
      var curScExpr = String(scP.expression || '');
      var popTag = '/* OG_POP_SCALE */';
      var popIdx = curScExpr.indexOf(popTag);
      var cleanSc = popIdx >= 0
        ? curScExpr.substring(0, popIdx).replace(/^var _ogScBase = value;\r?\n?/, '').replace(/_ogScBase = \[/g, '[').replace(/_ogScBase = value;/g, 'value;').replace(/\s+$/, '')
        : curScExpr;
      if (mStyle === 'pop') {
        var scPrefix = 'var _ogScBase = value;\n';
        if (cleanSc) {
          var rewrittenSc = cleanSc
            .replace(/(\[[^\]]+\])\s*;(?=\s*(?:\}|$))/, '_ogScBase = $1;')
            .replace(/catch\s*\(([^)]+)\)\s*\{\s*value\s*;\s*\}/, 'catch($1) { _ogScBase = value; }');
          if (rewrittenSc !== cleanSc) {
            scPrefix = 'var _ogScBase = value;\n' + rewrittenSc + '\n';
          }
        }
        scP.expression =
          scPrefix + popTag + '\n' + block +
          'var _sF = prog <= 0 ? 0 : (prog >= 1 ? 1 : (1 + Math.sin(prog * Math.PI) * 0.14) * prog);\n' +
          '[(_ogScBase.length > 0 ? _ogScBase[0] : 100) * _sF, (_ogScBase.length > 1 ? _ogScBase[1] : 100) * _sF, (_ogScBase.length > 2 ? _ogScBase[2] : 100) * _sF];';
      } else if (popIdx >= 0) {
        scP.expression = cleanSc;
      } else if (curScExpr.indexOf('Label Motion Duration') !== -1) {
        var boundSc = /thisComp\.layer\("([^"]+)"\)/.exec(curScExpr);
        if (boundSc && boundSc[1]) {
          scP.expression = 'var _scBase = 100; try { var _scShp = thisComp.layer("' + boundSc[1] + '"); _scBase = _scShp.effect("Label Size")(1).value; } catch(eSb) {}\n[_scBase, _scBase, _scBase];';
        } else {
          scP.expression = '';
        }
      }
    }
  } catch (eSc) {}
  try {
    var ancP = opengeoTransformProp(textLayer, 'ADBE Anchor Point', 'Anchor Point');
    if (ancP) {
      var curAnc = String(ancP.expression || '');
      var markerTag = '/* OG_SLIDE_UP */';
      var tagIdx = curAnc.indexOf(markerTag);
      var cleanAnc = tagIdx >= 0
        ? curAnc.substring(0, tagIdx).replace(/^var _aOrig = value;\r?\n?/, '').replace(/_aOrig = \[/g, '[').replace(/_aOrig = value;/g, 'value;').replace(/\s+$/, '')
        : curAnc;
      if (mStyle === 'slide-up') {
        var ancPrefix = 'var _aOrig = value;\n';
        if (cleanAnc) {
          var rewrittenAnc = cleanAnc
            .replace(/(\[r\.left\s*\+\s*r\.width\s*\/\s*2[^\]]+\])\s*;/, '_aOrig = $1;')
            .replace(/catch\s*\(([^)]+)\)\s*\{\s*value\s*;\s*\}/, 'catch($1) { _aOrig = value; }');
          if (rewrittenAnc !== cleanAnc) {
            ancPrefix = 'var _aOrig = value;\n' + rewrittenAnc + '\n';
          }
        }
        ancP.expression =
          ancPrefix + markerTag + '\n' +
          block +
          'var _slOff = (1 - prog) * 18;\n' +
          '[(_aOrig.length > 0 ? _aOrig[0] : 0), (_aOrig.length > 1 ? _aOrig[1] : 0) + _slOff, (_aOrig.length > 2 ? _aOrig[2] : 0)];';
      } else if (tagIdx >= 0) {
        ancP.expression = cleanAnc;
      }
    }
  } catch (eAnc) {}
}

function opengeoLabelAttachToTextLayer(comp, textLayer, spec) {
  if (!comp || !textLayer) return null;
  var opts = spec && typeof spec === 'object' ? spec : {};
  var profile = opts.profile && typeof opts.profile === 'object' ? opts.profile : {};
  var plateStyle = String(profile.plateStyle || 'box');
  var motionStyle = String(profile.motionStyle || 'fade');
  var holdSec = Math.max(0.5, Math.min(60.0, Number(opts.markerDuration) || Number(profile.displayDuration) || 4.0));
  var plateBg = opengeoLabelParseRgba(opts.plateBg, [0.043, 0.059, 0.09, 1]);
  var plateText = opengeoLabelParseRgba(opts.plateText, [1, 1, 1, 1]);
  var accentCol = opengeoLabelParseRgba(opts.accentColor, [0.06, 0.72, 0.50, 1]);
  var borderCol = opengeoLabelParseRgba(opts.borderColor || opts.accentColor, accentCol);

  var resolvedText = opengeoLabelApplyTextStyling(comp, textLayer, profile, plateBg, plateText);
  var isRtl = profile.accentSide === 'right' || (profile.accentSide !== 'left' && opengeoLabelIsRtlText(resolvedText));

  // Ensure live Effect Controls on textLayer for per-layer fine tuning inside AE
  var tFx = textLayer.property('ADBE Effect Parade');
  if (tFx) {
    opengeoLabelEnsureEffect(tFx, 'ADBE Checkbox Control', 'Follow Theme Palette', opts.followTheme === false ? 0 : 1, comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Color Control', 'Label Text Color', plateText, comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Checkbox Control', 'Use Label IN/OUT Markers', profile.useMarkers === false ? 0 : 1, comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Checkbox Control', 'Auto-Hide at OUT Marker', profile.fadeOut === false ? 0 : 1, comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Slider Control', 'Label Motion Duration', Math.max(0.05, Math.min(3.0, Number(profile.motionDuration) || 0.4)), comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Slider Control', 'Label Display Duration (s)', holdSec, comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Color Control', 'Label Plate BG', plateBg, comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Color Control', 'Label Accent Color', accentCol, comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Color Control', 'Label Border Color', borderCol, comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Slider Control', 'Label Padding X', Math.max(2, Math.min(64, Number(profile.paddingX) || 14)), comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Slider Control', 'Label Padding Y', Math.max(2, Math.min(48, Number(profile.paddingY) || 8)), comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Slider Control', 'Label Corner Radius', Math.max(0, Math.min(36, Number(profile.cornerRadius) || 0)), comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Slider Control', 'Label BG Opacity', Math.max(0, Math.min(100, profile.bgOpacity !== undefined ? Number(profile.bgOpacity) : 88)), comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Slider Control', 'Label Border Width', Math.max(0, Math.min(8, profile.borderWidth !== undefined ? Number(profile.borderWidth) : 1.5)), comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Slider Control', 'Label Leader X', Number(profile.leaderX) || 48, comp);
    opengeoLabelEnsureEffect(tFx, 'ADBE Slider Control', 'Label Leader Y', Number(profile.leaderY) || -44, comp);
  }

  if (opts.addMarkers !== false) {
    opengeoLabelEnsureMarkers(textLayer, comp, holdSec, opts.markerStartTime, opts.forceUpdateMarkers === true);
  }
  if (opts.applyOwnMotion !== false) {
    opengeoLabelApplyMotionToText(textLayer, profile, true, opts.category);
  }
  try {
    var txtGrp = opengeoProp(textLayer, 'ADBE Text Properties', 'Text');
    var anims = txtGrp && (txtGrp.property('ADBE Text Animators') || txtGrp.property('Animators'));
    if (anims) {
      var thAnim = anims.property('OpenGeo Theme Text Color') || anims.addProperty('ADBE Text Animator');
      if (thAnim) {
        thAnim.name = 'OpenGeo Theme Text Color';
        var thProps = thAnim.property('ADBE Text Animator Properties');
        var thFill = thProps && (thProps.property('ADBE Text Fill Color') || thProps.addProperty('ADBE Text Fill Color'));
        if (thFill) {
          opengeoLabelSafeSet(thFill, comp, plateText);
          thFill.expression = typeof opengeoThemeColorExpr === 'function'
            ? opengeoThemeColorExpr('Theme Plate Text', 'Label Text Color', '')
            : 'try { effect("Label Text Color")(1).value; } catch(e) { value; }';
        }
      }
    }
  } catch (eTxtAnim) {}

  if (plateStyle === 'none') return null;

  var bg = comp.layers.addShape();
  if (!bg) return null;
  bg.name = String(opts.bgName || (textLayer.name + ' BG')).slice(0, 120);
  if (opts.bgComment) bg.comment = String(opts.bgComment);
  bg.threeDLayer = true;
  bg.parent = textLayer;
  try { if (typeof bg.moveAfter === 'function') bg.moveAfter(textLayer); } catch (eMv) {}
  try { opengeoTransformProp(bg, 'ADBE Anchor Point', 'Anchor Point').setValue([0, 0, 0]); } catch (eA) {}
  try { opengeoTransformProp(bg, 'ADBE Position', 'Position').setValue([0, 0, 0.5]); } catch (eP) {}
  try { opengeoTransformProp(bg, 'ADBE Scale', 'Scale').setValue([100, 100, 100]); } catch (eS) {}
  try { opengeoTransformProp(bg, 'ADBE Orientation', 'Orientation').setValue([0, 0, 0]); } catch (eO) {}
  try { opengeoTransformProp(bg, 'ADBE Rotate X', 'X Rotation').setValue(0); } catch (eRX) {}
  try { opengeoTransformProp(bg, 'ADBE Rotate Y', 'Y Rotation').setValue(0); } catch (eRY) {}
  try { opengeoTransformProp(bg, 'ADBE Rotate Z', 'Z Rotation').setValue(0); } catch (eRZ) {}
  try { opengeoTransformProp(bg, 'ADBE Opacity', 'Opacity').expression = 'try { parent.transform.opacity; } catch(e) { 100; }'; } catch (eOp) {}
  try { bg.shy = textLayer.shy; bg.label = textLayer.label; bg.enabled = textLayer.enabled; } catch (eMeta) {}

  var bgContents = bg.property('ADBE Root Vectors Group') || bg.property('Contents') || bg.property(2);
  if (bgContents) {
    opengeoLabelBuildPlateGeometry(bgContents, plateStyle, motionStyle, profile, plateBg, accentCol, borderCol, isRtl);
  }
  return bg;
}

function opengeoLabelClassifyLayer(layer) {
  if (!layer) return null;
  var cmt = String(layer.comment || '');
  if (!cmt) return null;
  if (cmt.indexOf('opengeo:pin_child:') === 0) {
    var pinRest = cmt.substring('opengeo:pin_child:'.length);
    var pIdx = pinRest.lastIndexOf(':');
    if (pIdx > 0 && pinRest.substring(pIdx + 1) === 'label') {
      var pinId = pinRest.substring(0, pIdx);
      return { category: 'location', featureId: pinId, bgComment: 'opengeo:pin_child:' + pinId + ':label_bg', applyOwnMotion: true };
    }
    return null;
  }
  if (cmt.indexOf('opengeo:feature:') === 0) {
    var rest = cmt.substring('opengeo:feature:'.length);
    var sep = rest.indexOf(':');
    if (sep <= 0) return null;
    var fid = rest.substring(0, sep);
    var role = rest.substring(sep + 1);
    if (role.indexOf('label:') === 0) {
      var lblSuffix = role.substring('label:'.length);
      return { category: 'region', featureId: fid, bgComment: 'opengeo:feature:' + fid + ':label_bg:' + lblSuffix, applyOwnMotion: true };
    }
    if (role === 'start_label' || role === 'end_label') {
      return { category: 'routeEndpoint', featureId: fid, role: role, bgComment: 'opengeo:feature:' + fid + ':' + role + '_bg', applyOwnMotion: true };
    }
    var sm = /^stop_(\d+)_label$/.exec(role);
    if (sm) {
      return { category: 'pathStop', featureId: fid, stopIdx: parseInt(sm[1], 10), bgComment: 'opengeo:feature:' + fid + ':stop_' + sm[1] + '_bg', applyOwnMotion: true };
    }
    if (role === 'counter') {
      return { category: 'routeHud', featureId: fid, bgComment: 'opengeo:feature:' + fid + ':counter_bg', applyOwnMotion: true };
    }
  }
  return null;
}

function opengeoLabelApplyCategoryLive(compId, categoryId, profile, colors, lockedIds) {
  var comp = typeof opengeoThemeResolveOuterComp === 'function' ? opengeoThemeResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var targetCat = String(categoryId || 'region');
  var prof = profile && typeof profile === 'object' ? profile : {};
  var cols = colors && typeof colors === 'object' ? colors : {};
  var lockedMap = {};
  if (lockedIds && typeof lockedIds.length === 'number') {
    for (var li = 0; li < lockedIds.length; li++) {
      lockedMap[String(lockedIds[li])] = true;
    }
  }

  return withUndoGroup('OpenGeo: Apply Label Category Style', function() {
    var targets = [];
    var skippedCount = 0;
    for (var i = 1; i <= comp.numLayers; i++) {
      var layer = comp.layer(i);
      var info = opengeoLabelClassifyLayer(layer);
      if (!info || info.category !== targetCat) continue;
      if (lockedMap[info.featureId]) {
        skippedCount++;
        continue;
      }
      targets.push({ layer: layer, info: info });
    }

    var updated = 0;
    var maxStopIdxByFeat = {};
    if (targetCat === 'pathStop') {
      for (var mi = 0; mi < targets.length; mi++) {
        var mInfo = targets[mi].info;
        var mFid = mInfo.featureId;
        if (maxStopIdxByFeat[mFid] === undefined || mInfo.stopIdx > maxStopIdxByFeat[mFid]) {
          maxStopIdxByFeat[mFid] = mInfo.stopIdx;
        }
      }
    }
    for (var ti = 0; ti < targets.length; ti++) {
      var entry = targets[ti];
      var textLayer = entry.layer;
      var info = entry.info;
      // Remove previous companion BG layer(s) cleanly before rebuilding shape
      for (var bi = comp.numLayers; bi >= 1; bi--) {
        var cand = comp.layer(bi);
        if (!cand || cand === textLayer) continue;
        var candCmt = String(cand.comment || '');
        if (candCmt === info.bgComment || (cand.parent === textLayer && (candCmt.indexOf('_bg') !== -1 || candCmt.indexOf('label_bg') !== -1))) {
          try { cand.remove(); } catch (eRem) {}
        }
      }
      var accent = cols.primary || [0.06, 0.72, 0.50, 1];
      if (targetCat === 'routeEndpoint') accent = info.role === 'end_label' ? (cols.destination || cols.secondary) : (cols.origin || cols.primary);
      else if (targetCat === 'pathStop') {
        var maxIdx = maxStopIdxByFeat[info.featureId];
        if (info.stopIdx === 0) accent = cols.origin || cols.primary;
        else if (maxIdx > 0 && info.stopIdx === maxIdx) accent = cols.destination || cols.secondary;
        else accent = cols.waypoint || cols.secondary;
      }
      else if (targetCat === 'routeHud') accent = cols.secondary || cols.primary;

      opengeoLabelAttachToTextLayer(comp, textLayer, {
        category: targetCat,
        bgComment: info.bgComment,
        bgName: textLayer.name + ' BG',
        profile: prof,
        plateBg: cols.plateBg || [0.043, 0.059, 0.09, 1],
        plateText: cols.plateText || [1, 1, 1, 1],
        accentColor: accent,
        borderColor: accent,
        addMarkers: true,
        applyOwnMotion: true,
        markerDuration: Number(prof.displayDuration) || 4.0,
        forceUpdateMarkers: true
      });
      updated++;
    }
    return JSON.stringify({ categoryId: targetCat, updated: updated, skipped: skippedCount });
  });
}

function opengeoLabelPatchTextColorsInPlace(textLayer, comp, plateText, plateBg, accentCol, borderCol) {
  if (!textLayer) return false;
  var touched = false;
  try {
    var fx = textLayer.property('ADBE Effect Parade');
    var bgRgba = plateBg !== undefined ? opengeoLabelParseRgba(plateBg, [0.043, 0.059, 0.09, 1]) : null;
    var accRgba = accentCol !== undefined ? opengeoLabelParseRgba(accentCol, [0.06, 0.72, 0.50, 1]) : null;
    var brdRgba = borderCol !== undefined ? opengeoLabelParseRgba(borderCol, accRgba || [0.06, 0.72, 0.50, 1]) : null;
    if (fx) {
      if (bgRgba) { opengeoLabelEnsureEffect(fx, 'ADBE Color Control', 'Label Plate BG', bgRgba, comp); touched = true; }
      if (accRgba) { opengeoLabelEnsureEffect(fx, 'ADBE Color Control', 'Label Accent Color', accRgba, comp); touched = true; }
      if (brdRgba) { opengeoLabelEnsureEffect(fx, 'ADBE Color Control', 'Label Border Color', brdRgba, comp); touched = true; }
    }
    if (plateText !== undefined || bgRgba) {
      var srcText = opengeoProp(opengeoProp(textLayer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || textLayer.property('Source Text');
      if (srcText) {
        var td = srcText.value;
        if (plateText !== undefined) {
          var txtRgba = opengeoLabelParseRgba(plateText, [1, 1, 1, 1]);
          td.applyFill = true;
          td.fillColor = [txtRgba[0], txtRgba[1], txtRgba[2]];
          touched = true;
        }
        if (bgRgba && td.applyStroke) {
          var lum = 0.299 * bgRgba[0] + 0.587 * bgRgba[1] + 0.114 * bgRgba[2];
          td.strokeColor = lum > 0.65 ? [0.95, 0.94, 0.91] : [0.05, 0.08, 0.14];
          touched = true;
        }
        opengeoLabelSafeSet(srcText, comp, td);
      }
    }
  } catch (ePt) {}
  return touched;
}

function opengeoLabelPatchPlateColorsInPlace(bgLayer, comp, plateBg, accentCol, borderCol) {
  if (!bgLayer) return false;
  var touched = false;
  try {
    var bgRgba = plateBg !== undefined ? opengeoLabelParseRgba(plateBg, [0.043, 0.059, 0.09, 1]) : null;
    var accRgba = accentCol !== undefined ? opengeoLabelParseRgba(accentCol, [0.06, 0.72, 0.50, 1]) : null;
    var brdRgba = borderCol !== undefined ? opengeoLabelParseRgba(borderCol, accRgba || [0.06, 0.72, 0.50, 1]) : null;
    if (bgLayer.parent) {
      opengeoLabelPatchTextColorsInPlace(bgLayer.parent, comp, undefined, bgRgba || undefined, accRgba || undefined, brdRgba || undefined);
      touched = true;
    }
    var rootC = bgLayer.property('ADBE Root Vectors Group') || bgLayer.property('Contents');
    if (rootC) {
      var n = Number(rootC.numProperties) || (rootC._children ? rootC._children.length : 0);
      for (var i = 1; i <= n; i++) {
        var grp = rootC.property(i);
        if (!grp) continue;
        var gName = String(grp.name || '');
        var gc = grp.property('ADBE Vectors Group') || grp.property('Contents');
        if (!gc) continue;
        if ((gName === 'Callout Plate' || gName === 'Label Box') && bgRgba) {
          var fl = gc.property('ADBE Vector Graphic - Fill');
          var flc = fl && (fl.property('ADBE Vector Fill Color') || fl.property(4));
          if (flc) { opengeoLabelSafeSet(flc, comp, bgRgba); touched = true; }
        }
        if ((gName === 'Callout Plate' || gName === 'Label Box' || gName === 'Plate Border') && brdRgba) {
          var st = gc.property('ADBE Vector Graphic - Stroke');
          var stc = st && (st.property('ADBE Vector Stroke Color') || st.property(3));
          if (stc) { opengeoLabelSafeSet(stc, comp, brdRgba); touched = true; }
        }
        if ((gName === 'Accent Bar' || gName === 'Location Pointer' || gName === 'Underline Rule' || gName === 'Leader Anchor Dot') && accRgba) {
          var af = gc.property('ADBE Vector Graphic - Fill');
          var afc = af && (af.property('ADBE Vector Fill Color') || af.property(4));
          if (afc) { opengeoLabelSafeSet(afc, comp, accRgba); touched = true; }
        }
        if ((gName === 'HUD Brackets' || gName === 'Leader Elbow') && accRgba) {
          var as = gc.property('ADBE Vector Graphic - Stroke');
          var asc = as && (as.property('ADBE Vector Stroke Color') || as.property(3));
          if (asc) { opengeoLabelSafeSet(asc, comp, accRgba); touched = true; }
        }
      }
    }
  } catch (ePl) {}
  return touched;
}

$._opengeo.labels = {
  attachToTextLayer: opengeoLabelAttachToTextLayer,
  classifyLayer: opengeoLabelClassifyLayer,
  applyCategoryLive: opengeoLabelApplyCategoryLive,
  ensureMarkers: opengeoLabelEnsureMarkers,
  patchTextColorsInPlace: opengeoLabelPatchTextColorsInPlace,
  patchPlateColorsInPlace: opengeoLabelPatchPlateColorsInPlace
};
