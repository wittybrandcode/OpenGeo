// ============================================================================
// OpenGeo Host Module: Theme Controller & Live Map Grade (Ring 0)
// Strict ES3 / Pure ASCII
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

var OPENGEO_THEME_CTRL_COMMENT = 'opengeo:theme_controller';
var OPENGEO_THEME_CTRL_NAME = 'OpenGeo Theme Controller';

function opengeoThemeColorExpr(themePropName, localPropName, layerPrefix) {
  var pfx = layerPrefix || '';
  var safeCtrl = typeof opengeoVectorEscapeExpressionString === 'function'
    ? opengeoVectorEscapeExpressionString(OPENGEO_THEME_CTRL_NAME)
    : OPENGEO_THEME_CTRL_NAME;
  return (
    'var _lv = value;\n' +
    'try { _lv = ' + pfx + 'effect("' + localPropName + '")(1).value; } catch(eL) {}\n' +
    'var _ft = 0;\n' +
    'try { _ft = ' + pfx + 'effect("Follow Theme Palette")(1).value == 1 ? 1 : 0; } catch(eF) {}\n' +
    'if (_ft) {\n' +
    '  try { thisComp.layer("' + safeCtrl + '").effect("' + themePropName + '")(1).value; } catch(eT) { _lv; }\n' +
    '} else { _lv; }'
  );
}

function opengeoThemeFollowOnLayerExpr(themePropName, localPropName, followLayerExpr) {
  var safeCtrl = typeof opengeoVectorEscapeExpressionString === 'function'
    ? opengeoVectorEscapeExpressionString(OPENGEO_THEME_CTRL_NAME)
    : OPENGEO_THEME_CTRL_NAME;
  return (
    'var _lv = value;\n' +
    'try { _lv = effect("' + localPropName + '")(1).value; } catch(eL) {}\n' +
    'var _ft = 0;\n' +
    'try { _ft = (' + followLayerExpr + ').effect("Follow Theme Palette")(1).value == 1 ? 1 : 0; } catch(eF) {}\n' +
    'if (_ft) {\n' +
    '  try { thisComp.layer("' + safeCtrl + '").effect("' + themePropName + '")(1).value; } catch(eT) { _lv; }\n' +
    '} else { _lv; }'
  );
}

function opengeoThemeContrastAccentExpr(localPropName, layerPrefix) {
  var pfx = layerPrefix || '';
  var safeCtrl = typeof opengeoVectorEscapeExpressionString === 'function'
    ? opengeoVectorEscapeExpressionString(OPENGEO_THEME_CTRL_NAME)
    : OPENGEO_THEME_CTRL_NAME;
  return (
    'var _lv = value;\n' +
    'try { _lv = ' + pfx + 'effect("' + localPropName + '")(1).value; } catch(eL) {}\n' +
    'var _ft = 0;\n' +
    'try { _ft = ' + pfx + 'effect("Follow Theme Palette")(1).value == 1 ? 1 : 0; } catch(eF) {}\n' +
    'if (_ft) {\n' +
    '  try {\n' +
    '    var _tc = thisComp.layer("' + safeCtrl + '");\n' +
    '    var _ac = _tc.effect("Theme Primary")(1).value;\n' +
    '    var _bg = _tc.effect("Theme Plate BG")(1).value;\n' +
    '    var _tx = _tc.effect("Theme Plate Text")(1).value;\n' +
    '    var _la = 0.299 * _ac[0] + 0.587 * _ac[1] + 0.114 * _ac[2];\n' +
    '    var _lb = 0.299 * _bg[0] + 0.587 * _bg[1] + 0.114 * _bg[2];\n' +
    '    Math.abs(_la - _lb) >= 0.24 ? _ac : _tx;\n' +
    '  } catch(eT) { _lv; }\n' +
    '} else { _lv; }'
  );
}

function opengeoThemeContrastCasingExpr(themePropName, localPropName) {
  var safeCtrl = typeof opengeoVectorEscapeExpressionString === 'function'
    ? opengeoVectorEscapeExpressionString(OPENGEO_THEME_CTRL_NAME)
    : OPENGEO_THEME_CTRL_NAME;
  return (
    'var _sc = [0.96, 0.62, 0.04, 1];\n' +
    'try { _sc = effect("' + localPropName + '")(1).value; } catch(eL) {}\n' +
    'var _ft = 0;\n' +
    'try { _ft = effect("Follow Theme Palette")(1).value == 1 ? 1 : 0; } catch(eF) {}\n' +
    'if (_ft) { try { _sc = thisComp.layer("' + safeCtrl + '").effect("' + themePropName + '")(1).value; } catch(eT) {} }\n' +
    'var _lum = 0.299 * _sc[0] + 0.587 * _sc[1] + 0.114 * _sc[2];\n' +
    '_lum < 0.22 ? [0.94, 0.95, 0.97, 1] : [0.04, 0.06, 0.10, 1];'
  );
}

