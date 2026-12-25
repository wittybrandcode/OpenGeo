// ==========================================
// OpenGeo ExtendScript Host: Helpers & Utilities
// ==========================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

// Core Mercator & Tile Constants (Encapsulated on $._opengeo namespace)
$._opengeo.MAP_SIZE = 262144;         // Core Mercator World Size at Zoom 0
$._opengeo.TILE_REF_SIZE = 256;       // Reference tile size for scale calculation
$._opengeo.MAX_ZOOM = 23;             // Maximum allowed zoom level
$._opengeo.DEBUG = $._opengeo.DEBUG === true;

// Global aliases for backward-compatibility across host includes (single combined declaration)
var MAP_SIZE = $._opengeo.MAP_SIZE,
    TILE_REF_SIZE = $._opengeo.TILE_REF_SIZE,
    MAX_ZOOM = $._opengeo.MAX_ZOOM;

function hLog(msg) {
  if (!($._opengeo && $._opengeo.DEBUG === true)) return;
  try { $.writeln('[OpenGeo] ' + msg); } catch (e) { /* ExtendScript logging fallback */ }
}

function hError(msg) {
  try { $.writeln('[OpenGeo ERROR] ' + msg); } catch (e) { /* ExtendScript error logging fallback */ }
}

// Centralized mutation boundary: every host write that uses this helper closes
// its undo group exactly once, including early returns and thrown errors.
function withUndoGroup(name, operation) {
  var started = false;
  try {
    app.beginUndoGroup(name);
    started = true;
    return operation();
  } finally {
    if (started) app.endUndoGroup();
  }
}

function opengeoCollectCacheRootCandidates() {
  var candidates = [];
  var envLocal = '';
  var envHome = '';
  var envXdg = '';
  try {
    if (typeof $ !== 'undefined' && typeof $.getenv === 'function') {
      envLocal = String($.getenv('LOCALAPPDATA') || '');
      envHome = String($.getenv('HOME') || '');
      envXdg = String($.getenv('XDG_CACHE_HOME') || '');
    }
  } catch (_envErr) {}
  if (envLocal) {
    candidates.push(new Folder(envLocal + '/OpenGeo/Cache'));
  }
  if (envHome) {
    candidates.push(new Folder(envHome + '/Library/Caches/OpenGeo'));
    candidates.push(new Folder(envHome + '/.cache/OpenGeo'));
  }
  if (envXdg) {
    candidates.push(new Folder(envXdg + '/OpenGeo'));
  }
  if (typeof Folder !== 'undefined' && Folder.userData) {
    var ud = String(Folder.userData.fsName || '').replace(/\\/g, '/');
    if (/\/appdata\/roaming$/i.test(ud)) {
      candidates.push(new Folder(ud.replace(/\/roaming$/i, '/Local') + '/OpenGeo/Cache'));
    }
  }
  if (typeof Folder !== 'undefined' && Folder.temp) {
    candidates.push(new Folder(Folder.temp.fsName + '/OpenGeo/Cache'));
  }
  return candidates;
}

// Payload files crossing CEP -> ExtendScript must originate from an OpenGeo
// managed temporary directory. This prevents a forged bridge request from
// turning the host into an arbitrary local-file JSON reader.
function opengeoIsManagedPayloadFile(file) {
  try {
    if (!file || file.alias === true) return false;
    var filePath = String(file.fsName || '').replace(/\\/g, '/').toLowerCase();
    if (!filePath || filePath.indexOf('/../') !== -1 || filePath.indexOf('../') === 0 || /\/\.\.$/.test(filePath)) return false;
    var candidates = [];
    var cacheRoots = opengeoCollectCacheRootCandidates();
    for (var c = 0; c < cacheRoots.length; c++) {
      candidates.push(new Folder(cacheRoots[c].fsName + '/temp'));
    }
    if (typeof Folder !== 'undefined' && Folder.userData) {
      candidates.push(new Folder(Folder.userData.fsName + '/OpenGeo/temp'));
    }
    if (typeof Folder !== 'undefined' && Folder.temp) {
      candidates.push(new Folder(Folder.temp.fsName + '/OpenGeo/temp'));
    }
    for (var i = 0; i < candidates.length; i++) {
      var rootPath = String(candidates[i].fsName || '').replace(/\\/g, '/').toLowerCase();
      if (!rootPath) continue;
      if (rootPath.charAt(rootPath.length - 1) !== '/') rootPath += '/';
      if (filePath.indexOf(rootPath) === 0) return true;
    }
    return false;
  } catch (error) {
    return false;
  }
}

