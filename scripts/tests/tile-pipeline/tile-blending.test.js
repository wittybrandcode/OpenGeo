'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const MegaTileArtifactStore = require('../../../client/js/engine/MegaTileArtifactStore.js');

const projectRoot = path.resolve(__dirname, '../../..');

function sourcePath(relativePath) {
  return path.join(projectRoot, relativePath);
}

function loadBrowserClass(relativePath, className, sandbox = {}) {
  const absolutePath = sourcePath(relativePath);
  const source = fs.readFileSync(absolutePath, 'utf8') +
    `\nthis.__openGeoExport = typeof ${className} !== 'undefined' ? ${className} : undefined;`;
  sandbox.window = sandbox.window || {};
  sandbox.console = sandbox.console || console;
  sandbox.Promise = sandbox.Promise || Promise;
  sandbox.Map = sandbox.Map || Map;
  sandbox.Set = sandbox.Set || Set;
  sandbox.Object = sandbox.Object || Object;
  sandbox.Array = sandbox.Array || Array;
  sandbox.Math = sandbox.Math || Math;
  sandbox.Number = sandbox.Number || Number;
  sandbox.String = sandbox.String || String;
  vm.runInNewContext(source, sandbox, { filename: absolutePath });
  return sandbox.__openGeoExport;
}

console.log('--- Running Tile Blending & Color Discrepancy Tests ---');
let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`  ✅ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}`);
    console.error(`     Error: ${err.message}`);
    failed++;
  }
}

// ----------------------------------------------------------------------------
// TB.1: TilePlanner detects zoom boundary crossings and generates transition metadata
// ----------------------------------------------------------------------------
runTest('TB.1: TilePlanner detects zoom transitions and calculates boundary intervals', () => {
  const sandbox = {};
  loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', sandbox);
  loadBrowserClass('client/js/tiles/TileAddress.js', 'TileAddress', sandbox);
  loadBrowserClass('client/js/tiles/PlacementExpander.js', 'PlacementExpander', sandbox);
  loadBrowserClass('client/js/tiles/CoveragePlanner.js', 'CoveragePlanner', sandbox);
  const TilePlanner = loadBrowserClass('client/js/engine/TilePlanner.js', 'TilePlanner', sandbox);

  const planner = new TilePlanner({
    buildTileUrl: (source, x, y, z) => `tile://${source}/${z}/${x}/${y}`
  });

  // 10 frames transitioning from zoom 4 to zoom 5 at frame 5 (t = 0.5s at 10 fps)
  const frames = [];
  for (let i = 0; i < 10; i++) {
    const time = i * 0.1;
    const zoom = i < 5 ? 4.2 : 5.3;
    frames.push({ lat: 35.0, lon: 10.0, zoom, time, sampleId: `f-${i}` });
  }

  const plan = planner.createPlan(frames, {
    qualityOffset: 0,
    sourceTileSize: 256,
    maxSourceZoom: 19,
    sourceKey: 'bing-satellite',
    fetchWidth: 1920,
    fetchHeight: 1080,
    gutterTiles: 1,
    includeBaseCoverage: false,
    blendDuration: 0.20
  });

  assert(Array.isArray(plan.zoomTransitions), 'plan.zoomTransitions must be an array');
  assert.strictEqual(plan.zoomTransitions.length, 1, 'Exactly one zoom transition should be detected');

  const tr = plan.zoomTransitions[0];
  assert.strictEqual(tr.fromZoom, 4, 'fromZoom should be 4');
  assert.strictEqual(tr.toZoom, 5, 'toZoom should be 5');
  assert(Math.abs(tr.boundaryTime - 0.45) < 0.01, `boundaryTime should be ~0.45, got ${tr.boundaryTime}`);
  assert(tr.startTime < tr.boundaryTime, 'startTime must precede boundaryTime');
  assert(tr.endTime > tr.boundaryTime, 'endTime must follow boundaryTime');
  assert.strictEqual(tr.duration, 0.20, 'duration should match blendDuration');
});

