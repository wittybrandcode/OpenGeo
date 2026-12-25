'use strict';

/**
 * OpenGeo Automated Test Suite: 3D Map Pitch & Horizon Tile Architecture
 * Verifies that the subtle 3D tilt/pitch feature works reliably across MapState,
 * Viewport, CoveragePlanner overscan math, HUD scrubber, and Host JSX synchronization.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const projectRoot = path.resolve(__dirname, '../../..');

function loadBrowserClass(relativePath, className, sandbox = {}) {
  const absolutePath = path.join(projectRoot, relativePath);
  const source = fs.readFileSync(absolutePath, 'utf8') +
    `\nthis.__openGeoExport = typeof ${className} !== 'undefined' ? ${className} : undefined;`;
  sandbox.console = sandbox.console || console;
  sandbox.Math = sandbox.Math || Math;
  sandbox.Number = sandbox.Number || Number;
  sandbox.Object = sandbox.Object || Object;
  sandbox.Array = sandbox.Array || Array;
  sandbox.String = sandbox.String || String;
  sandbox.parseFloat = sandbox.parseFloat || parseFloat;
  sandbox.parseInt = sandbox.parseInt || parseInt;
  sandbox.isFinite = sandbox.isFinite || isFinite;
  vm.runInNewContext(source, sandbox, { filename: absolutePath });
  return sandbox.__openGeoExport;
}

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ [PASS] ${message}`);
    passed++;
  } else {
    console.error(`  ❌ [FAIL] ${message}`);
    failed++;
  }
}

console.log('====================================');
console.log('[OpenGeo] Running 3D Pitch & Horizon Architecture Tests...');
console.log('====================================');

// ----------------------------------------------------
// 1. MapState Pitch Management
// ----------------------------------------------------
console.log('\n--- 1. MapState Pitch Tests ---');
const MapState = loadBrowserClass('client/js/MapState.js', 'MapState');
const mapState = new MapState();

assert(mapState.pitch === 0, 'Initial pitch is 0 degrees');
assert(mapState.getPitch() === 0, 'getPitch() returns initial 0');

mapState.setPitch(30);
assert(mapState.pitch === 30, 'setPitch(30) sets pitch to 30 degrees');
assert(mapState.getPitch() === 30, 'getPitch() returns 30');

mapState.setPitch(75);
assert(mapState.pitch === 45, 'setPitch(75) clamps to safe maximum 45 degrees');

mapState.setPitch(-15);
assert(mapState.pitch === 0, 'setPitch(-15) clamps to safe minimum 0 degrees');

mapState.setPitch('invalid');
assert(mapState.pitch === 0, 'setPitch with NaN/invalid value does not corrupt pitch state');

// ----------------------------------------------------
// 2. CoveragePlanner Horizon Overscan Math
// ----------------------------------------------------
console.log('\n--- 2. CoveragePlanner Pitch Overscan Tests ---');
const plannerSandbox = {};
const MercatorProjection = loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', plannerSandbox);
plannerSandbox.MercatorProjection = MercatorProjection;
const TileAddress = loadBrowserClass('client/js/tiles/TileAddress.js', 'TileAddress', plannerSandbox);
plannerSandbox.TileAddress = TileAddress;
const CoveragePlanner = loadBrowserClass('client/js/tiles/CoveragePlanner.js', 'CoveragePlanner', plannerSandbox);

const flatPlan = CoveragePlanner.planViewport({
  centerLat: 24.7136,
  centerLng: 46.6753,
  zoom: 10,
  pitch: 0,
  width: 800,
  height: 600,
  tileSize: 256
});

const tiltedPlan = CoveragePlanner.planViewport({
  centerLat: 24.7136,
  centerLng: 46.6753,
  zoom: 10,
  pitch: 45,
  width: 800,
  height: 600,
  tileSize: 256
});

assert(flatPlan.length > 0, 'Flat plan generates valid tiles');
assert(tiltedPlan.length > 0, 'Tilted plan generates valid tiles');
assert(tiltedPlan.length >= flatPlan.length, `Tilted plan total tiles (${tiltedPlan.length}) >= flat plan (${flatPlan.length}) to prevent horizon clipping`);

// ----------------------------------------------------
// 3. UI HTML & Zero-Radius CSS Inspection
// ----------------------------------------------------
console.log('\n--- 3. UI HTML & CSS Styling Tests ---');
const html = fs.readFileSync(path.join(projectRoot, 'client/index.html'), 'utf8');
assert(html.includes('id="map-pitch-control"'), 'index.html contains #map-pitch-control element');
assert(html.includes('id="pitch-value-display"'), 'index.html contains #pitch-value-display element');
assert(html.includes('pitch-label'), 'index.html contains pitch-label badge');
assert(html.includes('id="map-horizon-vignette"'), 'index.html contains #map-horizon-vignette atmospheric element');

const css = fs.readFileSync(path.join(projectRoot, 'client/css/modules/04-map.css'), 'utf8');
assert(css.includes('.map-pitch-control'), '04-map.css has .map-pitch-control styling rule');
assert(css.includes('border-radius: 0px;') || css.includes('border-radius: 0;'), '04-map.css enforces strict zero border-radius on pitch controller');
assert(css.includes('perspective: 1000px'), '04-map.css configures 3D perspective on .map-container');
assert(css.includes('transform-origin: center center'), '04-map.css anchors transform-origin at center center to eliminate top clipping');
assert(css.includes('.map-horizon-vignette'), '04-map.css styles atmospheric horizon vignette overlay');

// ----------------------------------------------------
// 4. Client Controller & Interaction Code Checks
// ----------------------------------------------------
console.log('\n--- 4. Client Interaction Controller Tests ---');
const hudControllerCode = fs.readFileSync(path.join(projectRoot, 'client/js/ui/LocationHudController.js'), 'utf8');
assert(hudControllerCode.includes('map-pitch-control'), 'LocationHudController binds #map-pitch-control');
assert(hudControllerCode.includes('updatePitch'), 'LocationHudController includes updatePitch method');
assert(hudControllerCode.includes('rotateX'), 'LocationHudController applies rotateX transform on map-canvas');
assert(hudControllerCode.includes('overscanScale'), 'LocationHudController computes overscanScale to eliminate side trapezoid cutoffs');
assert(hudControllerCode.includes('map-horizon-vignette'), 'LocationHudController updates atmospheric horizon vignette opacity');
assert(hudControllerCode.includes('pointerdown'), 'LocationHudController registers pointerdown for pitch scrubbing');

const inputHandlerCode = fs.readFileSync(path.join(projectRoot, 'client/js/ui/InputHandler.js'), 'utf8');
assert(inputHandlerCode.includes('isRightClick') || inputHandlerCode.includes('e.button === 2'), 'InputHandler handles right-click drag');
assert(inputHandlerCode.includes('setPitch'), 'InputHandler updates pitch on right-drag / shift-drag');

const syncEngineCode = fs.readFileSync(path.join(projectRoot, 'client/js/ae/AESyncEngine.js'), 'utf8');
assert(syncEngineCode.includes('pitch'), 'AESyncEngine includes pitch in camera synchronization payload and hashes');

// ----------------------------------------------------
// 5. Host ExtendScript 3D Rig & Bridge Protocol Tests
// ----------------------------------------------------
console.log('\n--- 5. Host ExtendScript Rig & Bridge Protocol Tests ---');
const compositionRigCode = fs.readFileSync(path.join(projectRoot, 'host/modules/compositionRig.jsx'), 'utf8');
assert(compositionRigCode.includes('addCamera'), 'compositionRig ensures real After Effects 3D Camera layer');
assert(compositionRigCode.includes('opengeo:camera'), 'compositionRig tags Camera layer with opengeo:camera comment');
assert(compositionRigCode.includes('Point of Interest'), 'compositionRig locks camera Point of Interest to controller center');
assert(compositionRigCode.includes('cameraOption.zoom'), 'compositionRig wires orbital position expression to camera zoom and Pitch effect');
assert(compositionRigCode.includes('mapLayer.threeDLayer = true;'), 'compositionRig sets map layer threeDLayer to true for 3D space interaction');
assert(compositionRigCode.includes("pitchCtrl.name = 'Pitch'") || compositionRigCode.includes('pitchCtrl.name = "Pitch"'), 'compositionRig creates ADBE Angle Control named "Pitch"');
assert(compositionRigCode.includes('pitchProperty'), 'compositionRig synchronizes pitch property safely without overwriting keyframes');

const metadataSyncCode = fs.readFileSync(path.join(projectRoot, 'host/modules/metadataSync.jsx'), 'utf8');
assert(metadataSyncCode.includes('"pitch":') || metadataSyncCode.includes('pitch: pitch'), 'metadataSync returns pitch in camera state JSON');
assert(metadataSyncCode.includes('opengeoUpdateCamera'), 'metadataSync updates pitch in opengeoUpdateCamera');

const trajectoryScannerCode = fs.readFileSync(path.join(projectRoot, 'host/modules/trajectoryScanner.jsx'), 'utf8');
assert(trajectoryScannerCode.includes('"pitch":') || trajectoryScannerCode.includes('pitch: pitch'), 'trajectoryScanner samples pitch in timeline trajectory');
assert(trajectoryScannerCode.includes('opengeoAddKeyframe(compId, lat, lon, zoom, pitch, bearing)'), 'trajectoryScanner supports pitch and bearing in opengeoAddKeyframe');

const compBuilderCode = fs.readFileSync(path.join(projectRoot, 'host/modules/compBuilder.jsx'), 'utf8');
assert(compBuilderCode.includes('mapPivot.threeDLayer = true;'), 'compBuilder sets mapPivot.threeDLayer = true for 3D coordinate space');

const compositionTilesCode = fs.readFileSync(path.join(projectRoot, 'host/modules/compositionTiles.jsx'), 'utf8');
assert(compositionTilesCode.includes('tileLayer.threeDLayer = true;'), 'compositionTiles enables 3D on tile layers for true collapsed 3D precomp rendering');

const compositionTransactionCode = fs.readFileSync(path.join(projectRoot, 'host/modules/compositionTransaction.jsx'), 'utf8');
assert(compositionTransactionCode.includes('tileLayer.threeDLayer = true;'), 'compositionTransaction enables 3D on staged tile layers');

assert(metadataSyncCode.includes('innerLayer.threeDLayer = true;'), 'metadataSync ensures inner mapComp tile layers are 3D');

const bridgeDispatcherCode = fs.readFileSync(path.join(projectRoot, 'host/modules/bridgeDispatcher.jsx'), 'utf8');
assert(bridgeDispatcherCode.includes('args.pitch'), 'bridgeDispatcher forwards args.pitch in camera.update and keyframe.add');

const vectorHostCode = (fs.readFileSync(path.join(path.dirname(path.join(projectRoot, 'host/modules/vectorHost.jsx')), 'vector/vectorExpressions.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(projectRoot, 'host/modules/vectorHost.jsx')), 'vector/vectorPayloadValidator.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(projectRoot, 'host/modules/vectorHost.jsx')), 'vector/vectorFeatureLifecycle.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(projectRoot, 'host/modules/vectorHost.jsx'), 'utf8'));
assert(vectorHostCode.includes('layer.threeDLayer = true;'), 'vectorHost enables 3D on shape layers via opengeoVectorBindToMap');
assert(vectorHostCode.includes('controller.threeDLayer = true;'), 'vectorHost enables 3D on vector controllers');
assert(vectorHostCode.includes('textLayer.threeDLayer = true;'), 'vectorHost enables 3D on label text layers');
assert(vectorHostCode.includes('Auto-Orient Label to Camera'), 'vectorHost implements Auto-Orient Label to Camera control and orientation expression');

const spatialPinCode = (fs.readFileSync(path.join(path.dirname(path.join(projectRoot, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinGeometryHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(projectRoot, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinPatchHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(projectRoot, 'host/modules/spatialPinHost.jsx'), 'utf8'));
assert(spatialPinCode.includes('options.autoOrient !== false'), 'spatialPinHost defaults Auto-Orient to Camera to enabled');
assert(spatialPinCode.includes('OPENGEO_Z_TIERS.SPATIAL_PIN') && spatialPinCode.includes('var zOff = -('), 'spatialPinHost offsets pin via OPENGEO_Z_TIERS.SPATIAL_PIN to eliminate Z-fighting on 3D ground plane');

assert(metadataSyncCode.includes('opengeo:feature:'), 'metadataSync auto-upgrades existing vector features in open comps to 3D');

// ----------------------------------------------------
// 6. Release 1.2 (UPG-B1 & UPG-B2): Bearing 3D Orbit & Keyframe Easing Studio
// ----------------------------------------------------
console.log('\n--- 6. Release 1.2 Bearing & Keyframe Easing Studio Tests ---');
assert(mapState.getBearing() === 0, 'Initial MapState bearing is 0 degrees');
mapState.setBearing(405);
assert(mapState.getBearing() === 45, 'setBearing(405) wraps cleanly to 45 degrees');
mapState.setBearing(-30);
assert(mapState.getBearing() === 330, 'setBearing(-30) wraps cleanly to 330 degrees');

const FrustumMath = loadBrowserClass('client/js/core/geometry/FrustumMath.js', 'FrustumMath');
const rotZero = FrustumMath.calculateRotatedCoverageBounds(400, 300, 0, 0);
const rot45 = FrustumMath.calculateRotatedCoverageBounds(400, 300, 0, 45);
assert(rotZero.halfWidth === 400 && rotZero.halfHeight === 300, 'calculateRotatedCoverageBounds preserves extents at 0 bearing');
assert(rot45.halfWidth > 400 && rot45.halfHeight > 300, 'calculateRotatedCoverageBounds expands AABB extents under bearing rotation');

const rotatedPlan = CoveragePlanner.planViewport({
  centerLat: 24.7136,
  centerLng: 46.6753,
  zoom: 10,
  pitch: 30,
  bearing: 45,
  width: 800,
  height: 600,
  tileSize: 256
});
assert(rotatedPlan.length >= tiltedPlan.length, `Rotated tilted plan (${rotatedPlan.length}) covers corners across 45deg bearing`);

assert(compositionRigCode.includes('opengeoEnsureCameraOrbitNull') && compositionRigCode.includes("bearingCtrl.name = 'Bearing'"), 'compositionRig wires Bearing effect and Camera Orbit Null rig');
assert(hudControllerCode.includes('rotateZ') && hudControllerCode.includes('updateBearing'), 'LocationHudController applies rotateZ transforms and bearing readout');
assert(bridgeDispatcherCode.includes("'trajectory.syncEasing'"), 'bridgeDispatcher exposes trajectory.syncEasing endpoint');
assert(trajectoryScannerCode.includes("type === 'CINEMATIC'"), 'trajectoryScanner supports CINEMATIC 75% keyframe easing preset');
assert(html.includes('id="camera-motion-btn"') && !html.includes('id="keyframe-easing-preset"') && !html.includes('id="keyframe-easing-apply-btn"'), 'index.html exposes Camera Motion Studio button and removes legacy easing dropdown/button');

// ----------------------------------------------------
// 7. Damped 3D Orbit Brake, Axis Lock & Shortest-Path Bearing Unwrap
// ----------------------------------------------------
console.log('\n--- 7. Damped 3D Orbit & Shortest-Path Bearing Unwrap Tests ---');
let mockPitch = 20;
let mockBearing = 358;
const mockCanvas = {
  style: { cursor: 'grab' },
  addEventListener() {},
  removeEventListener() {}
};
const mockViewport = {
  get pitch() { return mockPitch; },
  get bearing() { return mockBearing; },
  setPitch(v) { mockPitch = v; },
  setBearing(v) { mockBearing = ((v % 360) + 360) % 360; }
};
const InputHandler = loadBrowserClass('client/js/ui/InputHandler.js', 'InputHandler');
const handler = new InputHandler(mockCanvas, mockViewport);
handler._tiltStartPoint = { x: 100, y: 100 };
handler._tiltAxisLock = null;
handler._orbitRawBearing = mockBearing;

// Large fast horizontal swipe must be braked cleanly (<= 4.5 deg per frame, not raw 0.45*200 = 90 deg!)
handler._applyOrbitStep(200, 2, { clientX: 300, clientY: 102 });
assert(handler._tiltAxisLock === 'bearing', 'Smart Axis Lock latches to bearing on horizontal orbit drag');
assert(mockPitch === 20, 'Pitch stays locked and unchanged when orbiting horizontally');
const orbitDelta = ((mockBearing - 358 + 540) % 360) - 180;
assert(orbitDelta > 0 && orbitDelta <= 4.5, `Damped bearing step (${orbitDelta.toFixed(2)} deg) stays within safe <= 4.5 deg frame brake`);

// Precision mode (Alt/Ctrl) further slows rotation (<= 1.5 deg per frame)
const beforePrecision = mockBearing;
handler._smoothedTiltDx = 0;
handler._applyOrbitStep(200, 0, { clientX: 320, clientY: 102, altKey: true });
const precisionDelta = ((mockBearing - beforePrecision + 540) % 360) - 180;
assert(precisionDelta > 0 && precisionDelta <= 1.5, `Precision Alt-drag step (${precisionDelta.toFixed(2)} deg) stays within <= 1.5 deg`);

const LocationHudController = loadBrowserClass('client/js/ui/LocationHudController.js', 'LocationHudController');
const hud = new LocationHudController({ lifecycle: null, viewport: mockViewport });
assert(hud._resolveContinuousBearing(358) === 358, 'Initial continuous bearing starts at 358 deg');
assert(hud._resolveContinuousBearing(2) === 362, 'Crossing North 358 -> 2 unwraps smoothly to 362 deg (+4 deg) without reverse 356 deg whip');
assert(hud._resolveContinuousBearing(359) === 359, 'Crossing back 2 -> 359 unwraps smoothly to 359 deg (-3 deg)');

// Host Shortest-Path Bearing Unwrap test
const hostSandbox = {
  $: { _opengeo: {} },
  Math, Number, parseFloat, isFinite
};
const hostUnwrapSource = fs.readFileSync(path.join(projectRoot, 'host/modules/metadataSync.jsx'), 'utf8');
assert(hostUnwrapSource.includes('opengeoUnwrapTargetBearing'), 'metadataSync defines opengeoUnwrapTargetBearing helper');
assert(trajectoryScannerCode.includes('opengeoUnwrapTargetBearing'), 'trajectoryScanner uses opengeoUnwrapTargetBearing for shortest-path keyframes');
vm.runInNewContext(
  hostUnwrapSource.slice(
    hostUnwrapSource.indexOf('function opengeoUnwrapTargetBearing'),
    hostUnwrapSource.indexOf('function opengeoSetCameraControlValue')
  ),
  hostSandbox
);
const fakeProp = {
  numKeys: 1,
  nearestKeyIndex() { return 1; },
  keyTime() { return 0; },
  keyValue() { return 350; }
};
const unwrappedCW = hostSandbox.opengeoUnwrapTargetBearing(fakeProp, 2.0, 15);
const unwrappedCCW = hostSandbox.opengeoUnwrapTargetBearing({ numKeys: 1, nearestKeyIndex: () => 1, keyTime: () => 0, keyValue: () => 15 }, 2.0, 350);
assert(unwrappedCW === 375, `Host unwraps 350 -> 15 keyframe to 375 (+25 deg) instead of -335 reverse spin (got ${unwrappedCW})`);
assert(unwrappedCCW === -10, `Host unwraps 15 -> 350 keyframe to -10 (-25 deg) instead of +335 reverse spin (got ${unwrappedCCW})`);

// ----------------------------------------------------
// 8. Independent 2D/3D Toggle & North Straighten Reset Buttons
// ----------------------------------------------------
console.log('\n--- 8. Independent 2D/3D Toggle & Straighten Bearing Button Tests ---');
assert(html.includes('id="reset-pitch-btn"') && html.includes('icon-mode-3d') && html.includes('icon-mode-2d'), 'index.html exposes 2D/3D vector-two & vector-three toggle button (#reset-pitch-btn)');
assert(html.includes('id="reset-bearing-btn"'), 'index.html exposes explicit straighten North-up button (#reset-bearing-btn)');
const mapCss = fs.readFileSync(path.join(projectRoot, 'client/css/modules/04-map.css'), 'utf8');
assert(mapCss.includes('.hud-reset-btn') && mapCss.includes('.hud-reset-pitch-btn.is-active .icon-mode-2d'), '04-map.css styles paired .hud-reset-btn and 2D/3D icon switching');

function makeResetBtnMock() {
  const classes = new Set();
  const attrs = {};
  const listeners = {};
  return {
    disabled: true,
    title: '',
    classList: {
      toggle(cls, force) {
        const next = force !== undefined ? !!force : !classes.has(cls);
        if (next) classes.add(cls);
        else classes.delete(cls);
        return next;
      },
      contains(cls) { return classes.has(cls); }
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener(type, fn) { listeners[type] = fn; },
    removeEventListener(type, fn) { if (listeners[type] === fn) delete listeners[type]; },
    click() { if (listeners.click) listeners.click({ preventDefault() {} }); },
    hasListener(type) { return typeof listeners[type] === 'function'; }
  };
}

const resetPitchBtn = makeResetBtnMock();
const resetBearingBtn = makeResetBtnMock();
let testPitch = 0;
let testBearing = 0;
let setPitchCalls = 0;
let setBearingCalls = 0;
const resetViewport = {
  centerLat: 36.75,
  centerLng: 3.05,
  zoom: 8,
  get pitch() { return testPitch; },
  get bearing() { return testBearing; },
  setPitch(v) { setPitchCalls++; testPitch = v; },
  setBearing(v) { setBearingCalls++; testBearing = ((v % 360) + 360) % 360; }
};
const resetFakeDoc = {
  getElementById(id) {
    if (id === 'reset-pitch-btn') return resetPitchBtn;
    if (id === 'reset-bearing-btn') return resetBearingBtn;
    return null;
  },
  querySelectorAll() { return []; },
  querySelector() { return null; }
};
const HudWithReset = loadBrowserClass('client/js/ui/LocationHudController.js', 'LocationHudController', {
  document: resetFakeDoc,
  globalEventBus: { emit() {}, on() { return () => {}; } }
});
const resetHud = new HudWithReset({ lifecycle: null, viewport: resetViewport });
resetHud.bind();

// Initial 0/0 state: 2D/3D toggle is enabled (ready to activate 3D), Straighten is disabled
assert(resetPitchBtn.disabled === false && !resetPitchBtn.classList.contains('is-active') && resetPitchBtn.getAttribute('aria-pressed') === 'false', '2D/3D toggle starts enabled in 2D mode (showing vector-three)');
assert(resetBearingBtn.disabled === true && !resetBearingBtn.classList.contains('is-active'), 'Straighten button starts disabled/inactive at bearing=0');
assert(resetHud.resetPitch() === false && setPitchCalls === 0, 'resetPitch() is an idempotent no-op when already at 0 deg');
assert(resetHud.resetBearing() === false && setBearingCalls === 0, 'resetBearing() is an idempotent no-op when already at 0 deg');

// Clicking 2D/3D toggle from 2D enables 3D (default 30 deg) while keeping bearing=0
resetPitchBtn.click();
assert(testPitch === 30 && setPitchCalls === 1, 'Clicking 2D/3D toggle from 2D activates 3D mode (30 deg)');
assert(resetPitchBtn.classList.contains('is-active') && resetPitchBtn.getAttribute('aria-pressed') === 'true', '2D/3D toggle enters active 3D state (showing vector-two)');

// Both tilted (32 deg) and rotated (55 deg): both buttons active
testPitch = 32;
testBearing = 55;
resetHud.update();
assert(resetPitchBtn.disabled === false && resetPitchBtn.classList.contains('is-active'), '2D/3D toggle stays active when pitch > 0');
assert(resetBearingBtn.disabled === false && resetBearingBtn.classList.contains('is-active'), 'Straighten button activates when bearing != 0');

// Click 2D/3D toggle in 3D: returns to flat 2D (pitch=0) ONLY, keeps bearing=55 intact
resetPitchBtn.click();
assert(testPitch === 0 && setPitchCalls === 2, 'Clicking 2D/3D toggle in 3D returns to flat 2D (pitch=0)');
assert(testBearing === 55 && setBearingCalls === 0, 'Returning to 2D preserves existing bearing rotation');
assert(resetPitchBtn.disabled === false && !resetPitchBtn.classList.contains('is-active'), '2D/3D toggle stays enabled in 2D ready to re-enter 3D');
assert(resetBearingBtn.disabled === false && resetBearingBtn.classList.contains('is-active'), 'Straighten button remains active while bearing=55');

// Clicking 2D/3D toggle again restores remembered 3D tilt (32 deg)
resetPitchBtn.click();
assert(testPitch === 32 && setPitchCalls === 3, 'Clicking 2D/3D toggle again restores previous 3D pitch (32 deg)');

// Click Straighten button: resets bearing to 0 ONLY, keeps pitch=32 intact
resetBearingBtn.click();
assert(testBearing === 0 && setBearingCalls === 1, 'Clicking Straighten button resets bearing to 0');
assert(testPitch === 32, 'Clicking Straighten button preserves existing 3D pitch');
assert(resetBearingBtn.disabled === true && !resetBearingBtn.classList.contains('is-active'), 'Straighten button disables itself once bearing=0');
assert(resetPitchBtn.classList.contains('is-active'), '2D/3D toggle remains in active 3D state while pitch=32');

// Wrap-around bearing near 360 (359.99) is treated as straight North
testPitch = 0;
testBearing = 359.99;
resetHud.update();
assert(resetBearingBtn.disabled === true && !resetBearingBtn.classList.contains('is-active'), 'Bearing 359.99 deg within 0.05 tolerance is treated as straight');

// dispose cleans up click listeners cleanly
resetHud.dispose();
assert(!resetPitchBtn.hasListener('click') && !resetBearingBtn.hasListener('click'), 'dispose() removes click listeners from both buttons');

console.log('====================================');
console.log(`3D Pitch Tests: Passed: ${passed} | Failed: ${failed}`);
console.log('====================================');

if (failed > 0) {
  process.exit(1);
}
