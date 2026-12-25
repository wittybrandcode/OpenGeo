// ============================================================================
// OpenGeo ExtendScript Host: Route Arc Endpoints, Live Patch & List Extractor
// Ring 2 (10-route-arc-studio)
// ============================================================================

function opengeoRouteMercatorToLatLng(wx, wy) {
  var mapSize = 262144;
  var wrappedX = ((wx % mapSize) + mapSize) % mapSize;
  var lng = (wrappedX / mapSize) * 360 - 180;
  var n = Math.PI - (2 * Math.PI * wy) / mapSize;
  var lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: Math.max(-85.05, Math.min(85.05, Math.round(lat * 10000) / 10000)),
    lng: Math.round(lng * 10000) / 10000
  };
}

function opengeoRouteExtractDiscMeta(layer, role) {
  var info = { lat: null, lng: null, name: null, discSize: 18, discColorHex: null };
  try {
    var suffixRe = role === 'start_disc' ? /\s*-\s*START DISC$/i : /\s*-\s*END DISC$/i;
    var cleanName = String(layer.name || '').replace(/^OG\s*[\u2022\-]\s*/, '').replace(suffixRe, '');
    if (cleanName) info.name = cleanName;
  } catch (nmErr) {}
  try {
    var posProp = opengeoTransformProp(layer, 'ADBE Position', 'Position');
    var expr = posProp && posProp.expression ? String(posProp.expression) : '';
    var mx = /var\s+dx\s*=\s*(-?[0-9]+(?:\.[0-9]+)?)\s*-\s*camX/.exec(expr);
    var my = /\(\s*(-?[0-9]+(?:\.[0-9]+)?)\s*-\s*camY\s*\)/.exec(expr);
    if (mx && my) {
      var ll = opengeoRouteMercatorToLatLng(Number(mx[1]), Number(my[1]));
      info.lat = ll.lat;
      info.lng = ll.lng;
    }
  } catch (posErr) {}
  try {
    var fx = layer.property('ADBE Effect Parade');
    if (fx) {
      var sz = fx.property('Disc Size');
      if (sz && sz.property(1)) info.discSize = Number(sz.property(1).value) || 18;
      var col = fx.property('Disc Color');
      if (col && col.property(1)) info.discColorHex = opengeoRouteRgbToHex(col.property(1).value, role === 'start_disc' ? '#10b981' : '#f59e0b');
    }
  } catch (fxErr) {}
  return info;
}