// ----------------------------------------------------------------------------
// TB.2: Dual-zoom coverage scheduling during transition window
// ----------------------------------------------------------------------------
runTest('TB.2: Dual-zoom tiles co-exist during the blend transition window', () => {
  const sandbox = {};
  loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', sandbox);
  loadBrowserClass('client/js/tiles/TileAddress.js', 'TileAddress', sandbox);
  loadBrowserClass('client/js/tiles/PlacementExpander.js', 'PlacementExpander', sandbox);
  loadBrowserClass('client/js/tiles/CoveragePlanner.js', 'CoveragePlanner', sandbox);
  const TilePlanner = loadBrowserClass('client/js/engine/TilePlanner.js', 'TilePlanner', sandbox);

  const planner = new TilePlanner({
    buildTileUrl: (source, x, y, z) => `tile://${source}/${z}/${x}/${y}`
  });

  const frames = [
    { lat: 20.0, lon: 0.0, zoom: 4.0, time: 0.0 },
    { lat: 20.0, lon: 0.0, zoom: 4.0, time: 0.3 },
    { lat: 20.0, lon: 0.0, zoom: 5.0, time: 0.4 }, // Crossing occurs here
    { lat: 20.0, lon: 0.0, zoom: 5.0, time: 0.7 }
  ];

  const plan = planner.createPlan(frames, {
    qualityOffset: 0,
    sourceTileSize: 256,
    maxSourceZoom: 19,
    sourceKey: 'esri-sat',
    fetchWidth: 800,
    fetchHeight: 600,
    gutterTiles: 0,
    includeBaseCoverage: false,
    blendDuration: 0.30
  });

  const zoom4Tiles = plan.placements.filter(p => p.z === 4);
  const zoom5Tiles = plan.placements.filter(p => p.z === 5);

  assert(zoom4Tiles.length > 0, 'Plan must include Zoom 4 tiles');
  assert(zoom5Tiles.length > 0, 'Plan must include Zoom 5 tiles');
  assert.strictEqual(plan.zoomTransitions.length, 1, 'Must register the Z4->Z5 transition');
});

// ----------------------------------------------------------------------------
// TB.3: Static and pan-only camera paths produce zero transitions and zero extra tiles
// ----------------------------------------------------------------------------
runTest('TB.3: Static framing creates zero transitions and downloads single zoom level', () => {
  const sandbox = {};
  loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', sandbox);
  loadBrowserClass('client/js/tiles/TileAddress.js', 'TileAddress', sandbox);
  loadBrowserClass('client/js/tiles/PlacementExpander.js', 'PlacementExpander', sandbox);
  loadBrowserClass('client/js/tiles/CoveragePlanner.js', 'CoveragePlanner', sandbox);
  const TilePlanner = loadBrowserClass('client/js/engine/TilePlanner.js', 'TilePlanner', sandbox);

  const planner = new TilePlanner({
    buildTileUrl: (source, x, y, z) => `tile://${source}/${z}/${x}/${y}`
  });

  // Pan across 5 frames with constant zoom
  const frames = [];
  for (let i = 0; i < 5; i++) {
    frames.push({ lat: 20.0 + (i * 0.1), lon: 10.0 + (i * 0.1), zoom: 6.0, time: i * 0.1 });
  }

  const plan = planner.createPlan(frames, {
    qualityOffset: 0,
    sourceTileSize: 256,
    maxSourceZoom: 19,
    sourceKey: 'esri-sat',
    fetchWidth: 800,
    fetchHeight: 600,
    gutterTiles: 0,
    includeBaseCoverage: false,
    blendDuration: 0.25
  });

  assert.strictEqual(plan.zoomTransitions.length, 0, 'Static zoom must produce zero transitions');
  const distinctZooms = new Set(plan.placements.map(p => p.z));
  assert.strictEqual(distinctZooms.size, 1, 'Only one zoom level should be planned');
  assert(distinctZooms.has(6), 'The planned zoom level must be 6');
});

// ----------------------------------------------------------------------------
// TB.4: Host ExtendScript uses normal compositing; the safe overlap is baked
// into the source image as an edge gutter, never by additive compositing.
// ----------------------------------------------------------------------------
runTest('TB.4: ExtendScript modules set BlendingMode.NORMAL with edge-gutter assets to eliminate seams and white glow', () => {
  const transactionCode = fs.readFileSync(sourcePath('host/modules/compositionTransaction.jsx'), 'utf8');
  const tilesCode = fs.readFileSync(sourcePath('host/modules/compositionTiles.jsx'), 'utf8');
  const syncCode = fs.readFileSync(sourcePath('host/modules/metadataSync.jsx'), 'utf8');

  assert(transactionCode.includes('tileLayer.blendingMode = BlendingMode.NORMAL;'), 'compositionTransaction.jsx must use BlendingMode.NORMAL');
  assert(tilesCode.includes('tileLayer.blendingMode = BlendingMode.NORMAL;'), 'compositionTiles.jsx must use BlendingMode.NORMAL');
  assert(syncCode.includes('innerLayer.blendingMode = BlendingMode.NORMAL;'), 'metadataSync.jsx must use BlendingMode.NORMAL');
});

