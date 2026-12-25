// ============================================================================
// OpenGeo ExtendScript Host: Ground Path Checkpoints (Stop Discs & Callouts)
// Ring 2 (11-path-studio) - Strict ES3, Pure ASCII
// ============================================================================

function opengeoPathCreateStopNode(outerComp, mapLayerName, primaryShape, payload, stop, stopIdx, featurePrefix) {
  if (!outerComp || !primaryShape || !stop || !((Object.prototype.toString.call(stop.point) === '[object Array]')) || stop.point.length < 2) return 0;
  var added = 0;
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
  var ptX = Number(stop.point[0]) || 0;
  var ptY = Number(stop.point[1]) || 0;
  var stopName = String(stop.name || ('Stop ' + (stopIdx + 1)));
  var roleTag = String(stop.role || 'stop').toUpperCase();
  var discColor = ((Object.prototype.toString.call(stop.discColor) === '[object Array]') && stop.discColor.length >= 3)
    ? [stop.discColor[0], stop.discColor[1], stop.discColor[2], 1]
    : [0.22, 0.74, 0.97, 1];
  var discSize = Math.max(6, Math.min(64, Number(stop.discSize) || 16));
  var discStyle = String(stop.discStyle || 'dot-ring');
  var arrivePct = Math.max(0, Math.min(100, (Number(stop.pct) || 0) * 100));
  var popEnabled = payload.animateStops !== false && payload.animateReveal !== false;
  var trigThreshold = stop.role === 'start' ? 0.1 : Math.max(0.5, arrivePct - 0.8);

  // 1. Stop Disc
  if (stop.showDisc !== false) {
    try {
      var disc = outerComp.layers.addShape();
      if (disc) {
        disc.name = 'OG - ' + stopName + ' - ' + roleTag + ' DISC';
        disc.comment = featurePrefix + 'stop_' + stopIdx + '_disc';
        disc.threeDLayer = true;

        var dFx = disc.property('ADBE Effect Parade');
        if (dFx) {
          opengeoVectorAddColor(dFx, 'Disc Color', discColor);
          opengeoVectorAddSlider(dFx, 'Disc Size', discSize);
        }

        var dContents = disc.property('ADBE Root Vectors Group') || disc.property('Contents') || disc.property(2);
        if (dContents) {
          var coreGrp = dContents.addProperty('ADBE Vector Group');
          coreGrp.name = 'Disc Core';
          var cC = coreGrp.property('ADBE Vectors Group') || coreGrp.property('Contents') || coreGrp.property(2);

          if (discStyle === 'square' || discStyle === 'diamond') {
            var cRect = cC.addProperty('ADBE Vector Shape - Rect');
            if (cRect && cRect.property('ADBE Vector Rect Size')) {
              cRect.property('ADBE Vector Rect Size').expression = discStyle === 'diamond'
                ? 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [s * 0.86, s * 0.86];'
                : 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [s, s];';
            }
            if (cRect && cRect.property('ADBE Vector Rect Roundness')) {
              cRect.property('ADBE Vector Rect Roundness').expression = discStyle === 'diamond'
                ? 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} s * 0.12;'
                : 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} s * 0.22;';
            }
            if (discStyle === 'diamond') {
              try {
                var dTf = coreGrp.property('ADBE Vector Transform Group');
                if (dTf && dTf.property('ADBE Vector Rotation')) dTf.property('ADBE Vector Rotation').setValue(45);
              } catch (dRotErr) {}
            }
          } else if (discStyle === 'location') {
            var pinPath = cC.addProperty('ADBE Vector Shape - Group');
            if (pinPath && pinPath.property('ADBE Vector Shape')) {
              var pr = Math.max(8, discSize * 0.56);
              var ph = pr * 2.55;
              var pShp = new Shape();
              pShp.vertices = [
                [0, 0],
                [-pr, -ph * 0.62],
                [0, -ph],
                [pr, -ph * 0.62]
              ];
              pShp.inTangents = [
                [pr * 0.35, -ph * 0.22],
                [0, pr * 0.55],
                [-pr * 0.58, 0],
                [0, -pr * 0.55]
              ];
              pShp.outTangents = [
                [-pr * 0.35, -ph * 0.22],
                [0, -pr * 0.55],
                [pr * 0.58, 0],
                [0, pr * 0.55]
              ];
              pShp.closed = true;
              pinPath.property('ADBE Vector Shape').setValue(pShp);
            }
            try {
              var lTf = coreGrp.property('ADBE Vector Transform Group');
              if (lTf && lTf.property('ADBE Vector Scale')) {
                lTf.property('ADBE Vector Scale').expression =
                  'var s = ' + discSize + '; try { s = effect("Disc Size")(1).value; } catch(e) {} var k = (s / ' + discSize + ') * 100; [k, k];';
              }
            } catch (lScErr) {}
          } else {
            var cEll = cC.addProperty('ADBE Vector Shape - Ellipse');
            if (cEll && cEll.property('ADBE Vector Ellipse Size')) {
              cEll.property('ADBE Vector Ellipse Size').expression = 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [s, s];';
            }
          }

          var stopThemeRole = st.role === 'start' ? 'Theme Origin' : (st.role === 'end' ? 'Theme Destination' : 'Theme Waypoint');
          var stopColExpr = typeof opengeoThemeFollowOnLayerExpr === 'function'
            ? opengeoThemeFollowOnLayerExpr(stopThemeRole, 'Disc Color', 'thisComp.layer("' + safePrimaryName + '")')
            : 'try { effect("Disc Color")(1).value; } catch(e) { [1, 1, 1, 1]; }';
          if (discStyle !== 'ring') {
            var cFill = cC.addProperty('ADBE Vector Graphic - Fill');
            if (cFill && (cFill.property('ADBE Vector Fill Color') || cFill.property(4))) {
              (cFill.property('ADBE Vector Fill Color') || cFill.property(4)).expression = stopColExpr;
            }
          }
          var stopRimCol = ((Object.prototype.toString.call(payload.rimStrokeColor) === '[object Array]') && payload.rimStrokeColor.length >= 3)
            ? [payload.rimStrokeColor[0], payload.rimStrokeColor[1], payload.rimStrokeColor[2], 1]
            : [1, 1, 1, 1];
          var cStr = cC.addProperty('ADBE Vector Graphic - Stroke');
          if (cStr) {
            var csC = cStr.property('ADBE Vector Stroke Color') || cStr.property(3);
            if (csC) {
              if (discStyle === 'ring') csC.expression = stopColExpr;
              else {
                csC.setValue(stopRimCol);
                if (typeof opengeoThemeContrastRimExpr === 'function') {
                  csC.expression = opengeoThemeContrastRimExpr('effect("Disc Color")(1).value', 'thisComp.layer("' + safePrimaryName + '")');
                }
              }
            }
            var csW = cStr.property('ADBE Vector Stroke Width') || cStr.property(5);
            if (csW) csW.setValue(discStyle === 'ring' ? 3.5 : 2.5);
          }

          if (discStyle === 'location') {
            var holeGrp = dContents.addProperty('ADBE Vector Group');
            holeGrp.name = 'Pin Inner Dot';
            try { if (typeof holeGrp.moveTo === 'function') holeGrp.moveTo(1); } catch (eMvH) {}
            var hC = holeGrp.property('ADBE Vectors Group') || holeGrp.property('Contents') || holeGrp.property(2);
            var hEll = hC.addProperty('ADBE Vector Shape - Ellipse');
            if (hEll && hEll.property('ADBE Vector Ellipse Size')) {
              hEll.property('ADBE Vector Ellipse Size').expression = 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [s * 0.42, s * 0.42];';
            }
            if (hEll && hEll.property('ADBE Vector Ellipse Position')) {
              hEll.property('ADBE Vector Ellipse Position').expression = 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [0, -s * 0.90];';
            }
            var hFill = hC.addProperty('ADBE Vector Graphic - Fill');
            if (hFill && (hFill.property('ADBE Vector Fill Color') || hFill.property(4))) {
              var hfc = hFill.property('ADBE Vector Fill Color') || hFill.property(4);
              hfc.setValue([1, 1, 1, 1]);
              hfc.expression = 'var c = [0.06,0.72,0.5,1]; try { c = effect("Disc Color")(1).value; } catch(e) {} try { if (thisComp.layer("' + safePrimaryName + '").effect("Follow Theme Palette")(1).value == 1) c = thisComp.layer("OpenGeo Theme Controller").effect("' + stopThemeRole + '")(1).value; } catch(eT) {} (0.299*c[0]+0.587*c[1]+0.114*c[2]) > 0.72 ? [0.05,0.05,0.06,1] : [1,1,1,1];';
            }
          }

          if (discStyle === 'pulse' || discStyle === 'target') {
            var pGrp = dContents.addProperty('ADBE Vector Group');
            pGrp.name = 'Pulse Ring';
            var pC = pGrp.property('ADBE Vectors Group') || pGrp.property('Contents') || pGrp.property(2);
            var pEll = pC.addProperty('ADBE Vector Shape - Ellipse');
            if (pEll && pEll.property('ADBE Vector Ellipse Size')) {
              pEll.property('ADBE Vector Ellipse Size').expression = discStyle === 'pulse'
                ? 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} var cyc = (time % 1.4) / 1.4; var k = 1.0 + cyc * 1.9; [s * k, s * k];'
                : 'var s = 16; try { s = effect("Disc Size")(1).value; } catch(e) {} [s * 1.85, s * 1.85];';
            }
            var pStr = pC.addProperty('ADBE Vector Graphic - Stroke');
            if (pStr) {
              var psC = pStr.property('ADBE Vector Stroke Color') || pStr.property(3);
              if (psC) psC.expression = 'try { effect("Disc Color")(1).value; } catch(e) { [1, 1, 1, 1]; }';
              var psO = pStr.property('ADBE Vector Stroke Opacity') || pStr.property(4);
              if (psO) psO.expression = discStyle === 'pulse' ? 'var cyc = (time % 1.4) / 1.4; Math.max(0, (1 - cyc) * 85);' : '75;';
              var psW = pStr.property('ADBE Vector Stroke Width') || pStr.property(5);
              if (psW) psW.setValue(2.0);
            }
          }
        }

        var stopDiscZ = (typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.PATH_STOP_DISC) ? OPENGEO_Z_TIERS.PATH_STOP_DISC : 2.6;
        opengeoTransformProp(disc, 'ADBE Position', 'Position').expression =
          resolveMapPreamble +
          'if (!map) { value; } else {\n' +
          '  try {\n' +
          '    var myTime = time;\n' +
          '    var latEff = map.effect("Latitude")(1);\n' +
          '    var lonEff = map.effect("Longitude")(1);\n' +
          '    var zoomEff = map.effect("Zoom")(1);\n' +
          opengeoBuildCameraFollowExpression({
            latVar: 'latEff', lonVar: 'lonEff', zoomVar: 'zoomEff', timeVar: 'myTime', ctrlVar: 'map', mapSizeValue: 262144
          }) +
          '    var zoom = Math.max(0, Math.min(' + maxZ + ', currentZoom));\n' +
          '    var camX = ((worldPos[0] % mapSize) + mapSize) % mapSize;\n' +
          '    var camY = worldPos[1];\n' +
          '    var s = (Math.pow(2, zoom) * 256) / mapSize;\n' +
          '    var dx = ' + ptX + ' - camX;\n' +
          '    if (dx > mapSize / 2) dx -= mapSize;\n' +
          '    else if (dx < -mapSize / 2) dx += mapSize;\n' +
          '    var mapPos = map.transform.position;\n' +
          '    var mapZ = (mapPos && mapPos.length > 2) ? mapPos[2] : 0;\n' +
          '    [mapPos[0] + dx * s, mapPos[1] + (' + ptY + ' - camY) * s, mapZ - ' + stopDiscZ + '];\n' +
          '  } catch(e) { value; }\n' +
          '}';

        opengeoTransformProp(disc, 'ADBE Scale', 'Scale').expression = popEnabled
          ? 'var te = 100;\n' +
            'try { te = thisComp.layer("' + safePrimaryName + '").effect("Trim End")(1).value; } catch(e) {}\n' +
            'var p = easeOut(te, ' + trigThreshold.toFixed(2) + ', ' + Math.min(100, trigThreshold + 3.5).toFixed(2) + ', 0, 100);\n' +
            '[p, p, p];'
          : '[100, 100, 100];';

        opengeoTransformProp(disc, 'ADBE Opacity', 'Opacity').expression =
          'try { thisComp.layer("' + safePrimaryName + '").effect("Visible")(1).value == 1 ? 100 : 0; } catch(e) { value; }';
        added++;
      }
    } catch (discErr) {}
  }

  // 2. Stop Label + Optional Callout Plate BG
  if (stop.showLabel !== false && stopName) {
    try {
      var lbl = outerComp.layers.addText(stopName);
      if (lbl) {
        lbl.name = 'OG - ' + stopName + ' - ' + roleTag + ' LABEL';
        lbl.comment = featurePrefix + 'stop_' + stopIdx + '_label';
        lbl.threeDLayer = true;
        try {
          var srcText = opengeoProp(opengeoProp(lbl, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || lbl.property('Source Text');
          if (srcText) {
            var doc = srcText.value;
            doc.fontSize = 24;
            var stTxtCol = ((Object.prototype.toString.call(payload.plateText) === '[object Array]') && payload.plateText.length >= 3) ? payload.plateText : [1, 1, 1];
            doc.applyFill = true;
            doc.fillColor = [stTxtCol[0], stTxtCol[1], stTxtCol[2]];
            var stBgCol = ((Object.prototype.toString.call(payload.plateBg) === '[object Array]') && payload.plateBg.length >= 3) ? payload.plateBg : [0.05, 0.08, 0.14, 1];
            var stLight = (0.299 * stBgCol[0] + 0.587 * stBgCol[1] + 0.114 * stBgCol[2]) > 0.65;
            doc.applyStroke = !stLight;
            doc.strokeColor = [0.06, 0.09, 0.14];
            doc.strokeWidth = stLight ? 0 : 3.5;
            doc.strokeOverFill = false;
            doc.justification = ParagraphJustification.CENTER_JUSTIFY;
            srcText.setValue(doc);
          }
        } catch (txtErr) {}

        var off = ((Object.prototype.toString.call(stop.labelOffset) === '[object Array]') && stop.labelOffset.length >= 2) ? stop.labelOffset : [0, -28];
        var offX = Number(off[0]) || 0;
        var offY = Number(off[1]) || 0;

        opengeoTransformProp(lbl, 'ADBE Anchor Point', 'Anchor Point').expression =
          opengeoVectorBuildLabelAnchorExpr(safePrimaryName, resolveMapPreamble);

        var stopLblZ = (typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.LABEL_PATH_STOP) ? OPENGEO_Z_TIERS.LABEL_PATH_STOP : 6.5;
        opengeoTransformProp(lbl, 'ADBE Position', 'Position').expression =
          resolveMapPreamble +
          'if (!map) { value; } else {\n' +
          '  try {\n' +
          '    var myTime = time;\n' +
          '    var latEff = map.effect("Latitude")(1);\n' +
          '    var lonEff = map.effect("Longitude")(1);\n' +
          '    var zoomEff = map.effect("Zoom")(1);\n' +
          opengeoBuildCameraFollowExpression({
            latVar: 'latEff', lonVar: 'lonEff', zoomVar: 'zoomEff', timeVar: 'myTime', ctrlVar: 'map', mapSizeValue: 262144
          }) +
          '    var zoom = Math.max(0, Math.min(' + maxZ + ', currentZoom));\n' +
          '    var camX = ((worldPos[0] % mapSize) + mapSize) % mapSize;\n' +
          '    var camY = worldPos[1];\n' +
          '    var s = (Math.pow(2, zoom) * 256) / mapSize;\n' +
          '    var dx = ' + ptX + ' - camX;\n' +
          '    if (dx > mapSize / 2) dx -= mapSize;\n' +
          '    else if (dx < -mapSize / 2) dx += mapSize;\n' +
          '    var mapPos = map.transform.position;\n' +
          '    var mapZ = (mapPos && mapPos.length > 2) ? mapPos[2] : 0;\n' +
          '    var lox = 0, loy = 0, autoOrient = 1, standUp = 0;\n' +
          '    var shp = null;\n' +
          '    try { shp = thisComp.layer("' + safePrimaryName + '"); } catch(eS) {}\n' +
          '    if (shp) {\n' +
          '      try { lox = shp.effect("Label Offset X")(1).value; } catch(eLX) {}\n' +
          '      try { loy = shp.effect("Label Offset Y")(1).value; } catch(eLY) {}\n' +
          '      try { var _ao = shp.effect("Auto-Orient Label to Camera")(1); autoOrient = ((_ao && _ao.value !== undefined) ? _ao.value : _ao) == 1 ? 1 : 0; } catch(eAO) {}\n' +
          '      try { var _su = shp.effect("Stand Upright 90")(1); standUp = ((_su && _su.value !== undefined) ? _su.value : _su) == 1 ? 1 : 0; } catch(eSU) {}\n' +
          '    }\n' +
          '    var basePos = [mapPos[0] + dx * s + ' + offX + ' + lox, mapPos[1] + (' + ptY + ' - camY) * s + ' + offY + ' + loy, mapZ - ' + stopLblZ + '];\n' +
          opengeoVectorBuildAntiSinkPositionSuffix('') + '\n' +
          '  } catch(e) { value; }\n' +
          '}';

        opengeoTransformProp(lbl, 'ADBE Scale', 'Scale').expression =
          'var sc = 100;\n' +
          'try { sc = thisComp.layer("' + safePrimaryName + '").effect("Label Size")(1).value; } catch(e) {}\n' +
          '[sc, sc, sc];';

        opengeoTransformProp(lbl, 'ADBE Orientation', 'Orientation').expression =
          opengeoVectorBuildLabelOrientationExpr(safePrimaryName, resolveMapPreamble);
        opengeoTransformProp(lbl, 'ADBE Rotate X', 'X Rotation').expression =
          opengeoVectorBuildLabelRotXExpr(safePrimaryName, resolveMapPreamble);
        try {
          var lrz = opengeoTransformProp(lbl, 'ADBE Rotate Z', 'Z Rotation');
          if (lrz) lrz.expression = 'try { value + thisComp.layer("' + safePrimaryName + '").effect("Label Rotation")(1).value; } catch(e) { value; }';
        } catch (lrzErr) {}

        opengeoTransformProp(lbl, 'ADBE Opacity', 'Opacity').expression =
          'var vis = 1, showLbl = 1, te = 100;\n' +
          'try {\n' +
          '  var shp = thisComp.layer("' + safePrimaryName + '");\n' +
          '  vis = shp.effect("Visible")(1).value == 1 ? 1 : 0;\n' +
          '  showLbl = shp.effect("Show Label")(1).value == 1 ? 1 : 0;\n' +
          '  te = shp.effect("Trim End")(1).value;\n' +
          '} catch(e) {}\n' +
          'if (!vis || !showLbl) { 0; } else {\n' +
          (popEnabled
            ? '  linear(te, ' + trigThreshold.toFixed(2) + ', ' + Math.min(100, trigThreshold + 3.0).toFixed(2) + ', 0, 100);\n'
            : '  100;\n') +
          '}';

        var stopStartTime = (outerComp ? Number(outerComp.time) || 0 : 0) + (Math.max(0, Math.min(1, Number(stop.pct) || 0)) * Math.max(0.3, Number(payload.revealDuration) || 5.0));
        var lblStyle = String(payload.labelStyle || 'pill');
        if (typeof opengeoLabelAttachToTextLayer === 'function' && payload.labelProfile) {
          try {
            var pEngBg = opengeoLabelAttachToTextLayer(outerComp, lbl, {
              category: 'pathStop',
              bgComment: featurePrefix + 'stop_' + stopIdx + '_bg',
              bgName: 'OG - ' + stopName + ' - ' + roleTag + ' BG',
              profile: payload.labelProfile,
              plateBg: payload.plateBg,
              plateText: payload.plateText,
              accentColor: discColor,
              borderColor: discColor,
              addMarkers: true,
              applyOwnMotion: true,
              markerStartTime: stopStartTime,
              markerDuration: Number(payload.labelProfile.displayDuration) || 3.5
            });
            if (pEngBg) added++;
          } catch (pEngErr) {}
        } else {
          if (typeof opengeoLabelEnsureMarkers === 'function') {
            opengeoLabelEnsureMarkers(lbl, outerComp, 3.5, stopStartTime, false);
          }
          if (lblStyle === 'pill' || lblStyle === 'tag') {
          try {
            var bg = outerComp.layers.addShape();
            if (bg) {
              bg.name = 'OG - ' + stopName + ' - ' + roleTag + ' BG';
              bg.comment = featurePrefix + 'stop_' + stopIdx + '_bg';
              bg.threeDLayer = true;
              bg.parent = lbl;
              try { bg.moveAfter(lbl); } catch (bgMvErr) {}
              try { opengeoTransformProp(bg, 'ADBE Anchor Point', 'Anchor Point').setValue([0, 0, 0]); } catch (bgaErr) {}
              opengeoTransformProp(bg, 'ADBE Position', 'Position').setValue([0, 0, 1.5]);
              opengeoTransformProp(bg, 'ADBE Scale', 'Scale').setValue([100, 100, 100]);
              try { opengeoTransformProp(bg, 'ADBE Orientation', 'Orientation').setValue([0, 0, 0]); } catch (bgoErr) {}
              try { opengeoTransformProp(bg, 'ADBE Rotate X', 'X Rotation').setValue(0); } catch (bgrxErr) {}
              try { opengeoTransformProp(bg, 'ADBE Rotate Y', 'Y Rotation').setValue(0); } catch (bgryErr) {}
              try { opengeoTransformProp(bg, 'ADBE Rotate Z', 'Z Rotation').setValue(0); } catch (bgrzErr) {}
              opengeoTransformProp(bg, 'ADBE Opacity', 'Opacity').expression = 'try { parent.transform.opacity; } catch(e) { 100; }';

              var defPadX2 = Math.max(8, Math.min(96, (Number(payload.labelPaddingX) || 14) * 2));
              var defPadY2 = Math.max(4, Math.min(64, (Number(payload.labelPaddingY) || 7) * 2));
              var defCornerR = payload.labelRounded === false
                ? 0
                : Math.max(0, Math.min(40, payload.labelCornerRadius !== undefined ? Number(payload.labelCornerRadius) : 12));
              var defBgOp = Math.max(0, Math.min(100, payload.labelBgOpacity !== undefined ? Number(payload.labelBgOpacity) : 88));

              var bgContents = bg.property('ADBE Root Vectors Group') || bg.property('Contents') || bg.property(2);
              if (bgContents) {
                var bgGrp = bgContents.addProperty('ADBE Vector Group');
                bgGrp.name = 'Callout Plate';
                var bgC = bgGrp.property('ADBE Vectors Group') || bgGrp.property('Contents') || bgGrp.property(2);
                var rect = bgC.addProperty('ADBE Vector Shape - Rect');
                if (rect) {
                  var rSz = rect.property('ADBE Vector Rect Size') || rect.property(2);
                  var rPos = rect.property('ADBE Vector Rect Position') || rect.property(3);
                  var rRnd = rect.property('ADBE Vector Rect Roundness') || rect.property(4);
                  if (rSz) {
                    rSz.expression =
                      'try {\n' +
                      '  var r = parent.sourceRectAtTime(0, false);\n' +
                      '  var px = ' + defPadX2 + ', py = ' + defPadY2 + ';\n' +
                      '  try { var shp = thisComp.layer("' + safePrimaryName + '"); px = Math.max(4, shp.effect("Label Padding X")(1).value); py = Math.max(2, shp.effect("Label Padding Y")(1).value); } catch(eP) {}\n' +
                      '  [r.width + px, r.height + py];\n' +
                      '} catch(e) { [110, 34]; }';
                  }
                  if (rPos) rPos.expression = 'try { var r = parent.sourceRectAtTime(0, false); [r.left + r.width / 2, r.top + r.height / 2]; } catch(e) { [0, 0]; }';
                  if (rRnd) {
                    rRnd.setValue(defCornerR);
                    rRnd.expression = 'try { Math.max(0, thisComp.layer("' + safePrimaryName + '").effect("Label Corner Radius")(1).value); } catch(e) { ' + defCornerR + '; }';
                  }
                }
                var bgStr = bgC.addProperty('ADBE Vector Graphic - Stroke');
                if (bgStr) {
                  if (bgStr.property('ADBE Vector Stroke Color') || bgStr.property(3)) (bgStr.property('ADBE Vector Stroke Color') || bgStr.property(3)).setValue(discColor);
                  if (bgStr.property('ADBE Vector Stroke Width') || bgStr.property(5)) (bgStr.property('ADBE Vector Stroke Width') || bgStr.property(5)).setValue(1.5);
                }
                var bgFill = bgC.addProperty('ADBE Vector Graphic - Fill');
                if (bgFill) {
                  var pPlateFill = ((Object.prototype.toString.call(payload.plateBg) === '[object Array]') && payload.plateBg.length >= 3)
                    ? [payload.plateBg[0], payload.plateBg[1], payload.plateBg[2], 1]
                    : [0.05, 0.08, 0.14, 1];
                  if (bgFill.property('ADBE Vector Fill Color') || bgFill.property(4)) (bgFill.property('ADBE Vector Fill Color') || bgFill.property(4)).setValue(pPlateFill);
                  var bfo = bgFill.property('ADBE Vector Fill Opacity') || bgFill.property(5);
                  if (bfo) {
                    bfo.setValue(defBgOp);
                    bfo.expression = 'try { Math.max(0, Math.min(100, thisComp.layer("' + safePrimaryName + '").effect("Label BG Opacity")(1).value)); } catch(e) { ' + defBgOp + '; }';
                  }
                }
              }
              added++;
            }
          } catch (bgErr) {}
        }
        }
        added++;
      }
    } catch (lblErr) {}
  }
  return added;
}

