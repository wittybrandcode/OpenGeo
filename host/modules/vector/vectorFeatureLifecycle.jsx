// OpenGeo Vector Feature Control Normalization & Lifecycle CRUD (ES3)
function opengeoVectorEnsureShapeControl(layer, name, kind, value, overwriteExisting) {
  var effects = layer.property('ADBE Effect Parade');
  if (!effects) return null;
  var effect = effects.property(name);
  var existed = !!effect;
  if (!effect) {
    if (kind === 'checkbox') effect = opengeoVectorAddCheckbox(effects, name, value === 1 || value === true);
    else if (kind === 'color') effect = opengeoVectorAddColor(effects, name, value);
    else if (kind === 'point') {
      try {
        effect = effects.addProperty("ADBE Point Control");
        if (effect) effect.name = name;
      } catch (pErr) {}
    } else if (kind === 'angle') {
      try {
        effect = effects.addProperty("ADBE Angle Control");
        if (effect) effect.name = name;
      } catch (aErr) {}
    } else effect = opengeoVectorAddSlider(effects, name, value);
  }
  try {
    var valueProperty = effect.property(1);
    if (valueProperty.expression) valueProperty.expression = '';
    if (!existed || overwriteExisting === true) {
      if (typeof opengeoSafeSetPropValue === 'function') opengeoSafeSetPropValue(valueProperty, null, value);
      else valueProperty.setValue(value);
    }
  } catch (setError) {
    /* control value assignment fallback */
  }
  return effect;
}

function opengeoVectorOrderShapeControls(layer) {
  var order = [
    'Visible', 'Position Offset', 'Altitude (Z Offset)', 'Scale Multiplier %', 'Rotation Offset',
    'Anchor Latitude', 'Anchor Longitude',
    'Show Fill', 'Fill Color', 'Fill Opacity',
    'Show Stroke', 'Stroke Color', 'Stroke Width', 'Stroke Scale %', 'Stroke Align', 'Stroke Opacity', 'Scale Stroke with Zoom',
    'Trim Start', 'Trim End', 'Trim Offset',
    'Show Label', 'Auto-Orient Label to Camera', 'Stand Upright 90', 'Label Size', 'Label Offset X', 'Label Offset Y',
    'Scale with Zoom', 'Reference Zoom', 'Min Zoom Scale', 'Max Zoom Scale'
  ];
  var effects = layer.property('ADBE Effect Parade');
  if (!effects) return;
  for (var index = order.length - 1; index >= 0; index--) {
    try {
      var effect = effects.property(order[index]);
      if (effect && typeof effect.moveTo === 'function') effect.moveTo(1);
    } catch (moveError) {
      /* effect reorder fallback */
    }
  }
}

function opengeoVectorCollectFeatureLayers(comp) {
  var prefix = 'opengeo:feature:';
  var groups = {};
  for (var index = 1; index <= comp.numLayers; index++) {
    var layer = comp.layer(index);
    var comment = String(layer && layer.comment || '');
    if (comment.indexOf(prefix) !== 0) continue;
    var rest = comment.substring(prefix.length);
    var separator = rest.indexOf(':');
    if (separator < 1) continue;
    var id = rest.substring(0, separator);
    var role = rest.substring(separator + 1);
    if (!groups[id]) groups[id] = { id: id, controller: null, shapes: [], labels: [] };
    if (role === 'controller') groups[id].controller = layer;
    else if (role.indexOf('shape:') === 0) groups[id].shapes.push(layer);
    else if (role.indexOf('label:') === 0) groups[id].labels.push(layer);
  }
  return groups;
}

function opengeoVectorFeatureNeedsControlNormalization(group) {
  if (!group || !group.shapes.length) return false;
  try {
    var controllerEffects = group.controller && group.controller.property('ADBE Effect Parade');
    if (controllerEffects && controllerEffects.numProperties > 0) return true;
  } catch (controllerError) {
    /* controller effect detection fallback */
  }
  for (var shapeIndex = 0; shapeIndex < group.shapes.length; shapeIndex++) {
    var shape = group.shapes[shapeIndex];
    if (!opengeoVectorFindEffect(shape, 'Visible')) return true;
    var names = ['Fill Color', 'Fill Opacity', 'Stroke Color', 'Stroke Width'];
    for (var nameIndex = 0; nameIndex < names.length; nameIndex++) {
      try {
        var effect = opengeoVectorFindEffect(shape, names[nameIndex]);
        var expression = effect && effect.property(1) ? String(effect.property(1).expression || '') : '';
        if (expression.indexOf('thisComp.layer') !== -1) return true;
      } catch (expressionError) {
        /* expression detection fallback */
      }
    }
  }
  return false;
}

