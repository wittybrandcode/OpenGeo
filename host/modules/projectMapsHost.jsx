// ============================================================================
// OpenGeo Project Maps - read-only project index and explicit map activation
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

function opengeoProjectThumbnailInfo(documentId) {
  try {
    if (!app.project || !app.project.file) return null;
    var safeDocumentId = opengeoSanitizeIdentity(documentId || '');
    if (!safeDocumentId || safeDocumentId === 'unknown') return null;
    var projectPath = getProjectPath();
    if (!projectPath) return null;
    var file = new File(projectPath + '/OpenGeo_Assets/Thumbnails/thumb_' + safeDocumentId + '.png');
    if (!file.exists || file.length <= 0) return null;
    var revision = 0;
    try { revision = file.modified ? file.modified.getTime() : file.length; } catch (modifiedError) { revision = file.length; }
    
    // Check if a high-quality PNG sequence exists for this map
    var seqFrames = [];
    var seqRevision = 0;
    for (var seqIdx = 0; seqIdx < 60; seqIdx++) {
      var seqFile = new File(projectPath + '/OpenGeo_Assets/Thumbnails/thumb_' + safeDocumentId + '_' + seqIdx + '.png');
      if (!seqFile.exists || seqFile.length <= 0) break;
      seqFrames.push(seqFile.fsName.replace(/\\/g, '/'));
      try {
        var m = seqFile.modified ? seqFile.modified.getTime() : seqFile.length;
        if (m > seqRevision) seqRevision = m;
      } catch (seqM) {
        /* sequence file stat fallback */
      }
    }
    var hasSequence = seqFrames.length > 1;

    // Check if an animated filmstrip sprite sheet exists for this map
    var stripFile = new File(projectPath + '/OpenGeo_Assets/Thumbnails/thumb_' + safeDocumentId + '_strip.png');
    var stripRevision = 0;
    var hasStrip = false;
    if (stripFile.exists && stripFile.length > 0) {
      hasStrip = true;
      try { stripRevision = stripFile.modified ? stripFile.modified.getTime() : stripFile.length; } catch (stripErr) { stripRevision = stripFile.length; }
    }

    return {
      path: file.fsName.replace(/\\/g, '/'),
      revision: revision,
      bytes: file.length,
      stripPath: hasStrip ? stripFile.fsName.replace(/\\/g, '/') : null,
      stripRevision: stripRevision,
      hasFilmstrip: hasStrip,
      hasSequence: hasSequence,
      sequenceFrames: seqFrames,
      sequenceCount: seqFrames.length,
      sequenceRevision: seqRevision
    };
  } catch (error) {
    return null;
  }
}

function opengeoEnsureProjectThumbnailFolder() {
  var projectPath = getProjectPath();
  if (!projectPath) throw new Error('[PROJECT_NOT_SAVED] Save the After Effects project before capturing a thumbnail');
  var assetsFolder = new Folder(projectPath + '/OpenGeo_Assets');
  if (!assetsFolder.exists && !assetsFolder.create()) throw new Error('[THUMBNAIL_FOLDER_FAILED] Could not create OpenGeo_Assets');
  var thumbnailFolder = new Folder(assetsFolder.fsName + '/Thumbnails');
  if (!thumbnailFolder.exists && !thumbnailFolder.create()) throw new Error('[THUMBNAIL_FOLDER_FAILED] Could not create the thumbnail folder');
  return thumbnailFolder;
}

