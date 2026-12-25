'use strict';

/**
 * OpenGeo Regression Suite: Universal 3-Tier Zero-Rebuild Live Sync Engine
 * Verifies:
 *  1. RouteArcModal._canLivePatchExistingRoute + _computeRoutePatchDiff
 *  2. PathStudioModal._canLivePatch + _computePathPatchDiff
 *  3. FeatureLivePatchBridge.patchRouteLive & patchPathLive payload forwarding
 *  4. LivePropertyPatcher coalescing + setRebuildNeeded / isRebuildNeeded telemetry
 *  5. GeoJSON subset-safe live-patch check in separate mode
 *  6. Host ExtendScript ES3 / pure-ASCII / zero layer.remove() contract checks
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '../../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

function loadGlobal(rel, sandbox) {
  vm.runInNewContext(read(rel), sandbox, { filename: rel });
}

async function main() {
  console.log('--- OpenGeo Universal Live Sync Test Suite ---');

  // 1. LivePropertyPatcher telemetry & rebuild-needed state
  const lpBox = { module: { exports: {} }, exports: {}, window: {}, setTimeout, clearTimeout };
  lpBox.global = lpBox;
  const emitted = [];
  lpBox.globalEventBus = { emit: (ev, data) => emitted.push({ ev, data }) };
  loadGlobal('client/js/core/LivePropertyPatcher.js', lpBox);
  const { LivePropertyPatcher } = lpBox.module.exports;

  await test('LivePropertyPatcher tracks rebuildNeeded per channel and emits state', () => {
    const lp = new LivePropertyPatcher({ debounceMs: 5, storage: null });
    assert.strictEqual(lp.isRebuildNeeded(), false);
    lp.setRebuildNeeded('route:r1', true);
    assert.strictEqual(lp.isRebuildNeeded('route:r1'), true);
    assert.strictEqual(lp.isRebuildNeeded('path:p1'), false);
    assert.strictEqual(lp.isRebuildNeeded(), true);
    assert.ok(emitted.some(e => e.ev === 'studio:liveSyncState' && e.data.rebuildNeeded === true));
    lp.cancel('route:r1');
    assert.strictEqual(lp.isRebuildNeeded('route:r1'), false);
    assert.strictEqual(lp.isRebuildNeeded(), false);
  });

  await test('LivePropertyPatcher clearAllRebuildNeeded resets all channels', () => {
    const lp = new LivePropertyPatcher({ debounceMs: 5, storage: null });
    lp.setRebuildNeeded('route:a', true);
    lp.setRebuildNeeded('path:b', true);
    lp.clearAllRebuildNeeded();
    assert.strictEqual(lp.isRebuildNeeded(), false);
  });

  // 2. RouteArcModal _canLivePatchExistingRoute + _computeRoutePatchDiff
  const rBox = {
    module: { exports: {} }, exports: {}, window: {}, console, Math, Number, String, Boolean, Array, Object, JSON,
    setTimeout, clearTimeout, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}
  };
  rBox.global = rBox;
  loadGlobal('client/js/ui/route-studio/RouteDomBinder.js', rBox);
  loadGlobal('client/js/ui/RouteArcModal.js', rBox);
  const RouteArcModal = rBox.window.RouteArcModal;
  Object.assign(RouteArcModal.prototype, rBox.window.RouteDomBinder);

  const baseRoute = {
    startLat: 36.75, startLng: 3.05, endLat: 48.85, endLng: 2.35,
    arcMode: 'curved2d', lineStyle: 'solid', strokeCap: 'round', strokeJoin: 'round',
    groundShadow: false, taperEnabled: false, casingEnabled: false, glowEnabled: false,
    gradientStroke: true, trackPathNull: true, animateReveal: true,
    easing: 'easeInOut', trailMode: 'draw', cometLength: 28,
    showDistanceCounter: true, distanceUnit: 'km', headStyle: 'arrow',
    labelStyle: 'pill', showStartDisc: true, showEndDisc: true,
    showStartLabel: true, showEndLabel: true, startDiscStyle: 'dot-ring', endDiscStyle: 'pulse'
  };

  await test('RouteArcModal allows live patch on Tier-1 & Tier-2 changes (coords, strokes, head, disc, timing, line<->curved2d)', () => {
    const m = Object.create(RouteArcModal.prototype);
    m._loadedEditSnapshot = JSON.parse(JSON.stringify(baseRoute));
    m.state = Object.assign({}, baseRoute, {
      startLat: 35.69, startLng: -0.63, endLat: 51.5, endLng: -0.12,
      arcMode: 'line', lineStyle: 'dashed', strokeCap: 'butt', strokeJoin: 'bevel',
      taperEnabled: true, casingEnabled: true, glowEnabled: true, gradientStroke: false,
      groundShadow: true, headStyle: 'plane', startDiscStyle: 'ring', endDiscStyle: 'target',
      animateReveal: false, easing: 'linear', trailMode: 'comet', distanceUnit: 'mi'
    });
    assert.strictEqual(m._canLivePatchExistingRoute({ hostPresent: true }), true);
    const diff = m._computeRoutePatchDiff(m._loadedEditSnapshot, m.state);
    assert.strictEqual(diff.geometryChanged, true);
    assert.strictEqual(diff.startDiscStyleChanged, true);
    assert.strictEqual(diff.endDiscStyleChanged, true);
    assert.strictEqual(diff.animateRevealChanged, true);
  });

  await test('RouteArcModal forces rebuild only on incompatible structural rig changes', () => {
    const m = Object.create(RouteArcModal.prototype);
    m._loadedEditSnapshot = JSON.parse(JSON.stringify(baseRoute));
    m.state = Object.assign({}, baseRoute, { arcMode: 'arch3d' });
    assert.strictEqual(m._canLivePatchExistingRoute({ hostPresent: true }), false);

    m.state = Object.assign({}, baseRoute, { labelStyle: 'plain' });
    assert.strictEqual(m._canLivePatchExistingRoute({ hostPresent: true }), false);

    m._loadedEditSnapshot = Object.assign({}, baseRoute, { trackPathNull: false, headStyle: 'none', showDistanceCounter: false });
    m.state = Object.assign({}, baseRoute, { headStyle: 'plane' });
    assert.strictEqual(m._canLivePatchExistingRoute({ hostPresent: true }), false);
  });

  // 3. PathStudioModal _canLivePatch + _computePathPatchDiff
  const pBox = {
    module: { exports: {} }, exports: {}, window: {}, console, Math, Number, String, Boolean, Array, Object, JSON,
    setTimeout, clearTimeout, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}
  };
  pBox.global = pBox;
  loadGlobal('client/js/ui/path-studio/PathStudioModal.js', pBox);
  const PathStudioModal = pBox.window.PathStudioModal;

  const basePath = {
    smoothing: 50, lineStyle: 'double-road', strokeCap: 'round', strokeJoin: 'round',
    guideLineEnabled: true, casingEnabled: true, glowEnabled: false, gradientStroke: false,
    vehicleStyle: 'car', orientationMode: 'top-down', trackPathNull: true,
    showDistanceCounter: true, labelStyle: 'pill', animateReveal: true, animateStops: true,
    dwellAtStops: true, revealDuration: 5, easing: 'easeInOut', trailMode: 'draw',
    nodes: [
      { id: 'n0', lat: 36.75, lng: 3.05, isStop: true, pauseSec: 0, discStyle: 'dot-ring', showDisc: true, showLabel: true },
      { id: 'n1', lat: 36.4, lng: 2.8, isStop: false, pauseSec: 0, handleMode: 'auto', inHandle: null, outHandle: null },
      { id: 'n2', lat: 35.69, lng: -0.63, isStop: true, pauseSec: 0, discStyle: 'pulse', showDisc: true, showLabel: true }
    ]
  };

  await test('PathStudioModal allows live patch on node drags, Bezier handles, via add/remove, strokes, vehicle swap, timing', () => {
    const m = Object.create(PathStudioModal.prototype);
    m._loadedEditSnapshot = JSON.parse(JSON.stringify(basePath));
    m.state = JSON.parse(JSON.stringify(basePath));
    m.state.nodes[0].lat = 36.78;
    m.state.nodes[1].inHandle = [0.05, 0.02];
    m.state.nodes.splice(2, 0, { id: 'nVia', lat: 36.1, lng: 1.3, isStop: false, pauseSec: 0 });
    m.state.nodes[3].discStyle = 'location';
    Object.assign(m.state, {
      smoothing: 80, lineStyle: 'dashed', strokeCap: 'butt', strokeJoin: 'miter',
      casingEnabled: false, glowEnabled: true, gradientStroke: true, guideLineEnabled: false,
      vehicleStyle: 'truck', orientationMode: 'side-flip', revealDuration: 8, easing: 'easeOut'
    });
    assert.strictEqual(m._canLivePatch({ hostPresent: true }), true);
    const diff = m._computePathPatchDiff(m._loadedEditSnapshot, m.state);
    assert.strictEqual(diff.geometryChanged, true);
    assert.strictEqual(diff.timingChanged, true);
    assert.strictEqual(diff.vehicleStyleChanged, true);
    assert.strictEqual(diff.orientationModeChanged, true);
    assert.deepStrictEqual(diff.discStyleChangedFlags, [false, true]);
  });

  await test('PathStudioModal forces rebuild when stop count changes or vehicle added from none', () => {
    const m = Object.create(PathStudioModal.prototype);
    m._loadedEditSnapshot = JSON.parse(JSON.stringify(basePath));
    m.state = JSON.parse(JSON.stringify(basePath));
    m.state.nodes[1].isStop = true; // 2 stops -> 3 stops
    assert.strictEqual(m._canLivePatch({ hostPresent: true }), false);

    m._loadedEditSnapshot = Object.assign({}, basePath, { vehicleStyle: 'none' });
    m.state = Object.assign({}, basePath, { vehicleStyle: 'car' });
    assert.strictEqual(m._canLivePatch({ hostPresent: true }), false);
  });

  // 4. FeatureLivePatchBridge forwards Tier-1 & Tier-2 fields
  const bBox = {
    module: { exports: {} }, exports: {}, window: {}, console, Math, Number, String, Boolean, Array, Object, JSON, Date
  };
  bBox.global = bBox;
  loadGlobal('client/js/core/geometry/GeoRouteMath.js', bBox);
  loadGlobal('client/js/core/geometry/GeoPathMath.js', bBox);
  loadGlobal('client/js/core/FeatureLivePatchBridge.js', bBox);
  const bridgeMixin = bBox.window.FeatureLivePatchBridge;

  await test('FeatureLivePatchBridge.patchRouteLive forwards stroke, timing, disc/head, and geometryChanged payloads', async () => {
    const calls = [];
    const hostObj = Object.assign({
      _queueFeatureOperation: (_id, fn) => fn(),
      _assertFeatureMutationAllowed: () => {},
      _persistPayload: async () => null,
      registry: { get: () => ({ id: 'r1', hostPresent: true }), attachPreview: () => {} },
      app: { activeCompId: 1, aeBridge: { invoke: async (cmd, args) => { calls.push({ cmd, args }); return {}; } } }
    }, bridgeMixin);
    await hostObj.patchRouteLive('r1', Object.assign({}, baseRoute, { lineStyle: 'dashed', taperEnabled: true }), {
      geometryChanged: true, startDiscStyleChanged: true, endDiscStyleChanged: false, animateRevealChanged: true
    });
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].cmd, 'route.patchLive');
    const pt = calls[0].args.patch;
    assert.strictEqual(pt.lineStyle, 'dashed');
    assert.strictEqual(pt.taperEnabled, true);
    assert.strictEqual(pt.geometryChanged, true);
    assert.strictEqual(pt.startDiscStyleChanged, true);
    assert.strictEqual(pt.animateRevealChanged, true);
    assert.ok(pt.chord && Array.isArray(pt.groundRing) && pt.groundRing.length >= 2);
  });

  await test('FeatureLivePatchBridge.patchPathLive forwards road styling, vehicle, timing, and geometryChanged ring', async () => {
    const calls = [];
    const payload = bBox.window.GeoPathMath.buildPathPayload(Object.assign({}, basePath, { featureId: 'p1', referenceZoom: 5 }));
    const hostObj = Object.assign({
      _queueFeatureOperation: (_id, fn) => fn(),
      _assertFeatureMutationAllowed: () => {},
      _persistPayload: async () => null,
      registry: { get: () => ({ id: 'p1', hostPresent: true }), attachPreview: () => {} },
      app: { activeCompId: 1, aeBridge: { invoke: async (cmd, args) => { calls.push({ cmd, args }); return {}; } } }
    }, bridgeMixin);
    await hostObj.patchPathLive('p1', payload, {
      geometryChanged: true, timingChanged: true, vehicleStyleChanged: true, orientationModeChanged: true, discStyleChangedFlags: [false, true]
    });
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].cmd, 'path.patchLive');
    const pt = calls[0].args.patch;
    assert.strictEqual(pt.geometryChanged, true);
    assert.strictEqual(pt.timingChanged, true);
    assert.strictEqual(pt.vehicleStyleChanged, true);
    assert.strictEqual(pt.orientationModeChanged, true);
    assert.ok(Array.isArray(pt.ring) && pt.ring.length >= 2);
    assert.strictEqual(pt.stops[1].discStyleChanged, true);
  });

  // 5. GeoJSON subset-safe live-patch in separate mode
  const gBox = { module: { exports: {} }, exports: {}, window: {}, Set, Number, String, Boolean, Array, Object };
  gBox.global = gBox;
  loadGlobal('client/js/ui/geojson-studio/GeoJSONSidebarChoropleth.js', gBox);
  const gMixin = gBox.window.GeoJSONSidebarChoropleth;

  await test('GeoJSON allows subset toggle live-patch in separate mode but rejects new unimported region', () => {
    const m = Object.assign({
      _editingFeatureId: 'gj-1',
      _loadedStructuralSig: 'separate|1|0,1,2',
      activeMode: 'separate',
      _elements: { optSimplify: { checked: true } },
      features: [
        { rawIndex: 0, selected: true },
        { rawIndex: 1, selected: false },
        { rawIndex: 2, selected: true },
        { rawIndex: 3, selected: false }
      ],
      app: { featureRegistry: { get: () => ({ id: 'gj-1', hostPresent: true }) } }
    }, gMixin);
    assert.strictEqual(m._canGeoJSONLivePatch(), true);
    m.features[3].selected = true;
    assert.strictEqual(m._canGeoJSONLivePatch(), false);
  });

  // 6. Static ES3 / Pure ASCII / Zero Layer Deletion contracts for new Host modules
  for (const rel of [
    'host/modules/route/routeLivePatchHost.jsx',
    'host/modules/path/pathLivePatchHost.jsx',
    'host/modules/pin/spatialPinPatchHost.jsx'
  ]) {
    await test(`Host ES3 & Zero-Layer-Deletion contract: ${rel}`, () => {
      const src = read(rel);
      assert.strictEqual(/[^\x00-\x7F]/.test(src), false, `${rel} must be pure ASCII`);
      assert.strictEqual(/\b(const|let)\s+/.test(src), false, `${rel} must not use const/let`);
      assert.strictEqual(/=>/.test(src), false, `${rel} must not use arrow functions`);
      assert.strictEqual(/\blayer\.remove\s*\(|\brefs\.[a-zA-Z]+\.remove\s*\(|\bdiscLayer\.remove\s*\(|\bheadLayer\.remove\s*\(|\bvehicleLayer\.remove\s*\(/.test(src), false, `${rel} must never delete AE layers`);
    });
  }

  console.log(`\n[universal-live-sync] ALL ${passed} tests PASSED.`);
}

main().catch((err) => {
  console.error('[universal-live-sync] FAILED:', err);
  process.exit(1);
});