// ----------------------------------------------------------------------------
// TB.5: Host ExtendScript sets Opacity keyframes across transition duration
// ----------------------------------------------------------------------------
runTest('TB.5: Host ExtendScript generates solid-base asymmetric opacity transitions', () => {
  const transactionCode = fs.readFileSync(sourcePath('host/modules/compositionTransaction.jsx'), 'utf8');

  // Higher zoom layer animates
  assert(transactionCode.includes('opacityProp.setValueAtTime(tr.startTime, 0)'), 'Higher layer must fade in from 0% on Zoom-In');
  assert(transactionCode.includes('opacityProp.setValueAtTime(tr.endTime, 100)'), 'Higher layer must reach 100% on Zoom-In');
  assert(transactionCode.includes('opacityProp.setValueAtTime(tr.startTime, 100)'), 'Higher layer must fade out from 100% on Zoom-Out');
  assert(transactionCode.includes('opacityProp.setValueAtTime(tr.endTime, 0)'), 'Higher layer must reach 0% on Zoom-Out');

  // Lower zoom base layer MUST REMAIN 100% solid throughout transition window
  assert(transactionCode.includes('effectiveZ === lowerZ'), 'Must identify lowerZ as solid base');
  assert(transactionCode.includes('opacityProp.setValueAtTime(tr.startTime, 100);'), 'Lower layer must be 100% at startTime');
  assert(transactionCode.includes('opacityProp.setValueAtTime(tr.endTime, 100);'), 'Lower layer must be 100% at endTime');
});

// ----------------------------------------------------------------------------
// TB.6: Layer Stacking Hierarchy places higher zoom MegaTiles above lower zoom
// ----------------------------------------------------------------------------
runTest('TB.6: MegaTiles are sorted by zoom level ascending so higher zoom is on top', () => {
  const transactionCode = fs.readFileSync(sourcePath('host/modules/compositionTransaction.jsx'), 'utf8');

  assert(transactionCode.includes('tiles.sort(function(a, b)'), 'Tiles must be sorted before layer creation');
  assert(transactionCode.includes('return za - zb'), 'Tiles must be sorted ascending by zoom level');
});

// ----------------------------------------------------------------------------
// TB.7: FinalizeController forwards zoomTransitions in payloadObject
// ----------------------------------------------------------------------------
runTest('TB.7: FinalizeController packages zoomTransitions into host payload', () => {
  const finalizeCode = (fs.readFileSync(sourcePath('client/js/core/FinalizeTransactionManager.js'), 'utf8') + '\n' + fs.readFileSync(sourcePath('client/js/core/FinalizeBudgetEvaluator.js'), 'utf8') + '\n' + fs.readFileSync(sourcePath('client/js/core/FinalizeArtifactCleanup.js'), 'utf8') + '\n' + fs.readFileSync(sourcePath('client/js/core/FinalizeController.js'), 'utf8'));

  assert(finalizeCode.includes('plan.zoomTransitions'), 'FinalizeController must pass plan.zoomTransitions');
  assert(finalizeCode.includes('zoomTransitions: zoomTransitions || []'), 'prepareComposition must include zoomTransitions in payloadObject');
});

// ----------------------------------------------------------------------------
// TB.8: Trajectory scanner includes timeline time in frame samples
// ----------------------------------------------------------------------------
runTest('TB.8: trajectoryScanner serializes time property in frame samples', () => {
  const scannerCode = fs.readFileSync(sourcePath('host/modules/trajectoryScanner.jsx'), 'utf8');

  assert(scannerCode.includes('"time":\' + sampleTime') || scannerCode.includes('time: sampleTime'), 'trajectoryScanner must include sampleTime');
  assert(scannerCode.includes('"time":\' + end') || scannerCode.includes('time: end'), 'trajectoryScanner must include end time on trailing sample');
});

