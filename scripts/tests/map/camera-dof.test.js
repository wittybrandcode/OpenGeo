'use strict';

/**
 * After Effects Camera Depth of Field (DOF) Tests
 * Verifies:
 *  1. Host compositionRig.jsx defines opengeoGetCameraDof & opengeoSetCameraDof.
 *  2. bridgeDispatcher.jsx and 03-ae-sync manifest register camera.getDof & camera.setDof.
 *  3. Mock AE ExtendScript round-trip: auto-focus expression, manual focus, toggle OFF preserves params.
 *  4. CameraDofController preset application, clamping, toggle payload, and syncFromHost hydration.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..', '..', '..');
const rigPath = path.join(root, 'host/modules/compositionRig.jsx');
const rigSrc = fs.readFileSync(rigPath, 'utf8');
const dispatcherSrc = fs.readFileSync(path.join(root, 'host/modules/bridgeDispatcher.jsx'), 'utf8');
const syncManifest = JSON.parse(fs.readFileSync(path.join(root, 'systems/03-ae-sync/system.manifest.json'), 'utf8'));
const CameraDofController = require(path.join(root, 'client/js/ui/CameraDofController.js'));

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    throw err;
  }
}

function makeProp(initialVal) {
  return {
    value: initialVal,
    expression: '',
    setValue(v) { this.value = v; }
  };
}

function makeMockRigContext() {
  const camOptsProps = {
    'ADBE Camera Depth of Field': makeProp(0),
    'ADBE Camera Aperture': makeProp(50),
    'ADBE Camera Blur Level': makeProp(100),
    'ADBE Camera Focus Distance': makeProp(1874),
    'ADBE Camera Zoom': makeProp(2000)
  };
  const camOpts = {
    property(name) { return camOptsProps[name] || null; }
  };
  const cameraLayer = {
    name: 'OpenGeo Camera',
    comment: 'opengeo:camera',
    property(name) { return name === 'ADBE Camera Options Group' ? camOpts : null; }
  };
  const comp = {
    id: 42,
    width: 1920,
    height: 1080,
    layers: {}
  };
  const ctx = {
    $: { _opengeo: {} },
    JSON,
    Math,
    Number,
    String,
    Boolean,
    isFinite,
    opengeoIsValidObject: (o) => Boolean(o),
    opengeoResolveOuterComp: (id) => (id === 42 ? comp : null),
    ensureComp: (id) => (id === 42 ? comp : null),
    findOpenGeoControllerLayer: () => null,
    findLayerByComment: (_c, comment) => (comment === 'opengeo:camera' ? cameraLayer : null),
    findLayerByName: (_c, name) => (name === 'OpenGeo Camera' ? cameraLayer : null),
    opengeoProp: (parent, matchName, fallback) => (parent && parent.property ? (parent.property(matchName) || parent.property(fallback)) : null),
    withUndoGroup: (_name, fn) => fn()
  };
  vm.runInNewContext(rigSrc, ctx, { filename: 'compositionRig.jsx' });
  return { ctx, camOptsProps };
}

(async () => {
  console.log('Running Camera Depth of Field (DOF) tests...');

  await test('compositionRig.jsx, bridgeDispatcher.jsx, and 03-ae-sync manifest wire DOF commands', () => {
    for (const token of [
      'function opengeoGetCameraDof',
      'function opengeoSetCameraDof',
      'ADBE Camera Options Group',
      'ADBE Camera Depth of Field',
      'ADBE Camera Aperture',
      'ADBE Camera Blur Level',
      'ADBE Camera Focus Distance',
      'OPENGEO_AUTO_FOCUS'
    ]) {
      assert(rigSrc.includes(token), `compositionRig.jsx missing ${token}`);
    }
    assert(dispatcherSrc.includes("'camera.getDof'"), 'bridgeDispatcher missing camera.getDof');
    assert(dispatcherSrc.includes("'camera.setDof'"), 'bridgeDispatcher missing camera.setDof');
    assert(syncManifest.host.commands.includes('camera.getDof'), '03-ae-sync manifest missing camera.getDof');
    assert(syncManifest.host.commands.includes('camera.setDof'), '03-ae-sync manifest missing camera.setDof');
  });

  await test('opengeoSetCameraDof & opengeoGetCameraDof round-trip auto-focus, manual focus, and OFF cleanly', () => {
    const { ctx, camOptsProps } = makeMockRigContext();

    // Turn ON with auto-focus + offset
    const setOnRaw = ctx.opengeoSetCameraDof(42, {
      enabled: true,
      aperture: 65,
      blurLevel: 115,
      autoFocus: true,
      focusOffset: -120
    });
    const setOn = JSON.parse(setOnRaw);
    assert.strictEqual(setOn.enabled, true);
    assert.strictEqual(camOptsProps['ADBE Camera Depth of Field'].value, 1);
    assert.strictEqual(camOptsProps['ADBE Camera Aperture'].value, 65);
    assert.strictEqual(camOptsProps['ADBE Camera Blur Level'].value, 115);
    assert(camOptsProps['ADBE Camera Focus Distance'].expression.includes('OPENGEO_AUTO_FOCUS'));
    assert(camOptsProps['ADBE Camera Focus Distance'].expression.includes('/*OFF:-120*/'));

    const readOn = JSON.parse(ctx.opengeoGetCameraDof(42));
    assert.strictEqual(readOn.enabled, true);
    assert.strictEqual(readOn.aperture, 65);
    assert.strictEqual(readOn.blurLevel, 115);
    assert.strictEqual(readOn.autoFocus, true);
    assert.strictEqual(readOn.focusOffset, -120);

    // Switch to manual focus
    ctx.opengeoSetCameraDof(42, {
      enabled: true,
      aperture: 135,
      blurLevel: 150,
      autoFocus: false,
      focusOffset: 250
    });
    assert.strictEqual(camOptsProps['ADBE Camera Focus Distance'].expression, '');
    assert.strictEqual(camOptsProps['ADBE Camera Focus Distance'].value, 2250);
    const readManual = JSON.parse(ctx.opengeoGetCameraDof(42));
    assert.strictEqual(readManual.autoFocus, false);
    assert.strictEqual(readManual.focusDistance, 2250);

    // Toggle OFF preserves aperture & blur
    ctx.opengeoSetCameraDof(42, {
      enabled: false,
      aperture: 135,
      blurLevel: 150,
      autoFocus: false,
      focusOffset: 250
    });
    assert.strictEqual(camOptsProps['ADBE Camera Depth of Field'].value, 0);
    assert.strictEqual(camOptsProps['ADBE Camera Aperture'].value, 135);
    assert.strictEqual(camOptsProps['ADBE Camera Blur Level'].value, 150);

    // Missing comp returns error
    const errRes = ctx.opengeoSetCameraDof(999, { enabled: true });
    assert(String(errRes).startsWith('error: [NO_ACTIVE_COMP]'));
  });

  await test('CameraDofController applies presets, toggles DOF, and hydrates from host', async () => {
    const calls = [];
    const ctrl = new CameraDofController({
      activeCompId: 42,
      viewport: { pitch: 0 },
      aeBridge: {
        invoke: async (cmd, args) => {
          calls.push({ cmd, args });
          if (cmd === 'camera.getDof') {
            return { hasComp: true, hasCamera: true, enabled: true, aperture: 32, blurLevel: 85, autoFocus: true, focusOffset: 0 };
          }
          return Object.assign({ hasComp: true, hasCamera: true }, args);
        }
      }
    });

    await ctrl.applyPreset('tiltshift');
    assert.strictEqual(ctrl.state.enabled, true);
    assert.strictEqual(ctrl.state.aperture, 135);
    assert.strictEqual(ctrl.state.blurLevel, 150);
    assert.strictEqual(ctrl.state.preset, 'tiltshift');
    assert.strictEqual(calls[0].cmd, 'camera.setDof');
    assert.strictEqual(calls[0].args.aperture, 135);

    await ctrl.toggleEnabled();
    assert.strictEqual(ctrl.state.enabled, false);
    assert.strictEqual(calls[1].args.enabled, false);

    await ctrl.syncFromHost(42);
    assert.strictEqual(calls[2].cmd, 'camera.getDof');
    assert.strictEqual(ctrl.state.enabled, true);
    assert.strictEqual(ctrl.state.preset, 'subtle');

    ctrl.dispose();
  });

  console.log(`ALL ${passed} Camera DOF tests passed.`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

