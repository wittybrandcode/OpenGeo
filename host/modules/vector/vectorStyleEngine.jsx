// ============================================================================
// OpenGeo ExtendScript Host: Vector Style Engine Module
// Manages vector effect controls, stroke/fill styling, and property expressions
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};
$._opengeo.vector = $._opengeo.vector || {};

(function(namespace) {
  'use strict';

  function resolveLineJoinCode(val) {
    if (val === 1 || val === '1') return 1;
    if (val === 3 || val === '3') return 3;
    var s = String(val || '').toLowerCase();
    if (s === 'miter') return 1;
    if (s === 'bevel') return 3;
    return 2;
  }

  function resolveLineCapCode(val) {
    if (val === 1 || val === '1') return 1;
    if (val === 3 || val === '3') return 3;
    var s = String(val || '').toLowerCase();
    if (s === 'butt') return 1;
    if (s === 'projecting' || s === 'square') return 3;
    return 2;
  }

  function resolveStrokeAlignCode(val) {
    if (val === -1 || val === '-1') return -1;
    if (val === 1 || val === '1') return 1;
    var s = String(val || '').toLowerCase();
    if (s === 'inside') return -1;
    if (s === 'outside') return 1;
    return 0;
  }

  function buildStrokeWidthExpression(coordDivisor) {
    var div = (coordDivisor !== undefined && !isNaN(Number(coordDivisor)) && Number(coordDivisor) > 0) ? Number(coordDivisor) : 32;
    var baseScale = div / 1024;
    return 'try { var s = Math.abs(transform.scale[0] / 100); if (s <= 0.0001) { 0; } else { var w = Math.max(0, effect("Stroke Width")(1).value); var sc = 1; try { sc = Math.max(0, effect("Stroke Scale %")(1).value) / 100; } catch(eSc) {} var zMul = 1; try { if (effect("Scale Stroke with Zoom")(1).value == 1) { var refZ = 6; try { refZ = effect("Reference Zoom")(1).value; } catch(eRz) {} var curZ = Math.log(s / ' + baseScale + ') / Math.LN2; zMul = Math.max(0.12, Math.min(3.0, Math.pow(2, (curZ - refZ) * 0.5))); } } catch(eZm) {} (w * sc * zMul) / s; } } catch(e) { value; }';
  }

  function buildStrokeOffsetExpression(coordDivisor) {
    var div = (coordDivisor !== undefined && !isNaN(Number(coordDivisor)) && Number(coordDivisor) > 0) ? Number(coordDivisor) : 32;
    var baseScale = div / 1024;
    return 'try { var align = 0; try { align = Math.round(effect("Stroke Align")(1).value); } catch(eAl) {} if (align == 0) { 0; } else { var s = Math.abs(transform.scale[0] / 100); if (s <= 0.0001) { 0; } else { var w = Math.max(0, effect("Stroke Width")(1).value); var sc = 1; try { sc = Math.max(0, effect("Stroke Scale %")(1).value) / 100; } catch(eSc) {} var zMul = 1; try { if (effect("Scale Stroke with Zoom")(1).value == 1) { var refZ = 6; try { refZ = effect("Reference Zoom")(1).value; } catch(eRz) {} var curZ = Math.log(s / ' + baseScale + ') / Math.LN2; zMul = Math.max(0.12, Math.min(3.0, Math.pow(2, (curZ - refZ) * 0.5))); } } catch(eZm) {} (align > 0 ? 0.5 : -0.5) * ((w * sc * zMul) / s); } } } catch(e) { 0; }';
  }

  function resolveInitialStrokeWidth(payload) {
    if (payload && payload.strokeWidth !== undefined && payload.strokeWidth !== null) {
      var parsed = Number(payload.strokeWidth);
      if (!isNaN(parsed)) return Math.max(0, parsed);
    }
    return 2.5;
  }

  function applyStrokeDashes(stroke, lineStyle) {
    if (!stroke) return;
    var mode = String(lineStyle || 'solid').toLowerCase();
    try {
      var dashes = stroke.property("ADBE Vector Stroke Dashes");
      if (!dashes) return;
      for (var dIdx = dashes.numProperties; dIdx >= 1; dIdx--) {
        try {
          var existing = dashes.property(dIdx);
          if (existing && typeof existing.remove === 'function') existing.remove();
        } catch (rmErr) {}
      }
      if (mode === 'dashed' || mode === 'dotted') {
        var dashVal = mode === 'dotted' ? 2 : 12;
        var gapVal = mode === 'dotted' ? 7 : 8;
        var dProp = dashes.addProperty("ADBE Vector Stroke Dash 1");
        var gProp = dashes.addProperty("ADBE Vector Stroke Gap 1");
        if (dProp) {
          dProp.setValue(dashVal);
          dProp.expression = 'try { var s = Math.abs(transform.scale[0] / 100); (s > 0.0001) ? (' + dashVal + ' / s) : ' + dashVal + '; } catch(e) { value; }';
        }
        if (gProp) {
          gProp.setValue(gapVal);
          gProp.expression = 'try { var s = Math.abs(transform.scale[0] / 100); (s > 0.0001) ? (' + gapVal + ' / s) : ' + gapVal + '; } catch(e) { value; }';
        }
      }
    } catch (dashErr) {}
  }

  function configureOffsetOperator(offsetOp, payload, coordDivisor) {
    if (!offsetOp) return;
    var div = (coordDivisor !== undefined && !isNaN(Number(coordDivisor)) && Number(coordDivisor) > 0) ? Number(coordDivisor) : 32;
    var joinCode = resolveLineJoinCode(payload && payload.strokeJoin);
    try {
      var oJoin = offsetOp.property("ADBE Vector Offset Line Join");
      if (oJoin) oJoin.setValue(joinCode);
    } catch (ojErr) {}
    try {
      var oMiter = offsetOp.property("ADBE Vector Offset Miter Limit");
      if (oMiter) oMiter.setValue(2.5);
    } catch (omErr) {}
    try {
      var oAmt = offsetOp.property("ADBE Vector Offset Amount") || offsetOp.property(1);
      if (oAmt) {
        oAmt.setValue(0);
        oAmt.expression = buildStrokeOffsetExpression(div);
      }
    } catch (oaErr) {}
  }

  function configureStrokeStyle(stroke, payload, coordDivisor) {
    if (!stroke) return;
    var div = (coordDivisor !== undefined && !isNaN(Number(coordDivisor)) && Number(coordDivisor) > 0) ? Number(coordDivisor) : 32;
    var joinCode = resolveLineJoinCode(payload && payload.strokeJoin);
    var capCode = resolveLineCapCode(payload && payload.strokeCap);
    try {
      var sJoin = stroke.property("ADBE Vector Stroke Line Join");
      if (sJoin) sJoin.setValue(joinCode);
    } catch (joinErr) {}
    try {
      var sCap = stroke.property("ADBE Vector Stroke Line Cap");
      if (sCap) sCap.setValue(capCode);
    } catch (capErr) {}
    try {
      var sMiter = stroke.property("ADBE Vector Stroke Miter Limit");
      if (sMiter) sMiter.setValue(2.5);
    } catch (miterErr) {}
    if (payload && payload.lineStyle !== undefined) {
      applyStrokeDashes(stroke, payload.lineStyle);
    }
    var sWidth = stroke.property("ADBE Vector Stroke Width") || stroke.property("Stroke Width") || stroke.property(5) || stroke.property(2);
    if (sWidth) {
      var refZ = (payload && !isNaN(Number(payload.referenceZoom))) ? Number(payload.referenceZoom) : 6;
      var refScale = Math.max(0.0001, (div / 1024) * Math.pow(2, refZ));
      var initW = resolveInitialStrokeWidth(payload);
      try { sWidth.setValue(Math.max(0.001, initW / refScale)); } catch (swSetErr) {}
      try { sWidth.expression = buildStrokeWidthExpression(div); } catch (swExprErr) {}
    }
  }

  function healGroupStrokes(group, payload, coordDivisor) {
    if (!group || !group.numProperties) return;
    for (var i = 1; i <= group.numProperties; i++) {
      var item = group.property(i);
      if (!item) continue;
      if (item.matchName === 'ADBE Vector Graphic - Stroke') {
        configureStrokeStyle(item, payload, coordDivisor);
      } else if (item.matchName === 'ADBE Vector Filter - Offset') {
        configureOffsetOperator(item, payload, coordDivisor);
      } else if (item.matchName === 'ADBE Vector Group') {
        var inner = item.property('ADBE Vectors Group') || item.property('Contents');
        if (inner) healGroupStrokes(inner, payload, coordDivisor);
      }
    }
  }

  function detectLayerCoordDivisor(layer) {
    try {
      var scProp = typeof opengeoTransformProp === 'function'
        ? opengeoTransformProp(layer, 'ADBE Scale', 'Scale')
        : (layer ? layer.property('Scale') : null);
      var expr = scProp && scProp.expression ? String(scProp.expression) : '';
      var m = expr.match(/var s = ([0-9.eE+\-]+) \* Math\.pow\(2, zoom\)/);
      if (m && m[1]) {
        var num = Number(m[1]);
        if (!isNaN(num) && num > 0) return (num * 1024) / 100;
      }
    } catch (detErr) {}
    return 32;
  }

  function healLayerStrokes(layer, payload) {
    if (!layer) return;
    try {
      var div = detectLayerCoordDivisor(layer);
      var rootC = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
      if (rootC) healGroupStrokes(rootC, payload, div);
    } catch (healErr) {}
  }

  function attachStyleControls(shapeLayer, payload, definition) {
    if (!shapeLayer) return null;
    var fx = shapeLayer.property("ADBE Effect Parade");
    if (!fx) return null;

    var anchor = payload.anchor || {};
    var fillVisible = definition.fillOpacity !== undefined ? definition.fillOpacity > 0 : true;
    var strokeVisible = definition.strokeOpacity !== undefined ? definition.strokeOpacity > 0 : true;
    var initStrokeW = resolveInitialStrokeWidth(payload);

    var isPerFeat = Boolean(definition && definition.perFeatureStyle === true);
    var defaultFollow = payload && payload.followTheme !== undefined ? Boolean(payload.followTheme) : (!isPerFeat);
    opengeoVectorAddCheckbox(fx, "Visible", true);
    opengeoVectorAddCheckbox(fx, "Follow Theme Palette", defaultFollow);
    try {
      var pOffset = fx.addProperty("ADBE Point Control");
      if (pOffset) {
        pOffset.name = "Position Offset";
        if (pOffset.property(1)) pOffset.property(1).setValue([0, 0]);
      }
    } catch (pOffErr) {}
    opengeoVectorAddSlider(fx, "Altitude (Z Offset)", 0);
    opengeoVectorAddSlider(fx, "Scale Multiplier %", 100);
    try {
      var rotOffset = fx.addProperty("ADBE Angle Control");
      if (rotOffset) {
        rotOffset.name = "Rotation Offset";
        if (rotOffset.property(1)) rotOffset.property(1).setValue(0);
      }
    } catch (rotOffErr) {}
    opengeoVectorAddSlider(fx, "Anchor Latitude", Number(anchor.lat) || 0);
    opengeoVectorAddSlider(fx, "Anchor Longitude", Number(anchor.lng) || 0);
    opengeoVectorAddCheckbox(fx, "Show Fill", fillVisible);
    opengeoVectorAddColor(fx, "Fill Color", payload.fillColor || (definition && definition.fillColor) || [16 / 255, 185 / 255, 129 / 255, 1.0]);
    opengeoVectorAddSlider(fx, "Fill Opacity", definition.fillOpacity !== undefined ? definition.fillOpacity : 75);
    opengeoVectorAddCheckbox(fx, "Show Stroke", strokeVisible);
    opengeoVectorAddColor(fx, "Stroke Color", payload.strokeColor || (definition && definition.strokeColor) || [1.0, 1.0, 1.0, 1.0]);
    opengeoVectorAddSlider(fx, "Stroke Width", initStrokeW);
    opengeoVectorAddSlider(fx, "Stroke Scale %", 100);
    opengeoVectorAddSlider(fx, "Stroke Align", resolveStrokeAlignCode(payload && payload.strokeAlign));
    opengeoVectorAddSlider(fx, "Stroke Opacity", definition.strokeOpacity !== undefined ? definition.strokeOpacity : 100);
    opengeoVectorAddCheckbox(fx, "Scale Stroke with Zoom", payload && payload.scaleStrokeWithZoom === true);
    opengeoVectorAddSlider(fx, "Trim Start", 0);
    opengeoVectorAddSlider(fx, "Trim End", 100);
    opengeoVectorAddSlider(fx, "Trim Offset", 0);
    opengeoVectorAddCheckbox(fx, "Show Label", true);
    opengeoVectorAddCheckbox(fx, "Auto-Orient Label to Camera", true);
    opengeoVectorAddCheckbox(fx, "Stand Upright 90", payload.standUpright === true);
    opengeoVectorAddSlider(fx, "Label Size", 100);
    opengeoVectorAddSlider(fx, "Label Offset X", 0);
    opengeoVectorAddSlider(fx, "Label Offset Y", 0);
    opengeoVectorAddCheckbox(fx, "Scale with Zoom", false);
    opengeoVectorAddSlider(fx, "Reference Zoom", Number(payload.referenceZoom) || 6);
    opengeoVectorAddSlider(fx, "Min Zoom Scale", 25);
    opengeoVectorAddSlider(fx, "Max Zoom Scale", 400);

    return fx;
  }

  function bindStyleExpressions(shapeLayer, contents, isClosed, skipLayerPaint, payload, coordDivisor) {
    if (!shapeLayer || !contents) return;

    var opProp = typeof opengeoTransformProp === 'function'
      ? opengeoTransformProp(shapeLayer, 'ADBE Opacity', 'Opacity')
      : shapeLayer.property('Opacity');
    if (opProp) opProp.expression = 'try { effect("Visible")(1).value == 1 ? 100 : 0; } catch(e) { value; }';

    var dsName = String((payload && payload.dataset) || '').toLowerCase();
    var isRouteOrPath = (dsName === 'geodesic-route' || dsName === 'ground-path');
    var fillExpr = typeof opengeoThemeColorExpr === 'function'
      ? opengeoThemeColorExpr('Theme Primary', 'Fill Color')
      : 'try { effect("Fill Color")(1).value; } catch(e) { value; }';
    var strokeExpr = typeof opengeoThemeColorExpr === 'function'
      ? opengeoThemeColorExpr(isRouteOrPath ? 'Theme Secondary' : 'Theme Stroke', 'Stroke Color')
      : 'try { effect("Stroke Color")(1).value; } catch(e) { value; }';

    if (!skipLayerPaint) {
      if (isClosed !== false) {
        var fill = contents.addProperty("ADBE Vector Graphic - Fill");
        if (fill) {
          var fColor = fill.property("ADBE Vector Fill Color") || fill.property("Color") || fill.property(4) || fill.property(10);
          if (fColor) fColor.expression = fillExpr;
          var fOpacity = fill.property("ADBE Vector Fill Opacity") || fill.property("Opacity") || fill.property(5) || fill.property(11);
          if (fOpacity) fOpacity.expression = 'try { effect("Show Fill")(1).value == 1 ? effect("Fill Opacity")(1).value : 0; } catch(e) { value; }';
        }
      }

      var stroke = contents.addProperty("ADBE Vector Graphic - Stroke");
      if (stroke) {
        var sColor = stroke.property("ADBE Vector Stroke Color") || stroke.property("Color") || stroke.property(3) || stroke.property(1);
        if (sColor) sColor.expression = strokeExpr;
        var sOpacity = stroke.property("ADBE Vector Stroke Opacity") || stroke.property("Opacity") || stroke.property(4) || stroke.property(2);
        if (sOpacity) sOpacity.expression = 'try { effect("Show Stroke")(1).value == 1 ? effect("Stroke Opacity")(1).value : 0; } catch(e) { value; }';
        configureStrokeStyle(stroke, payload, coordDivisor);
      }
    }

    var trim = contents.addProperty("ADBE Vector Filter - Trim");
    if (trim) {
      trim.name = "Trim Paths";
      var tStart = trim.property("ADBE Vector Trim Start") || trim.property("Start") || trim.property(1);
      if (tStart) tStart.expression = 'try { effect("Trim Start")(1).value; } catch(e) { value; }';
      var tEnd = trim.property("ADBE Vector Trim End") || trim.property("End") || trim.property(2);
      if (tEnd) tEnd.expression = 'try { effect("Trim End")(1).value; } catch(e) { value; }';
      var tOffset = trim.property("ADBE Vector Trim Offset") || trim.property("Offset") || trim.property(3);
      if (tOffset) tOffset.expression = 'try { effect("Trim Offset")(1).value; } catch(e) { value; }';
    }
  }

  function patchNestedGroupStyles(grpC, comp, gs) {
    if (!grpC || !gs) return;
    for (var ci = 1; ci <= grpC.numProperties; ci++) {
      var item = grpC.property(ci);
      if (!item) continue;
      if (item.matchName === 'ADBE Vector Graphic - Fill') {
        if ((Object.prototype.toString.call(gs.fillColor) === '[object Array]') && item.property('ADBE Vector Fill Color')) opengeoSetPropValueSafe(item.property('ADBE Vector Fill Color'), comp, gs.fillColor);
        if (gs.fillOpacity !== undefined && item.property('ADBE Vector Fill Opacity')) opengeoSetPropValueSafe(item.property('ADBE Vector Fill Opacity'), comp, Number(gs.fillOpacity));
      } else if (item.matchName === 'ADBE Vector Graphic - Stroke') {
        if ((Object.prototype.toString.call(gs.strokeColor) === '[object Array]') && item.property('ADBE Vector Stroke Color')) opengeoSetPropValueSafe(item.property('ADBE Vector Stroke Color'), comp, gs.strokeColor);
      } else if (item.matchName === 'ADBE Vector Group') {
        var sub = item.property('ADBE Vectors Group') || item.property('Contents');
        if (sub) patchNestedGroupStyles(sub, comp, gs);
      }
    }
  }

  function patchPerGroupStyles(layer, comp, gStyles) {
    if (!layer || !((Object.prototype.toString.call(gStyles) === '[object Array]')) || !gStyles.length) return;
    try {
      var rootC = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
      if (!rootC || rootC.numProperties <= 0) return;
      var limit = Math.min(rootC.numProperties, gStyles.length);
      for (var gi = 1; gi <= limit; gi++) {
        var gs = gStyles[gi - 1];
        if (!gs) continue;
        var grp = rootC.property(gi);
        if (grp && gs.visible !== undefined) {
          try { grp.enabled = gs.visible !== false; } catch (eGrpVis) {}
        }
        var grpC = grp && (grp.property('ADBE Vectors Group') || grp.property('Contents'));
        if (grpC) patchNestedGroupStyles(grpC, comp, gs);
      }
    } catch (pgErr) {}
  }

  namespace.styleEngine = {
    resolveLineJoinCode: resolveLineJoinCode,
    resolveLineCapCode: resolveLineCapCode,
    resolveStrokeAlignCode: resolveStrokeAlignCode,
    buildStrokeWidthExpression: buildStrokeWidthExpression,
    buildStrokeOffsetExpression: buildStrokeOffsetExpression,
    configureOffsetOperator: configureOffsetOperator,
    configureStrokeStyle: configureStrokeStyle,
    healLayerStrokes: healLayerStrokes,
    attachStyleControls: attachStyleControls,
    bindStyleExpressions: bindStyleExpressions,
    patchPerGroupStyles: patchPerGroupStyles
  };
})($._opengeo.vector);