function opengeoThemeContrastRimExpr(fillColorVarExpr, followLayerExpr) {
  var safeCtrl = typeof opengeoVectorEscapeExpressionString === 'function'
    ? opengeoVectorEscapeExpressionString(OPENGEO_THEME_CTRL_NAME)
    : OPENGEO_THEME_CTRL_NAME;
  return (
    'var _fc = ' + fillColorVarExpr + ';\n' +
    'var _rc = value;\n' +
    'var _ft = 0;\n' +
    'try { _ft = (' + followLayerExpr + ').effect("Follow Theme Palette")(1).value == 1 ? 1 : 0; } catch(eF) {}\n' +
    'if (_ft) { try { _rc = thisComp.layer("' + safeCtrl + '").effect("Theme Stroke")(1).value; } catch(eT) {} }\n' +
    'var _fl = 0.299 * _fc[0] + 0.587 * _fc[1] + 0.114 * _fc[2];\n' +
    'var _rl = 0.299 * _rc[0] + 0.587 * _rc[1] + 0.114 * _rc[2];\n' +
    'Math.abs(_rl - _fl) >= 0.22 ? _rc : (_fl > 0.72 ? [0.06, 0.07, 0.09, 1] : [1, 1, 1, 1]);'
  );
}

function opengeoThemePopulateController(comp, data) {
  var ctrl = opengeoThemeEnsureControllerLayer(comp);
  if (!ctrl) return null;
  var fx = ctrl.property('ADBE Effect Parade');
  var tok = data && data.tokens && typeof data.tokens === 'object' ? data.tokens : {};
  var dna = data && data.styleDna && typeof data.styleDna === 'object' ? data.styleDna : {};
  var syncMapGrade = data && data.syncMapGrade !== false && Boolean(data.mapStyle && typeof data.mapStyle === 'object');
  var gr = syncMapGrade && data.mapStyle.grade && typeof data.mapStyle.grade === 'object' ? data.mapStyle.grade : {};
  var colorSpecs = [
    ['Theme Primary', tok.primary, [0.06, 0.72, 0.50, 1]],
    ['Theme Secondary', tok.secondary, [0.96, 0.62, 0.04, 1]],
    ['Theme Origin', tok.origin, [0.06, 0.72, 0.50, 1]],
    ['Theme Destination', tok.destination, [0.94, 0.27, 0.27, 1]],
    ['Theme Waypoint', tok.waypoint, [0.22, 0.74, 0.97, 1]],
    ['Theme Actor', tok.actor, [0.96, 0.62, 0.04, 1]],
    ['Theme Stroke', tok.stroke, [1, 1, 1, 1]],
    ['Theme Plate BG', tok.plateBg, [0.04, 0.06, 0.09, 1]],
    ['Theme Plate Text', tok.plateText, [1, 1, 1, 1]]
  ];
  for (var i = 0; i < colorSpecs.length; i++) {
    opengeoThemeEnsureEffect(fx, 'ADBE Color Control', colorSpecs[i][0], opengeoThemeParseColor(colorSpecs[i][1], colorSpecs[i][2]), comp);
  }
  opengeoThemeEnsureEffect(fx, 'ADBE Slider Control', 'Theme Region Opacity', dna.regionFillOpacity !== undefined ? Number(dna.regionFillOpacity) : 65, comp);
  opengeoThemeEnsureEffect(fx, 'ADBE Slider Control', 'Theme Stroke Width', dna.regionStrokeWidth !== undefined ? Number(dna.regionStrokeWidth) : 2.5, comp);
  opengeoThemeEnsureEffect(fx, 'ADBE Slider Control', 'Theme Plate Opacity', dna.labelBgOpacity !== undefined ? Number(dna.labelBgOpacity) : 88, comp);
  opengeoThemeEnsureEffect(fx, 'ADBE Slider Control', 'Theme Corner Radius', dna.labelCornerRadius !== undefined ? Number(dna.labelCornerRadius) : 12, comp);
  if (syncMapGrade || !fx.property('Map Grade Enabled')) {
    opengeoThemeEnsureEffect(fx, 'ADBE Checkbox Control', 'Map Grade Enabled', syncMapGrade && gr.enabled === true ? 1 : 0, comp);
    opengeoThemeEnsureEffect(fx, 'ADBE Slider Control', 'Map Saturation', syncMapGrade && gr.saturation !== undefined ? Number(gr.saturation) : 0, comp);
    opengeoThemeEnsureEffect(fx, 'ADBE Slider Control', 'Map Brightness', syncMapGrade && gr.brightness !== undefined ? Number(gr.brightness) : 0, comp);
    opengeoThemeEnsureEffect(fx, 'ADBE Slider Control', 'Map Tint Amount', syncMapGrade && gr.tintAmount !== undefined ? Number(gr.tintAmount) : 0, comp);
    opengeoThemeEnsureEffect(fx, 'ADBE Color Control', 'Map Tint Color', opengeoThemeParseColor(syncMapGrade ? gr.tintColor : null, [0.04, 0.10, 0.17, 1]), comp);
  }
  try {
    var mProp = opengeoProp(ctrl, 'ADBE Marker', 'Marker');
    if (mProp && typeof MarkerValue !== 'undefined') {
      var mk = new MarkerValue(String((data && data.name) || 'OpenGeo Theme'));
      mk.comment = 'opengeo:themeState:' + JSON.stringify({
        id: (data && data.id) || 'broadcast-news',
        name: (data && data.name) || 'Broadcast News',
        tone: (data && data.tone) || 'dark'
      });
      mProp.setValueAtTime(0, mk);
    }
  } catch (mkErr) {}
  return ctrl;
}