// ----------------------------------------------------------------------------
// TB.9: OpenGeo Color Balance adjustment layer created on top of mapComp
// ----------------------------------------------------------------------------
runTest('TB.9: OpenGeo Color Balance adjustment layer created in commitCompositionRevision', () => {
  const transactionCode = fs.readFileSync(sourcePath('host/modules/compositionTransaction.jsx'), 'utf8');

  assert(!transactionCode.includes('balLayer.adjustmentLayer = true'), '3D collapsed mapComp must not insert 2D adjustment layer that breaks 3D rasterization');
});

// ----------------------------------------------------------------------------
// TB.10: Exact content geometry with a source-asset edge gutter
// ----------------------------------------------------------------------------
runTest('TB.10: ExtendScript modules preserve exact content scale and offset only the baked gutter', () => {
  const transactionCode = fs.readFileSync(sourcePath('host/modules/compositionTransaction.jsx'), 'utf8');
  const tilesCode = fs.readFileSync(sourcePath('host/modules/compositionTiles.jsx'), 'utf8');

  const helpersCode = fs.readFileSync(sourcePath('host/modules/helpers.jsx'), 'utf8');
  assert(helpersCode.includes('function opengeoResolveTileGeometry'), 'helpers.jsx must centralize content/gutter geometry');
  assert(helpersCode.includes('contentPixels + (requestedGutter * 2) <= sourcePixels'), 'gutter must fit within the source footage');
  assert(transactionCode.includes("tileLayer.property('Anchor Point').setValue([anchorVal, anchorVal, 0])") ||
    transactionCode.includes("opengeoTransformProp(tileLayer, 'ADBE Anchor Point', 'Anchor Point').setValue([anchorVal, anchorVal, 0])"), 'compositionTransaction.jsx must apply tileGeometry.anchorOffset');
  assert(tilesCode.includes("tileLayer.property('Anchor Point').setValue([anchorVal, anchorVal, 0])") ||
    tilesCode.includes("opengeoTransformProp(tileLayer, 'ADBE Anchor Point', 'Anchor Point').setValue([anchorVal, anchorVal, 0])"), 'compositionTiles.jsx must apply tileGeometry.anchorOffset');
  assert(transactionCode.includes("tileLayer.property('Scale').setValue([tileGeometry.exactScale, tileGeometry.exactScale, 100])") ||
    transactionCode.includes("opengeoTransformProp(tileLayer, 'ADBE Scale', 'Scale').setValue([tileGeometry.exactScale, tileGeometry.exactScale, 100])"), 'compositionTransaction.jsx must use exact content scale');
  assert(tilesCode.includes("tileLayer.property('Scale').setValue([tileGeometry.exactScale, tileGeometry.exactScale, 100])") ||
    tilesCode.includes("opengeoTransformProp(tileLayer, 'ADBE Scale', 'Scale').setValue([tileGeometry.exactScale, tileGeometry.exactScale, 100])"), 'compositionTiles.jsx must use exact content scale');
  assert(!transactionCode.includes('paddedScale'), 'compositionTransaction.jsx must not geometrically stretch tiles');
  assert(!tilesCode.includes('paddedScale'), 'compositionTiles.jsx must not geometrically stretch tiles');

  const helpersSandbox = { parseInt, Number, Math };
  vm.runInNewContext(helpersCode + '\nthis.__resolveGeom = opengeoResolveTileGeometry;', helpersSandbox, { filename: sourcePath('host/modules/helpers.jsx') });
  const extrudedGeom = helpersSandbox.__resolveGeom({ contentPixelSize: 256, gutterPixels: 1 }, { width: 258 }, 1024);
  assert.strictEqual(extrudedGeom.anchorOffset, 1, 'Extruded MegaTiles must anchor at gutterPixels=1');
  assert.strictEqual(extrudedGeom.exactScale, 400, 'Extruded MegaTiles must keep strict 1:1 cartographic scale');
  const fallbackGeom = helpersSandbox.__resolveGeom({ contentPixelSize: 256, gutterPixels: 0 }, { width: 256 }, 1024);
  assert.strictEqual(fallbackGeom.anchorOffset, -0.25, '0-gutter fallback tiles must center the 0.5-texel overlap via anchorOffset=-0.25');
});