function opengeoIsAllowedTileFile(file) {
  try {
    if (!file || file.alias === true) return false;
    var filePath = String(file.fsName || '').replace(/\\/g, '/').toLowerCase();
    if (!filePath || filePath.indexOf('/../') !== -1 || filePath.indexOf('../') === 0 || /\/\.\.$/.test(filePath)) return false;
    if (!/\.(png|jpe?g|webp|tiff?)$/i.test(filePath)) return false;
    if (opengeoIsManagedPayloadFile(file)) return true;
    var candidates = opengeoCollectCacheRootCandidates();
    if (typeof Folder !== 'undefined' && Folder.userData) {
      candidates.push(new Folder(Folder.userData.fsName + '/OpenGeo_TileCache'));
      candidates.push(new Folder(Folder.userData.fsName + '/OpenGeo'));
    }
    if (typeof Folder !== 'undefined' && Folder.temp) {
      candidates.push(new Folder(Folder.temp.fsName + '/OpenGeo_TileCache'));
      candidates.push(new Folder(Folder.temp.fsName + '/OpenGeo'));
    }
    var projPath = typeof getProjectPath === 'function' ? getProjectPath() : null;
    if (projPath) {
      candidates.push({ fsName: projPath + '/OpenGeo_Assets' });
    }
    candidates.push({ fsName: '/tmp/OpenGeo_TileCache' });
    candidates.push({ fsName: '/private/tmp/OpenGeo_TileCache' });
    candidates.push({ fsName: '/tmp/OpenGeo/Cache' });
    candidates.push({ fsName: '/private/tmp/OpenGeo/Cache' });
    for (var i = 0; i < candidates.length; i++) {
      var rootPath = String(candidates[i].fsName || '').replace(/\\/g, '/').toLowerCase();
      if (!rootPath) continue;
      if (rootPath.charAt(rootPath.length - 1) !== '/') rootPath += '/';
      if (filePath.indexOf(rootPath) === 0) return true;
    }
    return false;
  } catch (error) {
    return false;
  }
}

function opengeoIsArray(v) {
  return !!(v && typeof v === 'object' && typeof v.length === 'number' && Object.prototype.toString.call(v) === '[object Array]');
}