function opengeoProjectMapDescriptor(comp, activeCompId) {
  var controller = findLayerByComment(comp, 'opengeo:controller');
  if (!controller) return null;
  var ownership = opengeoReadOwnership(controller.comment);
  var metadata = {};
  var metadataValid = true;
  try {
    var parsed = JSON.parse(comp.comment || '{}');
    metadata = parsed && parsed.opengeo && typeof parsed.opengeo === 'object' ? parsed.opengeo : {};
  } catch (metadataError) {
    metadataValid = false;
    metadata = {};
  }
  var effects = null;
  var camera = null;
  try {
    effects = controller.property('ADBE Effect Parade');
    var pitchFx = effects.property('Pitch');
    var bearingFx = effects.property('Bearing');
    camera = {
      lat: Number(effects.property('Latitude').property(1).valueAtTime(comp.time, false)),
      lng: Number(effects.property('Longitude').property(1).valueAtTime(comp.time, false)),
      zoom: Number(effects.property('Zoom').property(1).valueAtTime(comp.time, false)),
      pitch: pitchFx ? Number(pitchFx.property(1).valueAtTime(comp.time, false)) : 0,
      bearing: bearingFx ? Number(bearingFx.property(1).valueAtTime(comp.time, false)) : 0
    };
  } catch (cameraError) {
    /* camera effect property lookup fallback */
  }
  var displayName = String(metadata.displayName || comp.name || 'OpenGeo Map').substring(0, 80);
  var documentId = String(metadata.documentId || ownership.document || '');
  var thumbnail = opengeoProjectThumbnailInfo(documentId);
  var liveFeatureIds = {};
  var liveFeatureCount = 0;
  try {
    for (var fIdx = 1; fIdx <= comp.numLayers; fIdx++) {
      var fl = comp.layer(fIdx);
      if (!fl) continue;
      var fc = String(fl.comment || '');
      var fid = null;
      if (fc.indexOf('opengeo:feature:') === 0) {
        var fParts = fc.split(':');
        if (fParts.length >= 3 && fParts[2]) fid = 'f:' + fParts[2];
      } else if (fc.indexOf('opengeo:pin:') === 0) {
        var pParts = fc.split(':');
        if (pParts.length >= 3 && pParts[2]) fid = 'p:' + pParts[2];
      }
      if (fid && !liveFeatureIds[fid]) {
        liveFeatureIds[fid] = true;
        liveFeatureCount++;
      }
    }
  } catch (fcErr) {
    /* live layer scan fallback */
  }
  var metaFeatureCount = metadata.features && typeof metadata.features.length === 'number' ? metadata.features.length : 0;
  var resolvedFeatureCount = liveFeatureCount > metaFeatureCount ? liveFeatureCount : metaFeatureCount;
  return {
    compId: comp.id,
    documentId: documentId,
    displayName: displayName,
    compName: String(comp.name || ''),
    width: comp.width,
    height: comp.height,
    duration: comp.duration,
    frameRate: comp.frameRate,
    providerId: String(metadata.source || ''),
    camera: camera,
    isFinalized: metadata.isFinalized === true,
    featureCount: resolvedFeatureCount,
    metadataValid: metadataValid,
    needsRepair: !metadataValid || !documentId,
    active: comp.id === activeCompId,
    thumbnailPath: thumbnail ? thumbnail.path : null,
    thumbnailRevision: thumbnail ? thumbnail.revision : null,
    thumbnailBytes: thumbnail ? thumbnail.bytes : 0,
    stripPath: thumbnail ? thumbnail.stripPath : null,
    stripRevision: thumbnail ? thumbnail.stripRevision : null,
    hasFilmstrip: thumbnail ? thumbnail.hasFilmstrip : false,
    hasSequence: thumbnail ? thumbnail.hasSequence : false,
    sequenceFrames: thumbnail && thumbnail.sequenceFrames ? thumbnail.sequenceFrames : [],
    sequenceCount: thumbnail ? thumbnail.sequenceCount : 0,
    sequenceRevision: thumbnail ? thumbnail.sequenceRevision : 0,
    thumbnailCaptureSupported: !!(app.project && app.project.file),
    thumbnailCaptureApiVersion: 5
  };
}