function opengeoThemeEnsureInitialController(comp, themeData) {
  if (!comp) return null;
  var existing = opengeoThemeFindController(comp);
  if (existing) {
    try { if (!existing.threeDLayer) existing.threeDLayer = true; } catch (e3) {}
    return existing;
  }
  return opengeoThemePopulateController(comp, themeData || {});
}

function opengeoThemeParseColor(val, fallback) {
  var fb = ((Object.prototype.toString.call(fallback) === '[object Array]') && fallback.length >= 3)
    ? [Number(fallback[0]) || 0, Number(fallback[1]) || 0, Number(fallback[2]) || 0, 1]
    : [0.06, 0.72, 0.50, 1];
  if ((Object.prototype.toString.call(val) === '[object Array]') && val.length >= 3) {
    return [
      Math.max(0, Math.min(1, Number(val[0]) || 0)),
      Math.max(0, Math.min(1, Number(val[1]) || 0)),
      Math.max(0, Math.min(1, Number(val[2]) || 0)),
      1
    ];
  }
  if (typeof val === 'string') {
    var clean = val.replace(/^#/, '').replace(/^\s+|\s+$/g, '');
    if (clean.length === 3) {
      clean = clean.charAt(0) + clean.charAt(0) + clean.charAt(1) + clean.charAt(1) + clean.charAt(2) + clean.charAt(2);
    }
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      return [
        parseInt(clean.substring(0, 2), 16) / 255,
        parseInt(clean.substring(2, 4), 16) / 255,
        parseInt(clean.substring(4, 6), 16) / 255,
        1
      ];
    }
  }
  return fb;
}

function opengeoThemeRgbToHex(rgb, fallbackHex) {
  var fb = fallbackHex || '#10b981';
  if (!((Object.prototype.toString.call(rgb) === '[object Array]')) || rgb.length < 3) return fb;
  var ch = function(x) {
    var n = Math.max(0, Math.min(255, Math.round((Number(x) || 0) * 255)));
    var s = n.toString(16);
    return s.length < 2 ? '0' + s : s;
  };
  return '#' + ch(rgb[0]) + ch(rgb[1]) + ch(rgb[2]);
}

function opengeoThemeEnsureEffect(fx, matchName, ctrlName, initVal, comp) {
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
  if (eff && eff.property(1) && initVal !== undefined) {
    try {
      var p = eff.property(1);
      if (typeof opengeoSetPropValueSafe === 'function') {
        opengeoSetPropValueSafe(p, comp, initVal);
      } else if (p.numKeys > 0 && comp) {
        p.setValueAtTime(comp.time, initVal);
      } else {
        p.setValue(initVal);
      }
    } catch (eSet) {}
  }
  return eff;
}

