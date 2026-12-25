// ==========================================
// OpenGeo ExtendScript Host: Composition Builder Module
// ==========================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

function opengeoBuildComposition(jsonData) {
  hLog('opengeoBuildComposition called');
  try {
    var data = (typeof jsonData === 'string') ? JSON.parse(jsonData) : jsonData;
    if (!data) return JSON.stringify({ error: "Invalid composition payload" });
    var tiles = data.tiles;
    var camera = data.camera;

    if (!data || !((Object.prototype.toString.call(tiles) === '[object Array]')) || tiles.length === 0) {
      return JSON.stringify({ error: "No tiles provided" });
    }
    if (tiles.length > 10000) return JSON.stringify({ error: "Too many tiles provided" });
    if (!camera || typeof camera.lat !== 'number' || typeof camera.lon !== 'number' || typeof camera.zoom !== 'number') {
      return JSON.stringify({ error: "Invalid camera payload" });
    }

    if (!app.project) { app.newProject(); }
    return withUndoGroup("OpenGeo: Build Map", function() {
    var resultStr = null;
    var folders = getOpenGeoFolderStructure();

    var compSettings = data.compSettings || {};
    var documentId = String(data.documentId || 'legacy').replace(/[^a-zA-Z0-9_-]/g, '_');
    var existingOuterComp = opengeoFindDocumentOuterComp(documentId);
    var existingMapComp = opengeoFindDocumentMapComp(documentId);
    var existingComp = existingOuterComp || existingMapComp;

    var compWidth = compSettings.width || (data.composition && data.composition.width) || (existingComp ? existingComp.width : 0) || (camera && camera.viewportWidth) || 1920;
    var compHeight = compSettings.height || (data.composition && data.composition.height) || (existingComp ? existingComp.height : 0) || (camera && camera.viewportHeight) || 1080;
    var fps = compSettings.fps || (existingComp ? existingComp.frameRate : 30) || 30;
    var duration = compSettings.duration || (existingComp ? existingComp.duration : 30) || 30;

    var requestedDisplayName = String(data.displayName || compSettings.displayName || 'OpenGeo Map')
      .replace(/[\\\/\'\"\r\n\t]/g, ' ').replace(/^\s+|\s+$/g, '').substring(0, 80) || 'OpenGeo Map';
    var identitySuffix = documentId.length > 10 ? documentId.substring(documentId.length - 10) : documentId;
    var containingCompName = requestedDisplayName + " - " + identitySuffix;
    var mapcompName = requestedDisplayName + " - Map - " + identitySuffix;
    var documentAssetComment = 'opengeo:document:' + documentId;

    // STEP 1: Inner pre-comp (uses actual comp dimensions, syncing resized comps cleanly)
    var mapComp = existingMapComp || opengeoEnsureComposition(mapcompName, folders.comps, compWidth, compHeight, duration, fps);
    if (!mapComp) throw new Error('Failed to create or locate inner map composition.');
    if (mapComp.width !== compWidth) mapComp.width = compWidth;
    if (mapComp.height !== compHeight) mapComp.height = compHeight;
    if (existingOuterComp && existingOuterComp.pixelAspect && mapComp.pixelAspect !== existingOuterComp.pixelAspect) {
      mapComp.pixelAspect = existingOuterComp.pixelAspect;
    }
    mapComp.name = mapcompName;

    // STEP 2: MapPivot
    var mapPivot = findLayerByName(mapComp, "MapPivot");
    if (!mapPivot) {
      mapPivot = mapComp.layers.addNull();
      mapPivot.name = "MapPivot";
    }
    mapPivot.threeDLayer = true;
    mapPivot.comment = opengeoOwnershipComment(documentId, 'pivot', data.operationId || data.previewGeneration || 'legacy');

    // STEP 2.5: Deep Cleanup & Map Source Changes
    var currentSource = mapComp.comment || "";
    var isPreview = data.isPreview === true;

    if (!isPreview) {
      // DEEP CLEANUP: Doing Finalize. Remove ALL preview layers, old final layers, and legacy layers!
      opengeoClearMapLayers(mapComp, true, documentId);
      // Remove only assets owned by this map document. Other OpenGeo maps can
      // coexist in the same AE project without losing their footage.
      opengeoRemoveDocumentAssets(folders.previewTiles, documentAssetComment, mapComp);
      opengeoRemoveDocumentAssets(folders.finalTiles, documentAssetComment, mapComp);
      mapComp.comment = opengeoOwnershipComment(documentId, 'map-comp', data.operationId || 'legacy', 'source=' + String(data.source || ''));
    } else {
      // Import the next preview as a hidden staging revision. The prior visible
      // generation remains intact until the full manifest is available.
      var replaceFinal = data.replaceFinal === true;
      var prevCompOwnership = opengeoReadOwnership(currentSource);
      var sourceChanged = !!(prevCompOwnership.source && data.source && prevCompOwnership.source !== String(data.source));
      var placeAboveFinal = data.placeAboveFinal === true || sourceChanged;
      data.previewStaging = true;
    }

    // STEP 3: Import and place the request-scoped tile manifest.
    var importedCount = opengeoImportCompositionTiles(mapComp, mapPivot, folders, tiles, data, documentAssetComment);
    if (isPreview) {
      var previewRevision = opengeoSanitizeIdentity(data.operationId || data.previewGeneration || 'preview');
      if (importedCount !== tiles.length) {
        opengeoDiscardPreviewRevision(mapComp, folders, documentId, previewRevision);
        throw new Error('Preview import incomplete: ' + importedCount + '/' + tiles.length + ' tiles');
      }
      var promotedCount = opengeoCommitPreviewRevision(mapComp, folders, documentId, previewRevision, replaceFinal, importedCount, placeAboveFinal);
      if (promotedCount !== importedCount) {
        opengeoDiscardPreviewRevision(mapComp, folders, documentId, previewRevision);
        throw new Error('Preview commit incomplete: ' + promotedCount + '/' + importedCount + ' layers');
      }
      if (data.source) mapComp.comment = opengeoOwnershipComment(documentId, 'map-comp', data.operationId || data.previewGeneration || 'preview', 'source=' + String(data.source));
    }
    opengeoEnsureMapBed(mapComp, mapPivot, documentId, data.operationId || data.previewGeneration || 'active', data.source);

    // STEP 4: Main Containing Comp
    var containingComp = opengeoFindDocumentOuterComp(documentId) || opengeoEnsureComposition(containingCompName, folders.comps, compWidth, compHeight, duration, fps);
    if (!containingComp) throw new Error('Failed to create or locate outer map composition.');
    if (containingComp.width !== compWidth) containingComp.width = compWidth;
    if (containingComp.height !== compHeight) containingComp.height = compHeight;
    if (mapComp && containingComp.pixelAspect && mapComp.pixelAspect !== containingComp.pixelAspect) {
      mapComp.pixelAspect = containingComp.pixelAspect;
    }
    containingComp.name = containingCompName;

    // STEP 5/6: Controller rig and dynamic MapPivot expressions.
    var controllerLayer = opengeoEnsureMapController(containingComp, mapComp, mapComp.name, compWidth, compHeight, camera, documentId);
    opengeoInstallMapPivotExpressions(mapPivot, containingComp.name, controllerLayer ? controllerLayer.name : mapComp.name, compWidth, compHeight);
    if (typeof opengeoThemeEnsureInitialController === 'function') {
      try { opengeoThemeEnsureInitialController(containingComp, data.theme || null); } catch (thInitErr) {}
    }
    if (typeof opengeoOrganizeCompStack === 'function') {
      try { opengeoOrganizeCompStack(containingComp); } catch (orgInitErr) {}
    }

    containingComp.openInViewer();
    
    resultStr = opengeoSerializeCompositionResult(containingComp, importedCount, tiles.length);
    return resultStr;
    });

  } catch (e) {
    var lineInfo = (e.line ? " at line " + e.line : "");
    hError('opengeoBuildComposition error: ' + e.toString() + lineInfo);
    return JSON.stringify({ error: e.toString() + lineInfo });
  }
}

function opengeoReadPayloadFile(filePath) {
  var file = new File(String(filePath || ''));
  if (!opengeoIsManagedPayloadFile(file)) throw new Error('Payload file is outside OpenGeo managed temporary storage');
  if (!file.exists) throw new Error('Payload file not found');
  if (file.length > 50 * 1024 * 1024) throw new Error('Payload file exceeds 50 MB limit');
  file.encoding = 'UTF-8';
  if (!file.open('r')) throw new Error('Unable to open payload file');
  try {
    return file.read();
  } finally {
    file.close();
  }
}

// Register composition builder helpers on $._opengeo namespace
$._opengeo.builder = {
  buildComposition: opengeoBuildComposition,
  readPayloadFile: opengeoReadPayloadFile
};