function opengeoListProjectMaps() {
  try {
    if (!app.project) return JSON.stringify({ maps: [], skippedCount: 0, truncated: false });
    var activeResolved = resolveOpenGeoMapComp(app.project.activeItem);
    var activeCompId = activeResolved && activeResolved instanceof CompItem && findLayerByComment(activeResolved, 'opengeo:controller')
      ? activeResolved.id : null;
    var maps = [];
    var skippedCount = 0;
    var truncated = false;
    var maxMaps = 200;
    for (var itemIndex = 1; itemIndex <= app.project.items.length; itemIndex++) {
      try {
        var item = app.project.items[itemIndex];
        if (!item || !opengeoIsValidObject(item) || !(item instanceof CompItem)) continue;
        var descriptor = opengeoProjectMapDescriptor(item, activeCompId);
        if (!descriptor) continue;
        if (maps.length >= maxMaps) { truncated = true; skippedCount++; continue; }
        maps.push(descriptor);
      } catch (itemError) {
        /* item inspection error fallback */
      }
    }
    maps.sort(function(left, right) {
      if (left.active !== right.active) return left.active ? -1 : 1;
      var leftName = String(left.displayName || '').toLowerCase();
      var rightName = String(right.displayName || '').toLowerCase();
      if (leftName < rightName) return -1;
      if (leftName > rightName) return 1;
      return left.compId - right.compId;
    });
    return JSON.stringify({ maps: maps, skippedCount: skippedCount, truncated: truncated });
  } catch (error) {
    return 'error: [PROJECT_MAPS_LIST_FAILED] ' + error.toString();
  }
}

function opengeoOpenProjectMap(compId, documentId) {
  try {
    var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
    if (!comp) return 'error: [MAP_NOT_FOUND] OpenGeo map composition was not found';
    var controller = findLayerByComment(comp, 'opengeo:controller');
    if (!controller) return 'error: [MAP_CONTROLLER_MISSING] OpenGeo map controller is missing';
    var descriptor = opengeoProjectMapDescriptor(comp, comp.id);
    var actualDocument = opengeoSanitizeIdentity(descriptor && descriptor.documentId || '');
    var expectedDocument = opengeoSanitizeIdentity(documentId || actualDocument || '');
    if (!actualDocument || actualDocument === 'unknown' || actualDocument !== expectedDocument) {
      return 'error: [MAP_IDENTITY_MISMATCH] OpenGeo map identity does not match the selected composition';
    }
    comp.openInViewer();
    if (typeof OPEN_GEO_ACTIVE_STATE_CACHE !== 'undefined' && OPEN_GEO_ACTIVE_STATE_CACHE) {
      OPEN_GEO_ACTIVE_STATE_CACHE.activeItemId = null;
      OPEN_GEO_ACTIVE_STATE_CACHE.comp = null;
      OPEN_GEO_ACTIVE_STATE_CACHE.controller = null;
    }
    descriptor = opengeoProjectMapDescriptor(comp, comp.id);
    return JSON.stringify(descriptor || { compId: comp.id, documentId: actualDocument, active: true });
  } catch (error) {
    return 'error: [PROJECT_MAP_OPEN_FAILED] ' + error.toString();
  }
}

function opengeoPrepareProjectMapThumbnail(compId, documentId) {
  try {
    if (!app.project || !app.project.file) return 'error: [PROJECT_NOT_SAVED] Save the After Effects project first';
    var comp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
    if (!comp || !(comp instanceof CompItem)) return 'error: [MAP_NOT_FOUND] OpenGeo map composition was not found';
    var controller = findLayerByComment(comp, 'opengeo:controller');
    if (!controller) return 'error: [MAP_CONTROLLER_MISSING] OpenGeo map controller is missing';
    var descriptor = opengeoProjectMapDescriptor(comp, comp.id);
    var actualDocument = opengeoSanitizeIdentity(descriptor && descriptor.documentId || '');
    var expectedDocument = opengeoSanitizeIdentity(documentId || '');
    if (!actualDocument || actualDocument === 'unknown' || actualDocument !== expectedDocument) {
      return 'error: [MAP_IDENTITY_MISMATCH] OpenGeo map identity does not match the selected composition';
    }
    var folder = opengeoEnsureProjectThumbnailFolder();
    var target = new File(folder.fsName + '/thumb_' + actualDocument + '.png');
    var stripTarget = new File(folder.fsName + '/thumb_' + actualDocument + '_strip.png');
    return JSON.stringify({
      compId: comp.id,
      documentId: actualDocument,
      thumbnailTargetPath: target.fsName.replace(/\\/g, '/'),
      thumbnailStripTargetPath: stripTarget.fsName.replace(/\\/g, '/'),
      thumbnailCaptureApiVersion: 5,
      thumbnailSource: 'opengeo-preview-canvas'
    });
  } catch (error) {
    return 'error: [PROJECT_MAP_THUMBNAIL_PREPARE_FAILED] ' + error.toString();
  }
}

