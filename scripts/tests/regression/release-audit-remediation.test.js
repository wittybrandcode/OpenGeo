'use strict';

/**
 * OpenGeo Production Release Audit Remediation Suite
 * Behavioral verification for P0 blockers and high-impact P1 fixes across all 5 audit waves.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..', '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function loadGlobal(rel, sandbox) {
  vm.runInNewContext(read(rel), sandbox, { filename: rel });
  return sandbox;
}

async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`\n[release-audit-remediation] FAILED: ${name}`);
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
  }
}

async function main() {
  console.log('--- OpenGeo Production Release Audit Remediation Suite ---');

  // T1 (P0-01 + P1-A02): Label Engine Plate Border Roundness valid syntax + slide-up/pop preservation
  await test('P0-01 & P1-A02: labelEngineHost Plate Border Roundness compiles cleanly and slide-up/pop preserve base expressions', () => {
    const expressions = [];
    const makeProp = (name) => {
      const children = {};
      const prop = {
        name,
        value: [0, 0, 0],
        expression: '',
        numKeys: 0,
        setValue(v) { this.value = v; },
        addProperty(matchName) {
          const child = makeProp(matchName);
          children[matchName] = child;
          return child;
        },
        property(key) {
          if (key === 1 || key === 2 || key === 3 || key === 4 || key === 5) return makeProp(String(key));
          if (!children[key]) children[key] = makeProp(String(key));
          return children[key];
        }
      };
      Object.defineProperty(prop, 'expression', {
        get() { return this._expr || ''; },
        set(v) { this._expr = String(v || ''); if (this._expr) expressions.push({ name: this.name, expr: this._expr }); }
      });
      return prop;
    };
    const textLayer = {
      name: 'Algeria Label',
      comment: 'opengeo:feature:dza:label',
      threeDLayer: true,
      index: 2,
      _props: {},
      property(k) {
        if (!this._props[k]) this._props[k] = makeProp(k);
        return this._props[k];
      }
    };
    const origAnc = 'try { var r = sourceRectAtTime(time, false); [r.left + r.width / 2, r.top + r.height * 1.0, 0]; } catch(e) { value; }';
    const origSc = 'var sc = 100; try { sc = thisComp.layer("Shape").effect("Label Size")(1).value; } catch(e) {} [sc, sc, sc];';
    textLayer.property('ADBE Transform Group').property('ADBE Anchor Point').expression = origAnc;
    textLayer.property('ADBE Transform Group').property('ADBE Scale').expression = origSc;
    expressions.length = 0;

    const comp = {
      time: 0,
      duration: 10,
      layers: {
        addShape() {
          return {
            name: '',
            comment: '',
            threeDLayer: false,
            parent: null,
            moveAfter() {},
            _props: {},
            property(k) {
              if (!this._props[k]) this._props[k] = makeProp(k);
              return this._props[k];
            }
          };
        }
      }
    };
    const sandbox = {
      $: { _opengeo: {} },
      Math, Number, String, Boolean, Array, Object, isFinite,
      MarkerValue: function MarkerValue(c) { this.comment = c; this.duration = 0; },
      opengeoProp(obj, a, b) { return obj && obj.property ? (obj.property(a) || obj.property(b)) : null; },
      opengeoTransformProp(layer, a, b) { return layer.property('ADBE Transform Group').property(a); },
      opengeoVectorAddColor(fx, n, v) { const p = fx.addProperty('ADBE Color Control'); p.name = n; return p; },
      opengeoVectorAddSlider(fx, n, v) { const p = fx.addProperty('ADBE Slider Control'); p.name = n; return p; },
      opengeoVectorAddCheckbox(fx, n, v) { const p = fx.addProperty('ADBE Checkbox Control'); p.name = n; return p; },
      opengeoSetPropValueSafe(p, c, v) { if (p && p.setValue) p.setValue(v); }
    };
    loadGlobal('host/modules/labelEngineHost.jsx', sandbox);

    sandbox.opengeoLabelAttachToTextLayer(comp, textLayer, {
      category: 'region',
      profile: {
        plateStyle: 'box',
        borderAlign: 'outside',
        borderWidth: 3,
        cornerRadius: 6,
        motionStyle: 'slide-up'
      },
      applyOwnMotion: true,
      addMarkers: false
    });
    assert.ok(expressions.length > 0, 'Expected generated AE expressions');
    for (const item of expressions) {
      assert.doesNotThrow(() => new Function(item.expr), `Invalid JS syntax in AE expression (${item.name}): ${item.expr}`);
    }
    const ancAfterSlide = textLayer.property('ADBE Transform Group').property('ADBE Anchor Point').expression;
    assert.ok(ancAfterSlide.indexOf('sourceRectAtTime') !== -1 && ancAfterSlide.indexOf('/* OG_SLIDE_UP */') !== -1, 'slide-up must preserve sourceRectAtTime centering');
    // Switching back to fade restores original anchor cleanly
    sandbox.opengeoLabelApplyMotionToText(textLayer, { motionStyle: 'fade', motionDuration: 0.4, displayDuration: 4, useMarkers: true, fadeOut: true }, true, 'region');
    assert.strictEqual(textLayer.property('ADBE Transform Group').property('ADBE Anchor Point').expression, origAnc);
    // Pop preserves & restores scale expression
    sandbox.opengeoLabelApplyMotionToText(textLayer, { motionStyle: 'pop', motionDuration: 0.4, displayDuration: 4, useMarkers: true, fadeOut: true }, true, 'region');
    const scAfterPop = textLayer.property('ADBE Transform Group').property('ADBE Scale').expression;
    assert.ok(scAfterPop.indexOf('/* OG_POP_SCALE */') !== -1 && scAfterPop.indexOf('Label Size') !== -1, 'pop must preserve base scale expression');
    sandbox.opengeoLabelApplyMotionToText(textLayer, { motionStyle: 'fade', motionDuration: 0.4, displayDuration: 4, useMarkers: true, fadeOut: true }, true, 'region');
    assert.strictEqual(textLayer.property('ADBE Transform Group').property('ADBE Scale').expression, origSc);
  });

  // T2 (P0-02): All 14 vector/route/path camera-follow call sites pass ctrlVar: 'map'
  await test('P0-02: all vector/route/path camera-follow call sites bind ctrlVar: "map"', () => {
    const files = [
      'host/modules/vector/vectorExpressions.jsx',
      'host/modules/vectorHost.jsx',
      'host/modules/route/routeEndpointsHost.jsx',
      'host/modules/route/routeRigHost.jsx',
      'host/modules/route/routeLivePatchHost.jsx',
      'host/modules/path/pathStopsHost.jsx',
      'host/modules/path/pathLivePatchHost.jsx'
    ];
    let totalCalls = 0;
    for (const rel of files) {
      const src = read(rel);
      const matches = src.match(/opengeoBuildCameraFollowExpression\s*\(\{[\s\S]*?\}\)/g) || [];
      assert.ok(matches.length > 0, `Expected camera follow call in ${rel}`);
      for (const m of matches) {
        totalCalls++;
        assert.ok(/ctrlVar\s*:\s*'map'/.test(m), `Missing ctrlVar: 'map' in ${rel}: ${m}`);
      }
    }
    assert.strictEqual(totalCalls, 14, `Expected 14 call sites, found ${totalCalls}`);
  });

  // T3 (P0-03): routeLivePatchHost sets/clears Anchor Point, Orientation & Rotate X across arch3d <-> planar
  await test('P0-03: routeLivePatchHost properly switches transform rig between arch3d and planar', () => {
    const src = read('host/modules/route/routeLivePatchHost.jsx');
    assert.ok(src.indexOf("anchorProp3d.setValue([0, 0, 0])") !== -1, 'arch3d branch must reset Anchor Point');
    assert.ok(src.indexOf('effect("Arch Tilt")(1).value') !== -1, 'arch3d branch must bind X Rotation to Arch Tilt');
    assert.ok(src.indexOf('opengeoVectorBindToMap(primaryShape, mapLayerName, null') !== -1, 'planar branch must re-bind map transform');
    assert.ok(src.indexOf('oriPlanar.setValue([0, 0, 0])') !== -1, 'planar branch must reset Orientation');
    assert.ok(src.indexOf('rxPlanar.setValue(0)') !== -1, 'planar branch must reset X Rotation');
  });

  // T4 (P0-04): MetadataManager & SyncManager refresh StoragePathService across project switches
  await test('P0-04: MetadataManager refreshes active project path when switching from Project A to Project B', async () => {
    const StoragePathService = require(path.join(root, 'client/js/core/StoragePathService.js'));
    const MetadataManager = require(path.join(root, 'client/js/ae/MetadataManager.js'));
    global.StoragePathService = StoragePathService;
    try {
      StoragePathService.setActiveProjectPath('C:/Projects/ProjectA');
      const fakeBridge = {
        async invoke(cmd) {
          assert.strictEqual(cmd, 'project.getState');
          return { isSaved: true, path: 'C:/Projects/ProjectB' };
        }
      };
      const mm = new MetadataManager(fakeBridge);
      const dir = await mm._resolveMetadataDir();
      assert.ok(dir.replace(/\\/g, '/').indexOf('ProjectB/OpenGeo_Assets/Metadata') !== -1, `Expected ProjectB dir, got: ${dir}`);
      assert.strictEqual(StoragePathService.getActiveProjectPath(), 'C:/Projects/ProjectB');
    } finally {
      StoragePathService.setActiveProjectPath(null);
      delete global.StoragePathService;
    }
  });

  // T5 (P0-05): GeoJSON Live Sync saves canonical studioState schema (selectedIndices + featureOverrides)
  await test('P0-05: GeoJSON Studio _buildStudioState and Live Sync preserve selectedIndices and featureOverrides', () => {
    const box = { module: { exports: {} }, exports: {}, window: {}, Set, Number, String, Boolean, Array, Object, Math, isFinite };
    box.global = box;
    loadGlobal('client/js/ui/GeoJSONImportModal.js', box);
    loadGlobal('client/js/ui/geojson-studio/GeoJSONSidebarChoropleth.js', box);
    const Modal = box.window.GeoJSONImportModal;
    const modal = Object.create(Modal.prototype);
    modal.activeMode = 'separate';
    modal.fileInfo = { name: 'dz.geojson', size: 1234 };
    modal._elements = {
      optLabels: { checked: true },
      optUpright: { checked: false },
      optFitCamera: { checked: true },
      optSimplify: { checked: true },
      blocName: { value: 'DZ' },
      blocColor: { value: '#10b981' }
    };
    modal.features = [
      { rawIndex: 0, selected: false, fillColor: '#111111', fillOpacity: 50 },
      { rawIndex: 2, selected: true, fillColor: '#ff00aa', fillOpacity: 82 }
    ];
    const st = modal._buildStudioState();
    assert.deepStrictEqual(Array.from(st.selectedIndices), [2]);
    assert.strictEqual(st.featureOverrides[2].fillColor, '#ff00aa');
    assert.strictEqual(st.featureOverrides[2].fillOpacity, 82);
    const choroplethSrc = read('client/js/ui/geojson-studio/GeoJSONSidebarChoropleth.js');
    assert.ok(choroplethSrc.indexOf('this._buildStudioState(selected)') !== -1, 'Live Sync must persist via _buildStudioState');
  });

  // T6 (P0-06): CameraMotionGenerator extracts all 4 canonical OpenGeo FeatureRegistry record types
  await test('P0-06: CameraMotionGenerator extracts Route, Path, Pin, and GeoJSON/Country canonical FeatureRegistry records', () => {
    const gen = require(path.join(root, 'client/js/core/CameraMotionGenerator.js'));
    // Route Arc (routeState)
    const routePts = gen.extractFeatureTrajectoryPoints({
      id: 'r1', type: 'route', name: 'Algiers → Paris',
      previewPayload: { routeState: { startLat: 36.75, startLng: 3.05, endLat: 48.85, endLng: 2.35 } }
    });
    assert.ok(routePts.length >= 10, 'Route Arc must yield trajectory points');
    const routeShot = gen.extractFeatureShot({
      id: 'r1', type: 'route', name: 'Algiers → Paris',
      previewPayload: { routeState: { startLat: 36.75, startLng: 3.05, endLat: 48.85, endLng: 2.35 } }
    }, 1920, 1080);
    assert.ok(routeShot && Number.isFinite(routeShot.zoom) && routeShot.label === 'Algiers → Paris');

    // Ground Path (pathState.nodes)
    const pathPts = gen.extractFeatureTrajectoryPoints({
      id: 'p1', type: 'path', name: 'Coastal Road',
      previewPayload: { pathState: { nodes: [{ lat: 36.7, lng: 3.0 }, { lat: 35.7, lng: -0.6 }] } }
    });
    assert.strictEqual(pathPts.length, 2);

    // Spatial Pin (anchor)
    const pinShot = gen.extractFeatureShot({
      id: 'pin1', type: 'pin', name: 'Oran',
      anchor: { lat: 35.697, lng: -0.633 }
    }, 1920, 1080);
    assert.ok(pinShot && Math.abs(pinShot.lat - 35.697) < 0.01 && Math.abs(pinShot.lng + 0.633) < 0.01);

    // Country / GeoJSON (bounds [south, north, west, east])
    const gjShot = gen.extractFeatureShot({
      id: 'dza', type: 'country', name: 'Algeria',
      bounds: [18.96, 37.09, -8.67, 11.98]
    }, 1920, 1080);
    assert.ok(gjShot && gjShot.lat > 20 && gjShot.lat < 36 && gjShot.lng > -5 && gjShot.lng < 10);
  });

  // T7 (P1-B02, P1-B03, P1-B04, P1-B09): SystemContext facades, FeatureRegistry pinMeta & MapState.getCompZoom
  await test('P1-B02/B03/B04/B09: SystemContext livePatch/bridge facades, FeatureRegistry pinMeta & MapState.getCompZoom', async () => {
    const lpMod = require(path.join(root, 'client/js/core/LivePropertyPatcher.js'));
    const LivePropertyPatcher = lpMod.LivePropertyPatcher || lpMod;
    const scMod = require(path.join(root, 'client/js/core/SystemContext.js'));
    const SystemContext = scMod.SystemContext || scMod;
    const frMod = require(path.join(root, 'client/js/core/FeatureRegistry.js'));
    const FeatureRegistry = frMod.FeatureRegistry || frMod;

    let capturedJobManager = null;
    const fakeJobManager = { id: 'jm-1', startJob: () => 'j1' };
    const lp = new LivePropertyPatcher();
    const mgr = new SystemContext({
      jobManager: fakeJobManager,
      aeBridge: {
        invokeWithPayloadFile(cmd, payload, jm) { capturedJobManager = jm; return Promise.resolve({ ok: true }); }
      }
    });
    mgr.setLivePatcher(lp);
    const facade = mgr.createFacade();

    facade.livePatch.setRebuildNeeded('route:r1', true);
    assert.strictEqual(facade.livePatch.isRebuildNeeded('route:r1'), true);
    facade.livePatch.clearAllRebuildNeeded();
    assert.strictEqual(facade.livePatch.isRebuildNeeded('route:r1'), false);

    await facade.bridge.invokeWithPayloadFile('vector.import', { test: 1 }, {});
    assert.strictEqual(capturedJobManager, fakeJobManager, 'invokeWithPayloadFile must pass app.jobManager');

    const reg = new FeatureRegistry();
    reg.upsert({
      id: 'pin-1', type: 'pin', name: 'HQ',
      anchor: { lat: 36.75, lng: 3.05 },
      pinMeta: { color: '#10b981', altitude: 120, autoOrient: true, iconStyle: 'teardrop' }
    });
    const stored = reg.get('pin-1');
    assert.ok(stored && stored.pinMeta && stored.pinMeta.color === '#10b981' && stored.pinMeta.altitude === 120);

    const msBox = { Math, Number, String, Boolean, Array, Object, isFinite, MercatorProjection: { clampLat: v => v, normalizeLng: v => v } };
    vm.runInNewContext(read('client/js/MapState.js') + '\nthis.MapState = MapState;', msBox, { filename: 'client/js/MapState.js' });
    const ms = new msBox.MapState();
    ms.compZoom = 7.5;
    assert.strictEqual(ms.getCompZoom(), 7.5);
  });

  // T8 (P1-C07, P1-C08, P1-C10, P1-C14): Antimeridian Auto-Fly, Mercator clamp, Path smoothing & KML/GPX parsing
  await test('P1-C07/C08/C10/C14: Antimeridian flyover, Mercator clamp, Path smoothing & KML/GPX import', () => {
    const GeoRouteMath = require(path.join(root, 'client/js/core/geometry/GeoRouteMath.js'));
    const MercatorMath = require(path.join(root, 'client/js/core/geometry/MercatorMath.js'));
    const GeoPathMath = require(path.join(root, 'client/js/core/geometry/GeoPathMath.js'));

    // Tokyo (139.69) -> Los Angeles (-118.24) must unwrap continuously eastward (~139 -> ~190 -> ~241)
    const kfs = GeoRouteMath.computeCameraFlyoverKeyframes({
      startLat: 35.68, startLng: 139.69, endLat: 34.05, endLng: -118.24, arcMode: 'arch3d', revealDuration: 3
    });
    assert.strictEqual(kfs.length, 3);
    assert.ok(Math.abs(kfs[2].lng - kfs[1].lng) < 100, `End lng ${kfs[2].lng} must continue smoothly from mid ${kfs[1].lng}`);

    // Mercator zoom dip below z1 must not slingshot backwards
    const traj = MercatorMath.screenSpaceTrajectoryPoint(
      { lat: 10, lng: 0, zoom: 6 },
      { lat: 10, lng: 20, zoom: 8 },
      0.2,
      { currentZoom: 4 }
    );
    assert.ok(traj.lng >= -0.01 && traj.lng <= 20.01, `Trajectory lng ${traj.lng} must stay within [0, 20]`);

    // sampleRingAtProgress with null cumArc & turnSmoothing
    const ring = [[0, 0], [100, 0], [100, 100]];
    const s = GeoPathMath.sampleRingAtProgress(ring, null, 0.5, 40);
    assert.ok(s && Number.isFinite(s.x) && Number.isFinite(s.angleRad));

    // Multi-placemark KML (Point before LineString)
    const kml = `<kml><Document><Placemark><Point><coordinates>3.0,36.7,0</coordinates></Point></Placemark><Placemark><LineString><coordinates>3.0,36.7,0 4.0,36.8,0 5.0,36.9,0</coordinates></LineString></Placemark></Document></kml>`;
    const parsedKml = GeoPathMath.parsePathImportText(kml, 'trip.kml');
    assert.strictEqual(parsedKml.nodes.length, 3);

    // GPX with CDATA name & scientific notation
    const gpx = `<gpx><trk><trkseg><trkpt lat="36.7" lon="1.2e-2"><name><![CDATA[Start Hub]]></name></trkpt><trkpt lat="36.8" lon="3.1"><name><![CDATA[End Hub]]></name></trkpt></trkseg></trk></gpx>`;
    const parsedGpx = GeoPathMath.parsePathImportText(gpx, 'trip.gpx');
    assert.strictEqual(parsedGpx.nodes.length, 2);
    assert.strictEqual(parsedGpx.nodes[0].name, 'Start Hub');
  });

  // T9 (P1-E04, P1-E05, P1-E06): 4K Budget fallback, ProviderManager v2 vault & NetworkPolicy.readBoundedText
  await test('P1-E04/E05/E06: 4K budget fallback, v2 hostname-independent vault & NetworkPolicy.readBoundedText', async () => {
    const fbeMod = require(path.join(root, 'client/js/core/FinalizeBudgetEvaluator.js'));
    const FinalizeBudgetEvaluator = fbeMod.FinalizeBudgetEvaluator || fbeMod;
    const npMod = require(path.join(root, 'client/js/core/NetworkPolicy.js'));
    const NetworkPolicy = npMod.NetworkPolicy || npMod;
    const pmMod = require(path.join(root, 'client/js/core/ProviderManager.js'));
    const ProviderManager = pmMod.ProviderManager || pmMod;

    // 4K Ultra plan with 22,000 tiles must pass even when config file isn't read
    const plan22k = new Array(22000);
    const ev = await FinalizeBudgetEvaluator.evaluateFinalizeBudget.call({ app: {} }, plan22k, {
      composition: { width: 3840, height: 2160 },
      quality: 'ultra',
      userConfirmed: true
    });
    assert.strictEqual(ev.hardLimit, 25000, '4K Ultra hardLimit must be 25,000');
    assert.strictEqual(ev.softLimit, 25000, '4K Ultra softLimit must be 25,000');

    // NetworkPolicy.readBoundedText rejects oversized streamed response
    const bigRes = {
      headers: { get: () => null },
      body: {
        getReader() {
          let i = 0;
          return {
            async read() {
              if (i++ < 5) return { done: false, value: new Uint8Array(1024) };
              return { done: true };
            },
            async cancel() {}
          };
        }
      }
    };
    let rejected = false;
    try { await NetworkPolicy.readBoundedText(bigRes, 2048); } catch (e) { rejected = e && e.code === 'NETWORK_PAYLOAD_TOO_LARGE'; }
    assert.strictEqual(rejected, true, 'readBoundedText must abort streams exceeding maxBytes');

    // ProviderManager writes v2 vault using keyfile & round-trips keys
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'og-vault-test-'));
    const vaultPath = path.join(tmpDir, 'OpenGeo', 'credentials.enc');
    try {
      const fakeCfg = { tileSources: { mapbox: { name: 'Mapbox', requiresKey: true, url: 'https://api.mapbox.com/{z}/{x}/{y}?access_token={key}' } } };
      const fakeStorage = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = v; } };
      const pm1 = new ProviderManager(fakeCfg, fakeStorage, null, { vaultPath });
      const res = pm1.saveSettings({ keys: { mapbox: 'pk.test_token_123' }, customUrl: '' });
      assert.strictEqual(res.ok, true);
      assert.ok(fs.existsSync(path.join(tmpDir, 'OpenGeo', 'vault.key')), 'vault.key must exist');
      const pm2 = new ProviderManager(fakeCfg, fakeStorage, null, { vaultPath });
      assert.strictEqual(pm2.userSettings.keys.mapbox, 'pk.test_token_123');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // T10 (P1-D01 & P1-D02): Range numeric typing does not clobber mid-entry & Theme Studio uses .og-pal-workspace
  await test('P1-D01 & P1-D02: NumericStepperEnhancer preserves mid-entry digits & 18-color-palette.css targets .og-pal-workspace', () => {
    const palCss = read('client/css/modules/18-color-palette.css');
    assert.ok(palCss.indexOf('.og-pal-body') === -1, 'Legacy .og-pal-body typo must be removed');
    assert.ok(palCss.indexOf('.og-pal-workspace {\n    flex-direction: column;') !== -1, 'Mobile breakpoint must stack .og-pal-workspace');

    const stepperSrc = read('client/js/ui/NumericStepperEnhancer.js');
    assert.ok(stepperSrc.indexOf('committingFromNum') !== -1, 'NumericStepperEnhancer must guard onRangeSync during mid-entry typing');
  });

  // T11: Strict AE PropertyGroup sibling-invalidation test (vectorHost + labelEngineHost)
  await test('AE PropertyGroup sibling invalidation: vectorHost (rootSplit + perFeatureStyle) & labelEngineHost (outside border) never touch stale sibling refs', () => {
    function makeStrictAEGroup(matchName) {
      let valid = true;
      const children = [];
      let _name = matchName;
      let _value = null;
      let _expression = '';
      const assertValid = () => { if (!valid) throw new Error('After Effects error: Object is invalid'); };
      const invalidateChildren = () => {
        for (const ch of children) ch._invalidate();
      };
      const node = {
        matchName,
        _invalidate() {
          valid = false;
          for (const ch of children) ch._invalidate();
        },
        get name() { assertValid(); return _name; },
        set name(v) { assertValid(); _name = v; },
        get value() { assertValid(); return _value; },
        set value(v) { assertValid(); _value = v; },
        get expression() { assertValid(); return _expression; },
        set expression(v) { assertValid(); _expression = String(v); },
        get numProperties() { assertValid(); return children.length; },
        setValue(v) { assertValid(); _value = v; },
        remove() {
          assertValid();
          if (node._parentRemove) node._parentRemove(node);
        },
        addProperty(mn) {
          assertValid();
          // Real AE invalidates previously captured sibling PropertyGroup/Property refs
          invalidateChildren();
          const child = makeStrictAEGroup(mn);
          if (mn === 'ADBE Vector Group') {
            const inner = makeStrictAEGroup('ADBE Vectors Group');
            inner._nonInvalidatedByParent = true;
            child._special = {
              'ADBE Vectors Group': inner,
              'Contents': inner,
              2: inner,
              'ADBE Vector Transform Group': makeStrictAEGroup('ADBE Vector Transform Group')
            };
          }
          child._parentRemove = (target) => {
            const idx = children.indexOf(target);
            if (idx >= 0) children.splice(idx, 1);
            invalidateChildren();
            target._invalidate();
          };
          children.push(child);
          return child;
        },
        property(key) {
          assertValid();
          if (node._special && node._special[key]) return node._special[key];
          if (typeof key === 'number') {
            if (children[key - 1]) return children[key - 1];
            const leaf = makeStrictAEGroup('leaf-' + key);
            return leaf;
          }
          const found = children.find(c => c._rawName === key || c.matchName === key);
          if (found) return found;
          return makeStrictAEGroup(String(key));
        }
      };
      return node;
    }

    const hostBox = {
      $: {},
      Math, Number, String, Boolean, Array, Object, RegExp, Date, JSON, isNaN, isFinite, parseFloat, parseInt,
      Shape: function Shape() { this.vertices = []; this.inTangents = []; this.outTangents = []; this.closed = true; },
      findLayerByName: () => null,
      hLog: () => {},
      opengeoTransformProp: (layer, mn) => makeStrictAEGroup(mn),
      opengeoProp: (layer, mn) => makeStrictAEGroup(mn)
    };
    [
      'host/modules/helpers.jsx',
      'host/modules/vector/vectorExpressions.jsx',
      'host/modules/vector/vectorPathBuilder.jsx',
      'host/modules/vector/vectorStyleEngine.jsx',
      'host/modules/vector/vectorFeatureLifecycle.jsx',
      'host/modules/vectorHost.jsx',
      'host/modules/labelEngineHost.jsx'
    ].forEach(rel => loadGlobal(rel, hostBox));
    hostBox.findLayerByName = () => null;
    hostBox.hLog = () => {};
    hostBox.opengeoTransformProp = (layer, mn) => makeStrictAEGroup(mn);
    hostBox.opengeoProp = (layer, mn) => makeStrictAEGroup(mn);

    const makeMockComp = () => {
      const createdLayers = [];
      return {
        time: 0,
        numLayers: 0,
        layers: {
          addShape() {
            const rootContents = makeStrictAEGroup('ADBE Root Vectors Group');
            const fxParade = makeStrictAEGroup('ADBE Effect Parade');
            const lyr = {
              name: '', comment: '', threeDLayer: false, index: createdLayers.length + 1,
              moveAfter() {}, moveBefore() {},
              property(k) {
                if (k === 'ADBE Root Vectors Group' || k === 'Contents' || k === 2) return rootContents;
                if (k === 'ADBE Effect Parade') return fxParade;
                return makeStrictAEGroup(String(k));
              }
            };
            createdLayers.push(lyr);
            return lyr;
          }
        }
      };
    };

    const sampleRing = [[121500, 110000], [124700, 110000], [124700, 112000], [121500, 112000]];
    // 1) Standard country / GeoJSON rootSplit mode
    const resRoot = hostBox.opengeoVectorCreateShapeLayer(
      makeMockComp(),
      'Map',
      { dataset: 'country-outline', layerName: 'Algeria', strokeAlign: 'center', referenceZoom: 6 },
      { id: 'country', title: 'COUNTRY', isClosed: true, perFeatureStyle: false, features: [{ name: 'Algeria', rings: [sampleRing] }] },
      'opengeo:feature:dza:shape:0'
    );
    assert.ok(resRoot && resRoot.paths === 1, 'rootSplit mode must build paths cleanly without AE Object is invalid');

    // 2) Choropleth perFeatureStyle mode
    const resPerFeat = hostBox.opengeoVectorCreateShapeLayer(
      makeMockComp(),
      'Map',
      { dataset: 'uploaded-geojson', layerName: 'Regions', strokeAlign: 'outside', referenceZoom: 6 },
      { id: 'regions', title: 'REGIONS', isClosed: true, perFeatureStyle: true, features: [{ name: 'R1', fillColor: [0.1, 0.7, 0.5, 1], rings: [sampleRing] }] },
      'opengeo:feature:reg:shape:0'
    );
    assert.ok(resPerFeat && resPerFeat.paths === 1, 'perFeatureStyle mode must build paths cleanly without AE Object is invalid');

    // 3) Label Engine outside border mode (borderDelta !== 0)
    const lblComp = makeMockComp();
    const fakeText = {
      name: 'Oran', threeDLayer: true, parent: null,
      property(k) { return makeStrictAEGroup(String(k)); }
    };
    const bgLayer = hostBox.opengeoLabelAttachToTextLayer(lblComp, fakeText, {
      category: 'region',
      bgName: 'Oran BG',
      bgComment: 'opengeo:feature:oran:label_bg:0',
      profile: { plateStyle: 'box', borderAlign: 'outside', borderWidth: 2, cornerRadius: 4, motionStyle: 'wipe-box', motionDuration: 0.4, useMarkers: false }
    });
    assert.ok(bgLayer, 'opengeoLabelAttachToTextLayer must build outside-bordered Callout Plate without AE Object is invalid');
  });

  // T12: Vector Preview Basemap MAR/ESH Cartography Alignment (50m & 10m)
  await test('Cartography: Vector preview 50m & 10m basemaps align MAR/ESH border to 27°40′N without Berm line', () => {
    const MAP_SIZE = 262144;
    const splitLat = 27.666666666666668;
    const sinLat = Math.sin(splitLat * Math.PI / 180);
    const splitY = ((1 - Math.log((1 + sinLat) / (1 - sinLat)) / (2 * Math.PI)) / 2) * MAP_SIZE;

    const assertNoBermAndHasSplit = (borders, label) => {
      const hasSplit = borders.some(f => f && f.name === 'Morocco - Western Sahara' &&
        Array.isArray(f.rings) && f.rings.length === 1 && f.rings[0].length >= 2 &&
        Math.abs(f.rings[0][0][1] - splitY) < 0.5 &&
        Math.abs(f.rings[0][f.rings[0].length - 1][1] - splitY) < 0.5 &&
        Math.abs(f.rings[0][f.rings[0].length - 1][0] - f.rings[0][0][0]) > 3000
      );
      assert.strictEqual(hasSplit, true, `${label}: missing horizontal 27°40′N MAR/ESH border`);

      // Ensure no diagonal Berm curve runs across the northern interior of Western Sahara
      // (strictly between the 27°40′N MAR/ESH split at y≈110094 and Mauritania's 26°N step at y≈111457)
      const hasBermInterior = borders.some(f => Array.isArray(f.rings) && f.rings.some(r =>
        r.filter(p => p[0] > 121000 && p[0] < 124400 && p[1] > 110200 && p[1] < 111200).length > 3
      ));
      assert.strictEqual(hasBermInterior, false, `${label}: Berm line of control must not exist inside Western Sahara`);
    };

    // 50m preview
    const d50 = JSON.parse(read('client/assets/data/world_vector_layers_50m.json'));
    assertNoBermAndHasSplit(d50.layers.borders.features, '50m');
    const mar50 = d50.layers.land.features.find(f => f.iso3 === 'MAR');
    const esh50 = d50.layers.land.features.find(f => f.iso3 === 'ESH');
    assert.ok(mar50 && esh50, '50m must contain MAR and ESH land features');
    const marMaxY50 = Math.max(...mar50.rings.flat().map(p => p[1]));
    const eshMinX50 = Math.min(...esh50.rings.flat().map(p => p[0]));
    assert.ok(marMaxY50 <= splitY + 1.0, `50m MAR must not extend south of 27°40′N (maxY=${marMaxY50}, splitY=${splitY})`);
    assert.ok(eshMinX50 < 120000, `50m ESH must cover full Western Sahara to Atlantic coast (minX=${eshMinX50})`);

    // 10m preview chunks
    const idx10 = JSON.parse(read('client/assets/data/vector-preview/10m/index.json'));
    const borders10 = [];
    for (const entry of idx10.layers.borders) {
      const [x1, y1, x2, y2] = entry.bbox;
      if (x2 >= 117000 && x1 <= 128000 && y2 >= 108000 && y1 <= 117000) {
        const ch = JSON.parse(read('client/assets/data/' + entry.file));
        borders10.push(...ch.features);
      }
    }
    assertNoBermAndHasSplit(borders10, '10m');
  });

  // T13: Unified 3D Elevation Tier Ladder, Zero 2D Bin-Breaker & Canonical Timeline Stack Organizer
  await test('3D Z-Depth & Stacking: strict elevation ladder, 3D Theme Controller & canonical timeline organizer', () => {
    const zBox = {
      $: {},
      Math, Number, String, Boolean, Array, Object, RegExp, Date, JSON, isNaN, isFinite, parseFloat, parseInt
    };
    loadGlobal('host/modules/helpers.jsx', zBox);
    loadGlobal('host/modules/vector/vectorExpressions.jsx', zBox);
    loadGlobal('host/modules/vector/vectorRigTimeline.jsx', zBox);
    loadGlobal('host/modules/themeControllerHost.jsx', zBox);

    const T = zBox.OPENGEO_Z_TIERS;
    assert.ok(T, 'OPENGEO_Z_TIERS must be defined');
    // Strict monotonic elevation ordering: Map < Continent < Country < GeoJSON < Shadow < PathGuide < GroundPath < Route < PathDisc < RouteDisc < Pin < RegionLabel < PathLabel < RouteLabel < Counter
    assert.ok(T.MAP < T.CONTINENT, 'CONTINENT above MAP');
    assert.ok(T.CONTINENT < T.COUNTRY, 'COUNTRY above CONTINENT');
    assert.ok(T.COUNTRY < T.GEOJSON, 'GEOJSON above COUNTRY');
    assert.ok(T.GEOJSON + T.GEOJSON_MAX_EXTRA < T.ROUTE_SHADOW, 'stacked GEOJSON strictly below ROUTE_SHADOW');
    assert.ok(T.ROUTE_SHADOW < T.PATH_GUIDE, 'PATH_GUIDE above ROUTE_SHADOW');
    assert.ok(T.PATH_GUIDE < T.GROUND_PATH, 'GROUND_PATH above PATH_GUIDE');
    assert.ok(T.GROUND_PATH < T.ROUTE_PLANAR, 'ROUTE_PLANAR above GROUND_PATH');
    assert.ok(T.ROUTE_PLANAR < T.PATH_STOP_DISC, 'PATH_STOP_DISC above ROUTE_PLANAR');
    assert.ok(T.PATH_STOP_DISC < T.ROUTE_ENDPOINT_DISC, 'ROUTE_ENDPOINT_DISC above PATH_STOP_DISC');
    assert.ok(T.GROUND_PATH + T.VEHICLE_TRACKER_DELTA > T.ROUTE_ENDPOINT_DISC, 'Vehicle tracker above discs');
    assert.ok(T.GROUND_PATH + T.VEHICLE_TRACKER_DELTA < T.SPATIAL_PIN, 'SPATIAL_PIN above vehicles');
    assert.ok(T.SPATIAL_PIN < T.LABEL_REGION, 'LABEL_REGION above SPATIAL_PIN');
    assert.ok(T.LABEL_REGION < T.LABEL_PATH_STOP, 'LABEL_PATH_STOP above LABEL_REGION');
    assert.ok(T.LABEL_PATH_STOP < T.LABEL_ROUTE_ENDPOINT, 'LABEL_ROUTE_ENDPOINT above LABEL_PATH_STOP');
    assert.ok(T.LABEL_ROUTE_ENDPOINT < T.COUNTER_HUD, 'COUNTER_HUD above LABEL_ROUTE_ENDPOINT');
    // Pin Label BG (local +0.5 relative to Pin Label at SPATIAL_PIN_LABEL_LOCAL_Z) must stay strictly IN FRONT of Pin Marker (z = 0)
    assert.ok(T.SPATIAL_PIN_LABEL_LOCAL_Z + 0.5 < 0, 'Spatial Pin Label BG must sit strictly in front of Pin Marker (net local z < 0)');
    // Coastline ground-hug invariant: Continents/Countries/GeoJSON stay <= 1.1px from map plane so 3D pitch has zero visible parallax float
    assert.ok(T.CONTINENT <= 0.3 && T.COUNTRY <= 0.6 && (T.GEOJSON + T.GEOJSON_MAX_EXTRA) <= 1.15, 'Ground polygons must stay glued within <=1.15px of map plane to prevent 3D parallax float');

    // Dataset Z resolution & GeoJSON micro-step stacking
    const zCont = zBox.opengeoResolveVectorZOffset({ dataset: 'vectors/continents/AF.json', featureId: 'continent-AF' }, null, null);
    const zCtry = zBox.opengeoResolveVectorZOffset({ dataset: 'vectors/country-outlines-10m.json', featureId: 'country-DZA' }, null, null);
    const zGj0 = zBox.opengeoResolveVectorZOffset({ dataset: 'uploaded-geojson', featureId: 'geojson-a' }, null, { numLayers: 0 });
    const zGj1 = zBox.opengeoResolveVectorZOffset({ dataset: 'uploaded-geojson', featureId: 'geojson-b' }, null, {
      numLayers: 1, layer: () => ({ comment: 'opengeo:feature:geojson-a:shape:0' })
    });
    const zPath = zBox.opengeoResolveVectorZOffset({ dataset: 'ground-path', featureId: 'path-1' }, null, null);
    const zRoute = zBox.opengeoResolveVectorZOffset({ dataset: 'geodesic-route', featureId: 'route-1' }, null, null);
    assert.strictEqual(zCont, T.CONTINENT);
    assert.strictEqual(zCtry, T.COUNTRY);
    assert.strictEqual(zGj0, T.GEOJSON);
    assert.ok(zGj1 > zGj0 && zGj1 < T.ROUTE_SHADOW, 'Second GeoJSON layer gets micro-step above first without touching shadow');
    assert.strictEqual(zPath, T.GROUND_PATH);
    assert.strictEqual(zRoute, T.ROUTE_PLANAR);

    // Mock composition in chaotic order + legacy 2D Theme Controller -> organize stack!
    const layerArr = [];
    const makeLayer = (name, comment, threeDLayer, parent) => {
      const l = {
        name, comment, threeDLayer: threeDLayer !== false, parent: parent || null,
        moveToBeginning() {
          const i = layerArr.indexOf(l);
          if (i >= 0) { layerArr.splice(i, 1); layerArr.unshift(l); }
        },
        moveToEnd() {
          const i = layerArr.indexOf(l);
          if (i >= 0) { layerArr.splice(i, 1); layerArr.push(l); }
        },
        moveAfter(ref) {
          const i = layerArr.indexOf(l);
          if (i >= 0) layerArr.splice(i, 1);
          const rIdx = layerArr.indexOf(ref);
          layerArr.splice(rIdx >= 0 ? rIdx + 1 : layerArr.length, 0, l);
        }
      };
      layerArr.push(l);
      return l;
    };
    const lMap = makeLayer('Map', 'opengeo:controller', true);
    const lCountry = makeLayer('Algeria', 'opengeo:feature:country-DZA:shape:0', true);
    const lTheme2d = makeLayer('OpenGeo Theme Controller', 'opengeo:theme_controller', false); // legacy 2D!
    const lPath = makeLayer('Road', 'opengeo:feature:path-1:shape:0', true);
    const lLabel = makeLayer('Algeria Label', 'opengeo:feature:country-DZA:label:0', true);
    const lLabelBg = makeLayer('Algeria Label BG', 'opengeo:feature:country-DZA:label_bg:0', true, lLabel);
    const lPin = makeLayer('Pin', 'opengeo:pin:36,3;id=p1', true);
    const lCam = makeLayer('OpenGeo Camera', 'opengeo:camera', true);
    const mockComp = { get numLayers() { return layerArr.length; }, layer(idx) { return layerArr[idx - 1]; } };

    zBox.opengeoOrganizeCompStack(mockComp);
    assert.strictEqual(lTheme2d.threeDLayer, true, 'Legacy 2D Theme Controller must be upgraded to 3D');
    assert.strictEqual(layerArr.indexOf(lCam), 0, 'Camera must be at top (index 0)');
    assert.strictEqual(layerArr.indexOf(lTheme2d), 1, 'Theme Controller immediately below Camera');
    assert.ok(layerArr.indexOf(lLabel) < layerArr.indexOf(lPin), 'Region Label above Pin in stack');
    assert.strictEqual(layerArr.indexOf(lLabelBg), layerArr.indexOf(lLabel) + 1, 'Label BG immediately after its text layer');
    assert.ok(layerArr.indexOf(lPin) < layerArr.indexOf(lPath), 'Pin above Path');
    assert.ok(layerArr.indexOf(lPath) < layerArr.indexOf(lCountry), 'Path above Country');
    assert.strictEqual(layerArr.indexOf(lMap), layerArr.length - 1, 'Map Controller anchored at bottom');
  });

  // T14: Offline Continents in SystemContext & GeoJSON Studio Regions Search
  await test('Offline Continents: SystemContext.search.listContinents/loadContinentGeoJSON & GeoJSONAdminRegionsView matching', async () => {
    const repoMod = require(path.join(root, 'client/js/core/GeoDataRepository.js'));
    const GeoDataRepository = repoMod.GeoDataRepository || repoMod;
    const scMod = require(path.join(root, 'client/js/core/SystemContext.js'));
    const SystemContext = scMod.SystemContext || scMod;
    const { GeoJSONAdminRegionsView } = require(path.join(root, 'client/js/ui/geojson-studio/GeoJSONAdminRegionsView.js'));

    const repo = new GeoDataRepository(path.join(root, 'client', 'assets', 'data'));
    const sc = new SystemContext({ geoDataRepository: repo });
    const facade = sc.createFacade();

    const list = facade.search.listContinents();
    assert.strictEqual(list.length, 8, 'Must expose all 8 bundled continents');
    assert.ok(list.some(c => c.code === 'AFR' && c.name === 'Africa'));

    const afr = await facade.search.loadContinentGeoJSON('AFR');
    assert.strictEqual(afr.ok, true);
    assert.strictEqual(afr.featureCount, 1);
    assert.strictEqual(afr.geojson.features[0].geometry.type, 'MultiPolygon');

    const all7 = await facade.search.loadContinentGeoJSON('ALL');
    assert.strictEqual(all7.ok, true);
    assert.strictEqual(all7.featureCount, 7, 'ALL must load all 7 individual selectable continents');

    const fakeStudio = Object.assign({ app: { systemContext: facade } }, GeoJSONAdminRegionsView);
    const hitsEn = fakeStudio._matchLocalContinents('africa');
    const hitsAr = fakeStudio._matchLocalContinents('أفريقيا');
    assert.ok(hitsEn.length >= 1 && hitsEn[0].continentCode === 'AFR', 'English "africa" must match offline Africa');
    assert.ok(hitsAr.length >= 1 && hitsAr[0].continentCode === 'AFR', 'Arabic "أفريقيا" must match offline Africa');
  });

  // T15: Decluttered Theme System, Pure Editorial B&W Preset, Contrast Guards & Universal Swatch Strips
  await test('Color System v3: Pure Editorial B&W / Noir B&W presets, contrast guards & universal studio color swatches', () => {
    const { ColorPaletteCatalog } = require(path.join(root, 'client/js/core/ColorPaletteCatalog.js'));
    const { LabelStyleCatalog } = require(path.join(root, 'client/js/core/LabelStyleCatalog.js'));
    const { LabelStyleService } = require(path.join(root, 'client/js/core/LabelStyleService.js'));
    const { ColorPaletteService } = require(path.join(root, 'client/js/core/ColorPaletteService.js'));

    const bw = ColorPaletteCatalog.getBuiltInById('pure-editorial-bw');
    const noir = ColorPaletteCatalog.getBuiltInById('noir-contrast-bw');
    assert.ok(bw && noir, 'Both Pure Editorial B&W and Noir Contrast B&W presets must exist');
    assert.strictEqual(bw.tokens.plateBg, '#ffffff', 'Pure Editorial B&W uses pure white label box');
    assert.strictEqual(bw.tokens.plateText, '#0a0a0a', 'Pure Editorial B&W uses pure black label text');
    assert.strictEqual(bw.mapStyle.grade.saturation, -100, 'Pure Editorial B&W desaturates map grade to monochrome');
    assert.strictEqual(noir.tokens.plateBg, '#0a0a0a', 'Noir Contrast B&W uses pure black label box');
    assert.strictEqual(noir.tokens.plateText, '#ffffff', 'Noir Contrast B&W uses pure white label text');

    // Contrast guard prevents invisible white-on-white accent/border
    const safeAcc = ColorPaletteCatalog.resolveContrastingAccent('#ffffff', '#ffffff', '#0a0a0a');
    assert.strictEqual(safeAcc, '#0a0a0a', 'White accent on white plate must flip to black');
    const palSvc = new ColorPaletteService({ catalog: ColorPaletteCatalog, storage: null, events: null });
    palSvc.setActive('pure-editorial-bw');
    const lblSvc = new LabelStyleService({ catalog: LabelStyleCatalog, paletteService: palSvc, storage: null, events: null });
    const resolvedLblColors = lblSvc._resolvePaletteColors({});
    assert.ok(resolvedLblColors.plateBg[0] > 0.99 && resolvedLblColors.plateText[0] < 0.08, 'LabelStyleService exposes white plate & black text');
    assert.ok(resolvedLblColors.primary[0] < 0.1, 'LabelStyleService auto-flips white primary accent to black against white plate');

    // Host road center lane & pin inner dot contrast-aware expressions
    const roadSrc = read('host/modules/path/pathRoadStylingHost.jsx');
    assert.ok(roadSrc.includes('lum > 0.72 ? [0.06, 0.06, 0.08, 1]'), 'Road Center Lane switches to dark dashes on bright/white roads');
    const pinGeomSrc = read('host/modules/pin/spatialPinGeometryHost.jsx');
    assert.ok(pinGeomSrc.includes('lum > 0.72 ? [0.05, 0.05, 0.06, 1]'), 'Pin inner dot switches to black on bright/white pins');

    // Universal studio color swatch bar wired in NumericStepperEnhancer
    const stepperSrc = read('client/js/ui/NumericStepperEnhancer.js');
    assert.ok(stepperSrc.includes('enhanceColorInput') && stepperSrc.includes('refreshThemeSwatches'), 'NumericStepperEnhancer injects & live-syncs theme swatches on all studio color pickers');
  });

  // T16: Hybrid Layer Stacking Priority (Continent-from-GeoJSON Fix + Manual Up/Down Reorder + Micro-Z Sync)
  await test('Hybrid Layer Stacking: Continent-from-GeoJSON priority, FeatureRegistry zOrder & AE feature.reorderStack', () => {
    const FeatureRegistry = require(path.join(root, 'client/js/core/FeatureRegistry.js'));
    const { GeoJSONPayloadBuilder } = require(path.join(root, 'client/js/core/GeoJSONPayloadBuilder.js'));

    // 1) GeoJSONPayloadBuilder detects continent GeoJSON and stamps elevationRole + continent- layer IDs
    const fakeBuilder = Object.assign({
      app: { session: { mapState: { compZoom: 4 } } },
      _getGeoJSONLayerName(n) { return `GeoJSON — ${String(n || '').replace(/\.geojson$/i, '')}`; },
      _hashText(s) { return String(s.length); },
      _getActivePaletteColors() {
        return {
          fill: [0.8, 0.1, 0.1, 1], stroke: [1, 1, 1, 1], label: [1, 1, 1],
          primaryHex: '#cc1a1a', strokeHex: '#ffffff', fillOpacity: 80, strokeWidth: 2,
          strokeJoin: 'round', strokeAlign: 'center', categorical: ['#cc1a1a']
        };
      },
      _projectGeoJSONPoint(pt) { return [pt[0] * 100 + 131072, 131072 - pt[1] * 100]; },
      _buildGeoJSONLabel() { return null; }
    }, GeoJSONPayloadBuilder);

    const afrValidation = {
      ok: true,
      features: [{
        type: 'Feature',
        properties: { name: 'Africa', category: 'continent', continentCode: 'AFR' },
        geometry: { type: 'Polygon', coordinates: [[[-10, 10], [30, 10], [30, 35], [-10, 35], [-10, 10]]] }
      }]
    };
    const afrPayload = fakeBuilder.buildGeoJSONPreviewPayload(afrValidation, 'continent_afr.geojson', {
      mode: 'separate', selectedFeatures: afrValidation.features, createLabels: false, autoSimplify: false
    });
    assert.strictEqual(afrPayload.elevationRole, 'continent', 'Continent imported via GeoJSON Studio must set elevationRole="continent"');
    assert.ok(afrPayload.layers[0].id.startsWith('continent-'), 'Continent GeoJSON polygon layer id must start with "continent-"');

    // 2) Host Z-Offset & Timeline Rank strictly place Continent-from-GeoJSON below Country
    const zBox = {
      $: {},
      app: { beginUndoGroup() {}, endUndoGroup() {} },
      Math, Number, String, Boolean, Array, Object, RegExp, Date, JSON, isNaN, isFinite, parseFloat, parseInt
    };
    loadGlobal('host/modules/helpers.jsx', zBox);
    loadGlobal('host/modules/vector/vectorExpressions.jsx', zBox);
    loadGlobal('host/modules/vector/vectorRigTimeline.jsx', zBox);

    const contZ = zBox.opengeoResolveVectorZOffset(afrPayload, afrPayload.layers[0], null);
    const countryZ = zBox.opengeoResolveVectorZOffset(
      { dataset: 'vectors/country-outlines-10m.json', featureId: 'country-DZA' },
      { id: 'country-outline' },
      null
    );
    assert.strictEqual(contZ, zBox.OPENGEO_Z_TIERS.CONTINENT, 'Continent GeoJSON must resolve to CONTINENT Micro-Z (0.25)');
    assert.ok(contZ < countryZ, 'Continent Micro-Z must be strictly below Country Micro-Z');

    // 3) Mock AE Comp: legacy continent_afr above Algeria -> auto-organize fixes order & heals stale 0.8 Z -> then manual feature.reorderStack swaps them back with Micro-Z sync
    const layerArr = [];
    const makeLayer = (name, comment, expr) => {
      const posProp = { expression: expr || '' };
      const lyr = {
        name, comment, threeDLayer: true, parent: null,
        property(k) {
          if (k === 'ADBE Transform Group' || k === 'Transform') {
            return { property(p) { return (p === 'ADBE Position' || p === 'Position') ? posProp : null; } };
          }
          return null;
        },
        moveToBeginning() {
          const i = layerArr.indexOf(lyr);
          if (i >= 0) { layerArr.splice(i, 1); layerArr.unshift(lyr); }
        },
        moveToEnd() {
          const i = layerArr.indexOf(lyr);
          if (i >= 0) { layerArr.splice(i, 1); layerArr.push(lyr); }
        },
        moveAfter(other) {
          const i = layerArr.indexOf(lyr);
          if (i >= 0) layerArr.splice(i, 1);
          const j = layerArr.indexOf(other);
          layerArr.splice(j >= 0 ? j + 1 : layerArr.length, 0, lyr);
        }
      };
      layerArr.push(lyr);
      return { lyr, posProp };
    };

    const lCam = makeLayer('OpenGeo Camera', 'opengeo:camera', '');
    const lTheme = makeLayer('OpenGeo Theme Controller', 'opengeo:theme_controller', '');
    const lAfr = makeLayer('GeoJSON — continent_afr - AFRICA', 'opengeo:feature:geojson-afr1:shape:geojson-poly-0', '[p[0], p[1], pz - 0.8 - oz];');
    const lDza = makeLayer('الجزائر Algeria - COUNTRY OUTLINE', 'opengeo:feature:country-DZA:shape:country-outline', '[p[0], p[1], pz - 0.5 - oz];');
    const lMap = makeLayer('OpenGeo Map', 'opengeo:controller', '');

    const mockComp = { id: 3648, comment: '', get numLayers() { return layerArr.length; }, layer(idx) { return layerArr[idx - 1]; } };
    zBox.opengeoResolveOuterComp = () => mockComp;
    zBox.opengeoVectorNormalizeFeatureId = (id) => String(id || '').trim();

    assert.strictEqual(zBox.opengeoClassifyCompLayerRank(lAfr.lyr), 58, 'Legacy GeoJSON continent_afr must classify as Continent Rank 58');
    assert.strictEqual(zBox.opengeoClassifyCompLayerRank(lDza.lyr), 54, 'Country Algeria must classify as Rank 54');

    zBox.opengeoOrganizeCompStack(mockComp);
    assert.ok(layerArr.indexOf(lDza.lyr) < layerArr.indexOf(lAfr.lyr), 'Auto-organize must place Algeria ABOVE Africa');
    assert.ok(lAfr.posProp.expression.includes('pz - 0.25 - oz'), 'Auto-organize must auto-heal legacy Africa Z from 0.8 down to 0.25');

    // Manual override: User clicks ↑ to put Africa ON TOP of Algeria
    const resRaw = zBox.opengeoFeatureReorderStack(3648, ['geojson-afr1', 'country-DZA']);
    const res = JSON.parse(resRaw);
    assert.strictEqual(res.reordered, 2);
    assert.ok(res.zPatched >= 2, 'Manual reorder must patch Micro-Z expressions on both layers');
    assert.ok(layerArr.indexOf(lAfr.lyr) < layerArr.indexOf(lDza.lyr), 'Manual reorder must place Africa ABOVE Algeria in AE Timeline');
    assert.strictEqual(layerArr.indexOf(lCam.lyr), 0, 'Camera remains at index 0');
    assert.strictEqual(layerArr.indexOf(lMap.lyr), layerArr.length - 1, 'Map remains anchored at bottom');

    const afrZMatch = /pz\s*-\s*([0-9.]+)\s*-\s*oz/.exec(lAfr.posProp.expression);
    const dzaZMatch = /pz\s*-\s*([0-9.]+)\s*-\s*oz/.exec(lDza.posProp.expression);
    assert.ok(afrZMatch && dzaZMatch, 'Both expressions keep valid pz - <z> - oz format');
    assert.ok(Number(afrZMatch[1]) > Number(dzaZMatch[1]), 'Africa Micro-Z must now be strictly higher than Algeria Micro-Z');
    assert.ok(Number(afrZMatch[1]) <= 1.2, `Reordered ground Micro-Z must stay tightly glued to map (got ${afrZMatch[1]})`);

    // Subsequent auto-organize (e.g., refresh/normalize) must NOT revert the user's custom stack order
    zBox.opengeoOrganizeCompStack(mockComp);
    assert.ok(layerArr.indexOf(lAfr.lyr) < layerArr.indexOf(lDza.lyr), 'opengeoOrganizeCompStack must preserve custom manual stack order');

    // 4) FeatureRegistry default priority, reorder(), and listTopFirst()
    const reg = new FeatureRegistry();
    reg.upsert({ id: 'geojson-afr1', type: 'geojson', name: 'GeoJSON — continent_afr', sourceId: 'continent_afr.geojson', createdAt: 200 });
    reg.upsert({ id: 'country-DZA', type: 'country', name: 'Algeria', sourceId: 'DZA', createdAt: 100 });
    reg.upsert({ id: 'route-1', type: 'route', name: 'Algiers -> Paris', createdAt: 300 });
    const paintOrder = reg.list().map(i => i.id);
    assert.deepStrictEqual(paintOrder, ['geojson-afr1', 'country-DZA', 'route-1'], 'Default paint order: Continent -> Country -> Route');
    assert.deepStrictEqual(reg.listTopFirst().map(i => i.id), ['route-1', 'country-DZA', 'geojson-afr1'], 'LayersPanel top-first order: Route -> Country -> Continent');

    reg.reorder(['geojson-afr1', 'route-1', 'country-DZA']);
    assert.deepStrictEqual(reg.listTopFirst().map(i => i.id), ['geojson-afr1', 'route-1', 'country-DZA'], 'Manual reorder updates top-first list');
    assert.deepStrictEqual(reg.list().map(i => i.id), ['country-DZA', 'route-1', 'geojson-afr1'], 'Manual reorder updates bottom-to-top Canvas paint order');
  });

  // T17: Pro LayersPanel — 1/3 Max Resizable Splitter, Pointer Drag-and-Drop & Role-Coded Fill-Only UI
  await test('LayersPanel Pro UX: 1/3 max width resizer, Drag-and-Drop reordering & Fill-Only obsidian styling', () => {
    const LayersPanelInteractions = require(path.join(root, 'client/js/ui/LayersPanelInteractions.js'));
    const FeatureRegistry = require(path.join(root, 'client/js/core/FeatureRegistry.js'));

    // 1) Resizer strictly capped at 1/3 window width
    const prevWin = global.window;
    global.window = { innerWidth: 1200 };
    try {
      const styleMap = {};
      const hud = { textContent: '' };
      const fakePanel = {
        style: {
          width: '',
          setProperty(k, v) { styleMap[k] = v; }
        }
      };
      const host = Object.assign({ panel: fakePanel, widthHud: hud, _widthStorageKey: 'k' }, LayersPanelInteractions);
      const bounds = host._getWidthBounds();
      assert.strictEqual(bounds.maxW, 400, 'Max panel width must be strictly floor(1200 / 3) = 400px');
      const appliedOver = host._applyPanelWidth(900, false);
      assert.strictEqual(appliedOver, 400, 'Attempting to drag past 1/3 window width must clamp to 400px');
      assert.strictEqual(fakePanel.style.width, '400px');
      assert.ok(hud.textContent.includes('400px') && hud.textContent.includes('33%'), 'HUD displays clamped px and <= 33%');
      const appliedUnder = host._applyPanelWidth(120, false);
      assert.strictEqual(appliedUnder, 240, 'Dragging below min width clamps cleanly to 240px');
    } finally {
      if (prevWin === undefined) delete global.window; else global.window = prevWin;
    }

    // 2) Role-coded type icons & labels
    assert.deepStrictEqual(
      LayersPanelInteractions._resolveTypeMeta({ type: 'geojson', sourceId: 'continent_afr.geojson', name: 'GeoJSON — continent_afr' }),
      { icon: 'globe', tag: 'Continent' }
    );
    assert.deepStrictEqual(LayersPanelInteractions._resolveTypeMeta({ type: 'country', name: 'Algeria' }), { icon: 'hexagon', tag: 'Country' });
    assert.deepStrictEqual(LayersPanelInteractions._resolveTypeMeta({ type: 'route', name: 'R1' }), { icon: 'navigation', tag: 'Route Arc' });
    assert.deepStrictEqual(LayersPanelInteractions._resolveTypeMeta({ type: 'path', name: 'P1' }), { icon: 'route', tag: 'Ground Path' });
    assert.deepStrictEqual(LayersPanelInteractions._resolveTypeMeta({ type: 'pin', name: 'Pin1' }), { icon: 'map-pin', tag: 'Spatial Pin' });

    // 3) Drag-and-drop end computes exact reordered stack & delegates to featureManager.reorderFeatures
    const reg = new FeatureRegistry();
    reg.upsert({ id: 'country-DZA', type: 'country', name: 'Algeria', createdAt: 1 });
    reg.upsert({ id: 'geojson-afr', type: 'geojson', name: 'Africa', sourceId: 'continent_afr.geojson', createdAt: 2 });
    reg.upsert({ id: 'route-1', type: 'route', name: 'Route', createdAt: 3 });
    let capturedOrder = null;
    const dndHost = Object.assign({
      featureRegistry: reg,
      featureManager: { reorderFeatures(ids) { capturedOrder = ids; return Promise.resolve(true); } },
      listElement: { querySelectorAll() { return []; } },
      _run(fn) { return fn(); },
      _dragState: { active: true, featureId: 'geojson-afr', targetId: 'route-1', position: 'before', row: { classList: { remove() {} } }, ghost: null }
    }, LayersPanelInteractions);
    dndHost._endRowDrag();
    assert.deepStrictEqual(capturedOrder, ['geojson-afr', 'route-1', 'country-DZA'], 'Dropping bottom layer before top layer moves it cleanly to index 0');

    // 4) CSS & partial invariants
    const drawerCss = read('client/css/modules/07-drawers.css');
    assert.ok(drawerCss.includes('max-width: 33.333vw;'), 'Drawer CSS enforces 1/3 viewport max-width');
    assert.ok(drawerCss.includes('appearance: none;') && drawerCss.includes('.feature-layer-drag-ghost'), 'Custom obsidian checkboxes & floating drag ghost defined');
    assert.ok(!/\.feature-layer-action[^}]*border:\s*1px/i.test(drawerCss), 'Layer action buttons remain Fill-Only (zero border/stroke)');
    const shellHtml = read('client/partials/01-app-shell.html');
    assert.ok(shellHtml.includes('id="feature-layers-resizer"') && shellHtml.includes('id="feature-layers-width-hud"'), 'Panel markup includes movable splitter & width HUD');
  });

  // T18: Universal Layer Duplicate across Country, Continent, GeoJSON, Route, Path & Spatial Pin
  await test('Universal Duplicate: FeatureManager.duplicateFeature clones all layer types with unique IDs & stack priority', async () => {
    const FeatureRegistry = require(path.join(root, 'client/js/core/FeatureRegistry.js'));
    const { FeatureTypeRegistry } = require(path.join(root, 'client/js/core/FeatureTypeRegistry.js'));
    const { FeatureLivePatchBridge } = require(path.join(root, 'client/js/core/FeatureLivePatchBridge.js'));

    const reg = new FeatureRegistry();
    const typeReg = new FeatureTypeRegistry();
    const drawnAE = [];
    const pinAdds = [];
    const reorders = [];

    const mgr = Object.assign({
      registry: reg,
      typeRegistry: typeReg,
      app: {
        activeCompId: 77,
        aeBridge: {
          async invoke(cmd, args) {
            if (cmd === 'pin.add') { pinAdds.push(args); return '901'; }
            if (cmd === 'feature.reorderStack') { reorders.push(args.orderedIds); return { reordered: args.orderedIds.length }; }
            return {};
          }
        },
        compositionController: { scheduleSave() {} }
      },
      _assertFeatureMutationAllowed() {},
      async _persistPayload(id) { return `/tmp/${id}.json`; },
      async getFeaturePayload(id) {
        const it = reg.get(id);
        return it ? it.previewPayload : null;
      },
      async drawPayloadInAE(payload, type) {
        drawnAE.push({ id: payload.featureId, type, name: payload.displayName, forcePersist: payload._forcePersist });
        reg.upsert({ id: payload.featureId, type, name: payload.displayName, hostPresent: true, previewPayload: payload, sourcePath: `/tmp/${payload.featureId}.json` });
        return { ok: true };
      },
      async registerPreview(payload, type) {
        reg.upsert({ id: payload.featureId, type, name: payload.displayName, hostPresent: false, previewPayload: payload });
      },
      async reorderFeatures(ids) {
        reg.reorder(ids);
        reorders.push(ids.slice());
        return true;
      }
    }, FeatureLivePatchBridge);

    // Seed Country, GeoJSON (with studioState), and Spatial Pin
    reg.upsert({
      id: 'country-DZA', type: 'country', name: 'Algeria', colorLocked: true, hostPresent: true,
      previewPayload: { featureId: 'country-DZA', displayName: 'Algeria', layerName: 'Algeria', layers: [{ id: 'country-outline', features: [] }] }
    });
    reg.upsert({
      id: 'geojson-123', type: 'geojson', name: 'Sahara Zones', hostPresent: true,
      previewPayload: { featureId: 'geojson-123', displayName: 'Sahara Zones', layerName: 'Sahara Zones', studioState: { editingFeatureId: 'geojson-123', mode: 'bloc' }, layers: [{ id: 'geojson-bloc-poly', features: [] }] }
    });
    mgr.registerPin({ featureId: 'pin-alg', name: 'Algiers HQ', lat: 36.75, lng: 3.05, color: '#10b981', altitude: 15, hostPresent: true });

    // 1) Duplicate Country (preserves colorLocked, unique country- ID, places right above original, increments Copy 2)
    const dzaCopy1 = await mgr.duplicateFeature('country-DZA');
    assert.ok(dzaCopy1 && dzaCopy1.id.startsWith('country-copy-') && dzaCopy1.id !== 'country-DZA');
    assert.strictEqual(dzaCopy1.name, 'Algeria (Copy)');
    assert.strictEqual(dzaCopy1.colorLocked, true, 'Duplicate must preserve colorLocked state');
    const topIds1 = reg.listTopFirst().map(i => i.id);
    assert.strictEqual(topIds1.indexOf(dzaCopy1.id), topIds1.indexOf('country-DZA') - 1, 'Duplicate lands immediately ABOVE original');

    const dzaCopy2 = await mgr.duplicateFeature(dzaCopy1.id);
    assert.strictEqual(dzaCopy2.name, 'Algeria (Copy 2)', 'Duplicating a Copy increments cleanly to (Copy 2)');

    // 2) Duplicate GeoJSON (strips original editingFeatureId so editing copy cannot mutate original)
    const gjCopy = await mgr.duplicateFeature('geojson-123');
    assert.ok(gjCopy && gjCopy.id.startsWith('geojson-copy-'));
    assert.strictEqual(gjCopy.previewPayload.studioState.editingFeatureId, undefined, 'Duplicated GeoJSON strips original editingFeatureId');

    // 3) Duplicate Spatial Pin (calls pin.add in AE with same coords & pinMeta)
    const pinCopy = await mgr.duplicateFeature('pin-alg');
    assert.ok(pinCopy && pinCopy.id.startsWith('pin-copy-'));
    assert.strictEqual(pinCopy.name, 'Algiers HQ (Copy)');
    assert.strictEqual(pinAdds.length, 1);
    assert.strictEqual(pinAdds[0].lat, 36.75);
    assert.strictEqual(pinAdds[0].altitude, 15);

    // 4) LayersPanel exposes Fill-Only duplicate button for all rows
    const lpSrc = read('client/js/ui/LayersPanel.js');
    assert.ok(lpSrc.includes("feature-layer-duplicate") && lpSrc.includes("mgr.duplicateFeature(item.id)"), 'LayersPanel wires Duplicate action button to duplicateFeature');
  });

  // T19: Theme Engine v4 — Wave 1 (window.app fix, ThemeTokenResolver, Route/Path light-theme & B&W contrast)
  await test('Theme Engine v4 (Wave 1): window.app swatch/overlay lookup, resolveRoleTokens & Route/Path B&W parity', () => {
    const { ColorPaletteCatalog } = require(path.join(root, 'client/js/core/ColorPaletteCatalog.js'));
    const { ColorPaletteService } = require(path.join(root, 'client/js/core/ColorPaletteService.js'));
    const GeoRouteMath = require(path.join(root, 'client/js/core/geometry/GeoRouteMath.js'));
    const GeoPathMath = require(path.join(root, 'client/js/core/geometry/GeoPathMath.js'));
    const FeatureOverlayLayer = require(path.join(root, 'client/js/overlays/FeatureOverlayLayer.js'));
    const { NumericStepperEnhancer } = require(path.join(root, 'client/js/ui/NumericStepperEnhancer.js'));

    // 1) Unified ThemeTokenResolver handles Pure Editorial B&W without white-on-white
    const bw = ColorPaletteCatalog.getBuiltInById('pure-editorial-bw');
    const resolved = ColorPaletteCatalog.resolveRoleTokens(bw);
    assert.strictEqual(resolved.hex.plateBg, '#ffffff');
    assert.strictEqual(resolved.hex.plateText, '#0a0a0a');
    assert.strictEqual(resolved.hex.plateAccent, '#0a0a0a', 'White accent on white plate flips to black');
    assert.strictEqual(resolved.hex.pinInnerDot, '#0a0a0a', 'White pin gets dark inner dot');
    assert.strictEqual(resolved.hex.pinRim, '#141820', 'White pin gets dark contrasting rim');

    // 2) window.app lookup works (never stuck on missing window.openGeoApp)
    const palSvc = new ColorPaletteService({ catalog: ColorPaletteCatalog, storage: null, events: null });
    palSvc.setActive('pure-editorial-bw');
    const prevWin = global.window;
    global.window = { app: { colorPaletteService: palSvc } };
    try {
      const ov = new FeatureOverlayLayer({}, null);
      const tok = ov._getActivePaletteTokens();
      assert.strictEqual(tok.plateBg, '#ffffff', 'FeatureOverlayLayer reads live window.app palette');
      assert.strictEqual(tok.plateText, '#0a0a0a');
      const enh = new NumericStepperEnhancer();
      const sw = enh._resolveActiveQuickSwatches();
      assert.ok(sw.includes('#ffffff') && sw.includes('#0a0a0a'), 'NumericStepperEnhancer quick-swatches read live window.app palette');
    } finally {
      if (prevWin === undefined) delete global.window; else global.window = prevWin;
    }

    // 3) Route & Path accept RGBA arrays for plateText and emit rimStrokeColor
    const routePayload = GeoRouteMath.buildRoutePayload({
      startLat: 36.75, startLng: 3.05, endLat: 48.85, endLng: 2.35,
      startName: 'Algiers', endName: 'Paris',
      plateBg: [1, 1, 1, 1], plateText: [0.04, 0.04, 0.04, 1], rimStrokeColor: '#0a0a0a'
    });
    assert.strictEqual(routePayload.routeNodes.start.labelColorHex, '#0a0a0a', 'Route RGBA plateText converts to dark hex on light themes');
    assert.strictEqual(routePayload.routeNodes.end.labelColorHex, '#0a0a0a');

    const pathPayload = GeoPathMath.buildPathPayload({
      nodes: [{ lat: 36.75, lng: 3.05, name: 'A', showLabel: true }, { lat: 35.7, lng: -0.63, name: 'B', showLabel: true }],
      plateBg: [1, 1, 1, 1], plateText: [0.04, 0.04, 0.04, 1], rimStrokeColor: '#0a0a0a'
    });
    assert.ok(Array.isArray(pathPayload.rimStrokeColor) && pathPayload.rimStrokeColor[0] < 0.1, 'Path payload preserves rimStrokeColor');
    assert.ok(pathPayload.labels[0].color[0] < 0.1, 'Path labels use dark plateText instead of hardcoded [1,1,1]');
  });

  // T20: Theme Engine v4 — Wave 2 (Live AE OpenGeo Theme Controller Expressions & feature.setColorLock)
  await test('Theme Engine v4 (Wave 2): live AE Theme Controller expressions, Follow Theme Palette & feature.setColorLock', () => {
    const tBox = {
      $: {},
      app: { beginUndoGroup() {}, endUndoGroup() {} },
      Math, Number, String, Boolean, Array, Object, RegExp, Date, JSON, isNaN, isFinite, parseFloat, parseInt
    };
    loadGlobal('host/modules/helpers.jsx', tBox);
    loadGlobal('host/modules/themeControllerHost.jsx', tBox);

    const fillExpr = tBox.opengeoThemeColorExpr('Theme Primary', 'Fill Color');
    assert.ok(fillExpr.includes('Follow Theme Palette') && fillExpr.includes('OpenGeo Theme Controller') && fillExpr.includes('Theme Primary'));
    const accExpr = tBox.opengeoThemeContrastAccentExpr('Label Accent Color', 'parent.');
    assert.ok(accExpr.includes('Theme Plate BG') && accExpr.includes('Theme Plate Text') && accExpr.includes('0.24'));
    const casExpr = tBox.opengeoThemeContrastCasingExpr('Theme Secondary', 'Stroke Color');
    assert.ok(casExpr.includes('0.22') && casExpr.includes('[0.94, 0.95, 0.97, 1]'));

    // Verify all AE rigs wire Follow Theme Palette & live expressions + compBuilder creates controller
    assert.ok(read('host/modules/compBuilder.jsx').includes('opengeoThemeEnsureInitialController'), 'compBuilder auto-creates OpenGeo Theme Controller');
    assert.ok(read('host/modules/vector/vectorStyleEngine.jsx').includes('Follow Theme Palette') && read('host/modules/vector/vectorStyleEngine.jsx').includes('opengeoThemeColorExpr'));
    assert.ok(read('host/modules/labelEngineHost.jsx').includes('OpenGeo Theme Text Color') && read('host/modules/labelEngineHost.jsx').includes('opengeoThemeContrastAccentExpr'));
    assert.ok(read('host/modules/route/routeRigHost.jsx').includes('opengeoThemeContrastCasingExpr') && read('host/modules/route/routeRigHost.jsx').includes('sourceRectAtTime'));
    assert.ok(read('host/modules/path/pathVehicleRigHost.jsx').includes('opengeoThemeFollowOnLayerExpr') && read('host/modules/path/pathVehicleRigHost.jsx').includes('opengeoThemeContrastRimExpr'));
    assert.ok(read('host/modules/spatialPinHost.jsx').includes('Follow Theme Palette'));
    assert.ok(read('host/modules/bridgeDispatcher.jsx').includes("'feature.setColorLock'"));
  });

  // T21: Theme Engine v4 — Wave 3 & 4 (Per-Comp Isolation, Ephemeral Draft, No LocalStorage Pollution & Bidirectional Sync)
  await test('Theme Engine v4 (Waves 3-4): per-comp isolation, ephemeral draft without auto-fork & no destructive label rebuild', async () => {
    const { ColorPaletteCatalog } = require(path.join(root, 'client/js/core/ColorPaletteCatalog.js'));
    const { ColorPaletteService } = require(path.join(root, 'client/js/core/ColorPaletteService.js'));

    const store = {};
    const mockStorage = {
      getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem(k, v) { store[k] = String(v); }
    };
    const svc = new ColorPaletteService({ catalog: ColorPaletteCatalog, storage: mockStorage, events: null });
    svc.setActive('broadcast-news');
    assert.strictEqual(store['opengeo_active_palette_v1'], 'broadcast-news');

    // Restoring another comp's built-in theme must NOT overwrite global localStorage
    svc.restoreForComposition('pure-editorial-bw');
    assert.strictEqual(svc.getActiveId(), 'pure-editorial-bw');
    assert.strictEqual(store['opengeo_active_palette_v1'], 'broadcast-news', 'restoreForComposition must not pollute global localStorage');

    // Restoring a comp-only custom palette must NOT pollute custom palette storage
    svc.restoreForComposition({ id: 'ae-comp-99', name: 'Comp Custom', tokens: { primary: '#ff00aa' } });
    assert.strictEqual(svc.isEphemeralDraft(), true);
    assert.strictEqual(svc.getTokens().primary, '#ff00aa');
    assert.strictEqual(store['opengeo_color_palettes_v1'], undefined, 'Comp-scoped override must not pollute global custom palettes');

    // Restoring a legacy comp with null metadata resets cleanly to default instead of leaking prior comp's theme
    svc.restoreForComposition(null);
    assert.strictEqual(svc.getActiveId(), 'broadcast-news', 'Comp without saved palette resets to default instead of leaking previous comp theme');
    assert.strictEqual(svc.isEphemeralDraft(), false);

    // Ephemeral draft edits on built-in themes do not auto-fork custom themes in localStorage
    const bw = svc.setActive('pure-editorial-bw');
    bw.tokens.primary = '#ff3300';
    svc.setEphemeralDraft(bw, { reason: 'draft' });
    assert.strictEqual(svc.isEphemeralDraft(), true);
    assert.strictEqual(store['opengeo_color_palettes_v1'], undefined, 'Editing built-in theme uses ephemeral draft without creating spam custom clones');

    // CompositionController reads AE controller; MapRenderer applies live Map Grade
    assert.ok(read('client/js/core/CompositionController.js').includes('readFromAEController'), 'CompositionController restores live AE Theme Controller on load');
    assert.ok(read('client/js/map/MapRenderer.js').includes('_getActiveMapGrade') && read('client/js/map/MapRenderer.js').includes('saturate('), 'MapRenderer previews live Map Grade on raster tiles');
    assert.ok(!read('client/js/core/ColorPaletteService.js').includes('lblSvc.applyAllToComposition'), 'ColorPaletteService no longer destructively rebuilds label plates on theme switch');
  });

  console.log('\n🎉 ALL RELEASE AUDIT REMEDIATION TESTS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