function opengeoResolveOuterComp(compId) {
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

function opengeoSafeSetPropValue(prop, comp, val) {
  if (!prop) return false;
  try {
    if (prop.numKeys && prop.numKeys > 0 && typeof prop.setValueAtTime === 'function') {
      prop.setValueAtTime(comp ? comp.time : 0, val);
    } else {
      prop.setValue(val);
    }
    return true;
  } catch (eSet) {
    return false;
  }
}

function opengeoProp(owner, matchName, fallbackName) {
  if (!owner) return null;
  var prop = null;
  try {
    if (matchName) prop = owner.property(matchName);
  } catch (e1) {
    prop = null;
  }
  if (!prop && fallbackName) {
    try { prop = owner.property(fallbackName); } catch (e2) { prop = null; }
  }
  return prop;
}

function opengeoTransformProp(layer, matchName, fallbackName) {
  if (!layer) return null;
  var xform = opengeoProp(layer, 'ADBE Transform Group', 'Transform');
  if (xform && typeof xform.property === 'function') {
    var inner = opengeoProp(xform, matchName, fallbackName);
    if (inner) return inner;
  }
  return opengeoProp(layer, matchName, fallbackName);
}

function opengeoIsValidObject(obj) {
  if (!obj) return false;
  try {
    var test = obj.name;
    return true;
  } catch (e) {
    return false;
  }
}

// A padded MegaTile contains a one-pixel duplicated border around its actual
// cartographic content. Keep the world-space scale tied to that content, not
// to the padded footage dimensions: otherwise every road and coastline is
// enlarged to hide a seam.
function opengeoResolveTileGeometry(tile, footageItem, worldTileSize) {
  var sourcePixels = Number(footageItem && footageItem.width) || TILE_REF_SIZE;
  var requestedContent = Number(tile && tile.contentPixelSize);
  var contentPixels = requestedContent > 0 && requestedContent <= sourcePixels ? requestedContent : sourcePixels;
  var requestedGutter = parseInt(tile && tile.gutterPixels, 10);
  var gutterPixels = requestedGutter >= 0 && contentPixels + (requestedGutter * 2) <= sourcePixels ? requestedGutter : 0;

  // Extruded MegaTiles (gutterPixels >= 1) keep strict 1:1 cartographic scale.
  // Raw 0-gutter fallback tiles get a 0.5-texel micro-overlap centered by a -0.25px anchor offset.
  var fallbackOverlapTexels = (gutterPixels === 0) ? 0.5 : 0;
  var effectiveAnchor = (gutterPixels > 0) ? gutterPixels : -0.25;
  var exactScale = (worldTileSize / contentPixels) * ((contentPixels + fallbackOverlapTexels) / contentPixels) * 100;

  return {
    contentPixels: contentPixels,
    gutterPixels: gutterPixels,
    anchorOffset: effectiveAnchor,
    exactScale: exactScale
  };
}

function opengeoTileGeometryExtra(placement, contentPixels, gutterPixels, tileZoom) {
  var text = 'placement=' + String(placement || '');
  var content = parseInt(contentPixels, 10);
  var gutter = parseInt(gutterPixels, 10);
  var zoom = parseInt(tileZoom, 10);
  if (content > 0) text += ';contentPixels=' + content;
  if (gutter >= 0) text += ';gutterPixels=' + gutter;
  if (!isNaN(zoom)) text += ';tileZoom=' + zoom;
  return text;
}

function ensureComp(compId) {
  if (!app.project) return null;
  if (!compId) return null;
  try {
    var item = app.project.itemByID(parseInt(compId, 10));
    if (!item || !opengeoIsValidObject(item)) return null;
    return item instanceof CompItem ? item : null;
  } catch (e) {
    return null;
  }
}

function findLayerByName(comp, name) {
  if (!comp || !opengeoIsValidObject(comp)) return null;
  try {
    for (var i = 1; i <= comp.numLayers; i++) {
      try {
        var layer = comp.layer(i);
        if (layer && opengeoIsValidObject(layer) && layer.name === name) return layer;
      } catch (e) {
        /* layer index out of bounds or transient layer error */
      }
    }
  } catch (compError) {
    /* composition access error */
  }
  return null;
}


function hasEffect(layer, effectName) {
  if (!layer || !opengeoIsValidObject(layer)) return false;
  try {
    var effects = layer.property("ADBE Effect Parade");
    if (!effects) return false;
    for (var i = 1; i <= effects.numProperties; i++) {
      if (effects.property(i).name === effectName) return true;
    }
  } catch (e) {
    /* effect parade access fallback */
  }
  return false;
}

function findLayerByComment(comp, comment) {
  if (!comp || !opengeoIsValidObject(comp)) return null;
  try {
    for (var i = 1; i <= comp.numLayers; i++) {
      try {
        var layer = comp.layer(i);
        if (!layer || !opengeoIsValidObject(layer)) continue;
        var layerComment = String(layer.comment || '');
        if (layerComment === comment || layerComment.indexOf(comment + ';') === 0) return layer;
        if (comment === 'opengeo:controller' && layerComment.indexOf('opengeo:v2;') === 0 && layerComment.indexOf(';role=controller') !== -1) return layer;
      } catch (e) {
        /* transient layer comment error */
      }
    }
  } catch (compError) {
    /* composition access error */
  }
  return null;
}

// AE users may open the generated inner pre-composition. Resolve that view back
// to the owning outer OpenGeo composition so commands never mutate a sibling map.
function resolveOpenGeoMapComp(candidate) {
  if (!candidate || !opengeoIsValidObject(candidate) || !app.project) return candidate;
  try {
    if (findLayerByComment(candidate, 'opengeo:controller')) return candidate;
    for (var itemIndex = 1; itemIndex <= app.project.items.length; itemIndex++) {
      try {
        var outer = app.project.items[itemIndex];
        if (!outer || !opengeoIsValidObject(outer) || !(outer instanceof CompItem)) continue;
        for (var layerIndex = 1; layerIndex <= outer.numLayers; layerIndex++) {
          try {
            var layer = outer.layer(layerIndex);
            if (!layer || !opengeoIsValidObject(layer)) continue;
            if ((layer.comment === 'opengeo:controller' || String(layer.comment || '').indexOf('opengeo:controller;') === 0 || String(layer.comment || '').indexOf('opengeo:v2;') === 0 && String(layer.comment || '').indexOf(';role=controller') !== -1) && layer.source && layer.source.id === candidate.id) return outer;
          } catch (ignoreLayer) {
            /* layer access fallback */
          }
        }
      } catch (ignoreOuter) {
        /* project item access fallback */
      }
    }
  } catch (ignoreCandidate) {
    /* candidate resolution fallback */
  }
  return candidate;
}


// AE Folder Hierarchy Manager
function getOrCreateFolder(name, parentFolder) {
  var targetList = parentFolder ? parentFolder.items : app.project.items;
  for (var i = 1; i <= targetList.length; i++) {
    if (targetList[i] instanceof FolderItem && targetList[i].name === name) {
      return targetList[i];
    }
  }
  var newFolder = app.project.items.addFolder(name);
  if (parentFolder) newFolder.parentFolder = parentFolder;
  return newFolder;
}

function getOpenGeoFolderStructure() {
  var rootFolder = getOrCreateFolder("OpenGeo Assets");
  var previewFolder = getOrCreateFolder("Preview Tiles", rootFolder);
  var finalFolder = getOrCreateFolder("Final MegaTiles", rootFolder);
  var compsFolder = getOrCreateFolder("Compositions", rootFolder);
  var pinsFolder = getOrCreateFolder("Pins & Trackers", rootFolder);
  return {
    root: rootFolder,
    previewTiles: previewFolder,
    finalTiles: finalFolder,
    comps: compsFolder,
    pins: pinsFolder
  };
}

function getProjectPath() {
  if (app.project && app.project.file && app.project.file.parent) {
    // Return path using forward slashes for cross-platform JS compatibility
    return app.project.file.parent.fsName.replace(/\\/g, '/');
  }
  return null;
}

function opengeoCheckProjectState() {
  var path = getProjectPath();
  var projectName = '';
  try {
    if (app.project && app.project.file) {
      projectName = String(app.project.file.displayName || app.project.file.name || '');
    }
  } catch (nameError) {
    /* project file is unsaved or name unavailable */
  }
  if (path) {
    return JSON.stringify({ isSaved: true, path: path, projectName: projectName });
  } else {
    return JSON.stringify({ isSaved: false, projectName: projectName });
  }
}

function opengeoResolveProviderBedColor(sourceKey) {
  var s = String(sourceKey || '').toLowerCase();
  if (s.indexOf('dark') !== -1 || s.indexOf('night') !== -1) return [0.09, 0.11, 0.14];
  if (s.indexOf('sat') !== -1 || s.indexOf('imagery') !== -1 || s.indexOf('aerial') !== -1) return [0.07, 0.13, 0.18];
  return [0.88, 0.87, 0.84];
}

function opengeoEnsureMapBed(mapComp, mapPivot, documentId, revision, sourceKey) {
  if (!mapComp || !opengeoIsValidObject(mapComp) || !mapPivot) return null;
  try {
    var bedName = 'OpenGeo Map Bed';
    var bedLayer = findLayerByName(mapComp, bedName);
    var bedColor = opengeoResolveProviderBedColor(sourceKey);
    if (!bedLayer && mapComp.layers && typeof mapComp.layers.addSolid === 'function') {
      bedLayer = mapComp.layers.addSolid(bedColor, bedName, 2048, 2048, mapComp.pixelAspect || 1, mapComp.duration);
    } else if (bedLayer && bedLayer.source && bedLayer.source.mainSource && bedLayer.source.mainSource.color !== undefined) {
      var isSharedBed = typeof opengeoIsAssetSharedOutsideComp === 'function' && opengeoIsAssetSharedOutsideComp(bedLayer.source, mapComp);
      if (isSharedBed && mapComp.layers && typeof mapComp.layers.addSolid === 'function') {
        var curCol = bedLayer.source.mainSource.color;
        var colorDiffers = !curCol || Math.abs(curCol[0] - bedColor[0]) > 0.005 ||
          Math.abs(curCol[1] - bedColor[1]) > 0.005 || Math.abs(curCol[2] - bedColor[2]) > 0.005;
        if (colorDiffers) {
          var isolatedBed = mapComp.layers.addSolid(bedColor, bedName, 2048, 2048, mapComp.pixelAspect || 1, mapComp.duration);
          try { bedLayer.remove(); } catch (remBedErr) {}
          bedLayer = isolatedBed;
        }
      } else {
        try { bedLayer.source.mainSource.color = bedColor; } catch (colErr) {}
      }
    }
    if (!bedLayer) return null;
    bedLayer.threeDLayer = true;
    bedLayer.enabled = true;
    bedLayer.guideLayer = false;
    bedLayer.comment = opengeoOwnershipComment(documentId || 'legacy', 'map-bed', revision || 'active');
    opengeoTransformProp(bedLayer, 'ADBE Anchor Point', 'Anchor Point').setValue([0, 0, 0]);
    bedLayer.parent = mapPivot;
    opengeoTransformProp(bedLayer, 'ADBE Position', 'Position').setValue([-MAP_SIZE, -MAP_SIZE, 1]);
    var bedScale = ((MAP_SIZE * 3) / 2048) * 100;
    opengeoTransformProp(bedLayer, 'ADBE Scale', 'Scale').setValue([bedScale, bedScale, 100]);
    if (typeof bedLayer.moveToEnd === 'function') bedLayer.moveToEnd();
    return bedLayer;
  } catch (bedErr) {
    return null;
  }
}

function opengeoBuildCameraFollowExpression(options) {
  var opts = options || {};
  var latVar = opts.latVar || 'latEff';
  var lonVar = opts.lonVar || 'lonEff';
  var zoomVar = opts.zoomVar || 'zoomEff';
  var timeVar = opts.timeVar || 'myTime';
  var ctrlVar = opts.ctrlVar || 'ctrl';
  var mapSizeLiteral = String(opts.mapSizeValue || MAP_SIZE || 262144);
  return (
    '    var mapSize = ' + mapSizeLiteral + ';\n' +
    '    function latLonToWorld(lt, ln) {\n' +
    '      var safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lt) || 0));\n' +
    '      var rad = safeLat * 0.017453292519943295;\n' +
    '      var mN = Math.log(Math.tan(0.7853981633974483 + rad * 0.5));\n' +
    '      var normLon = ((((Number(ln) || 0) + 180) % 360 + 360) % 360) - 180;\n' +
    '      var wx = ((normLon + 180) / 360) * mapSize;\n' +
    '      var wy = ((1 - mN * 0.3183098861837907) * 0.5) * mapSize;\n' +
    '      return [wx, wy];\n' +
    '    }\n' +
    '    var currentZoom = ' + zoomVar + ' ? ' + zoomVar + '.valueAtTime(' + timeVar + ') : 0;\n' +
    '    var worldPos = null;\n' +
    '    var hasCamRetimingMarkers = false;\n' +
    '    try {\n' +
    '      var mkCtrl = (typeof ' + ctrlVar + ' !== "undefined" && ' + ctrlVar + ') ? ' + ctrlVar + '.marker : ((typeof map !== "undefined" && map) ? map.marker : null);\n' +
    '      if (mkCtrl && mkCtrl.numKeys >= 2) {\n' +
    '        var fIn = false, fOut = false;\n' +
    '        for (var mkI = 1; mkI <= mkCtrl.numKeys; mkI++) {\n' +
    '          var mkCmt = String(mkCtrl.key(mkI).comment || "");\n' +
    '          if (mkCmt.indexOf("CAM IN") === 0) fIn = true;\n' +
    '          else if (mkCmt.indexOf("CAM OUT") === 0) fOut = true;\n' +
    '        }\n' +
    '        hasCamRetimingMarkers = fIn && fOut;\n' +
    '      }\n' +
    '    } catch (mkErr) {}\n' +
    '    if (!hasCamRetimingMarkers && ' + zoomVar + ' && ' + zoomVar + '.numKeys > 1) {\n' +
    '      var nkIdx = ' + zoomVar + '.nearestKey(' + timeVar + ').index;\n' +
    '      var k1 = null, k2 = null;\n' +
    '      if (' + zoomVar + '.key(nkIdx).time <= ' + timeVar + ') {\n' +
    '        k1 = ' + zoomVar + '.key(nkIdx);\n' +
    '        k2 = (nkIdx < ' + zoomVar + '.numKeys) ? ' + zoomVar + '.key(nkIdx + 1) : null;\n' +
    '      } else {\n' +
    '        k1 = (nkIdx > 1) ? ' + zoomVar + '.key(nkIdx - 1) : null;\n' +
    '        k2 = ' + zoomVar + '.key(nkIdx);\n' +
    '      }\n' +
    '      if (k1 && k2 && k2.time > k1.time) {\n' +
    '        var t1 = k1.time;\n' +
    '        var t2 = k2.time;\n' +
    '        var subProps = [' + latVar + ', ' + lonVar + '];\n' +
    '        for (var sp = 0; sp < subProps.length; sp++) {\n' +
    '          var sProp = subProps[sp];\n' +
    '          if (sProp && sProp.numKeys > 0) {\n' +
    '            for (var sk = 1; sk <= sProp.numKeys; sk++) {\n' +
    '              var st = sProp.key(sk).time;\n' +
    '              if (st > t1 && st <= ' + timeVar + ') t1 = st;\n' +
    '              if (st >= ' + timeVar + ' && st < t2) t2 = st;\n' +
    '            }\n' +
    '          }\n' +
    '        }\n' +
    '        if (t2 > t1) {\n' +
    '          var z1 = ' + zoomVar + '.valueAtTime(t1);\n' +
    '          var z2 = ' + zoomVar + '.valueAtTime(t2);\n' +
    '          var w1 = latLonToWorld(' + latVar + ' ? ' + latVar + '.valueAtTime(t1) : 0, ' + lonVar + ' ? ' + lonVar + '.valueAtTime(t1) : 0);\n' +
    '          var w2 = latLonToWorld(' + latVar + ' ? ' + latVar + '.valueAtTime(t2) : 0, ' + lonVar + ' ? ' + lonVar + '.valueAtTime(t2) : 0);\n' +
    '          var dx = w2[0] - w1[0];\n' +
    '          if (dx > mapSize / 2) dx -= mapSize;\n' +
    '          else if (dx < -mapSize / 2) dx += mapSize;\n' +
    '          var dy = w2[1] - w1[1];\n' +
    '          var clampedCurZoom = Math.max(0, Math.min(23, Number(currentZoom) || 0));\n' +
    '          var curScale = Math.max(1e-6, Math.pow(2, clampedCurZoom));\n' +
    '          var dz = z2 - z1;\n' +
    '          if (Math.abs(dz) > 0.2) {\n' +
    '            var uZoom = Math.max(0, Math.min(1, (clampedCurZoom - z1) / dz));\n' +
    '            if (dz > 0) {\n' +
    '              var s1 = Math.pow(2, Math.max(0, Math.min(23, z1)));\n' +
    '              var fIn = (s1 / curScale) * (1 - uZoom);\n' +
    '              worldPos = [w2[0] - dx * fIn, w2[1] - dy * fIn];\n' +
    '            } else {\n' +
    '              var s2 = Math.pow(2, Math.max(0, Math.min(23, z2)));\n' +
    '              var fOut = (s2 / curScale) * uZoom;\n' +
    '              worldPos = [w1[0] + dx * fOut, w1[1] + dy * fOut];\n' +
    '            }\n' +
    '          } else if (Math.abs(w2[0] - w1[0]) > mapSize / 2) {\n' +
    '            var uTime = Math.max(0, Math.min(1, (' + timeVar + ' - t1) / (t2 - t1)));\n' +
    '            worldPos = [w1[0] + dx * uTime, w1[1] + dy * uTime];\n' +
    '          }\n' +
    '        }\n' +
    '      }\n' +
    '    }\n' +
    '    if (!worldPos) {\n' +
    '      var rawLat = ' + latVar + ' ? ' + latVar + '.valueAtTime(' + timeVar + ') : 0;\n' +
    '      var rawLon = ' + lonVar + ' ? ' + lonVar + '.valueAtTime(' + timeVar + ') : 0;\n' +
    '      worldPos = latLonToWorld(rawLat, rawLon);\n' +
    '    }\n'
  );
}

// Register helpers on $._opengeo namespace
$._opengeo.helpers = {
  hLog: hLog,
  hError: hError,
  withUndoGroup: withUndoGroup,
  opengeoIsManagedPayloadFile: opengeoIsManagedPayloadFile,
  opengeoIsValidObject: opengeoIsValidObject,
  opengeoIsArray: opengeoIsArray,
  opengeoResolveOuterComp: opengeoResolveOuterComp,
  opengeoSafeSetPropValue: opengeoSafeSetPropValue,
  opengeoBuildCameraFollowExpression: opengeoBuildCameraFollowExpression,
  ensureComp: ensureComp,
  findLayerByName: findLayerByName,
  hasEffect: hasEffect,
  findLayerByComment: findLayerByComment,
  resolveOpenGeoMapComp: resolveOpenGeoMapComp,
  getOrCreateFolder: getOrCreateFolder,
  getOpenGeoFolderStructure: getOpenGeoFolderStructure,
  getProjectPath: getProjectPath,
  opengeoCheckProjectState: opengeoCheckProjectState,
  opengeoResolveTileGeometry: opengeoResolveTileGeometry,
  opengeoEnsureMapBed: opengeoEnsureMapBed
};