function opengeoThemeFindController(comp) {
  if (!comp) return null;
  for (var i = 1; i <= comp.numLayers; i++) {
    var layer = comp.layer(i);
    if (!layer) continue;
    var cmt = String(layer.comment || '');
    if (cmt === OPENGEO_THEME_CTRL_COMMENT || layer.name === OPENGEO_THEME_CTRL_NAME) {
      return layer;
    }
  }
  return null;
}

function opengeoThemeFindMapLayer(comp) {
  if (!comp) return null;
  if (typeof findLayerByComment === 'function') {
    var hit = findLayerByComment(comp, 'opengeo:controller');
    if (hit) return hit;
  }
  for (var i = 1; i <= comp.numLayers; i++) {
    var layer = comp.layer(i);
    if (!layer) continue;
    var cmt = String(layer.comment || '');
    if (cmt.indexOf('opengeo:controller') === 0 || (cmt.indexOf('opengeo:v2;') === 0 && cmt.indexOf(';role=controller') !== -1)) {
      return layer;
    }
  }
  return null;
}

function opengeoThemeResolveOuterComp(compId) {
  if (typeof opengeoResolveOuterComp === 'function') return opengeoResolveOuterComp(compId);
  var comp = ensureComp(compId);
  if (!comp) return null;
  if (typeof resolveOpenGeoMapComp === 'function') {
    try {
      var resolved = resolveOpenGeoMapComp(comp);
      if (resolved) return resolved;
    } catch (eRes) {}
  }
  return comp;
}

function opengeoThemeEnsureControllerLayer(comp) {
  var ctrl = opengeoThemeFindController(comp);
  if (!ctrl) {
    ctrl = comp.layers.addNull();
    if (!ctrl) return null;
    ctrl.name = OPENGEO_THEME_CTRL_NAME;
    ctrl.comment = OPENGEO_THEME_CTRL_COMMENT;
    try { ctrl.threeDLayer = true; } catch (e3d) {}
    try { ctrl.guideLayer = true; } catch (eG) {}
    try { ctrl.shy = false; } catch (eS) {}
    try { ctrl.label = 11; } catch (eL) {}
    try { ctrl.enabled = false; } catch (eEn) {}
    try { ctrl.moveToBeginning(); } catch (eM) {}
  } else {
    try { ctrl.name = OPENGEO_THEME_CTRL_NAME; } catch (eN) {}
    try { ctrl.comment = OPENGEO_THEME_CTRL_COMMENT; } catch (eC) {}
    try { if (!ctrl.threeDLayer) ctrl.threeDLayer = true; } catch (e3d2) {}
    try { ctrl.shy = false; } catch (eS2) {}
  }
  return ctrl;
}

function opengeoThemeSyncController(compId, theme) {
  var comp = opengeoThemeResolveOuterComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var data = theme && typeof theme === 'object' ? theme : {};
  var syncMapGrade = data.syncMapGrade !== false && Boolean(data.mapStyle && typeof data.mapStyle === 'object');

  return withUndoGroup('OpenGeo: Sync Theme Controller', function() {
    var ctrl = opengeoThemePopulateController(comp, data);
    if (!ctrl) return 'error: unable to create OpenGeo Theme Controller layer.';
    if (syncMapGrade && data.mapStyle && data.mapStyle.grade) {
      opengeoThemeApplyMapGradeInternal(comp, ctrl, data.mapStyle.grade);
    }
    if (typeof opengeoOrganizeCompStack === 'function') opengeoOrganizeCompStack(comp);

    return JSON.stringify({
      layerIndex: ctrl.index,
      name: ctrl.name,
      themeId: data.id || null,
      mapGradeSynced: syncMapGrade
    });
  });
}