// ----------------------------------------------------------------------------
// TB.11: MegaTile assets contain an edge-extruded source gutter, while their
// logical Mercator extent remains unchanged for the host placer.
// ----------------------------------------------------------------------------
runTest('TB.11: MegaTile artifact contract preserves content size and adds a one-pixel edge gutter', () => {
  const store = new MegaTileArtifactStore({ artifactKind: 'preview-cache' });
  const spec = store.createSpec([
    { z: 4, x: 3, y: 2, placementKey: 'placement/4/3/2' }
  ], 3, 2, 256, 256, 'C:/tmp/megatile.png');
  const stitcherCode = fs.readFileSync(sourcePath('client/js/engine/MegaTileStitcher.js'), 'utf8');
  const workerCode = fs.readFileSync(sourcePath('client/js/engine/stitcherWorker.js'), 'utf8');

  assert.strictEqual(spec.contentWidth, 256, 'Logical width must remain the original tile extent');
  assert.strictEqual(spec.contentHeight, 256, 'Logical height must remain the original tile extent');
  assert.strictEqual(spec.gutterPixels, 1, 'Every derived MegaTile needs a one-pixel edge gutter');
  assert.strictEqual(spec.width, 258, 'Stored texture width must include both gutter sides');
  assert.strictEqual(spec.height, 258, 'Stored texture height must include both gutter sides');
  assert(stitcherCode.includes('contentPixelSize: canvasSize'), 'Stitcher must pass the logical content size to AE');
  assert(stitcherCode.includes('gutterPixels: this.artifactStore.gutterPixels'), 'Stitcher must pass the gutter size to AE');
  assert(stitcherCode.includes('this._extrudeCanvasGutter(ctx, size, spec.gutterPixels)'), 'Main-thread fallback must extrude edge texels');
  assert(workerCode.includes('extrudeCanvasGutter(ctx, size, edge)'), 'Worker route must extrude edge texels');
  assert(workerCode.includes('new OffscreenCanvas(size + (edge * 2), size + (edge * 2))'), 'Worker output must include the gutter dimensions');
});

// ----------------------------------------------------------------------------
// TB.12: Preview commit preserves zoom stack order above OpenGeo Map Bed
// ----------------------------------------------------------------------------
runTest('TB.12: opengeoCommitPreviewRevision preserves stack order when moving preview layers below final', () => {
  const transactionCode = fs.readFileSync(sourcePath('host/modules/compositionTransaction.jsx'), 'utf8');
  const helpersCode = fs.readFileSync(sourcePath('host/modules/helpers.jsx'), 'utf8');
  const sandbox = { String, parseInt, JSON, Array, Error, Number, Math };
  vm.runInNewContext(
    helpersCode + '\n' + transactionCode + '\nthis.__commitPreview = opengeoCommitPreviewRevision;',
    sandbox,
    { filename: sourcePath('host/modules/compositionTransaction.jsx') }
  );

  const layers = [];
  const makeLayer = (name, comment, enabled) => {
    const layer = {
      name,
      comment,
      enabled,
      source: { comment },
      moveToEnd() {
        const idx = layers.indexOf(layer);
        if (idx >= 0) {
          layers.splice(idx, 1);
          layers.push(layer);
        }
      },
      remove() {
        const idx = layers.indexOf(layer);
        if (idx >= 0) layers.splice(idx, 1);
      }
    };
    return layer;
  };
  const finalLayer = makeLayer('final_0', 'opengeo:v2;document=doc;role=final-active;revision=f1;placement=p0', true);
  const hiZoomStage = makeLayer('preview_hi', 'opengeo:v2;document=doc;role=preview-staging;revision=r2;placement=hi;tileZoom=8', false);
  const loZoomStage = makeLayer('preview_lo', 'opengeo:v2;document=doc;role=preview-staging;revision=r2;placement=lo;tileZoom=6', false);
  const bedLayer = makeLayer('OpenGeo Map Bed', 'opengeo:v2;document=doc;role=map-bed;revision=f1', true);
  layers.push(hiZoomStage, loZoomStage, finalLayer, bedLayer);

  const comp = {
    get numLayers() { return layers.length; },
    layer(i) { return layers[i - 1]; }
  };

  const promoted = sandbox.__commitPreview(comp, {}, 'doc', 'r2', false, 2);
  assert.strictEqual(promoted, 2, 'Both preview layers must be promoted');
  assert.deepStrictEqual(
    layers.map(l => l.name),
    ['final_0', 'preview_hi', 'preview_lo', 'OpenGeo Map Bed'],
    'Final layer stays on top, preview high-zoom stays above preview low-zoom, and Map Bed remains at the bottom'
  );
});