function opengeoGenerateDuplicateName(baseDisplayName) {
  var name = String(baseDisplayName || 'OpenGeo Map').replace(/^\s+|\s+$/g, '');
  if (!app.project || !app.project.items) return name + ' (Copy)';

  // Helper to read displayName without OpenGeo's " - <docSuffix>" comp suffix
  var readItemDisplayName = function(item) {
    try {
      if (item.comment && String(item.comment).indexOf('{') === 0) {
        var parsed = JSON.parse(item.comment);
        if (parsed && parsed.opengeo && parsed.opengeo.displayName) {
          return String(parsed.opengeo.displayName);
        }
      }
    } catch (dnErr) {}
    return String(item.name || '').replace(/\s+-\s+[A-Za-z0-9_]{1,16}$/, '');
  };

  // Match OpenGeo's bullet-number suffix ("OpenGeo Map \u2022 3016") or explicit
  // "OpenGeo Map - 1" without corrupting arbitrary custom names like "Route - 66" or "COVID-19".
  var dotPattern = /^(.*?)\s*\u2022\s*(\d+)$/;
  var legacyOpenGeoDashPattern = /^(OpenGeo Map)\s*-\s*(\d+)$/i;
  var dotMatch = dotPattern.exec(name) || legacyOpenGeoDashPattern.exec(name);
  if (dotMatch) {
    var prefix = dotMatch[1];
    var maxNum = parseInt(dotMatch[2], 10);
    for (var i = 1; i <= app.project.items.length; i++) {
      try {
        var item = app.project.items[i];
        if (item && item instanceof CompItem) {
          var candidateName = readItemDisplayName(item);
          var itemDotMatch = dotPattern.exec(candidateName) || legacyOpenGeoDashPattern.exec(candidateName) ||
            dotPattern.exec(item.name) || legacyOpenGeoDashPattern.exec(item.name);
          if (itemDotMatch && itemDotMatch[1] === prefix) {
            var n = parseInt(itemDotMatch[2], 10);
            if (n > maxNum) maxNum = n;
          }
        }
      } catch (e) {
        /* item inspection fallback */
      }
    }
    return prefix + ' \u2022 ' + (maxNum + 1);
  }

  // Handle custom display names e.g. "Algiers City Center" -> "(Copy)"
  var cleanBase = name.replace(/\s*\(Copy(\s+\d+)?\)$/i, '');
  var existingNames = {};
  for (var j = 1; j <= app.project.items.length; j++) {
    try {
      var it = app.project.items[j];
      if (it && it instanceof CompItem) {
        existingNames[it.name.toLowerCase()] = true;
        existingNames[readItemDisplayName(it).toLowerCase()] = true;
      }
    } catch (e) {
      /* item name reading fallback */
    }
  }

  var candidate = cleanBase + ' (Copy)';
  if (!existingNames[candidate.toLowerCase()]) return candidate;

  var copyIdx = 2;
  while (copyIdx < 1000) {
    candidate = cleanBase + ' (Copy ' + copyIdx + ')';
    if (!existingNames[candidate.toLowerCase()]) return candidate;
    copyIdx++;
  }
  return cleanBase + ' (Copy ' + (new Date()).getTime() + ')';
}