function opengeoThemeApplyMapGradeInternal(comp, ctrl, gradeSpec) {
  var g = gradeSpec && typeof gradeSpec === 'object' ? gradeSpec : {};
  var cFx = ctrl.property('ADBE Effect Parade');
  var enabled = g.enabled === true;
  var sat = g.saturation !== undefined ? Math.max(-100, Math.min(50, Number(g.saturation) || 0)) : 0;
  var bri = g.brightness !== undefined ? Math.max(-60, Math.min(40, Number(g.brightness) || 0)) : 0;
  var tintAmt = g.tintAmount !== undefined ? Math.max(0, Math.min(100, Number(g.tintAmount) || 0)) : 0;
  var tintCol = opengeoThemeParseColor(g.tintColor, [0.04, 0.10, 0.17, 1]);

  opengeoThemeEnsureEffect(cFx, 'ADBE Checkbox Control', 'Map Grade Enabled', enabled ? 1 : 0, comp);
  opengeoThemeEnsureEffect(cFx, 'ADBE Slider Control', 'Map Saturation', sat, comp);
  opengeoThemeEnsureEffect(cFx, 'ADBE Slider Control', 'Map Brightness', bri, comp);
  opengeoThemeEnsureEffect(cFx, 'ADBE Slider Control', 'Map Tint Amount', tintAmt, comp);
  opengeoThemeEnsureEffect(cFx, 'ADBE Color Control', 'Map Tint Color', tintCol, comp);

  var mapLayer = opengeoThemeFindMapLayer(comp);
  if (!mapLayer) return { applied: false, reason: 'map_layer_not_found' };
  var mFx = mapLayer.property('ADBE Effect Parade');
  if (!mFx) return { applied: false, reason: 'no_effect_parade' };

  var safeCtrl = typeof opengeoVectorEscapeExpressionString === 'function'
    ? opengeoVectorEscapeExpressionString(OPENGEO_THEME_CTRL_NAME)
    : OPENGEO_THEME_CTRL_NAME;

  var setSafe = function(prop, val) {
    if (!prop) return;
    if (typeof opengeoSetPropValueSafe === 'function') opengeoSetPropValueSafe(prop, comp, val);
    else if (prop.numKeys > 0) prop.setValueAtTime(comp.time, val);
    else prop.setValue(val);
  };

  var hls = null;
  try { hls = mFx.property('OpenGeo Map Grade HLS'); } catch (eH0) {}
  if (!hls) {
    try {
      hls = mFx.addProperty('ADBE Color Balance (HLS)');
      if (hls) hls.name = 'OpenGeo Map Grade HLS';
    } catch (eHAdd) {}
  }
  if (hls) {
    try {
      var lightP = hls.property('ADBE Color Balance (HLS)-0002') || hls.property('Lightness') || hls.property(2);
      if (lightP) {
        setSafe(lightP, enabled ? bri : 0);
        lightP.expression =
          'try {\n' +
          '  var tc = thisComp.layer("' + safeCtrl + '");\n' +
          '  tc.effect("Map Grade Enabled")(1).value == 1 ? tc.effect("Map Brightness")(1).value : 0;\n' +
          '} catch(e) { 0; }';
      }
    } catch (eBri) {}
    try {
      var satP = hls.property('ADBE Color Balance (HLS)-0003') || hls.property('Saturation') || hls.property(3);
      if (satP) {
        setSafe(satP, enabled ? sat : 0);
        satP.expression =
          'try {\n' +
          '  var tc = thisComp.layer("' + safeCtrl + '");\n' +
          '  tc.effect("Map Grade Enabled")(1).value == 1 ? tc.effect("Map Saturation")(1).value : 0;\n' +
          '} catch(e) { 0; }';
      }
    } catch (eSat) {}
  }

  var tint = null;
  try { tint = mFx.property('OpenGeo Map Grade Tint'); } catch (eT0) {}
  if (!tint) {
    try {
      tint = mFx.addProperty('ADBE Tint');
      if (tint) tint.name = 'OpenGeo Map Grade Tint';
    } catch (eTAdd) {}
  }
  if (tint) {
    try {
      var tBlack = tint.property('ADBE Tint-0001') || tint.property('Map Black To') || tint.property(1);
      if (tBlack) {
        setSafe(tBlack, [0, 0, 0, 1]);
        tBlack.expression =
          'try {\n' +
          '  var c = thisComp.layer("' + safeCtrl + '").effect("Map Tint Color")(1).value;\n' +
          '  var lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];\n' +
          '  lum < 0.45 ? [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35, 1] : [0, 0, 0, 1];\n' +
          '} catch(e) { [0, 0, 0, 1]; }';
      }
    } catch (eTB) {}
    try {
      var tWhite = tint.property('ADBE Tint-0002') || tint.property('Map White To') || tint.property(2);
      if (tWhite) {
        setSafe(tWhite, tintCol);
        tWhite.expression =
          'try {\n' +
          '  var c = thisComp.layer("' + safeCtrl + '").effect("Map Tint Color")(1).value;\n' +
          '  var lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];\n' +
          '  if (lum < 0.45) {\n' +
          '    var mx = Math.max(0.05, Math.max(c[0], Math.max(c[1], c[2])));\n' +
          '    [0.35 + 0.65 * (c[0] / mx), 0.35 + 0.65 * (c[1] / mx), 0.35 + 0.65 * (c[2] / mx), 1];\n' +
          '  } else { c; }\n' +
          '} catch(e) { [1, 1, 1, 1]; }';
      }
    } catch (eTW) {}
    try {
      var tAmt = tint.property('ADBE Tint-0003') || tint.property('Amount to Tint') || tint.property(3);
      if (tAmt) {
        setSafe(tAmt, enabled ? tintAmt : 0);
        tAmt.expression =
          'try {\n' +
          '  var tc = thisComp.layer("' + safeCtrl + '");\n' +
          '  tc.effect("Map Grade Enabled")(1).value == 1 ? tc.effect("Map Tint Amount")(1).value : 0;\n' +
          '} catch(e) { 0; }';
      }
    } catch (eTA) {}
  }

  return { applied: true, enabled: enabled, mapLayer: mapLayer.name, controllerLayer: ctrl.name };
}