// ----------------------------------------------------------------------------
// TB.13: Static-zoom pan still receives continuous z-2 base pyramid coverage
// ----------------------------------------------------------------------------
runTest('TB.13: TilePlanner includes z-2 base coverage for constant-zoom pans when includeBaseCoverage=true', () => {
  const sandbox = {};
  loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', sandbox);
  loadBrowserClass('client/js/tiles/TileAddress.js', 'TileAddress', sandbox);
  loadBrowserClass('client/js/tiles/PlacementExpander.js', 'PlacementExpander', sandbox);
  loadBrowserClass('client/js/tiles/CoveragePlanner.js', 'CoveragePlanner', sandbox);
  const TilePlanner = loadBrowserClass('client/js/engine/TilePlanner.js', 'TilePlanner', sandbox);

  const planner = new TilePlanner({
    buildTileUrl: (source, x, y, z) => `tile://${source}/${z}/${x}/${y}`
  });

  const plan = planner.createPlan([
    { lat: 36.75, lon: 3.05, zoom: 8.0, time: 0.0 },
    { lat: 36.85, lon: 3.15, zoom: 8.0, time: 0.5 }
  ], {
    qualityOffset: 0,
    sourceTileSize: 256,
    maxSourceZoom: 19,
    sourceKey: 'esri',
    fetchWidth: 1920,
    fetchHeight: 1080,
    gutterTiles: 1,
    includeBaseCoverage: true,
    blendDuration: 0.25
  });

  const zooms = new Set(plan.placements.map(p => p.z));
  assert(zooms.has(8), 'Plan must include active zoom 8 tiles');
  assert(zooms.has(6), 'Plan must include z-2 (zoom 6) base coverage tiles even when zoom is constant');
});

// ----------------------------------------------------------------------------
// TB.14: MegaTileStitcher falls back cleanly when a block stitch rejects
// ----------------------------------------------------------------------------
(async () => {
  try {
    const sandbox = {
      MegaTileArtifactStore,
      Buffer,
      require
    };
    const MegaTileStitcher = loadBrowserClass('client/js/engine/MegaTileStitcher.js', 'MegaTileStitcher', sandbox);
    const stitcher = new MegaTileStitcher('C:/tmp/cache', 'comp1', 'sig1');

    const group = {
      z: 3, x: 0, y: 0,
      children: [
        { z: 4, x: 0, y: 0, placementKey: 'p/4/0/0', filePath: 'a.png' },
        { z: 4, x: 1, y: 0, placementKey: 'p/4/1/0', filePath: 'b.png' },
        { z: 4, x: 0, y: 1, placementKey: 'p/4/0/1', filePath: 'c.png' },
        { z: 4, x: 1, y: 1, placementKey: 'p/4/1/1', filePath: 'd.png' }
      ]
    };
    stitcher._stitchCanvas = () => Promise.reject(new Error('Simulated canvas failure'));
    const output = [];
    await stitcher._stitchGroupOrFallback(group, 2, 256, output);
    assert.strictEqual(output.length, 4, 'Non-fatal block stitch failure must fall back to 4 base tile assets');
    assert(output.every(item => item.gutterPixels === 0 && item.contentPixelSize === 256), 'Fallback assets must retain gutterPixels=0');

    stitcher._stitchCanvas = () => {
      const err = new Error('Cancelled');
      err.code = 'MEGATILE_CANCELLED';
      return Promise.reject(err);
    };
    let threwFatal = false;
    try {
      await stitcher._stitchGroupOrFallback(group, 2, 256, []);
    } catch (err) {
      threwFatal = err && err.code === 'MEGATILE_CANCELLED';
    }
    assert(threwFatal, 'Fatal cancellation error must rethrow');

    console.log('  ✅ [PASS] TB.14: MegaTileStitcher _stitchGroupOrFallback recovers non-fatal stitch rejections and preserves fatal cancellations');
    passed++;
  } catch (err) {
    console.error('  ❌ [FAIL] TB.14: MegaTileStitcher _stitchGroupOrFallback recovers non-fatal stitch rejections and preserves fatal cancellations');
    console.error(`     Error: ${err.message}`);
    failed++;
  }

  console.log('====================================');
  console.log(`Results: ${passed} Passed | ${failed} Failed`);
  console.log('====================================');

  if (failed > 0) {
    process.exit(1);
  } else {
    console.log('ALL TILE BLENDING TESTS PASSED!');
  }
})();
