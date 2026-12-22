// ============================================================================
// OpenGeo ExtendScript Host: Tile footage import and placement
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

function opengeoTilePlacementIdentity(tile, fallbackIndex) {
  if (tile && tile.placementKey) return String(tile.placementKey);
  if (tile && tile.key) {
    hLog('[DEPRECATED_TILE_KEY] Host adapted legacy tile.key to placement identity.');
    return String(tile.key);
  }
  if (tile) return String(tile.z + '/' + tile.x + '/' + tile.y);
  return String(fallbackIndex);
}

function opengeoImportCompositionTiles(mapComp, mapPivot, folders, tiles, data, documentAssetComment) {
  var importedCount = 0;
  var sourcePrefix = data.source ? (data.source + '_') : '';
  var isPreviewStaging = data.isPreview === true && data.previewStaging === true;
  var tileTypePrefix = isPreviewStaging ? 'preview_' + opengeoSanitizeIdentity(data.operationId || data.previewGeneration || 'legacy') + '_' : (data.isPreview === true ? 'preview_' : 'final_');
  var revision = opengeoSanitizeIdentity(data.operationId || data.previewGeneration || 'legacy');
  var ownershipRole = isPreviewStaging ? 'preview-staging' : (data.isPreview === true ? 'preview' : 'final-active');

  // Sort ascending by sourceZoom so layers.add() stacks lower-zoom base tiles
  // underneath higher-zoom detail tiles.
  var sortedTiles = ((Object.prototype.toString.call(tiles) === '[object Array]')) ? tiles.slice(0) : [];
  if (sortedTiles.length > 1) {
    sortedTiles.sort(function(a, b) {
      var za = (a && a.sourceZoom !== undefined ? a.sourceZoom : (a ? a.z : 0)) || 0;
      var zb = (b && b.sourceZoom !== undefined ? b.sourceZoom : (b ? b.z : 0)) || 0;
      if (za !== zb) return za - zb;
      return (Number(b && b.contentPixelSize) || 0) - (Number(a && a.contentPixelSize) || 0);
    });
  }

  for (var tileIndex = 0; tileIndex < sortedTiles.length; tileIndex++) {
    var tile = sortedTiles[tileIndex];
    var tileFile = new File(String(tile.filePath).replace(/\\/g, '/'));
    if (!tileFile.exists) continue;
    if (typeof opengeoIsAllowedTileFile === 'function' && !opengeoIsAllowedTileFile(tileFile)) {
      hError('Blocked disallowed tile path: ' + String(tile.filePath || ''));
      continue;
    }

    // z/x/y is not a unique identity after hierarchical MegaTile packing:
    // assets originating at different source zooms may collapse to the same
    // output coordinate while retaining different extents/resolutions. Keep
    // the request index in the AE layer name and the canonical placement in
    // ownership metadata. Never report a name collision as an imported tile.
    var placementIdentity = opengeoTilePlacementIdentity(tile, tileIndex);
    var tileName = tileTypePrefix + sourcePrefix + tileIndex + '_' + tile.z + '_' + tile.x + '_' + tile.y;

    var footageItem = null;
    try {
      footageItem = app.project.importFile(new ImportOptions(tileFile));
      footageItem.parentFolder = data.isPreview === true ? folders.previewTiles : folders.finalTiles;
    } catch (importError) {
      hError('Import failed for tile ' + tileName + ': ' + importError.toString());
      continue;
    }
    if (!footageItem) continue;

    var tileLayer = mapComp.layers.add(footageItem);
    tileLayer.name = tileName;
    if (isPreviewStaging) tileLayer.enabled = false;
    tileLayer.threeDLayer = true;
    var worldTileSize = MAP_SIZE / Math.pow(2, tile.z);
    var tileGeometry = opengeoResolveTileGeometry(tile, footageItem, worldTileSize);
    var tileOwnershipExtra = opengeoTileGeometryExtra(
      placementIdentity, tileGeometry.contentPixels, tileGeometry.gutterPixels, tile.z
    );
    footageItem.comment = opengeoOwnershipComment(data.documentId || 'legacy', ownershipRole, revision, tileOwnershipExtra);
    tileLayer.comment = opengeoOwnershipComment(data.documentId || 'legacy', ownershipRole, revision, tileOwnershipExtra);
    var anchorVal = (tileGeometry.anchorOffset !== undefined) ? tileGeometry.anchorOffset : tileGeometry.gutterPixels;
    opengeoTransformProp(tileLayer, 'ADBE Anchor Point', 'Anchor Point').setValue([anchorVal, anchorVal, 0]);
    tileLayer.parent = mapPivot;
    opengeoTransformProp(tileLayer, 'ADBE Position', 'Position').setValue([tile.x * worldTileSize, tile.y * worldTileSize, 0]);
    // The client writes a one-pixel edge-extruded gutter. It overlaps only
    // duplicated edge texels while this exact scale keeps map features fixed.
    opengeoTransformProp(tileLayer, 'ADBE Scale', 'Scale').setValue([tileGeometry.exactScale, tileGeometry.exactScale, 100]);
    try {
      tileLayer.quality = LayerQuality.BEST;
      tileLayer.samplingQuality = (typeof LayerSamplingQuality !== 'undefined' && LayerSamplingQuality.BICUBIC)
        ? LayerSamplingQuality.BICUBIC
        : LayerSamplingQuality.BILINEAR;
    } catch (qualityError) {
      /* quality fallback */
    }
    try {
      var hasActiveTransitions = !!(data.zoomTransitions && data.zoomTransitions.length > 0);
      if (!hasActiveTransitions && tileGeometry.gutterPixels === 0) {
        tileLayer.blendingMode = BlendingMode.ALPHA_ADD;
      } else {
        tileLayer.blendingMode = BlendingMode.NORMAL;
      }
    } catch (blendError) {
      try { tileLayer.blendingMode = BlendingMode.NORMAL; } catch (_ignore) {}
    }
    importedCount++;
  }
  return importedCount;
}

// Register tile import helpers on $._opengeo namespace
$._opengeo.tiles = {
  tilePlacementIdentity: opengeoTilePlacementIdentity,
  importCompositionTiles: opengeoImportCompositionTiles
};
