'use strict';

/**
 * OpenGeo Automated Test Suite: Camera Motion Studio (Ring 2: 13-camera-motion-studio)
 * Verifies all 12 presets, sparse parabolic apex (zero mid-air stall), unbroken
 * full -180/+360 bearing sweeps, AUTO_BEZIER route continuity, non-Paris default Shot B,
 * reciprocal compZoom <-> canvasZoom calibration, ES3 host VM execution, and static guardrails.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const projectRoot = path.resolve(__dirname, '../../..');
const CameraMotionCatalog = require(path.join(projectRoot, 'client/js/core/CameraMotionCatalog.js'));
const CameraMotionGenerator = require(path.join(projectRoot, 'client/js/core/CameraMotionGenerator.js'));
const CameraMotionCanvasView = require(path.join(projectRoot, 'client/js/ui/CameraMotionCanvasView.js'));
global.CameraMotionCatalog = CameraMotionCatalog;
global.CameraMotionGenerator = CameraMotionGenerator;

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    console.log(`  ✅ [PASS] ${msg}`);
    passed++;
  } else {
    console.error(`  ❌ [FAIL] ${msg}`);
    failed++;
  }
}

console.log('====================================');
console.log('[OpenGeo] Running Camera Motion Studio Test Suite...');
console.log('====================================');

// 1. All 12 presets generate valid finite keyframes (supporting sparse optional channels)
const presets = CameraMotionCatalog.listPresets();
assert(presets.length === 12, `Catalog contains exactly 12 presets (got ${presets.length})`);
for (const p of presets) {
  const plan = CameraMotionGenerator.generate(p.id, {
    compWidth: 1920,
    compHeight: 1080,
    shotA: { lat: 36.75, lng: 3.05, zoom: 7, pitch: 10, bearing: 350 },
    shotB: { lat: 48.8566, lng: 2.3522, zoom: 8, pitch: 30, bearing: 15 },
    feature: {
      id: 'feat_1',
      name: 'Test Route',
      previewPayload: { startLat: 36.75, startLng: 3.05, endLat: 48.8566, endLng: 2.3522 }
    }
  });
  const ok = plan && Array.isArray(plan.keyframes) && plan.keyframes.length >= 2 &&
    plan.keyframes.every(k =>
      Number.isFinite(k.time) &&
      (k.lat === undefined || Number.isFinite(k.lat)) &&
      (k.lng === undefined || Number.isFinite(k.lng)) &&
      (k.zoom === undefined || (Number.isFinite(k.zoom) && k.zoom >= 0 && k.zoom <= 23)) &&
      (k.pitch === undefined || (Number.isFinite(k.pitch) && k.pitch >= 0 && k.pitch <= 45)) &&
      (k.bearing === undefined || Number.isFinite(k.bearing))
    ) &&
    Number.isFinite(plan.keyframes[0].lat) && Number.isFinite(plan.keyframes[plan.keyframes.length - 1].lat);
  assert(ok, `Preset "${p.id}" generates valid clamped sparse/full 5-DOF keyframes (${plan.keyframes.length} keys)`);
}

// 2. Anchor Role semantics (Land Here vs Start Here)
const anchorShot = { lat: 36.75, lng: 3.05, zoom: 9.0, pitch: 25, bearing: 10 };
const pushEnd = CameraMotionGenerator.generate('cinematic-push-in', { anchorRole: 'end', shotA: anchorShot, strength: 2.0 });
const pushStart = CameraMotionGenerator.generate('cinematic-push-in', { anchorRole: 'start', shotA: anchorShot, strength: 2.0 });
assert(Math.abs(pushEnd.keyframes[pushEnd.keyframes.length - 1].zoom - 9.0) < 0.001, 'Land Here ends exactly on current zoom');
assert(pushEnd.keyframes[0].zoom < 9.0, 'Land Here begins zoomed out before approaching');
assert(Math.abs(pushStart.keyframes[0].zoom - 9.0) < 0.001, 'Start Here begins exactly on current zoom');
assert(pushStart.keyframes[pushStart.keyframes.length - 1].zoom > 9.0, 'Start Here pushes inward past anchor');

// 3. Parabolic Fly-To sparse midpoint apex (zero mid-air horizontal stall!)
const flyLong = CameraMotionGenerator.generate('parabolic-fly-to', {
  shotA: { lat: 36.75, lng: 3.05, zoom: 9, pitch: 0, bearing: 0 },
  shotB: { lat: 35.6762, lng: 139.6503, zoom: 9, pitch: 25, bearing: 0 },
  dip: 1.0,
  compWidth: 1920
});
assert(flyLong.keyframes.length === 3, 'Parabolic Fly-To emits 3 keyframes (A -> Sparse Apex -> B)');
assert(flyLong.keyframes[1].lat === undefined && flyLong.keyframes[1].lng === undefined && flyLong.keyframes[1].bearing === undefined,
  'Parabolic apex keyframe omits lat/lng/bearing to eliminate mid-air stalls');
assert(flyLong.keyframes[1].zoom < Math.min(flyLong.keyframes[0].zoom, flyLong.keyframes[2].zoom) - 1.5,
  'Long-distance flight pulls up sharply at midpoint apex');
assert(flyLong.tileBudget.level === 'high' || flyLong.tileBudget.level === 'medium',
  `Tile budget warns on intercontinental flight (${flyLong.tileBudget.level})`);

// 4. Unbroken 2-key Hero Orbit (-180 CCW & +360 CW) + Spiral Reveal
const orbit360 = CameraMotionGenerator.generate('hero-orbit', {
  anchorRole: 'start', shotA: { lat: 40.71, lng: -74.0, zoom: 11, pitch: 35, bearing: 10 }, orbitDeg: 360, tilt: 38
});
const orbitCCW = CameraMotionGenerator.generate('hero-orbit', {
  anchorRole: 'start', shotA: { lat: 40.71, lng: -74.0, zoom: 11, pitch: 35, bearing: 10 }, orbitDeg: -180, tilt: 38
});
const spiral = CameraMotionGenerator.generate('spiral-reveal', {
  anchorRole: 'end', shotA: { lat: 40.71, lng: -74.0, zoom: 10, pitch: 30, bearing: 0 }, orbitDeg: 90, tilt: 36
});
assert(orbit360.keyframes.length === 2 && Math.abs((orbit360.keyframes[1].bearing - orbit360.keyframes[0].bearing) - 360) < 0.01,
  'Hero Orbit emits unbroken 2-key +360 deg sweep');
assert(orbitCCW.keyframes.length === 2 && Math.abs((orbitCCW.keyframes[1].bearing - orbitCCW.keyframes[0].bearing) + 180) < 0.01,
  'Hero Orbit emits unbroken 2-key -180 deg CCW sweep');
assert(spiral.keyframes.length === 2, 'Spiral Reveal emits continuous 2-key sweep without mid-air pause');

// 5. Smart default Shot B (never hardcoded Paris!)
const defBAlgiers = CameraMotionGenerator.createDefaultShotB({ lat: 36.75, lng: 3.05, zoom: 7, pitch: 0, bearing: 0 }, [], 1920, 1080);
const defBTokyo = CameraMotionGenerator.createDefaultShotB({ lat: 35.67, lng: 139.65, zoom: 8, pitch: 0, bearing: 0 }, [], 1920, 1080);
assert(Math.abs(defBAlgiers.lat - 48.8566) > 1 && Math.abs(defBTokyo.lng - 139.65) < 5,
  'createDefaultShotB derives nearby zoom-proportional destination instead of hardcoded Paris');

// 6. Aspect-aware BBox fit (16:9 vs 9:16)
const wideBox = [-5, 30, 15, 40];
const fit16x9 = CameraMotionGenerator.computeFitBoundsShot(wideBox, 1920, 1080, 0.14);
const fit9x16 = CameraMotionGenerator.computeFitBoundsShot(wideBox, 1080, 1920, 0.14);
assert(fit16x9.zoom > fit9x16.zoom, `Landscape 16:9 fits wide box closer than portrait 9:16 (${fit16x9.zoom} vs ${fit9x16.zoom})`);

// 7. Follow Arc / Path 3D Chase Cam with AUTO_BEZIER intermediate waypoints
const follow = CameraMotionGenerator.generate('follow-route-path', {
  framingStyle: 'chase',
  tilt: 35,
  feature: {
    id: 'path_1',
    name: 'Coastal Road',
    previewPayload: {
      stops: [
        { lat: 36.75, lng: 3.05 }, { lat: 36.80, lng: 3.50 },
        { lat: 36.72, lng: 4.10 }, { lat: 36.85, lng: 4.80 }
      ]
    }
  }
});
assert(follow.keyframes.length >= 4 && follow.keyframes.every(k => k.pitch === 35), '3D Chase Cam generates smoothed waypoints with Pitch 35');
assert(follow.keyframes[1].ease && follow.keyframes[1].ease.lat.type === 'AUTO_BEZIER', 'Intermediate path waypoints use AUTO_BEZIER continuity');

// 8. Independent per-channel sparse evaluation in sampleAtProgress
const sampleMid = CameraMotionGenerator.sampleAtProgress(flyLong.keyframes, 0.5, 'smooth');
assert(Math.abs(sampleMid.zoom - flyLong.keyframes[1].zoom) < 0.05, 'sampleAtProgress hits exact sparse apex zoom at t=0.5');
assert(Math.abs(sampleMid.lat - ((36.75 + 35.6762) / 2)) < 0.5, 'sampleAtProgress interpolates horizontal lat continuously across sparse apex');

// 9. Reciprocal compZoom <-> canvasZoom calibration for 1080p & 4K
const cv = new CameraMotionCanvasView({ isOpen: false, state: {} });
cv.viewport.width = 680; cv.viewport.height = 460;
cv.setCompSize(1920, 1080);
const cz1080 = cv.compZoomToCanvasZoom(8.4);
assert(Math.abs(cv.canvasZoomToCompZoom(cz1080) - 8.4) < 0.001, '1080p compZoom <-> canvasZoom roundtrip exact (< 0.001)');
cv.setCompSize(3840, 2160);
const cz4k = cv.compZoomToCanvasZoom(11.2);
assert(Math.abs(cv.canvasZoomToCompZoom(cz4k) - 11.2) < 0.001 && cz4k < cv.compZoomToCanvasZoom(11.2) + 0.001,
  '4K compZoom <-> canvasZoom roundtrip exact (< 0.001)');

// 10. Mock ExtendScript VM execution for host/modules/cameraMotionHost.jsx
const hostCode = fs.readFileSync(path.join(projectRoot, 'host/modules/cameraMotionHost.jsx'), 'utf8');
assert(!/[^\x00-\x7F]/.test(hostCode), 'cameraMotionHost.jsx is pure ASCII (ES3 safe)');
assert(!/\b(?:let|const)\s+/.test(hostCode.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), 'cameraMotionHost.jsx uses var only (ES3 safe)');
assert(!/instanceof\s+Array/.test(hostCode), 'cameraMotionHost.jsx avoids instanceof Array');

let autoBezierCalls = 0;
function makeMockProp(initialKeys) {
  const keys = (initialKeys || []).map(k => ({ time: k.time, value: k.value, ease: null, interp: null }));
  return {
    get numKeys() { return keys.length; },
    keyTime(idx) { return keys[idx - 1].time; },
    valueAtTime(t) {
      if (!keys.length) return 0;
      let best = keys[0];
      for (let i = 0; i < keys.length; i++) if (Math.abs(keys[i].time - t) < Math.abs(best.time - t)) best = keys[i];
      return best.value;
    },
    setValueAtTime(t, v) {
      const existing = keys.find(k => Math.abs(k.time - t) < 0.0001);
      if (existing) existing.value = v;
      else { keys.push({ time: t, value: v, ease: null, interp: null }); keys.sort((a, b) => a.time - b.time); }
    },
    removeKey(idx) { keys.splice(idx - 1, 1); },
    nearestKeyIndex(t) {
      let bestIdx = 1;
      for (let i = 1; i < keys.length; i++) if (Math.abs(keys[i].time - t) < Math.abs(keys[bestIdx - 1].time - t)) bestIdx = i + 1;
      return bestIdx;
    },
    setInterpolationTypeAtKey(idx, inT, outT) { keys[idx - 1].interp = [inT, outT]; },
    setTemporalEaseAtKey(idx, inE, outE) { keys[idx - 1].ease = [inE, outE]; },
    setTemporalContinuousAtKey() { autoBezierCalls++; },
    setTemporalAutoBezierAtKey() { autoBezierCalls++; },
    _keys: keys
  };
}

const latP = makeMockProp([{ time: 0.5, value: 10 }, { time: 8.0, value: 20 }]);
const lonP = makeMockProp([{ time: 0.5, value: 1 }, { time: 8.0, value: 2 }]);
const zoomP = makeMockProp([{ time: 0.5, value: 5 }, { time: 8.0, value: 6 }]);
const pitchP = makeMockProp([{ time: 0.5, value: 0 }, { time: 8.0, value: 0 }]);
const bearingP = makeMockProp([{ time: 0.5, value: 0 }, { time: 8.0, value: 0 }]);
const markerCalls = [];
const mockController = { property(name) { return name === 'ADBE Marker' ? { setValueAtTime(t, m) { markerCalls.push({ t, comment: m.comment }); } } : null; } };
let undoGroupName = null;

const sandbox = {
  $: { _opengeo: {} },
  KeyframeInterpolationType: { LINEAR: 'LINEAR', BEZIER: 'BEZIER' },
  KeyframeEase: function(s, i) { this.speed = s; this.influence = i; },
  MarkerValue: function(c) { this.comment = c; },
  opengeoResolveOuterComp: () => ({ time: 2.0, duration: 15, frameRate: 30, width: 1920, height: 1080 }),
  findLayerByComment: () => mockController,
  opengeoGetCameraProperties: () => ({ lat: latP, lon: lonP, zoom: zoomP, pitch: pitchP, bearing: bearingP }),
  withUndoGroup: (name, fn) => { undoGroupName = name; return fn(); },
  isFinite, Number, Math, String, Object, JSON
};
vm.createContext(sandbox);
vm.runInContext(hostCode, sandbox);

const applyRes = JSON.parse(sandbox.opengeoApplyCameraMotionPreset({
  compId: 1, presetId: 'parabolic-fly-to', label: 'Parabolic Fly-To',
  applyMode: 'replace-range', startTime: 2.0, addMarkers: true, keyframes: flyLong.keyframes
}));
assert(undoGroupName === 'OpenGeo: Apply Camera Motion', 'Host wraps mutation in single Undo Group');
assert(applyRes.status === 'success' && applyRes.keyframesWritten === 3, 'Host processes all 3 sparse parabolic keyframes');
assert(latP._keys.length === 4 && zoomP._keys.length === 5, 'Sparse apex writes 2 horizontal lat keys (preserving 2 outer) and 3 zoom keys');
assert(markerCalls.length === 2 && markerCalls[0].comment.includes('CAM IN:'), 'Host writes CAM IN and CAM OUT layer markers');

// Verify unbroken +360 & -180 bearing sweeps + AUTO_BEZIER calls
sandbox.opengeoApplyCameraMotionPreset({
  compId: 1, presetId: 'hero-orbit', label: 'Hero Orbit 360',
  applyMode: 'replace-all', startTime: 0, addMarkers: false, keyframes: orbit360.keyframes
});
assert(bearingP._keys.length === 2 && Math.abs((bearingP._keys[1].value - bearingP._keys[0].value) - 360) < 0.01,
  'Host preserves full +360 deg bearing sweep without collapsing to 0');

sandbox.opengeoApplyCameraMotionPreset({
  compId: 1, presetId: 'follow-route-path', label: 'Follow Route',
  applyMode: 'replace-all', startTime: 0, addMarkers: false, keyframes: follow.keyframes
});
assert(autoBezierCalls > 0, `Host applies AUTO_BEZIER continuous velocity on route waypoints (${autoBezierCalls} calls)`);

const readRes = JSON.parse(sandbox.opengeoReadCameraKeyframes(1));
assert(readRes.keyframes.length >= 4, `opengeoReadCameraKeyframes returns merged sorted keyframes (${readRes.keyframes.length})`);

// 10a. Default clean timeline (applyMode omitted -> replace-all) + Marker-Linked Keyframes (OPENGEO_CAM_MOTION_LINK)
const lMarkers = [];
const lMarkerProp = {
  get numKeys() { return lMarkers.length; },
  keyTime(i) { return lMarkers[i - 1].time; },
  keyValue(i) { return lMarkers[i - 1].val; },
  key(i) { return { time: lMarkers[i - 1].time, comment: lMarkers[i - 1].val.comment }; },
  removeKey(i) { lMarkers.splice(i - 1, 1); },
  setValueAtTime(t, v) { lMarkers.push({ time: t, val: v }); lMarkers.sort((a, b) => a.time - b.time); }
};
lMarkerProp.setValueAtTime(0.2, { comment: 'CAM IN: Old Move' });
lMarkerProp.setValueAtTime(1.5, { comment: 'CAM OUT: Old Move' });
const lLat = makeMockProp([{ time: 0.5, value: 1 }, { time: 8.0, value: 2 }]); lLat.expression = ''; lLat.expressionEnabled = true; lLat.setValue = (v) => { lLat._base = v; };
const lLon = makeMockProp([{ time: 0.5, value: 1 }, { time: 8.0, value: 2 }]); lLon.expression = ''; lLon.expressionEnabled = true; lLon.setValue = (v) => { lLon._base = v; };
const lZoom = makeMockProp([{ time: 0.5, value: 3 }, { time: 8.0, value: 4 }]); lZoom.expression = ''; lZoom.expressionEnabled = true; lZoom.setValue = (v) => { lZoom._base = v; };
const lPitch = makeMockProp([{ time: 0.5, value: 0 }, { time: 8.0, value: 0 }]); lPitch.expression = ''; lPitch.expressionEnabled = true; lPitch.setValue = (v) => { lPitch._base = v; };
const lBear = makeMockProp([{ time: 0.5, value: 0 }, { time: 8.0, value: 0 }]); lBear.expression = ''; lBear.expressionEnabled = true; lBear.setValue = (v) => { lBear._base = v; };
const lController = {
  property(name) {
    if (name === 'ADBE Marker') return lMarkerProp;
    if (name === 'ADBE Effect Parade') return { property: (n) => ({ Latitude: lLat, Longitude: lLon, Zoom: lZoom, Pitch: lPitch, Bearing: lBear }[n] ? { property: () => ({ Latitude: lLat, Longitude: lLon, Zoom: lZoom, Pitch: lPitch, Bearing: lBear }[n]) } : null) };
    return null;
  }
};
const lSandbox = {
  $: { _opengeo: {} },
  KeyframeInterpolationType: { LINEAR: 'LINEAR', BEZIER: 'BEZIER' },
  KeyframeEase: function(s, i) { this.speed = s; this.influence = i; },
  MarkerValue: function(c) { this.comment = c; },
  opengeoResolveOuterComp: () => ({ time: 2.0, duration: 20, frameRate: 30, workAreaStart: 0, workAreaDuration: 20, width: 1920, height: 1080 }),
  findLayerByComment: () => lController,
  opengeoGetCameraProperties: () => ({ lat: lLat, lon: lLon, zoom: lZoom, pitch: lPitch, bearing: lBear }),
  withUndoGroup: (_n, fn) => fn(),
  isFinite, Number, Math, String, Object, JSON
};
vm.createContext(lSandbox);
vm.runInContext(hostCode, lSandbox);

// Helper: linear interpolation across mock property keys for valueAtTime evaluation in expression VM
const interpProp = (prop, t) => {
  const ks = prop._keys;
  if (!ks.length) return 0;
  if (t <= ks[0].time) return ks[0].value;
  if (t >= ks[ks.length - 1].time) return ks[ks.length - 1].value;
  for (let i = 0; i < ks.length - 1; i++) {
    if (t >= ks[i].time && t <= ks[i + 1].time) {
      const f = (t - ks[i].time) / Math.max(1e-6, ks[i + 1].time - ks[i].time);
      return ks[i].value + (ks[i + 1].value - ks[i].value) * f;
    }
  }
  return ks[ks.length - 1].value;
};

const linkApply = JSON.parse(lSandbox.opengeoApplyCameraMotionPreset({
  compId: 1, presetId: 'parabolic-fly-to', label: 'Parabolic Fly-To',
  startTime: 2.0, addMarkers: true, keyframes: flyLong.keyframes
}));
assert(linkApply.applyMode === 'replace-all' && linkApply.markersLinked === true && linkApply.markersAdded === 2,
  'Default apply cleans timeline (replace-all) and links CAM IN/OUT markers to native keyframes');
assert(lLat._keys.length === 2 && lZoom._keys.length === 3 && lMarkers.length === 2 && lMarkers[0].time === 2.0,
  'Old camera keys (0.5s, 8.0s) and old CAM markers are completely wiped before writing new motion');
assert(lZoom.expression.includes('OPENGEO_CAM_MOTION_LINK'),
  'Linked keyframes stamp OPENGEO_CAM_MOTION_LINK expression on camera channels');

const evalLink = (prop, tVal) => vm.runInNewContext(prop.expression, {
  time: tVal, numKeys: prop.numKeys, value: 0,
  valueAtTime: (tt) => interpProp(prop, tt),
  thisLayer: { marker: lMarkerProp }, Math, String
});
const apexZoom = flyLong.keyframes[1].zoom;
assert(Math.abs(evalLink(lZoom, 2.0) - 9) < 0.05 && Math.abs(evalLink(lZoom, 2.0 + flyLong.duration / 2) - apexZoom) < 0.05 && Math.abs(evalLink(lZoom, 2.0 + flyLong.duration) - 9) < 0.05,
  'Marker-linked expression hits exact start, apex, and end at initial marker times');

// Drag CAM IN to 5.0s and CAM OUT to 13.0s -> apex MUST shift & stretch to 9.0s!
lMarkers[0].time = 5.0;
lMarkers[1].time = 13.0;
assert(Math.abs(evalLink(lZoom, 5.0) - 9) < 0.05 && Math.abs(evalLink(lZoom, 9.0) - apexZoom) < 0.05 && Math.abs(evalLink(lZoom, 13.0) - 9) < 0.05,
  'Dragging CAM IN (5.0s) and CAM OUT (13.0s) moves and stretches keyframed motion (apex at 9.0s)');

const readLinked = JSON.parse(lSandbox.opengeoReadCameraKeyframes(1));
assert(readLinked.controlMode === 'keyframes-linked' && readLinked.markerRange.start === 5.0 && readLinked.markerRange.end === 13.0,
  'opengeoReadCameraKeyframes detects controlMode=keyframes-linked and updated markerRange [5.0, 13.0]');
assert(readLinked.keyframes.length >= 2 &&
  Math.abs(readLinked.keyframes[0].time - 5.0) < 0.01 &&
  Math.abs(readLinked.keyframes[readLinked.keyframes.length - 1].time - 13.0) < 0.01,
  'opengeoReadCameraKeyframes remaps linked keyframe timestamps onto [5.0, 13.0]');

// Verify trajectoryScanner scans exact retimed [5.0, 13.0] window for OPENGEO_CAM_MOTION_LINK
const trajCodePre = fs.readFileSync(path.join(projectRoot, 'host/modules/trajectoryScanner.jsx'), 'utf8');
lLat.valueAtTime = (t) => interpProp(lLat, t); lLon.valueAtTime = (t) => interpProp(lLon, t);
lZoom.valueAtTime = (t) => interpProp(lZoom, t); lPitch.valueAtTime = (t) => interpProp(lPitch, t);
lBear.valueAtTime = (t) => interpProp(lBear, t);
vm.runInContext(trajCodePre, lSandbox);
const linkedTraj = JSON.parse(lSandbox.opengeoGetTimelineTrajectory(1, 15));
assert(linkedTraj.frames.length >= 2 && Math.abs(linkedTraj.frames[0].time - 5.0) < 0.01 && Math.abs(linkedTraj.frames[linkedTraj.frames.length - 1].time - 13.0) < 0.01,
  `trajectoryScanner follows exact retimed [5.0, 13.0] marker window (${linkedTraj.frames.length} samples)`);
assert(linkedTraj.keyframes.length >= 2 && Math.abs(linkedTraj.keyframes[0].time - 5.0) < 0.01 && Math.abs(linkedTraj.keyframes[linkedTraj.keyframes.length - 1].time - 13.0) < 0.01,
  'trajectoryScanner remaps zoomKeyframes onto retimed [5.0, 13.0] window');
// Manual opengeoAddKeyframe clears OPENGEO_CAM_MOTION_LINK expression & CAM IN/OUT markers
lSandbox.opengeoAddKeyframe(1, 36.75, 3.05, 8.0, 0, 0);
assert(lZoom.expression === '' && lMarkerProp.numKeys === 0,
  'opengeoAddKeyframe clears OPENGEO_CAM_MOTION_LINK expression and CAM markers before manual key');
lSandbox.opengeoClearCameraKeyframes(1);
assert(lZoom.numKeys === 0 && lZoom.expression === '' && lMarkerProp.numKeys === 0,
  'opengeoClearCameraKeyframes removes keys, OPENGEO_CAM_MOTION_LINK expression, and CAM IN/OUT markers');

// 10b. Markers (CAM IN / CAM OUT) Mode expression generation, live evaluation, dynamic retime & cleanup
function makeMarkerProp() {
  const mks = [];
  return {
    get numKeys() { return mks.length; },
    keyTime(i) { return mks[i - 1].time; },
    keyValue(i) { return mks[i - 1].val; },
    key(i) { return { time: mks[i - 1].time, comment: mks[i - 1].val.comment }; },
    removeKey(i) { mks.splice(i - 1, 1); },
    setValueAtTime(t, v) { mks.push({ time: t, val: v }); mks.sort((a, b) => a.time - b.time); },
    _mks: mks
  };
}
const liveMarkerProp = makeMarkerProp();
const liveController = { property(name) { return name === 'ADBE Marker' ? liveMarkerProp : null; } };
const mLat = makeMockProp([]); mLat.expression = ''; mLat.expressionEnabled = true; mLat.setValue = (v) => { mLat._base = v; };
const mLon = makeMockProp([]); mLon.expression = ''; mLon.expressionEnabled = true; mLon.setValue = (v) => { mLon._base = v; };
const mZoom = makeMockProp([]); mZoom.expression = ''; mZoom.expressionEnabled = true; mZoom.setValue = (v) => { mZoom._base = v; };
const mPitch = makeMockProp([]); mPitch.expression = ''; mPitch.expressionEnabled = true; mPitch.setValue = (v) => { mPitch._base = v; };
const mBear = makeMockProp([]); mBear.expression = ''; mBear.expressionEnabled = true; mBear.setValue = (v) => { mBear._base = v; };
const mSandbox = {
  $: { _opengeo: {} },
  KeyframeInterpolationType: { LINEAR: 'LINEAR', BEZIER: 'BEZIER' },
  KeyframeEase: function(s, i) { this.speed = s; this.influence = i; },
  MarkerValue: function(c) { this.comment = c; },
  opengeoResolveOuterComp: () => ({ time: 2.0, duration: 15, frameRate: 30, workAreaStart: 0, workAreaDuration: 15, width: 1920, height: 1080 }),
  findLayerByComment: () => liveController,
  opengeoGetCameraProperties: () => ({ lat: mLat, lon: mLon, zoom: mZoom, pitch: mPitch, bearing: mBear }),
  withUndoGroup: (_n, fn) => fn(),
  isFinite, Number, Math, String, Object, JSON
};
vm.createContext(mSandbox);
vm.runInContext(hostCode, mSandbox);

const mkRes = JSON.parse(mSandbox.opengeoApplyCameraMotionPreset({
  compId: 1, presetId: 'parabolic-fly-to', label: 'Parabolic Fly-To',
  controlMode: 'markers', previewCurve: 'smooth', startTime: 2.0, keyframes: flyLong.keyframes
}));
assert(mkRes.controlMode === 'markers' && mkRes.keyframesWritten === 0 && mkRes.markersAdded === 2,
  'Markers mode writes 0 keyframes, installs expressions, and adds 2 CAM IN/OUT markers');
assert(mZoom.expression.includes('OPENGEO_CAM_MOTION') && mLat.expression.includes('OPENGEO_CAM_MOTION'),
  'Markers mode stamps OPENGEO_CAM_MOTION expression on camera channels');

// Evaluate generated zoom expression in mock AE expression VM
const evalExpr = (expr, tVal) => vm.runInNewContext(expr, { time: tVal, value: 0, thisLayer: { marker: liveMarkerProp }, Math, String });
const zStart = evalExpr(mZoom.expression, 2.0);
const zMid = evalExpr(mZoom.expression, 2.0 + flyLong.duration / 2);
const zEnd = evalExpr(mZoom.expression, 2.0 + flyLong.duration);
assert(Math.abs(zStart - 9) < 0.05 && Math.abs(zMid - flyLong.keyframes[1].zoom) < 0.08 && Math.abs(zEnd - 9) < 0.05,
  `Generated marker zoom expression hits exact parabolic curve (start=${zStart.toFixed(2)}, mid=${zMid.toFixed(2)}, end=${zEnd.toFixed(2)})`);

// Dynamic retime: drag CAM OUT marker to 10.0s -> midpoint shifts to 6.0s!
liveMarkerProp._mks[1].time = 10.0;
const zRetimedMid = evalExpr(mZoom.expression, 6.0);
assert(Math.abs(zRetimedMid - flyLong.keyframes[1].zoom) < 0.08,
  `Dragging CAM OUT marker dynamically retimes apex to t=6.0s (got Z${zRetimedMid.toFixed(2)})`);

// Verify readKeyframes detects markers mode
const readMk = JSON.parse(mSandbox.opengeoReadCameraKeyframes(1));
assert(readMk.controlMode === 'markers' && readMk.markerRange && readMk.markerRange.end === 10.0,
  'opengeoReadCameraKeyframes detects controlMode=markers and updated CAM OUT marker time');

// Verify switching Markers -> Keyframes clears OPENGEO_CAM_MOTION expression
mSandbox.opengeoApplyCameraMotionPreset({
  compId: 1, presetId: 'cinematic-push-in', label: 'Push-In',
  controlMode: 'keyframes', applyMode: 'replace-all', startTime: 0, addMarkers: false, keyframes: pushEnd.keyframes
});
assert(mZoom.expression === '' && mLat.expression === '',
  'Switching from Markers mode to Keyframes mode cleanly removes OPENGEO_CAM_MOTION expressions');

// 10c. trajectoryScanner.jsx scans [CAM IN, CAM OUT] for expression-driven cameras (numKeys === 0)
const trajCode = fs.readFileSync(path.join(projectRoot, 'host/modules/trajectoryScanner.jsx'), 'utf8');
mLat.expression = '// OPENGEO_CAM_MOTION'; mLat.expressionEnabled = true; mLat._keys.length = 0;
mLon.expression = '// OPENGEO_CAM_MOTION'; mLon.expressionEnabled = true; mLon._keys.length = 0;
mZoom.expression = '// OPENGEO_CAM_MOTION'; mZoom.expressionEnabled = true; mZoom._keys.length = 0;
mPitch.expression = ''; mPitch._keys.length = 0; mBear.expression = ''; mBear._keys.length = 0;
mLat.valueAtTime = (t) => 36 + t * 0.1; mLon.valueAtTime = () => 3; mZoom.valueAtTime = () => 7;
mPitch.valueAtTime = () => 0; mBear.valueAtTime = () => 0;
const fxMap = { Latitude: mLat, Longitude: mLon, Zoom: mZoom, Pitch: mPitch, Bearing: mBear };
const trajController = {
  property(name) {
    if (name === 'ADBE Marker') return liveMarkerProp;
    if (name === 'ADBE Effect Parade') return { property: (n) => fxMap[n] ? { property: () => fxMap[n] } : null };
    return null;
  }
};
mSandbox.findLayerByComment = () => trajController;
vm.runInContext(trajCode, mSandbox);
const trajRes = JSON.parse(mSandbox.opengeoGetTimelineTrajectory(1, 15));
assert(Array.isArray(trajRes.frames) && trajRes.frames.length >= 4,
  `trajectoryScanner scans marker range when expressionEnabled=true and numKeys=0 (${trajRes.frames.length} samples)`);
mSandbox.opengeoClearCameraKeyframes(1);
assert(mLat.expression === '' && liveMarkerProp.numKeys === 0,
  'opengeoClearCameraKeyframes clears OPENGEO_CAM_MOTION expressions and CAM IN/OUT markers');

// 10d. metadataSync.jsx protects expression-driven properties from Live Sync overwrite
const metaCode = fs.readFileSync(path.join(projectRoot, 'host/modules/metadataSync.jsx'), 'utf8');
const metaSandbox = { $: { _opengeo: {} }, isFinite, parseFloat, Number, Math, String, Object, JSON };
vm.createContext(metaSandbox);
vm.runInContext(metaCode, metaSandbox);
assert(metaSandbox.opengeoCanSetCameraControlValue({ numKeys: 0, expressionEnabled: true, expression: '// OPENGEO_CAM_MOTION' }, 0, false) === false,
  'metadataSync.opengeoCanSetCameraControlValue blocks Live Sync on expression-driven sliders');

// 10e. Inverse Pitch/Bearing screenToMapPoint hit-testing accuracy
cv.viewport.width = 640; cv.viewport.height = 480;
cv.viewport.pitch = 35; cv.viewport.bearing = 90;
const testMapPt = { x: 420, y: 180 };
const pitchRad = (35 * Math.PI) / 180;
const tiltScaleY = Math.max(0.66, Math.cos(pitchRad));
const bRad = (-90 * Math.PI) / 180;
const mdx = testMapPt.x - 320; const mdy = testMapPt.y - 240;
const sx = 320 + (mdx * Math.cos(bRad) - mdy * Math.sin(bRad));
const sy = 240 + (mdx * Math.sin(bRad) + mdy * Math.cos(bRad)) * tiltScaleY;
const inv = cv.screenToMapPoint(sx, sy);
assert(Math.hypot(inv.x - testMapPt.x, inv.y - testMapPt.y) < 0.01,
  `screenToMapPoint accurately inverts Pitch=35/Bearing=90 transform (err < 0.01px)`);

// 11. Static HTML / JS / CSS Security, Responsive & Visual Guardrails
const html = fs.readFileSync(path.join(projectRoot, 'client/partials/11-modal-camera-motion.html'), 'utf8');
const cmCss = fs.readFileSync(path.join(projectRoot, 'client/css/modules/20-camera-motion.css'), 'utf8');
const cvSrc = fs.readFileSync(path.join(projectRoot, 'client/js/ui/CameraMotionCanvasView.js'), 'utf8');
const btnTags = html.match(/<button\b[^>]*>/g) || [];
assert(btnTags.length >= 14 && btnTags.every(tag => /\btitle="/.test(tag)), `All ${btnTags.length} <button> tags in Camera Motion modal have title attributes`);
assert(html.includes('id="cm-stage-a"') && html.includes('id="cm-stage-b"') &&
  html.includes('id="cm-stage-map"') && html.includes('id="cm-live-badge"') &&
  html.includes('id="cm-map-tools"') && html.includes('id="cm-map-drag"') &&
  html.includes('id="cm-map-place-a"') && html.includes('id="cm-map-place-b"') &&
  html.includes('id="cm-shot-zoom"') && html.includes('id="cm-ae-timeline-info"') &&
  html.includes('id="cm-mode-keyframes"') && html.includes('id="cm-mode-markers"'),
  'Modal includes unified Live Viewfinder switcher (Start A / End B / Map Pins), map tools, live badge, 5-DOF inputs, AE readout, and Keyframes/Markers toggle');
assert(!/id="cm-shot-cards"[^>]*display:\s*none/.test(html), 'Start A / End B shot cards are visible by default');
assert(cmCss.includes('calc(100vw - 16px)') && cmCss.includes('@media (max-width: 780px)') && cmCss.includes('-webkit-slider-thumb'),
  'CSS enforces viewport-safe width, responsive CEP breakpoints, and emerald custom sliders');
assert(cvSrc.includes('tiles:renderReady') && cvSrc.includes('(cached && cached.img) ? cached.img : cached'),
  'CameraMotionCanvasView draws direct ImageBitmap cache entries and listens to tiles:renderReady');
for (const rel of [
  'client/js/core/CameraMotionCatalog.js',
  'client/js/core/CameraMotionGenerator.js',
  'client/js/ui/CameraMotionCanvasView.js',
  'client/js/ui/CameraMotionModal.js'
]) {
  const src = fs.readFileSync(path.join(projectRoot, rel), 'utf8');
  assert(!/\.(?:innerHTML|outerHTML)\s*=/.test(src), `${rel} has zero innerHTML/outerHTML assignments`);
  const maxLines = rel.endsWith('CameraMotionModal.js') ? 800 : 900;
  assert(src.split('\n').length <= maxLines, `${rel} stays under ${maxLines}-line ceiling (${src.split('\n').length} lines)`);
}

// 12. Behavioral Live Viewfinder & Map Pins tests against CameraMotionModal
const CameraMotionModal = require(path.join(projectRoot, 'client/js/ui/CameraMotionModal.js'));
const modal = new CameraMotionModal({});
let focusCalls = 0;
let fitCalls = 0;
let lastFocused = null;
const mockFramed = { lat: 35.12, lng: 4.88, zoom: 8.4, pitch: 22, bearing: 145 };
modal.canvasView = {
  getFramedShot: () => Object.assign({}, mockFramed),
  captureSnapshot: () => 'data:image/jpeg;base64,thumb_' + mockFramed.lat,
  focusShot: (s) => { focusCalls++; lastFocused = s; },
  fitKeyframes: () => { fitCalls++; },
  scheduleRender: () => {},
  setPreviewSample: () => {},
  setPickMode: () => {},
  dispose: () => {}
};
modal.state.presetId = 'cinematic-push-in';
modal.state.duration = 6.2;

// 12a. Live-binding in frameA updates shotA & thumbA with zero snap
modal.onCanvasCameraChanged(Object.assign({}, mockFramed), true);
assert(focusCalls === 0 && fitCalls === 0 && modal.state.shotA.lat === 35.12 && modal.state.shotA.zoom === 8.4 && modal.state.thumbA.includes('35.12'),
  'frameA live-binds framed view into shotA and thumbA with zero canvas snap');

// 12b. First-time entry to frameB promotes single -> parabolic-fly-to, keeps duration, copies current view, zero snap
modal.setStageMode('frameB');
assert(focusCalls === 0 && fitCalls === 0 &&
  modal.getStageMode() === 'frameB' &&
  modal.state.presetId === 'parabolic-fly-to' &&
  Math.abs(modal.state.duration - 6.2) < 0.001 &&
  modal.state.shotB.lat === 35.12 && modal._shotBSet === true,
  'First-time setStageMode("frameB") promotes to Fly-To, preserves duration, copies view, zero snap');

// 12c. Moving in frameB live-updates shotB & thumbB
mockFramed.lat = 37.9; mockFramed.lng = 6.1; mockFramed.zoom = 5.5; mockFramed.pitch = 30; mockFramed.bearing = 210;
modal.onCanvasCameraChanged(Object.assign({}, mockFramed), true);
assert(modal.state.shotB.lat === 37.9 && modal.state.shotB.zoom === 5.5 && modal.state.thumbB.includes('37.9'),
  'frameB live-binds framed view into shotB and thumbB');

// 12d. Switching back to frameA / frameB focuses each saved shot cleanly
focusCalls = 0; fitCalls = 0;
modal.setStageMode('frameA');
assert(focusCalls === 1 && lastFocused.lat === 35.12, 'setStageMode("frameA") jumps to saved shotA');
focusCalls = 0;
modal.setStageMode('frameB');
assert(focusCalls === 1 && lastFocused.lat === 37.9, 'setStageMode("frameB") jumps to saved shotB');

// 12e. Map Pins mode: overview panning does NOT overwrite shots, dragging pin preserves zoom/pitch/bearing
focusCalls = 0; fitCalls = 0;
modal.setStageMode('map');
assert(modal.getStageMode() === 'map' && fitCalls === 1, 'setStageMode("map") fits overview trajectory');
modal.onCanvasCameraChanged({ lat: 10, lng: 20, zoom: 2.0, pitch: 0, bearing: 0 }, true);
assert(modal.state.shotA.lat === 35.12 && modal.state.shotB.lat === 37.9,
  'Panning in Map Pins mode does not overwrite shotA or shotB');
modal.setShotCoord('B', 40.5, 9.2);
assert(Math.abs(modal.state.shotB.lat - 40.5) < 1e-6 && Math.abs(modal.state.shotB.lng - 9.2) < 1e-6 && modal.state.shotB.zoom === 5.5 && modal.state.shotB.pitch === 30 && modal.state.shotB.bearing === 210,
  'Dragging Pin B updates lat/lng while preserving saved zoom/pitch/bearing');

// 12f. Swapping A <-> B must NEVER snap or reset zoom
focusCalls = 0; fitCalls = 0;
modal._swapShots();
assert(focusCalls === 0 && fitCalls === 0 && modal.state.shotA.lat === 40.5 && modal.state.shotB.lat === 35.12,
  '_swapShots() swaps A and B cleanly without snapping canvas');

modal.dispose();

// 13. Post-audit architecture & P0 regression guards
const modalSrc = fs.readFileSync(path.join(projectRoot, 'client/js/ui/CameraMotionModal.js'), 'utf8');
assert(!/\bthis\.app\./.test(modalSrc), 'CameraMotionModal.js has ZERO direct this.app.* accesses (100% SystemContext facade)');
assert(cmCss.includes('var(--z-modal-backdrop, 2000)'), 'CameraMotion .cm-overlay uses --z-modal-backdrop (2000) instead of colliding 2250');
const routeRendererSrc = fs.readFileSync(path.join(projectRoot, 'client/js/ui/route-studio/RouteCanvasRenderer.js'), 'utf8');
const ghostCallIdx = routeRendererSrc.indexOf('this._renderGhostCompRoutes(');
const legsLoopIdx = routeRendererSrc.indexOf('for (let li = 0; li < legs.length; li++)', ghostCallIdx);
const betweenBody = ghostCallIdx > 0 && legsLoopIdx > ghostCallIdx ? routeRendererSrc.slice(ghostCallIdx, legsLoopIdx) : '';
assert(betweenBody.length > 0 && !betweenBody.includes('this._ghostNodes = [];'),
  'RouteCanvasRenderer does not wipe _ghostNodes after _renderGhostCompRoutes inside _renderModalMap');

// Verify _stopMainPreview restores main camera pose when closed mid-preview
let restoredPose = null;
const restoreModal = new CameraMotionModal({
  systemContext: {
    createFacade: () => ({
      camera: {
        previewPose: (p) => { restoredPose = p; },
        triggerTileUpdate: () => {}
      }
    })
  }
});
restoreModal._mainPreviewRestore = { lat: 36.75, lng: 3.05, compZoom: 7.2, pitch: 15, bearing: 45 };
restoreModal._stopMainPreview();
assert(restoredPose && restoredPose.lat === 36.75 && restoredPose.compZoom === 7.2 && restoreModal._mainPreviewRestore === null,
  'CameraMotionModal._stopMainPreview restores saved main camera pose on close mid-preview');
restoreModal.dispose();

console.log('====================================');
console.log(`Camera Motion Tests: Passed: ${passed} | Failed: ${failed}`);
console.log('====================================');
if (failed > 0) process.exit(1);
