// OpenGeo Spatial Pin Vector Geometry Builder (ES3)
function opengeoPinBuildMarkerGeometry(contents, iconStyle, markerColor, rimStrokeColor) {
  var style = String(iconStyle || 'teardrop');
  var rimCol = ((Object.prototype.toString.call(rimStrokeColor) === '[object Array]') && rimStrokeColor.length >= 3)
    ? [rimStrokeColor[0], rimStrokeColor[1], rimStrokeColor[2], 1]
    : [1, 1, 1, 1];
  var liveColorExpr = typeof opengeoThemeColorExpr === 'function'
    ? opengeoThemeColorExpr('Theme Primary', 'Marker Color', 'parent.')
    : 'try { parent.effect("Marker Color")(1).value; } catch(e) { value; }';
  var contrastDotExpr =
    'var c = [0.06, 0.72, 0.5, 1];\n' +
    'try { c = parent.effect("Marker Color")(1).value; } catch(e) {}\n' +
    'try { if (parent.effect("Follow Theme Palette")(1).value == 1) c = thisComp.layer("OpenGeo Theme Controller").effect("Theme Primary")(1).value; } catch(eT) {}\n' +
    'var lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];\n' +
    'lum > 0.72 ? [0.05, 0.05, 0.06, 1] : [1, 1, 1, 1];';
  var contrastRimExpr = typeof opengeoThemeContrastRimExpr === 'function'
    ? opengeoThemeContrastRimExpr('(function(){ var c = [0.06,0.72,0.5,1]; try { c = parent.effect("Marker Color")(1).value; } catch(e){} try { if (parent.effect("Follow Theme Palette")(1).value == 1) c = thisComp.layer("OpenGeo Theme Controller").effect("Theme Primary")(1).value; } catch(eT){} return c; })()', 'parent')
    : '';
  var rimLum = 0.299 * rimCol[0] + 0.587 * rimCol[1] + 0.114 * rimCol[2];
  var mkLum = ((Object.prototype.toString.call(markerColor) === '[object Array]') && markerColor.length >= 3)
    ? (0.299 * markerColor[0] + 0.587 * markerColor[1] + 0.114 * markerColor[2]) : 0.4;
  if (Math.abs(rimLum - mkLum) < 0.22) {
    rimCol = mkLum > 0.72 ? [0.05, 0.05, 0.06, 1] : [1, 1, 1, 1];
  }

  if (style === 'classic-dot') {
    // Legacy flat circle dot (kept for backward-compatible icon library)
    var coreGrp = contents.addProperty('ADBE Vector Group');
    coreGrp.name = 'Core Dot';
    var coreC = coreGrp.property('ADBE Vectors Group') || coreGrp.property('Contents') || coreGrp.property(2);
    var coreEll = coreC.addProperty('ADBE Vector Shape - Ellipse');
    coreEll.property('ADBE Vector Ellipse Size').setValue([9, 9]);
    var coreFill = coreC.addProperty('ADBE Vector Graphic - Fill');
    var coreFillCol = coreFill.property('ADBE Vector Fill Color');
    coreFillCol.setValue([1, 1, 1, 1]);
    try { coreFillCol.expression = contrastDotExpr; } catch (cDotErr) {}

    var ringGrp = contents.addProperty('ADBE Vector Group');
    ringGrp.name = 'Pin Ring';
    var ringC = ringGrp.property('ADBE Vectors Group') || ringGrp.property('Contents') || ringGrp.property(2);
    var ringEll = ringC.addProperty('ADBE Vector Shape - Ellipse');
    ringEll.property('ADBE Vector Ellipse Size').setValue([26, 26]);
    var ringStr = ringC.addProperty('ADBE Vector Graphic - Stroke');
    var ringStrCol = ringStr.property('ADBE Vector Stroke Color');
    ringStrCol.setValue(rimCol);
    if (contrastRimExpr) { try { ringStrCol.expression = contrastRimExpr; } catch (rRimE) {} }
    ringStr.property('ADBE Vector Stroke Width').setValue(2.5);
    try { if (ringStr.property('ADBE Vector Stroke Line Join')) ringStr.property('ADBE Vector Stroke Line Join').setValue(2); } catch (rjErr) {}
    try { if (ringStr.property('ADBE Vector Stroke Line Cap')) ringStr.property('ADBE Vector Stroke Line Cap').setValue(2); } catch (rcErr) {}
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
    if (bsCol) {
      bsCol.setValue(rimCol);
      if (contrastRimExpr) { try { bsCol.expression = contrastRimExpr; } catch (bRimE) {} }
    }
    var bsW = bodyStr.property('ADBE Vector Stroke Width') || bodyStr.property(5);
    if (bsW) bsW.setValue(3.2);
    try {
      var bsJoin = bodyStr.property('ADBE Vector Stroke Line Join');
      if (bsJoin) bsJoin.setValue(2); // Round join keeps sharp tip clean
      var bsCap = bodyStr.property('ADBE Vector Stroke Line Cap');
      if (bsCap) bsCap.setValue(2);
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
    try { if (haloStr.property('ADBE Vector Stroke Line Join')) haloStr.property('ADBE Vector Stroke Line Join').setValue(2); } catch (hjErr) {}
    try { if (haloStr.property('ADBE Vector Stroke Line Cap')) haloStr.property('ADBE Vector Stroke Line Cap').setValue(2); } catch (hcErr) {}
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