function opengeoRouteCreateEndpointNode(outerComp, mapLayerName, primaryShape, payload, node, role, timing, featurePrefix) {
  if (!outerComp || !primaryShape || !node || !((Object.prototype.toString.call(node.point) === '[object Array]')) || node.point.length < 2) return 0;
  var added = 0;
  var safeMapLayerName = opengeoVectorEscapeExpressionString(mapLayerName);
  var safePrimaryName = opengeoVectorEscapeExpressionString(primaryShape.name);
  var resolveMapPreamble = opengeoVectorBuildSafeMapPreamble(safeMapLayerName);
  var ptX = Number(node.point[0]) || 0;
  var ptY = Number(node.point[1]) || 0;
  var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
  var roleTag = role === 'start' ? 'START' : 'END';
  var nodeName = String(node.name || (role === 'start' ? 'Origin' : 'Destination'));
  var triggerTime = role === 'start' ? timing.baseTime : timing.arriveTime;
  var popIn = node.popIn === true && payload.animateReveal === true;
  var discColor = ((Object.prototype.toString.call(node.discColor) === '[object Array]') && node.discColor.length >= 3)
    ? [node.discColor[0], node.discColor[1], node.discColor[2], 1]
    : [0.06, 0.72, 0.5, 1];

  // 1. Endpoint Disc Shape Layer
  if (node.showDisc !== false) {
    try {
      var disc = outerComp.layers.addShape();
      if (disc) {
        disc.name = 'OG - ' + nodeName + ' - ' + roleTag + ' DISC';
        disc.comment = featurePrefix + role + '_disc';
        disc.threeDLayer = true;
        var discSize = Math.max(6, Math.min(64, Number(node.discSize) || 18));
        var discStyle = String(node.discStyle || 'dot-ring');
        var dFx = disc.property('ADBE Effect Parade');
        if (dFx) {
          opengeoVectorAddSlider(dFx, 'Disc Size', discSize);
          opengeoVectorAddColor(dFx, 'Disc Color', discColor);
          opengeoVectorAddSlider(dFx, 'Pop Scale %', popIn ? 0 : 100);
          if (popIn) {
            var popProp = dFx.property('Pop Scale %').property(1);
            popProp.setValueAtTime(Math.max(0, triggerTime - 0.02), 0);
            popProp.setValueAtTime(triggerTime + 0.18, 118);
            popProp.setValueAtTime(triggerTime + 0.34, 100);
            opengeoRouteApplyEase(popProp, 1, 'easeOut');
            opengeoRouteApplyEase(popProp, 2, 'easeInOut');
            opengeoRouteApplyEase(popProp, 3, 'easeInOut');
          }
        }

        var dContents = disc.property('ADBE Root Vectors Group') || disc.property('Contents') || disc.property(2);
        if (dContents) {
          var discRoleProp = isStart ? 'Theme Origin' : 'Theme Destination';
          var discColorExpr = typeof opengeoThemeFollowOnLayerExpr === 'function'
            ? opengeoThemeFollowOnLayerExpr(discRoleProp, 'Disc Color', 'thisComp.layer("' + safePrimaryName + '")')
            : 'try { effect("Disc Color")(1).value; } catch(e) { value; }';
          // Optional Pulse / Target outer ring
          if (discStyle === 'pulse' || discStyle === 'target') {
            var pGrp = dContents.addProperty('ADBE Vector Group');
            pGrp.name = discStyle === 'pulse' ? 'Pulse Ring' : 'Target Ring';
            var pC = pGrp.property('ADBE Vectors Group') || pGrp.property('Contents') || pGrp.property(2);
            var pEll = pC.addProperty('ADBE Vector Shape - Ellipse');
            pEll.property('ADBE Vector Ellipse Size').setValue([discSize * 1.9, discSize * 1.9]);
            var pStr = pC.addProperty('ADBE Vector Graphic - Stroke');
            var pCol = pStr.property('ADBE Vector Stroke Color') || pStr.property(3);
            if (pCol) pCol.expression = discColorExpr;
            var pW = pStr.property('ADBE Vector Stroke Width') || pStr.property(5);
            if (pW) pW.setValue(2);
            if (discStyle === 'pulse') {
              var pTr = pGrp.property('ADBE Vector Transform Group') || pGrp.property('Transform');
              if (pTr) {
                var pSc = pTr.property('ADBE Vector Scale') || pTr.property('Scale');
                var pOp = pTr.property('ADBE Vector Group Opacity') || pTr.property('Opacity');
                if (pSc) pSc.expression = 'var p = ((Math.max(0, time - ' + triggerTime.toFixed(3) + ') * 0.75) % 1); var v = 60 + p * 180; [v, v];';
                if (pOp) pOp.expression = 'if (time < ' + triggerTime.toFixed(3) + ') { 0; } else { var p = ((Math.max(0, time - ' + triggerTime.toFixed(3) + ') * 0.75) % 1); (1 - p) * 75; }';
              }
            }
          }

          // Main Core Disc
          var coreGrp = dContents.addProperty('ADBE Vector Group');
          coreGrp.name = 'Core Disc';
          var coreC = coreGrp.property('ADBE Vectors Group') || coreGrp.property('Contents') || coreGrp.property(2);
          var cEll = coreC.addProperty('ADBE Vector Shape - Ellipse');
          cEll.property('ADBE Vector Ellipse Size').expression =
            'try { var d = effect("Disc Size")(1).value; [d, d]; } catch(e) { [' + discSize + ', ' + discSize + ']; }';

          var discRimInit = ((Object.prototype.toString.call(payload.rimStrokeColor) === '[object Array]') && payload.rimStrokeColor.length >= 3)
            ? [payload.rimStrokeColor[0], payload.rimStrokeColor[1], payload.rimStrokeColor[2], 1]
            : [1, 1, 1, 1];
          var cStr = coreC.addProperty('ADBE Vector Graphic - Stroke');
          if (cStr) {
            var csCol = cStr.property('ADBE Vector Stroke Color') || cStr.property(3);
            if (csCol) {
              if (discStyle === 'ring') csCol.expression = discColorExpr;
              else {
                csCol.setValue(discRimInit);
                if (typeof opengeoThemeContrastRimExpr === 'function') {
                  csCol.expression = opengeoThemeContrastRimExpr('effect("Disc Color")(1).value', 'thisComp.layer("' + safePrimaryName + '")');
                }
              }
            }
            var csW = cStr.property('ADBE Vector Stroke Width') || cStr.property(5);
            if (csW) csW.setValue(discStyle === 'ring' ? 3.5 : 2.5);
          }

          var cFill = coreC.addProperty('ADBE Vector Graphic - Fill');
          if (cFill) {
            var cfCol = cFill.property('ADBE Vector Fill Color') || cFill.property(4);
            if (cfCol) {
              if (discStyle === 'ring') cfCol.setValue([0.05, 0.08, 0.12, 1]);
              else cfCol.expression = discColorExpr;
            }
          }
        }

        opengeoTransformProp(disc, 'ADBE Position', 'Position').expression =
          resolveMapPreamble +
          'if (!map) { value; } else {\n' +
          '  try {\n' +
          '    var myTime = time;\n' +
          '    var latEff = map.effect("Latitude")(1);\n' +
          '    var lonEff = map.effect("Longitude")(1);\n' +
          '    var zoomEff = map.effect("Zoom")(1);\n' +
          opengeoBuildCameraFollowExpression({
            latVar: 'latEff',
            lonVar: 'lonEff',
            zoomVar: 'zoomEff',
            timeVar: 'myTime',
            ctrlVar: 'map',
            mapSizeValue: 262144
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
          '    [mapPos[0] + dx * s, mapPos[1] + (' + ptY + ' - camY) * s, mapZ - ' + ((typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.ROUTE_ENDPOINT_DISC) ? OPENGEO_Z_TIERS.ROUTE_ENDPOINT_DISC : 2.9) + '];\n' +
          '  } catch(e) { value; }\n' +
          '}';

        var discMarkerKey = role === 'start' ? 'IN' : 'OUT';
        if (popIn) {
          opengeoTransformProp(disc, 'ADBE Scale', 'Scale').expression =
            'var pop = 100, useM = 1, hasM = false, tTrig = ' + triggerTime.toFixed(3) + ';\n' +
            'try {\n' +
            '  var shp = thisComp.layer("' + safePrimaryName + '");\n' +
            '  try { useM = shp.effect("Use IN/OUT Markers")(1).value == 1 ? 1 : 0; } catch(eU) {}\n' +
            '  if (useM == 1) { tTrig = shp.marker.key("' + discMarkerKey + '").time; hasM = true; }\n' +
            '} catch(eM) {}\n' +
            'if (hasM) {\n' +
            '  var dt = time - tTrig;\n' +
            '  if (dt <= 0) { pop = 0; }\n' +
            '  else if (dt < 0.22) { pop = easeOut(dt, 0, 0.22, 0, 122); }\n' +
            '  else if (dt < 0.38) { pop = ease(dt, 0.22, 0.38, 122, 100); }\n' +
            '  else { pop = 100; }\n' +
            '} else {\n' +
            '  try { pop = effect("Pop Scale %")(1).value; } catch(eP) {}\n' +
            '}\n' +
            '[pop, pop, pop];';
        } else {
          opengeoTransformProp(disc, 'ADBE Scale', 'Scale').expression =
            'var pop = 100;\n' +
            'try { pop = effect("Pop Scale %")(1).value; } catch(eP) {}\n' +
            '[pop, pop, pop];';
        }

        opengeoTransformProp(disc, 'ADBE Opacity', 'Opacity').expression =
          'try { thisComp.layer("' + safePrimaryName + '").effect("Visible")(1).value == 1 ? 100 : 0; } catch(e) { value; }';

        added++;
      }
    } catch (discErr) {}
  }

  // 2. Endpoint Label Layer (3D billboarded + synced to popIn / arrival timing)
  if (node.showLabel !== false && nodeName) {
    try {
      var lbl = outerComp.layers.addText(nodeName);
      if (lbl) {
        lbl.name = 'OG - ' + nodeName + ' - ' + roleTag + ' LABEL';
        lbl.comment = featurePrefix + role + '_label';
        lbl.threeDLayer = true;

        try {
          var srcText = opengeoProp(opengeoProp(lbl, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || lbl.property('Source Text');
          if (srcText) {
            var doc = srcText.value;
            doc.fontSize = 28;
            var lblCol = ((Object.prototype.toString.call(node.labelColor) === '[object Array]') && node.labelColor.length >= 3)
              ? node.labelColor
              : (((Object.prototype.toString.call(payload.plateText) === '[object Array]') && payload.plateText.length >= 3) ? payload.plateText : [1, 1, 1]);
            doc.applyFill = true;
            doc.fillColor = [lblCol[0], lblCol[1], lblCol[2]];
            var plateBgInit = ((Object.prototype.toString.call(payload.plateBg) === '[object Array]') && payload.plateBg.length >= 3) ? payload.plateBg : [0.05, 0.08, 0.14, 1];
            var isLightPlate = (0.299 * plateBgInit[0] + 0.587 * plateBgInit[1] + 0.114 * plateBgInit[2]) > 0.65;
            doc.applyStroke = !isLightPlate;
            doc.strokeColor = isLightPlate ? [0.95, 0.94, 0.91] : [0.06, 0.09, 0.14];
            doc.strokeWidth = isLightPlate ? 0 : 4;
            doc.strokeOverFill = false;
            doc.justification = ParagraphJustification.CENTER_JUSTIFY;
            srcText.setValue(doc);
          }
        } catch (txtErr) {}

        var baseOff = ((Object.prototype.toString.call(node.labelBaseOffset) === '[object Array]') && node.labelBaseOffset.length >= 2)
          ? node.labelBaseOffset
          : (((Object.prototype.toString.call(node.labelOffset) === '[object Array]') && node.labelOffset.length >= 2) ? node.labelOffset : [0, -28]);
        var offX = Number(baseOff[0]) || 0;
        var offY = Number(baseOff[1]) || 0;
        var roleFxPrefix = role === 'start' ? 'Start' : 'End';

        opengeoTransformProp(lbl, 'ADBE Anchor Point', 'Anchor Point').expression =
          opengeoVectorBuildLabelAnchorExpr(safePrimaryName, resolveMapPreamble);

        opengeoTransformProp(lbl, 'ADBE Position', 'Position').expression =
          resolveMapPreamble +
          'if (!map) { value; } else {\n' +
          '  try {\n' +
          '    var myTime = time;\n' +
          '    var latEff = map.effect("Latitude")(1);\n' +
          '    var lonEff = map.effect("Longitude")(1);\n' +
          '    var zoomEff = map.effect("Zoom")(1);\n' +
          opengeoBuildCameraFollowExpression({
            latVar: 'latEff',
            lonVar: 'lonEff',
            zoomVar: 'zoomEff',
            timeVar: 'myTime',
            ctrlVar: 'map',
            mapSizeValue: 262144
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
          '    var lox = 0, loy = 0, nox = 0, noy = 0, autoOrient = 1, standUp = 0;\n' +
          '    var shp = null;\n' +
          '    try { shp = thisComp.layer("' + safePrimaryName + '"); } catch(eS) {}\n' +
          '    if (shp) {\n' +
          '      try { lox = shp.effect("Label Offset X")(1).value; } catch(eLX) {}\n' +
          '      try { loy = shp.effect("Label Offset Y")(1).value; } catch(eLY) {}\n' +
          '      try { nox = shp.effect("' + roleFxPrefix + ' Label Offset X")(1).value; } catch(eNX) {}\n' +
          '      try { noy = shp.effect("' + roleFxPrefix + ' Label Offset Y")(1).value; } catch(eNY) {}\n' +
          '      try { var _ao = shp.effect("Auto-Orient Label to Camera")(1); autoOrient = ((_ao && _ao.value !== undefined) ? _ao.value : _ao) == 1 ? 1 : 0; } catch(eAO) {}\n' +
          '      try { var _su = shp.effect("Stand Upright 90")(1); standUp = ((_su && _su.value !== undefined) ? _su.value : _su) == 1 ? 1 : 0; } catch(eSU) {}\n' +
          '    }\n' +
          '    var basePos = [mapPos[0] + dx * s + ' + offX + ' + lox + nox, mapPos[1] + (' + ptY + ' - camY) * s + ' + offY + ' + loy + noy, mapZ - ' + ((typeof OPENGEO_Z_TIERS !== 'undefined' && OPENGEO_Z_TIERS.LABEL_ROUTE_ENDPOINT) ? OPENGEO_Z_TIERS.LABEL_ROUTE_ENDPOINT : 7.5) + '];\n' +
          opengeoVectorBuildAntiSinkPositionSuffix('') + '\n' +
          '  } catch(e) { value; }\n' +
          '}';

        opengeoTransformProp(lbl, 'ADBE Scale', 'Scale').expression =
          'var sc = ' + Math.max(40, Math.min(250, Number(node.labelSize) || 100)) + ';\n' +
          'try { sc = sc * (thisComp.layer("' + safePrimaryName + '").effect("Label Size")(1).value / 100); } catch(e) {}\n' +
          '[sc, sc, sc];';

        opengeoTransformProp(lbl, 'ADBE Orientation', 'Orientation').expression =
          opengeoVectorBuildLabelOrientationExpr(safePrimaryName, resolveMapPreamble);
        opengeoTransformProp(lbl, 'ADBE Rotate X', 'X Rotation').expression =
          opengeoVectorBuildLabelRotXExpr(safePrimaryName, resolveMapPreamble);
        try {
          var lblRotZ = opengeoTransformProp(lbl, 'ADBE Rotate Z', 'Z Rotation');
          if (lblRotZ) {
            lblRotZ.expression = 'try { value + thisComp.layer("' + safePrimaryName + '").effect("Label Rotation")(1).value; } catch(e) { value; }';
          }
        } catch (lblRotZErr) {}

        var lblMarkerKey = role === 'start' ? 'IN' : 'OUT';
        var opExpr =
          'var vis = 1, showLbl = 1, useM = 1, tTrig = ' + triggerTime.toFixed(3) + ';\n' +
          'try {\n' +
          '  var shp = thisComp.layer("' + safePrimaryName + '");\n' +
          '  vis = shp.effect("Visible")(1).value == 1 ? 1 : 0;\n' +
          '  showLbl = shp.effect("Show Label")(1).value == 1 ? 1 : 0;\n' +
          '  try { useM = shp.effect("Use IN/OUT Markers")(1).value == 1 ? 1 : 0; } catch(eU) {}\n' +
          '  if (useM == 1) { try { tTrig = shp.marker.key("' + lblMarkerKey + '").time; } catch(eMk) {} }\n' +
          '} catch(e) {}\n' +
          'if (!vis || !showLbl) { 0; } else {\n' +
          (popIn
            ? '  linear(time, tTrig, tTrig + 0.3, 0, 100);\n'
            : '  100;\n') +
          '}';
        opengeoTransformProp(lbl, 'ADBE Opacity', 'Opacity').expression = opExpr;

        // A3: Callout Plate (delegates to unified Label Engine when payload.labelProfile is present)
        var lblStyle = String(payload.labelStyle || 'plain');
        if (typeof opengeoLabelAttachToTextLayer === 'function' && payload.labelProfile) {
          try {
            var rEngBg = opengeoLabelAttachToTextLayer(outerComp, lbl, {
              category: 'routeEndpoint',
              bgComment: featurePrefix + role + '_label_bg',
              bgName: 'OG - ' + nodeName + ' - ' + roleTag + ' BG',
              profile: payload.labelProfile,
              plateBg: payload.plateBg,
              plateText: payload.plateText,
              accentColor: discColor,
              borderColor: discColor,
              addMarkers: true,
              applyOwnMotion: true,
              markerStartTime: triggerTime,
              markerDuration: Number(payload.labelProfile.displayDuration) || 4.0
            });
            if (rEngBg) added++;
          } catch (rEngErr) {}
        } else {
          if (typeof opengeoLabelEnsureMarkers === 'function') {
            opengeoLabelEnsureMarkers(lbl, outerComp, 4.0, triggerTime, false);
          }
          if (lblStyle === 'pill' || lblStyle === 'tag') {
          try {
            var bg = outerComp.layers.addShape();
            if (bg) {
              bg.name = 'OG - ' + nodeName + ' - ' + roleTag + ' BG';
              bg.comment = featurePrefix + role + '_label_bg';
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
              var defPadY2 = Math.max(4, Math.min(64, (Number(payload.labelPaddingY) || 8) * 2));
              var defCornerR = (payload.labelRounded === false)
                ? 0
                : Math.max(0, Math.min(40, payload.labelCornerRadius !== undefined ? Number(payload.labelCornerRadius) : (lblStyle === 'pill' ? 16 : 0)));
              var defBgOp = Math.max(0, Math.min(100, payload.labelBgOpacity !== undefined ? Number(payload.labelBgOpacity) : 86));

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
                      '} catch(e) { [120, 36]; }';
                  }
                  if (rPos) rPos.expression = 'try { var r = parent.sourceRectAtTime(0, false); [r.left + r.width / 2, r.top + r.height / 2]; } catch(e) { [0, 0]; }';
                  if (rRnd) {
                    rRnd.setValue(defCornerR);
                    rRnd.expression =
                      'try {\n' +
                      '  Math.max(0, thisComp.layer("' + safePrimaryName + '").effect("Label Corner Radius")(1).value);\n' +
                      '} catch(e) { ' + defCornerR + '; }';
                  }
                }
                var bgStr = bgC.addProperty('ADBE Vector Graphic - Stroke');
                if (bgStr) {
                  var bsc = bgStr.property('ADBE Vector Stroke Color') || bgStr.property(3);
                  if (bsc) bsc.setValue(discColor);
                  var bsw = bgStr.property('ADBE Vector Stroke Width') || bgStr.property(5);
                  if (bsw) bsw.setValue(1.5);
                }
                var bgFill = bgC.addProperty('ADBE Vector Graphic - Fill');
                if (bgFill) {
                  var bfc = bgFill.property('ADBE Vector Fill Color') || bgFill.property(4);
                  var plateFillInit = ((Object.prototype.toString.call(payload.plateBg) === '[object Array]') && payload.plateBg.length >= 3)
                    ? [payload.plateBg[0], payload.plateBg[1], payload.plateBg[2], 1]
                    : [0.05, 0.08, 0.14, 1];
                  if (bfc) bfc.setValue(plateFillInit);
                  var bfo = bgFill.property('ADBE Vector Fill Opacity') || bgFill.property(5);
                  if (bfo) {
                    bfo.setValue(defBgOp);
                    bfo.expression =
                      'try {\n' +
                      '  Math.max(0, Math.min(100, thisComp.layer("' + safePrimaryName + '").effect("Label BG Opacity")(1).value));\n' +
                      '} catch(e) { ' + defBgOp + '; }';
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

function opengeoRoutePatchLive(compId, featureId, patch) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var p = patch || {};
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  var updated = 0;

  return withUndoGroup('OpenGeo: Live Patch Route Arc', function() {
    var refs = { primaryShape: null, shadow: null, tracker: null, head: null, counter: null, counterBg: null, startDisc: null, endDisc: null, startLbl: null, endLbl: null };
    for (var index = 1; index <= comp.numLayers; index++) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (cmt.indexOf(prefix) !== 0) continue;
      var role = cmt.substring(prefix.length);
      var fx = layer.property('ADBE Effect Parade');
      if (role.indexOf('shape:') === 0 && !refs.primaryShape) refs.primaryShape = layer;
      else if (role === 'shadow') refs.shadow = layer;
      else if (role === 'tracker') refs.tracker = layer;
      else if (role === 'head') refs.head = layer;
      else if (role === 'counter') refs.counter = layer;
      else if (role === 'counter_bg') refs.counterBg = layer;
      else if (role === 'start_disc') refs.startDisc = layer;
      else if (role === 'end_disc') refs.endDisc = layer;
      else if (role === 'start_label') refs.startLbl = layer;
      else if (role === 'end_label') refs.endLbl = layer;

      if (role === 'controller' && p.routeState && typeof p.routeState === 'object') {
        try {
          var mProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
          var mVal = new MarkerValue(String(p.routeState.name || layer.name || cleanId));
          mVal.cuePointName = cleanId;
          mVal.comment = 'opengeo:routeState:' + JSON.stringify(p.routeState);
          mProp.setValueAtTime(0, mVal);
          updated++;
        } catch (mErr) {}
      } else if (role.indexOf('shape:') === 0 && fx) {
        try {
          if (p.curvature !== undefined && fx.property('Curvature %') && fx.property('Curvature %').property(1)) {
            opengeoSetPropValueSafe(fx.property('Curvature %').property(1), comp, Number(p.curvature));
          }
        } catch (eCurv) {}
        try {
          if (p.archTilt !== undefined && fx.property('Arch Tilt') && fx.property('Arch Tilt').property(1)) {
            opengeoSetPropValueSafe(fx.property('Arch Tilt').property(1), comp, Math.max(0, Math.min(90, Number(p.archTilt))));
          }
        } catch (eTilt) {}
        try {
          if ((Object.prototype.toString.call(p.strokeColor) === '[object Array]') && fx.property('Stroke Color') && fx.property('Stroke Color').property(1)) {
            opengeoSetPropValueSafe(fx.property('Stroke Color').property(1), comp, p.strokeColor);
          }
        } catch (eSc) {}
        try {
          var rampEff = fx.property('ADBE Ramp') || fx.property('Gradient Ramp');
          if (rampEff) {
            var rStart = ((Object.prototype.toString.call(p.startDiscColor) === '[object Array]') && p.startDiscColor.length >= 3) ? p.startDiscColor : ((Object.prototype.toString.call(p.strokeColor) === '[object Array]') ? p.strokeColor : null);
            var rEnd = ((Object.prototype.toString.call(p.endDiscColor) === '[object Array]') && p.endDiscColor.length >= 3) ? p.endDiscColor : ((Object.prototype.toString.call(p.strokeColor) === '[object Array]') ? p.strokeColor : null);
            if (rStart && rampEff.property(2)) opengeoSetPropValueSafe(rampEff.property(2), comp, [rStart[0], rStart[1], rStart[2], 1]);
            if (rEnd && rampEff.property(4)) opengeoSetPropValueSafe(rampEff.property(4), comp, [rEnd[0], rEnd[1], rEnd[2], 1]);
          }
        } catch (eRamp) {}
        try {
          if (p.strokeWidth !== undefined && fx.property('Stroke Width') && fx.property('Stroke Width').property(1)) {
            opengeoSetPropValueSafe(fx.property('Stroke Width').property(1), comp, Math.max(0.5, Number(p.strokeWidth)));
          }
        } catch (eSw) {}
        try {
          if (p.standUpright !== undefined && fx.property('Stand Upright 90') && fx.property('Stand Upright 90').property(1)) {
            opengeoSetPropValueSafe(fx.property('Stand Upright 90').property(1), comp, p.standUpright === true ? 1 : 0);
          }
        } catch (eSu) {}
        try {
          if (p.labelAutoOrient !== undefined && fx.property('Auto-Orient Label to Camera') && fx.property('Auto-Orient Label to Camera').property(1)) {
            opengeoSetPropValueSafe(fx.property('Auto-Orient Label to Camera').property(1), comp, p.labelAutoOrient === false ? 0 : 1);
          }
        } catch (eAo) {}
        try {
          if (p.labelCornerRadius !== undefined && fx.property('Label Corner Radius') && fx.property('Label Corner Radius').property(1)) {
            opengeoSetPropValueSafe(fx.property('Label Corner Radius').property(1), comp, Math.max(0, Math.min(40, Number(p.labelCornerRadius))));
          }
        } catch (eLcr) {}
        try {
          if (p.labelPaddingX !== undefined && fx.property('Label Padding X') && fx.property('Label Padding X').property(1)) {
            opengeoSetPropValueSafe(fx.property('Label Padding X').property(1), comp, Math.max(8, Math.min(96, Number(p.labelPaddingX) * 2)));
          }
        } catch (eLpx) {}
        try {
          if (p.labelPaddingY !== undefined && fx.property('Label Padding Y') && fx.property('Label Padding Y').property(1)) {
            opengeoSetPropValueSafe(fx.property('Label Padding Y').property(1), comp, Math.max(4, Math.min(64, Number(p.labelPaddingY) * 2)));
          }
        } catch (eLpy) {}
        try {
          if (p.labelBgOpacity !== undefined && fx.property('Label BG Opacity') && fx.property('Label BG Opacity').property(1)) {
            opengeoSetPropValueSafe(fx.property('Label BG Opacity').property(1), comp, Math.max(0, Math.min(100, Number(p.labelBgOpacity))));
          }
        } catch (eLbo) {}
        try {
          if (p.labelRotation !== undefined && fx.property('Label Rotation') && fx.property('Label Rotation').property(1)) {
            opengeoSetPropValueSafe(fx.property('Label Rotation').property(1), comp, Math.max(-180, Math.min(180, Number(p.labelRotation))));
          }
        } catch (eLrot) {}
        try {
          if (p.startLabelOffsetX !== undefined && fx.property('Start Label Offset X') && fx.property('Start Label Offset X').property(1)) {
            opengeoSetPropValueSafe(fx.property('Start Label Offset X').property(1), comp, Number(p.startLabelOffsetX));
          }
          if (p.startLabelOffsetY !== undefined && fx.property('Start Label Offset Y') && fx.property('Start Label Offset Y').property(1)) {
            opengeoSetPropValueSafe(fx.property('Start Label Offset Y').property(1), comp, Number(p.startLabelOffsetY));
          }
          if (p.endLabelOffsetX !== undefined && fx.property('End Label Offset X') && fx.property('End Label Offset X').property(1)) {
            opengeoSetPropValueSafe(fx.property('End Label Offset X').property(1), comp, Number(p.endLabelOffsetX));
          }
          if (p.endLabelOffsetY !== undefined && fx.property('End Label Offset Y') && fx.property('End Label Offset Y').property(1)) {
            opengeoSetPropValueSafe(fx.property('End Label Offset Y').property(1), comp, Number(p.endLabelOffsetY));
          }
        } catch (eLoff) {}
        if (typeof p.revealDuration === 'number' && isFinite(p.revealDuration) && p.revealDuration > 0) {
          try {
            var rMProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
            if (rMProp && typeof MarkerValue !== 'undefined') {
              var rIn = Math.max(0, Number(comp.time) || 0);
              var rOutIdx = -1;
              for (var rMk = 1; rMk <= rMProp.numKeys; rMk++) {
                var rMkV = rMProp.keyValue(rMk);
                var rMkC = rMkV && rMkV.comment ? String(rMkV.comment).toUpperCase() : '';
                if (rMkC === 'IN') rIn = rMProp.keyTime(rMk);
                else if (rMkC === 'OUT') rOutIdx = rMk;
              }
              if (rOutIdx > 0 && typeof rMProp.removeKey === 'function') rMProp.removeKey(rOutIdx);
              var newROut = new MarkerValue('OUT');
              newROut.duration = 0;
              try { newROut.label = 11; } catch (rloE) {}
              rMProp.setValueAtTime(rIn + Math.max(0.2, Math.min(60, p.revealDuration)), newROut);
            }
          } catch (rDurErr) {}
        }
        updated++;
      } else if (role === 'head' && fx) {
        try {
          if (p.headSize !== undefined && fx.property('Head Size') && fx.property('Head Size').property(1)) {
            opengeoSetPropValueSafe(fx.property('Head Size').property(1), comp, Math.max(6, Math.min(80, Number(p.headSize))));
          }
        } catch (eHs) {}
        try {
          var nextHeadCol = ((Object.prototype.toString.call(p.actorColor) === '[object Array]') && p.actorColor.length >= 3) ? p.actorColor : (((Object.prototype.toString.call(p.strokeColor) === '[object Array]') && p.strokeColor.length >= 3) ? p.strokeColor : null);
          var hRoot = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
          var hGrp = hRoot && (hRoot.property('Head Graphic') || hRoot.property(1));
          var hGC = hGrp && (hGrp.property('ADBE Vectors Group') || hGrp.property('Contents'));
          if (nextHeadCol) {
            var hRgba = [nextHeadCol[0], nextHeadCol[1], nextHeadCol[2], 1];
            if (fx.property('Head Color') && fx.property('Head Color').property(1)) {
              opengeoSetPropValueSafe(fx.property('Head Color').property(1), comp, hRgba);
            } else if (typeof opengeoVectorAddColor === 'function') {
              opengeoVectorAddColor(fx, 'Head Color', hRgba);
            }
            var hF = hGC && hGC.property('ADBE Vector Graphic - Fill');
            var hFC = hF && (hF.property('ADBE Vector Fill Color') || hF.property(4));
            if (hFC) {
              opengeoSetPropValueSafe(hFC, comp, hRgba);
              if (!hFC.expression || String(hFC.expression).indexOf('Head Color') === -1) {
                try { hFC.expression = 'try { effect("Head Color")(1).value; } catch(e) { value; }'; } catch (hfe) {}
              }
            }
          }
          if ((Object.prototype.toString.call(p.rimStrokeColor) === '[object Array]') && p.rimStrokeColor.length >= 3 && hGC) {
            var hS = hGC.property('ADBE Vector Graphic - Stroke');
            var hSC = hS && (hS.property('ADBE Vector Stroke Color') || hS.property(3));
            if (hSC) opengeoSetPropValueSafe(hSC, comp, [p.rimStrokeColor[0], p.rimStrokeColor[1], p.rimStrokeColor[2], 1]);
          }
        } catch (eHc) {}
        if (p.autoShy !== undefined) { try { layer.shy = p.autoShy !== false; } catch (eShyH) {} }
        updated++;
      } else if (role === 'counter') {
        if ((Object.prototype.toString.call(p.plateText) === '[object Array]') && p.plateText.length >= 3) {
          try {
            var cntSrc = opengeoProp(opengeoProp(layer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || layer.property('Source Text');
            if (cntSrc) {
              var cntDoc = cntSrc.value;
              cntDoc.applyFill = true;
              cntDoc.fillColor = [p.plateText[0], p.plateText[1], p.plateText[2]];
              opengeoSetPropValueSafe(cntSrc, comp, cntDoc);
            }
          } catch (eCnt) {}
        }
        if (typeof opengeoLabelPatchTextColorsInPlace === 'function') {
          opengeoLabelPatchTextColorsInPlace(layer, comp, p.plateText, p.plateBg, p.strokeColor, p.strokeColor);
        }
        if (p.autoShy !== undefined) { try { layer.shy = p.autoShy !== false; } catch (eShyC) {} }
        updated++;
      } else if (role === 'counter_bg') {
        if (typeof opengeoLabelPatchPlateColorsInPlace === 'function') {
          opengeoLabelPatchPlateColorsInPlace(layer, comp, p.plateBg, p.strokeColor, p.strokeColor);
        }
        if (p.autoShy !== undefined) { try { layer.shy = p.autoShy !== false; } catch (eShyCBg) {} }
        updated++;
      } else if ((role === 'start_disc' || role === 'end_disc') && fx) {
        var isStart = role === 'start_disc';
        var discSize = isStart ? p.startDiscSize : p.endDiscSize;
        var discCol = isStart ? p.startDiscColor : p.endDiscColor;
        var showDisc = isStart ? p.showStartDisc : p.showEndDisc;
        try {
          if (discSize !== undefined && fx.property('Disc Size') && fx.property('Disc Size').property(1)) {
            opengeoSetPropValueSafe(fx.property('Disc Size').property(1), comp, Math.max(6, Math.min(64, Number(discSize))));
          }
        } catch (eDs) {}
        try {
          if ((Object.prototype.toString.call(discCol) === '[object Array]') && fx.property('Disc Color') && fx.property('Disc Color').property(1)) {
            opengeoSetPropValueSafe(fx.property('Disc Color').property(1), comp, discCol);
          }
        } catch (eDc) {}
        if ((Object.prototype.toString.call(p.rimStrokeColor) === '[object Array]') && p.rimStrokeColor.length >= 3) {
          try {
            var rdRoot = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
            var rdCore = rdRoot && (rdRoot.property('Core Disc') || rdRoot.property(1));
            var rdC = rdCore && (rdCore.property('ADBE Vectors Group') || rdCore.property('Contents'));
            var rdStr = rdC && rdC.property('ADBE Vector Graphic - Stroke');
            var rdStrC = rdStr && (rdStr.property('ADBE Vector Stroke Color') || rdStr.property(3));
            if (rdStrC && !rdStrC.expression) opengeoSetPropValueSafe(rdStrC, comp, [p.rimStrokeColor[0], p.rimStrokeColor[1], p.rimStrokeColor[2], 1]);
          } catch (eRrim) {}
        }
        try {
          if (showDisc !== undefined) layer.enabled = showDisc !== false;
        } catch (eShowD) {}
        if (p.autoShy !== undefined) { try { layer.shy = p.autoShy !== false; } catch (eShyD) {} }
        updated++;
      } else if (role === 'start_label' || role === 'end_label') {
        var isStartLbl = role === 'start_label';
        var showLbl = isStartLbl ? p.showStartLabel : p.showEndLabel;
        var nextLblText = isStartLbl ? p.startName : p.endName;
        try {
          if (showLbl !== undefined) layer.enabled = showLbl !== false;
        } catch (eShowL) {}
        if ((typeof nextLblText === 'string' && nextLblText.replace(/^\s+|\s+$/g, '')) || ((Object.prototype.toString.call(p.plateText) === '[object Array]') && p.plateText.length >= 3)) {
          try {
            var lblSrc = opengeoProp(opengeoProp(layer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || layer.property('Source Text');
            if (lblSrc) {
              var lblDoc = lblSrc.value;
              if (typeof nextLblText === 'string' && nextLblText.replace(/^\s+|\s+$/g, '')) lblDoc.text = nextLblText.replace(/^\s+|\s+$/g, '');
              if ((Object.prototype.toString.call(p.plateText) === '[object Array]') && p.plateText.length >= 3) { lblDoc.applyFill = true; lblDoc.fillColor = [p.plateText[0], p.plateText[1], p.plateText[2]]; }
              opengeoSetPropValueSafe(lblSrc, comp, lblDoc);
            }
          } catch (eLblTxt) {}
        }
        if (fx) {
          try { if (p.labelCornerRadius !== undefined && fx.property('Label Corner Radius')) opengeoSetPropValueSafe(fx.property('Label Corner Radius').property(1), comp, Math.max(0, Math.min(40, Number(p.labelCornerRadius)))); } catch (eRlcr) {}
          try { if (p.labelPaddingX !== undefined && fx.property('Label Padding X')) opengeoSetPropValueSafe(fx.property('Label Padding X').property(1), comp, Math.max(2, Math.min(48, Number(p.labelPaddingX)))); } catch (eRlpx) {}
          try { if (p.labelPaddingY !== undefined && fx.property('Label Padding Y')) opengeoSetPropValueSafe(fx.property('Label Padding Y').property(1), comp, Math.max(2, Math.min(32, Number(p.labelPaddingY)))); } catch (eRlpy) {}
          try { if (p.labelBgOpacity !== undefined && fx.property('Label BG Opacity')) opengeoSetPropValueSafe(fx.property('Label BG Opacity').property(1), comp, Math.max(0, Math.min(100, Number(p.labelBgOpacity)))); } catch (eRlbo) {}
        }
        if (typeof opengeoLabelPatchTextColorsInPlace === 'function') {
          opengeoLabelPatchTextColorsInPlace(layer, comp, p.plateText, p.plateBg, isStartLbl ? p.startDiscColor : p.endDiscColor, isStartLbl ? p.startDiscColor : p.endDiscColor);
        }
        if (p.autoShy !== undefined) { try { layer.shy = p.autoShy !== false; } catch (eShyL) {} }
        updated++;
      } else if (role === 'start_label_bg' || role === 'end_label_bg' || role === 'start_bg' || role === 'end_bg') {
        var isStartBg = role === 'start_label_bg' || role === 'start_bg';
        var bgBorderCol = isStartBg ? p.startDiscColor : p.endDiscColor;
        var bgShow = isStartBg ? p.showStartLabel : p.showEndLabel;
        try { if (bgShow !== undefined) layer.enabled = bgShow !== false; } catch (eRbgEn) {}
        if (typeof opengeoLabelPatchPlateColorsInPlace === 'function') {
          opengeoLabelPatchPlateColorsInPlace(layer, comp, p.plateBg, bgBorderCol, bgBorderCol);
        }
        try {
          var rbgC = layer.property('ADBE Root Vectors Group') || layer.property('Contents');
          var rbgG = rbgC && (rbgC.property('Callout Plate') || rbgC.property(1));
          var rbgGC = rbgG && (rbgG.property('ADBE Vectors Group') || rbgG.property('Contents'));
          if (rbgGC) {
            if ((Object.prototype.toString.call(p.plateBg) === '[object Array]') && p.plateBg.length >= 3) {
              var rbgF = rbgGC.property('ADBE Vector Graphic - Fill');
              var rbgFC = rbgF && (rbgF.property('ADBE Vector Fill Color') || rbgF.property(4));
              if (rbgFC) opengeoSetPropValueSafe(rbgFC, comp, [p.plateBg[0], p.plateBg[1], p.plateBg[2], 1]);
            }
            if ((Object.prototype.toString.call(bgBorderCol) === '[object Array]') && bgBorderCol.length >= 3) {
              var rbgS = rbgGC.property('ADBE Vector Graphic - Stroke');
              var rbgSC = rbgS && (rbgS.property('ADBE Vector Stroke Color') || rbgS.property(3));
              if (rbgSC) opengeoSetPropValueSafe(rbgSC, comp, [bgBorderCol[0], bgBorderCol[1], bgBorderCol[2], 1]);
            }
          }
          if (p.autoShy !== undefined) { try { layer.shy = p.autoShy !== false; } catch (eShyBg) {} }
          updated++;
        } catch (eRbgCol) {}
      } else if (p.autoShy !== undefined && role !== 'tracker') {
        try { layer.shy = p.autoShy !== false; } catch (eShyO) {}
      }
    }
    if (refs.primaryShape) {
      var mapCtrl = typeof findLayerByComment === 'function' ? findLayerByComment(comp, 'opengeo:controller') : null;
      var mapLayerName = mapCtrl ? mapCtrl.name : 'Map';
      if (typeof opengeoRoutePatchStrokeDecorations === 'function') opengeoRoutePatchStrokeDecorations(refs.primaryShape, comp, p);
      if (p.geometryChanged === true && typeof opengeoRoutePatchGeometryInPlace === 'function') opengeoRoutePatchGeometryInPlace(comp, refs.primaryShape, refs, mapLayerName, p);
      if (typeof opengeoRoutePatchTimingInPlace === 'function') opengeoRoutePatchTimingInPlace(refs.primaryShape, comp, p);
      if (p.startDiscStyleChanged === true && refs.startDisc && typeof opengeoRoutePatchDiscStyleInPlace === 'function') opengeoRoutePatchDiscStyleInPlace(refs.startDisc, p, 'start');
      if (p.endDiscStyleChanged === true && refs.endDisc && typeof opengeoRoutePatchDiscStyleInPlace === 'function') opengeoRoutePatchDiscStyleInPlace(refs.endDisc, p, 'end');
      if (typeof opengeoRoutePatchOptionalSubLayers === 'function') opengeoRoutePatchOptionalSubLayers(comp, mapLayerName, refs.primaryShape, refs, prefix, p);
    }
    if (p.autoShy === true) { try { comp.hideShyLayers = true; } catch (eCompShyR) {} }
    return JSON.stringify({ featureId: cleanId, updated: updated });
  });
}

function opengeoRouteExtractListMeta() {
  return {
    prefix: 'route-',
    onController: function(entry, layer) {
      if (!entry.routeMeta) entry.routeMeta = { routeState: null, liveEffects: {} };
      try {
        var mProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
        if (mProp && mProp.numKeys >= 1) {
          var mVal = mProp.keyValue(1);
          var mCmt = mVal && mVal.comment ? String(mVal.comment) : '';
          if (mCmt.indexOf('opengeo:routeState:') === 0) {
            entry.routeMeta.routeState = JSON.parse(mCmt.substring('opengeo:routeState:'.length));
          }
        }
      } catch (rsParseErr) {}
    },
    onShape: function(entry, layer) {
      if (!entry.routeMeta) entry.routeMeta = { routeState: null, liveEffects: {} };
      try {
        var rFx = layer.property('ADBE Effect Parade');
        if (rFx) {
          var curvEff = rFx.property('Curvature %');
          if (curvEff && curvEff.property(1)) entry.routeMeta.liveEffects.curvature = Number(curvEff.property(1).value);
          var tiltEff = rFx.property('Arch Tilt');
          if (tiltEff && tiltEff.property(1)) {
            entry.routeMeta.liveEffects.archTilt = Number(tiltEff.property(1).value);
            entry.routeMeta.hasArchTilt = true;
          }
          var swEff = rFx.property('Stroke Width');
          if (swEff && swEff.property(1)) entry.routeMeta.liveEffects.strokeWidth = Number(swEff.property(1).value);
          var scEff = rFx.property('Stroke Color');
          if (scEff && scEff.property(1)) {
            entry.routeMeta.liveEffects.strokeColor = scEff.property(1).value;
            entry.routeMeta.liveEffects.strokeColorHex = opengeoRouteRgbToHex(scEff.property(1).value, '#f59e0b');
          }
          var teEff = rFx.property('Trim End');
          if (teEff && teEff.property(1) && teEff.property(1).numKeys >= 2) {
            entry.routeMeta.liveEffects.revealStart = Number(teEff.property(1).keyTime(1));
            entry.routeMeta.liveEffects.revealEnd = Number(teEff.property(1).keyTime(teEff.property(1).numKeys));
          }
          try {
            var sMProp = opengeoProp(layer, 'ADBE Marker', 'Marker');
            if (sMProp && sMProp.numKeys >= 1) {
              for (var mkI = 1; mkI <= sMProp.numKeys; mkI++) {
                var mkV = sMProp.keyValue(mkI);
                var mkC = mkV && mkV.comment ? String(mkV.comment).toUpperCase() : '';
                if (mkC === 'IN') entry.routeMeta.liveEffects.revealStart = Number(sMProp.keyTime(mkI));
                else if (mkC === 'OUT') entry.routeMeta.liveEffects.revealEnd = Number(sMProp.keyTime(mkI));
              }
            }
          } catch (sMkErr) {}
          var radEff = rFx.property('Label Corner Radius');
          if (radEff && radEff.property(1)) entry.routeMeta.liveEffects.labelCornerRadius = Number(radEff.property(1).value);
          var rotEff = rFx.property('Label Rotation');
          if (rotEff && rotEff.property(1)) entry.routeMeta.liveEffects.labelRotation = Number(rotEff.property(1).value);
          var aoEff = rFx.property('Auto-Orient Label to Camera');
          if (aoEff && aoEff.property(1)) entry.routeMeta.liveEffects.labelAutoOrient = Number(aoEff.property(1).value) === 1;
          var sOxEff = rFx.property('Start Label Offset X');
          if (sOxEff && sOxEff.property(1)) entry.routeMeta.liveEffects.startLabelOffsetX = Number(sOxEff.property(1).value);
          var sOyEff = rFx.property('Start Label Offset Y');
          if (sOyEff && sOyEff.property(1)) entry.routeMeta.liveEffects.startLabelOffsetY = Number(sOyEff.property(1).value);
          var eOxEff = rFx.property('End Label Offset X');
          if (eOxEff && eOxEff.property(1)) entry.routeMeta.liveEffects.endLabelOffsetX = Number(eOxEff.property(1).value);
          var eOyEff = rFx.property('End Label Offset Y');
          if (eOyEff && eOyEff.property(1)) entry.routeMeta.liveEffects.endLabelOffsetY = Number(eOyEff.property(1).value);
        }
      } catch (rfxErr) {}
    },
    onRole: function(entry, layer, id, role) {
      if (!entry.routeMeta) entry.routeMeta = { routeState: null, liveEffects: {} };
      if (role === 'shadow') entry.routeMeta.hasShadow = true;
      else if (role === 'tracker') entry.routeMeta.hasTracker = true;
      else if (role === 'start_disc') entry.routeMeta.startDisc = opengeoRouteExtractDiscMeta(layer, role);
      else if (role === 'end_disc') entry.routeMeta.endDisc = opengeoRouteExtractDiscMeta(layer, role);
    },
    onFinalize: function(entry, key) {
      if (entry.routeMeta && !entry.routeMeta.routeState) {
        var rm = entry.routeMeta;
        if (rm.startDisc && rm.endDisc && rm.startDisc.lat !== null && rm.endDisc.lat !== null) {
          var live = rm.liveEffects || {};
          var inferredMode = rm.hasArchTilt ? 'arch3d' : ((live.curvature && Math.abs(live.curvature) > 0.5) ? 'curved2d' : 'line');
          rm.routeState = {
            featureId: key,
            name: entry.name || ((rm.startDisc.name || 'Origin') + ' -> ' + (rm.endDisc.name || 'Destination')),
            startLat: rm.startDisc.lat,
            startLng: rm.startDisc.lng,
            startName: rm.startDisc.name || 'Origin',
            endLat: rm.endDisc.lat,
            endLng: rm.endDisc.lng,
            endName: rm.endDisc.name || 'Destination',
            arcMode: inferredMode,
            archCurvature: inferredMode === 'arch3d' ? (isFinite(live.curvature) ? live.curvature : 100) : 100,
            curveBend: inferredMode === 'curved2d' ? (isFinite(live.curvature) ? live.curvature : 40) : 0,
            archTilt: isFinite(live.archTilt) ? live.archTilt : 68,
            zArchElevation: inferredMode === 'arch3d' ? 180 : 0,
            groundShadow: rm.hasShadow === true,
            trackPathNull: rm.hasTracker === true,
            color: live.strokeColorHex || '#f59e0b',
            strokeWidth: isFinite(live.strokeWidth) ? live.strokeWidth : 4,
            startDiscSize: rm.startDisc.discSize || 18,
            startDiscColor: rm.startDisc.discColorHex || '#10b981',
            endDiscSize: rm.endDisc.discSize || 18,
            endDiscColor: rm.endDisc.discColorHex || '#f59e0b',
            showStartDisc: true,
            showStartLabel: true,
            showEndDisc: true,
            showEndLabel: true
          };
        }
      }
    }
  };
}

if (typeof opengeoVectorRegisterListExtractor === 'function') {
  opengeoVectorRegisterListExtractor(opengeoRouteExtractListMeta());
}
