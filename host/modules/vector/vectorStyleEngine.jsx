// ============================================================================
// OpenGeo ExtendScript Host: Vector Style Engine Module
// Manages vector effect controls, stroke/fill styling, and property expressions
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};
$._opengeo.vector = $._opengeo.vector || {};

(function(namespace) {
  'use strict';

  function attachStyleControls(shapeLayer, payload, definition) {
    if (!shapeLayer) return null;
    var fx = shapeLayer.property("ADBE Effect Parade");
    if (!fx) return null;

    var anchor = payload.anchor || {};
    var fillVisible = definition.fillOpacity !== undefined ? definition.fillOpacity > 0 : true;
    var strokeVisible = definition.strokeOpacity !== undefined ? definition.strokeOpacity > 0 : true;

    opengeoVectorAddCheckbox(fx, "Visible", true);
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
    opengeoVectorAddSlider(fx, "Stroke Width", payload.strokeWidth || 3);
    opengeoVectorAddSlider(fx, "Stroke Opacity", definition.strokeOpacity !== undefined ? definition.strokeOpacity : 100);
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

  function bindStyleExpressions(shapeLayer, contents, isClosed, skipLayerPaint) {
    if (!shapeLayer || !contents) return;

    var opProp = typeof opengeoTransformProp === 'function'
      ? opengeoTransformProp(shapeLayer, 'ADBE Opacity', 'Opacity')
      : shapeLayer.property('Opacity');
    if (opProp) opProp.expression = 'try { effect("Visible")(1).value == 1 ? 100 : 0; } catch(e) { value; }';

    if (!skipLayerPaint) {
      if (isClosed !== false) {
        var fill = contents.addProperty("ADBE Vector Graphic - Fill");
        if (fill) {
          var fColor = fill.property("ADBE Vector Fill Color") || fill.property("Color") || fill.property(4) || fill.property(10);
          if (fColor) fColor.expression = 'try { effect("Fill Color")(1).value; } catch(e) { value; }';
          var fOpacity = fill.property("ADBE Vector Fill Opacity") || fill.property("Opacity") || fill.property(5) || fill.property(11);
          if (fOpacity) fOpacity.expression = 'try { effect("Show Fill")(1).value == 1 ? effect("Fill Opacity")(1).value : 0; } catch(e) { value; }';
        }
      }

      var stroke = contents.addProperty("ADBE Vector Graphic - Stroke");
      if (stroke) {
        var sColor = stroke.property("ADBE Vector Stroke Color") || stroke.property("Color") || stroke.property(3) || stroke.property(1);
        if (sColor) sColor.expression = 'try { effect("Stroke Color")(1).value; } catch(e) { value; }';
        var sOpacity = stroke.property("ADBE Vector Stroke Opacity") || stroke.property("Opacity") || stroke.property(4) || stroke.property(2);
        if (sOpacity) sOpacity.expression = 'try { effect("Show Stroke")(1).value == 1 ? effect("Stroke Opacity")(1).value : 0; } catch(e) { value; }';
        var sWidth = stroke.property("ADBE Vector Stroke Width") || stroke.property("Stroke Width") || stroke.property(5) || stroke.property(2);
        if (sWidth) sWidth.expression = 'try { var s = transform.scale[0] / 100; (s > 0.001 || s < -0.001) ? effect("Stroke Width")(1).value / Math.abs(s) : 0; } catch(e) { value; }';
        if (isClosed === false) {
          try {
            var sCap = stroke.property("ADBE Vector Stroke Line Cap");
            if (sCap) sCap.setValue(2);
          } catch (capErr) {}
        }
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
        var grpC = grp && (grp.property('ADBE Vectors Group') || grp.property('Contents'));
        if (!grpC) continue;
        for (var ci = 1; ci <= grpC.numProperties; ci++) {
          var item = grpC.property(ci);
          if (!item) continue;
          if (item.matchName === 'ADBE Vector Graphic - Fill') {
            if ((Object.prototype.toString.call(gs.fillColor) === '[object Array]') && item.property('ADBE Vector Fill Color')) opengeoSetPropValueSafe(item.property('ADBE Vector Fill Color'), comp, gs.fillColor);
            if (gs.fillOpacity !== undefined && item.property('ADBE Vector Fill Opacity')) opengeoSetPropValueSafe(item.property('ADBE Vector Fill Opacity'), comp, Number(gs.fillOpacity));
          } else if (item.matchName === 'ADBE Vector Graphic - Stroke') {
            if ((Object.prototype.toString.call(gs.strokeColor) === '[object Array]') && item.property('ADBE Vector Stroke Color')) opengeoSetPropValueSafe(item.property('ADBE Vector Stroke Color'), comp, gs.strokeColor);
          }
        }
      }
    } catch (pgErr) {}
  }

  namespace.styleEngine = {
    attachStyleControls: attachStyleControls,
    bindStyleExpressions: bindStyleExpressions,
    patchPerGroupStyles: patchPerGroupStyles
  };
})($._opengeo.vector);
