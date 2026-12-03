// ==========================================
// OpenGeo ExtendScript Host: Spatial Pin & Boundaries Module
// ==========================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

function opengeoParseRgbColor(color, defaultRgb) {
  if (color && typeof color === 'object' && color.length >= 3) {
    return [
      Math.max(0, Math.min(1, color[0])),
      Math.max(0, Math.min(1, color[1])),
      Math.max(0, Math.min(1, color[2])),
      color.length > 3 ? Math.max(0, Math.min(1, color[3])) : 1
    ];
  }
  if (typeof color === 'string') {
    var hex = color.replace('#', '');
    if (hex.length === 3) hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
    if (hex.length === 6) {
      var r = parseInt(hex.substring(0, 2), 16) / 255;
      var g = parseInt(hex.substring(2, 4), 16) / 255;
      var b = parseInt(hex.substring(4, 6), 16) / 255;
      return [r, g, b, 1];
    }
  }
  return defaultRgb || [0.078, 0.45, 0.9, 1]; // #1473e6
}

function opengeoAddSpatialPin(compId, lat, lng, name, options) {
  return withUndoGroup('OpenGeo: Add Spatial Pin', function() {
    try {
      options = options || {};
      var comp = ensureComp(compId);
      if (!comp) return 'error: comp not found';
      if (typeof lat !== 'number' || typeof lng !== 'number') return 'error: invalid pin coordinates';

      var mapLayer = findLayerByComment(comp, 'opengeo:controller');
      if (!mapLayer || !mapLayer.source) return 'error: OpenGeo map controller layer not found';
      var mapLayerName = (typeof opengeoVectorEscapeExpressionString === 'function')
        ? opengeoVectorEscapeExpressionString(mapLayer.name)
        : String(mapLayer.name).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '').replace(/\n/g, ' ');
      var maxZ = (typeof MAX_ZOOM !== 'undefined') ? MAX_ZOOM : 23;
      
      var folders = getOpenGeoFolderStructure();
      
      var pin = comp.layers.addNull();
      pin.name = name || 'Spatial Pin';
      var cleanPinId = options.featureId
        ? String(options.featureId).replace(/[^A-Za-z0-9._-]/g, '-').substring(0, 160)
        : '';
      pin.comment = cleanPinId
        ? ('opengeo:pin:' + lat + ',' + lng + ';id=' + cleanPinId)
        : ('opengeo:pin:' + lat + ',' + lng);
      pin.threeDLayer = true;

      // Add interactive Effect Controls to the Pin Null
      var effects = pin.property('ADBE Effect Parade');
      if (effects) {
        var latCtrl = effects.addProperty('ADBE Angle Control');
        latCtrl.name = 'Latitude';
        latCtrl.property(1).setValue(lat);

        var lonCtrl = effects.addProperty('ADBE Angle Control');
        lonCtrl.name = 'Longitude';
        lonCtrl.property(1).setValue(lng);

        var sizeCtrl = effects.addProperty('ADBE Slider Control');
        sizeCtrl.name = 'Size';
        sizeCtrl.property(1).setValue(typeof options.scale === 'number' ? options.scale : 100);

        var keepCtrl = effects.addProperty('ADBE Checkbox Control');
        keepCtrl.name = 'Maintain Screen Size';
        keepCtrl.property(1).setValue(options.maintainScreenSize !== false ? 1 : 0);

        var orientCtrl = effects.addProperty('ADBE Checkbox Control');
        orientCtrl.name = 'Auto-Orient to Camera';
        orientCtrl.property(1).setValue(options.autoOrient !== false ? 1 : 0);

        var altCtrl = effects.addProperty('ADBE Slider Control');
        altCtrl.name = 'Altitude (Z)';
        altCtrl.property(1).setValue(typeof options.altitude === 'number' ? options.altitude : 0);

        var offsetCtrl = effects.addProperty('ADBE Point Control');
        offsetCtrl.name = 'Label Offset';
        var defOffset = (options.labelOffset && options.labelOffset.length >= 2) ? options.labelOffset : [0, -45];
        offsetCtrl.property(1).setValue(defOffset);
      }

      // Generate the position expression referencing the map controller and Pin's own controls
      opengeoTransformProp(pin, 'ADBE Position', 'Position').expression =
        'var ctrl = null;\n' +
        'try { ctrl = thisComp.layer("' + mapLayerName + '"); } catch(e) { /* layer lookup fallback */ }\n' +
        'if (!ctrl || !ctrl.effect || !ctrl.effect("Latitude")) {\n' +
        '  for (var i = 1; i <= thisComp.numLayers; i++) {\n' +
        '    try {\n' +
        '      var l = thisComp.layer(i);\n' +
        '      if (l.effect && l.effect("Latitude") && l.effect("Longitude") && l.effect("Zoom")) { ctrl = l; break; }\n' +
        '      if (l.comment && l.comment.indexOf("opengeo:") === 0 && (l.comment.indexOf("controller") !== -1 || l.comment.indexOf("role=controller") !== -1)) { ctrl = l; break; }\n' +
        '    } catch(err) { /* layer scan fallback */ }\n' +
        '  }\n' +
        '}\n' +
        'if (!ctrl) { value; } else {\n' +
        '  var latEff = effect("Latitude");\n' +
        '  var pinLat = (latEff && latEff.numProperties > 0) ? latEff(1).value : ' + lat + ';\n' +
        '  var lonEff = effect("Longitude");\n' +
        '  var pinLng = (lonEff && lonEff.numProperties > 0) ? lonEff(1).value : ' + lng + ';\n' +
        '  var sinLat = Math.sin(pinLat * 0.017453292519943295);\n' +
        '  var worldX = ((pinLng + 180) / 360) * 262144;\n' +
        '  var worldY = ((1 - Math.log((1 + sinLat) / (1 - sinLat)) / (2 * Math.PI)) / 2) * 262144;\n' +
        '  try {\n' +
        '    var myTime = time;\n' +
        '    var ctrlLatEff = ctrl.effect("Latitude")(1);\n' +
        '    var ctrlLonEff = ctrl.effect("Longitude")(1);\n' +
        '    var ctrlZoomEff = ctrl.effect("Zoom")(1);\n' +
        opengeoBuildCameraFollowExpression({
          latVar: 'ctrlLatEff',
          lonVar: 'ctrlLonEff',
          zoomVar: 'ctrlZoomEff',
          timeVar: 'myTime',
          mapSizeValue: 262144
        }) +
        '    var zoom = Math.max(0, Math.min(' + maxZ + ', currentZoom));\n' +
        '    var camX = ((worldPos[0] % mapSize) + mapSize) % mapSize;\n' +
        '    var camY = worldPos[1];\n' +
        '    var s = (Math.pow(2, zoom) * 256) / mapSize;\n' +
        '    var ctrlPos = ctrl.transform.position;\n' +
        '    var alt = (effect("Altitude (Z)") && effect("Altitude (Z)").numProperties > 0) ? effect("Altitude (Z)")(1).value : 0;\n' +
        '    [ctrlPos[0] + (worldX - camX) * s, ctrlPos[1] + (worldY - camY) * s, -(alt !== 0 ? alt : 2)];\n' +
        '  } catch(pinErr) { value; }\n' +
        '}';

      // Scale expression supporting Constant Screen Size vs World Scale with map zoom
      var baseZoom = 6;
      try {
        if (mapLayer.effect && mapLayer.effect('Zoom')) {
          baseZoom = Math.round(mapLayer.effect('Zoom')(1).value);
        }
      } catch (zErr) {
        /* zoom effect lookup fallback */
      }

      opengeoTransformProp(pin, 'ADBE Scale', 'Scale').expression =
        'var baseScale = effect("Size") ? effect("Size")(1).value : 100;\n' +
        'var maintain = effect("Maintain Screen Size") ? effect("Maintain Screen Size")(1).value : 1;\n' +
        'if (maintain == 1) {\n' +
        '  var cam = thisComp.activeCamera;\n' +
        '  if (cam && cam.hasVideo) {\n' +
        '    var camPos = cam.toWorld([0,0,0]);\n' +
        '    var myPos = toWorld(anchorPoint);\n' +
        '    var dist = length(myPos, camPos);\n' +
        '    var refDist = (cam.cameraOption && cam.cameraOption.zoom) ? cam.cameraOption.zoom : 1874;\n' +
        '    var mult = dist / Math.max(1, refDist);\n' +
        '    var sc = baseScale * mult;\n' +
        '    [sc, sc, sc];\n' +
        '  } else {\n' +
        '    [baseScale, baseScale, baseScale];\n' +
        '  }\n' +
        '} else {\n' +
        '  var ctrl = null;\n' +
        '  try { ctrl = thisComp.layer("' + mapLayerName + '"); } catch(e) { /* layer lookup fallback */ }\n' +
        '  if (!ctrl || !ctrl.effect || !ctrl.effect("Zoom")) {\n' +
        '    for (var i = 1; i <= thisComp.numLayers; i++) {\n' +
        '      try {\n' +
        '        var l = thisComp.layer(i);\n' +
        '        if (l.effect && l.effect("Latitude") && l.effect("Longitude") && l.effect("Zoom")) { ctrl = l; break; }\n' +
        '        if (l.comment && l.comment.indexOf("opengeo:") === 0 && (l.comment.indexOf("controller") !== -1 || l.comment.indexOf("role=controller") !== -1)) { ctrl = l; break; }\n' +
        '      } catch(err) { /* layer scan fallback */ }\n' +
        '    }\n' +
        '  }\n' +
        '  if (!ctrl || !ctrl.effect || !ctrl.effect("Zoom")) {\n' +
        '    [baseScale, baseScale, baseScale];\n' +
        '  } else {\n' +
        '    var curZ = ctrl.effect("Zoom")(1).value;\n' +
        '    var zFactor = Math.pow(2, curZ - ' + baseZoom + ');\n' +
        '    var sc = baseScale * zFactor;\n' +
        '    [sc, sc, sc];\n' +
        '  }\n' +
        '}';

      // Orientation expression for 3D Camera Billboarding
      opengeoTransformProp(pin, 'ADBE Orientation', 'Orientation').expression =
        'var autoOrient = effect("Auto-Orient to Camera") ? effect("Auto-Orient to Camera")(1).value : 0;\n' +
        'if (autoOrient == 1) {\n' +
        '  var cam = thisComp.activeCamera;\n' +
        '  if (cam && cam.hasVideo) {\n' +
        '    lookAt(toWorld(anchorPoint), cam.toWorld([0,0,0]));\n' +
        '  } else { value; }\n' +
        '} else { value; }';

      // Attach Built-in Vector Shape Graphic Marker
      if (options.attachGraphic !== false) {
        try {
          var marker = comp.layers.addShape();
          marker.name = (name || 'Spatial Pin') + ' Marker';
          if (cleanPinId) marker.comment = 'opengeo:pin_child:' + cleanPinId + ':marker';
          marker.threeDLayer = true;
          marker.parent = pin;
          opengeoTransformProp(marker, 'ADBE Position', 'Position').setValue([0, 0, 0]);

          var contents = marker.property("ADBE Root Vectors Group") || marker.property("Contents") || marker.property(2);
          if (contents) {
            // Group 1: Outer Marker Ring
            var outerGroup = contents.addProperty("ADBE Vector Group");
            outerGroup.name = "Pin Ring";
            var outerContents = outerGroup.property("ADBE Vectors Group") || outerGroup.property("Contents") || outerGroup.property(2);

            var outerEllipse = outerContents.addProperty("ADBE Vector Shape - Ellipse");
            outerEllipse.property("ADBE Vector Ellipse Size").setValue([26, 26]);

            var outerStroke = outerContents.addProperty("ADBE Vector Graphic - Stroke");
            outerStroke.property("ADBE Vector Stroke Color").setValue([1, 1, 1, 1]);
            outerStroke.property("ADBE Vector Stroke Width").setValue(2.5);

            var outerFill = outerContents.addProperty("ADBE Vector Graphic - Fill");
            var markerColor = opengeoParseRgbColor(options.color, [0.078, 0.45, 0.9, 1]);
            outerFill.property("ADBE Vector Fill Color").setValue(markerColor);

            // Group 2: Inner Core Dot
            var innerGroup = contents.addProperty("ADBE Vector Group");
            innerGroup.name = "Core Dot";
            var innerContents = innerGroup.property("ADBE Vectors Group") || innerGroup.property("Contents") || innerGroup.property(2);

            var innerEllipse = innerContents.addProperty("ADBE Vector Shape - Ellipse");
            innerEllipse.property("ADBE Vector Ellipse Size").setValue([9, 9]);

            var innerFill = innerContents.addProperty("ADBE Vector Graphic - Fill");
            innerFill.property("ADBE Vector Fill Color").setValue([1, 1, 1, 1]);
          }
        } catch (markerErr) {
          hError('addSpatialPin marker: ' + markerErr.toString());
        }
      }

      // Attach Built-in Styled Text Label
      if (options.attachLabel !== false) {
        try {
          var textLayer = comp.layers.addText(name || 'Pin Label');
          textLayer.name = (name || 'Spatial Pin') + ' Label';
          if (cleanPinId) textLayer.comment = 'opengeo:pin_child:' + cleanPinId + ':label';
          textLayer.parent = pin;
          textLayer.threeDLayer = true;
          opengeoTransformProp(textLayer, 'ADBE Position', 'Position').expression =
            'try { parent.effect("Label Offset")(1).value; } catch(e) { [0, -45, 0]; }';

          var sourceText = opengeoProp(opengeoProp(textLayer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || textLayer.property('Source Text');
          if (sourceText) {
            var textDoc = sourceText.value;
            textDoc.fontSize = 30;
            textDoc.fillColor = [1, 1, 1];
            textDoc.applyFill = true;
            try {
              textDoc.justification = ParagraphJustification.CENTER_JUSTIFY;
            } catch (jErr) {
              /* text justification property fallback */
            }
            sourceText.setValue(textDoc);
          }
        } catch (textErr) {
          hError('addSpatialPin text: ' + textErr.toString());
        }
      }

      // Attach Any Selected AE Layers to the Pin Null
      if (options.attachSelected === true) {
        try {
          var selected = comp.selectedLayers;
          if (selected && selected.length > 0) {
            for (var sIdx = 0; sIdx < selected.length; sIdx++) {
              var sel = selected[sIdx];
              if (!sel || sel === pin) continue;
              sel.threeDLayer = true;
              sel.parent = pin;
              if (options.zeroSelectedOffset) {
                opengeoTransformProp(sel, 'ADBE Position', 'Position').setValue([0, 0, 0]);
              }
            }
          }
        } catch (selErr) {
          hError('addSpatialPin attachSelected: ' + selErr.toString());
        }
      }

      comp.openInViewer();
      return pin.id.toString();
    } catch (e) {
      hError('addSpatialPin: ' + e.toString());
      return 'error: ' + e.toString();
    }
  });
}

// Register spatial pin helpers on $._opengeo namespace
$._opengeo.spatialPin = {
  parseRgbColor: opengeoParseRgbColor,
  addSpatialPin: opengeoAddSpatialPin
};
