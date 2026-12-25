// ============================================================================
// OpenGeo ExtendScript Host: Vector Path Builder Module
// Converts Geo coordinates into AE Shape() bezier vectors (32x vertex compression)
// ============================================================================

var $ = typeof $ !== 'undefined' ? $ : {};
$._opengeo = $._opengeo || {};
$._opengeo.vector = $._opengeo.vector || {};

(function(namespace) {
  'use strict';

  function computeLocalFrame(features) {
    if (!features || !features.length) return null;
    var minX = 1e18;
    var minY = 1e18;
    var maxX = -1e18;
    var maxY = -1e18;
    var count = 0;
    for (var i = 0; i < features.length; i++) {
      var feat = features[i];
      if (!feat || !feat.rings) continue;
      for (var r = 0; r < feat.rings.length; r++) {
        var ring = feat.rings[r];
        if (!ring || !ring.length) continue;
        for (var v = 0; v < ring.length; v++) {
          var pt = ring[v];
          if (!pt || pt.length < 2) continue;
          var x = Number(pt[0]);
          var y = Number(pt[1]);
          if (isNaN(x) || isNaN(y) || !isFinite(x) || !isFinite(y)) continue;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          count++;
        }
      }
    }
    if (!count || maxX < minX || maxY < minY) return null;
    var span = Math.max(maxX - minX, maxY - minY);
    if (span < 0.0001) return null;
    var divisor = Math.max(1 / 1024, Math.min(32, span / 2000));
    return {
      originX: (minX + maxX) / 2,
      originY: (minY + maxY) / 2,
      divisor: divisor
    };
  }

  function buildBezierShape(ringPoints, isClosed, localFrame) {
    if (!ringPoints || ringPoints.length < 2) return null;
    var vertices = [];
    var inT = [];
    var outT = [];
    var useLocal = localFrame && !isNaN(Number(localFrame.divisor)) && Number(localFrame.divisor) > 0;
    var ox = useLocal ? Number(localFrame.originX) || 0 : 0;
    var oy = useLocal ? Number(localFrame.originY) || 0 : 0;
    var div = useLocal ? Number(localFrame.divisor) : 32;
    for (var v = 0; v < ringPoints.length; v++) {
      var pt = ringPoints[v];
      if (!pt || pt.length < 2) continue;
      vertices.push([(pt[0] - ox) / div, (pt[1] - oy) / div]);
      inT.push([0, 0]);
      outT.push([0, 0]);
    }
    if (vertices.length < 2) return null;

    var shape = new Shape();
    shape.vertices = vertices;
    shape.inTangents = inT;
    shape.outTangents = outT;
    shape.closed = isClosed !== false;
    return shape;
  }

  function addPathToGroup(groupContents, ringPoints, isClosed, localFrame) {
    if (!groupContents) return null;
    var shape = buildBezierShape(ringPoints, isClosed, localFrame);
    if (!shape) return null;

    var shapePath = groupContents.addProperty("ADBE Vector Shape - Group");
    if (!shapePath) return null;
    try { shapePath.name = "Path 1"; } catch (nameErr) { /* path rename fallback */ }

    var shapeProp = shapePath.property("ADBE Vector Shape") || shapePath.property(1);
    if (shapeProp) shapeProp.setValue(shape);
    return shapePath;
  }

  namespace.pathBuilder = {
    computeLocalFrame: computeLocalFrame,
    buildBezierShape: buildBezierShape,
    addPathToGroup: addPathToGroup
  };
})($._opengeo.vector);
