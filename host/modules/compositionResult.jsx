// ============================================================================
// OpenGeo ExtendScript Host: Composition build result serialization
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};

function opengeoSerializeCompositionResult(containingComp, importedCount, tilesTotal) {
  return JSON.stringify({
    success: true,
    tilesImported: importedCount,
    tilesTotal: tilesTotal,
    compId: containingComp.id,
    compName: String(containingComp.name || '')
  });
}

// Register serialization helper on $._opengeo namespace
$._opengeo.result = {
  serializeCompositionResult: opengeoSerializeCompositionResult
};