function opengeoThemeApplyMapGrade(compId, gradeSpec) {
  var comp = opengeoThemeResolveOuterComp(compId);
  if (!comp) return 'error: target composition was not found.';
  return withUndoGroup('OpenGeo: Apply Map Theme Grade', function() {
    var ctrl = opengeoThemeEnsureControllerLayer(comp);
    if (!ctrl) return 'error: unable to resolve OpenGeo Theme Controller.';
    return JSON.stringify(opengeoThemeApplyMapGradeInternal(comp, ctrl, gradeSpec));
  });
}

function opengeoThemeReadController(compId) {
  var comp = opengeoThemeResolveOuterComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var ctrl = opengeoThemeFindController(comp);
  if (!ctrl) return JSON.stringify({ found: false });
  var fx = ctrl.property('ADBE Effect Parade');
  if (!fx) return JSON.stringify({ found: false });

  var readCol = function(name, fb) {
    try {
      var eff = fx.property(name);
      if (eff && eff.property(1)) return opengeoThemeRgbToHex(eff.property(1).value, fb);
    } catch (eC) {}
    return fb;
  };
  var readNum = function(name, fb) {
    try {
      var eff = fx.property(name);
      if (eff && eff.property(1)) return Number(eff.property(1).value);
    } catch (eN) {}
    return fb;
  };

  var metaInfo = null;
  try {
    var mp = opengeoProp(ctrl, 'ADBE Marker', 'Marker');
    if (mp && mp.numKeys >= 1) {
      var mv = mp.keyValue(1);
      var mc = mv && mv.comment ? String(mv.comment) : '';
      if (mc.indexOf('opengeo:themeState:') === 0) {
        metaInfo = JSON.parse(mc.substring('opengeo:themeState:'.length));
      }
    }
  } catch (eMk) {}

  return JSON.stringify({
    found: true,
    themeId: metaInfo && metaInfo.id ? metaInfo.id : null,
    themeName: metaInfo && metaInfo.name ? metaInfo.name : null,
    tone: metaInfo && metaInfo.tone ? metaInfo.tone : null,
    tokens: {
      primary: readCol('Theme Primary', '#10b981'),
      secondary: readCol('Theme Secondary', '#f59e0b'),
      origin: readCol('Theme Origin', '#10b981'),
      destination: readCol('Theme Destination', '#ef4444'),
      waypoint: readCol('Theme Waypoint', '#38bdf8'),
      actor: readCol('Theme Actor', '#f59e0b'),
      stroke: readCol('Theme Stroke', '#ffffff'),
      plateBg: readCol('Theme Plate BG', '#0b0f17'),
      plateText: readCol('Theme Plate Text', '#ffffff')
    },
    styleDna: {
      regionFillOpacity: readNum('Theme Region Opacity', 65),
      regionStrokeWidth: readNum('Theme Stroke Width', 2.5),
      labelBgOpacity: readNum('Theme Plate Opacity', 88),
      labelCornerRadius: readNum('Theme Corner Radius', 12)
    },
    grade: {
      enabled: readNum('Map Grade Enabled', 0) === 1,
      saturation: readNum('Map Saturation', 0),
      brightness: readNum('Map Brightness', 0),
      tintAmount: readNum('Map Tint Amount', 0),
      tintColor: readCol('Map Tint Color', '#0b192c')
    }
  });
}

$._opengeo.theme = {
  syncController: opengeoThemeSyncController,
  applyMapGrade: opengeoThemeApplyMapGrade,
  readController: opengeoThemeReadController
};