function opengeoDuplicateProjectMap(compId, documentId) {
  try {
    if (!app.project) return 'error: [PROJECT_NOT_FOUND] No active project in After Effects';
    var sourceComp = typeof opengeoResolveOuterComp === 'function' ? opengeoResolveOuterComp(compId) : ensureComp(compId);
    if (!sourceComp || !(sourceComp instanceof CompItem)) {
      return 'error: [MAP_NOT_FOUND] OpenGeo map composition was not found';
    }
    var sourceController = findLayerByComment(sourceComp, 'opengeo:controller');
    if (!sourceController) {
      return 'error: [MAP_CONTROLLER_MISSING] OpenGeo map controller is missing';
    }

    var descriptor = opengeoProjectMapDescriptor(sourceComp, sourceComp.id);
    var oldDocId = opengeoSanitizeIdentity(descriptor && descriptor.documentId ? descriptor.documentId : '');
    var expectedDocId = opengeoSanitizeIdentity(documentId || '');
    if (expectedDocId && oldDocId && oldDocId !== 'unknown' && oldDocId !== expectedDocId) {
      return 'error: [MAP_IDENTITY_MISMATCH] OpenGeo map identity does not match the requested composition';
    }

    return withUndoGroup('OpenGeo: Duplicate Map', function() {
      // 1. Generate unique new document ID and non-colliding names
      var timestamp = (new Date()).getTime().toString(36);
      var rand = Math.floor(Math.random() * 1679616).toString(36);
      var newDocumentId = opengeoSanitizeIdentity('doc_' + timestamp + '_' + rand);
      var newIdentitySuffix = newDocumentId.length > 10 ? newDocumentId.substring(newDocumentId.length - 10) : newDocumentId;
      var newDisplayName = opengeoGenerateDuplicateName(descriptor && descriptor.displayName ? descriptor.displayName : sourceComp.name);
      var newContainingCompName = newDisplayName + ' - ' + newIdentitySuffix;
      var newMapcompName = newDisplayName + ' - Map - ' + newIdentitySuffix;

      // 2. Locate source inner map pre-comp
      var sourceMapComp = null;
      for (var lIdx = 1; lIdx <= sourceComp.numLayers; lIdx++) {
        try {
          var lyr = sourceComp.layer(lIdx);
          if (lyr && lyr.source && lyr.source instanceof CompItem) {
            var lyrOwnership = typeof opengeoReadOwnership === 'function' ? opengeoReadOwnership(lyr.source.comment) : {};
            if (lyrOwnership.role === 'map-comp' || lyr.source.name.indexOf(' - Map - ') !== -1) {
              sourceMapComp = lyr.source;
              break;
            }
          }
        } catch (lErr) {
          /* inner layer inspection fallback */
        }
      }
      if (!sourceMapComp && typeof opengeoFindDocumentMapComp === 'function') {
        sourceMapComp = opengeoFindDocumentMapComp(oldDocId);
      }
      if (!sourceMapComp) {
        return 'error: [INNER_MAP_COMP_MISSING] Could not locate inner map pre-composition for duplication';
      }

      // 3. Deep-clone the inner mapComp
      var newMapComp = sourceMapComp.duplicate();
      newMapComp.name = newMapcompName;
      var folders = typeof getOpenGeoFolderStructure === 'function' ? getOpenGeoFolderStructure() : null;
      if (folders && folders.comps) {
        try {
          newMapComp.parentFolder = folders.comps;
        } catch (fErr) {
          /* folder move fallback */
        }
      }

      var sourceOwnership = typeof opengeoReadOwnership === 'function' ? opengeoReadOwnership(sourceMapComp.comment) : {};
      var sourceProvider = descriptor && descriptor.providerId ? descriptor.providerId : (sourceOwnership.source || '');
      newMapComp.comment = opengeoOwnershipComment(newDocumentId, 'map-comp', 'duplicate', sourceProvider ? 'source=' + sourceProvider : null);

      var newMapPivot = findLayerByName(newMapComp, 'MapPivot');
      if (newMapPivot) {
        newMapPivot.comment = opengeoOwnershipComment(newDocumentId, 'pivot', 'duplicate');
      }

      // Re-tag tile layers in newMapComp to newDocumentId so cache cleanups stay isolated
      for (var tileIdx = 1; tileIdx <= newMapComp.numLayers; tileIdx++) {
        try {
          var tLayer = newMapComp.layer(tileIdx);
          if (tLayer && tLayer !== newMapPivot) {
            var tComment = String(tLayer.comment || '');
            if (tComment.indexOf('document=' + oldDocId) !== -1) {
              tLayer.comment = tComment.replace('document=' + oldDocId, 'document=' + newDocumentId);
            } else if (tComment.indexOf('opengeo:') === 0 && typeof opengeoReadOwnership === 'function') {
              var tOwnership = opengeoReadOwnership(tComment);
              tLayer.comment = opengeoOwnershipComment(newDocumentId, tOwnership.role || 'tile', tOwnership.revision || 'duplicate');
            }
          }
        } catch (tErr) {
          /* tile layer tag update fallback */
        }
      }

      // 4. Duplicate the outer containing composition
      var newOuterComp = sourceComp.duplicate();
      newOuterComp.name = newContainingCompName;
      if (folders && folders.comps) {
        try {
          newOuterComp.parentFolder = folders.comps;
        } catch (fErr2) {
          /* folder move fallback */
        }
      }

      // 5. Replace nested pre-comp layer source in newOuterComp
      var newControllerLayer = null;
      var oldMapcompName = sourceMapComp ? String(sourceMapComp.name || '') : '';
      for (var oIdx = 1; oIdx <= newOuterComp.numLayers; oIdx++) {
        try {
          var oLayer = newOuterComp.layer(oIdx);
          if (oLayer && oLayer.source && oLayer.source.id === sourceMapComp.id) {
            if (oLayer.name) {
              oldMapcompName = String(oLayer.name);
            }
            oLayer.replaceSource(newMapComp, false);
            oLayer.name = newMapcompName;
            oLayer.comment = opengeoOwnershipComment(newDocumentId, 'controller', null);
            newControllerLayer = oLayer;
          }
        } catch (repErr) {
          /* replace source fallback */
        }
      }

      if (!newControllerLayer) {
        newControllerLayer = findLayerByComment(newOuterComp, 'opengeo:controller');
        if (newControllerLayer) {
          if (!oldMapcompName && newControllerLayer.name) {
            oldMapcompName = String(newControllerLayer.name);
          }
          newControllerLayer.comment = opengeoOwnershipComment(newDocumentId, 'controller', null);
        }
      }

      // 5b. Rebind vector feature and spatial pin expressions to duplicated controller name
      var targetCtrlName = newControllerLayer && newControllerLayer.name ? String(newControllerLayer.name) : newMapcompName;
      if (oldMapcompName && targetCtrlName && oldMapcompName !== targetCtrlName) {
        var oldDouble = '"' + oldMapcompName.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
        var newDouble = '"' + targetCtrlName.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
        var oldSingle = '\'' + oldMapcompName.replace(/\\/g, '\\\\').replace(/'/g, '\\\'') + '\'';
        var newSingle = '\'' + targetCtrlName.replace(/\\/g, '\\\\').replace(/'/g, '\\\'') + '\'';
        var escapeUniDouble = function(val) {
          return '"' + String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\u007f-\uffff]/g, function(c) {
            return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
          }) + '"';
        };
        var escapeUniSingle = function(val) {
          return '\'' + String(val || '').replace(/\\/g, '\\\\').replace(/'/g, '\\\'').replace(/[\u007f-\uffff]/g, function(c) {
            return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
          }) + '\'';
        };
        var oldUniDouble = escapeUniDouble(oldMapcompName);
        var newUniDouble = escapeUniDouble(targetCtrlName);
        var oldUniSingle = escapeUniSingle(oldMapcompName);
        var newUniSingle = escapeUniSingle(targetCtrlName);
        var rebindPropTree = function(node) {
          if (!node) return;
          try {
            if (node.expression && typeof node.expression === 'string') {
              var nextExpr = node.expression
                .split(oldDouble).join(newDouble)
                .split(oldSingle).join(newSingle)
                .split(oldUniDouble).join(newUniDouble)
                .split(oldUniSingle).join(newUniSingle);
              if (nextExpr !== node.expression) {
                node.expression = nextExpr;
              }
            }
          } catch (eRebExpr) {}
          var count = 0;
          try { if (typeof node.numProperties === 'number') count = node.numProperties; } catch (eNp) {}
          for (var ci = 1; ci <= count; ci++) {
            try { rebindPropTree(node.property(ci)); } catch (eChild) {}
          }
        };
        var rootGroups = ['ADBE Transform Group', 'Transform', 'ADBE Text Properties', 'ADBE Effect Parade', 'ADBE Root Vectors Group', 'Contents'];
        var exprPropNames = ['Position', 'Anchor Point', 'Scale', 'Orientation', 'X Rotation', 'Y Rotation', 'Z Rotation', 'Opacity', 'ADBE Position', 'ADBE Anchor Point', 'ADBE Scale', 'ADBE Orientation', 'ADBE Rotate X', 'ADBE Rotate Y', 'ADBE Rotate Z', 'ADBE Opacity'];
        for (var dIdx = 1; dIdx <= newOuterComp.numLayers; dIdx++) {
          try {
            var depLayer = newOuterComp.layer(dIdx);
            var depComment = depLayer ? String(depLayer.comment || '') : '';
            if (depComment.indexOf('opengeo:feature:') === 0 || depComment.indexOf('opengeo:vector:') === 0 || depComment.indexOf('opengeo:pin:') === 0 || depComment.indexOf('opengeo:pin_child:') === 0 || depComment === 'opengeo:camera_orbit' || depComment === 'opengeo:camera') {
              var walkedAny = false;
              for (var rg = 0; rg < rootGroups.length; rg++) {
                try {
                  var grp = depLayer.property(rootGroups[rg]);
                  if (grp && typeof grp.numProperties === 'number' && grp.numProperties > 0) {
                    rebindPropTree(grp);
                    walkedAny = true;
                  }
                } catch (rgErr) {}
              }
              if (!walkedAny) {
                var trGroup = null;
                try { trGroup = depLayer.property('ADBE Transform Group') || depLayer.property('Transform'); } catch (trErr) {}
                for (var ep = 0; ep < exprPropNames.length; ep++) {
                  var pObj = null;
                  try {
                    var cand = trGroup ? trGroup.property(exprPropNames[ep]) : null;
                    pObj = (cand && cand.expression && typeof cand.expression === 'string') ? cand : depLayer.property(exprPropNames[ep]);
                  } catch (pFindErr) {}
                  if (pObj) rebindPropTree(pObj);
                }
              }
            }
          } catch (depErr) {
            /* feature/pin/orbit expression rebind fallback */
          }
        }
      }

      // 6. Re-install MapPivot expressions linking newMapPivot to newOuterComp & newMapComp
      if (newMapPivot && typeof opengeoInstallMapPivotExpressions === 'function') {
        opengeoInstallMapPivotExpressions(newMapPivot, newOuterComp.name, newControllerLayer ? newControllerLayer.name : newMapcompName, newOuterComp.width, newOuterComp.height);
      }

      // 7. Update camera & orbit null expressions in newOuterComp via shared rig helpers
      var newCameraLayer = findLayerByComment(newOuterComp, 'opengeo:camera') || findLayerByName(newOuterComp, 'OpenGeo Camera');
      var newOrbitLayer = findLayerByComment(newOuterComp, 'opengeo:camera_orbit') || findLayerByName(newOuterComp, 'OpenGeo Camera Orbit');
      if (newOrbitLayer && newControllerLayer && typeof opengeoEnsureCameraOrbitNull === 'function') {
        newOrbitLayer = opengeoEnsureCameraOrbitNull(newOuterComp, newControllerLayer, newOuterComp.width, newOuterComp.height) || newOrbitLayer;
      }
      if (newCameraLayer && newControllerLayer && typeof opengeoInstallCameraExpressions === 'function') {
        opengeoInstallCameraExpressions(newCameraLayer, newOrbitLayer, newControllerLayer, newOuterComp.width, newOuterComp.height);
      }

      // 8. Write independent JSON metadata into newOuterComp.comment
      var newMetadata = {};
      try {
        var parsedMeta = JSON.parse(sourceComp.comment || '{}');
        if (parsedMeta && parsedMeta.opengeo && typeof parsedMeta.opengeo === 'object') {
          for (var k in parsedMeta.opengeo) {
            if (Object.prototype.hasOwnProperty.call(parsedMeta.opengeo, k)) {
              newMetadata[k] = parsedMeta.opengeo[k];
            }
          }
        }
      } catch (pErr) {
        /* source metadata parse fallback */
      }
      newMetadata.documentId = newDocumentId;
      newMetadata.displayName = newDisplayName;
      newMetadata.lastModified = (new Date()).getTime();
      newOuterComp.comment = JSON.stringify({ opengeo: newMetadata });

      // 9. Clone thumbnail files on disk if available
      try {
        var projectPath = typeof getProjectPath === 'function' ? getProjectPath() : null;
        if (projectPath && oldDocId) {
          var thumbsDir = projectPath + '/OpenGeo_Assets/Thumbnails';
          var srcThumb = new File(thumbsDir + '/thumb_' + oldDocId + '.png');
          if (srcThumb.exists && typeof srcThumb.copy === 'function') {
            srcThumb.copy(thumbsDir + '/thumb_' + newDocumentId + '.png');
          }
          var srcStrip = new File(thumbsDir + '/thumb_' + oldDocId + '_strip.png');
          if (srcStrip.exists && typeof srcStrip.copy === 'function') {
            srcStrip.copy(thumbsDir + '/thumb_' + newDocumentId + '_strip.png');
          }
          for (var sIdx = 0; sIdx < 60; sIdx++) {
            var seqSrc = new File(thumbsDir + '/thumb_' + oldDocId + '_' + sIdx + '.png');
            if (!seqSrc.exists) break;
            if (typeof seqSrc.copy === 'function') {
              seqSrc.copy(thumbsDir + '/thumb_' + newDocumentId + '_' + sIdx + '.png');
            }
          }
        }
      } catch (thumbCopyErr) {
        /* thumbnail file clone fallback */
      }

      // 10. Open in viewer, reset active cache, and return descriptor
      newOuterComp.openInViewer();
      if (typeof OPEN_GEO_ACTIVE_STATE_CACHE !== 'undefined') {
        OPEN_GEO_ACTIVE_STATE_CACHE.activeItemId = null;
        OPEN_GEO_ACTIVE_STATE_CACHE.comp = null;
        OPEN_GEO_ACTIVE_STATE_CACHE.controller = null;
      }

      var newDescriptor = opengeoProjectMapDescriptor(newOuterComp, newOuterComp.id);
      return JSON.stringify(newDescriptor || {
        compId: newOuterComp.id,
        documentId: newDocumentId,
        displayName: newDisplayName,
        active: true
      });
    });
  } catch (err) {
    return 'error: [PROJECT_MAP_DUPLICATE_FAILED] ' + err.toString();
  }
}

// Register project maps helpers on $._opengeo namespace
$._opengeo.projectMaps = {
  listProjectMaps: opengeoListProjectMaps,
  openProjectMap: opengeoOpenProjectMap,
  prepareProjectMapThumbnail: opengeoPrepareProjectMapThumbnail,
  duplicateProjectMap: opengeoDuplicateProjectMap,
  generateDuplicateName: opengeoGenerateDuplicateName
};