function opengeoNormalizeVectorFeatureControls(compId) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var groups = opengeoVectorCollectFeatureLayers(comp);
  var pending = [];
  var key;
  for (key in groups) {
    if (groups.hasOwnProperty(key) && opengeoVectorFeatureNeedsControlNormalization(groups[key])) pending.push(groups[key]);
  }
  if (!pending.length) {
    if (typeof opengeoOrganizeCompStack === 'function') opengeoOrganizeCompStack(comp);
    return JSON.stringify({ normalized: 0, controlsVersion: 2 });
  }

  return withUndoGroup('OpenGeo: Consolidate Vector Controls', function() {
    var normalized = 0;
    for (var groupIndex = 0; groupIndex < pending.length; groupIndex++) {
      var group = pending[groupIndex];
      var controller = group.controller;
      if (controller) {
        try { controller.threeDLayer = true; } catch (ctrl3dErr) { /* controller 3d setting fallback */ }
      }
      var firstShape = group.shapes[0];
      var visible = Number(opengeoVectorReadEffectValue(controller, 'Visible', opengeoVectorReadEffectValue(firstShape, 'Visible', 1))) === 0 ? 0 : 1;
      var anchorLatitude = Number(opengeoVectorReadEffectValue(controller, 'Anchor Latitude', opengeoVectorReadEffectValue(firstShape, 'Anchor Latitude', 0))) || 0;
      var anchorLongitude = Number(opengeoVectorReadEffectValue(controller, 'Anchor Longitude', opengeoVectorReadEffectValue(firstShape, 'Anchor Longitude', 0))) || 0;
      var strokeColor = opengeoVectorReadEffectValue(controller, 'Stroke Color', opengeoVectorReadEffectValue(firstShape, 'Stroke Color', [1.0, 1.0, 1.0, 1.0]));
      var rawStrokeWidth = Number(opengeoVectorReadEffectValue(controller, 'Stroke Width', opengeoVectorReadEffectValue(firstShape, 'Stroke Width', 3)));
      var strokeWidth = (isNaN(rawStrokeWidth) || rawStrokeWidth < 0) ? 3 : rawStrokeWidth;
      var fillColor = opengeoVectorReadEffectValue(controller, 'Fill Color', opengeoVectorReadEffectValue(firstShape, 'Fill Color', [16 / 255, 185 / 255, 129 / 255, 1.0]));
      var rawFillOpacity = Number(opengeoVectorReadEffectValue(controller, 'Fill Opacity', opengeoVectorReadEffectValue(firstShape, 'Fill Opacity', 75)));
      var fillOpacity = (isNaN(rawFillOpacity) || rawFillOpacity < 0) ? 75 : rawFillOpacity;

      for (var shapeIndex = 0; shapeIndex < group.shapes.length; shapeIndex++) {
        var shape = group.shapes[shapeIndex];
        try { shape.threeDLayer = true; } catch (s3dErr) { /* shape 3d setting fallback */ }
        opengeoVectorEnsureShapeControl(shape, 'Visible', 'checkbox', visible);
        opengeoVectorEnsureShapeControl(shape, 'Position Offset', 'point', [0, 0]);
        opengeoVectorEnsureShapeControl(shape, 'Altitude (Z Offset)', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Scale Multiplier %', 'slider', 100);
        opengeoVectorEnsureShapeControl(shape, 'Rotation Offset', 'angle', 0);
        opengeoVectorEnsureShapeControl(shape, 'Anchor Latitude', 'slider', anchorLatitude);
        opengeoVectorEnsureShapeControl(shape, 'Anchor Longitude', 'slider', anchorLongitude);
        opengeoVectorEnsureShapeControl(shape, 'Show Fill', 'checkbox', fillOpacity > 0 ? 1 : 0);
        opengeoVectorEnsureShapeControl(shape, 'Fill Color', 'color', fillColor);
        opengeoVectorEnsureShapeControl(shape, 'Fill Opacity', 'slider', fillOpacity);
        opengeoVectorEnsureShapeControl(shape, 'Show Stroke', 'checkbox', 1);
        opengeoVectorEnsureShapeControl(shape, 'Stroke Color', 'color', strokeColor);
        opengeoVectorEnsureShapeControl(shape, 'Stroke Width', 'slider', strokeWidth);
        opengeoVectorEnsureShapeControl(shape, 'Stroke Scale %', 'slider', 100);
        opengeoVectorEnsureShapeControl(shape, 'Stroke Align', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Stroke Opacity', 'slider', 100);
        opengeoVectorEnsureShapeControl(shape, 'Scale Stroke with Zoom', 'checkbox', 0);
        opengeoVectorEnsureShapeControl(shape, 'Trim Start', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Trim End', 'slider', 100);
        opengeoVectorEnsureShapeControl(shape, 'Trim Offset', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Show Label', 'checkbox', 1);
        opengeoVectorEnsureShapeControl(shape, 'Auto-Orient Label to Camera', 'checkbox', 1);
        opengeoVectorEnsureShapeControl(shape, 'Stand Upright 90', 'checkbox', 0);
        opengeoVectorEnsureShapeControl(shape, 'Label Size', 'slider', 100);
        opengeoVectorEnsureShapeControl(shape, 'Label Offset X', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Label Offset Y', 'slider', 0);
        opengeoVectorEnsureShapeControl(shape, 'Scale with Zoom', 'checkbox', 0);
        opengeoVectorEnsureShapeControl(shape, 'Reference Zoom', 'slider', 6);
        opengeoVectorEnsureShapeControl(shape, 'Min Zoom Scale', 'slider', 25);
        opengeoVectorEnsureShapeControl(shape, 'Max Zoom Scale', 'slider', 400);
        try { opengeoTransformProp(shape, 'ADBE Opacity', 'Opacity').expression = 'try { effect("Visible")(1).value == 1 ? 100 : 0; } catch(e) { value; }'; } catch (opacityError) { /* opacity expression fallback */ }
        shape.enabled = true;
        opengeoVectorOrderShapeControls(shape);
      }

      var safeShapeName = opengeoVectorEscapeExpressionString(firstShape.name);
      var mapCtrlLayer = findLayerByComment(comp, 'opengeo:controller');
      var normMapPreamble = opengeoVectorBuildSafeMapPreamble(opengeoVectorEscapeExpressionString(mapCtrlLayer ? mapCtrlLayer.name : 'Map'));
      for (var labelIndex = 0; labelIndex < group.labels.length; labelIndex++) {
        try {
          var lblLayer = group.labels[labelIndex];
          lblLayer.threeDLayer = true;
          var boundShapeName = safeShapeName;
          var lblOp = opengeoTransformProp(group.labels[labelIndex], 'ADBE Opacity', 'Opacity');
          var curOpExpr = lblOp && lblOp.expression ? String(lblOp.expression) : '';
          var boundMatch = curOpExpr.match(/thisComp\.layer\("([^"]+)"\)/);
          if (boundMatch && boundMatch[1]) {
            boundShapeName = boundMatch[1];
          }
          if (lblOp && curOpExpr.indexOf('Show Label') === -1) {
            opengeoTransformProp(group.labels[labelIndex], 'ADBE Opacity', 'Opacity').expression =
              'var shp = null;\n' +
              'try { shp = thisComp.layer("' + boundShapeName + '"); } catch(e) {}\n' +
              'if (!shp) { value; } else {\n' +
              '  var hasVis = false, vis = true, showLbl = true;\n' +
              '  try { var _v = shp.effect("Visible")(1); vis = ((_v && _v.value !== undefined) ? _v.value : _v) == 1; hasVis = true; } catch(eV) {}\n' +
              '  try { var _sl = shp.effect("Show Label")(1); showLbl = ((_sl && _sl.value !== undefined) ? _sl.value : _sl) == 1; } catch(eSL) {}\n' +
              '  hasVis ? ((vis && showLbl) ? 100 : 0) : value;\n' +
              '}';
          }
          // Upgrade Anchor Point, Orientation, X Rotation, and Position to bottom-anchored 3D + Stand Upright 90
          var lblAnchor = opengeoTransformProp(lblLayer, 'ADBE Anchor Point', 'Anchor Point');
          var curAnchorExpr = lblAnchor && lblAnchor.expression ? String(lblAnchor.expression) : '';
          if (lblAnchor && (!curAnchorExpr || curAnchorExpr.indexOf('Stand Upright 90') === -1)) {
            lblAnchor.expression = opengeoVectorBuildLabelAnchorExpr(boundShapeName, normMapPreamble);
          }
          var lblOri = opengeoTransformProp(lblLayer, 'ADBE Orientation', 'Orientation');
          var lblRotX = opengeoTransformProp(lblLayer, 'ADBE Rotate X', 'X Rotation');
          var curOriExpr = lblOri && lblOri.expression ? String(lblOri.expression) : '';
          var curRotXExpr = lblRotX && lblRotX.expression ? String(lblRotX.expression) : '';
          if (lblOri && (!curOriExpr || curOriExpr.indexOf('Stand Upright 90') === -1 || curOriExpr.indexOf('toWorldVec') === -1)) {
            lblOri.expression = opengeoVectorBuildLabelOrientationExpr(boundShapeName, normMapPreamble);
          }
          if (lblRotX && (!curRotXExpr || curRotXExpr.indexOf('Stand Upright 90') === -1 || curRotXExpr.indexOf('toWorldVec') === -1 || curRotXExpr.indexOf('-90;') !== -1 || curRotXExpr.indexOf('-Math.max') !== -1)) {
            lblRotX.expression = opengeoVectorBuildLabelRotXExpr(boundShapeName, normMapPreamble);
          }
          var lblPos = opengeoTransformProp(lblLayer, 'ADBE Position', 'Position');
          var curPosExpr = lblPos && lblPos.expression ? String(lblPos.expression) : '';
          if (lblPos && curPosExpr && curPosExpr.indexOf('zClear') === -1) {
            // Safely inject anti-sink suffix without truncating enclosing try/catch/else blocks
            var isNonControllerExpr = curPosExpr.indexOf('catch(posErr)') !== -1;
            var basePosIdx = curPosExpr.indexOf('var basePos = ');
            if (basePosIdx !== -1 && !isNonControllerExpr) {
              var endLineIdx = curPosExpr.indexOf('\n', basePosIdx);
              if (endLineIdx !== -1) {
                var headWithBase = curPosExpr.substring(0, endLineIdx + 1);
                lblPos.expression =
                  headWithBase +
                  'var autoOrient = 1, standUp = 0;\n' +
                  'try { var aoShp = thisComp.layer("' + boundShapeName + '"); if (aoShp) { autoOrient = aoShp.effect("Auto-Orient Label to Camera")(1).value == 1 ? 1 : 0; standUp = aoShp.effect("Stand Upright 90")(1).value == 1 ? 1 : 0; } } catch(eAO) {}\n' +
                  opengeoVectorBuildAntiSinkPositionSuffix('');
              }
            } else if (basePosIdx !== -1 && isNonControllerExpr) {
              var catchIdx = curPosExpr.indexOf('  } catch(posErr)');
              var baseEndIdx = curPosExpr.indexOf('\n', basePosIdx);
              if (catchIdx !== -1 && baseEndIdx !== -1 && baseEndIdx < catchIdx) {
                lblPos.expression =
                  curPosExpr.substring(0, baseEndIdx + 1) +
                  '    var autoOrient = 1, standUp = 0;\n' +
                  '    try { var aoShp = thisComp.layer("' + boundShapeName + '"); if (aoShp) { autoOrient = aoShp.effect("Auto-Orient Label to Camera")(1).value == 1 ? 1 : 0; standUp = aoShp.effect("Stand Upright 90")(1).value == 1 ? 1 : 0; } } catch(eAO) {}\n' +
                  opengeoVectorBuildAntiSinkPositionSuffix('') + '\n' +
                  curPosExpr.substring(catchIdx);
              }
            } else if (!isNonControllerExpr) {
              var trimmedPos = curPosExpr.replace(/\s+$/, '');
              var lastBracketIdx = trimmedPos.lastIndexOf('\n[');
              if (lastBracketIdx !== -1) {
                var headPos = trimmedPos.substring(0, lastBracketIdx + 1);
                var tailPos = trimmedPos.substring(lastBracketIdx + 1);
                lblPos.expression =
                  headPos +
                  'var basePos = ' + tailPos + '\n' +
                  'var autoOrient = 1, standUp = 0;\n' +
                  'try { var aoShp = thisComp.layer("' + boundShapeName + '"); if (aoShp) { autoOrient = aoShp.effect("Auto-Orient Label to Camera")(1).value == 1 ? 1 : 0; standUp = aoShp.effect("Stand Upright 90")(1).value == 1 ? 1 : 0; } } catch(eAO) {}\n' +
                  opengeoVectorBuildAntiSinkPositionSuffix(normMapPreamble);
              }
            }
          }
          lblLayer.enabled = true;
        } catch (labelError) {
          /* label opacity expression fallback */
        }
      }

      try {
        var controllerEffects = controller && controller.property('ADBE Effect Parade');
        if (controllerEffects) {
          for (var effectIndex = controllerEffects.numProperties; effectIndex >= 1; effectIndex--) controllerEffects.property(effectIndex).remove();
        }
      } catch (removeControlsError) {
        /* controller effect cleanup fallback */
      }
      normalized++;
    }
    if (typeof opengeoOrganizeCompStack === 'function') opengeoOrganizeCompStack(comp);
    return JSON.stringify({ normalized: normalized, controlsVersion: 2 });
  });
}

function opengeoFeatureList(compId) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var prefix = 'opengeo:feature:';
  var features = {};
  var pinChildCounts = {};
  for (var index = 1; index <= comp.numLayers; index++) {
    var layer = comp.layer(index);
    var comment = layer && layer.comment ? String(layer.comment) : '';
    if (comment.indexOf('opengeo:pin:') === 0 && comment.indexOf(';id=') !== -1) {
      var pinId = comment.substring(comment.indexOf(';id=') + 4).split(';')[0].split(':')[0];
      if (pinId) {
        if (!features[pinId]) features[pinId] = { id: pinId, name: layer.name || pinId, visible: layer.enabled === true, controllerId: layer.index, layerCount: 0, shapeVisibilityFound: true, legacyControllerVisible: null };
        features[pinId].layerCount++;
        features[pinId].controllerId = layer.index;
        features[pinId].visible = layer.enabled === true;
        try {
          var pFxL = layer.property('ADBE Effect Parade');
          if (pFxL) {
            if (pFxL.property('Follow Theme Palette') && pFxL.property('Follow Theme Palette').property(1)) {
              features[pinId].followTheme = pFxL.property('Follow Theme Palette').property(1).value == 1;
            }
            if (pFxL.property('Marker Color') && pFxL.property('Marker Color').property(1) && typeof opengeoThemeRgbToHex === 'function') {
              features[pinId].livePinColor = opengeoThemeRgbToHex(pFxL.property('Marker Color').property(1).value, null);
            }
          }
        } catch (pinMetaReadErr) {}
      }
      continue;
    }
    if (comment.indexOf('opengeo:pin_child:') === 0) {
      var childPinId = comment.substring('opengeo:pin_child:'.length).split(':')[0];
      if (childPinId) pinChildCounts[childPinId] = (pinChildCounts[childPinId] || 0) + 1;
      continue;
    }
    if (comment.indexOf(prefix) !== 0) continue;
    var rest = comment.substring(prefix.length);
    var separator = rest.indexOf(':');
    if (separator < 1) continue;
    var id = rest.substring(0, separator);
    if (!features[id]) features[id] = { id: id, name: id, visible: true, controllerId: null, layerCount: 0, shapeVisibilityFound: false, legacyControllerVisible: null };
    features[id].layerCount++;
    var role = rest.substring(separator + 1);
    var extractor = opengeoVectorFindListExtractor(id);
    if (role === 'controller') {
      features[id].name = String(layer.name || id).replace(/^OG [\u2022\-] /, '').replace(/ [\u2022\-] CTRL$/, '');
      features[id].controllerId = layer.index;
      try { features[id].legacyControllerVisible = layer.property('ADBE Effect Parade').property('Visible').property(1).value === 1; } catch (visibilityError) { /* legacy controller lookup fallback */ }
      if (extractor && typeof extractor.onController === 'function') {
        try { extractor.onController(features[id], layer, id); } catch (extCtrlErr) {}
      }
    } else if (role.indexOf('shape:') === 0) {
      try {
        var shapeFxL = layer.property('ADBE Effect Parade');
        var shapeVisible = shapeFxL.property('Visible').property(1).value === 1;
        features[id].visible = features[id].shapeVisibilityFound ? features[id].visible && shapeVisible : shapeVisible;
        features[id].shapeVisibilityFound = true;
        if (shapeFxL && !features[id].liveStyle) {
          var readArr = function(nm) { try { var ef = shapeFxL.property(nm); return ef && ef.property(1) ? ef.property(1).value : null; } catch (eR) { return null; } };
          var ftVal = readArr('Follow Theme Palette');
          if (ftVal !== null) features[id].followTheme = Number(ftVal) === 1;
          var fcVal = readArr('Fill Color');
          var scVal = readArr('Stroke Color');
          var foVal = readArr('Fill Opacity');
          var swVal = readArr('Stroke Width');
          features[id].liveStyle = {
            fillColor: (Object.prototype.toString.call(fcVal) === '[object Array]' && fcVal.length >= 3) ? [fcVal[0], fcVal[1], fcVal[2], 1] : null,
            strokeColor: (Object.prototype.toString.call(scVal) === '[object Array]' && scVal.length >= 3) ? [scVal[0], scVal[1], scVal[2], 1] : null,
            fillOpacity: foVal !== null && isFinite(Number(foVal)) ? Number(foVal) : null,
            strokeWidth: swVal !== null && isFinite(Number(swVal)) ? Number(swVal) : null
          };
        }
      } catch (shapeVisibilityError) { features[id].visible = features[id].visible && layer.enabled === true; }
      if (extractor && typeof extractor.onShape === 'function') {
        try { extractor.onShape(features[id], layer, id); } catch (extShpErr) {}
      }
    } else if (extractor && typeof extractor.onRole === 'function') {
      try { extractor.onRole(features[id], layer, id, role); } catch (extRoleErr) {}
    }
  }
  var result = [];
  for (var key in features) if (features.hasOwnProperty(key)) {
    if (pinChildCounts[key]) features[key].layerCount += pinChildCounts[key];
    if (!features[key].shapeVisibilityFound && features[key].legacyControllerVisible !== null) features[key].visible = features[key].legacyControllerVisible;
    var finExt = opengeoVectorFindListExtractor(key);
    if (finExt && typeof finExt.onFinalize === 'function') {
      try { finExt.onFinalize(features[key], key); } catch (extFinErr) {}
    }
    delete features[key].shapeVisibilityFound;
    delete features[key].legacyControllerVisible;
    result.push(features[key]);
  }
  return JSON.stringify({ features: result });
}

function opengeoSetPropValueSafe(prop, comp, val) {
  if (!prop) return;
  if (prop.numKeys > 0 && comp) prop.setValueAtTime(comp.time, val);
  else prop.setValue(val);
}

function opengeoFeatureSetVisibility(compId, featureId, visible) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  var changed = 0;
  return withUndoGroup('OpenGeo: Feature Visibility', function() {
    for (var index = 1; index <= comp.numLayers; index++) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (opengeoVectorCommentMatchesPinId(cmt, cleanId)) {
        layer.enabled = visible === true;
        try {
          var pinFx = layer.property('ADBE Effect Parade');
          if (pinFx && pinFx.property('Show Pin')) opengeoSetPropValueSafe(pinFx.property('Show Pin').property(1), comp, visible ? 1 : 0);
        } catch (pinVisErr) {}
        changed++;
        continue;
      }
      if (cmt.indexOf(prefix) !== 0) continue;
      var role = cmt.substring(prefix.length);
      if (role === 'controller') {
        try { opengeoSetPropValueSafe(layer.property('ADBE Effect Parade').property('Visible').property(1), comp, visible ? 1 : 0); } catch (visibilityError) { /* legacy visibility fallback */ }
        layer.enabled = true;
      } else if (role.indexOf('shape:') === 0) {
        try { opengeoSetPropValueSafe(layer.property('ADBE Effect Parade').property('Visible').property(1), comp, visible ? 1 : 0); } catch (shapeVisibilityError) { /* shape visibility fallback */ }
        layer.enabled = true;
      } else layer.enabled = visible === true;
      changed++;
    }
    return JSON.stringify({ featureId: cleanId, visible: visible === true, changed: changed });
  });
}

function opengeoFeatureUpdateStyle(compId, featureId, style) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var s = style || {};
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  var updated = 0;
  return withUndoGroup('OpenGeo: Update Feature Style', function() {
    for (var index = 1; index <= comp.numLayers; index++) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (cmt.indexOf(prefix) !== 0) continue;
      var role = cmt.substring(prefix.length);
      if (role.indexOf('shape:') === 0) {
        var shapeKey = role.substring('shape:'.length);
        var ls = (s.perLayer && s.perLayer[shapeKey] && typeof s.perLayer[shapeKey] === 'object') ? s.perLayer[shapeKey] : s;
        var fx = layer.property('ADBE Effect Parade');
        if (fx) {
          var fc = ((Object.prototype.toString.call(ls.fillColor) === '[object Array]')) ? ls.fillColor : ((Object.prototype.toString.call(s.fillColor) === '[object Array]') ? s.fillColor : null);
          var fo = ls.fillOpacity !== undefined ? ls.fillOpacity : s.fillOpacity;
          var sc = ((Object.prototype.toString.call(ls.strokeColor) === '[object Array]')) ? ls.strokeColor : ((Object.prototype.toString.call(s.strokeColor) === '[object Array]') ? s.strokeColor : null);
          var sw = ls.strokeWidth !== undefined ? ls.strokeWidth : s.strokeWidth;
          var sAlign = ls.strokeAlign !== undefined ? ls.strokeAlign : s.strokeAlign;
          var sJoin = ls.strokeJoin !== undefined ? ls.strokeJoin : s.strokeJoin;
          var sCap = ls.strokeCap !== undefined ? ls.strokeCap : s.strokeCap;
          var sLine = ls.lineStyle !== undefined ? ls.lineStyle : s.lineStyle;
          var sswz = ls.scaleStrokeWithZoom !== undefined ? ls.scaleStrokeWithZoom : s.scaleStrokeWithZoom;
          var sl = ls.showLabel !== undefined ? ls.showLabel : s.showLabel;
          var su = ls.standUpright !== undefined ? ls.standUpright : s.standUpright;
          var alt = ls.altitude !== undefined ? ls.altitude : s.altitude;
          var setFx = function(nm, val) { try { if (fx.property(nm) && fx.property(nm).property(1)) opengeoSetPropValueSafe(fx.property(nm).property(1), comp, val); } catch (eF) {} };
          if (s.followTheme !== undefined) {
            try { opengeoVectorEnsureShapeControl(layer, 'Follow Theme Palette', 'checkbox', s.followTheme === true ? 1 : 0, true); } catch (eFt) {}
          }
          if (fc) setFx('Fill Color', fc);
          if (fo !== undefined) { setFx('Fill Opacity', Number(fo)); setFx('Show Fill', Number(fo) > 0 ? 1 : 0); }
          if (sc) setFx('Stroke Color', sc);
          if (sw !== undefined) setFx('Stroke Width', Math.max(0, Number(sw)));
          try { opengeoVectorEnsureShapeControl(layer, 'Stroke Scale %', 'slider', 100, false); } catch (eSsc) {}
          var sEng = ($._opengeo && $._opengeo.vector && $._opengeo.vector.styleEngine) ? $._opengeo.vector.styleEngine : null;
          var alignCode = sEng && typeof sEng.resolveStrokeAlignCode === 'function' ? sEng.resolveStrokeAlignCode(sAlign) : 0;
          try { opengeoVectorEnsureShapeControl(layer, 'Stroke Align', 'slider', alignCode, sAlign !== undefined); } catch (eSAl) {}
          if (sswz !== undefined) { try { opengeoVectorEnsureShapeControl(layer, 'Scale Stroke with Zoom', 'checkbox', sswz ? 1 : 0, true); } catch (eSswz) {} }
          if (sl !== undefined) setFx('Show Label', sl ? 1 : 0);
          if (su !== undefined) { try { opengeoVectorEnsureShapeControl(layer, 'Stand Upright 90', 'checkbox', su ? 1 : 0, true); } catch (eSu) {} }
          if (alt !== undefined) setFx('Altitude (Z Offset)', Number(alt) || 0);
          if (sEng && typeof sEng.healLayerStrokes === 'function') {
            sEng.healLayerStrokes(layer, {
              strokeWidth: sw !== undefined ? Math.max(0, Number(sw)) : undefined,
              strokeAlign: sAlign,
              strokeJoin: sJoin,
              strokeCap: sCap,
              lineStyle: sLine
            });
          }
          if (s.animateReveal === true) {
            try {
              var ts = fx.property('Trim Start'), te = fx.property('Trim End');
              if (ts && te && ts.property(1) && te.property(1)) {
                var dur = Math.max(0.2, Math.min(30, Number(s.revealDuration) || 2)), tStart = comp.time;
                ts.property(1).setValueAtTime(tStart, 0); te.property(1).setValueAtTime(tStart, 0); te.property(1).setValueAtTime(tStart + dur, 100);
              }
            } catch (eRev) {}
          }
          if (s.perGroup && (Object.prototype.toString.call(s.perGroup[shapeKey]) === '[object Array]') && $._opengeo && $._opengeo.vector && $._opengeo.vector.styleEngine && typeof $._opengeo.vector.styleEngine.patchPerGroupStyles === 'function') {
            $._opengeo.vector.styleEngine.patchPerGroupStyles(layer, comp, s.perGroup[shapeKey]);
          }
          updated++;
        }
      } else if (role.indexOf('label:') === 0) {
        if (s.showLabel !== undefined) layer.enabled = !!s.showLabel;
        if (typeof opengeoLabelPatchTextColorsInPlace === 'function') {
          opengeoLabelPatchTextColorsInPlace(layer, comp, s.labelColor || s.plateText, s.plateBg, s.accentColor || s.fillColor, s.borderColor || s.accentColor || s.fillColor);
        } else if ((Object.prototype.toString.call(s.labelColor) === '[object Array]') && s.labelColor.length >= 3) {
          try {
            var vTxtSrc = opengeoProp(opengeoProp(layer, 'ADBE Text Properties', 'Text'), 'ADBE Text Document', 'Source Text') || layer.property('Source Text');
            if (vTxtSrc) {
              var vTd = vTxtSrc.value;
              vTd.fillColor = [Number(s.labelColor[0]) || 0, Number(s.labelColor[1]) || 0, Number(s.labelColor[2]) || 0];
              opengeoSetPropValueSafe(vTxtSrc, comp, vTd);
            }
          } catch (eLblCol) {}
        }
        updated++;
      } else if (role.indexOf('label_bg:') === 0) {
        if (s.showLabel !== undefined) layer.enabled = !!s.showLabel;
        if (typeof opengeoLabelPatchPlateColorsInPlace === 'function') {
          opengeoLabelPatchPlateColorsInPlace(layer, comp, s.plateBg, s.accentColor || s.fillColor, s.borderColor || s.accentColor || s.fillColor);
        }
        updated++;
      }
    }
    return JSON.stringify({ featureId: cleanId, updated: updated });
  });
}

