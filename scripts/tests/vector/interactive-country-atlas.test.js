'use strict';

/**
 * Interactive Country Atlas & Default Vector Preview Tests
 * Verifies:
 *  1. Default preview mode is 'vector' when localStorage is empty; 'raster' respected.
 *  2. PreviewController & CameraMotionCanvasView make 0 tile downloads in 'vector' mode.
 *  3. CountryHitTester resolves DZA, enclave LSO inside ZAF, antimeridian FJI, and ocean null.
 *  4. CountryHighlightLayer supports hover, single/additive selection & backward compatibility.
 *  5. InputHandler fires Shift/Ctrl+Click with modifiers while Shift+Drag stays 3D Tilt.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const vm = require('vm');
const root = path.resolve(__dirname, '..', '..', '..');
const MercatorProjection = require(path.join(root, 'client/js/map/MercatorProjection.js'));
const GeoDataRepository = require(path.join(root, 'client/js/core/GeoDataRepository.js'));
const PreviewController = require(path.join(root, 'client/js/core/PreviewController.js'));
const CountryHitTester = require(path.join(root, 'client/js/core/CountryHitTester.js'));
const CountryHighlightLayer = require(path.join(root, 'client/js/overlays/CountryHighlightLayer.js'));
const CameraMotionCanvasView = require(path.join(root, 'client/js/ui/CameraMotionCanvasView.js'));

function loadBrowserClass(relPath, className, globals = {}) {
  const src = fs.readFileSync(path.join(root, relPath), 'utf8');
  const ctx = Object.assign({
    console, Math, Date, Number, String, Boolean, Array, Object, Map, Set,
    setTimeout, clearTimeout, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}
  }, globals);
  ctx.window = ctx;
  vm.runInNewContext(`${src}\n;globalThis.__EXPORT = ${className};`, ctx, { filename: relPath });
  return ctx.__EXPORT;
}
const InputHandler = loadBrowserClass('client/js/ui/InputHandler.js', 'InputHandler');

global.MercatorProjection = MercatorProjection;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    throw err;
  }
}

function makeMockCtx() {
  return {
    save() {}, restore() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, fill() {}, stroke() {},
    fillRect() {}, strokeRect() {}, fillText() {},
    translate() {}, rotate() {}, scale() {},
    setLineDash() {}, arc() {},
    measureText: (t) => ({ width: String(t || '').length * 6 })
  };
}

console.log('Running Interactive Country Atlas tests...');

test('app.js defaults previewMode to vector unless raster is saved', () => {
  const appSrc = fs.readFileSync(path.join(root, 'client/js/app.js'), 'utf8');
  assert(
    appSrc.includes("localStorage.getItem('opengeo_preview_mode') === 'raster' ? 'raster' : 'vector'"),
    'app.js must default previewMode to vector'
  );
});

test('PreviewController defaults to vector and skips tileManager.update', () => {
  let tileUpdates = 0;
  let vectorRenders = 0;
  const pc = new PreviewController({
    viewport: { zoom: 4 },
    tileManager: { update() { tileUpdates++; } },
    mapRenderer: { renderVector() { vectorRenders++; }, render() {} },
    getTileUrls: () => []
  });
  assert.strictEqual(pc.mode, 'vector', 'Default PreviewController mode must be vector');
  pc.triggerTileUpdate();
  assert.strictEqual(tileUpdates, 0, 'tileManager.update must not be called in vector mode');
  pc.render();
  assert.strictEqual(vectorRenders, 1, 'renderVector must be called in vector mode');
  pc.dispose();

  const pcRaster = new PreviewController({
    viewport: { zoom: 4 },
    tileManager: { update() { tileUpdates++; } },
    mapRenderer: { renderVector() {}, render() {} },
    getTileUrls: () => []
  }, 'raster');
  assert.strictEqual(pcRaster.mode, 'raster', 'Explicit raster mode must be respected');
  pcRaster.triggerTileUpdate();
  assert.strictEqual(tileUpdates, 1, 'tileManager.update must run in raster mode');
  pcRaster.dispose();
});

test('CameraMotionCanvasView skips tile downloads and delegates to vector basemap in vector mode', () => {
  let tileDownloads = 0;
  let vectorBasemapCalls = 0;
  const view = new CameraMotionCanvasView({
    isOpen: true,
    ctx: {
      camera: {
        getPreviewMode: () => 'vector',
        renderVectorBasemap: () => { vectorBasemapCalls++; return true; },
        getTileManager: () => ({
          source: 'esri',
          sourceSignature: 'sig',
          cache: { get: () => null },
          downloader: { addTile: () => { tileDownloads++; } }
        }),
        getTileUrls: () => [{ source: 'esri', url: 'https://example.com/t.jpg' }]
      }
    },
    getCurrentPlan: () => ({ keyframes: [] }),
    getAnchorMode: () => 'single',
    getStageMode: () => 'frameA',
    getActiveShot: () => 'A'
  });
  view.canvas = { width: 600, height: 400, getContext: () => makeMockCtx() };
  view.requestTilesNow();
  assert.strictEqual(tileDownloads, 0, 'CameraMotionCanvasView must not request raster tiles in vector mode');
  view.render();
  assert.strictEqual(vectorBasemapCalls, 1, 'CameraMotionCanvasView must render offline vector basemap in vector mode');
  view.dispose();
});

test('CountryHitTester resolves DZA, enclave LSO inside ZAF, antimeridian FJI, and ocean null', () => {
  const repo = new GeoDataRepository();
  const tester = new CountryHitTester(repo);
  assert.strictEqual(tester.ensureLoadedSync(), true, 'CountryHitTester index should load synchronously');
  assert.strictEqual(tester.isReady(), true);

  // Algeria center
  const dza = tester.hitTestLatLng(28.0339, 1.6596);
  assert(dza && dza.iso3 === 'DZA', `Expected DZA, got ${dza ? dza.iso3 : null}`);

  // Lesotho enclave inside South Africa (smallest-BBox-first must win)
  const lso = tester.hitTestLatLng(-29.6099, 28.2336);
  assert(lso && lso.iso3 === 'LSO', `Expected enclave LSO, got ${lso ? lso.iso3 : null}`);

  // South Africa outside Lesotho
  const zaf = tester.hitTestLatLng(-30.5595, 22.9375);
  assert(zaf && zaf.iso3 === 'ZAF', `Expected ZAF, got ${zaf ? zaf.iso3 : null}`);

  // Fiji near antimeridian (Viti Levu ~ -17.8, 178.0)
  const fji = tester.hitTestLatLng(-17.8, 178.0);
  assert(fji && fji.iso3 === 'FJI', `Expected FJI, got ${fji ? fji.iso3 : null}`);

  // Mid-Atlantic Ocean
  const ocean = tester.hitTestLatLng(0.0, -30.0);
  assert.strictEqual(ocean, null, `Expected null in ocean, got ${ocean ? ocean.iso3 : null}`);

  tester.dispose();
});

test('CountryHighlightLayer supports hover, single select, additive multi-select, and legacy API', () => {
  const repo = new GeoDataRepository();
  const vp = { width: 800, height: 600, zoom: 4, tileSize: 256, centerLat: 28, centerLng: 3, bearing: 0 };
  const layer = new CountryHighlightLayer(vp, repo);

  assert.strictEqual(layer.setHover('DZA'), true, 'First hover should report changed');
  assert.strictEqual(layer.setHover('DZA'), false, 'Repeated same hover should not report changed');
  assert.strictEqual(layer.hoverHighlight.iso3, 'DZA');
  assert.strictEqual(layer.clearHover(), true);
  assert.strictEqual(layer.clearHover(), false);

  const s1 = layer.selectCountry('DZA', { additive: false });
  assert.strictEqual(s1.length, 1);
  assert.strictEqual(layer.getHighlight().iso3, 'DZA');

  const s2 = layer.selectCountry('MAR', { additive: true });
  assert.strictEqual(s2.length, 2);
  assert.deepStrictEqual(s2.map((e) => e.iso3), ['DZA', 'MAR']);

  const s3 = layer.selectCountry('DZA', { additive: true });
  assert.strictEqual(s3.length, 1);
  assert.strictEqual(s3[0].iso3, 'MAR');

  // Render with both hover and selected active
  layer.setHover('TUN');
  layer.render(makeMockCtx());

  layer.clearSelection();
  assert.strictEqual(layer.getSelectedCountries().length, 0);
  assert.strictEqual(layer.getHighlight(), null);
});

test('InputHandler fires Shift/Ctrl+CleanClick with modifier flags while keeping Shift+Drag as 3D tilt', () => {
  const listeners = {};
  const mockCanvas = {
    style: { cursor: 'grab' },
    parentElement: null,
    addEventListener(type, fn) { listeners[type] = fn; },
    removeEventListener(type) { delete listeners[type]; },
    setPointerCapture() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; }
  };
  let pitchCalls = 0;
  const mockVp = {
    width: 800,
    height: 600,
    pitch: 0,
    bearing: 0,
    setPitch() { pitchCalls++; },
    setBearing() {},
    pan() {}
  };
  const clicks = [];
  const prevRaf = global.requestAnimationFrame;
  const prevCaf = global.cancelAnimationFrame;
  global.requestAnimationFrame = () => 1;
  global.cancelAnimationFrame = () => {};
  try {
    const handler = new InputHandler(mockCanvas, mockVp);
    handler.onCanvasClick = (pt) => clicks.push(pt);

    // 1. Clean Shift + Click
    listeners.pointerdown({ button: 0, shiftKey: true, clientX: 100, clientY: 100, pointerId: 1, preventDefault() {} });
    listeners.pointerup({ button: 0, shiftKey: true, ctrlKey: false, metaKey: false, clientX: 101, clientY: 101 });
    assert.strictEqual(clicks.length, 1, 'Clean Shift+Click must fire onCanvasClick');
    assert.strictEqual(clicks[0].shiftKey, true);

    // 2. Clean Ctrl + Click
    listeners.pointerdown({ button: 0, shiftKey: false, ctrlKey: true, clientX: 120, clientY: 120, pointerId: 1, preventDefault() {} });
    listeners.pointerup({ button: 0, shiftKey: false, ctrlKey: true, metaKey: false, clientX: 120, clientY: 120 });
    assert.strictEqual(clicks.length, 2, 'Clean Ctrl+Click must fire onCanvasClick');
    assert.strictEqual(clicks[1].ctrlKey, true);

    // 3. Shift + Drag must engage 3D tilt and NOT fire onCanvasClick
    listeners.pointerdown({ button: 0, shiftKey: true, clientX: 200, clientY: 200, pointerId: 1, preventDefault() {} });
    listeners.pointermove({ button: 0, shiftKey: true, clientX: 200, clientY: 150, preventDefault() {} });
    listeners.pointerup({ button: 0, shiftKey: true, clientX: 200, clientY: 150 });
    assert.strictEqual(clicks.length, 2, 'Shift+Drag must NOT fire onCanvasClick');
    assert(pitchCalls > 0, 'Shift+Drag must still adjust 3D pitch');

    handler.dispose();
  } finally {
    global.requestAnimationFrame = prevRaf;
    global.cancelAnimationFrame = prevCaf;
  }
});

console.log(`ALL ${passed} Interactive Country Atlas tests passed.`);