function opengeoFeatureSetColorLock(compId, featureId, locked) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  var followVal = locked === true ? 0 : 1;
  var changed = 0;
  return withUndoGroup('OpenGeo: Toggle Layer Theme Link', function() {
    for (var i = 1; i <= comp.numLayers; i++) {
      var lyr = comp.layer(i);
      if (!lyr) continue;
      var cmt = String(lyr.comment || '');
      var matchesPin = typeof opengeoVectorCommentMatchesPinId === 'function' && opengeoVectorCommentMatchesPinId(cmt, cleanId);
      var matchesFeat = cmt.indexOf(prefix) === 0;
      if (!matchesPin && !matchesFeat) continue;
      try {
        var fx = lyr.property('ADBE Effect Parade');
        if (fx && fx.property('Follow Theme Palette') && fx.property('Follow Theme Palette').property(1)) {
          opengeoSetPropValueSafe(fx.property('Follow Theme Palette').property(1), comp, followVal);
          changed++;
        } else if (matchesFeat && cmt.substring(prefix.length).indexOf('shape:') === 0) {
          opengeoVectorEnsureShapeControl(lyr, 'Follow Theme Palette', 'checkbox', followVal, true);
          changed++;
        }
      } catch (eLock) {}
    }
    return JSON.stringify({ featureId: cleanId, colorLocked: locked === true, followTheme: followVal === 1, changed: changed });
  });
}

function opengeoFeatureDelete(compId, featureId) {
  var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
  if (!comp) return 'error: target composition was not found.';
  var cleanId = opengeoVectorNormalizeFeatureId(featureId);
  if (!cleanId) return 'error: invalid featureId.';
  var prefix = opengeoVectorFeaturePrefix(cleanId);
  return withUndoGroup('OpenGeo: Delete Feature', function() {
    var removed = 0;
    for (var index = comp.numLayers; index >= 1; index--) {
      var layer = comp.layer(index);
      if (!layer) continue;
      var cmt = String(layer.comment || '');
      if (cmt.indexOf(prefix) === 0 || opengeoVectorCommentMatchesPinId(cmt, cleanId)) {
        layer.remove();
        removed++;
      }
    }
    return JSON.stringify({ featureId: cleanId, removed: removed });
  });
}

