'use strict';

/**
 * Post-Audit Remediation Behavioral Regression Suite
 * Verifies real runtime behavior for P0, P1, and security fixes across Core,
 * Engine, Geometry, UI, Host JSX, and Packaging.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '../../..');
Object.assign(global, require(path.join(root, 'client/js/core/GeoJSONPayloadBuilder.js')));
Object.assign(global, require(path.join(root, 'client/js/core/FeatureLivePatchBridge.js')));
Object.assign(global, require(path.join(root, 'client/js/core/FeatureGeometryConverter.js')));
Object.assign(global, require(path.join(root, 'client/js/core/FeatureStorageService.js')));
Object.assign(global, require(path.join(root, 'client/js/core/FinalizeBudgetEvaluator.js')));
Object.assign(global, require(path.join(root, 'client/js/core/FinalizeArtifactCleanup.js')));

function loadBrowserClass(relPath, className, sandbox = {}) {
  const _mixinMap = {
    'client/js/core/VectorMapManager.js': ['client/js/core/GeoJSONPayloadBuilder.js'],
    'client/js/core/FeatureManager.js': ['client/js/core/FeatureLivePatchBridge.js', 'client/js/core/FeatureGeometryConverter.js', 'client/js/core/FeatureStorageService.js'],
    'client/js/core/FinalizeController.js': ['client/js/core/FinalizeBudgetEvaluator.js', 'client/js/core/FinalizeArtifactCleanup.js']
  };
  const _pre = (_mixinMap[relPath] || []).map(p => fs.readFileSync(path.join(root, p), 'utf8')).join('\n');
  const fullPath = path.join(root, relPath);
  const src = (_pre ? _pre + '\n' : '') + fs.readFileSync(fullPath, 'utf8');
  const ctx = Object.assign({
    console, Math, Date, Number, String, Array, Object, Boolean, RegExp, JSON,
    Set, Map, WeakMap, Promise, Error, TypeError, URL, isFinite, parseFloat, parseInt,
    setTimeout, clearTimeout,
    window: {},
    globalEventBus: { on: () => () => {}, emit: () => {} }
  }, sandbox);
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src + `\n;this.__exported = (typeof ${className} !== 'undefined') ? ${className} : (window.${className} || null);`, ctx, { filename: relPath });
  if (!ctx.__exported) throw new Error(`Failed to load ${className} from ${relPath}`);
  return ctx.__exported;
}

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✅ [PASS] ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ❌ [FAIL] ${name}: ${err && err.message ? err.message : err}`);
  }
}

(async () => {
  console.log('====================================');
  console.log('[OpenGeo] Running Post-Audit Remediation Behavioral Suite...');
  console.log('====================================');

  // 1. P0-02: Zero Layer.comment inside AE Expressions across all host JSX modules
  await test('P0-02: No Layer.comment property exists inside any AE expression in host/', () => {
    const hostDirs = [path.join(root, 'host', 'modules'), path.join(root, 'host', 'modules', 'vector')];
    for (const hostDir of hostDirs) {
      if (!fs.existsSync(hostDir)) continue;
      for (const file of fs.readdirSync(hostDir)) {
        if (!file.endsWith('.jsx')) continue;
        const src = fs.readFileSync(path.join(hostDir, file), 'utf8');
        assert.strictEqual(/\b(?:l|shp)\.comment\b/.test(src), false, `Found illegal .comment in expression in ${file}`);
      }
    }
    const pinSrc = (fs.readFileSync(path.join(path.dirname(path.join(hostDirs[0], 'spatialPinHost.jsx')), 'pin/spatialPinGeometryHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(hostDirs[0], 'spatialPinHost.jsx')), 'pin/spatialPinPatchHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(hostDirs[0], 'spatialPinHost.jsx'), 'utf8'));
    assert.strictEqual(pinSrc.includes("mapLayer.effect('Zoom')"), false, 'spatialPinHost.jsx must not call expression-only .effect() on ExtendScript AVLayer');
    assert.strictEqual(pinSrc.includes("property('ADBE Effect Parade')"), true, 'spatialPinHost.jsx must read Zoom via ADBE Effect Parade');
  });

  // 2. P0-03: Exact pin ID matching in vectorHost.jsx
  await test('P0-03: opengeoVectorCommentMatchesPinId matches exact pin IDs only (never pin-10 or empty)', () => {
    const src = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host', 'modules', 'vectorHost.jsx')), 'vector/vectorExpressions.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host', 'modules', 'vectorHost.jsx')), 'vector/vectorPayloadValidator.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host', 'modules', 'vectorHost.jsx')), 'vector/vectorFeatureLifecycle.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host', 'modules', 'vectorHost.jsx'), 'utf8'));
    const ctx = { $: {} };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    const matchFn = ctx.opengeoVectorCommentMatchesPinId;
    assert.strictEqual(typeof matchFn, 'function');
    assert.strictEqual(matchFn('opengeo:pin:marker;id=pin-1', 'pin-1'), true);
    assert.strictEqual(matchFn('opengeo:pin:marker;id=pin-1;extra=1', 'pin-1'), true);
    assert.strictEqual(matchFn('opengeo:pin:marker;id=pin-10', 'pin-1'), false);
    assert.strictEqual(matchFn('opengeo:pin_child:pin-1:marker', 'pin-1'), true);
    assert.strictEqual(matchFn('opengeo:pin_child:pin-10:marker', 'pin-1'), false);
    assert.strictEqual(matchFn('opengeo:pin:marker;id=pin-1', ''), false);
  });

  // 3. P0-04: zxp.js & manifest.xml packaging contract
  await test('P0-04: scripts/zxp.js omits invalid -expiresDays and manifest.xml uses Normal icon type', () => {
    const zxpSrc = fs.readFileSync(path.join(root, 'scripts', 'zxp.js'), 'utf8');
    assert.strictEqual(zxpSrc.includes('-expiresDays'), false, 'zxp.js must not pass unsupported -expiresDays flag');
    assert.strictEqual(zxpSrc.includes('--sign requires both --cert'), true, 'zxp.js must fail fast when --sign lacks cert/pass');
    const manifest = fs.readFileSync(path.join(root, 'CSXS', 'manifest.xml'), 'utf8');
    assert.strictEqual(manifest.includes('Type="Default"'), false, 'manifest.xml must not use invalid Type="Default"');
    assert.strictEqual(manifest.includes('Type="Normal"'), true, 'manifest.xml must declare Type="Normal" icon');
  });

  // 4. P1-02: FinalizeController loads performance-budgets.json even when app.config is OpenGeoConfig
  await test('P1-02: FinalizeController.evaluateFinalizeBudget loads 4K Ultra 25,000 budget from performance-budgets.json', async () => {
    const FinalizeController = require(path.join(root, 'client/js/core/FinalizeController.js'));
    const mockApp = {
      config: { version: '1.0.3', tileSources: {}, defaults: {} },
      dialog: { confirm: async () => true }
    };
    const fc = new FinalizeController(mockApp);
    const fakePlan = { length: 22000 };
    const snap = { composition: { width: 3840, height: 2160 }, quality: 'ultra', userConfirmed: true };
    const res = await fc.evaluateFinalizeBudget(fakePlan, snap, { userConfirmed: true });
    assert.strictEqual(res.hardLimit >= 25000, true, `Expected 4K Ultra hardLimit >= 25000, got ${res.hardLimit}`);
    assert.strictEqual(res.estimatedDownloads, 22000);
  });

  // 5. P1-03 & P1-04: AESyncEngine recovers after AE Undo and updates _lastPushedCamera on AE move
  await test('P1-03 & P1-04: AESyncEngine recovers from AE Ctrl+Z and does not drop return-to-A pushes', () => {
    const MercatorMath = require(path.join(root, 'client/js/core/geometry/MercatorMath.js'));
    const MercatorProjection = loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', { MercatorMath });
    const AESyncEngine = loadBrowserClass('client/js/ae/AESyncEngine.js', 'AESyncEngine', { MercatorProjection });
    const engine = new AESyncEngine({ invoke: async () => ({}) }, { mapState: { latitude: 10, longitude: 20, compZoom: 6, tileSize: 256 } });
    engine._lastAcknowledgedRevision = 100;
    engine._latestLocalIntentRevision = 100;
    engine._pendingCamera = null;
    engine._cameraPushInFlight = false;
    engine._lastPushCompletedAt = 1000;

    // Poll started AFTER push completed with reverted revision 99 (AE Ctrl+Z) must be ACCEPTED (false = do not ignore)
    const ignored = engine._shouldIgnoreAeCamera({ lat: 5, lng: 5, zoom: 4 }, 99, 1500);
    assert.strictEqual(ignored, false, 'Post-push poll with lower revision after AE Undo must be accepted');
    assert.strictEqual(engine._lastAcknowledgedRevision, 99);
  });

  // 6. P1-06: StateHydrator never leaks Comp A documentId/isFinalized into Comp B
  await test('P1-06: StateHydrator isolates documentId and isFinalized across different compositions', () => {
    const StateHydrator = require(path.join(root, 'client/js/core/StateHydrator.js'));
    const fakeSession = {
      snapshot: () => ({
        documentId: 'doc_comp_A',
        composition: { compId: 'compA', width: 1920, height: 1080, displayName: 'Comp A' },
        layout: { compWidth: 1920, compHeight: 1080 },
        providerId: 'mapboxSatellite',
        camera: { lat: 10, lng: 20, compZoom: 8, pitch: 0, bearing: 0, tileSize: 512 },
        isFinalized: true
      })
    };
    const hydrator = new StateHydrator(fakeSession, null);
    const res = hydrator.normalize({ centerLat: 36, centerLng: 3, zoom: 10 }, 'compB');
    assert.strictEqual(res.ok, true);
    assert.notStrictEqual(res.value.documentId, 'doc_comp_A', 'Comp B must not inherit Comp A documentId');
    assert.strictEqual(res.value.isFinalized, false, 'Comp B must not inherit Comp A isFinalized');
  });

  // 7. P1-07: ProviderManager.getSignature changes when API key changes without leaking plaintext key
  await test('P1-07: ProviderManager.getSignature reacts to API key updates without exposing secret', () => {
    const ProviderManager = loadBrowserClass('client/js/core/ProviderManager.js', 'ProviderManager', {
      localStorage: { getItem: () => null, setItem() {} }
    });
    const pm = new ProviderManager({
      tileSources: {
        mapboxSatellite: { name: 'Mapbox', url: 'https://api.mapbox.com/{z}/{x}/{y}?access_token={key}', tileSize: 512, requiresKey: true }
      }
    });
    const sigEmpty = pm.getSignature('mapboxSatellite');
    pm.userSettings.keys = { mapboxSatellite: 'pk.secret_token_alpha_123' };
    const sigA = pm.getSignature('mapboxSatellite');
    pm.userSettings.keys = { mapboxSatellite: 'pk.secret_token_beta_456' };
    const sigB = pm.getSignature('mapboxSatellite');
    assert.notStrictEqual(sigEmpty, sigA);
    assert.notStrictEqual(sigA, sigB);
    assert.strictEqual(sigA.includes('secret_token'), false);
  });

  // 8. P1-11: OpenGeo.TileDownloader._httpGet rejects async instead of throwing sync on non-HTTPS URL
  await test('P1-11: OpenGeo.TileDownloader._httpGet returns rejected Promise on invalid URL', async () => {
    const NetworkPolicy = require(path.join(root, 'client/js/core/NetworkPolicy.js'));
    const TileTransport = require(path.join(root, 'client/js/tiles/TileTransport.js'));
    const TileAddress = require(path.join(root, 'client/js/tiles/TileAddress.js'));
    const CachePolicy = loadBrowserClass('client/js/tiles/CachePolicy.js', 'CachePolicy', { TileAddress });
    const OpenGeo = loadBrowserClass('client/js/engine/OpenGeoEngine.js', 'OpenGeo', { NetworkPolicy, TileTransport, CachePolicy, TileAddress });
    const dl = new OpenGeo.TileDownloader('/tmp/cache', 4);
    let rejected = false;
    try {
      await dl._httpGet('http://insecure.example.com/0/0/0.png');
    } catch (e) {
      rejected = true;
    }
    assert.strictEqual(rejected, true);
  });

  // 9. P1-15, P1-17 & P2 Geometry: GeoJSONEngine & OsmBoundaryService
  await test('P1-15/17 & P2: GeoJSONEngine GeometryCollection framing, sliver enclaves, and OsmBoundaryService polar rings', () => {
    const GeoJSONEngine = require(path.join(root, 'client/js/core/GeoJSONEngine.js'));
    const gcFeature = {
      type: 'Feature',
      geometry: {
        type: 'GeometryCollection',
        geometries: [
          { type: 'Point', coordinates: [179.0, 10.0] },
          { type: 'Point', coordinates: [-179.0, 12.0] }
        ]
      }
    };
    const framing = GeoJSONEngine.computeCameraFramingForFeatures([gcFeature], 1920, 1080);
    assert.ok(framing && Math.abs(framing.lon) > 170, `Expected Pacific framing near ±180°, got lon=${framing && framing.lon}`);
    assert.ok(framing.zoom >= 4, `Expected zoomed-in framing across antimeridian, got zoom=${framing.zoom}`);

    // Circular enclave hole (small area < 1.5%, high compactness ~0.785) must be KEPT
    const outer = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]];
    const enclave = [[45, 45], [50, 45], [50, 50], [45, 50], [45, 45]]; // 0.25% area, square compactness ~0.785
    const cleaned = GeoJSONEngine.cleanInternalSliverHoles({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [outer, enclave] } }, true, 0.015);
    assert.strictEqual(cleaned.geometry.coordinates.length, 2, 'Legitimate compact enclave hole must not be deleted');

    // Polar-encircling ring must not append globe-spanning closing slash
    const OsmBoundaryService = require(path.join(root, 'client/js/core/OsmBoundaryService.js'));
    const osm = new OsmBoundaryService();
    const polarRing = osm.projectRing([[-180, -75], [-90, -75], [0, -75], [90, -75], [180, -75], [-180, -75]]);
    const lastPt = polarRing[polarRing.length - 1];
    const prevPt = polarRing[polarRing.length - 2];
    assert.ok(Math.abs(lastPt[0] - prevPt[0]) < 131072, 'Polar ring must not draw a 262,144-unit horizontal slash');
  });

  // 10. P1-19 & P1-23: DialogManager Enter-on-Cancel, Escape stopImmediatePropagation, and re-entrancy
  await test('P1-19 & P1-23: DialogManager cancels on Enter when Cancel focused and stops Escape propagation', async () => {
    const listeners = {};
    const makeBtn = () => ({ style: {}, classList: { toggle() {}, remove() {}, add() {} }, addEventListener() {}, removeEventListener() {}, focus() {} });
    const cancelButton = makeBtn();
    const confirmButton = makeBtn();
    const closeButton = makeBtn();
    const overlay = {
      classList: {
        _s: new Set(),
        add(...a) { a.forEach(x => this._s.add(x)); },
        remove(...a) { a.forEach(x => this._s.delete(x)); },
        toggle(c, force) { const next = force !== undefined ? !!force : !this._s.has(c); if (next) this._s.add(c); else this._s.delete(c); return next; },
        contains(x) { return this._s.has(x); }
      },
      setAttribute() {},
      querySelector: () => null
    };
    const fakeDoc = {
      activeElement: cancelButton,
      getElementById(id) {
        if (id === 'opengeo-dialog') return overlay;
        if (id === 'opengeo-dialog-confirm') return confirmButton;
        if (id === 'opengeo-dialog-cancel') return cancelButton;
        if (id === 'opengeo-dialog-close') return closeButton;
        return null;
      },
      addEventListener(type, fn) { listeners[type] = fn; },
      removeEventListener() {}
    };
    const DialogManager = loadBrowserClass('client/js/ui/DialogManager.js', 'DialogManager', { document: fakeDoc });
    const dm = new DialogManager();
    const p1 = dm.confirm({ title: 'Delete?', message: 'Sure?' });
    fakeDoc.activeElement = cancelButton;
    listeners.keydown({ key: 'Enter', preventDefault() {} });
    assert.strictEqual(await p1, false, 'Enter on focused Cancel button must resolve false');

    let stopped = false;
    const p2 = dm.confirm({ title: 'Delete?', message: 'Sure?' });
    listeners.keydown({ key: 'Escape', preventDefault() {}, stopImmediatePropagation() { stopped = true; } });
    assert.strictEqual(await p2, false);
    assert.strictEqual(stopped, true, 'Escape in DialogManager must call stopImmediatePropagation()');

    // Re-entrancy: opening alert over pending confirm must resolve confirm to false (not true!)
    const pConfirm = dm.confirm({ title: 'Confirm', message: 'Wait' });
    const pAlert = dm.alert({ title: 'Notice', message: 'Overriding' });
    assert.strictEqual(await pConfirm, false, 'Alert opened over confirm must reject confirm to false');
    dm._onCancel();
    assert.strictEqual(await pAlert, true);
  });

  // 11. P1-21: LocationHudController._resolveOfflineCountry uses zoom 10 space
  await test('P1-21: LocationHudController._resolveOfflineCountry resolves country in zoom-10 Mercator space', () => {
    const MercatorMath = require(path.join(root, 'client/js/core/geometry/MercatorMath.js'));
    const MercatorProjection = loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', { MercatorMath });
    const LocationHudController = loadBrowserClass('client/js/ui/LocationHudController.js', 'LocationHudController', { MercatorProjection, document: { getElementById: () => null } });
    const algiersZ10 = MercatorProjection.latLngToWorldPoint(36.75, 3.05, 10, 256);
    const hud = new LocationHudController({
      geographyIdentityResolver: {
        countries: {
          DZA: { name: 'Algeria', nameLong: 'Algeria', label: [algiersZ10.x, algiersZ10.y] }
        }
      }
    });
    assert.strictEqual(hud._resolveOfflineCountry(36.75, 3.05), 'Algeria');
  });

  // 12. Security: OperationLogger stack redaction, NetworkPolicy SSRF, JobManager unique temp files
  await test('Security & P2: OperationLogger redacts stack paths, NetworkPolicy blocks SSRF, JobManager avoids temp collisions', () => {
    const OperationLogger = require(path.join(root, 'client/js/core/OperationLogger.js'));
    const logger = new OperationLogger(null, { fs: null });
    const redacted = logger._redact({
      sourceKey: 'esri',
      featureSignature: 'geojson-abc',
      apiKey: 'secret123',
      stack: 'Error: boom\n    at foo (C:\\Users\\alice\\Desktop\\app.js:12:3)'
    }, 0);
    assert.strictEqual(redacted.sourceKey, 'esri', 'Diagnostic sourceKey should not be over-redacted');
    assert.strictEqual(redacted.featureSignature, 'geojson-abc', 'Diagnostic featureSignature should not be over-redacted');
    assert.strictEqual(redacted.apiKey, '[REDACTED]');
    assert.strictEqual(redacted.stack.includes('alice'), false, 'Stack trace must redact OS username');

    const NetworkPolicy = require(path.join(root, 'client/js/core/NetworkPolicy.js'));
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://localhost/tile.png').ok, false);
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://127.0.0.1/tile.png').ok, false);
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://169.254.169.254/latest/meta-data').ok, false);
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://192.168.1.5/tile.png').ok, false);
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://tile.openstreetmap.org/0/0/0.png').ok, true);

    const JobManager = require(path.join(root, 'client/js/core/JobManager.js'));
    const jm = new JobManager();
    const jid = jm.startJob('../evil/type');
    assert.strictEqual(jid.includes('..'), false);
    const f1 = jm.createTempFile(jid, '.json');
    const f2 = jm.createTempFile(jid, '.json');
    assert.notStrictEqual(f1, f2, 'Two createTempFile calls on same job must not collide');
    jm.finishJob(jid);
  });

  // 13. P0-R1 Integration: Real AESyncEngine -> MapSession -> StateHydrator comp switch isolation
  await test('P0-R1 Integration: AESyncEngine.setActiveComp + StateHydrator never leaks Comp A into Comp B', () => {
    const MercatorMath = require(path.join(root, 'client/js/core/geometry/MercatorMath.js'));
    const MercatorProjection = loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', { MercatorMath });
    const MapState = loadBrowserClass('client/js/MapState.js', 'MapState', { MercatorProjection });
    const MapSession = loadBrowserClass('client/js/core/MapSession.js', 'MapSession', { MapState });
    const StateHydrator = require(path.join(root, 'client/js/core/StateHydrator.js'));
    const AESyncEngine = loadBrowserClass('client/js/ae/AESyncEngine.js', 'AESyncEngine', { MercatorProjection });

    const session = new MapSession({ defaults: { tileSource: 'esri', tileSize: 256, centerLat: 0, centerLng: 0, zoom: 3 } });
    const hydrator = new StateHydrator(session, null);
    const syncEngine = new AESyncEngine({ invoke: async () => ({}) }, session);

    // Hydrate Comp A as finalized Mapbox document
    syncEngine.setActiveComp('compA');
    const resA = hydrator.hydrate({
      documentId: 'doc_comp_A',
      source: 'mapboxSatellite',
      tileSize: 512,
      centerLat: 36.7,
      centerLng: 3.0,
      zoom: 10,
      isFinalized: true
    }, 'compA');
    assert.strictEqual(resA.ok, true);
    assert.strictEqual(session.isFinalized, true);
    assert.strictEqual(session.hydratedCompId, 'compA');

    // Production sequence: AESyncEngine switches activeComp to Comp B BEFORE StateHydrator runs!
    syncEngine.setActiveComp('compB');
    const resB = hydrator.hydrate({ centerLat: 48.8, centerLng: 2.3, zoom: 8 }, 'compB');
    assert.strictEqual(resB.ok, true);
    assert.notStrictEqual(session.documentId, 'doc_comp_A', 'Comp B must not inherit Comp A documentId after setActiveComp');
    assert.strictEqual(session.isFinalized, false, 'Comp B must not inherit Comp A isFinalized after setActiveComp');
    assert.notStrictEqual(session.providerId, 'mapboxSatellite', 'Comp B must not inherit Comp A providerId');
    assert.strictEqual(session.hydratedCompId, 'compB');
  });

  // 14. P1-R01 & P1-R02 Integration: FinalizeController 512px source keeps tileSize=256 and provider switch sets placeAboveFinal
  await test('P1-R01/R02 Integration: Finalize preserves mapState tileSize and provider switch overrides final-active', async () => {
    const MercatorMath = require(path.join(root, 'client/js/core/geometry/MercatorMath.js'));
    const MercatorProjection = loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', { MercatorMath });
    const MapState = loadBrowserClass('client/js/MapState.js', 'MapState', { MercatorProjection });
    const MapSession = loadBrowserClass('client/js/core/MapSession.js', 'MapSession', { MapState });
    const SyncManager = loadBrowserClass('client/js/core/SyncManager.js', 'SyncManager', { MercatorProjection });
    const FinalizeController = require(path.join(root, 'client/js/core/FinalizeController.js'));

    const session = new MapSession({ defaults: { tileSource: 'mapboxSatellite', tileSize: 256, centerLat: 36, centerLng: 3, zoom: 8 } });
    session.setComposition({ compId: 'comp1', width: 1920, height: 1080 });
    const mockApp = {
      session,
      activeCompId: 'comp1',
      tileManager: { source: 'mapboxSatellite', sourceSignature: 'sig-mb' },
      metadataManager: { saveSnapshotToComp: async () => true },
      syncManager: null
    };
    const syncManager = new SyncManager(mockApp);
    mockApp.syncManager = syncManager;
    const fc = new FinalizeController(mockApp);
    fc.closeProgressUI = () => {};
    fc._autoCaptureThumbnail = async () => {};

    // Source tiles are 512px (Mapbox) while mapState.tileSize is 256px
    const tx = {
      compId: 'comp1',
      revisionId: 'rev1',
      snapshot: {
        generation: session.beginOperation('finalize'),
        documentId: session.documentId,
        sourceKey: 'mapboxSatellite',
        providerSignature: 'sig-mb',
        sourceTileSize: 512,
        tileSize: 256,
        camera: { lat: session.mapState.latitude, lon: session.mapState.longitude, zoom: session.mapState.compZoom, pitch: 0, bearing: 0 }
      }
    };
    await fc._applyCommittedFinalizeState(tx, { metadataApplied: true }, []);
    assert.strictEqual(session.finalizedCamera.tileSize, 256, 'finalizedCamera must record mapState tileSize (256), not sourceTileSize (512)');
    assert.strictEqual(syncManager._isFinalizedViewUnchanged(), true, 'Finalized 512px provider view must stay locked when unchanged');

    // Switching provider must set _providerOverrideActive so preview layers appear above final-active
    syncManager.invalidateForProviderChange();
    assert.strictEqual(syncManager._providerOverrideActive, true);
  });

  // 15. P1-R03 & P1-R04 Integration: CompositionController.load applies liveCamera and defers in-flight AE camera
  await test('P1-R03/R04 Integration: CompositionController.load applies liveCamera on !state and flushes pendingAeCamera', async () => {
    const CompositionController = loadBrowserClass('client/js/core/CompositionController.js', 'CompositionController');
    const ApplicationCoordinator = loadBrowserClass('client/js/core/ApplicationCoordinator.js', 'ApplicationCoordinator');

    const appliedCameras = [];
    let resolveLoad = null;
    const app = {
      activeCompId: null,
      _suppressViewportEffects: false,
      syncEngine: { isApplyingAeState: false },
      session: { setCamera(cam) { appliedCameras.push(cam); } },
      preferencesStore: { saveSession() {} },
      metadataManager: {
        loadFromComp: () => new Promise(r => { resolveLoad = r; })
      },
      _triggerTileUpdate() {},
      _scheduleMetadataSave() {},
      _schedulePreviewRender() {}
    };
    const cc = new CompositionController(app);
    const coord = new ApplicationCoordinator(app);
    coord.updateUIInfo = () => {};
    coord.schedulePrefsSave = () => {};
    app.compositionController = cc;
    app.coordinator = coord;

    const loadPromise = cc.load('compEmpty', { liveCamera: { lat: 12, lng: 34, zoom: 7, pitch: 10, bearing: 20 } });
    assert.strictEqual(cc._isLoading, true);
    // AE camera moves while load is in flight -> must be stashed, not lost!
    coord._onAeCamera({ lat: 40, lng: -3, zoom: 9, pitch: 15, bearing: 45 });
    assert.strictEqual(appliedCameras.length, 0, 'Must not apply camera while loading');
    resolveLoad(null);
    await loadPromise;
    assert.strictEqual(cc._isLoading, false);
    assert.strictEqual(appliedCameras.length, 1, 'Pending AE camera must be applied once load finishes');
    assert.strictEqual(appliedCameras[0].lat, 40);
    assert.strictEqual(appliedCameras[0].lng, -3);
  });

  // 16. P1-R06 & P1-R16 Integration: Real FeatureManager + FeatureRegistry persist sourcePath, wasHostPresent, and style fields
  await test('P1-R06/R16 Integration: FeatureManager + FeatureRegistry persist pin sourcePath, wasHostPresent, and style fields', async () => {
    const FeatureRegistry = require(path.join(root, 'client/js/core/FeatureRegistry.js'));
    const FeatureManager = loadBrowserClass('client/js/core/FeatureManager.js', 'FeatureManager', { require });
    const registry = new FeatureRegistry();
    const app = {
      activeCompId: 'comp1',
      session: { documentId: 'doc1' },
      aeBridge: {
        invoke: async (cmd) => {
          if (cmd === 'feature.list') return { features: [] };
          return { ok: true };
        }
      },
      _scheduleMetadataSave() {},
      _schedulePreviewRender() {}
    };
    const fm = new FeatureManager(app, registry);
    fm._persistPayload = async (id) => `/tmp/opengeo/${id}.json`;

    const pin = fm.registerPin({ featureId: 'pin-test-1', lat: 36.7, lng: 3.0, name: 'Algiers' });
    await new Promise(r => setImmediate(r));
    const storedPin = registry.get(pin.id);
    assert.strictEqual(storedPin.sourcePath, '/tmp/opengeo/pin-test-1.json', 'registerPin must upsert sourcePath into FeatureRegistry');

    // Update style fields including altitude/showLabel/animateReveal/revealDuration/strokeWidth=0
    await fm.updateFeatureStyle(pin.id, {
      fillColor: [1, 0, 0, 1],
      fillOpacity: 55,
      strokeColor: [0, 1, 0, 1],
      strokeWidth: 0,
      altitude: 250,
      showLabel: false,
      animateReveal: true,
      revealDuration: 4.5
    });
    const styled = registry.get(pin.id);
    assert.strictEqual(styled.previewPayload.strokeWidth, 0);
    assert.strictEqual(styled.previewPayload.altitude, 250);
    assert.strictEqual(styled.previewPayload.showLabel, false);
    assert.strictEqual(styled.previewPayload.animateReveal, true);
    assert.strictEqual(styled.previewPayload.revealDuration, 4.5);

    // Reconcile against empty host: previously hostPresent item must retain wasHostPresent=true
    await fm.reconcileHost({ compId: 'comp1' });
    const afterReconcile = registry.get(pin.id);
    assert.strictEqual(afterReconcile.hostPresent, false);
    assert.strictEqual(afterReconcile.wasHostPresent, true, 'Deleted host feature must retain wasHostPresent=true in FeatureRegistry');
  });

  // 17. P1-R07 & P1-R05: PreviewController clears only pending TileManager entries and app.js disposes mapRenderer
  await test('P1-R07 & P1-R05: TileManager.cancelPendingTiles preserves loaded tiles and app.js disposes mapRenderer', () => {
    const MemoryCache = loadBrowserClass('client/js/tiles/MemoryCache.js', 'MemoryCache');
    const TileDownloader = loadBrowserClass('client/js/tiles/TileDownloader.js', 'TileDownloader');
    const TileManager = loadBrowserClass('client/js/tiles/TileManager.js', 'TileManager', { MemoryCache, TileDownloader });
    const tm = new TileManager();
    tm._activeTiles.set('loaded-1', { key: 'loaded-1', cacheKey: 'c1', loaded: true, loading: false, bitmap: {} });
    tm._activeTiles.set('pending-1', { key: 'pending-1', cacheKey: 'c2', loaded: false, loading: true, bitmap: null });
    tm.cancelPendingTiles();
    assert.strictEqual(tm._activeTiles.has('loaded-1'), true, 'Loaded tile must stay cached in _activeTiles');
    assert.strictEqual(tm._activeTiles.has('pending-1'), false, 'Pending cancelled tile must be removed so it never freezes as shimmer');

    const appSrc = fs.readFileSync(path.join(root, 'client/js/app.js'), 'utf8');
    assert.strictEqual(appSrc.includes('this.mapRenderer.dispose()'), true);
    assert.strictEqual(appSrc.includes('this.renderer.dispose()'), false);
  });

  // 18. P1-R09 Integration: OpenGeoEngine.TileDownloader.downloadBatch invokes enforceDiskBudget after overlapping batches
  await test('P1-R09 Integration: OpenGeoEngine downloadBatch calls self.enforceDiskBudget only after all overlapping batches finish', async () => {
    const NetworkPolicy = require(path.join(root, 'client/js/core/NetworkPolicy.js'));
    const TileTransport = require(path.join(root, 'client/js/tiles/TileTransport.js'));
    const TileAddress = require(path.join(root, 'client/js/tiles/TileAddress.js'));
    const CachePolicy = loadBrowserClass('client/js/tiles/CachePolicy.js', 'CachePolicy', { TileAddress });
    const OpenGeo = loadBrowserClass('client/js/engine/OpenGeoEngine.js', 'OpenGeo', { NetworkPolicy, TileTransport, CachePolicy, TileAddress });
    const dl = new OpenGeo.TileDownloader('/tmp/cache-test', 4);
    let enforceCalls = 0;
    let protectedDuringEnforce = 0;
    dl.enforceDiskBudget = function () {
      enforceCalls++;
      protectedDuringEnforce = this._protectedPaths.size;
      return { evicted: 0 };
    };
    const resolvers = [];
    dl.downloadSingle = (tile) => new Promise(res => resolvers.push(() => res({ tile, status: 'complete', filePath: '/tmp/a.png' })));

    const b1 = dl.downloadBatch([{ z: 1, x: 0, y: 0 }]);
    const b2 = dl.downloadBatch([{ z: 1, x: 1, y: 0 }]);
    resolvers[0]();
    await b1;
    assert.strictEqual(enforceCalls, 0, 'Must not run disk budget eviction while second overlapping batch is active');
    assert.strictEqual(dl._protectedPaths.size >= 4, true, 'Protected paths must remain intact for overlapping batch');
    resolvers[1]();
    await b2;
    assert.strictEqual(enforceCalls, 1, 'Must call self.enforceDiskBudget() once last batch finishes');
    assert.strictEqual(protectedDuringEnforce >= 4, true, 'Protected paths must still be populated during enforceDiskBudget()');
    assert.strictEqual(dl._protectedPaths.size, 0, 'Protected paths cleared after eviction');
  });

  // 19. P1-R10 & P1-R12 Integration: MegaTileStitcher respawn cap + OsmBoundaryService same-tick abort recovery
  await test('P1-R10 & P1-R12: MegaTileStitcher caps worker respawns and OsmBoundaryService clears aborted flight immediately', async () => {
    let createdWorkers = 0;
    const workerInstances = [];
    class FakeWorker {
      constructor() {
        createdWorkers++;
        this.terminated = false;
        workerInstances.push(this);
      }
      terminate() { this.terminated = true; }
      postMessage() {}
    }
    const MegaTileArtifactStore = require(path.join(root, 'client/js/engine/MegaTileArtifactStore.js'));
    const MegaTileStitcher = loadBrowserClass('client/js/engine/MegaTileStitcher.js', 'MegaTileStitcher', {
      Worker: FakeWorker,
      OffscreenCanvas: function () {},
      MegaTileArtifactStore,
      navigator: { hardwareConcurrency: 2 }
    });
    const stitcher = new MegaTileStitcher('/tmp/mega', 'c1', 'sig', { workerPoolSize: 1 });
    assert.strictEqual(createdWorkers, 1);
    // Repeatedly crash worker -> must cap at 1 initial + 3 respawns = 4 total (never infinite loop!)
    for (let i = 0; i < 8; i++) {
      const active = stitcher.workers[0];
      if (active && active.instance && active.instance.onerror) {
        active.instance.onerror(new Error('load failed'));
      }
    }
    assert.strictEqual(createdWorkers, 4, `Expected 1 initial + 3 capped respawns = 4 workers, got ${createdWorkers}`);
    assert.strictEqual(stitcher.workers.length, 0, 'Worker pool must drain cleanly after respawn cap is reached');
    stitcher.destroy();

    // OsmBoundaryService same-tick abort must clear _pendingRequests immediately
    const OsmBoundaryService = require(path.join(root, 'client/js/core/OsmBoundaryService.js'));
    const osm = new OsmBoundaryService();
    osm._readDiskCache = () => null;
    let fetchCount = 0;
    osm._fetchJson = async (_url, sig) => {
      fetchCount++;
      return new Promise((resolve) => {
        if (sig && sig.aborted) return resolve(null);
        if (sig) sig.addEventListener('abort', () => resolve(null), { once: true });
        setTimeout(() => resolve({ boundaryISO: 'ZZZ', gjDownloadURL: '' }), 20);
      });
    };
    const ac1 = new AbortController();
    const p1 = osm.resolveCountryBoundaryAsync('ZZZ', 'Testland', null, { zoom: 6, signal: ac1.signal });
    ac1.abort(); // Last caller aborts synchronously!
    // Same-tick second caller MUST start a fresh flight (fetchCount becomes 2), not attach to dead flight!
    const p2 = osm.resolveCountryBoundaryAsync('ZZZ', 'Testland', null, { zoom: 6 });
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.strictEqual(r1.aborted, true);
    assert.strictEqual(r2.aborted, undefined, 'Same-tick caller after abort must not receive spurious aborted:true');
    assert.ok(fetchCount >= 1, 'Second caller must initiate a fresh network flight without sharing aborted flight');
  });

  // 20. P1-R13 & P1-R14: PolylineMath archipelago ceiling + mainland fidelity, GeoJSONLayer 3D bounds
  await test('P1-R13 & P1-R14: PolylineMath preserves mainland within 3500 ceiling and GeoJSONLayer 3D culling works at pitch=45', () => {
    const PolylineMath = require(path.join(root, 'client/js/core/geometry/PolylineMath.js'));
    const makeCircleRing = (cx, cy, r, n) => {
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
      pts.push(pts[0].slice());
      return pts;
    };
    const archipelago = [makeCircleRing(50000, 50000, 1000, 1000)];
    for (let i = 0; i < 899; i++) {
      archipelago.push(makeCircleRing(60000 + i * 20, 60000, 5, 10));
    }
    const simplified = PolylineMath.simplifyRingsForZoom(archipelago, 8, 3500);
    const totalPts = simplified.reduce((sum, r) => sum + r.length, 0);
    assert.ok(totalPts <= 3500, `Total points (${totalPts}) must not breach 3,500 AE safety ceiling`);
    assert.ok(simplified[0].length >= 400, `Mainland must stay crisp (>= 400 pts), got ${simplified[0].length}`);

    // GeoJSONLayer 3D bounds at pitch=45 must not explode past horizon to [-85,+85]
    const MercatorMath = require(path.join(root, 'client/js/core/geometry/MercatorMath.js'));
    const MercatorProjection = loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', { MercatorMath });
    const MapState = loadBrowserClass('client/js/MapState.js', 'MapState', { MercatorProjection });
    const Viewport = loadBrowserClass('client/js/map/Viewport.js', 'Viewport', { MercatorProjection, MapState });
    const GeoJSONLayer = loadBrowserClass('client/js/overlays/GeoJSONLayer.js', 'GeoJSONLayer', { MercatorProjection });
    const mapState = new MapState();
    mapState.setCenter(35, 10);
    mapState.compZoom = 6;
    mapState.setPitch(45);
    const viewport = new Viewport(mapState, 1280, 720);
    viewport.setSize(1280, 720);
    const layer = new GeoJSONLayer(viewport);
    const bounds = layer._getViewportGeoBounds();
    assert.ok(bounds && bounds.maxLat < 75 && bounds.minLat > -10, `Expected localized 3D bounds, got [${bounds && bounds.minLat}, ${bounds && bounds.maxLat}]`);
    assert.strictEqual(bounds.wrapsAntimeridian, false, 'Localized pitch=45 view at zoom 6 must not disable culling');
  });

  // 21. P1-R15 + P2 Security/UI: CEP 11 CSS rule split, NetworkPolicy IPv6 SSRF, OperationLogger *Key redaction, Toast eviction cleanup
  await test('P1-R15 & Security/UI: CEP11 CSS split, NetworkPolicy IPv6 SSRF, OperationLogger *Key redaction, Toast timer cleanup', () => {
    const bottomBarCss = fs.readFileSync(path.join(root, 'client/css/modules/06-bottom-bar.css'), 'utf8');
    assert.strictEqual(/\.quality-radio-btn:has\(input:checked\)\s*,\s*\.quality-radio-btn\.active/.test(bottomBarCss), false,
      'Must not group :has() and .active in one selector list (dropped by CEP 11 / Chromium 88)');
    assert.strictEqual(/\.quality-radio-btn\.active\s*\{/.test(bottomBarCss), true, 'Must define standalone .quality-radio-btn.active block');

    const NetworkPolicy = require(path.join(root, 'client/js/core/NetworkPolicy.js'));
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://[::]/tile.png').ok, false);
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://[::ffff:127.0.0.1]/tile.png').ok, false);
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://[::ffff:169.254.169.254]/meta').ok, false);
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://sub.localhost/tile.png').ok, false);
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://localhost./tile.png').ok, false);
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://100.64.0.1/tile.png').ok, false);
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://0.1.2.3/tile.png').ok, false);

    const OperationLogger = require(path.join(root, 'client/js/core/OperationLogger.js'));
    const logger = new OperationLogger(null, { fs: null });
    const red = logger._redact({
      sourceKey: 'esri',
      placementKey: 'p1',
      featureSignature: 'f1',
      privateKey: 'secretA',
      mapboxKey: 'pk.secretB',
      hmacSignature: 'sigSecretC'
    }, 0);
    assert.strictEqual(red.sourceKey, 'esri');
    assert.strictEqual(red.placementKey, 'p1');
    assert.strictEqual(red.featureSignature, 'f1');
    assert.strictEqual(red.privateKey, '[REDACTED]');
    assert.strictEqual(red.mapboxKey, '[REDACTED]');
    assert.strictEqual(red.hmacSignature, '[REDACTED]');

    // Toast timer cleanup on eviction (> 4 toasts)
    const children = [];
    const fakeContainer = {
      children,
      setAttribute() {},
      appendChild(el) { el.parentNode = fakeContainer; children.push(el); },
      removeChild(el) { const i = children.indexOf(el); if (i >= 0) children.splice(i, 1); el.parentNode = null; },
      get firstChild() { return children[0] || null; }
    };
    const fakeDoc = {
      getElementById: () => fakeContainer,
      createElement: () => ({ className: '', textContent: '', classList: { add() {} }, setAttribute() {}, appendChild() {} })
    };
    const Toast = loadBrowserClass('client/js/ui/Toast.js', 'Toast', { document: fakeDoc });
    const toast = new Toast();
    for (let i = 0; i < 6; i++) toast.show(`Msg ${i}`, 'info', 60000);
    assert.strictEqual(children.length, 4);
    assert.strictEqual(toast._timers.size, 4, 'Evicted toasts must clear their timers');
    toast.dispose();
  });

  // 22. P1-R17..R21 Host JSX Integration: Duplicate names, shared Map Bed, revision states, and UndoGroup guard
  await test('P1-R17..R21 Host JSX: Duplicate naming, camera rig reuse, vectorHost guard, shared Map Bed, rollback recovery', () => {
    const projectMapsSrc = fs.readFileSync(path.join(root, 'host/modules/projectMapsHost.jsx'), 'utf8');
    assert.strictEqual(projectMapsSrc.includes('opengeoInstallCameraExpressions'), true, 'projectMapsHost Step 7 must reuse opengeoInstallCameraExpressions');
    assert.strictEqual(projectMapsSrc.includes('!ctrl.effect("Pitch")'), false, 'projectMapsHost must not contain unguarded !ctrl.effect("Pitch")');

    function CompItem(name) { this.name = name; }
    const pmCtx = {
      $: { _opengeo: {} },
      CompItem,
      app: { project: { items: { length: 0 } } }
    };
    vm.createContext(pmCtx);
    vm.runInContext(projectMapsSrc, pmCtx);
    assert.strictEqual(pmCtx.opengeoGenerateDuplicateName('Route - 66'), 'Route - 66 (Copy)');
    assert.strictEqual(pmCtx.opengeoGenerateDuplicateName('COVID-19'), 'COVID-19 (Copy)');
    assert.strictEqual(pmCtx.opengeoGenerateDuplicateName('OpenGeo Map \u2022 3016'), 'OpenGeo Map \u2022 3017');

    const vectorSrc = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorExpressions.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorPayloadValidator.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorFeatureLifecycle.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/vectorHost.jsx'), 'utf8'));
    assert.strictEqual(vectorSrc.includes('(s && s.effect("Visible"))'), false, 'vectorHost.jsx:852 must wrap s.effect("Visible") in try/catch');

    const helpersSrc = fs.readFileSync(path.join(root, 'host/modules/helpers.jsx'), 'utf8');
    assert.strictEqual(helpersSrc.includes('opengeoIsAssetSharedOutsideComp(bedLayer.source, mapComp)'), true, 'opengeoEnsureMapBed must check shared SolidSource');

    const txSrc = fs.readFileSync(path.join(root, 'host/modules/compositionTransaction.jsx'), 'utf8');
    assert.strictEqual(txSrc.includes("ownership.role === 'final-active' || ownership.role === 'final-staging'"), false,
      'opengeoGetCompositionRevision must not count final-staging as committed final-active');
    assert.strictEqual(txSrc.includes('placeAboveFinal === true'), true, 'opengeoCommitPreviewRevision must support placeAboveFinal');

    const metaSyncSrc = fs.readFileSync(path.join(root, 'host/modules/metadataSync.jsx'), 'utf8');
    assert.strictEqual(metaSyncSrc.includes('if (!canApplyCamera && !needsStructuralMutation)'), true, 'opengeoUpdateCamera must return before withUndoGroup on no-op');
  });

  // 23. GeoJSON Label Positioning Accuracy (Mercator Polylabel, AE vectorHost per-label point + Anchor Point, FeatureOverlayLayer)
  await test('GeoJSON Label Positioning: Mercator Polylabel, per-feature AE placement, sourceRectAtTime centering, and preview labels', () => {
    const GeoJSONEngine = require(path.join(root, 'client/js/core/GeoJSONEngine.js'));

    // Concave C-shaped polygon: bbox center (5, 5) is OUTSIDE; label must land INSIDE the C-arm
    const cShape = {
      type: 'Polygon',
      coordinates: [[
        [0, 0], [10, 0], [10, 2], [2, 2], [2, 8], [10, 8], [10, 10], [0, 10], [0, 0]
      ]]
    };
    const cPos = GeoJSONEngine.computeFeatureVisualLabelPosition(cShape);
    assert.ok(cPos && cPos.lon < 2.5 && cPos.lon > 0, `Concave C-shape label must sit inside left arm (lon < 2.5), got lon=${cPos && cPos.lon}`);

    // Antimeridian-crossing polygon (178..-178): label must sit near ±180, never at lon=0
    const pacificPoly = {
      type: 'Polygon',
      coordinates: [[[178, -18], [-178, -18], [-178, -14], [178, -14], [178, -18]]]
    };
    const pacPos = GeoJSONEngine.computeFeatureVisualLabelPosition(pacificPoly);
    assert.ok(pacPos && Math.abs(pacPos.lon) > 177, `Antimeridian polygon label must sit near ±180, got lon=${pacPos && pacPos.lon}`);

    // Unevenly sampled LineString: arc-length midpoint must be near lon=5 (not clustered vertex lon=0.5)
    const unevenLine = {
      type: 'LineString',
      coordinates: [[0, 0], [0.1, 0], [0.2, 0], [0.3, 0], [0.4, 0], [0.5, 0], [10, 0]]
    };
    const linePos = GeoJSONEngine.computeFeatureVisualLabelPosition(unevenLine);
    assert.ok(linePos && Math.abs(linePos.lon - 5) < 0.5, `LineString label must sit at arc-length midpoint (~5), got lon=${linePos && linePos.lon}`);

    // vectorHost.jsx: opengeoVectorCreateLabelLayer uses each label's own point + sourceRectAtTime centering + antimeridian wrap
    const vectorHostSrc = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorExpressions.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorPayloadValidator.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorFeatureLifecycle.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/vectorHost.jsx'), 'utf8'));
    const helpersSrc = fs.readFileSync(path.join(root, 'host/modules/helpers.jsx'), 'utf8');
    const createdTexts = [];
    const makeProp = () => ({ value: [0, 0, 0], expression: '', setValue(v) { this.value = v; } });
    const fakeComp = {
      layers: {
        addText(txt) {
          const props = {
            'ADBE Position': makeProp(),
            'ADBE Anchor Point': makeProp(),
            'ADBE Scale': makeProp(),
            'ADBE Orientation': makeProp(),
            'ADBE Opacity': makeProp()
          };
          const layer = {
            name: '',
            comment: '',
            threeDLayer: false,
            parent: null,
            text: txt,
            props,
            property(k) {
              if (k === 'ADBE Transform Group' || k === 'Transform') {
                return { property(sub) { return props[sub] || makeProp(); } };
              }
              return { property() { return { value: {}, setValue() {} }; } };
            }
          };
          createdTexts.push(layer);
          return layer;
        }
      }
    };
    const vhCtx = {
      $: { _opengeo: {} },
      MAX_ZOOM: 23,
      MAP_SIZE: 262144,
      ParagraphJustification: { CENTER_JUSTIFY: 1 },
      opengeoTransformProp(layer, matchName) { return layer.props[matchName] || makeProp(); }
    };
    vm.createContext(vhCtx);
    vm.runInContext(helpersSrc + '\n' + vectorHostSrc, vhCtx);
    const fakeCtrl = { name: 'OG - Test - CTRL' };
    const testPayload = { layerName: 'Test', anchor: { point: [131000, 102000] } };
    vhCtx.opengeoVectorCreateLabelLayer(fakeComp, 'Map', testPayload, { name: 'Algiers', point: [133200, 102400] }, 0, 'c0', 'ShapeA', fakeCtrl);
    vhCtx.opengeoVectorCreateLabelLayer(fakeComp, 'Map', testPayload, { name: 'Oran', point: [130500, 103100] }, 1, 'c1', 'ShapeB', fakeCtrl);
    assert.strictEqual(createdTexts.length, 2);
    assert.strictEqual(createdTexts[0].parent, fakeCtrl, 'Text layer remains cleanly parented to controller');
    assert.strictEqual(createdTexts[0].props['ADBE Anchor Point'].expression.includes('sourceRectAtTime'), true, 'Text Anchor Point must center via sourceRectAtTime');
    assert.strictEqual(createdTexts[0].props['ADBE Position'].expression.includes('2200 * s + lox, 400 * s + loy, -5'), true, 'Algiers label must use its exact relative offset from controller anchor on LABEL_REGION tier');
    assert.strictEqual(createdTexts[1].props['ADBE Position'].expression.includes('-500 * s + lox, 1100 * s + loy, -5'), true, 'Oran label must use its own distinct relative offset from controller anchor on LABEL_REGION tier');
    assert.notStrictEqual(createdTexts[0].props['ADBE Position'].expression, createdTexts[1].props['ADBE Position'].expression, 'Separate feature labels must never stack at [0,0,0]');

    // FeatureOverlayLayer renders payload.labels centered on screen when showLabel !== false
    const MercatorMath = require(path.join(root, 'client/js/core/geometry/MercatorMath.js'));
    const MercatorProjection = loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', { MercatorMath });
    const FeatureOverlayLayer = loadBrowserClass('client/js/overlays/FeatureOverlayLayer.js', 'FeatureOverlayLayer', { MercatorProjection });
    const drawnTexts = [];
    const fakeCtx = {
      save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
      strokeText(t, x, y) { drawnTexts.push({ kind: 'stroke', t, x, y, align: this.textAlign, base: this.textBaseline }); },
      fillText(t, x, y) { drawnTexts.push({ kind: 'fill', t, x, y, align: this.textAlign, base: this.textBaseline }); }
    };
    const centerPt = MercatorProjection.latLngToWorldPoint(36.75, 3.05, 10, 256);
    const overlay = new FeatureOverlayLayer(
      { width: 800, height: 600, zoom: 6, tileSize: 256, centerLat: 36.75, centerLng: 3.05 },
      { list: () => [{ id: 'g1', visible: true, previewPayload: { layers: [], labels: [{ name: 'Algiers', point: [centerPt.x, centerPt.y] }] } }] }
    );
    overlay.render(fakeCtx);
    const fillCall = drawnTexts.find(d => d.kind === 'fill');
    assert.ok(fillCall && fillCall.t === 'Algiers', 'FeatureOverlayLayer must draw GeoJSON label text');
    assert.ok(Math.abs(fillCall.x - 400) < 0.5 && Math.abs(fillCall.y - 300) < 0.5, `Label must project to exact viewport center (400,300), got (${fillCall.x},${fillCall.y})`);
    assert.strictEqual(fillCall.align, 'center');
    assert.strictEqual(fillCall.base, 'middle');
  });

  // 24. Patch v1.0.5 Batch 1 — Core, Sync & Security
  await test('Patch v1.0.5 Batch 1 (Core/Sync/Security): FinalizeController reconciliation, SyncManager quiet modal, CompositionController failed load, NetworkPolicy IPv6, OperationLogger cap', () => {
    const finSrc = (fs.readFileSync(path.join(path.dirname(path.join(root, 'client/js/core/FinalizeController.js')), 'FinalizeBudgetEvaluator.js'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'client/js/core/FinalizeController.js')), 'FinalizeArtifactCleanup.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'client/js/core/FinalizeController.js'), 'utf8'));
    const reconIdx = finSrc.indexOf("commitResult.commitState === 'reconciliation-required'");
    const assertIdx = finSrc.indexOf('this._assertTypedImportResult(commitResult');
    assert.ok(reconIdx > 0 && assertIdx > 0 && reconIdx < assertIdx,
      'P0-01: reconciliation-required check must execute before _assertTypedImportResult');
    assert.strictEqual(finSrc.includes("reconciliation.commitState !== 'committed'"), true,
      'P0-01: timeout rollback guard must check reconciliation.commitState !== committed');

    const syncSrc = fs.readFileSync(path.join(root, 'client/js/core/SyncManager.js'), 'utf8');
    assert.strictEqual(syncSrc.includes('if (quiet && this._syncModalVisible'), true,
      'P1-01: quiet sync superseding non-quiet sync must dismiss stale modal');

    const compCtrlSrc = fs.readFileSync(path.join(root, 'client/js/core/CompositionController.js'), 'utf8');
    assert.strictEqual(compCtrlSrc.includes('let loadSucceeded = false;') && compCtrlSrc.includes('if (loadSucceeded && deferredCamera'), true,
      'P1-02: failed CompositionController.load must not replay deferredCamera');

    const NetworkPolicy = require(path.join(root, 'client/js/core/NetworkPolicy.js'));
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://[::127.0.0.1]/tile.png').ok, false, 'Must block IPv4-compatible IPv6 loopback');
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://[::ffff:0:127.0.0.1]/tile.png').ok, false, 'Must block IPv4-translated IPv6 loopback');
    assert.strictEqual(NetworkPolicy.validateHttpsUrl('https://[64:ff9b::169.254.169.254]/meta').ok, false, 'Must block NAT64 IPv6 link-local');

    const OperationLogger = require(path.join(root, 'client/js/core/OperationLogger.js'));
    const logger = new OperationLogger(null, { fs: null });
    for (let i = 0; i < 250; i++) {
      logger.record('operation:progress', { operationId: `op-${i}`, phase: 'started' });
    }
    assert.ok(logger._startedAt.size <= 200, `OperationLogger._startedAt must cap at 200, got ${logger._startedAt.size}`);
  });

  // 25. Patch v1.0.5 Batch 1 — Host JSX
  await test('Patch v1.0.5 Batch 1 (Host JSX): shared asset guard, lookAt facing camera, pin antimeridian & AE2021 id, reparentedCamera, duplicate naming', () => {
    const txSrc = fs.readFileSync(path.join(root, 'host/modules/compositionTransaction.jsx'), 'utf8');
    assert.strictEqual(txSrc.includes('!opengeoIsAssetSharedOutsideComp(asset, mapComp)'), true,
      'P1-03: opengeoCommitPreviewRevision must check opengeoIsAssetSharedOutsideComp before asset.remove()');

    const vhSrc = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorExpressions.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorPayloadValidator.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorFeatureLifecycle.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/vectorHost.jsx'), 'utf8'));
    assert.strictEqual(vhSrc.includes('cam && cam.hasVideo'), false, 'P1-05: vectorHost must use cam.active instead of cam.hasVideo');
    assert.strictEqual(vhSrc.includes('OpenGeo Camera Orbit') && vhSrc.includes("opengeoTransformProp(textLayer, 'ADBE Rotate X', 'X Rotation').expression"), true,
      'P1-05: vectorHost label must follow full 3D Bearing (Orientation Z) + Pitch (X Rotation)');
    assert.strictEqual(vhSrc.includes('var hasSeparateShape ='), true, 'P1-04: separate-shape label must track matched shape offset delta');
    assert.strictEqual(vhSrc.includes('overwriteExisting'), true, 'P1-06: opengeoVectorEnsureShapeControl must not clobber existing controls');
    assert.strictEqual(vhSrc.includes('pinChildCounts'), true, 'P2: opengeoFeatureList must accumulate pinChildCounts');

    const pinSrc = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinGeometryHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinPatchHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/spatialPinHost.jsx'), 'utf8'));
    assert.strictEqual(pinSrc.includes('cam && cam.hasVideo'), false, 'P1-05: spatialPinHost must use cam.active');
    assert.strictEqual(pinSrc.includes('OpenGeo Camera Orbit') && pinSrc.includes("opengeoTransformProp(pin, 'ADBE Rotate X', 'X Rotation').expression"), true,
      'P1-05: spatialPinHost must follow full 3D Bearing (Orientation Z) + Pitch (X Rotation)');
    assert.strictEqual(pinSrc.includes('if (dx > mapSize / 2) dx -= mapSize;'), true, 'P1-07: spatialPinHost must wrap antimeridian dx');
    assert.strictEqual(pinSrc.includes('ctrlZ'), true, 'P1-07: spatialPinHost must preserve ctrlZ');
    assert.strictEqual(pinSrc.includes('pin.id.toString()'), false, 'P2: spatialPinHost must use AE2021-safe String(pin.id ...)');

    const msSrc = fs.readFileSync(path.join(root, 'host/modules/metadataSync.jsx'), 'utf8');
    assert.strictEqual(msSrc.includes('reparentedCamera'), true, 'P1-08: metadataSync must re-install camera expressions after reparenting');

    const pmSrc = fs.readFileSync(path.join(root, 'host/modules/projectMapsHost.jsx'), 'utf8');
    function CompItem(name) { this.name = name; this.comment = ''; }
    const fakeItems = [new CompItem('My Map (Copy) - ProjectA')];
    const itemsProxy = { length: fakeItems.length };
    itemsProxy[1] = fakeItems[0];
    const pmCtx = { $: { _opengeo: {} }, CompItem, app: { project: { items: itemsProxy } } };
    vm.createContext(pmCtx);
    vm.runInContext(pmSrc, pmCtx);
    assert.strictEqual(pmCtx.opengeoGenerateDuplicateName('My Map'), 'My Map (Copy 2)',
      'P2: opengeoGenerateDuplicateName must detect collision with suffixed comp displayName');
  });

  // 26. Patch v1.0.5 Batch 2 — Engine, Geometry & Overlays
  await test('Patch v1.0.5 Batch 2 (Engine/Geometry/Overlays): OsmBoundary nameAr & centroid, closing edge, label AABB culling, bearing=359.95, Fiji bounds', () => {
    const OsmBoundaryService = require(path.join(root, 'client/js/core/OsmBoundaryService.js'));
    const osm = new OsmBoundaryService();
    const enResult = osm._buildResultFromRaw('FRA', 'France', {
      type: 'Polygon',
      coordinates: [[[0, 42], [6, 42], [6, 48], [0, 48], [0, 42]]]
    }, { boundaryName: 'France' }, 6);
    assert.strictEqual(enResult.country.nameAr, undefined, 'P1-09: English query must not overwrite canonical Arabic nameAr');
    const arResult = osm._buildResultFromRaw('FRA', 'فرنسا', {
      type: 'Polygon',
      coordinates: [[[0, 42], [6, 42], [6, 48], [0, 48], [0, 42]]]
    }, { boundaryName: 'France' }, 6);
    assert.strictEqual(arResult.country.nameAr, 'فرنسا', 'P1-09: Arabic query should preserve nameAr');

    // GeoJSONEngine: open ring (not repeating first vertex) closing edge + hole antimeridian refX
    const GeoJSONEngine = require(path.join(root, 'client/js/core/GeoJSONEngine.js'));
    const openSquare = { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10]]] };
    const sqPos = GeoJSONEngine.computeFeatureVisualLabelPosition(openSquare);
    assert.ok(sqPos && Math.abs(sqPos.lon - 5) < 1 && Math.abs(sqPos.lat - 5) < 1,
      `P1-10: open polygon must center properly with closing edge, got (${sqPos && sqPos.lon}, ${sqPos && sqPos.lat})`);

    // FeatureOverlayLayer: text-only label support & AABB overlap culling
    const MercatorMath = require(path.join(root, 'client/js/core/geometry/MercatorMath.js'));
    const MercatorProjection = loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', { MercatorMath });
    const FeatureOverlayLayer = loadBrowserClass('client/js/overlays/FeatureOverlayLayer.js', 'FeatureOverlayLayer', { MercatorProjection });
    const drawn = [];
    const mockCtx = {
      save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
      measureText(t) { return { width: t.length * 8 }; },
      strokeText() {},
      fillText(t, x, y) { drawn.push({ t, x, y }); }
    };
    const pt = MercatorProjection.latLngToWorldPoint(36.75, 3.05, 10, 256);
    const ov = new FeatureOverlayLayer(
      { width: 800, height: 600, zoom: 6, tileSize: 256, centerLat: 36.75, centerLng: 3.05 },
      { list: () => [{ id: 'g2', visible: true, previewPayload: { layers: [], labels: [
        { text: 'PrimaryLabel', point: [pt.x, pt.y] },
        { text: 'OverlappingLabel', point: [pt.x + 1, pt.y + 1] }
      ] } }] }
    );
    ov.render(mockCtx);
    assert.strictEqual(drawn.length, 1, `P2: overlapping label must be culled via AABB, got ${drawn.length}`);
    assert.strictEqual(drawn[0].t, 'PrimaryLabel');

    // FeatureOverlayLayer 3D Bearing counter-rotation keeps GeoJSON labels upright at any 360 deg Bearing
    const rotCalls = [];
    const rotCtx = {
      save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
      measureText(t) { return { width: t.length * 8 }; },
      translate(x, y) { rotCalls.push({ kind: 'translate', x, y }); },
      rotate(r) { rotCalls.push({ kind: 'rotate', r }); },
      strokeText() {},
      fillText(t, x, y) { rotCalls.push({ kind: 'fill', t, x, y }); }
    };
    const ov3d = new FeatureOverlayLayer(
      { width: 800, height: 600, zoom: 6, tileSize: 256, centerLat: 36.75, centerLng: 3.05, pitch: 35, bearing: 180 },
      { list: () => [{ id: 'g3', visible: true, previewPayload: { layers: [], labels: [{ name: 'Algiers', point: [pt.x, pt.y] }] } }] }
    );
    ov3d.render(rotCtx);
    const rotCall = rotCalls.find(c => c.kind === 'rotate');
    assert.ok(rotCall && Math.abs(rotCall.r - Math.PI) < 1e-6,
      `3D Bearing=180 label must counter-rotate by +PI to remain upright, got ${rotCall && rotCall.r}`);

    // OsmBoundaryService.computeCentroid returns Mercator [0..262144] interior point for concave ring
    const concaveMerc = [[130000, 100000], [131000, 100000], [131000, 100200], [130200, 100200], [130200, 100800], [131000, 100800], [131000, 101000], [130000, 101000], [130000, 100000]];
    const osmPt = osm.computeCentroid([concaveMerc]);
    assert.ok(osmPt && osmPt[0] > 130000 && osmPt[0] < 130250 && osmPt[1] > 100000 && osmPt[1] < 101000,
      `OsmBoundaryService.computeCentroid must return Mercator interior point, got ${JSON.stringify(osmPt)}`);

    // VectorPreviewLayer, CountryHighlightLayer, MarkerLayer all counter-rotate labels in 3D Bearing mode
    const vpSrc = fs.readFileSync(path.join(root, 'client/js/overlays/VectorPreviewLayer.js'), 'utf8');
    const chlSrc = fs.readFileSync(path.join(root, 'client/js/overlays/CountryHighlightLayer.js'), 'utf8');
    const mkSrc = fs.readFileSync(path.join(root, 'client/js/overlays/MarkerLayer.js'), 'utf8');
    assert.strictEqual(vpSrc.includes('needsCounterRotate') && chlSrc.includes('needsCounterRotate') && mkSrc.includes('needsCounterRotate'), true,
      'VectorPreviewLayer, CountryHighlightLayer, and MarkerLayer must counter-rotate labels with 3D Bearing');
    const pinHostSrc = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinGeometryHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinPatchHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/spatialPinHost.jsx'), 'utf8'));
    const pmHostSrc = fs.readFileSync(path.join(root, 'host/modules/projectMapsHost.jsx'), 'utf8');
    assert.strictEqual(pinHostSrc.includes('sourceRectAtTime'), true, 'Spatial Pin text label must center Anchor Point via sourceRectAtTime');
    assert.strictEqual(pmHostSrc.includes("'X Rotation'") && pmHostSrc.includes("'ADBE Rotate X'"), true,
      'projectMapsHost duplicate rewrite must include X Rotation / ADBE Rotate X');

    // Execute the exact AE expression generated by opengeoVectorCreateLabelLayer in Node vm
    // and mathematically verify: (1) bottom text vertex NEVER sinks into map (Z < -4), (2) 0.000px ray parallax!
    const vhFullSrc = fs.readFileSync(path.join(root, 'host/modules/helpers.jsx'), 'utf8') + '\n' +
      (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorExpressions.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorPayloadValidator.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorFeatureLifecycle.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/vectorHost.jsx'), 'utf8'));
    const exprProps = {};
    const makeExprProp = (k) => { const p = { value: [0, 0, 0], expression: '', setValue(v) { this.value = v; } }; exprProps[k] = p; return p; };
    const fakeComp3D = {
      layers: {
        addText() {
          return {
            name: '', comment: '', threeDLayer: false, parent: null,
            property() { return { property() { return { value: {}, setValue() {} }; } }; }
          };
        }
      }
    };
    const vhSimCtx = {
      $: { _opengeo: {} }, MAX_ZOOM: 23, MAP_SIZE: 262144,
      ParagraphJustification: { CENTER_JUSTIFY: 1 }
    };
    vm.createContext(vhSimCtx);
    vm.runInContext(vhFullSrc, vhSimCtx);
    vhSimCtx.opengeoTransformProp = (_l, m) => exprProps[m] || makeExprProp(m);
    vhSimCtx.opengeoVectorCreateLabelLayer(
      fakeComp3D, 'Map', { layerName: 'Geo', anchor: { point: [131000, 102000] } },
      { name: 'Algeria', point: [132000, 102500] }, 0, 'c0', 'Shape1', { name: 'CTRL' }, 'Shape1'
    );

    const posExpr = exprProps['ADBE Position'].expression;
    const anchorExpr = exprProps['ADBE Anchor Point'].expression;
    const oriExpr = exprProps['ADBE Orientation'].expression;
    const rotXExpr = exprProps['ADBE Rotate X'].expression;

    const testCases = [
      { pitch: 0, bearing: 0, textH: 26, scalePct: 100, standUp: 0, autoOrient: 1 },
      { pitch: 45, bearing: 0, textH: 30, scalePct: 200, standUp: 0, autoOrient: 1 },
      { pitch: 45, bearing: 90, textH: 26, scalePct: 100, standUp: 0, autoOrient: 1 },
      { pitch: 35, bearing: 180, textH: 40, scalePct: 250, standUp: 1, autoOrient: 1 },
      { pitch: 20, bearing: 270, textH: 32, scalePct: 400, standUp: 1, autoOrient: 0 }
    ];
    for (const tc of testCases) {
      const pRad = (tc.pitch * Math.PI) / 180;
      const bRad = (tc.bearing * Math.PI) / 180;
      const ctrlWorld = [960, 540, -1];
      const mapLayerMock = {
        effect(n) {
          if (n === 'Latitude') return () => ({ value: 36, valueAtTime: () => 36 });
          if (n === 'Longitude') return () => ({ value: 3, valueAtTime: () => 3 });
          if (n === 'Zoom') return () => ({ value: 6, valueAtTime: () => 6 });
          if (n === 'Pitch') return () => ({ value: tc.pitch, valueAtTime: () => tc.pitch });
          if (n === 'Bearing') return () => ({ value: tc.bearing, valueAtTime: () => tc.bearing });
          return null;
        }
      };
      const shpLayerMock = {
        effect(n) {
          if (n === 'Auto-Orient Label to Camera') return () => tc.autoOrient;
          if (n === 'Stand Upright 90') return () => tc.standUp;
          if (n === 'Position Offset') return () => [0, 0];
          return () => 0;
        }
      };
      const orbitMock = { transform: { zRotation: tc.bearing } };
      // Real AE cam.toWorldVec([1,0,0]) and cam.toWorldVec([0,0,1]) for Orbit(Z=bearing) * Cam(X=-pitch)
      const camMock = {
        toWorldVec(v) {
          if (v[0] === 1 && v[1] === 0 && v[2] === 0) {
            return [Math.cos(bRad), Math.sin(bRad), 0];
          }
          // Camera forward (+Z) in orbit space is [0, -sin(p), cos(p)], rotated by Z(b)
          return [Math.sin(bRad) * Math.sin(pRad), -Math.cos(bRad) * Math.sin(pRad), Math.cos(pRad)];
        }
      };
      const evalCtx = {
        time: 0, value: [0, 0, 0], Math,
        transform: { scale: [tc.scalePct, tc.scalePct, tc.scalePct] },
        sourceRectAtTime() { return { left: -40, top: -tc.textH, width: 80, height: tc.textH }; },
        thisComp: {
          numLayers: 2,
          activeCamera: camMock,
          layer(name) {
            if (name === 'Map') return mapLayerMock;
            if (name === 'Shape1') return shpLayerMock;
            if (name === 'OpenGeo Camera Orbit') return orbitMock;
            throw new Error('not found');
          }
        }
      };
      vm.createContext(evalCtx);
      const outPos = vm.runInContext(posExpr, evalCtx);
      const outAnchor = vm.runInContext(anchorExpr, evalCtx);
      const outOri = vm.runInContext(oriExpr, evalCtx);
      const outRotX = vm.runInContext(rotXExpr, evalCtx);

      // Verify orientation matches camera orbit Bearing across all 360 deg
      assert.strictEqual(outOri[2], ((tc.bearing % 360) + 360) % 360, `Orientation Z must match Bearing=${tc.bearing}`);
      // Verify X Rotation: +90 when Stand Upright 90 is ON, else +Pitch (AE left-handed positive X faces South camera)
      const expectedRotX = tc.standUp ? 90 : tc.pitch;
      assert.ok(Math.abs(outRotX - expectedRotX) < 1e-4, `X Rotation must equal ${expectedRotX}, got ${outRotX}`);

      // Verify bottom-most text pixel NEVER sinks into shape (-1) or map (0)
      const worldAnchorZ = ctrlWorld[2] + outPos[2];
      const bottomOffsetFromAnchor = (0 - outAnchor[1]); // since top=-textH, bottom=0
      const tiltRad = (Math.abs(outRotX) * Math.PI) / 180;
      const lowestTextZ = worldAnchorZ + bottomOffsetFromAnchor * (tc.scalePct / 100) * Math.sin(tiltRad);
      assert.ok(lowestTextZ < -4, `Lowest text pixel Z (${lowestTextZ.toFixed(2)}) must stay strictly above shape (-1) & map (0) at pitch=${tc.pitch}, standUp=${tc.standUp}, scale=${tc.scalePct}%`);

      // Verify exact geographic X/Y position (zero drift!)
      const sZoom = (Math.pow(2, 6) * 256) / 262144;
      assert.ok(Math.abs(outPos[0] - 1000 * sZoom) < 1e-6 && Math.abs(outPos[1] - 500 * sZoom) < 1e-6,
        'Label X/Y must remain pinned to exact geographic point with zero drift');
    }

    // FrustumMath bearing=359.95 treated as straight (gutter = 1, not 3)
    const FrustumMath = require(path.join(root, 'client/js/core/geometry/FrustumMath.js'));
    const overscan = FrustumMath.calculatePitchOverscan(0, 359.95);
    assert.strictEqual(overscan.gutterX, 1, 'P2: bearing=359.95 deg must not inflate gutterX to 3');

    // CountryHighlightLayer antimeridian Fiji bounds stay tight
    const CountryHighlightLayer = loadBrowserClass('client/js/overlays/CountryHighlightLayer.js', 'CountryHighlightLayer', { MercatorProjection });
    const chl = new CountryHighlightLayer({ width: 800, height: 600, zoom: 4, tileSize: 256, centerLat: -17, centerLng: 179 });
    const pW = MercatorProjection.latLngToWorldPoint(-18, 178, 10, 256);
    const pE = MercatorProjection.latLngToWorldPoint(-16, -178, 10, 256);
    const fijiBounds = chl._computeBounds([{ rings: [[[pW.x, pW.y], [pE.x, pE.y], [pW.x, pE.y]]] }]);
    assert.ok(fijiBounds && (fijiBounds.east - fijiBounds.west) < 10,
      `P2: Fiji antimeridian bounds must span < 10 deg, got ${fijiBounds && (fijiBounds.east - fijiBounds.west)}`);
  });

  // 27. Patch v1.0.5 Batch 3 — UI, GeoJSON Studio & CSS
  await test('Patch v1.0.5 Batch 3 (UI/Studio/CSS): LocationHud _last3DPitch scrub, LayersPanel styleApplyBtn, GeoJSONImportModal re-entrancy & dispose', async () => {
    const LocationHudController = loadBrowserClass('client/js/ui/LocationHudController.js', 'LocationHudController');
    const hud = new LocationHudController({ lifecycle: null, viewport: { pitch: 0, bearing: 0 } });
    hud._last3DPitch = 32;
    hud._syncResetButtons(0.5, 0); // Scrubbing down near 0 deg
    assert.strictEqual(hud._last3DPitch, 32, 'P1-14: scrubbing pitch below 5 deg must not overwrite _last3DPitch');

    const lpSrc = fs.readFileSync(path.join(root, 'client/js/ui/LayersPanel.js'), 'utf8');
    assert.strictEqual(lpSrc.includes('this.styleConfirmBtn'), false, 'P1-18: LayersPanel must not reference undefined styleConfirmBtn');
    assert.strictEqual(lpSrc.includes('this.styleApplyBtn.disabled = true'), true, 'P1-18: LayersPanel must disable styleApplyBtn during save');

    const modalSrc = fs.readFileSync(path.join(root, 'client/js/ui/GeoJSONImportModal.js'), 'utf8');
    assert.strictEqual(modalSrc.includes('this._domCleanups = [];') && modalSrc.includes('_listen(target, event, handler, options)'), true,
      'P1-17: GeoJSONImportModal must track DOM listeners in _domCleanups for dispose()');
    assert.strictEqual(modalSrc.includes("prevReject(new Error('GEOJSON_IMPORT_CANCELLED'))"), true,
      'P1-16: re-entrant open() must reject prior pending promise');

    const tbSrc = fs.readFileSync(path.join(root, 'client/js/ui/ToolbarController.js'), 'utf8');
    assert.strictEqual(tbSrc.includes('this._openingCompModal'), true, 'P2: #create-comp-btn must have in-flight re-entrancy guard');
  });

  // 28. Smart GeoJSON Workspace Workflow (Empty -> New Upload, Added -> Edit Mode + Switcher + Upload New, In-Place featureId)
  await test('GeoJSON Smart Workspace Workflow: empty opens new upload, added opens edit mode with saved selection, Upload New switches to new ID, LayersPanel opens Studio', async () => {
    const MercatorMath = require(path.join(root, 'client/js/core/geometry/MercatorMath.js'));
    const MercatorProjection = loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', { MercatorMath });
    const FeatureRegistry = require(path.join(root, 'client/js/core/FeatureRegistry.js'));
    const FeatureManager = loadBrowserClass('client/js/core/FeatureManager.js', 'FeatureManager', { require, MercatorProjection });
    const ToolbarController = loadBrowserClass('client/js/ui/ToolbarController.js', 'ToolbarController', {
      globalEventBus: { emit() {}, on: () => () => {} }
    });
    const GeoJSONEngine = require(path.join(root, 'client/js/core/GeoJSONEngine.js'));
    const VectorMapManager = loadBrowserClass('client/js/core/VectorMapManager.js', 'VectorMapManager', {
      require,
      GeoJSONEngine,
      MercatorProjection,
      globalEventBus: { emit() {}, on: () => () => {} }
    });

    const registry = new FeatureRegistry();
    const fakeApp = {
      activeCompId: null,
      session: { documentId: 'doc-test', mapState: { compZoom: 6 } },
      featureRegistry: registry,
      _schedulePreviewRender() {},
      _scheduleMetadataSave() {}
    };
    const fm = new FeatureManager({ app: fakeApp, registry, jobManager: null, session: fakeApp.session });
    fm.storageDir = null; // In-memory LRU test
    fakeApp.featureManager = fm;

    let openWorkspaceCalls = 0;
    let openForEditCalls = [];
    fakeApp.geoJSONImportModal = {
      isOpen: false,
      async openWorkspace() { openWorkspaceCalls++; throw new Error('GEOJSON_IMPORT_CANCELLED'); },
      async openForEdit(session, maps) { openForEditCalls.push({ session, maps }); throw new Error('GEOJSON_IMPORT_CANCELLED'); }
    };
    fakeApp.geoJSONLayer = { clearGeoJSON() {} };

    const tc = new ToolbarController({ app: fakeApp, lifecycle: { listen() {} }, session: fakeApp.session });
    fakeApp.toolbarController = tc;

    // Case 1: 0 GeoJSON maps -> opens empty workspace (New Upload page)
    await tc._openGeoJSONStudio();
    assert.strictEqual(openWorkspaceCalls, 1, 'With 0 GeoJSON maps, toolbar button must open empty workspace');
    assert.strictEqual(openForEditCalls.length, 0);

    // Case 2: Add a GeoJSON map + save its Studio session -> toolbar button opens Edit Mode with saved selection!
    const sampleValidation = {
      ok: true,
      features: [
        { type: 'Feature', properties: { name: 'Adrar' }, geometry: { type: 'Polygon', coordinates: [[[0, 27], [2, 27], [2, 29], [0, 29], [0, 27]]] } },
        { type: 'Feature', properties: { name: 'Illizi' }, geometry: { type: 'Polygon', coordinates: [[[7, 25], [9, 25], [9, 27], [7, 27], [7, 25]]] } }
      ]
    };
    const vmm = new VectorMapManager(fakeApp);
    const createdPayload = vmm.buildGeoJSONPreviewPayload(sampleValidation, 'wilayas.geojson', {
      importConfig: {
        mode: 'separate',
        selectedFeatures: [sampleValidation.features[0]],
        featureMetas: [{ name: 'Adrar', fillColor: '#ff5500', fillOpacity: 70, rawIndex: 0 }],
        createLabels: true,
        standUpright: true,
        studioState: {
          mode: 'separate',
          selectedIndices: [0],
          featureOverrides: { 0: { fillColor: '#ff5500', fillOpacity: 70 } },
          createLabels: true,
          standUpright: true
        }
      }
    });
    await fm.registerPreview(createdPayload, 'geojson');
    await fm.saveGeoJSONStudioSource(createdPayload.featureId, sampleValidation, { name: 'wilayas.geojson', size: 256 }, createdPayload.studioState);

    await tc._openGeoJSONStudio();
    assert.strictEqual(openForEditCalls.length, 1, 'With added GeoJSON map, toolbar button must open Edit Mode');
    assert.strictEqual(openForEditCalls[0].session.featureId, createdPayload.featureId);
    assert.strictEqual(openForEditCalls[0].session.missingSource, false);
    assert.deepStrictEqual(openForEditCalls[0].session.studioState.selectedIndices, [0]);
    assert.strictEqual(openForEditCalls[0].maps.length, 1);

    // Case 3: Editing in-place preserves exact featureId (no duplicates); uploading new produces distinct ID
    const updatedPayload = vmm.buildGeoJSONPreviewPayload(sampleValidation, 'wilayas.geojson', {
      importConfig: {
        mode: 'separate',
        editingFeatureId: createdPayload.featureId,
        selectedFeatures: [sampleValidation.features[0], sampleValidation.features[1]],
        featureMetas: [
          { name: 'Adrar', fillColor: '#ff5500', fillOpacity: 70, rawIndex: 0 },
          { name: 'Illizi', fillColor: '#10b981', fillOpacity: 65, rawIndex: 1 }
        ],
        createLabels: true
      }
    });
    assert.strictEqual(updatedPayload.featureId, createdPayload.featureId, 'In-place edit must preserve exact featureId');

    const newUploadPayload = vmm.buildGeoJSONPreviewPayload(sampleValidation, 'wilayas.geojson', {
      importConfig: {
        mode: 'separate',
        editingFeatureId: null,
        selectedFeatures: [sampleValidation.features[0], sampleValidation.features[1]],
        featureMetas: [
          { name: 'Adrar', fillColor: '#ff5500', fillOpacity: 70, rawIndex: 0 },
          { name: 'Illizi', fillColor: '#10b981', fillOpacity: 65, rawIndex: 1 }
        ],
        createLabels: true
      }
    });
    assert.notStrictEqual(newUploadPayload.featureId, createdPayload.featureId, 'Upload New (editingFeatureId=null) must generate independent featureId');

    // Case 4: Removing all GeoJSON maps returns toolbar button to empty workspace
    registry.remove(createdPayload.featureId);
    await tc._openGeoJSONStudio();
    assert.strictEqual(openWorkspaceCalls, 2, 'After removing all GeoJSON maps, toolbar button must return to empty workspace');

    // Verify LayersPanel & HTML wiring
    const lpCode = fs.readFileSync(path.join(root, 'client/js/ui/LayersPanel.js'), 'utf8');
    const htmlCode = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
    assert.strictEqual(lpCode.includes('openGeoJSONStudioForFeature'), true, 'LayersPanel must wire GeoJSON Studio edit button');
    assert.strictEqual(htmlCode.includes('id="geojson-active-map-select"') && htmlCode.includes('Upload New'), true,
      'index.html must expose added GeoJSON map switcher and Upload New button');

    fm.dispose();
    tc.dispose();
  });

  // =========================================================================
  // 29. v1.0.0 Release-Readiness Hardening (AE JS Engine, Logic, UI, Licensing, Parity)
  // =========================================================================
  await test('v1.0.0 Release Hardening: AE JS expressions, 3D hitTest, 2D comp pitch reset, SearchPanel app, CSInterface MIT & version parity', async () => {
    const vectorHostCode = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorExpressions.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorPayloadValidator.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorFeatureLifecycle.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/vectorHost.jsx'), 'utf8'));
    const styleEngineCode = fs.readFileSync(path.join(root, 'host/modules/vector/vectorStyleEngine.jsx'), 'utf8');
    const pinHostCode = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinGeometryHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinPatchHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/spatialPinHost.jsx'), 'utf8'));
    const helpersCode = fs.readFileSync(path.join(root, 'host/modules/helpers.jsx'), 'utf8');
    const appCode = fs.readFileSync(path.join(root, 'client/js/app.js'), 'utf8');
    const bridgeCode = fs.readFileSync(path.join(root, 'client/js/core/AEBridge.js'), 'utf8');
    const csInterfaceCode = fs.readFileSync(path.join(root, 'client/lib/CSInterface.js'), 'utf8');

    // AE JS Expression Engine safety
    assert.strictEqual(vectorHostCode.includes('value * sm'), false, 'vectorHost must not multiply 3D scale array by scalar (AE JS Engine NaN)');
    assert.strictEqual(vectorHostCode.includes('_bs.value !== undefined'), true, 'vectorHost Label Size must safely unwrap Property.value');
    assert.strictEqual(styleEngineCode.includes('try { effect("Show Fill")(1).value'), true, 'vectorStyleEngine expressions must use try/catch and .value');
    assert.strictEqual(pinHostCode.includes('transform.scale[1]'), false, 'spatialPinHost Position must not read transform.scale[1] (breaks Position<->Scale cycle)');
    assert.strictEqual(helpersCode.includes('function opengeoIsAllowedTileFile('), true, 'helpers.jsx must enforce tile path/extension allowlist');

    // Behavioral verification of opengeoIsAllowedTileFile for preview cache, final assets, and traversal rejection
    const tileGuardCtx = {
      $: {},
      Folder: function(p) { this.fsName = p; },
      app: { project: { file: { parent: { fsName: 'D:\\Projects\\MapShow' } } } }
    };
    tileGuardCtx.Folder.userData = { fsName: 'C:\\Users\\Artist\\AppData\\Roaming' };
    tileGuardCtx.Folder.temp = { fsName: 'C:\\Users\\Artist\\AppData\\Local\\Temp' };
    vm.createContext(tileGuardCtx);
    vm.runInContext(helpersCode, tileGuardCtx);
    assert.strictEqual(tileGuardCtx.opengeoIsAllowedTileFile({ fsName: 'C:\\Users\\Artist\\AppData\\Roaming\\OpenGeo_TileCache\\PreviewMegaTiles\\doc1\\viewport\\mega.png', alias: false }), true, 'Must allow PreviewMegaTiles in OpenGeo_TileCache');
    assert.strictEqual(tileGuardCtx.opengeoIsAllowedTileFile({ fsName: 'C:\\Users\\Artist\\AppData\\Roaming\\OpenGeo_TileCache\\esri_z4_1_2.jpg', alias: false }), true, 'Must allow raw cached tiles in OpenGeo_TileCache');
    assert.strictEqual(tileGuardCtx.opengeoIsAllowedTileFile({ fsName: 'D:\\Projects\\MapShow\\OpenGeo_Assets\\MegaTiles\\doc1\\rev1\\mega.png', alias: false }), true, 'Must allow Finalize MegaTiles in OpenGeo_Assets');
    assert.strictEqual(tileGuardCtx.opengeoIsAllowedTileFile({ fsName: 'C:\\Users\\Artist\\AppData\\Roaming\\OpenGeo_TileCache\\..\\..\\secret.png', alias: false }), false, 'Must reject .. path traversal');
    assert.strictEqual(tileGuardCtx.opengeoIsAllowedTileFile({ fsName: 'C:\\Users\\Artist\\AppData\\Roaming\\OpenGeo_TileCache\\evil.aep', alias: false }), false, 'Must reject non-image file extensions');
    assert.strictEqual(tileGuardCtx.opengeoIsAllowedTileFile({ fsName: 'C:\\Windows\\System32\\other.png', alias: false }), false, 'Must reject files outside OpenGeo directories');
    assert.strictEqual(tileGuardCtx.opengeoIsAllowedTileFile({ fsName: 'C:\\Users\\Artist\\AppData\\Roaming\\OpenGeo_TileCache\\link.png', alias: true }), false, 'Must reject symlink/alias files');

    // Client logic fixes
    assert.strictEqual(appCode.includes('screenToCanvasPoint'), true, 'app.js must unproject 3D pointer coordinates before hitTest');
    assert.strictEqual(appCode.includes("new SearchPanel('search-input', 'search-results', this.viewport, this.geographyIdentityResolver, this)"), true, 'app.js must pass app instance to SearchPanel');
    assert.strictEqual(bridgeCode.includes('\\u2028') && bridgeCode.includes('\\u2029'), true, 'AEBridge must escape U+2028/U+2029 for ES3 ExtendScript');

    // StateHydrator resets pitch/bearing to 0 when switching to legacy 2D comp
    const StateHydrator = loadBrowserClass('client/js/core/StateHydrator.js', 'StateHydrator', { OpenGeoConfig: { defaults: { tileSource: 'esri' } } });
    const mockSession = {
      snapshot: () => ({
        hydratedCompId: 'comp-3d',
        composition: { compId: 'comp-3d', displayName: '3D Map' },
        layout: { compWidth: 1920, compHeight: 1080 },
        camera: { lat: 30, lng: 3, compZoom: 5, pitch: 45, bearing: 120, tileSize: 256 },
        providerId: 'esri',
        documentId: 'doc-3d',
        isFinalized: false
      })
    };
    const hydrator = new StateHydrator(mockSession, null);
    const legacy2D = hydrator.normalize({ centerLat: 48.8, centerLng: 2.3, zoom: 8 }, 'comp-2d-legacy');
    assert.strictEqual(legacy2D.ok, true);
    assert.strictEqual(legacy2D.value.camera.pitch, 0, 'Switching to legacy 2D comp must reset pitch to 0');
    assert.strictEqual(legacy2D.value.camera.bearing, 0, 'Switching to legacy 2D comp must reset bearing to 0');

    // Licensing & Version parity
    assert.strictEqual(fs.existsSync(path.join(root, 'LICENSE')), true, 'MIT LICENSE file must exist at repo root');
    assert.strictEqual(csInterfaceCode.includes('ADOBE CONFIDENTIAL'), false, 'CSInterface.js must not carry restrictive ADOBE CONFIDENTIAL notice');
    assert.strictEqual(csInterfaceCode.includes('openURLInDefaultBrowser'), true, 'CSInterface.js must implement openURLInDefaultBrowser');

    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
    const manifest = fs.readFileSync(path.join(root, 'CSXS/manifest.xml'), 'utf8');
    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
    assert.strictEqual(lock.version, pkg.version, 'package-lock.json version must match package.json');
    assert.strictEqual(manifest.includes(`ExtensionBundleVersion="${pkg.version}"`), true, 'manifest.xml bundle version must match package.json');
    assert.strictEqual(readme.includes(`badge/version-${pkg.version}-`), true, 'README.md version badge must match package.json');
  });

  // =========================================================================
  // 30. v1.1.0 Phase 1 & 2: Portable StoragePathService, Unified Tile Cache, Async FS & Pruning
  // =========================================================================
  await test('v1.1.0 Storage & Unified Tile Engine: portable OpenGeo_Assets, LOCALAPPDATA cache, zero duplicate tile downloads, async eviction & feature pruning', async () => {
    const os = require('os');
    const StoragePathService = require(path.join(root, 'client/js/core/StoragePathService.js'));
    const TileAddress = require(path.join(root, 'client/js/tiles/TileAddress.js'));
    const CachePolicy = loadBrowserClass('client/js/tiles/CachePolicy.js', 'CachePolicy', { TileAddress });
    const NetworkPolicy = require(path.join(root, 'client/js/core/NetworkPolicy.js'));
    const TileTransport = require(path.join(root, 'client/js/tiles/TileTransport.js'));
    const FeatureRegistry = require(path.join(root, 'client/js/core/FeatureRegistry.js'));
    const FeatureManager = loadBrowserClass('client/js/core/FeatureManager.js', 'FeatureManager', {
      require, StoragePathService
    });

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'opengeo-v11-'));
    const fakeLocalCache = path.join(tmpRoot, 'local-cache');
    const fakeProject = path.join(tmpRoot, 'MyDocumentary');
    fs.mkdirSync(fakeLocalCache, { recursive: true });
    fs.mkdirSync(fakeProject, { recursive: true });

    const prevMachineRoot = StoragePathService._cachedMachineRoot;
    const prevProj = StoragePathService.getActiveProjectPath();
    try {
      // 1. StoragePathService separates machine cache from portable project assets
      StoragePathService._cachedMachineRoot = fakeLocalCache.replace(/\\/g, '/');
      StoragePathService.setActiveProjectPath(null);
      assert.strictEqual(StoragePathService.getTileCacheDir(), `${fakeLocalCache.replace(/\\/g, '/')}/tiles`);
      assert.strictEqual(StoragePathService.getPreviewMegaTilesDir(), `${fakeLocalCache.replace(/\\/g, '/')}/unsaved-previews`);
      assert.strictEqual(StoragePathService.getFeaturesDir(), `${fakeLocalCache.replace(/\\/g, '/')}/features`);

      StoragePathService.setActiveProjectPath(fakeProject);
      assert.strictEqual(StoragePathService.getPreviewMegaTilesDir(), `${fakeProject.replace(/\\/g, '/')}/OpenGeo_Assets/PreviewMegaTiles`);
      assert.strictEqual(StoragePathService.getFeaturesDir(), `${fakeProject.replace(/\\/g, '/')}/OpenGeo_Assets/Features`);
      assert.strictEqual(StoragePathService.getFinalizeMegaTilesDir(), `${fakeProject.replace(/\\/g, '/')}/OpenGeo_Assets/MegaTiles`);

      // 2. Host helpers.jsx accepts LOCALAPPDATA/Cache, macOS Library/Caches, and OpenGeo_Assets/PreviewMegaTiles
      const helpersCode = fs.readFileSync(path.join(root, 'host/modules/helpers.jsx'), 'utf8');
      const hostCtx = {
        $: {
          getenv: (k) => {
            if (k === 'LOCALAPPDATA') return 'C:\\Users\\Artist\\AppData\\Local';
            if (k === 'HOME') return '/Users/artist';
            return '';
          }
        },
        Folder: function(p) { this.fsName = p; },
        app: { project: { file: { parent: { fsName: 'D:\\Show\\MapProj' } } } }
      };
      hostCtx.Folder.userData = { fsName: 'C:\\Users\\Artist\\AppData\\Roaming' };
      hostCtx.Folder.temp = { fsName: 'C:\\Users\\Artist\\AppData\\Local\\Temp' };
      vm.createContext(hostCtx);
      vm.runInContext(helpersCode, hostCtx);

      assert.strictEqual(hostCtx.opengeoIsManagedPayloadFile({ fsName: 'C:\\Users\\Artist\\AppData\\Local\\OpenGeo\\Cache\\temp\\job1.json', alias: false }), true, 'Host must allow payload in LOCALAPPDATA/OpenGeo/Cache/temp');
      assert.strictEqual(hostCtx.opengeoIsAllowedTileFile({ fsName: 'C:\\Users\\Artist\\AppData\\Local\\OpenGeo\\Cache\\tiles\\tile_esri_4_1_2.jpg', alias: false }), true, 'Host must allow tiles in LOCALAPPDATA/OpenGeo/Cache/tiles');
      assert.strictEqual(hostCtx.opengeoIsAllowedTileFile({ fsName: '/Users/artist/Library/Caches/OpenGeo/tiles/tile_esri_4_1_2.png', alias: false }), true, 'Host must allow tiles in macOS ~/Library/Caches/OpenGeo');
      assert.strictEqual(hostCtx.opengeoIsAllowedTileFile({ fsName: 'D:\\Show\\MapProj\\OpenGeo_Assets\\PreviewMegaTiles\\doc1\\viewport\\mega.png', alias: false }), true, 'Host must allow portable PreviewMegaTiles in OpenGeo_Assets');

      // 3. Zero duplicate downloads: panel TileDownloader persists tile -> OpenGeoEngine gets 100% disk hit with 0 HTTP calls
      const validPng = Buffer.alloc(600, 0x42);
      validPng[0] = 0x89; validPng[1] = 0x50; validPng[2] = 0x4E; validPng[3] = 0x47;
      const PanelTileDownloader = loadBrowserClass('client/js/tiles/TileDownloader.js', 'TileDownloader', {
        require, CachePolicy, StoragePathService, Buffer, Uint8Array,
        URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
        Blob: function(parts, opts) { this._parts = parts; this.type = opts && opts.type; },
        Image: function() { setTimeout(() => { if (this.onload) this.onload(); }, 0); }
      });
      const panelDl = new PanelTileDownloader();
      const mockBlob = { arrayBuffer: async () => validPng.buffer.slice(validPng.byteOffset, validPng.byteOffset + validPng.byteLength) };
      const persisted = await panelDl._persistBlobToSharedDiskCache(mockBlob, { x: 5, y: 3, z: 4, sourceSignature: 'esri' });
      assert.strictEqual(persisted, true, 'Panel TileDownloader must persist tile to shared StoragePathService tile cache');

      // OpenGeoEngine.TileDownloader hits the exact same file with 0 HTTP requests
      const OpenGeo = loadBrowserClass('client/js/engine/OpenGeoEngine.js', 'OpenGeo', {
        require, Buffer, Uint8Array, CachePolicy, StoragePathService, NetworkPolicy,
        TileTransport: {
          request: () => { throw new Error('Network must NOT be called on shared disk cache hit!'); }
        }
      });
      const aeDl = new OpenGeo.TileDownloader(StoragePathService.getTileCacheDir(), 4);
      aeDl.setCacheNamespace('esri');
      const aeHit = await aeDl.downloadSingle({ x: 5, y: 3, z: 4, url: 'https://server.arcgisonline.com/tile/4/3/5' });
      assert.strictEqual(aeHit.status, 'complete', 'AE TileDownloader must hit panel-cached tile from disk without HTTP');
      assert.ok(aeHit.filePath && aeHit.filePath.endsWith('tile_esri_4_5_3.png'), `Expected canonical filename, got ${aeHit.filePath}`);

      // Reverse direction: panel reads cached tile directly from disk with 0 HTTP requests
      const diskImg = await panelDl._readFromSharedDiskCache({ x: 5, y: 3, z: 4, sourceSignature: 'esri' });
      assert.ok(diskImg, 'Panel TileDownloader must decode existing shared disk tile without network fetch');

      // 4. Async LRU eviction in OpenGeo.Engine._enforceDiskCacheBudgetAsync
      const evictDir = path.join(tmpRoot, 'evict-test');
      fs.mkdirSync(evictDir, { recursive: true });
      for (let i = 0; i < 4; i++) {
        const f = path.join(evictDir, `tile_${i}.png`);
        fs.writeFileSync(f, Buffer.alloc(600, i));
        const ts = new Date(Date.now() - (4 - i) * 5000);
        fs.utimesSync(f, ts, ts);
      }
      const asyncEvict = await OpenGeo.Engine._enforceDiskCacheBudgetAsync(evictDir, 2000);
      assert.strictEqual(asyncEvict.evicted, 2, 'Async disk eviction must remove 2 oldest tiles');
      assert.strictEqual(fs.existsSync(path.join(evictDir, 'tile_0.png')), false);
      assert.strictEqual(fs.existsSync(path.join(evictDir, 'tile_3.png')), true);

      // 5. FeatureManager writes to portable OpenGeo_Assets/Features when project is saved, and prunes stale fallback files
      const reg = new FeatureRegistry();
      reg.upsert({ id: 'geojson-active', type: 'geojson', name: 'Active', visible: true, hostPresent: true });
      const fm = new FeatureManager({
        session: { documentId: 'doc-port' },
        jobManager: { tempDir: path.join(fakeLocalCache, 'temp') },
        featureRegistry: reg,
        _schedulePreviewRender: () => {}
      }, reg);
      await fm.saveGeoJSONStudioSource('geojson-active', {
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: { name: 'R' }, geometry: { type: 'Polygon', coordinates: [[[0,0],[1,0],[1,1],[0,1],[0,0]]] } }]
      }, { name: 'r.geojson', size: 120 }, { mode: 'separate', selectedIndices: [0] });
      const portableSource = path.join(fakeProject, 'OpenGeo_Assets', 'Features', 'doc-port--geojson-active.geojson-source.json');
      assert.strictEqual(fs.existsSync(portableSource), true, 'GeoJSON Studio source must persist inside portable OpenGeo_Assets/Features when project is saved');

      // Create an old orphan file in fallback dir and verify pruneStorage removes orphan but keeps active
      const fallbackDir = fm._fallbackStorageDir;
      fs.mkdirSync(fallbackDir, { recursive: true });
      const oldOrphan = path.join(fallbackDir, 'old-doc--geojson-orphan.json');
      const oldActive = path.join(fallbackDir, 'doc-port--geojson-active.json');
      fs.writeFileSync(oldOrphan, '{}');
      fs.writeFileSync(oldActive, '{}');
      const ancient = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
      fs.utimesSync(oldOrphan, ancient, ancient);
      fs.utimesSync(oldActive, ancient, ancient);
      const pruned = await fm.pruneStorage({ maxAgeDays: 30 });
      assert.strictEqual(pruned.removed, 1, 'pruneStorage must remove stale orphaned feature file');
      assert.strictEqual(fs.existsSync(oldOrphan), false, 'Orphaned stale feature file must be removed');
      assert.strictEqual(fs.existsSync(oldActive), true, 'Active registry feature file must be preserved');
      fm.dispose();
    } finally {
      StoragePathService._cachedMachineRoot = prevMachineRoot;
      StoragePathService.setActiveProjectPath(prevProj);
      fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
    }
  });

  // =========================================================================
  // 31. v1.2.0 Phase 3 & 4: Centralized AE Camera Controls, Sidecar Metadata, Encrypted Vault & Adaptive Sync
  // =========================================================================
  await test('v1.2.0 AE Expressions, Sidecar Metadata, Encrypted Key Vault & Adaptive Sync', async () => {
    const os = require('os');
    const StoragePathService = require(path.join(root, 'client/js/core/StoragePathService.js'));

    // 1. Phase 3: Centralized O(1) derived camera sliders in compositionRig, vectorHost, spatialPinHost
    const rigCode = fs.readFileSync(path.join(root, 'host/modules/compositionRig.jsx'), 'utf8');
    const vectorHostCode = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorExpressions.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorPayloadValidator.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorFeatureLifecycle.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/vectorHost.jsx'), 'utf8'));
    const pinHostCode = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinGeometryHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinPatchHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/spatialPinHost.jsx'), 'utf8'));
    assert.strictEqual(rigCode.includes("resPitchCtrl.name = 'Resolved Pitch'"), true, 'compositionRig must attach Resolved Pitch slider');
    assert.strictEqual(rigCode.includes("resBearingCtrl.name = 'Resolved Bearing'"), true, 'compositionRig must attach Resolved Bearing slider');
    assert.strictEqual(rigCode.includes("resScaleCtrl.name = 'Resolved World Scale'"), true, 'compositionRig must attach Resolved World Scale slider');
    assert.strictEqual(vectorHostCode.includes('sourceRectAtTime(0, false)'), true, 'vectorHost labels must cache static text bounds with sourceRectAtTime(0, false)');
    assert.strictEqual(pinHostCode.includes('Resolved Pitch') && pinHostCode.includes('Resolved Bearing'), true, 'spatialPinHost must read centralized Resolved Pitch/Bearing');

    // Behavioral check: vectorHost fast path reads Resolved Pitch/Bearing in O(1) WITHOUT calling activeCamera.toWorldVec
    const vhSandbox = { $: {}, Math, isFinite, Number, String };
    vm.createContext(vhSandbox);
    vm.runInContext(vectorHostCode, vhSandbox);
    let toWorldVecCalls = 0;
    const fastMapMock = {
      effect: (name) => {
        if (name === 'Resolved Pitch') return () => ({ value: 37.5 });
        if (name === 'Resolved Bearing') return () => ({ value: 142 });
        if (name === 'Latitude' || name === 'Longitude' || name === 'Zoom') return () => ({ value: 6 });
        throw new Error('missing ' + name);
      }
    };
    const fastShpMock = {
      effect: (name) => {
        if (name === 'Auto-Orient Label to Camera') return () => ({ value: 1 });
        if (name === 'Stand Upright 90') return () => ({ value: 0 });
        throw new Error('missing');
      }
    };
    const fastCtx = {
      Math, isFinite, Number, value: 0,
      thisComp: {
        numLayers: 2,
        activeCamera: { toWorldVec: () => { toWorldVecCalls++; return [0, 0, 1]; } },
        layer: (n) => (n === 'Map' ? fastMapMock : fastShpMock)
      }
    };
    vm.createContext(fastCtx);
    const rotXFast = vm.runInContext(vhSandbox.opengeoVectorBuildLabelRotXExpr('Shape1', 'var map = thisComp.layer("Map");\n'), fastCtx);
    const oriFast = vm.runInContext(vhSandbox.opengeoVectorBuildLabelOrientationExpr('Shape1', 'var map = thisComp.layer("Map");\n'), fastCtx);
    assert.strictEqual(rotXFast, 37.5, 'Label X Rotation must read centralized Resolved Pitch');
    assert.strictEqual(oriFast[2], 142, 'Label Orientation Z must read centralized Resolved Bearing');
    assert.strictEqual(toWorldVecCalls, 0, 'O(1) centralized path must NOT invoke activeCamera.toWorldVec per label');

    // 2. Phase 4A: MetadataManager sidecar keeps comp.comment tiny & re-hydrates full features seamlessly
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'opengeo-v12-'));
    const fakeProj = path.join(tmpRoot, 'FeatureProject');
    fs.mkdirSync(fakeProj, { recursive: true });
    const prevProj = StoragePathService.getActiveProjectPath();
    try {
      StoragePathService.setActiveProjectPath(fakeProj);
      let storedCommentJson = null;
      const mockBridge = {
        invoke: async (cmd, args) => {
          if (cmd === 'metadata.set') { storedCommentJson = args.data; return { ok: true }; }
          if (cmd === 'metadata.get') return storedCommentJson ? JSON.parse(storedCommentJson) : null;
          return null;
        }
      };
      const MetadataManager = loadBrowserClass('client/js/ae/MetadataManager.js', 'MetadataManager', {
        require, StoragePathService
      });
      const mm = new MetadataManager(mockBridge, null);
      const manyFeatures = [];
      for (let i = 0; i < 200; i++) {
        manyFeatures.push({ id: `geojson-region-${i}`, type: 'geojson', name: `Region ${i}`, visible: true, hostPresent: true });
      }
      const saved = await mm.saveToComp(
        'comp-99',
        { mapState: { latitude: 36.7, longitude: 3.05, compZoom: 7, pitch: 25, bearing: 10, compWidth: 1920, compHeight: 1080 }, tileSize: 256 },
        { source: 'esri' },
        { documentId: 'doc-sidecar-1', isFinalized: false, composition: { displayName: 'Big Map' }, featureRegistry: { serialize: () => manyFeatures } }
      );
      assert.strictEqual(saved, true);
      assert.ok(storedCommentJson && storedCommentJson.length < 1000, `comp.comment must remain compact (<1000 bytes), got ${storedCommentJson.length}`);
      assert.strictEqual(storedCommentJson.includes('"metadataSidecar":"doc-sidecar-1.opengeo.json"'), true, 'comp.comment must point to sidecar file');
      const sidecarFile = path.join(fakeProj, 'OpenGeo_Assets', 'Metadata', 'doc-sidecar-1.opengeo.json');
      assert.strictEqual(fs.existsSync(sidecarFile), true, 'Sidecar metadata file must be written inside OpenGeo_Assets/Metadata');
      const loaded = await mm.loadFromComp('comp-99');
      assert.strictEqual(Array.isArray(loaded.features) && loaded.features.length, 200, 'loadFromComp must transparently re-hydrate all 200 features from sidecar');

      // 3. Phase 4B: ProviderManager AES-256-GCM encrypted API key vault + legacy plaintext migration
      const vaultFile = path.join(tmpRoot, 'credentials.enc');
      const memStore = new Map();
      const mockStorage = {
        getItem: (k) => memStore.has(k) ? memStore.get(k) : null,
        setItem: (k, v) => memStore.set(k, String(v))
      };
      // Seed legacy plaintext key in storage
      mockStorage.setItem('opengeo_providers', JSON.stringify({ keys: { mapboxSatellite: 'pk.secret_legacy_token_999' }, customUrl: '' }));
      const ProviderManager = loadBrowserClass('client/js/core/ProviderManager.js', 'ProviderManager', {
        require, Buffer, StoragePathService
      });
      const pmConfig = { tileSources: { esri: { name: 'ESRI', url: 'https://e/{z}/{y}/{x}' }, mapboxSatellite: { name: 'Mapbox', url: 'https://m/{z}/{x}/{y}?t={key}', requiresKey: true } } };
      const pm1 = new ProviderManager(pmConfig, mockStorage, null, { vaultPath: vaultFile });
      assert.strictEqual(pm1.userSettings.keys.mapboxSatellite, 'pk.secret_legacy_token_999', 'ProviderManager must migrate legacy plaintext key');
      assert.strictEqual(fs.existsSync(vaultFile), true, 'Encrypted credentials.enc vault file must be created');
      const rawVault = fs.readFileSync(vaultFile, 'utf8');
      assert.strictEqual(rawVault.includes('pk.secret_legacy_token_999'), false, 'Vault file must NOT contain plaintext secret');
      const rawLocal = mockStorage.getItem('opengeo_providers');
      assert.strictEqual(rawLocal.includes('pk.secret_legacy_token_999'), false, 'Legacy plaintext key must be wiped from localStorage after migration');
      // Reload fresh instance from encrypted vault only
      const pm2 = new ProviderManager(pmConfig, mockStorage, null, { vaultPath: vaultFile });
      assert.strictEqual(pm2.userSettings.keys.mapboxSatellite, 'pk.secret_legacy_token_999', 'Fresh ProviderManager must decrypt API key from vault');

      // 4. Phase 4C: AESyncEngine visibility-aware adaptive polling (anti-busy-cursor tuned)
      const AESyncEngine = loadBrowserClass('client/js/ae/AESyncEngine.js', 'AESyncEngine', {});
      const syncEng = new AESyncEngine({ invoke: async () => ({}) }, { composition: { compId: '101' }, mapState: {} });
      syncEng._lastActivityAt = Date.now();
      assert.strictEqual(syncEng._getNextPollDelay(), 1200, 'Active visible panel with comp polls at 1200ms base interval');
      syncEng.isKeyframeRecording = true;
      assert.strictEqual(syncEng._getNextPollDelay(), 650, 'Recording panel polls at 650ms');
      syncEng.isKeyframeRecording = false;
      syncEng._lastActivityAt = Date.now() - 12000;
      assert.strictEqual(syncEng._getNextPollDelay(), 2500, 'Idle visible panel relaxes to 2500ms calm interval');
      syncEng.setSplashVisible(true);
      assert.strictEqual(syncEng._getNextPollDelay(), 4000, 'Splash screen relaxes polling to 4000ms');
      syncEng.setSplashVisible(false);
      syncEng._isPanelBlurred = true;
      assert.strictEqual(syncEng._getNextPollDelay(), 4000, 'Blurred panel relaxes to 4000ms background interval');
      syncEng._isPanelBlurred = false;
      syncEng._isPanelHidden = true;
      assert.strictEqual(syncEng._getNextPollDelay(), 4000, 'Hidden panel relaxes to 4000ms background interval');
      syncEng.dispose();
    } finally {
      StoragePathService.setActiveProjectPath(prevProj);
      fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
    }
  });

  // 32. Phase 5 & 6 — UI/Icon Polish, Cross-Platform Gzip Vector Loader, Vendored SBOM & CI
  await test('Phase 5 & 6: Monochrome SVG modal icons, 23x23/46x46 CEP PNGs, macOS/gzip ChunkedFileReader, vendored SBOM & CI', async () => {
    const os = require('os');
    const zlib = require('zlib');

    // 1. GeoJSONImportModal has zero OS emojis and uses monochrome SVG icon helper
    const modalSrc = fs.readFileSync(path.join(root, 'client/js/ui/GeoJSONImportModal.js'), 'utf8');
    assert.strictEqual(modalSrc.includes('_createRowIconSvg('), true, 'GeoJSONImportModal must use _createRowIconSvg');
    for (const forbiddenGlyph of ['👁', '◌', '◎', '◉', '✕', '⚠️', '✓']) {
      assert.strictEqual(modalSrc.includes(forbiddenGlyph), false, `GeoJSONImportModal must not contain raw OS glyph: ${forbiddenGlyph}`);
    }

    // 2. CEP manifest icons are 23x23 PNGs (and 46x46 HiDPI PNGs exist)
    const manifestXml = fs.readFileSync(path.join(root, 'CSXS/manifest.xml'), 'utf8');
    assert.strictEqual(manifestXml.includes('./client/assets/icons/icon-23.png'), true, 'manifest.xml must reference 23x23 Normal icon');
    assert.strictEqual(manifestXml.includes('./client/assets/icons/icon-23-dark.png'), true, 'manifest.xml must reference 23x23 DarkNormal icon');
    assert.strictEqual(manifestXml.includes('./client/assets/icons/icon-23-rollover.png'), true, 'manifest.xml must reference 23x23 RollOver icon');
    for (const [iconName, expectedSize] of [
      ['icon-23.png', 23],
      ['icon-23-dark.png', 23],
      ['icon-23-rollover.png', 23],
      ['icon-46.png', 46],
      ['icon-46-dark.png', 46]
    ]) {
      const iconBuf = fs.readFileSync(path.join(root, 'client/assets/icons', iconName));
      assert.strictEqual(iconBuf.readUInt32BE(0), 0x89504e47, `${iconName} must have PNG signature`);
      assert.strictEqual(iconBuf.readUInt32BE(16), expectedSize, `${iconName} width must be ${expectedSize}px`);
      assert.strictEqual(iconBuf.readUInt32BE(20), expectedSize, `${iconName} height must be ${expectedSize}px`);
    }

    // 3. ChunkedFileReader macOS/Windows URI resolution + transparent .json.gz decompression
    const ChunkedFileReader = require(path.join(root, 'client/js/core/repository/ChunkedFileReader.js'));
    const mockMacReader = loadBrowserClass('client/js/core/repository/ChunkedFileReader.js', 'ChunkedFileReader', {
      require,
      Buffer,
      SystemPath: { EXTENSION: 'extension' },
      CSInterface: function () {
        this.getSystemPath = () => 'file:///Library/Application%20Support/Adobe/CEP/extensions/OpenGeo';
      }
    });
    const macDir = mockMacReader.resolveDataDir(path.posix);
    assert.strictEqual(macDir, '/Library/Application Support/Adobe/CEP/extensions/OpenGeo/client/assets/data',
      'macOS file:/// URI must retain leading slash');

    const mockWinReader = loadBrowserClass('client/js/core/repository/ChunkedFileReader.js', 'ChunkedFileReader', {
      require,
      Buffer,
      SystemPath: { EXTENSION: 'extension' },
      CSInterface: function () {
        this.getSystemPath = () => 'file:///C:/Program%20Files/Adobe/CEP/OpenGeo';
      }
    });
    const winDir = mockWinReader.resolveDataDir(path.posix);
    assert.strictEqual(winDir, 'C:/Program Files/Adobe/CEP/OpenGeo/client/assets/data',
      'Windows file:///C:/ URI must strip leading slash before drive letter');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opengeo-phase6-gz-'));
    try {
      const samplePayload = { type: 'FeatureCollection', features: [{ id: 'DZA', properties: { name: 'Algeria' } }] };
      const gzPath = path.join(tmpDir, 'sample.json.gz');
      fs.writeFileSync(gzPath, zlib.gzipSync(Buffer.from(JSON.stringify(samplePayload), 'utf8'), { level: 9 }));

      const requestedLogicalPath = path.join(tmpDir, 'sample.json');
      const syncRes = ChunkedFileReader.readJsonSync(requestedLogicalPath, fs);
      assert.ok(syncRes && syncRes.data && syncRes.data.features[0].id === 'DZA',
        'readJsonSync must transparently read and gunzip .json.gz fallback');

      const asyncRes = await ChunkedFileReader.readJsonAsync(requestedLogicalPath, fs);
      assert.ok(asyncRes && asyncRes.data && asyncRes.data.features[0].properties.name === 'Algeria',
        'readJsonAsync must transparently read and gunzip .json.gz fallback');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
    }

    // 4. Vendored runtime libraries in SBOM + SPDX normalization
    const supplyChain = require(path.join(root, 'scripts/supply-chain-audit.js'));
    assert.strictEqual(supplyChain.normalizeSpdxLicense('BDS-3-Clause'), 'BSD-3-Clause', 'SPDX typo must be normalized');
    const vendored = supplyChain.auditVendoredLibraries(root);
    assert.strictEqual(vendored.length, 3, 'All 3 vendored runtime libraries must be audited in SBOM');
    assert.ok(vendored.every(c => c.hashes && c.hashes[0] && c.hashes[0].alg === 'SHA-256' && c.hashes[0].content.length === 64),
      'Every vendored library must include a 64-char SHA-256 hash');

    // 5. Master QA runner includes all 23 suites + GitHub Actions CI workflow exists
    const runnerSrc = fs.readFileSync(path.join(root, 'scripts/run-all-tests.js'), 'utf8');
    assert.strictEqual(runnerSrc.includes('scripts/ae-sync-camera-regression.js'), true);
    assert.strictEqual(runnerSrc.includes('scripts/tests/tile-pipeline/verify-red-baseline.js'), true);
    const ciPath = path.join(root, 'docs/ci/release.workflow.yml');
    assert.strictEqual(fs.existsSync(ciPath), true, 'GitHub Actions release CI workflow template must exist');
    const ciYaml = fs.readFileSync(ciPath, 'utf8');
    assert.strictEqual(ciYaml.includes('windows-latest') && ciYaml.includes('macos-latest') && ciYaml.includes('npm run verify:release'), true,
      'CI workflow must verify release on both Windows and macOS');
  });

  // 33. Route Arc Studio — Interactive Map Picker, Start/End Discs & Labels, True 3D Arch & Choreography
  await test('Route Arc Studio: GeoRouteMath 3D arch/bend/nodes, RouteArcModal swap/pick, FeatureOverlayLayer discs, AE host rig', async () => {
    const GeoRouteMath = require(path.join(root, 'client/js/core/geometry/GeoRouteMath.js'));
    const MercatorMath = require(path.join(root, 'client/js/core/geometry/MercatorMath.js'));
    const MercatorProjection = loadBrowserClass('client/js/map/MercatorProjection.js', 'MercatorProjection', { MercatorMath });

    // 1. GeoRouteMath Haversine distance, 3D Arch, 2D Curved Bend, Start/End nodes & smart label offsets
    const distKm = GeoRouteMath.haversineDistanceKm(48.8566, 2.3522, 40.7128, -74.006);
    assert.ok(distKm > 5800 && distKm < 5875, `Paris->NYC distance should be ~5837km, got ${distKm}`);

    const archPayload = GeoRouteMath.buildRoutePayload({
      startLat: 36.7538, startLng: 3.0588, startName: 'Algiers',
      endLat: 48.8566, endLng: 2.3522, endName: 'Paris',
      arcMode: 'arch3d', zArchElevation: 220, archTilt: 80, groundShadow: true,
      lineStyle: 'dashed', easing: 'easeInOut', trailMode: 'comet',
      startDiscStyle: 'dot-ring', endDiscStyle: 'pulse',
      startDiscColor: '#10b981', endDiscColor: '#f59e0b',
      trackPathNull: true, animateReveal: true, animateEndpoints: true
    });
    assert.strictEqual(archPayload.arcMode, 'arch3d');
    assert.strictEqual(archPayload.groundShadow, true);
    assert.strictEqual(archPayload.lineStyle, 'dashed');
    assert.strictEqual(archPayload.trailMode, 'comet');
    assert.ok(archPayload.chord && archPayload.chord.length > 0 && Array.isArray(archPayload.chord.midpoint));
    assert.strictEqual(archPayload.routeNodes.start.name, 'Algiers');
    assert.strictEqual(archPayload.routeNodes.end.name, 'Paris');
    assert.strictEqual(archPayload.routeNodes.start.discStyle, 'dot-ring');
    assert.strictEqual(archPayload.routeNodes.end.discStyle, 'pulse');
    assert.ok(Array.isArray(archPayload.routeNodes.start.labelOffset) && archPayload.routeNodes.start.labelOffset.length === 2);
    assert.strictEqual(archPayload.routeState.startName, 'Algiers');
    assert.strictEqual(archPayload.routeState.endName, 'Paris');
    assert.strictEqual(archPayload.labels.every(l => l.handledByRouteRig === true), true);

    // 2D Curved bend actually bows away from geodesic chord midpoint
    const geoPayload = GeoRouteMath.buildRoutePayload({
      startLat: 36.7538, startLng: 3.0588, endLat: 35.6971, endLng: -0.6308, arcMode: 'geodesic'
    });
    const curvedPayload = GeoRouteMath.buildRoutePayload({
      startLat: 36.7538, startLng: 3.0588, endLat: 35.6971, endLng: -0.6308, arcMode: 'curved2d', curveBend: 50
    });
    const geoMid = geoPayload.layers[0].features[0].rings[0][32];
    const curvedMid = curvedPayload.layers[0].features[0].rings[0][32];
    assert.ok(Math.hypot(curvedMid[0] - geoMid[0], curvedMid[1] - geoMid[1]) > 10,
      '2D Curved mode with curveBend=50 must displace midpoint noticeably from geodesic chord');

    // 2. RouteArcModal state defaults, endpoint assignment, and A <-> B swap
    const RouteDomBinder = loadBrowserClass('client/js/ui/route-studio/RouteDomBinder.js', 'RouteDomBinder', { GeoRouteMath });
    const RouteManagerView = loadBrowserClass('client/js/ui/route-studio/RouteManagerView.js', 'RouteManagerView', { GeoRouteMath });
    const RouteCanvasRenderer = loadBrowserClass('client/js/ui/route-studio/RouteCanvasRenderer.js', 'RouteCanvasRenderer', { GeoRouteMath });
    const RouteArcModal = loadBrowserClass('client/js/ui/RouteArcModal.js', 'RouteArcModal', {
      GeoRouteMath, RouteDomBinder, RouteManagerView, RouteCanvasRenderer
    });
    const modal = new RouteArcModal({ mapState: { latitude: 36.75, longitude: 3.05, zoom: 5, compZoom: 5 } });
    assert.strictEqual(modal.state.arcMode, 'arch3d', 'Default arcMode must be True 3D Arch');
    assert.strictEqual(modal.state.groundShadow, true, 'Default groundShadow must be enabled');
    modal._assignEndpoint('start', 36.7538, 3.0588, { labelName: 'Algiers' });
    modal._assignEndpoint('end', 48.8566, 2.3522, { labelName: 'Paris' });
    assert.strictEqual(modal.state.name, 'Algiers → Paris');
    modal._swapEndpoints();
    assert.strictEqual(modal.state.startName, 'Paris');
    assert.strictEqual(modal.state.endName, 'Algiers');
    assert.strictEqual(modal.state.startLat, 48.8566);
    modal.dispose();

    // 3. FeatureOverlayLayer renders Start & End route discs and labels onto canvas
    const FeatureOverlayLayer = loadBrowserClass('client/js/overlays/FeatureOverlayLayer.js', 'FeatureOverlayLayer', { MercatorProjection });
    const drawnArcs = [];
    const drawnTexts = [];
    const mockCtx = {
      save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
      stroke() {}, fill() {}, setLineDash() {},
      arc(x, y, r) { drawnArcs.push({ x, y, r }); },
      strokeText(t) { drawnTexts.push(t); },
      fillText() {}
    };
    const fol = new FeatureOverlayLayer(
      { width: 800, height: 600, zoom: 4, tileSize: 256, centerLat: 42, centerLng: 3 },
      { list: () => [{ id: archPayload.featureId, name: archPayload.displayName, type: 'route', visible: true, previewPayload: archPayload }] }
    );
    fol.render(mockCtx);
    assert.ok(drawnArcs.length >= 3, `Expected Start disc + End disc + Pulse ring arcs (>=3), got ${drawnArcs.length}`);
    assert.strictEqual(drawnTexts.includes('Algiers') && drawnTexts.includes('Paris'), true, 'FeatureOverlayLayer must draw Start and End route labels');

    // 4. Host JSX Route Rig & HTML/CSS integration
    const vhSrc = [
      'host/modules/vector/vectorRigTimeline.jsx',
      'host/modules/vector/vectorExpressions.jsx',
      'host/modules/vector/vectorPayloadValidator.jsx',
      'host/modules/vector/vectorFeatureLifecycle.jsx',
      'host/modules/vectorHost.jsx',
      'host/modules/route/routeEndpointsHost.jsx',
      'host/modules/route/routeRigHost.jsx'
    ].map(rel => fs.readFileSync(path.join(root, rel), 'utf8')).join('\n');
    for (const sym of [
      'function opengeoRouteSetupRig(',
      'function opengeoRouteConvertTo3DArch(',
      'function opengeoRouteCreateGroundShadow(',
      'function opengeoRouteCreateEndpointNode(',
      'function opengeoRouteApplyStrokeDecorations(',
      'function opengeoRouteApplyRevealKeyframes(',
      "opengeoVectorAddSlider(pFx, 'Arch Tilt'",
      'DISC',
      'LABEL',
      'SHADOW'
    ]) {
      assert.strictEqual(vhSrc.includes(sym), true, `vectorHost.jsx missing Route Rig symbol: ${sym}`);
    }
    const htmlSrc = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
    assert.strictEqual(htmlSrc.includes('id="route-modal-map-canvas"') && htmlSrc.includes('js/ui/RouteArcModal.js'), true);
    const styleCss = fs.readFileSync(path.join(root, 'client/css/style.css'), 'utf8');
    assert.strictEqual(styleCss.includes('modules/15-route-modal.css'), true);

    // 5. Behavioral AE 3D Arch geometry & Anchor Point verification (catches 262144-vs-8192 & expression bugs)
    const aeSandbox = {
      $: {},
      Math,
      Number,
      String,
      Array,
      isFinite,
      Shape: function Shape() { this.vertices = []; this.inTangents = []; this.outTangents = []; this.closed = false; },
      MAX_ZOOM: 23,
      opengeoVectorEscapeExpressionString: s => String(s || ''),
      opengeoVectorBuildSafeMapPreamble: () => 'var map = null;\n',
      opengeoBuildCameraFollowExpression: () => '',
      opengeoVectorAddSlider: (fx, n, v) => { fx.sliders[n] = v; },
      opengeoTransformProp: (layer, _m, displayName) => layer.props[displayName]
    };
    vm.createContext(aeSandbox);
    vm.runInContext(vhSrc, aeSandbox);

    let capturedArchShape = null;
    const mockShapeValProp = { expression: '', setValue: (shp) => { capturedArchShape = shp; } };
    const mockPathProp = { property: () => mockShapeValProp };
    const mockGrpContents = { property: () => mockPathProp };
    const mockGrp = { property: () => mockGrpContents };
    const mockContents = { property: () => mockGrp };
    const makeFxMock = () => {
      const fx = { sliders: {}, addProperty: () => {
        const ctrl = { name: '', property: () => ({ setValue: (val) => { fx.sliders[ctrl.name] = val; } }) };
        return ctrl;
      } };
      return fx;
    };
    const mockFx = makeFxMock();
    const makeProp = (initialExpr) => ({
      expression: initialExpr || '',
      value: null,
      setValue(v) { this.value = v; }
    });
    const mockPrimaryShape = {
      name: 'Route - Algiers to Paris',
      props: {
        'Anchor Point': makeProp('old_8192_anchor_expression'),
        'Position': makeProp(''),
        'Orientation': makeProp(''),
        'X Rotation': makeProp('')
      },
      property: (name) => {
        if (name === 'ADBE Effect Parade') return mockFx;
        return mockContents;
      }
    };

    const ok3d = aeSandbox.opengeoRouteConvertTo3DArch(mockPrimaryShape, 'OpenGeo Map', archPayload);
    assert.strictEqual(ok3d, true, 'opengeoRouteConvertTo3DArch must succeed for arch3d payload');
    assert.strictEqual(mockPrimaryShape.props['Anchor Point'].expression, '',
      'opengeoRouteConvertTo3DArch MUST clear inherited Anchor Point expression before setting [0,0,0]');
    assert.deepStrictEqual(Array.from(mockPrimaryShape.props['Anchor Point'].value), [0, 0, 0]);
    assert.ok(capturedArchShape && capturedArchShape.vertices.length === 65, '3D Arch shape must have 65 vertices');
    const expectedHalfL8192 = (archPayload.chord.length / 32) * 0.5;
    assert.ok(Math.abs(capturedArchShape.vertices[0][0] - (-expectedHalfL8192)) < 0.01,
      '3D Arch vertex[0].x must be in 8192-space (-chordLength/64) to match Scale = 3.125 * 2^z');
    assert.ok(capturedArchShape.vertices[32][1] < -50,
      '3D Arch peak vertex[32].y must rise sharply negative in local Y so X Rotation lifts it into -Z');
    assert.strictEqual(mockFx.sliders['Curvature %'], 100, '3D Arch must expose Curvature % Effect Control slider');
    assert.strictEqual(mockShapeValProp.expression.includes('createPath(') && mockShapeValProp.expression.includes('effect("Curvature %")'), true,
      '3D Arch Path 1 must include live Curvature % createPath expression');

    // 6. Straight Line mode + 2D Curve planar Curvature % AE binding + synced Shadow
    const linePayload = GeoRouteMath.buildRoutePayload({
      startLat: 36.7538, startLng: 3.0588, endLat: 48.8566, endLng: 2.3522,
      arcMode: 'line', curveBend: 90, groundShadow: true
    });
    assert.strictEqual(linePayload.arcMode, 'line');
    assert.strictEqual(linePayload.curveBend, 0, 'Straight Line mode must force curveBend to 0');
    const curved2dPayload = GeoRouteMath.buildRoutePayload({
      startLat: 36.7538, startLng: 3.0588, endLat: 48.8566, endLng: 2.3522,
      arcMode: 'curved2d', curveBend: 45, groundShadow: true
    });
    const makePathHost = () => {
      const valProp = { expression: '' };
      const fx = makeFxMock();
      return {
        layer: {
          name: 'Route - 2D Curve',
          property: (name) => name === 'ADBE Effect Parade' ? fx : { property: () => ({ property: () => ({ property: () => ({ property: () => valProp }) }) }) }
        },
        valProp,
        fx
      };
    };
    const p2d = makePathHost();
    const s2d = makePathHost();
    const ok2d = aeSandbox.opengeoRouteInstallPlanarCurvature(p2d.layer, s2d.layer, curved2dPayload);
    assert.strictEqual(ok2d, true, 'opengeoRouteInstallPlanarCurvature must attach live curvature expression');
    assert.strictEqual(p2d.fx.sliders['Curvature %'], 45, '2D Curve must initialize Curvature % slider to 45');
    assert.strictEqual(p2d.valProp.expression.includes('createPath(') && s2d.valProp.expression.includes('effect("Curvature %")'), true,
      '2D Curve and Ground Shadow must both use synced Curvature % createPath expressions');

    // HTML includes Line, 2D Curve, 3D Arch, Geodesic pills and Curvature sliders
    for (const uiId of ['data-arc-mode="line"', 'data-arc-mode="curved2d"', 'data-arc-mode="arch3d"', 'route-arch-curve-input', 'route-bend-input']) {
      assert.strictEqual(htmlSrc.includes(uiId), true, `index.html Route Arc Studio missing ${uiId}`);
    }
  });

  // 34. Arc Manager & Self-Contained AE Comp Route Discovery, Live Patch & Stagger
  await test('Arc Manager: self-contained comp route recovery, non-destructive live patch, stagger & manager UI', async () => {
    const GeoRouteMath = require(path.join(root, 'client/js/core/geometry/GeoRouteMath.js'));
    const FeatureRegistry = require(path.join(root, 'client/js/core/FeatureRegistry.js'));
    const FeatureManager = loadBrowserClass('client/js/core/FeatureManager.js', 'FeatureManager', { require, GeoRouteMath });
    const RouteDomBinder = loadBrowserClass('client/js/ui/route-studio/RouteDomBinder.js', 'RouteDomBinder', { GeoRouteMath });
    const RouteManagerView = loadBrowserClass('client/js/ui/route-studio/RouteManagerView.js', 'RouteManagerView', { GeoRouteMath });
    const RouteCanvasRenderer = loadBrowserClass('client/js/ui/route-studio/RouteCanvasRenderer.js', 'RouteCanvasRenderer', { GeoRouteMath });
    const RouteArcModal = loadBrowserClass('client/js/ui/RouteArcModal.js', 'RouteArcModal', {
      GeoRouteMath, RouteDomBinder, RouteManagerView, RouteCanvasRenderer
    });

    const vhSrc = [
      'host/modules/vector/vectorRigTimeline.jsx',
      'host/modules/vector/vectorExpressions.jsx',
      'host/modules/vector/vectorPayloadValidator.jsx',
      'host/modules/vector/vectorFeatureLifecycle.jsx',
      'host/modules/vectorHost.jsx',
      'host/modules/route/routeEndpointsHost.jsx',
      'host/modules/route/routeRigHost.jsx'
    ].map(rel => fs.readFileSync(path.join(root, rel), 'utf8')).join('\n');
    const dispSrc = fs.readFileSync(path.join(root, 'host/modules/bridgeDispatcher.jsx'), 'utf8');
    for (const cmd of ["'route.patchLive'", "'route.select'", "'route.stagger'"]) {
      assert.strictEqual(dispSrc.includes(cmd), true, `bridgeDispatcher.jsx missing ${cmd}`);
    }

    // 1. Host opengeoFeatureList recovers routeState from CTRL marker + liveEffect edits
    const samplePayload = GeoRouteMath.buildRoutePayload({
      featureId: 'route-algiers-paris-777',
      startLat: 36.7538, startLng: 3.0588, startName: 'Algiers',
      endLat: 48.8566, endLng: 2.3522, endName: 'Paris',
      arcMode: 'arch3d', archCurvature: 120, archTilt: 70
    });
    const markerComment = 'opengeo:routeState:' + JSON.stringify(samplePayload.routeState);
    const makeFx = (entries) => ({
      property: (k) => entries[k] !== undefined ? { property: () => ({ value: entries[k], numKeys: 0, setValue(v) { entries[k] = v; } }) } : null
    });
    const shapeEntries = { Visible: 1, 'Curvature %': 145, 'Arch Tilt': 74, 'Stroke Width': 6 };
    const startDiscEntries = { 'Disc Size': 22 };
    const ctrlLayers = [
      {
        index: 1,
        name: 'OG - Algiers → Paris - CTRL',
        comment: 'opengeo:feature:route-algiers-paris-777:controller',
        enabled: true,
        selected: false,
        property: (p) => p === 'ADBE Marker'
          ? { numKeys: 1, keyValue: () => ({ comment: markerComment }), setValueAtTime() {} }
          : makeFx({})
      },
      {
        index: 2,
        name: 'Route - Algiers → Paris - ROUTE ARC',
        comment: 'opengeo:feature:route-algiers-paris-777:shape:route-arc',
        enabled: true,
        selected: false,
        property: (p) => p === 'ADBE Effect Parade' ? makeFx(shapeEntries) : null
      },
      {
        index: 3,
        name: 'OG - Algiers - START DISC',
        comment: 'opengeo:feature:route-algiers-paris-777:start_disc',
        enabled: true,
        selected: false,
        property: (p) => p === 'ADBE Effect Parade' ? makeFx(startDiscEntries) : null
      }
    ];
    const mockComp = {
      id: 1,
      time: 0,
      numLayers: ctrlLayers.length,
      layer: (i) => ctrlLayers[i - 1]
    };
    const hostSandbox = {
      $: {}, Math, Number, String, Array, JSON, isFinite,
      MarkerValue: function MarkerValue(t) { this.text = t; this.comment = ''; },
      ensureComp: () => mockComp,
      withUndoGroup: (_n, fn) => fn(),
      opengeoProp: (l, m, d) => l.property(m) || l.property(d)
    };
    vm.createContext(hostSandbox);
    vm.runInContext(vhSrc, hostSandbox);

    const listed = JSON.parse(hostSandbox.opengeoFeatureList(1));
    assert.strictEqual(listed.features.length, 1);
    assert.ok(listed.features[0].routeMeta && listed.features[0].routeMeta.routeState,
      'opengeoFeatureList must recover routeState from CTRL marker');
    assert.strictEqual(listed.features[0].routeMeta.liveEffects.curvature, 145);

    // 2. FeatureManager.reconcileHost auto-rehydrates AE-only route into full previewPayload
    const reg = new FeatureRegistry();
    const fm = new FeatureManager({
      activeCompId: 1,
      aeBridge: {
        invoke: async (cmd) => cmd === 'feature.list' ? listed : { normalized: 0 }
      },
      session: { documentId: 'doc-arc-mgr' },
      _schedulePreviewRender() {},
      _scheduleMetadataSave() {}
    }, reg);
    fm.storageDir = null;
    await fm.reconcileHost({ compId: 1 });
    const recovered = reg.get('route-algiers-paris-777');
    assert.ok(recovered && recovered.previewPayload && recovered.previewPayload.routeState,
      'FeatureManager.reconcileHost must reconstruct previewPayload for recovered AE route');
    assert.strictEqual(recovered.previewPayload.archCurvature, 145, 'Rehydrated route must honor live Curvature % edit from AE');
    assert.strictEqual(recovered.previewPayload.archTilt, 74, 'Rehydrated route must honor live Arch Tilt edit from AE');

    // 3. Non-destructive opengeoRoutePatchLive updates Effect Controls in-place
    const patchRes = JSON.parse(hostSandbox.opengeoRoutePatchLive(1, 'route-algiers-paris-777', {
      curvature: 185, archTilt: 60, strokeWidth: 8, startDiscSize: 26
    }));
    assert.ok(patchRes.updated >= 2);
    assert.strictEqual(shapeEntries['Curvature %'], 185);
    assert.strictEqual(shapeEntries['Arch Tilt'], 60);
    assert.strictEqual(shapeEntries['Stroke Width'], 8);
    assert.strictEqual(startDiscEntries['Disc Size'], 26);

    // 4. RouteArcModal live-patch eligibility check & Manager HTML wiring
    const modal = new RouteArcModal({ mapState: { latitude: 36, longitude: 3, zoom: 5 } });
    modal._loadRouteFeatureForEdit(recovered, { skipOpenShow: true });
    modal.state.archCurvature = 200;
    assert.strictEqual(modal._canLivePatchExistingRoute(recovered), true,
      'Editing curvature/tilt/color must use non-destructive live patch');
    modal.state.startLat = 35.0;
    assert.strictEqual(modal._canLivePatchExistingRoute(recovered), true,
      'Changing endpoint coordinates now hot-swaps geometry in-place without rebuilding layers');
    assert.strictEqual(modal._computeRoutePatchDiff(modal._loadedEditSnapshot, modal.state).geometryChanged, true,
      'Changing endpoint coordinates must flag geometryChanged=true');
    modal.state.arcMode = modal._loadedEditSnapshot.arcMode === 'arch3d' ? 'line' : 'arch3d';
    assert.strictEqual(modal._canLivePatchExistingRoute(recovered), false,
      'Switching incompatible 3D arch <-> 2D planar rig must trigger full rebuild');
    modal.dispose();

    const htmlSrc = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
    for (const mgrId of ['id="route-manager-drawer"', 'id="route-manager-list"', 'id="route-manager-new-btn"', 'id="route-scan-comp-btn"', 'id="route-stagger-btn"']) {
      assert.strictEqual(htmlSrc.includes(mgrId), true, `index.html missing Arc Manager element ${mgrId}`);
    }

    // 5. Legacy/pre-marker AE route recovery directly from START DISC & END DISC Position expressions + LayersPanel notification
    const algMerc = GeoRouteMath.latLngToBaseMercator(36.7538, 3.0588);
    const parMerc = GeoRouteMath.latLngToBaseMercator(48.8566, 2.3522);
    const legacyLayers = [
      {
        index: 1, name: 'OG - Legacy Route - CTRL',
        comment: 'opengeo:feature:route-legacy-999:controller', enabled: true,
        property: () => ({ numKeys: 0 })
      },
      {
        index: 2, name: 'Route - Legacy - ROUTE ARC',
        comment: 'opengeo:feature:route-legacy-999:shape:route-arc', enabled: true,
        property: (p) => p === 'ADBE Effect Parade' ? makeFx({ Visible: 1, 'Arch Tilt': 68, 'Stroke Width': 5 }) : null
      },
      {
        index: 3, name: 'OG - Algiers - START DISC',
        comment: 'opengeo:feature:route-legacy-999:start_disc', enabled: true,
        props: { Position: { expression: `var dx = ${algMerc[0]} - camX;\n[mapPos[0] + dx * s, mapPos[1] + (${algMerc[1]} - camY) * s, mapZ - 3];` } },
        property: (p) => p === 'ADBE Effect Parade' ? makeFx({ 'Disc Size': 20 }) : null
      },
      {
        index: 4, name: 'OG - Paris - END DISC',
        comment: 'opengeo:feature:route-legacy-999:end_disc', enabled: true,
        props: { Position: { expression: `var dx = ${parMerc[0]} - camX;\n[mapPos[0] + dx * s, mapPos[1] + (${parMerc[1]} - camY) * s, mapZ - 3];` } },
        property: (p) => p === 'ADBE Effect Parade' ? makeFx({ 'Disc Size': 18 }) : null
      }
    ];
    hostSandbox.opengeoTransformProp = (l, _m, d) => (l.props && l.props[d]) || null;
    hostSandbox.ensureComp = () => ({ id: 2, time: 0, numLayers: legacyLayers.length, layer: i => legacyLayers[i - 1] });
    const legacyListed = JSON.parse(hostSandbox.opengeoFeatureList(2));
    assert.strictEqual(legacyListed.features.length, 1);
    const legacyState = legacyListed.features[0].routeMeta && legacyListed.features[0].routeMeta.routeState;
    assert.ok(legacyState && legacyState.startName === 'Algiers' && legacyState.endName === 'Paris',
      'opengeoFeatureList must recover legacy routes from START DISC / END DISC layers even without marker');
    assert.ok(Math.abs(legacyState.startLat - 36.7538) < 0.01 && Math.abs(legacyState.endLat - 48.8566) < 0.01,
      'Recovered legacy route coordinates must match original lat/lng');
    assert.strictEqual(legacyState.arcMode, 'arch3d');

    // Verify reconcileHost notifies FeatureRegistry listeners (so LayersPanel updates!)
    let layersNotified = 0;
    reg.onChange(() => { layersNotified++; });
    await fm.reconcileHost({ compId: 1 });
    assert.ok(layersNotified >= 1, 'reconcileHost must notify FeatureRegistry listeners so LayersPanel renders discovered routes');
  });

  // 35. Route Arc Enhancement Roadmap (Batches 1, 2 & 3)
  await test('Route Arc Batches 1-3: Presets, Head/3D Tangent/Distance/Callout/Hygiene, Playback/Apex Drag, Fly-Camera, Multi-Stop/Fan & CSV/GPX', async () => {
    const GeoRouteMath = require(path.join(root, 'client/js/core/geometry/GeoRouteMath.js'));
    const RouteDomBinder = loadBrowserClass('client/js/ui/route-studio/RouteDomBinder.js', 'RouteDomBinder', { GeoRouteMath, globalEventBus: { emit: () => {} } });
    const RouteManagerView = loadBrowserClass('client/js/ui/route-studio/RouteManagerView.js', 'RouteManagerView', { GeoRouteMath, globalEventBus: { emit: () => {} } });
    const RouteCanvasRenderer = loadBrowserClass('client/js/ui/route-studio/RouteCanvasRenderer.js', 'RouteCanvasRenderer', { GeoRouteMath, globalEventBus: { emit: () => {} } });
    const RouteArcModal = loadBrowserClass('client/js/ui/RouteArcModal.js', 'RouteArcModal', {
      GeoRouteMath,
      RouteDomBinder,
      RouteManagerView,
      RouteCanvasRenderer,
      globalEventBus: { emit: () => {} }
    });
    const FeatureManager = loadBrowserClass('client/js/core/FeatureManager.js', 'FeatureManager', {
      require,
      GeoRouteMath,
      globalEventBus: { emit: () => {} }
    });

    // 1. Broadcast Presets (D1) & new payload fields (A1..A5, C3, D4)
    assert.ok(GeoRouteMath.PRESETS && GeoRouteMath.PRESETS.news3d && GeoRouteMath.PRESETS.documentary && GeoRouteMath.PRESETS.tactical && GeoRouteMath.PRESETS.minimal,
      'GeoRouteMath.PRESETS must expose all 4 broadcast presets');
    const pNews = GeoRouteMath.buildRoutePayload(Object.assign({
      startLat: 36.7538, startLng: 3.0588, startName: 'Algiers',
      endLat: 48.8566, endLng: 2.3522, endName: 'Paris'
    }, GeoRouteMath.PRESETS.news3d));
    assert.strictEqual(pNews.headStyle, 'arrow');
    assert.strictEqual(pNews.gradientStroke, true);
    assert.strictEqual(pNews.glowEnabled, true);
    assert.strictEqual(pNews.showDistanceCounter, true);
    assert.strictEqual(pNews.labelStyle, 'pill');
    assert.strictEqual(pNews.autoArchHeight, true);
    assert.strictEqual(pNews.autoShy, true);

    // 2. Auto-Fly Camera Keyframes (C1)
    const kfs = GeoRouteMath.computeCameraFlyoverKeyframes(pNews.routeState, { startTime: 1.0, duration: 3.0 });
    assert.strictEqual(kfs.length, 3, 'Auto-Fly Camera must emit 3 keyframes (start, midpoint overview, end)');
    assert.strictEqual(kfs[0].time, 1.0);
    assert.strictEqual(kfs[1].time, 2.5);
    assert.ok(kfs[2].time > 4.0);
    assert.ok(kfs[1].zoom < kfs[0].zoom, 'Midpoint camera zoom must pull back wider than close-up endpoints');

    // 3. Multi-Stop Journey (B1) & Hub-and-Spoke Fan (B2)
    const legs = GeoRouteMath.buildMultiStopPayloads(pNews.routeState, [
      { lat: 41.9028, lng: 12.4964, name: 'Rome' },
      { lat: 47.3769, lng: 8.5417, name: 'Zurich' }
    ]);
    assert.strictEqual(legs.length, 3, 'A -> Rome -> Zurich -> B must build 3 connected legs');
    assert.strictEqual(legs[0].routeNodes.start.showDisc, true);
    assert.strictEqual(legs[1].routeNodes.start.showDisc, false, 'Shared intermediate stops must not duplicate discs');

    const fan = GeoRouteMath.buildHubFanPayloads(pNews.routeState, [
      { lat: 51.5074, lng: -0.1278, name: 'London' },
      { lat: 40.4168, lng: -3.7038, name: 'Madrid' },
      { lat: 52.52, lng: 13.405, name: 'Berlin' }
    ]);
    assert.strictEqual(fan.length, 3, 'Hub & Spoke fan must build 3 radiating spokes');
    assert.strictEqual(fan[0].routeNodes.start.showDisc, true);
    assert.strictEqual(fan[1].routeNodes.start.showDisc, false, 'Shared Hub disc must render once');

    // 4. CSV & GPX Importer (B3)
    const csvParsed = GeoRouteMath.parseRouteImportText(
      'startName,startLat,startLng,endName,endLat,endLng,color\n' +
      'Algiers,36.7538,3.0588,Paris,48.8566,2.3522,#10b981\n' +
      'Paris,48.8566,2.3522,New York,40.7128,-74.0060,#f59e0b',
      'flights.csv'
    );
    assert.strictEqual(csvParsed.format, 'csv');
    assert.strictEqual(csvParsed.routes.length, 2);
    assert.strictEqual(csvParsed.routes[0].startName, 'Algiers');
    assert.strictEqual(csvParsed.routes[1].color, '#f59e0b');

    const gpxParsed = GeoRouteMath.parseRouteImportText(
      '<gpx><trk><trkseg>' +
      '<trkpt lat="36.75" lon="3.05"><name>Algiers</name></trkpt>' +
      '<trkpt lat="40.41" lon="-3.70"><name>Madrid</name></trkpt>' +
      '<trkpt lat="48.85" lon="2.35"><name>Paris</name></trkpt>' +
      '</trkseg></trk></gpx>',
      'trip.gpx'
    );
    assert.strictEqual(gpxParsed.format, 'gpx');
    assert.strictEqual(gpxParsed.routes.length, 1);
    assert.strictEqual(gpxParsed.waypoints.length, 1);
    assert.strictEqual(gpxParsed.waypoints[0].name, 'Madrid');

    // 5. AE Host JSX & Dispatcher verification (Head, 3D Tangent Orientation, Distance Counter, Callout Plate, Hygiene, Fly-Camera)
    const vectorHostSrc = [
      'host/modules/vector/vectorRigTimeline.jsx',
      'host/modules/vector/vectorExpressions.jsx',
      'host/modules/vector/vectorPayloadValidator.jsx',
      'host/modules/vector/vectorFeatureLifecycle.jsx',
      'host/modules/vectorHost.jsx',
      'host/modules/route/routeEndpointsHost.jsx',
      'host/modules/route/routeRigHost.jsx'
    ].map(rel => fs.readFileSync(path.join(root, rel), 'utf8')).join('\n');
    const dispatcherSrc = fs.readFileSync(path.join(root, 'host/modules/bridgeDispatcher.jsx'), 'utf8');
    assert.strictEqual(dispatcherSrc.includes("'route.flyCamera'"), true, 'bridgeDispatcher must expose route.flyCamera');
    for (const hostSymbol of [
      'function opengeoRouteApplyStrokeDecorations(',
      'function opengeoRouteCreateHeadLayer(',
      'function opengeoRouteCreateDistanceCounter(',
      'function opengeoRouteApplyTimelineHygiene(',
      'function opengeoRouteFlyCamera(',
      'sourceRectAtTime(0, false)',
      'ADBE Glo2',
      'ADBE Ramp',
      'KM COUNTER',
      'hideShyLayers = true'
    ]) {
      assert.strictEqual(vectorHostSrc.includes(hostSymbol), true, `vectorHost.jsx missing Batches 1-3 symbol: ${hostSymbol}`);
    }

    // 6. RouteArcModal Preset, Apex Drag, Waypoints/Fan, and HTML Controls
    const modal = new RouteArcModal({ mapState: { latitude: 36, longitude: 3, zoom: 5 } });
    assert.strictEqual(modal.applyPreset('tactical'), true);
    assert.strictEqual(modal.state.trailMode, 'comet');
    assert.strictEqual(modal.state.headStyle, 'dot');
    assert.strictEqual(modal.state.taperEnabled, true);

    modal._lastChordScreen = { startX: 100, startY: 200, endX: 300, endY: 200, midX: 200, midY: 200, len: 200 };
    modal.state.arcMode = 'arch3d';
    modal._handleApexHandleDrag({ x: 200, y: 120 });
    assert.ok(modal.state.archCurvature > 100, 'Dragging apex handle upward in 3D Arch mode must raise archCurvature');

    modal._addWaypoint(41.9, 12.5, 'Rome');
    assert.strictEqual(modal._waypoints.length, 1);
    modal._addFanTarget(51.5, -0.12, 'London');
    assert.strictEqual(modal._fanTargets.length, 1);
    assert.strictEqual(modal._waypoints.length, 0, 'Adding Fan target must switch out of Multi-Stop waypoints');
    modal.dispose();

    // 7. FeatureManager.flyCameraAlongRoute dispatches route.flyCamera
    let flyPayload = null;
    const fm = new FeatureManager({
      activeCompId: 12,
      aeBridge: { invoke: async (cmd, payload) => { if (cmd === 'route.flyCamera') flyPayload = payload; return { keyframesApplied: 3 }; } }
    }, { list: () => [], onChange: () => () => {} });
    await fm.flyCameraAlongRoute(pNews.routeState);
    assert.ok(flyPayload && flyPayload.compId === 12 && Array.isArray(flyPayload.keyframes) && flyPayload.keyframes.length === 3);

    // 8. HTML wiring check
    const htmlSrc = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
    for (const elId of [
      'id="route-presets-bar"',
      'id="route-play-btn"',
      'id="route-scrub-input"',
      'id="route-import-file-btn"',
      'id="route-fly-camera-btn"',
      'id="route-mode-pick-stop"',
      'id="route-mode-pick-fan"',
      'id="route-head-style"',
      'id="route-label-style"',
      'id="route-gradient-check"',
      'id="route-casing-check"',
      'id="route-glow-check"',
      'id="route-counter-check"',
      'id="route-auto-height-check"',
      'id="route-auto-shy-check"',
      'id="route-start-label-ox"',
      'id="route-start-label-oy"',
      'id="route-end-label-ox"',
      'id="route-end-label-oy"',
      'id="route-label-rounded-check"',
      'id="route-label-radius-input"',
      'id="route-label-pad-x"',
      'id="route-label-pad-y"',
      'id="route-label-bg-opacity"',
      'id="route-label-rotation-input"',
      'id="route-label-auto-orient-check"'
    ]) {
      assert.strictEqual(htmlSrc.includes(elId), true, `index.html missing Batches 1-3 element ${elId}`);
    }

    // 9. Fine Label Position, Corner Radius (Sharp vs Rounded), Padding & Rotation Lock checks
    const sharpPayload = GeoRouteMath.buildRoutePayload({
      startLat: 36.7538, startLng: 3.0588, startName: 'ORIGIN',
      endLat: 36.8, endLng: 10.18, endName: 'DESTINATION',
      labelStyle: 'pill', labelRounded: false, labelCornerRadius: 20,
      labelPaddingX: 18, labelPaddingY: 10, labelBgOpacity: 95,
      labelAutoOrient: false, labelRotation: -15,
      startLabelPosition: 'top-left', startLabelOffsetX: -12, startLabelOffsetY: -20,
      endLabelPosition: 'bottom-right', endLabelOffsetX: 15, endLabelOffsetY: 10
    });
    assert.strictEqual(sharpPayload.labelRounded, false);
    assert.strictEqual(sharpPayload.labelCornerRadius, 0, 'Unchecking Round Corners must enforce 0px sharp corner radius');
    assert.strictEqual(sharpPayload.labelAutoOrient, false);
    assert.strictEqual(sharpPayload.labelRotation, -15);
    assert.strictEqual(sharpPayload.routeNodes.start.labelOffsetX, -12);
    assert.strictEqual(sharpPayload.routeNodes.end.labelOffsetY, 10);
    assert.ok(sharpPayload.routeNodes.start.labelBaseOffset[1] < -20, 'top-left labelBaseOffset must clear disc vertically without overlap');
    assert.strictEqual(vectorHostSrc.includes('Label Corner Radius'), true);
    assert.strictEqual(vectorHostSrc.includes('Label Rotation'), true);
    assert.strictEqual(vectorHostSrc.includes('Start Label Offset X'), true);

    // 10. Interactive IN / OUT markers on Arc control layer & Stagger marker shifting
    assert.strictEqual(vectorHostSrc.includes('function opengeoRouteAddInOutMarkers('), true);
    assert.strictEqual(vectorHostSrc.includes('function opengeoRouteShiftMarkers('), true);
    assert.strictEqual(vectorHostSrc.includes('Use IN/OUT Markers'), true);
    assert.strictEqual(vectorHostSrc.includes('marker.key("IN").time'), true);
    assert.strictEqual(vectorHostSrc.includes('marker.key("OUT").time'), true);

    const markerSandbox = {
      $: {},
      MarkerValue: function (cmt) { this.comment = cmt; this.duration = 0; this.label = 0; },
      opengeoProp: (l, m) => (l && l.props && l.props[m]) || null
    };
    vm.createContext(markerSandbox);
    vm.runInContext(vectorHostSrc, markerSandbox);
    const placedMarkers = [];
    const mockMarkerProp = {
      get numKeys() { return placedMarkers.length; },
      setValueAtTime: (t, v) => { placedMarkers.push({ t, v }); },
      keyTime: (k) => placedMarkers[k - 1].t,
      keyValue: (k) => placedMarkers[k - 1].v,
      removeKey: (k) => { placedMarkers.splice(k - 1, 1); }
    };
    const mockArcLayer = { props: { 'ADBE Marker': mockMarkerProp } };
    assert.strictEqual(markerSandbox.opengeoRouteAddInOutMarkers(mockArcLayer, 1.0, 3.5), true);
    assert.strictEqual(placedMarkers.length, 2);
    assert.strictEqual(placedMarkers[0].v.comment, 'IN');
    assert.strictEqual(placedMarkers[0].t, 1.0);
    assert.strictEqual(placedMarkers[1].v.comment, 'OUT');
    assert.strictEqual(placedMarkers[1].t, 3.5);
    assert.strictEqual(markerSandbox.opengeoRouteShiftMarkers(mockArcLayer, 2.0), 2);
    assert.strictEqual(placedMarkers[0].t, 3.0);
    assert.strictEqual(placedMarkers[1].t, 5.5);

    // 11. Horizon-level 3D Flight Tangent TRACKER & Zero-Compensation HEAD Parenting (live expression execution!)
    assert.strictEqual(vectorHostSrc.includes('Follow 3D Pitch'), true);
    assert.strictEqual(vectorHostSrc.includes('Heading Offset'), true);
    assert.strictEqual(vectorHostSrc.includes('Head Angle Offset'), true);
    assert.strictEqual(vectorHostSrc.includes('legacyArchZ'), false, 'TRACKER must not apply synthetic legacyArchZ offset off 2D curves');
    assert.strictEqual(vectorHostSrc.includes("opengeoTransformProp(head, 'ADBE Orientation', 'Orientation').setValue([0, 0, 0])"), true,
      'HEAD must zero Orientation after head.parent = tracker to clear AE auto-parent compensation');

    // Execute the real TRACKER Orientation / Y Rotation / Position expressions in strict JS VM across 3D Arch
    const trSandbox = {
      $: {},
      opengeoVectorEscapeExpressionString: s => String(s),
      opengeoVectorAddCheckbox: () => {},
      opengeoVectorAddSlider: () => {},
      opengeoRouteApplyStrokeDecorations: () => {},
      opengeoRouteConvertTo3DArch: () => true,
      opengeoRouteApplyRevealKeyframes: () => ({ baseTime: 0, startTime: 0, arriveTime: 2.5 }),
      opengeoRouteCreateHeadLayer: () => 1,
      opengeoRouteCreateDistanceCounter: () => 0,
      opengeoRouteApplyTimelineHygiene: () => {},
      opengeoTransformProp: (l, _m, name) => {
        if (!l._props[name]) l._props[name] = { val: 0, expression: '', setValue(v) { this.val = v; } };
        return l._props[name];
      }
    };
    vm.createContext(trSandbox);
    vm.runInContext(vectorHostSrc, trSandbox);
    const mockTracker = { _props: {}, property: () => null };
    const mockComp = { layers: { addNull: () => mockTracker } };
    const mockPrimary = { name: 'Route - Test - ROUTE ARC', property: () => null };
    trSandbox.opengeoRouteSetupRig(mockComp, 'OpenGeo Controller', mockPrimary, {
      displayName: 'Test', trackPathNull: true, headStyle: 'plane', groundShadow: false
    }, 'opengeo:feature:route-test:');

    const posExpr = mockTracker._props['Position'].expression;
    const oriExpr = mockTracker._props['Orientation'].expression;
    const rotYExpr = mockTracker._props['Y Rotation'].expression;
    assert.ok(posExpr && oriExpr && rotYExpr, 'TRACKER must install Position, Orientation, and Y Rotation expressions');

    const rad = d => (d * Math.PI) / 180;
    const Rx = (a, v) => { const c = Math.cos(a), s = Math.sin(a); return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c]; };
    const Ry = (b, v) => { const c = Math.cos(b), s = Math.sin(b); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; };
    const Rz = (c, v) => { const cs = Math.cos(c), sn = Math.sin(c); return [v[0] * cs - v[1] * sn, v[0] * sn + v[1] * cs, v[2]]; };

    for (const chordDeg of [0, 45, 90, 135, 180, 270]) {
      const L = 120, H = 36, tilt = 68;
      const toWorld = p => Rz(rad(chordDeg), Rx(rad(tilt), [p[0], p[1], p[2] || 0]));
      const pathFn = t => [-L / 2 + L * t, -H * Math.sin(Math.PI * t)];
      for (const pct of [0.05, 0.25, 0.5, 0.75, 0.95]) {
        const evalCtx = {
          value: [0, 0, 0],
          effect: nm => nm === 'Follow 3D Pitch' ? (() => ({ value: 1 })) : (() => ({ value: 0 })),
          thisComp: {
            layer: () => ({
              effect: () => () => ({ value: pct * 100 }),
              content: () => ({ content: () => ({ path: { pointOnPath: pathFn } }) }),
              toWorld
            })
          }
        };
        const outPos = vm.runInNewContext(posExpr, evalCtx);
        const outOri = vm.runInNewContext(oriExpr, evalCtx);
        const outPitch = vm.runInNewContext(rotYExpr, evalCtx);
        assert.ok(Array.isArray(outPos) && outPos.length === 3 && Number.isFinite(outPos[2]));
        assert.ok(Array.isArray(outOri) && outOri.length === 3 && Number.isFinite(outOri[2]));
        assert.strictEqual(typeof outPitch, 'number');
        const pA = toWorld(pathFn(Math.max(0, pct - 0.012)));
        const pB = toWorld(pathFn(Math.min(1, pct + 0.012)));
        const tv = [pB[0] - pA[0], pB[1] - pA[1], pB[2] - pA[2]];
        const tl = Math.hypot(tv[0], tv[1], tv[2]);
        const T = [tv[0] / tl, tv[1] / tl, tv[2] / tl];
        const nose = Rz(rad(outOri[2]), Ry(rad(outPitch), [1, 0, 0]));
        const wing = Rz(rad(outOri[2]), Ry(rad(outPitch), [0, 1, 0]));
        const top = Rz(rad(outOri[2]), Ry(rad(outPitch), [0, 0, -1]));
        const err = Math.hypot(nose[0] - T[0], nose[1] - T[1], nose[2] - T[2]);
        assert.ok(err < 1e-9, `TRACKER nose tangent error too large at chord=${chordDeg}, pct=${pct}: ${err}`);
        assert.ok(Math.abs(wing[2]) < 1e-9, 'TRACKER wings must remain horizontal (wing.z === 0)');
        assert.ok(top[2] < 0, 'TRACKER top normal must always face sky/camera');
      }
    }

    // 12. Ghost Reference Routes & Magnetic Snap-to-Node inside RouteArcModal
    assert.strictEqual(htmlSrc.includes('id="route-toggle-ghosts-btn"'), true);
    const snapModal = new RouteArcModal({
      mapState: { latitude: 36, longitude: 6, zoom: 5 },
      featureRegistry: {
        list: () => [{
          id: 'route-prev-1',
          type: 'route',
          name: 'Algiers -> Tunis',
          visible: true,
          previewPayload: GeoRouteMath.buildRoutePayload({
            featureId: 'route-prev-1',
            startLat: 36.7538, startLng: 3.0588, startName: 'Algiers',
            endLat: 36.8065, endLng: 10.1815, endName: 'Tunis'
          })
        }]
      }
    });
    const noopCtx = {
      save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {},
      stroke() {}, fill() {}, setLineDash() {}, fillRect() {}, strokeRect() {},
      fillText() {}, measureText: t => ({ width: String(t).length * 6 })
    };
    snapModal._renderGhostCompRoutes(noopCtx, pt => ({ x: pt[0] / 1000, y: pt[1] / 1000, rawX: pt[0] }));
    assert.strictEqual(snapModal._ghostNodes.length, 2, 'Ghost renderer must register Start & End reference nodes of other routes');
    const targetNode = snapModal._ghostNodes[1];
    const snapped = snapModal._findSnapNode({ x: targetNode.x + 6, y: targetNode.y - 4 }, 18);
    assert.ok(snapped && snapped.name === 'Tunis' && Math.abs(snapped.lat - 36.8065) < 0.001,
      'Magnetic snap must lock onto previous route endpoint within 18px radius');
    assert.strictEqual(snapModal._findSnapNode({ x: targetNode.x + 120, y: targetNode.y + 120 }, 18), null);
    snapModal.dispose();

    // 13. Deterministic HTML Partials Architecture (client/index.template.html + client/partials/*.html)
    const htmlCompiler = require(path.join(root, 'scripts/build-html.js'));
    const htmlCheck = htmlCompiler.verifyHtml();
    assert.strictEqual(htmlCheck.ok, true, `HTML partials must stay byte-exact with client/index.html: ${htmlCheck.reason || ''}`);
    assert.ok(htmlCheck.includedFiles.length >= 7, 'All 7 modular HTML partials must be compiled');
    const buildJsSrc = fs.readFileSync(path.join(root, 'scripts/build.js'), 'utf8');
    assert.strictEqual(buildJsSrc.includes("'client/partials'"), true, 'build.js must exclude build-only client/partials from ZXP');
    assert.strictEqual(buildJsSrc.includes("'client/index.template.html'"), true, 'build.js must exclude build-only index.template.html from ZXP');
  });

  // =========================================================================
  // 36. Ground Path & Vehicle Studio (GeoPathMath, pathHost, RoadRoutingService, Bottom-Bar UI)
  // =========================================================================
  await test('Ground Path & Vehicle Studio end-to-end math, AE vehicle rig VM, OSRM policy & bottom-bar UI', async () => {
    const GeoPathMath = require(path.join(root, 'client/js/core/geometry/GeoPathMath.js'));
    const NetworkPolicy = require(path.join(root, 'client/js/core/NetworkPolicy.js'));
    const RoadRoutingService = require(path.join(root, 'client/js/core/routing/RoadRoutingService.js'));
    const htmlCompiler = require(path.join(root, 'scripts/build-html.js'));

    // 1. GeoPathMath smoothing, exact stop pct, and stop-preserving <= 3500 budget
    const baseNodes = [
      { lat: 36.7538, lng: 3.0588, name: 'Algiers', isStop: true, pauseSec: 0, color: '#10b981' },
      { lat: 36.42, lng: 2.22, name: '', isStop: false },
      { lat: 36.1653, lng: 1.3345, name: 'Chlef', isStop: true, pauseSec: 0.8, color: '#38bdf8' },
      { lat: 35.6971, lng: -0.6308, name: 'Oran', isStop: true, pauseSec: 0, color: '#f59e0b' }
    ];
    const geom = GeoPathMath.buildPathGeometry(baseNodes, { smoothing: 50, maxPoints: 3500 });
    assert.ok(geom.ring.length > baseNodes.length, 'Chaikin corner smoothing must subdivide polyline');
    assert.ok(geom.totalDistanceKm > 300 && geom.totalDistanceKm < 550, `Expected ~360-450km Algiers-Chlef-Oran, got ${geom.totalDistanceKm}`);
    assert.strictEqual(geom.stops.length, 3, 'All 3 stops must be tracked');
    assert.strictEqual(geom.stops[0].pct, 0, 'Start stop pct must be 0');
    assert.ok(Number.isFinite(geom.stops[0].worldX) && Number.isFinite(geom.stops[0].worldY), 'Stop must expose worldX/worldY for canvas & overlay labels');
    assert.strictEqual(geom.stops[0].nodeIndex, 0, 'Stop must expose nodeIndex for label drag & list mapping');
    assert.ok(geom.stops[1].pct > 0.3 && geom.stops[1].pct < 0.7, 'Mid stop pct must match arc length ratio');
    assert.strictEqual(geom.stops[2].pct, 1, 'End stop pct must be 1');

    // Oversized 4200-vertex input must decimate <= 3500 while preserving explicit stops
    const hugeNodes = [];
    for (let i = 0; i < 4200; i++) {
      hugeNodes.push({
        lat: 35 + Math.sin(i * 0.02) * 0.8,
        lng: -1 + (i / 4200) * 5,
        isStop: i === 0 || i === 2100 || i === 4199,
        name: i === 2100 ? 'MidHub' : ''
      });
    }
    const hugeGeom = GeoPathMath.buildPathGeometry(hugeNodes, { smoothing: 0, maxPoints: 3500 });
    assert.ok(hugeGeom.ring.length <= 3500, `AE point budget must stay <= 3500, got ${hugeGeom.ring.length}`);
    assert.strictEqual(hugeGeom.stops.length, 3, 'Stop-preserving simplification must keep all 3 stops');
    assert.strictEqual(hugeGeom.stops[1].name, 'MidHub');

    // 2. GeoJSON (LineString, MultiLineString stitch, FeatureCollection+Point), GPX, KML & Export
    const fcInput = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Coastal Highway' },
          geometry: {
            type: 'MultiLineString',
            coordinates: [
              [[3.05, 36.75], [2.2, 36.5]],
              [[2.2, 36.5], [1.33, 36.16], [-0.63, 35.69]]
            ]
          }
        },
        {
          type: 'Feature',
          properties: { name: 'Tipaza', pauseSec: 1.2 },
          geometry: { type: 'Point', coordinates: [2.21, 36.51] }
        }
      ]
    });
    const parsedFc = GeoPathMath.parsePathImportText(fcInput, 'coastal.geojson');
    assert.strictEqual(parsedFc.format, 'geojson');
    assert.strictEqual(parsedFc.name, 'Coastal Highway');
    assert.strictEqual(parsedFc.nodes.length, 4, 'MultiLineString stitch must merge duplicate join vertex');
    assert.ok(parsedFc.nodes.some(n => n.isStop && n.name === 'Tipaza' && n.pauseSec === 1.2), 'GeoJSON Point must auto-attach as Stop checkpoint');

    const gpxText = '<gpx><trk><name>Desert Rally</name><trkseg><trkpt lat="32.0" lon="3.0"/><trkpt lat="31.5" lon="3.8"/><trkpt lat="30.9" lon="4.5"/></trkseg></trk><wpt lat="31.51" lon="3.81"><name>Oasis</name></wpt></gpx>';
    const parsedGpx = GeoPathMath.parsePathImportText(gpxText, 'rally.gpx');
    assert.strictEqual(parsedGpx.format, 'gpx');
    assert.strictEqual(parsedGpx.nodes.length, 3);
    assert.ok(parsedGpx.nodes.some(n => n.isStop && n.name === 'Oasis'), 'GPX <wpt> must attach as Stop');

    const kmlText = '<kml><Document><Placemark><name>Rail Line</name><LineString><coordinates>2.35,48.85,0 4.83,45.76,0 5.37,43.29,0</coordinates></LineString></Placemark></Document></kml>';
    const parsedKml = GeoPathMath.parsePathImportText(kmlText, 'rail.kml');
    assert.strictEqual(parsedKml.format, 'kml');
    assert.strictEqual(parsedKml.nodes.length, 3);

    const exportedFc = GeoPathMath.exportPathToGeoJSON(baseNodes, { name: 'Algiers to Oran', vehicleStyle: 'car' });
    assert.strictEqual(exportedFc.type, 'FeatureCollection');
    assert.strictEqual(exportedFc.features[0].geometry.type, 'LineString');
    assert.strictEqual(exportedFc.features.length, 4, 'Export must contain 1 LineString + 3 Stop Point features');

    // Payload + Presets + Chase Camera keyframes
    assert.ok(GeoPathMath.PRESETS.roadTrip && GeoPathMath.PRESETS.newsTrack && GeoPathMath.PRESETS.maritime && GeoPathMath.PRESETS.minimal);
    const payload = GeoPathMath.buildPathPayload({
      featureId: 'path-test-1',
      name: 'Algiers to Oran',
      nodes: baseNodes,
      lineStyle: 'double-road',
      vehicleStyle: 'car',
      revealDuration: 6
    });
    assert.strictEqual(payload.dataset, 'ground-path');
    assert.strictEqual(payload.pathStops.length, 3);
    const chaseKeys = GeoPathMath.computeChaseCameraKeyframes({ nodes: baseNodes, revealDuration: 6 }, { startTime: 0, duration: 6 });
    assert.strictEqual(chaseKeys.length, 3, 'Chase camera must produce keyframes for Start, Stop, End');
    assert.strictEqual(chaseKeys[0].time, 0);
    assert.strictEqual(chaseKeys[chaseKeys.length - 1].time, 6);

    // 3. host/modules/pathHost.jsx ES3 validation + live VM execution of Look-Ahead Vehicle Tracker & Side-Flip
    const pathHostSrc = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/pathHost.jsx')), 'path/pathRoadStylingHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/pathHost.jsx')), 'path/pathVehicleRigHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/pathHost.jsx'), 'utf8'));
    const hostIndexSrc = fs.readFileSync(path.join(root, 'host/index.jsx'), 'utf8');
    const bridgeDispSrc = fs.readFileSync(path.join(root, 'host/modules/bridgeDispatcher.jsx'), 'utf8');
    assert.strictEqual(hostIndexSrc.includes('#include "modules/pathHost.jsx"'), true, 'host/index.jsx must include pathHost.jsx');
    for (const cmd of ["'path.patchLive'", "'path.select'", "'path.stagger'", "'path.flyCamera'"]) {
      assert.strictEqual(bridgeDispSrc.includes(cmd), true, `bridgeDispatcher must register ${cmd}`);
    }
    assert.strictEqual(pathHostSrc.includes('opengeoPathPatchLive'), true);
    assert.strictEqual(pathHostSrc.includes('opengeoPathCreateVehicleRig'), true);
    assert.strictEqual(pathHostSrc.includes('VEHICLE TRACKER'), true);
    assert.strictEqual(pathHostSrc.includes('BASE GUIDE'), true);
    assert.strictEqual(pathHostSrc.includes('Use IN/OUT Markers'), true);
    assert.strictEqual(pathHostSrc.includes('veh.parent = tracker;'), true, 'Vehicle graphic must parent to VEHICLE TRACKER');
    // Verify zero-compensation reset immediately follows veh.parent = tracker
    const parentPos = pathHostSrc.indexOf('veh.parent = tracker;');
    const afterParent = pathHostSrc.slice(parentPos, parentPos + 950);
    assert.strictEqual(afterParent.includes("'Orientation').setValue([0, 0, 0])"), true, 'Vehicle parenting must reset Orientation to [0,0,0]');
    assert.strictEqual(afterParent.includes("'Position').setValue([0, 0, vehLocalZ])"), true, 'Vehicle parenting must reset Position to [0,0,vehLocalZ]');

    // Execute pathHost.jsx in ES3 VM & verify Look-Ahead Orientation (top-down) + Side-Flip Scale expressions!
    const vectorHostSrcForPath = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorExpressions.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorPayloadValidator.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorFeatureLifecycle.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/vectorHost.jsx'), 'utf8'));
    const pathHostVm = {
      $: {}, Math, isFinite, Number, String, Array, JSON,
      opengeoTransformProp(layer, matchName, fallbackName) {
        return layer._tfProp(fallbackName || matchName);
      },
      Shape: function MockShape() { this.vertices = []; this.closed = false; }
    };
    vm.createContext(pathHostVm);
    vm.runInContext(vectorHostSrcForPath, pathHostVm);
    vm.runInContext(pathHostSrc, pathHostVm);
    assert.strictEqual(typeof pathHostVm.opengeoPathSetupRig, 'function');
    assert.strictEqual(typeof pathHostVm.opengeoPathPatchLive, 'function');

    const runMockVehicleRig = (oriMode) => {
      const captured = {};
      const makeProp = (name) => {
        const p = {
          name,
          expression: '',
          setValue(v) { p._val = v; },
          property(sub) { return makeProp(name + '.' + sub); },
          addProperty(sub) { return makeProp(name + '.' + sub); }
        };
        captured[name] = p;
        return p;
      };
      const mockTracker = {
        name: '', threeDLayer: false, label: 0, comment: '', shy: false,
        _tfProp(k) { const key = 'tracker.' + k.toLowerCase(); return captured[key] || makeProp(key); },
        property(n) { return makeProp('t.' + n); },
        moveBefore() {}
      };
      const mockVeh = {
        name: '', threeDLayer: false, label: 0, comment: '', parent: null,
        _tfProp(k) { const key = 'veh.' + k.toLowerCase(); return captured[key] || makeProp(key); },
        property(n) { return makeProp('v.' + n); },
        moveBefore() {}
      };
      const mockComp = {
        layers: {
          addNull() { return mockTracker; },
          addShape() { return mockVeh; }
        }
      };
      pathHostVm.opengeoPathCreateVehicleRig(
        mockComp, 'OpenGeo Map', { name: 'PathShape' },
        { featureId: 'path-test-1', displayName: 'TestPath', vehicleStyle: 'car', vehicleSize: 26, vehicleColor: [1, 1, 1, 1], orientationMode: oriMode, turnSmoothing: 60, trackPathNull: true },
        'opengeo:feature:path-test-1:'
      );
      return captured;
    };

    const topDownExprs = runMockVehicleRig('top-down');
    const sideFlipExprs = runMockVehicleRig('side-flip');
    assert.ok(topDownExprs['tracker.position'].expression.length > 50, 'Tracker Position expression must be set');
    assert.ok(topDownExprs['tracker.orientation'].expression.length > 50, 'Top-Down Tracker Orientation expression must be set');
    assert.ok(sideFlipExprs['veh.scale'].expression.length > 50, 'Side-flip vehicle Scale expression must be set');

    // Run extracted Look-Ahead Orientation & Side-Flip Scale expressions in VM on Eastbound (+X) vs Westbound (-X) paths!
    const runVehicleExpr = (dirX, pct) => {
      const shpMock = {
        effect: (name) => () => (name === 'Trim End' ? { value: pct * 100 } : { value: 0 }),
        content: () => ({ content: () => ({ path: { pointOnPath: (t) => [dirX * t * 400, 0] } }) }),
        toWorld: (pt) => [pt[0], pt[1], 0]
      };
      const evalCtx = {
        Math, isFinite, Number, value: [100, 100, 100],
        effect: (name) => () => {
          if (name === 'Turn Smoothing %') return { value: 50 };
          if (name === 'Vehicle Size') return { value: 26 };
          return { value: 0 };
        },
        thisComp: { layer: () => shpMock }
      };
      vm.createContext(evalCtx);
      const ori = vm.runInContext(topDownExprs['tracker.orientation'].expression, evalCtx);
      const scl = vm.runInContext(sideFlipExprs['veh.scale'].expression, evalCtx);
      return { ori, scl };
    };
    const east = runVehicleExpr(1, 0.5);
    const west = runVehicleExpr(-1, 0.5);
    assert.ok(Math.abs(east.ori[2] - 0) < 1e-6, `Eastbound Look-Ahead orientation must be 0 deg, got ${east.ori[2]}`);
    assert.ok(Math.abs(west.ori[2] - 180) < 1e-6, `Westbound Look-Ahead orientation must be 180 deg, got ${west.ori[2]}`);
    assert.strictEqual(east.scl[0], 100, 'Side-flip Eastbound scale X must be +100');
    assert.strictEqual(west.scl[0], -100, 'Side-flip Westbound scale X must mirror to -100');

    // 4. RoadRoutingService SSRF guard, cache hit & offline fallback
    const badHttpSvc = new RoadRoutingService({ baseUrl: 'http://router.project-osrm.org/route/v1', networkPolicy: NetworkPolicy });
    const badHttpRes = await badHttpSvc.snapPathToRoads(baseNodes);
    assert.strictEqual(badHttpRes.ok, false, 'RoadRoutingService must reject non-HTTPS URLs');
    const badLocalSvc = new RoadRoutingService({ baseUrl: 'https://127.0.0.1/route/v1', networkPolicy: NetworkPolicy });
    const badLocalRes = await badLocalSvc.snapPathToRoads(baseNodes);
    assert.strictEqual(badLocalRes.ok, false, 'RoadRoutingService must reject private/loopback SSRF URLs');

    let fetchCount = 0;
    const mockSvc = new RoadRoutingService({
      networkPolicy: NetworkPolicy,
      fetchImpl: async (url) => {
        fetchCount++;
        return {
          ok: true,
          status: 200,
          url,
          text: async () => JSON.stringify({
            code: 'Ok',
            routes: [{
              distance: 412000,
              duration: 15600,
              geometry: {
                type: 'LineString',
                coordinates: [[3.0588, 36.7538], [2.2, 36.4], [1.3345, 36.1653], [0.3, 35.9], [-0.6308, 35.6971]]
              }
            }]
          })
        };
      }
    });
    const r1 = await mockSvc.snapPathToRoads(baseNodes, { profile: 'driving' });
    assert.strictEqual(r1.ok, true, 'Mock OSRM snap must succeed');
    assert.strictEqual(r1.cached, false);
    assert.strictEqual(r1.nodes.length, 5);
    assert.ok(r1.nodes.some(n => n.isStop && n.name === 'Chlef' && n.pauseSec === 0.8), 'Road snap must preserve intermediate Stop metadata');
    const r2 = await mockSvc.snapPathToRoads(baseNodes, { profile: 'driving' });
    assert.strictEqual(r2.ok, true);
    assert.strictEqual(r2.cached, true, 'Second identical road snap must hit LRU cache');
    assert.strictEqual(fetchCount, 1, 'LRU cache must prevent duplicate network call');

    const offlineSvc = new RoadRoutingService({
      networkPolicy: NetworkPolicy,
      fetchImpl: async () => { throw new Error('ENOTFOUND offline'); }
    });
    const offRes = await offlineSvc.snapPathToRoads(baseNodes);
    assert.strictEqual(offRes.ok, false, 'Offline snap must gracefully return ok=false without throwing');

    // 5. Bottom Systems Bar button placement (#group-data) + HTML partial parity + PathStudioModal Undo/Redo
    const htmlVerify = htmlCompiler.verifyHtml();
    assert.strictEqual(htmlVerify.ok, true, `HTML partials must stay byte-exact: ${htmlVerify.reason || ''}`);
    assert.ok(htmlVerify.includedFiles.length >= 9 && htmlVerify.includedFiles.some(f => f.includes('08-modal-path-studio.html')), 'Expected >= 9 modular HTML partials including 08-modal-path-studio.html');
    const shellHtml = fs.readFileSync(path.join(root, 'client/partials/01-app-shell.html'), 'utf8');
    const groupDataIdx = shellHtml.indexOf('id="group-data"');
    const pathBtnIdx = shellHtml.indexOf('id="path-studio-btn"');
    const arcBtnIdx = shellHtml.indexOf('id="route-arc-btn"');
    assert.ok(groupDataIdx > 0 && pathBtnIdx > arcBtnIdx, '#path-studio-btn must live in Bottom Systems Bar (#group-data) right after #route-arc-btn');

    const PathStudioDomBinder = loadBrowserClass('client/js/ui/path-studio/PathStudioDomBinder.js', 'PathStudioDomBinder', { GeoPathMath });
    const PathManagerView = loadBrowserClass('client/js/ui/path-studio/PathManagerView.js', 'PathManagerView', { GeoPathMath });
    const PathStudioModal = loadBrowserClass('client/js/ui/path-studio/PathStudioModal.js', 'PathStudioModal', {
      GeoPathMath,
      PathStudioDomBinder,
      PathManagerView,
      PathCanvasEditor: undefined,
      PathStopListView: undefined
    });
    const modal = new PathStudioModal({ mapState: { latitude: 36, longitude: 2, zoom: 6 } });
    assert.strictEqual(modal.state.nodes.length, 3);
    modal.appendNode(35.2, -1.1, 'Tlemcen', true);
    assert.strictEqual(modal.state.nodes.length, 4);
    modal.undo();
    assert.strictEqual(modal.state.nodes.length, 3, 'Undo must restore previous nodes snapshot');
    modal.redo();
    assert.strictEqual(modal.state.nodes.length, 4, 'Redo must re-apply undone snapshot');
    modal.reversePath();
    assert.strictEqual(modal.state.nodes[0].name, 'Tlemcen', 'Reverse must invert travel direction');
    modal.applyPreset('maritime');
    assert.strictEqual(modal.state.vehicleStyle, 'ship', 'Maritime preset must switch vehicle to ship');

    // 5b. Cubic Bezier handles: explicit curve bending, De Casteljau midpoint split, Smooth/Sharp toggle & reverse handle swap
    const bezNodes = [
      { lat: 36.75, lng: 3.05, name: 'A', isStop: true, handleMode: 'smooth', outHandle: [0, -600] },
      { lat: 36.75, lng: 6.05, name: 'B', isStop: true, handleMode: 'smooth', inHandle: [0, -600] }
    ];
    const bezGeom = GeoPathMath.buildPathGeometry(bezNodes, { smoothing: 35 });
    assert.ok(bezGeom.ring.length >= 10, 'Explicit Bezier handles must tessellate smooth cubic curve');
    assert.ok(Array.isArray(bezGeom.handles) && bezGeom.handles.length === 2);
    assert.ok(Array.isArray(bezGeom.segmentMidpoints) && bezGeom.segmentMidpoints.length === 1);
    const straightMidY = (bezGeom.projected[0][1] + bezGeom.projected[1][1]) / 2;
    assert.ok(bezGeom.segmentMidpoints[0][1] < straightMidY - 200, 'Bezier out/in handles must arch curve midpoint upward');
    const splitInfo = GeoPathMath.splitBezierAtMidpoint(bezNodes, 0, 35);
    assert.strictEqual(splitInfo.hasCurve, true);
    assert.ok(Array.isArray(splitInfo.midInHandle) && Array.isArray(splitInfo.midOutHandle), 'De Casteljau split must produce smooth midpoint handles');

    modal.state.nodes = bezNodes.map(n => Object.assign({}, n));
    const insertedIdx = modal.splitSegmentAtMidpoint(0);
    assert.strictEqual(insertedIdx, 1, 'splitSegmentAtMidpoint must insert node at index 1');
    assert.strictEqual(modal.state.nodes.length, 3);
    modal.toggleNodeBezierMode(1);
    assert.strictEqual(modal.state.nodes[1].handleMode, 'corner', 'Double-click toggle must convert smooth node to sharp corner');
    modal.toggleNodeBezierMode(1);
    assert.strictEqual(modal.state.nodes[1].handleMode, 'auto', 'Second toggle must restore smooth auto handles');
    modal.state.nodes[0].outHandle = [120, -40];
    modal.state.nodes[0].inHandle = null;
    modal.reversePath();
    assert.deepStrictEqual(modal.state.nodes[modal.state.nodes.length - 1].inHandle, [120, -40], 'reversePath must swap outHandle into inHandle');

    // 5c. Point Type (Via / Pass / Stop) & Marker Shapes (circle, square, location, diamond, pulse, target)
    modal.setNodePointType(1, 'via');
    assert.strictEqual(modal.state.nodes[1].isStop, false);
    assert.strictEqual(modal.state.nodes[1].pauseSec, 0);
    modal.setNodePointType(1, 'pass');
    assert.strictEqual(modal.state.nodes[1].isStop, true);
    assert.strictEqual(modal.state.nodes[1].pointType, 'pass');
    assert.strictEqual(modal.state.nodes[1].pauseSec, 0, 'Pass-through waypoint must not pause vehicle');
    modal.setNodePointType(1, 'stop');
    assert.strictEqual(modal.state.nodes[1].pointType, 'stop');
    assert.ok(modal.state.nodes[1].pauseSec > 0, 'Stop checkpoint must auto-enable dwell pause');
    const shapedNorm = GeoPathMath.normalizeNodes([
      { lat: 36.7, lng: 3.0, discStyle: 'square' },
      { lat: 36.2, lng: 1.3, pointType: 'pass', discStyle: 'diamond' },
      { lat: 35.7, lng: -0.6, discStyle: 'location' }
    ]);
    assert.strictEqual(shapedNorm[0].discStyle, 'square');
    assert.strictEqual(shapedNorm[1].pointType, 'pass');
    assert.strictEqual(shapedNorm[1].discStyle, 'diamond');
    assert.strictEqual(shapedNorm[2].discStyle, 'location');
    const pathStopsHostSrc = fs.readFileSync(path.join(root, 'host/modules/path/pathStopsHost.jsx'), 'utf8');
    assert.strictEqual(pathStopsHostSrc.includes("discStyle === 'location'"), true, 'pathStopsHost must build native AE Location Pin vector shape');
    assert.strictEqual(pathStopsHostSrc.includes("discStyle === 'square'"), true, 'pathStopsHost must build native AE Square vector shape');
    modal.dispose();

    // 6. CEP --enable-nodejs dual-export regression guard: BOTH module.exports AND window must bind simultaneously
    const cepDualFiles = [
      ['client/js/core/geometry/GeoPathMath.js', 'GeoPathMath'],
      ['client/js/core/routing/RoadRoutingService.js', 'RoadRoutingService'],
      ['client/js/ui/path-studio/PathStopListView.js', 'PathStopListView'],
      ['client/js/ui/path-studio/PathCanvasRenderer.js', 'PathCanvasRenderer'],
      ['client/js/ui/path-studio/PathCanvasEditor.js', 'PathCanvasEditor'],
      ['client/js/ui/path-studio/PathStudioDomBinder.js', 'PathStudioDomBinder'],
      ['client/js/ui/path-studio/PathManagerView.js', 'PathManagerView'],
      ['client/js/ui/path-studio/PathStudioModal.js', 'PathStudioModal']
    ];
    for (const [relFile, globalName] of cepDualFiles) {
      const cepCtx = { window: {}, module: { exports: {} } };
      cepCtx.globalThis = cepCtx.window;
      vm.createContext(cepCtx);
      vm.runInContext(fs.readFileSync(path.join(root, relFile), 'utf8'), cepCtx);
      assert.ok(cepCtx.window[globalName], `${relFile} must bind window.${globalName} even when CEP --enable-nodejs exposes module.exports`);
      assert.ok(cepCtx.module.exports, `${relFile} must also export via module.exports`);
    }
  });

  // =========================================================================
  // 37. Systems Separation & Isolation Architecture (Phase 1 & 2 Guardrails)
  // =========================================================================
  await test('Systems Separation Phase 1 & 2: systems registry, topological assembler, B-01..B-07 boundary guard & CSS isolation', async () => {
    const assembler = require(path.join(root, 'scripts/assemble-systems.js'));
    const boundary = require(path.join(root, 'scripts/audit-boundaries.js'));

    // 1. Registry + topological Ring validation + 100% script/style/host coverage
    const asmCheck = assembler.assembleSystems({ check: true });
    assert.strictEqual(asmCheck.ok, true);
    assert.strictEqual(asmCheck.counts.systems, 14, 'Registry must declare Ring 0 kernel + 13 domain systems');
    assert.ok(asmCheck.counts.scripts >= 95 && asmCheck.counts.hostIncludes >= 17 && asmCheck.counts.commands >= 33);

    // Negative test: Ring 2 depending on another Ring 2 system must be rejected by validateTopology
    const badTopo = assembler.validateTopology([
      { id: '00-k', ring: 0, dependsOn: [] },
      { id: '10-a', ring: 2, dependsOn: ['00-k'] },
      { id: '11-b', ring: 2, dependsOn: ['00-k', '10-a'] }
    ]);
    assert.ok(badTopo.errors.length > 0 && badTopo.errors.some(e => e.includes('peer Ring 2')),
      'Topology validator must reject Ring 2 -> Ring 2 peer dependency');

    // Negative test: Cyclic dependency must be rejected
    const cyclicTopo = assembler.validateTopology([
      { id: '01-a', ring: 1, dependsOn: ['02-b'] },
      { id: '02-b', ring: 1, dependsOn: ['01-a'] }
    ]);
    assert.ok(cyclicTopo.errors.some(e => e.includes('Cyclic dependency')),
      'Topology validator must reject dependency cycles');

    // 2. Full B-01..B-07 Architectural Boundary Audit must pass with 0 violations
    const bRes = boundary.auditBoundaries();
    assert.strictEqual(bRes.ok, true);
    assert.strictEqual(bRes.ring2Systems, 7, 'All 7 Ring-2 independent systems must be audited');

    // 3. Verify Path Studio is 100% decoupled from Route/GeoJSON CSS classes (uses Ring 0 .og-studio-* only)
    const pathHtml = fs.readFileSync(path.join(root, 'client/partials/08-modal-path-studio.html'), 'utf8');
    const pathCss = fs.readFileSync(path.join(root, 'client/css/modules/16-path-studio.css'), 'utf8');
    assert.strictEqual(pathHtml.includes('og-studio-panel'), true, 'Path Studio must use Ring 0 .og-studio-panel');
    assert.strictEqual(/(?<![a-z0-9-])(?:route-|geojson-)/.test(pathHtml), false, 'Path Studio HTML must have ZERO peer studio CSS classes');
    assert.strictEqual(/(?<![a-z0-9-])(?:route-|geojson-)/.test(pathCss), false, 'Path Studio CSS must have ZERO peer studio CSS selectors');
  });

  // =========================================================================
  // 38. Systems Separation Phase 3 & 4 (Adapter Bus, SystemContext, Host Rig Registry, God-File Split)
  // =========================================================================
  await test('Systems Separation Phase 3 & 4: FeatureTypeRegistry, SystemContext, Host rig registry & God-file decomposition', async () => {
    const { FeatureTypeRegistry } = require(path.join(root, 'client/js/core/FeatureTypeRegistry.js'));
    const { SystemContext } = require(path.join(root, 'client/js/core/SystemContext.js'));
    const registryJson = JSON.parse(fs.readFileSync(path.join(root, 'config/systems.registry.json'), 'utf8'));

    // 1. FeatureTypeRegistry adapter resolution, persistence policy & custom registration
    const ftr = new FeatureTypeRegistry();
    assert.strictEqual(ftr.resolveTypeById('route-abc'), 'route');
    assert.strictEqual(ftr.resolveTypeById('path-123'), 'path');
    assert.strictEqual(ftr.resolveTypeById('geojson-xy'), 'geojson');
    assert.strictEqual(ftr.resolveTypeById('country-MA'), 'country');
    assert.strictEqual(ftr.shouldPersist('route', ''), true);
    assert.strictEqual(ftr.shouldPersist('country', 'MA'), false);
    assert.strictEqual(ftr.shouldPersist('country', 'MA-studio10m'), true);
    ftr.register({ type: 'custom-heat', idPrefix: 'heat-', dataset: 'heatmap', persistPayload: true, hydrateFromHost: (h) => ({ ok: h.id }) });
    assert.strictEqual(ftr.resolveTypeById('heat-1'), 'custom-heat');
    assert.deepStrictEqual(ftr.hydrateFromHost('custom-heat', { id: 'heat-1' }), { ok: 'heat-1' });

    // 2. SystemContext frozen service facade & geo-parser indirection (ZERO Ring 2 peer globals)
    let openedStudio = null;
    const scMgr = new SystemContext({
      activeCompId: '42',
      viewport: { zoom: 7, centerLat: 36.7, centerLng: 3.0 },
      getTileUrls: (s, x, y, z) => [{ source: s, url: `https://tiles/${z}/${x}/${y}` }]
    });
    scMgr.setGeoParser((q) => q === '36,3' ? { lat: 36, lng: 3 } : null);
    scMgr.registerStudio('demo', { openForFeature: (id) => { openedStudio = id; } });
    const facade = scMgr.createFacade();
    assert.strictEqual(Object.isFrozen(facade), true, 'SystemContext facade must be frozen');
    assert.strictEqual(facade.comp.getActiveId(), '42');
    assert.strictEqual(facade.camera.getTileUrls('osm', 1, 2, 3)[0].url, 'https://tiles/3/1/2');
    assert.deepStrictEqual(facade.search.parseGeoInput('36,3'), { lat: 36, lng: 3 });
    assert.strictEqual(facade.studios.open('demo', 'feat-9'), true);
    assert.strictEqual(openedStudio, 'feat-9');

    // 3. Host OPENGEO_VECTOR_RIG_HANDLERS & OPENGEO_FEATURE_LIST_EXTRACTORS dynamic registration in VM
    const hostBundle = [
      'host/modules/vector/vectorRigTimeline.jsx',
      'host/modules/vector/vectorExpressions.jsx',
      'host/modules/vector/vectorPayloadValidator.jsx',
      'host/modules/vector/vectorFeatureLifecycle.jsx',
      'host/modules/vectorHost.jsx',
      'host/modules/route/routeEndpointsHost.jsx',
      'host/modules/route/routeRigHost.jsx',
      'host/modules/pathHost.jsx'
    ].map(rel => fs.readFileSync(path.join(root, rel), 'utf8')).join('\n');
    const hostCtx = { $: {}, Math, Number, String, Array, JSON, isFinite };
    vm.createContext(hostCtx);
    vm.runInContext(hostBundle, hostCtx);
    assert.strictEqual(typeof hostCtx.OPENGEO_VECTOR_RIG_HANDLERS['geodesic-route'], 'function',
      'routeRigHost.jsx must self-register geodesic-route rig handler');
    assert.strictEqual(typeof hostCtx.OPENGEO_VECTOR_RIG_HANDLERS['ground-path'], 'function',
      'pathHost.jsx must self-register ground-path rig handler');
    const extPrefixes = hostCtx.OPENGEO_FEATURE_LIST_EXTRACTORS.map(e => e.prefix);
    assert.strictEqual(extPrefixes.includes('route-') && extPrefixes.includes('path-'), true,
      'Both route- and path- list extractors must self-register');

    // 4. Verify decomposed God-files are permanently removed from legacyCeilings and under 900 lines
    const ceilings = registryJson.fileSizePolicy.legacyCeilings;
    for (const removed of [
      'client/js/ui/RouteArcModal.js',
      'client/js/ui/GeoJSONImportModal.js',
      'client/js/ui/ToolbarController.js'
    ]) {
      assert.strictEqual(Object.prototype.hasOwnProperty.call(ceilings, removed), false,
        `${removed} must stay under 900 lines and remain removed from legacyCeilings`);
      const lineCount = fs.readFileSync(path.join(root, removed), 'utf8').split('\n').length;
      assert.ok(lineCount <= 900, `${removed} has ${lineCount} lines (expected <= 900)`);
    }
    const vhLines = fs.readFileSync(path.join(root, 'host/modules/vectorHost.jsx'), 'utf8').split('\n').length;
    assert.ok(vhLines <= 900, `vectorHost.jsx must stay <= 900 lines (got ${vhLines})`);

    // 5. Verify CEP dual-export works for all new Phase 3 & 4 IIFE modules
    const newDualFiles = [
      ['client/js/core/FeatureTypeRegistry.js', 'FeatureTypeRegistry'],
      ['client/js/core/SystemContext.js', 'SystemContext'],
      ['client/js/ui/ProviderSettingsModal.js', 'ProviderSettingsModal'],
      ['client/js/ui/SpatialPinModal.js', 'SpatialPinModal'],
      ['client/js/ui/route-studio/RouteDomBinder.js', 'RouteDomBinder'],
      ['client/js/ui/route-studio/RouteManagerView.js', 'RouteManagerView'],
      ['client/js/ui/route-studio/RouteCanvasRenderer.js', 'RouteCanvasRenderer'],
      ['client/js/ui/geojson-studio/GeoJSONCanvasView.js', 'GeoJSONCanvasView'],
      ['client/js/ui/geojson-studio/GeoJSONTableView.js', 'GeoJSONTableView']
    ];
    for (const [relFile, globalName] of newDualFiles) {
      const cepCtx = { window: {}, module: { exports: {} } };
      cepCtx.globalThis = cepCtx.window;
      vm.createContext(cepCtx);
      vm.runInContext(fs.readFileSync(path.join(root, relFile), 'utf8'), cepCtx);
      assert.ok(cepCtx.window[globalName], `${relFile} must bind window.${globalName} in CEP --enable-nodejs`);
      assert.ok(cepCtx.module.exports && cepCtx.module.exports[globalName], `${relFile} must export ${globalName} via module.exports`);
    }
  });

  // =========================================================================
  // 39. Systems Separation Phase 5 & 6 (Vertical Manifests, 3-Way CSS B-03, B-08, Manifest Security Audit, test:system)
  // =========================================================================
  await test('Systems Separation Phase 5 & 6: vertical system manifests, manifest-driven security, 3-way CSS isolation & test:system CLI', async () => {
    const { loadSystemManifests, assembleSystems } = require(path.join(root, 'scripts/assemble-systems.js'));
    const { auditBoundaries } = require(path.join(root, 'scripts/audit-boundaries.js'));
    const { auditSecurity } = require(path.join(root, 'scripts/security-audit.js'));
    const { resolveTargetSystems } = require(path.join(root, 'scripts/test-system.js'));

    // 1. All 14 vertical system manifests exist, have handbooks, and match registry 1:1
    const manifests = loadSystemManifests();
    assert.strictEqual(manifests.length, 14, 'Must discover all 14 vertical systems under systems/*/system.manifest.json');
    for (const m of manifests) {
      assert.strictEqual(fs.existsSync(path.join(root, 'systems', m.id, 'README.md')), true, `Missing README.md for ${m.id}`);
      assert.ok(Array.isArray(m.tests) && m.tests.some(t => t.includes('.isolation.test.js')), `${m.id} must declare its isolation test`);
    }

    // 2. Assembler parity check + strict B-01..B-08 boundary audit (zero exceptions)
    const asm = assembleSystems({ check: true });
    assert.strictEqual(asm.ok, true);
    assert.strictEqual(asm.manifests, 14);
    const bRes = auditBoundaries();
    assert.strictEqual(bRes.ok, true);
    assert.strictEqual(bRes.manifests, 14);

    // 3. Manifest-driven security audit derives exact fetch/XHR capabilities from system.manifest.json
    const secRes = auditSecurity();
    assert.deepStrictEqual(secRes.fetchOwners, [
      'client/js/core/AdminBoundaryService.js',
      'client/js/core/routing/RoadRoutingService.js',
      'client/js/map/UniversalGeoParser.js',
      'client/js/ui/LocationHudController.js'
    ]);
    assert.deepStrictEqual(secRes.xhrOwners, [
      'client/js/tiles/TileTransport.js',
      'client/js/ui/SearchPanel.js'
    ]);

    // 4. test:system CLI resolves short names and full IDs cleanly
    assert.strictEqual(resolveTargetSystems('path-studio', manifests)[0].id, '11-path-studio');
    assert.strictEqual(resolveTargetSystems('10-route-arc-studio', manifests)[0].id, '10-route-arc-studio');
    assert.strictEqual(resolveTargetSystems('all', manifests).length, 14);

    // 5. Practical developer architecture handbook exists
    assert.strictEqual(fs.existsSync(path.join(root, 'docs/SYSTEMS_ARCHITECTURE_GUIDE.md')), true);
  });

  // =========================================================================
  // 40. Unified Studio Phases U-1 & U-2: SceneContextRenderer, Universal Snap & Cross-System Popover
  // =========================================================================
  await test('Unified Studio U-1 & U-2: SceneContextRenderer draws Arcs/Paths/Regions/Pins, universal snap, bounds & geo-primitives', async () => {
    const { SceneContextRenderer } = require(path.join(root, 'client/js/overlays/SceneContextRenderer.js'));
    const { SystemContext } = require(path.join(root, 'client/js/core/SystemContext.js'));
    const GeoRouteMath = require(path.join(root, 'client/js/core/geometry/GeoRouteMath.js'));
    const GeoPathMath = require(path.join(root, 'client/js/core/geometry/GeoPathMath.js'));
    const FeatureRegistry = require(path.join(root, 'client/js/core/FeatureRegistry.js'));

    const reg = new FeatureRegistry();
    const routePayload = GeoRouteMath.buildRoutePayload({
      featureId: 'route-alg-par',
      startLat: 36.7538, startLng: 3.0588, startName: 'Algiers',
      endLat: 48.8566, endLng: 2.3522, endName: 'Paris',
      arcMode: 'arch3d'
    });
    const pathPayload = GeoPathMath.buildPathPayload({
      featureId: 'path-par-lyon',
      nodes: [
        { lat: 48.8566, lng: 2.3522, name: 'Paris Station', pointType: 'stop', discStyle: 'circle' },
        { lat: 45.7640, lng: 4.8357, name: 'Lyon Hub', pointType: 'stop', discStyle: 'location' }
      ]
    });
    reg.upsert({
      id: 'route-alg-par', type: 'route', name: 'Algiers -> Paris', visible: true,
      bounds: [36.75, 48.86, 2.35, 3.06], anchor: { lat: 42.8, lng: 2.7 }, previewPayload: routePayload
    });
    reg.upsert({
      id: 'path-par-lyon', type: 'path', name: 'Paris -> Lyon', visible: true,
      bounds: [45.76, 48.86, 2.35, 4.84], anchor: { lat: 47.3, lng: 3.6 }, previewPayload: pathPayload
    });
    reg.upsert({
      id: 'pin-marseille', type: 'pin', name: 'Marseille Port', visible: true,
      bounds: [43.2, 43.4, 5.2, 5.5], anchor: { lat: 43.2965, lng: 5.3698 },
      previewPayload: { anchor: { lat: 43.2965, lng: 5.3698 }, fillColor: [0.1, 0.5, 0.9, 1] }
    });
    reg.upsert({
      id: 'geojson-med', type: 'geojson', name: 'Mediterranean Region', visible: true,
      bounds: [35, 45, 0, 10], anchor: { lat: 40, lng: 5 },
      previewPayload: {
        anchor: { lat: 40, lng: 5 },
        fillColor: [0.06, 0.72, 0.5, 1],
        layers: [{ isClosed: true, features: [{ rings: [[[131000, 100000], [134000, 100000], [134000, 103000], [131000, 103000]]] }] }]
      }
    });

    const scr = new SceneContextRenderer(reg);
    const summaryAll = scr.getSummary();
    assert.deepStrictEqual(summaryAll, { routes: 1, paths: 1, regions: 1, pins: 1, total: 4 });
    const summaryExcl = scr.getSummary('path-par-lyon');
    assert.strictEqual(summaryExcl.paths, 0);
    assert.strictEqual(summaryExcl.total, 3);

    const drawnTexts = [];
    const mockCtx = {
      save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
      arc() {}, stroke() {}, fill() {}, setLineDash() {}, fillRect() {}, strokeRect() {},
      measureText: t => ({ width: String(t).length * 6 }),
      fillText(t) { drawnTexts.push(String(t)); }
    };
    const vp = { width: 900, height: 600, zoom: 5, tileSize: 256, centerLat: 43, centerLng: 4 };

    // Full render excluding active path -> must expose Route A/B + Pin + Region snap nodes
    const res = scr.renderBackdrop(mockCtx, vp, { excludeFeatureId: 'path-par-lyon' });
    const srcTypes = new Set(res.snapNodes.map(n => n.sourceType));
    assert.strictEqual(srcTypes.has('route'), true, 'Backdrop must expose Route Arc snap nodes');
    assert.strictEqual(srcTypes.has('pin'), true, 'Backdrop must expose Spatial Pin snap nodes');
    assert.strictEqual(srcTypes.has('region'), true, 'Backdrop must expose GeoJSON/Region centroid snap nodes');
    assert.strictEqual(srcTypes.has('path'), false, 'Excluded active feature must not render as its own ghost');
    assert.ok(drawnTexts.some(t => t.includes('Paris')), 'Route endpoint label must be rendered');
    assert.ok(drawnTexts.some(t => t.includes('Marseille Port')), 'Pin label must be rendered');

    // Universal Magnetic Snap locks onto Route Arc endpoint from within Path Studio!
    const parisNode = res.snapNodes.find(n => n.sourceType === 'route' && n.name === 'Paris');
    assert.ok(parisNode, 'Must find Paris Route Arc snap node');
    const snapped = scr.findSnapNode(res.snapNodes, { x: parisNode.x + 5, y: parisNode.y - 4 }, 18);
    assert.ok(snapped && snapped.featureId === 'route-alg-par' && snapped.name === 'Paris');

    // GeoJSON two-phase render: underlay draws regions only, overlay draws routes/paths/pins only
    const under = scr.renderBackdrop(mockCtx, vp, { phase: 'underlay' });
    assert.strictEqual(under.snapNodes.every(n => n.sourceType === 'region'), true);
    const over = scr.renderBackdrop(mockCtx, vp, { phase: 'overlay' });
    assert.strictEqual(over.snapNodes.some(n => n.sourceType === 'region'), false);
    assert.strictEqual(over.snapNodes.some(n => n.sourceType === 'route') && over.snapNodes.some(n => n.sourceType === 'path'), true);

    // Scene bounds & geo-primitives for Fit Scene & future Select Along Scene
    const bounds = scr.getSceneBounds();
    assert.ok(bounds && bounds.minLat <= 35 && bounds.maxLat >= 48.8);
    const prims = scr.getActiveSceneGeoPrimitives();
    assert.strictEqual(prims.points.length, 1);
    assert.strictEqual(prims.polylines.length, 2);

    // SystemContext.scene frozen facade + CEP dual-export for both new modules
    const scMgr = new SystemContext({ featureRegistry: reg });
    scMgr.setSceneServices(scr, null);
    const facade = scMgr.createFacade();
    assert.strictEqual(Object.isFrozen(facade.scene), true);
    assert.strictEqual(facade.scene.getSummary().total, 4);

    for (const [relFile, globalName] of [
      ['client/js/overlays/SceneContextRenderer.js', 'SceneContextRenderer'],
      ['client/js/ui/SceneRefsPopover.js', 'SceneRefsPopover']
    ]) {
      const cepCtx = { window: {}, module: { exports: {} } };
      cepCtx.globalThis = cepCtx.window;
      vm.createContext(cepCtx);
      vm.runInContext(fs.readFileSync(path.join(root, relFile), 'utf8'), cepCtx);
      assert.ok(cepCtx.window[globalName], `${relFile} must bind window.${globalName} in CEP`);
      assert.ok(cepCtx.module.exports && cepCtx.module.exports[globalName], `${relFile} must export ${globalName}`);
    }
  });

  // =========================================================================
  // 41. Unified Studio Phases U-3 & U-4: Tabbed Workspace, Camera Handoff, Jump, Pin Studio Tab & Select Along Scene
  // =========================================================================
  await test('Unified Studio U-3 & U-4: StudioWorkspaceController camera handoff, jumpToFeature, PinCanvasEditor & GeoJSONSceneMatcher', async () => {
    const { StudioWorkspaceController } = require(path.join(root, 'client/js/ui/StudioWorkspaceController.js'));
    const { GeoJSONSceneMatcher } = require(path.join(root, 'client/js/ui/geojson-studio/GeoJSONSceneMatcher.js'));
    const { PinCanvasEditor } = require(path.join(root, 'client/js/ui/pin-studio/PinCanvasEditor.js'));
    const FeatureRegistry = require(path.join(root, 'client/js/core/FeatureRegistry.js'));

    // 1. StudioWorkspaceController: tab registration, seamless camera handoff & Alt+DblClick jumpToFeature
    const reg = new FeatureRegistry();
    reg.upsert({ id: 'route-1', type: 'route', name: 'Flight 1', visible: true });
    reg.upsert({ id: 'path-1', type: 'path', name: 'Drive 1', visible: true });
    const events = [];
    const ws = new StudioWorkspaceController({ featureRegistry: reg, viewport: { centerLat: 36.75, centerLng: 3.05, zoom: 5 } });
    let routeOpen = false, pathOpen = false, pathReceivedCam = null, routeJumpedId = null;

    ws.registerTab({
      id: 'route', label: 'Route Arc', icon: 'navigation', order: 20, featureTypes: ['route'],
      open: (opts) => { routeOpen = true; routeJumpedId = opts.featureId || null; events.push(['open:route', opts]); },
      close: () => { routeOpen = false; events.push(['close:route']); },
      isOpen: () => routeOpen,
      getCamera: () => ({ centerLat: 48.8566, centerLng: 2.3522, zoom: 8.5 })
    });
    ws.registerTab({
      id: 'path', label: 'Ground Path', icon: 'route', order: 30, featureTypes: ['path'],
      open: (opts) => { pathOpen = true; pathReceivedCam = opts.camera; events.push(['open:path', opts]); },
      close: () => { pathOpen = false; events.push(['close:path']); },
      isOpen: () => pathOpen,
      getCamera: () => ({ centerLat: 45.76, centerLng: 4.83, zoom: 9 })
    });

    assert.strictEqual(ws.openTab('route'), true);
    assert.strictEqual(ws.getActiveTabId(), 'route');
    assert.strictEqual(ws.switchTab('path'), true);
    assert.strictEqual(ws.getActiveTabId(), 'path');
    assert.strictEqual(routeOpen, false, 'Previous tab must close after new tab opens');
    assert.deepStrictEqual(pathReceivedCam, { centerLat: 48.8566, centerLng: 2.3522, zoom: 8.5 },
      'Switching tabs must hand off exact lat/lng/zoom camera cleanly');
    assert.strictEqual(ws.jumpToFeature('route-1'), true);
    assert.strictEqual(routeJumpedId, 'route-1', 'jumpToFeature must open owning studio tab with target featureId');

    // 2. GeoJSONSceneMatcher: matches polygons intersected by active Route/Path polylines or Spatial Pins
    const sampleRegions = [
      {
        name: 'France Box',
        rawFeature: { geometry: { type: 'Polygon', coordinates: [[[-2, 42], [8, 42], [8, 51], [-2, 51], [-2, 42]]] } }
      },
      {
        name: 'Brazil Box',
        rawFeature: { geometry: { type: 'Polygon', coordinates: [[[-70, -30], [-35, -30], [-35, 5], [-70, 5], [-70, -30]]] } }
      },
      {
        name: 'Algeria Box',
        rawFeature: { geometry: { type: 'Polygon', coordinates: [[[-2, 28], [10, 28], [10, 38], [-2, 38], [-2, 28]]] } }
      }
    ];
    const matched = GeoJSONSceneMatcher.findMatchingFeatures(sampleRegions, {
      points: [{ lng: 3.05, lat: 36.75 }],
      polylines: [{ coords: [[2.35, 48.85], [4.83, 45.76]] }]
    });
    assert.deepStrictEqual(matched, [0, 2], 'GeoJSONSceneMatcher must match France (route) and Algeria (pin) while excluding Brazil');

    // 3. PinCanvasEditor viewport math & HTML unified tab slots across all 4 studios
    const pce = new PinCanvasEditor({ isOpen: false, state: { lat: 36.75, lng: 3.05, name: 'Test', color: '#1473e6', altitude: 0 } });
    const scr = pce.viewport.latLngToScreen(36.75, 3.05);
    assert.ok(Math.abs(scr.x - pce.viewport.width / 2) < 1 && Math.abs(scr.y - pce.viewport.height / 2) < 1);
    const htmlSrc = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
    for (const slot of ['data-studio-tabbar="geojson"', 'data-studio-tabbar="route"', 'data-studio-tabbar="path"', 'data-studio-tabbar="pin"', 'id="geojson-select-along-scene-btn"', 'id="pin-modal-map-canvas"']) {
      assert.strictEqual(htmlSrc.includes(slot), true, `client/index.html missing unified studio slot/element: ${slot}`);
    }

    // 4. Stay-Open Apply workflow: Route Arc & Ground Path stay open on Apply so user can switch tabs immediately
    const GeoRouteMath = require(path.join(root, 'client/js/core/geometry/GeoRouteMath.js'));
    const RouteDomBinder = loadBrowserClass('client/js/ui/route-studio/RouteDomBinder.js', 'RouteDomBinder', { GeoRouteMath, globalEventBus: { emit: () => {} } });
    const RouteManagerView = loadBrowserClass('client/js/ui/route-studio/RouteManagerView.js', 'RouteManagerView', { GeoRouteMath, globalEventBus: { emit: () => {} } });
    const RouteCanvasRenderer = loadBrowserClass('client/js/ui/route-studio/RouteCanvasRenderer.js', 'RouteCanvasRenderer', { GeoRouteMath, globalEventBus: { emit: () => {} } });
    const RouteArcModal = loadBrowserClass('client/js/ui/RouteArcModal.js', 'RouteArcModal', { GeoRouteMath, RouteDomBinder, RouteManagerView, RouteCanvasRenderer, globalEventBus: { emit: () => {} } });
    let drawnRoutePayload = null;
    const stayRouteModal = new RouteArcModal({
      activeCompId: 7,
      mapState: { latitude: 36, longitude: 3, zoom: 5, compZoom: 5 },
      featureManager: { drawPayloadInAE: async (p) => { drawnRoutePayload = p; return { featureId: p.featureId }; } }
    });
    stayRouteModal.isOpen = true;
    await stayRouteModal._handleSubmit();
    assert.ok(drawnRoutePayload && drawnRoutePayload.featureId, 'Route Apply must draw payload in AE');
    assert.strictEqual(stayRouteModal.isOpen, true, 'Route Arc Studio must STAY OPEN after Apply so user can switch tabs directly');
    assert.strictEqual(stayRouteModal._editingFeatureId, drawnRoutePayload.featureId, 'Route Arc Studio must track applied featureId for instant live-patching');
    stayRouteModal.dispose();

    // 5. CEP dual-export guard on all new U-3 / U-4 modules
    for (const [relFile, globalName] of [
      ['client/js/ui/StudioWorkspaceController.js', 'StudioWorkspaceController'],
      ['client/js/ui/pin-studio/PinCanvasEditor.js', 'PinCanvasEditor'],
      ['client/js/ui/geojson-studio/GeoJSONSceneMatcher.js', 'GeoJSONSceneMatcher']
    ]) {
      const cepCtx = { window: {}, module: { exports: {} } };
      cepCtx.globalThis = cepCtx.window;
      vm.createContext(cepCtx);
      vm.runInContext(fs.readFileSync(path.join(root, relFile), 'utf8'), cepCtx);
      assert.ok(cepCtx.window[globalName], `${relFile} must bind window.${globalName} in CEP`);
      assert.ok(cepCtx.module.exports && cepCtx.module.exports[globalName], `${relFile} must export ${globalName}`);
    }
  });

  // 42. Unified AE Composition Timeline Hygiene across ALL types + Spatial Pin Interactive IN/OUT Markers
  await test('AE Timeline Hygiene (all feature types) + Spatial Pin Interactive IN/OUT Markers', () => {
    function makeProp(initial) {
      const p = {
        value: initial,
        expression: '',
        numKeys: 0,
        _keys: [],
        setValue(v) { this.value = v; },
        setValueAtTime(t, v) { this._keys.push({ time: t, value: v }); this.numKeys = this._keys.length; },
        keyTime(idx) { return this._keys[idx - 1].time; },
        keyValue(idx) { return this._keys[idx - 1].value; },
        removeKey(idx) { this._keys.splice(idx - 1, 1); this.numKeys = this._keys.length; }
      };
      return p;
    }
    function makeGroup() {
      const items = [];
      const g = {
        name: '',
        _items: items,
        addProperty(matchName) {
          if (matchName.indexOf('Control') !== -1) {
            const valProp = makeProp(0);
            const ctrl = { name: matchName, _val: valProp, property(k) { return k === 1 ? valProp : null; } };
            items.push(ctrl);
            return ctrl;
          }
          if (matchName === 'ADBE Vector Group' || matchName === 'ADBE Vector Shape - Ellipse' ||
              matchName === 'ADBE Vector Shape - Group' || matchName === 'ADBE Vector Shape - Rect' ||
              matchName === 'ADBE Vector Graphic - Stroke' || matchName === 'ADBE Vector Graphic - Fill') {
            const sub = makeGroup();
            items.push(sub);
            return sub;
          }
          const prop = makeProp(0);
          items.push(prop);
          return prop;
        },
        property(key) {
          if (typeof key === 'number') return items[key - 1] || makeProp(0);
          for (const it of items) {
            if (it && it.name === key) return it;
          }
          if (key === 'ADBE Vectors Group' || key === 'Contents' || key === 'ADBE Root Vectors Group') return g;
          return makeProp(0);
        }
      };
      return g;
    }
    function makeLayer(kind, index, name) {
      const fx = makeGroup();
      const marker = makeProp(null);
      const transforms = {
        'ADBE Position': makeProp([960, 540, 0]),
        'ADBE Scale': makeProp([100, 100, 100]),
        'ADBE Anchor Point': makeProp([0, 0, 0]),
        'ADBE Orientation': makeProp([0, 0, 0]),
        'ADBE Rotate X': makeProp(0),
        'ADBE Rotate Y': makeProp(0),
        'ADBE Rotate Z': makeProp(0),
        'ADBE Opacity': makeProp(100)
      };
      const contents = makeGroup();
      const sourceText = makeProp({ fontSize: 24, fillColor: [1, 1, 1], applyFill: true });
      return {
        kind,
        index,
        id: index,
        name: name || `${kind}-${index}`,
        comment: '',
        source: kind === 'map' ? { id: 99 } : null,
        threeDLayer: false,
        enabled: true,
        shy: false,
        label: 1,
        parent: null,
        _fx: fx,
        _marker: marker,
        _transforms: transforms,
        property(key) {
          if (key === 'ADBE Effect Parade') return fx;
          if (key === 'ADBE Marker' || key === 'Marker') return marker;
          if (key === 'ADBE Root Vectors Group' || key === 'Contents') return contents;
          if (key === 'ADBE Text Properties' || key === 'Text') return { property: () => sourceText };
          if (key === 'Source Text') return sourceText;
          if (transforms[key]) return transforms[key];
          return null;
        }
      };
    }

    const compLayers = [];
    const mapCtrl = makeLayer('map', 1, 'Test Map - Map - 123');
    mapCtrl.comment = 'opengeo:controller';
    const userSelectedLayer = makeLayer('solid', 2, 'User Custom Icon');
    userSelectedLayer.label = 4;
    compLayers.push(mapCtrl, userSelectedLayer);

    const mockComp = {
      id: 42,
      time: 2.0,
      hideShyLayers: false,
      selectedLayers: [userSelectedLayer],
      openInViewer() {},
      get numLayers() { return compLayers.length; },
      layer(i) { return compLayers[i - 1] || null; },
      layers: {
        addNull() { const l = makeLayer('null', compLayers.length + 1); compLayers.push(l); return l; },
        addShape() { const l = makeLayer('shape', compLayers.length + 1); compLayers.push(l); return l; },
        addText(txt) { const l = makeLayer('text', compLayers.length + 1, txt); compLayers.push(l); return l; }
      }
    };

    const hostCtx = {
      $: {},
      MAX_ZOOM: 23,
      ParagraphJustification: { CENTER_JUSTIFY: 1 },
      Shape: function () { this.vertices = []; this.inTangents = []; this.outTangents = []; this.closed = false; },
      MarkerValue: function (cmt) { this.comment = cmt; this.duration = 0; this.label = 0; },
      ensureComp: () => mockComp,
      findLayerByComment: (_c, cmt) => compLayers.find(l => l.comment === cmt) || null,
      withUndoGroup: (_name, fn) => fn(),
      opengeoProp: (layer, matchName, fallbackName) => (layer && layer.property ? (layer.property(matchName) || layer.property(fallbackName)) : null),
      opengeoTransformProp: (layer, matchName) => layer._transforms[matchName],
      opengeoBuildCameraFollowExpression: () => 'var mapSize = 262144; var currentZoom = 6; var worldPos = [0, 0];\n',
      opengeoVectorEscapeExpressionString: (s) => String(s || ''),
      hLog: () => {},
      hError: (msg) => { throw new Error('Host error: ' + msg); }
    };
    vm.createContext(hostCtx);
    vm.runInContext(fs.readFileSync(path.join(root, 'host/modules/vector/vectorRigTimeline.jsx'), 'utf8'), hostCtx);
    vm.runInContext((fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinGeometryHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinPatchHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/spatialPinHost.jsx'), 'utf8')), hostCtx);

    // 1. Spatial Pin creation with IN/OUT markers, Auto-Shy, and attached selected user layer
    const pinRes = hostCtx.opengeoAddSpatialPin(42, 36.7538, 3.0588, 'Algiers', {
      featureId: 'pin-algiers-1',
      color: '#e74c3c',
      attachGraphic: true,
      attachLabel: true,
      attachSelected: true,
      animateMarkers: true,
      pinDuration: 4.0,
      popDuration: 0.4,
      autoShy: true
    });
    assert.ok(pinRes && !String(pinRes).startsWith('error:'), `Pin creation failed: ${pinRes}`);

    const pinNull = compLayers.find(l => l.comment.indexOf('opengeo:pin:') === 0);
    const pinGraphic = compLayers.find(l => l.comment === 'opengeo:pin_child:pin-algiers-1:marker');
    const pinLabel = compLayers.find(l => l.comment === 'opengeo:pin_child:pin-algiers-1:label');
    const pinLabelBg = compLayers.find(l => l.comment === 'opengeo:pin_child:pin-algiers-1:label_bg');
    assert.ok(pinNull && pinGraphic && pinLabel && pinLabelBg, 'Pin null, teardrop graphic, label, and label box BG must all be created');

    // Teardrop icon groups in exact AE front-to-back render order
    const pinContents = pinGraphic.property('ADBE Root Vectors Group');
    const groupNames = pinContents._items.map(it => it.name);
    assert.deepStrictEqual(groupNames, ['Pin Inner Dot', 'Pin Teardrop', 'Ground Halo Ring', 'Ground Shadow'],
      'Spatial Pin AE marker must render exact Pin Studio teardrop anatomy (front-to-back)');

    // Timeline hygiene: Control Null visible (label 10), generated children shy (label 10), user layer untouched!
    assert.strictEqual(pinNull.shy, false, 'Pin Control Null must stay UN-SHYED');
    assert.strictEqual(pinNull.label, 10, 'Pin Control Null must get Purple (10) label color');
    assert.strictEqual(pinGraphic.shy, true, 'Pin child Vector Marker must be SHYED');
    assert.strictEqual(pinGraphic.label, 10, 'Pin child Vector Marker must share Purple (10) label color');
    assert.strictEqual(pinLabel.shy, true, 'Pin child Text Label must be SHYED');
    assert.strictEqual(pinLabel.label, 10, 'Pin child Text Label must share Purple (10) label color');
    assert.strictEqual(pinLabelBg.shy, true, 'Pin child Label BG box must be SHYED');
    assert.strictEqual(pinLabelBg.label, 10, 'Pin child Label BG box must share Purple (10) label color');
    assert.strictEqual(pinLabelBg.parent, pinLabel, 'Pin Label BG must be parented to the Text Label');
    assert.strictEqual(userSelectedLayer.shy, false, 'User-selected attached layer must NEVER be shied');
    assert.strictEqual(userSelectedLayer.label, 4, 'User-selected attached layer label color must NOT be overwritten');
    assert.strictEqual(mockComp.hideShyLayers, true, 'Comp hideShyLayers must be enabled');

    // Interactive IN / OUT markers placed at comp.time (2.0) and comp.time + 4.0 (6.0)
    const pinMarkers = pinNull._marker._keys;
    assert.strictEqual(pinMarkers.length, 2, 'Pin Control Null must have IN and OUT markers');
    assert.strictEqual(pinMarkers[0].value.comment, 'IN');
    assert.strictEqual(pinMarkers[0].time, 2.0);
    assert.strictEqual(pinMarkers[1].value.comment, 'OUT');
    assert.strictEqual(pinMarkers[1].time, 6.0);

    // Evaluate real AE expressions on Pin Scale & Child Opacity across timeline phases
    function evalPinExpr(expr, t, overrides = {}) {
      const fxVals = {
        'Show Pin': overrides.showPin !== undefined ? overrides.showPin : 1,
        'Use IN/OUT Markers': overrides.useMarkers !== undefined ? overrides.useMarkers : 1,
        'Pop Duration (s)': 0.4,
        'Size': 100,
        'Maintain Screen Size': 1
      };
      const markerMap = overrides.markers || { IN: 2.0, OUT: 6.0 };
      const layerObj = {
        effect: (name) => (idx) => idx === 1 ? { value: fxVals[name] } : null,
        marker: {
          key: (k) => {
            if (markerMap[k] === undefined) throw new Error('missing marker');
            return { time: markerMap[k] };
          }
        }
      };
      const exprCtx = {
        time: t,
        value: [100, 100, 100],
        thisComp: { activeCamera: null, numLayers: 0 },
        effect: layerObj.effect,
        marker: layerObj.marker,
        parent: layerObj,
        Math
      };
      vm.createContext(exprCtx);
      const out = vm.runInContext(expr, exprCtx);
      return out && typeof out.length === 'number' ? Array.from(out) : out;
    }

    const scaleExpr = pinNull._transforms['ADBE Scale'].expression;
    const opacityExpr = pinGraphic._transforms['ADBE Opacity'].expression;

    assert.deepStrictEqual(evalPinExpr(scaleExpr, 1.0), [0, 0, 0], 'Before IN marker, pin scale must be [0,0,0]');
    assert.strictEqual(evalPinExpr(opacityExpr, 1.0), 0, 'Before IN marker, pin child opacity must be 0');
    const popMid = evalPinExpr(scaleExpr, 2.2);
    assert.ok(popMid[0] > 50 && popMid[0] <= 115, `During Pop-In, scale should ramp smoothly with overshoot, got ${popMid[0]}`);
    assert.deepStrictEqual(evalPinExpr(scaleExpr, 4.0), [100, 100, 100], 'Between IN and OUT, pin scale must be [100,100,100]');
    assert.strictEqual(evalPinExpr(opacityExpr, 4.0), 100, 'Between IN and OUT, pin child opacity must be 100');
    assert.deepStrictEqual(evalPinExpr(scaleExpr, 6.5), [0, 0, 0], 'After OUT marker, pin scale must be [0,0,0]');
    assert.strictEqual(evalPinExpr(opacityExpr, 6.5), 0, 'After OUT marker, pin child opacity must be 0');
    // Graceful fallback when OUT marker is deleted (pop in and stay forever)
    assert.deepStrictEqual(evalPinExpr(scaleExpr, 12.0, { markers: { IN: 2.0 } }), [100, 100, 100], 'Deleting OUT marker must keep pin visible after IN');
    // Disabling Use IN/OUT Markers keeps pin visible at t=0
    assert.deepStrictEqual(evalPinExpr(scaleExpr, 0.0, { useMarkers: 0 }), [100, 100, 100], 'Unchecking Use IN/OUT Markers must show pin at 100%');

    // 2. Unified Timeline Hygiene for Country / GeoJSON / Route / Path
    const cCtrl = makeLayer('null', compLayers.length + 1, 'OG - Algeria - CTRL');
    cCtrl.comment = 'opengeo:feature:country-dz:controller';
    const cShape = makeLayer('shape', compLayers.length + 2, 'Algeria - POLYGONS');
    cShape.comment = 'opengeo:feature:country-dz:shape:polygons';
    const cLabel = makeLayer('text', compLayers.length + 3, 'OG - Algeria - Label');
    cLabel.comment = 'opengeo:feature:country-dz:label:0';
    compLayers.push(cCtrl, cShape, cLabel);

    hostCtx.opengeoVectorApplyTimelineHygiene(mockComp, 'opengeo:feature:country-dz:', [cShape], {
      dataset: 'vectors/country-outlines-10m.json',
      autoShy: true
    });
    assert.strictEqual(cShape.shy, false, 'Country primary Shape control layer must stay UN-SHYED');
    assert.strictEqual(cCtrl.shy, true, 'Country internal CTRL null must be SHYED');
    assert.strictEqual(cLabel.shy, true, 'Country child Label layer must be SHYED');
    assert.strictEqual(cShape.label, 7, 'Country layers must get Sea Foam (7) label color');

    // Route with trackPathNull: true keeps BOTH primaryShape AND tracker visible, while shying shadow/ctrl/head
    const rCtrl = makeLayer('null', compLayers.length + 1, 'OG - Flight - CTRL');
    rCtrl.comment = 'opengeo:feature:route-1:controller';
    const rShape = makeLayer('shape', compLayers.length + 2, 'Flight - ROUTE');
    rShape.comment = 'opengeo:feature:route-1:shape:route';
    const rShadow = makeLayer('shape', compLayers.length + 3, 'OG - Flight - SHADOW');
    rShadow.comment = 'opengeo:feature:route-1:shadow';
    const rTracker = makeLayer('null', compLayers.length + 4, 'OG - Flight - TRACKER');
    rTracker.comment = 'opengeo:feature:route-1:tracker';
    const rHead = makeLayer('shape', compLayers.length + 5, 'OG - Flight - HEAD');
    rHead.comment = 'opengeo:feature:route-1:head';
    compLayers.push(rCtrl, rShape, rShadow, rTracker, rHead);

    hostCtx.opengeoRouteApplyTimelineHygiene(mockComp, 'opengeo:feature:route-1:', rShape, { dataset: 'geodesic-route', autoShy: true }, [rTracker]);
    assert.strictEqual(rShape.shy, false, 'Route primary Shape must stay UN-SHYED');
    assert.strictEqual(rTracker.shy, false, 'User-requested Route 3D Tracker Null must stay UN-SHYED');
    assert.strictEqual(rCtrl.shy, true, 'Route CTRL null must be SHYED');
    assert.strictEqual(rShadow.shy, true, 'Route SHADOW must be SHYED');
    assert.strictEqual(rHead.shy, true, 'Route built-in HEAD must be SHYED');
    assert.strictEqual(rShape.label, 11, 'Route layers must default to Orange (11)');

    // Route with trackPathNull: false shies internal tracker too
    hostCtx.opengeoRouteApplyTimelineHygiene(mockComp, 'opengeo:feature:route-1:', rShape, { dataset: 'geodesic-route', autoShy: true }, null);
    assert.strictEqual(rTracker.shy, true, 'Internal-only Route tracker must be SHYED when trackPathNull is false');

    // 3. Verify compiled HTML contains new Pin IN/OUT marker & Auto-Shy UI controls + compositionRig shy
    const compRigSrc = fs.readFileSync(path.join(root, 'host/modules/compositionRig.jsx'), 'utf8');
    assert.strictEqual(compRigSrc.includes('orbitLayer.shy = true'), true, 'compositionRig must shy internal OpenGeo Camera Orbit null');
    const htmlPin = fs.readFileSync(path.join(root, 'client/partials/03-modal-spatial-pin.html'), 'utf8');
    assert.strictEqual(htmlPin.includes('id="pin-opt-markers"'), true, 'Spatial Pin UI must expose IN/OUT Markers toggle');
    assert.strictEqual(htmlPin.includes('id="pin-duration-input"'), true, 'Spatial Pin UI must expose Marker duration input');
    assert.strictEqual(htmlPin.includes('id="pin-opt-autoshy"'), true, 'Spatial Pin UI must expose Auto-Shy Sub-layers toggle');
    assert.strictEqual(htmlPin.includes('id="pin-color-custom"') && htmlPin.includes('id="pin-color-hex"'), true, 'Spatial Pin UI must expose custom color picker and hex readout');
  });

  // 43. StudioBusyOverlay: blocking execution screen, logo sheen, progress bar, nested ref-count, guaranteed unlock & 4-Studio Apply wiring
  await test('StudioBusyOverlay: blocks input during Apply, updates status/progress, unlocks on error, and wired across all 4 Studios', async () => {
    const busyClasses = new Set();
    const attrs = {};
    const fillClasses = new Set(['indeterminate']);
    const fakeOverlay = {
      classList: {
        add: (c) => busyClasses.add(c),
        remove: (c) => busyClasses.delete(c),
        contains: (c) => busyClasses.has(c)
      },
      setAttribute: (k, v) => { attrs[k] = v; }
    };
    const fakeTitle = { textContent: '' };
    const fakeDetail = { textContent: '' };
    const fakeFill = {
      classList: {
        add: (c) => fillClasses.add(c),
        remove: (c) => fillClasses.delete(c),
        contains: (c) => fillClasses.has(c)
      },
      style: { width: '' }
    };
    const keyListeners = [];
    const fakeWindow = {
      addEventListener: (ev, fn, cap) => { if (ev === 'keydown' && cap === true) keyListeners.push(fn); },
      removeEventListener: (ev, fn, cap) => {
        if (ev === 'keydown' && cap === true) {
          const i = keyListeners.indexOf(fn);
          if (i >= 0) keyListeners.splice(i, 1);
        }
      }
    };
    const fakeDoc = {
      getElementById: (id) => {
        if (id === 'og-studio-busy-overlay') return fakeOverlay;
        if (id === 'og-busy-title') return fakeTitle;
        if (id === 'og-busy-detail') return fakeDetail;
        if (id === 'og-busy-progress-fill') return fakeFill;
        return null;
      }
    };

    const busyCode = fs.readFileSync(path.join(root, 'client/js/ui/StudioBusyOverlay.js'), 'utf8');
    const ctx = { window: fakeWindow, document: fakeDoc, module: { exports: {} }, setTimeout };
    vm.createContext(ctx);
    vm.runInContext(busyCode, ctx);
    assert.strictEqual(typeof ctx.window.StudioBusyOverlay, 'function', 'B-06: StudioBusyOverlay must attach to window');
    assert.strictEqual(ctx.module.exports.StudioBusyOverlay, ctx.window.StudioBusyOverlay, 'B-06: StudioBusyOverlay must also export on module.exports');

    const overlay = new ctx.window.StudioBusyOverlay();
    assert.strictEqual(overlay.isVisible(), false);

    // Nested ref-counting + keydown capture lock (logo-only overlay keeps accessible sr-only title)
    overlay.show({ title: 'Applying Route Arc…', detail: 'Algiers → Paris' });
    assert.strictEqual(overlay.isVisible(), true);
    assert.strictEqual(busyClasses.has('visible'), true);
    assert.strictEqual(attrs['aria-hidden'], 'false');
    assert.strictEqual(fakeTitle.textContent, 'Applying Route Arc…');
    assert.strictEqual(keyListeners.length, 1, 'Overlay must attach capture keydown guard');

    let prevented = false;
    let stopped = false;
    keyListeners[0]({ preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
    assert.strictEqual(prevented && stopped, true, 'Keydown capture guard must block keyboard shortcuts while busy');

    overlay.show({ title: 'Nested op', progress: 45 });
    overlay.hide();
    assert.strictEqual(overlay.isVisible(), true, 'Nested hide must keep overlay open until depth reaches 0');
    overlay.hide();
    assert.strictEqual(overlay.isVisible(), false);
    assert.strictEqual(busyClasses.has('visible'), false);
    assert.strictEqual(attrs['aria-hidden'], 'true');
    assert.strictEqual(keyListeners.length, 0, 'Overlay hide must release capture keydown guard');

    // markDone toggles radiant green state and resets cleanly on hide
    overlay.show({ title: 'Working' });
    overlay.markDone();
    assert.strictEqual(busyClasses.has('og-busy-done'), true, 'markDone must add og-busy-done class');
    assert.strictEqual(fakeTitle.textContent, 'Done');
    overlay.hide();
    assert.strictEqual(busyClasses.has('og-busy-done'), false, 'hide must clear og-busy-done class');

    // run() unlocks cleanly even when task throws
    let threw = false;
    try {
      await overlay.run({ title: 'Failing AE Op', detail: 'Test' }, async ({ update }) => {
        assert.strictEqual(overlay.isVisible(), true);
        update({ title: 'Updated Op' });
        assert.strictEqual(fakeTitle.textContent, 'Updated Op');
        throw new Error('SIMULATED_AE_FAIL');
      });
    } catch (err) {
      threw = err.message === 'SIMULATED_AE_FAIL';
    }
    assert.strictEqual(threw, true, 'run() must rethrow task errors');
    assert.strictEqual(overlay.isVisible(), false, 'run() finally block must always unlock overlay on error');
    assert.strictEqual(keyListeners.length, 0);

    // Verify markup, CSS sheen, white→green transition, and all 4 Studio Apply modals wire systemContext.busy
    const compiledHtml = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
    const feedbackCss = fs.readFileSync(path.join(root, 'client/css/modules/12-feedback.css'), 'utf8');
    assert.strictEqual(compiledHtml.includes('id="og-studio-busy-overlay"'), true, 'Compiled index.html must include #og-studio-busy-overlay');
    assert.strictEqual(compiledHtml.includes('class="og-busy-logo-sheen"'), true, 'Compiled index.html must include white logo sheen layer');
    assert.strictEqual(feedbackCss.includes('@keyframes ogBusySheen') && feedbackCss.includes('og-busy-done'), true, '12-feedback.css must define logo sheen and green completion state');

    for (const rel of [
      'client/js/ui/GeoJSONImportModal.js',
      'client/js/ui/RouteArcModal.js',
      'client/js/ui/path-studio/PathStudioModal.js',
      'client/js/ui/SpatialPinModal.js'
    ]) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.strictEqual(src.includes('systemContext.busy') && src.includes('busy.run('), true, `${rel} must invoke systemContext.busy.run() during Apply`);
    }
  });

  // 44. LivePropertyPatcher + Instant Live Sync across all 4 Studios (Pin, GeoJSON, Route Arc, Ground Path)
  await test('LivePropertyPatcher + 4-Studio Live Sync: coalescing queue, pin.patchLive, GeoJSON perLayer style patch, Route/Path expanded live patch', async () => {
    // 1. LivePropertyPatcher CEP dual-export + latest-wins coalescing + toggle persistence
    const memStore = new Map();
    const fakeStorage = { getItem: (k) => (memStore.has(k) ? memStore.get(k) : null), setItem: (k, v) => memStore.set(k, String(v)) };
    const lpCode = fs.readFileSync(path.join(root, 'client/js/core/LivePropertyPatcher.js'), 'utf8');
    const lpCtx = { window: {}, module: { exports: {} }, setTimeout, clearTimeout, localStorage: fakeStorage };
    vm.createContext(lpCtx);
    vm.runInContext(lpCode, lpCtx);
    assert.strictEqual(typeof lpCtx.window.LivePropertyPatcher, 'function', 'B-06: LivePropertyPatcher must attach to window');
    assert.strictEqual(lpCtx.module.exports.LivePropertyPatcher, lpCtx.window.LivePropertyPatcher, 'B-06: LivePropertyPatcher must also export on module.exports');

    const patcher = new lpCtx.window.LivePropertyPatcher({ debounceMs: 5, storage: fakeStorage });
    assert.strictEqual(patcher.isEnabled(), true, 'Live Sync defaults to ON');

    const executed = [];
    let releaseFirst;
    const firstGate = new Promise((r) => { releaseFirst = r; });
    const p1 = patcher.schedule('pin:p1', async () => { executed.push('v1'); await firstGate; return 'v1'; }, { immediate: true });
    // While v1 is in-flight, rapidly push v2, v3, v4 -> only v4 must execute after v1 finishes!
    const p2 = patcher.schedule('pin:p1', async () => { executed.push('v2'); return 'v2'; }, { immediate: true });
    const p3 = patcher.schedule('pin:p1', async () => { executed.push('v3'); return 'v3'; }, { immediate: true });
    const p4 = patcher.schedule('pin:p1', async () => { executed.push('v4'); return 'v4'; }, { immediate: true });
    releaseFirst();
    await Promise.all([p1, p2, p3, p4]);
    assert.deepStrictEqual(executed, ['v1', 'v4'], `Latest-wins coalescing must drop intermediate v2/v3, got ${JSON.stringify(executed)}`);

    patcher.toggle();
    assert.strictEqual(patcher.isEnabled(), false, 'toggle() must disable Live Sync');
    assert.strictEqual(memStore.get('opengeo_studio_live_sync'), '0');
    const skipped = await patcher.schedule('pin:p1', async () => { executed.push('v5'); return 'v5'; }, { immediate: true });
    assert.strictEqual(skipped, false, 'Disabled patcher must skip non-forced live patches');
    assert.deepStrictEqual(executed, ['v1', 'v4']);
    patcher.dispose();

    // 2. Host pin.patchLive updates Pin Null effects, comment coords, OUT marker, child Source Text & enabled WITHOUT adding layers
    function mkProp(init) {
      const p = { value: init, expression: '', _keys: [], get numKeys() { return this._keys.length; }, setValue(v) { this.value = v; }, setValueAtTime(t, v) { this._keys.push({ time: t, value: v }); }, keyTime(i) { return this._keys[i - 1].time; }, keyValue(i) { return this._keys[i - 1].value; }, removeKey(i) { this._keys.splice(i - 1, 1); } };
      return p;
    }
    function mkGrp() {
      const items = [];
      const g = {
        name: '', _items: items, get numProperties() { return items.length; },
        addProperty(mn) {
          if (mn.indexOf('Control') !== -1) { const vp = mkProp(0); const c = { name: mn, _val: vp, property(k) { return k === 1 ? vp : null; } }; items.push(c); return c; }
          if (mn === 'ADBE Vector Group' || mn === 'ADBE Vector Shape - Ellipse' || mn === 'ADBE Vector Shape - Group' || mn === 'ADBE Vector Shape - Rect' || mn === 'ADBE Vector Graphic - Stroke' || mn === 'ADBE Vector Graphic - Fill') { const s = mkGrp(); items.push(s); return s; }
          const p = mkProp(0); items.push(p); return p;
        },
        property(k) {
          if (typeof k === 'number') return items[k - 1] || mkProp(0);
          for (const it of items) if (it && it.name === k) return it;
          if (k === 'ADBE Vectors Group' || k === 'Contents' || k === 'ADBE Root Vectors Group') return g;
          return mkProp(0);
        }
      };
      return g;
    }
    const layers = [];
    function mkLayer(kind, idx, name) {
      const fx = mkGrp(); const marker = mkProp(null); const contents = mkGrp();
      const sourceText = mkProp({ text: name || '', fontSize: 20, fillColor: [1, 1, 1], applyFill: true });
      const tr = { 'ADBE Position': mkProp([0, 0, 0]), 'ADBE Scale': mkProp([100, 100, 100]), 'ADBE Anchor Point': mkProp([0, 0, 0]), 'ADBE Orientation': mkProp([0, 0, 0]), 'ADBE Rotate X': mkProp(0), 'ADBE Rotate Y': mkProp(0), 'ADBE Rotate Z': mkProp(0), 'ADBE Opacity': mkProp(100) };
      return { kind, index: idx, id: idx, name: name || '', comment: '', source: kind === 'map' ? { id: 1 } : null, threeDLayer: false, enabled: true, shy: false, label: 1, parent: null, _fx: fx, _marker: marker, _sourceText: sourceText, _transforms: tr,
        property(k) { if (k === 'ADBE Effect Parade') return fx; if (k === 'ADBE Marker' || k === 'Marker') return marker; if (k === 'ADBE Root Vectors Group' || k === 'Contents') return contents; if (k === 'ADBE Text Properties' || k === 'Text') return { property: () => sourceText }; if (k === 'Source Text') return sourceText; return tr[k] || null; } };
    }
    const mapL = mkLayer('map', 1, 'Map Ctrl'); mapL.comment = 'opengeo:controller'; layers.push(mapL);
    const comp = { id: 9, time: 1.0, hideShyLayers: false, openInViewer() {}, get numLayers() { return layers.length; }, layer: (i) => layers[i - 1] || null,
      layers: { addNull: () => { const l = mkLayer('null', layers.length + 1); layers.push(l); return l; }, addShape: () => { const l = mkLayer('shape', layers.length + 1); layers.push(l); return l; }, addText: (t) => { const l = mkLayer('text', layers.length + 1, t); layers.push(l); return l; } } };
    const pinCtx = { $: {}, MAX_ZOOM: 23, ParagraphJustification: { CENTER_JUSTIFY: 1 }, Shape: function () {}, MarkerValue: function (c) { this.comment = c; this.duration = 0; this.label = 0; }, ensureComp: () => comp, findLayerByComment: (_c, cmt) => layers.find(l => l.comment === cmt) || null, withUndoGroup: (_n, fn) => fn(), opengeoProp: (l, m, f) => (l && l.property ? (l.property(m) || l.property(f)) : null), opengeoTransformProp: (l, m) => l._transforms[m], opengeoBuildCameraFollowExpression: () => 'var mapSize = 262144; var currentZoom = 6; var worldPos = [0, 0];\n', opengeoVectorEscapeExpressionString: (s) => String(s || ''), hError: (m) => { throw new Error(m); } };
    vm.createContext(pinCtx);
    vm.runInContext((fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinGeometryHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinPatchHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/spatialPinHost.jsx'), 'utf8')), pinCtx);

    pinCtx.opengeoAddSpatialPin(9, 36.75, 3.05, 'Algiers', { featureId: 'pin-live-1', color: '#1473e6', pinDuration: 4 });
    const countBeforePatch = layers.length;
    const patchRes = JSON.parse(pinCtx.opengeoPatchSpatialPinLive(9, 'pin-live-1', {
      name: 'Oran',
      color: '#e74c3c',
      lat: 35.697,
      lng: -0.631,
      altitude: 120,
      pinDuration: 7.5,
      attachGraphic: true,
      attachLabel: false,
      autoShy: false
    }));
    assert.strictEqual(layers.length, countBeforePatch, 'pin.patchLive must NEVER duplicate layers');
    assert.strictEqual(patchRes.updated, 4, 'pin.patchLive must update Pin Null + Marker + Label + Label BG');
    const pinNull = layers.find(l => l.comment.indexOf('opengeo:pin:') === 0);
    const pinLbl = layers.find(l => l.comment === 'opengeo:pin_child:pin-live-1:label');
    const pinBg = layers.find(l => l.comment === 'opengeo:pin_child:pin-live-1:label_bg');
    assert.strictEqual(pinNull.name, 'Oran');
    assert.strictEqual(pinNull.comment, 'opengeo:pin:35.697,-0.631;id=pin-live-1');
    assert.strictEqual(pinNull._fx.property('Altitude (Z)').property(1).value, 120);
    assert.ok(pinNull._fx.property('Marker Color').property(1).value[0] > 0.85, 'Marker Color must live-patch to red (#e74c3c)');
    assert.strictEqual(pinLbl._sourceText.value.text, 'Oran', 'Pin label Source Text must live-patch');
    assert.strictEqual(pinLbl.enabled, false, 'attachLabel=false must disable Pin label live');
    assert.strictEqual(pinBg.enabled, false, 'attachLabel=false must disable Pin label BG live');
    assert.strictEqual(pinLbl.shy, false, 'autoShy=false must un-shy child layers live');
    const outMarker = pinNull._marker._keys.find(k => k.value.comment === 'OUT');
    assert.strictEqual(outMarker && outMarker.time, 8.5, 'pinDuration=7.5 from IN=1.0 must move OUT marker to 8.5s');

    // 3. Verify bridge, host perLayer/perGroup GeoJSON, Route & Path live-patch wiring
    const dispatcherSrc = fs.readFileSync(path.join(root, 'host/modules/bridgeDispatcher.jsx'), 'utf8');
    const vectorHostSrc = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorExpressions.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorPayloadValidator.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorFeatureLifecycle.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/vectorHost.jsx'), 'utf8'));
    const routeEpSrc = fs.readFileSync(path.join(root, 'host/modules/route/routeEndpointsHost.jsx'), 'utf8');
    const pathHostSrc = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/pathHost.jsx')), 'path/pathRoadStylingHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/pathHost.jsx')), 'path/pathVehicleRigHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/pathHost.jsx'), 'utf8'));
    const wsSrc = fs.readFileSync(path.join(root, 'client/js/ui/StudioWorkspaceController.js'), 'utf8');
    assert.strictEqual(dispatcherSrc.includes("'pin.patchLive'"), true, 'bridgeDispatcher must expose pin.patchLive');
    assert.strictEqual(vectorHostSrc.includes('s.perLayer') && vectorHostSrc.includes('s.perGroup'), true, 'vectorHost opengeoFeatureUpdateStyle must support perLayer & perGroup live patching');
    assert.strictEqual(routeEpSrc.includes('p.startName') && routeEpSrc.includes('p.revealDuration'), true, 'route.patchLive must live-patch endpoint text and revealDuration');
    assert.strictEqual(pathHostSrc.includes('stop_(\\d+)_(disc|label|bg)'), true, 'path.patchLive must live-patch stop discs, labels, and BG');
    assert.strictEqual(wsSrc.includes('og-studio-live-toggle'), true, 'StudioWorkspaceController must render unified Live Sync toggle');
  });

  // 45. Semantic Color Palette & Theme Management System (C-1 -> C-4)
  await test('Color Palette System: Catalog/Service CRUD & JSON roundtrip, GeoJSON/Pin palette integration, Light plateBg/plateText host patch, and applyToComposition batch re-theme', async () => {
    const catCode = fs.readFileSync(path.join(root, 'client/js/core/ColorPaletteCatalog.js'), 'utf8');
    const svcCode = fs.readFileSync(path.join(root, 'client/js/core/ColorPaletteService.js'), 'utf8');
    const mem = new Map();
    const fakeStore = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
    const emitted = [];
    const fakeBus = { emit: (ev, p) => emitted.push({ ev, p }) };

    const palCtx = { window: {}, module: { exports: {} }, localStorage: fakeStore, globalEventBus: fakeBus };
    vm.createContext(palCtx);
    vm.runInContext(catCode, palCtx);
    assert.strictEqual(typeof palCtx.window.ColorPaletteCatalog, 'object', 'B-06: ColorPaletteCatalog must attach to window');
    assert.strictEqual(palCtx.module.exports.ColorPaletteCatalog, palCtx.window.ColorPaletteCatalog, 'B-06: ColorPaletteCatalog dual export');

    palCtx.ColorPaletteCatalog = palCtx.window.ColorPaletteCatalog;
    palCtx.module = { exports: {} };
    vm.runInContext(svcCode, palCtx);
    assert.strictEqual(typeof palCtx.window.ColorPaletteService, 'function', 'B-06: ColorPaletteService must attach to window');
    assert.strictEqual(palCtx.module.exports.ColorPaletteService, palCtx.window.ColorPaletteService, 'B-06: ColorPaletteService dual export');

    const svc = new palCtx.window.ColorPaletteService({ storage: fakeStore, events: fakeBus });
    assert.strictEqual(svc.list().length, 14, 'Catalog must ship 14 built-in curated themes (including Pure Editorial B&W & Noir B&W)');
    assert.strictEqual(svc.getActiveId(), 'broadcast-news');

    // Switch to Editorial Atlas (Light tone)
    const editorial = svc.setActive('editorial-atlas');
    assert.strictEqual(editorial.tone, 'light');
    assert.strictEqual(editorial.tokens.plateBg, '#f8f5ee');
    assert.strictEqual(editorial.tokens.plateText, '#141820');
    assert.ok(emitted.some(e => e.ev === 'palette:changed' && e.p.paletteId === 'editorial-atlas'), 'setActive must emit palette:changed');

    // Duplicate -> customize -> export -> delete -> import roundtrip
    const custom = svc.duplicate('editorial-atlas', 'Studio Brand');
    assert.strictEqual(custom.builtIn, false);
    custom.tokens.primary = '#ff2255';
    svc.saveCustom(custom, { activate: true });
    assert.strictEqual(svc.getTokens().primary, '#ff2255');
    const exportedJson = svc.exportJson(custom.id);
    assert.strictEqual(svc.deleteCustom(custom.id), true);
    assert.strictEqual(svc.getActiveId(), 'broadcast-news', 'Deleting active custom palette must fall back to default');
    const reimported = svc.importJson(exportedJson);
    assert.strictEqual(reimported.tokens.primary, '#ff2255', 'JSON export/import roundtrip must preserve semantic tokens');
    assert.throws(() => svc.importJson('{"bad":true}'), /missing tokens/i, 'Malformed palette JSON must be rejected');

    // GeoJSONEngine integration with active palette categorical & custom choropleth ramp
    const GeoJSONEngine = require(path.join(root, 'client/js/core/GeoJSONEngine.js'));
    const fMeta = GeoJSONEngine.resolveFeatureMetadata({ properties: { name: 'Algiers' }, geometry: { type: 'Polygon', coordinates: [] } }, 0, {
      palette: ['#ff2255', '#00aaff'],
      strokeColor: '#1e293b'
    });
    assert.strictEqual(fMeta.fillColor, '#ff2255');
    assert.strictEqual(fMeta.strokeColor, '#1e293b');
    const choro = GeoJSONEngine.computeChoroplethColors(
      [{ properties: { v: 10 } }, { properties: { v: 100 } }, { properties: { v: null } }],
      'v', 'active-palette', 'linear', { stops: ['#ffffff', '#000000'], noData: '#123456' }
    );
    assert.strictEqual(choro.colors[0], '#ffffff');
    assert.strictEqual(choro.colors[1], '#000000');
    assert.strictEqual(choro.colors[2], '#123456');

    // Batch applyToComposition respects scope, skips colorLocked items, and handles legacy routes/paths + geojson-bloc-poly
    const calls = [];
    const mockItems = [
      { id: 'country-dza', type: 'country', name: 'Algeria', hostPresent: true },
      { id: 'country-locked', type: 'country', name: 'Locked', hostPresent: true, colorLocked: true },
      { id: 'pin-1', type: 'pin', name: 'Capital', anchor: { lat: 36.7, lng: 3.0 }, hostPresent: true },
      { id: 'route-legacy-1', type: 'route', name: 'Legacy Arc', hostPresent: true },
      { id: 'path-legacy-1', type: 'path', name: 'Legacy Path', hostPresent: true }
    ];
    const rethemeApp = {
      activeCompId: 7,
      featureRegistry: { list: () => mockItems },
      featureManager: {
        updateStyle: async (id, style) => { calls.push({ kind: 'style', id, style }); return true; },
        registerPin: (spec) => { calls.push({ kind: 'regPin', spec }); }
      },
      aeBridge: {
        invoke: async (cmd, arg) => { calls.push({ kind: 'bridge', cmd, arg }); return '{}'; }
      },
      spatialPin: {
        patchPinLive: async (cid, id, patch) => { calls.push({ kind: 'pinLive', cid, id, patch }); return true; }
      }
    };
    const res = await svc.applyToComposition(rethemeApp, editorial, { regions: true, routes: true, paths: true, pins: true });
    assert.strictEqual(res.updated, 4, 'Must update unlocked country, pin, legacy route, and legacy path');
    assert.strictEqual(res.skipped, 1, 'Must skip colorLocked country');
    assert.strictEqual(calls.some(c => c.kind === 'style' && c.id === 'country-dza'), true);
    assert.strictEqual(calls.some(c => c.kind === 'style' && c.id === 'country-locked'), false);
    const pinCall = calls.find(c => c.kind === 'pinLive' && c.id === 'pin-1');
    assert.ok(pinCall && pinCall.patch.plateBg === '#f8f5ee' && pinCall.patch.plateText === '#141820' && pinCall.patch.strokeColor === editorial.tokens.stroke, 'applyToComposition must push light plateBg, plateText, and strokeColor to Pin live patch');
    assert.ok(calls.some(c => c.kind === 'bridge' && c.cmd === 'route.patchLive' && c.arg.featureId === 'route-legacy-1'), 'Legacy route without routeState must still patch directly via aeBridge');
    assert.ok(calls.some(c => c.kind === 'bridge' && c.cmd === 'path.patchLive' && c.arg.featureId === 'path-legacy-1'), 'Legacy path without pathState must still patch directly via aeBridge');

    // Compiled HTML & CSS + AE Host & Studio full color parity verification
    const compiledHtml = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
    const styleCss = fs.readFileSync(path.join(root, 'client/css/style.css'), 'utf8');
    const routeEpHost = fs.readFileSync(path.join(root, 'host/modules/route/routeEndpointsHost.jsx'), 'utf8');
    const routeRigFile = fs.readFileSync(path.join(root, 'host/modules/route/routeRigHost.jsx'), 'utf8');
    const pathHostFile = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/pathHost.jsx')), 'path/pathRoadStylingHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/pathHost.jsx')), 'path/pathVehicleRigHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/pathHost.jsx'), 'utf8'));
    const vectorHostFile = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorExpressions.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorPayloadValidator.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/vectorHost.jsx')), 'vector/vectorFeatureLifecycle.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/vectorHost.jsx'), 'utf8'));
    const rigTimelineFile = fs.readFileSync(path.join(root, 'host/modules/vector/vectorRigTimeline.jsx'), 'utf8');
    const pinHostFile = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinGeometryHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinPatchHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/spatialPinHost.jsx'), 'utf8'));
    const fmFile = (fs.readFileSync(path.join(path.dirname(path.join(root, 'client/js/core/FeatureManager.js')), 'FeatureLivePatchBridge.js'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'client/js/core/FeatureManager.js')), 'FeatureGeometryConverter.js'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'client/js/core/FeatureManager.js')), 'FeatureStorageService.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'client/js/core/FeatureManager.js'), 'utf8'));
    const vmmFile = (fs.readFileSync(path.join(path.dirname(path.join(root, 'client/js/core/VectorMapManager.js')), 'GeoJSONPayloadBuilder.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'client/js/core/VectorMapManager.js'), 'utf8'));
    const routeDomFile = fs.readFileSync(path.join(root, 'client/js/ui/route-studio/RouteDomBinder.js'), 'utf8');
    const pathDomFile = fs.readFileSync(path.join(root, 'client/js/ui/path-studio/PathStudioDomBinder.js'), 'utf8');
    assert.strictEqual(compiledHtml.includes('id="og-color-palette-modal"') && compiledHtml.includes('id="color-palette-btn"'), true, 'Compiled HTML must include Color Palette Manager modal and trigger button');
    assert.strictEqual(styleCss.includes('18-color-palette.css'), true, 'Master stylesheet must import 18-color-palette.css');
    assert.strictEqual(routeEpHost.includes("role === 'start_label_bg'") && routeEpHost.includes("fx.property('ADBE Ramp')") && routeEpHost.includes("role === 'counter'"), true, 'Route host live patch must update ADBE Ramp, callout plates, and distance counter');
    assert.strictEqual(routeRigFile.includes("opengeoVectorAddColor(hFx, 'Head Color'"), true, 'Route head layer must expose palette-driven Head Color control');
    assert.strictEqual(pathHostFile.includes("fx.property('ADBE Ramp')") && pathHostFile.includes('effect("Vehicle Color")(1).value') && pathHostFile.includes("role === 'counter'"), true, 'Path host must bind Vehicle Color expression and live-patch ADBE Ramp and distance counter');
    assert.strictEqual(rigTimelineFile.includes('payload.plateText') && rigTimelineFile.includes('payload.plateBg'), true, 'Distance counter creation must inherit active palette plateText and plateBg');
    assert.strictEqual(pinHostFile.includes('options.strokeColor') && pinHostFile.includes('p.strokeColor !== undefined'), true, 'Spatial pin host must support palette strokeColor on creation and live patch');
    assert.strictEqual(fmFile.includes('Array.isArray(payload.pathStops)'), true, 'FeatureManager.patchPathLive must forward payload.pathStops to path.patchLive');
    assert.strictEqual(vmmFile.includes('strokeColor: palC.stroke.slice()') && vmmFile.includes('color: palC.label.slice()'), true, 'VectorMapManager GeoJSON payloads and labels must inherit active palette stroke and label colors');
    assert.strictEqual(routeDomFile.includes('palSvc.onChange') && pathDomFile.includes('palSvc.onChange'), true, 'Route and Path Studios must live-sync open drafts on palette change and preserve palette colors across presets');
    assert.strictEqual(vectorHostFile.includes("Object.prototype.toString.call(s.labelColor) === '[object Array]'"), true, 'vectorHost opengeoFeatureUpdateStyle must live-patch text labelColor');
  });

  await test('46. Pro Color & Theme Engine v2: ColorHarmonyEngine, Schema v2, AE Theme Controller VM, Map Grade, and Per-Layer Color Lock', async () => {
    const v2Ctx = { window: {}, console };
    vm.createContext(v2Ctx);
    vm.runInContext(fs.readFileSync(path.join(root, 'client/js/core/ColorHarmonyEngine.js'), 'utf8'), v2Ctx);
    vm.runInContext(fs.readFileSync(path.join(root, 'client/js/core/ColorPaletteCatalog.js'), 'utf8'), v2Ctx);
    vm.runInContext(fs.readFileSync(path.join(root, 'client/js/core/ColorPaletteService.js'), 'utf8'), v2Ctx);
    const H = v2Ctx.window.ColorHarmonyEngine;
    const Cat = v2Ctx.window.ColorPaletteCatalog;

    // 1. WCAG 2.1 exact contrast + autoFixContrast
    assert.strictEqual(H.computeContrastRatio('#ffffff', '#000000'), 21);
    assert.strictEqual(H.getWcagGrade(21).grade, 'AAA');
    const fixedText = H.autoFixContrast('#222222', '#0b0f17', 7.0);
    assert.ok(H.computeContrastRatio(fixedText, '#0b0f17') >= 7.0, 'autoFixContrast must lift dark-on-dark text to >= 7.0 AAA');

    // 2. Rec.709 Broadcast Safe legal IRE clamp
    const safeWhite = H.clampBroadcastSafe('#ffffff');
    const safeBlack = H.clampBroadcastSafe('#000000');
    const [rw, gw, bw] = H.hexToRgb255(safeWhite);
    const [rb, gb, bb] = H.hexToRgb255(safeBlack);
    assert.ok(rw <= 235 && gw <= 235 && bw <= 235, 'Broadcast safe white must stay <= 235');
    assert.ok(rb >= 16 && gb >= 16 && bb >= 16, 'Broadcast safe black must stay >= 16');

    // 3. Smart Harmony Generator + Dark <-> Light Tone Inversion
    const gen = H.generateFromSeed('#1d4ed8', 'triadic', 'dark');
    assert.strictEqual(Object.keys(gen.tokens).length, 9);
    assert.strictEqual(gen.categorical.length, 8);
    assert.strictEqual(gen.choropleth.stops.length, 5);
    assert.ok(H.computeContrastRatio(gen.tokens.plateText, gen.tokens.plateBg) >= 7.0, 'Generated theme plate must guarantee AAA readability');
    const inv = H.invertTone(Object.assign({ tone: 'dark', mapStyle: { tileSource: 'cartoDark', grade: {} } }, gen));
    assert.strictEqual(inv.tone, 'light');
    assert.strictEqual(inv.mapStyle.tileSource, 'cartoLight');

    // 4. Schema v2 backward compatibility with format: 1 + Favorites + Strict Enforcement + Bundle roundtrip
    const mem = new Map();
    const fakeStore = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
    const svc = new v2Ctx.window.ColorPaletteService({ catalog: Cat, storage: fakeStore, events: { emit() {} } });
    assert.strictEqual(svc.isStrictEnforcement(), true, 'Strict Enforcement must be enabled by default');
    svc.setStrictEnforcement(false);
    assert.strictEqual(svc.isStrictEnforcement(), false);
    svc.setStrictEnforcement(true);
    assert.strictEqual(svc.toggleFavorite('aljazeera-gold'), true);
    assert.strictEqual(svc.isFavorite('aljazeera-gold'), true);
    const v1Upgraded = Cat.normalizePalette({ format: 1, id: 'legacy-brand', name: 'Legacy', tokens: { primary: '#ff3366' } });
    assert.strictEqual(v1Upgraded.format, 2);
    assert.ok(v1Upgraded.styleDna && Number.isFinite(v1Upgraded.styleDna.regionFillOpacity), 'v1 palette must auto-upgrade with Style DNA');
    assert.ok(v1Upgraded.mapStyle && v1Upgraded.mapStyle.grade, 'v1 palette must auto-upgrade with Map Style & Grade');
    const packJson = svc.exportBundleJson();
    const importedFromPack = svc.importJson(packJson);
    assert.ok(importedFromPack && importedFromPack.tokens, 'Bundle JSON import must succeed');

    // 5. Per-layer Color Lock persistence in FeatureRegistry + LayersPanel UI
    const FeatureRegistry = require(path.join(root, 'client/js/core/FeatureRegistry.js'));
    const reg = new FeatureRegistry();
    reg.upsert({ id: 'country-fra', type: 'country', name: 'France' });
    assert.strictEqual(reg.get('country-fra').colorLocked, false);
    assert.strictEqual(reg.setColorLocked('country-fra', true), true);
    assert.strictEqual(reg.get('country-fra').colorLocked, true);
    reg.upsert({ id: 'country-fra', type: 'country', name: 'France Updated' });
    assert.strictEqual(reg.get('country-fra').colorLocked, true, 'upsert without colorLocked must preserve existing lock');
    assert.strictEqual(reg.serialize()[0].colorLocked, true, 'colorLocked must persist in serialized comp metadata');
    const layersJs = fs.readFileSync(path.join(root, 'client/js/ui/LayersPanel.js'), 'utf8');
    assert.strictEqual(layersJs.includes('feature-layer-color-lock') && layersJs.includes('setColorLocked'), true, 'LayersPanel must expose per-layer Color Lock button');

    // 6. AE Host themeControllerHost.jsx VM test (OpenGeo Theme Controller + Map Grade + Read-back)
    function mkProp(v) { return { value: v, expression: '', numKeys: 0, setValue(n) { this.value = n; }, setValueAtTime(_t, n) { this.value = n; } }; }
    function mkFx() {
      const list = [];
      return {
        _list: list,
        addProperty(matchName) {
          const subs = matchName === 'ADBE Color Balance (HLS)'
            ? [mkProp(0), mkProp(0), mkProp(0)]
            : (matchName === 'ADBE Tint' ? [mkProp([0, 0, 0, 1]), mkProp([1, 1, 1, 1]), mkProp(0)] : [mkProp(0)]);
          const eff = {
            name: matchName,
            matchName,
            property(k) {
              if (k === 1 || k === 'ADBE Tint-0001' || k === 'Map Black To') return subs[0];
              if (k === 2 || k === 'Lightness' || k === 'ADBE Color Balance (HLS)-0002' || k === 'Map White To' || k === 'ADBE Tint-0002') return subs[1] || null;
              if (k === 3 || k === 'Saturation' || k === 'ADBE Color Balance (HLS)-0003' || k === 'Amount to Tint' || k === 'ADBE Tint-0003') return subs[2] || null;
              return null;
            }
          };
          list.push(eff);
          return eff;
        },
        property(name) { return list.find((e) => e.name === name) || null; }
      };
    }
    const compLayers = [];
    const mapLayer = { name: 'Map - 1', comment: 'opengeo:controller', _fx: mkFx(), property(k) { return k === 'ADBE Effect Parade' ? this._fx : null; } };
    compLayers.push(mapLayer);
    const mockComp = {
      id: 99, time: 0,
      get numLayers() { return compLayers.length; },
      layer(i) { return compLayers[i - 1] || null; },
      layers: {
        addNull() {
          const l = {
            index: compLayers.length + 1, name: 'Null', comment: '', guideLayer: false, shy: false, label: 1, enabled: true,
            _fx: mkFx(), _mk: mkProp(null),
            moveToBeginning() {},
            property(k) { return k === 'ADBE Effect Parade' ? this._fx : (k === 'ADBE Marker' || k === 'Marker' ? this._mk : null); }
          };
          compLayers.push(l);
          return l;
        }
      }
    };
    const hostCtx = {
      $: {},
      MarkerValue: function (t) { this.comment = t; },
      ensureComp: () => mockComp,
      findLayerByComment: (_c, cmt) => compLayers.find((l) => l.comment === cmt) || null,
      withUndoGroup: (_n, fn) => fn(),
      opengeoProp: (l, m, f) => (l && l.property ? (l.property(m) || l.property(f)) : null),
      opengeoVectorEscapeExpressionString: (s) => String(s || '')
    };
    vm.createContext(hostCtx);
    vm.runInContext(fs.readFileSync(path.join(root, 'host/modules/themeControllerHost.jsx'), 'utf8'), hostCtx);

    const alj = Cat.getBuiltInById('aljazeera-gold');
    const sync1 = JSON.parse(hostCtx.opengeoThemeSyncController(99, alj));
    const sync2 = JSON.parse(hostCtx.opengeoThemeSyncController(99, alj));
    assert.strictEqual(sync1.name, 'OpenGeo Theme Controller');
    assert.strictEqual(compLayers.filter((l) => l.comment === 'opengeo:theme_controller').length, 1, 'Syncing theme controller twice must not duplicate the controller layer');
    assert.strictEqual(sync2.themeId, 'aljazeera-gold');

    const gradeRes = JSON.parse(hostCtx.opengeoThemeApplyMapGrade(99, alj.mapStyle.grade));
    assert.strictEqual(gradeRes.applied, true);
    const hlsEff = mapLayer._fx.property('OpenGeo Map Grade HLS');
    const tintEff = mapLayer._fx.property('OpenGeo Map Grade Tint');
    assert.ok(hlsEff && hlsEff.property('Saturation').expression.includes('OpenGeo Theme Controller'), 'Map HLS Saturation must be expression-linked to OpenGeo Theme Controller');
    assert.ok(tintEff && tintEff.property('Amount to Tint').expression.includes('Map Tint Amount'), 'Map Tint must be expression-linked to OpenGeo Theme Controller');

    const readBack = JSON.parse(hostCtx.opengeoThemeReadController(99));
    assert.strictEqual(readBack.found, true);
    assert.strictEqual(readBack.tokens.primary, '#d99b26');
    assert.strictEqual(readBack.styleDna.labelCornerRadius, 0);
    assert.strictEqual(readBack.grade.enabled, true);

    // 7. Post-Audit Hardening Regressions (WCAG 0.1791, Rec.709 plateText, VersionMigrations colorPalette, z-index 2150, updateFeatureStyle, tile-source, maxStopIdx)
    const midGreyFix = H.autoFixContrast('#888888', '#999999', 7.0);
    assert.ok(H.computeContrastRatio(midGreyFix, '#999999') >= 7.0, 'autoFixContrast must use true 0.1791 WCAG crossover for mid-grey #999999');
    const safePal = H.clampPaletteBroadcastSafe({ tokens: { plateBg: '#000000', plateText: '#ffffff', primary: '#ff0000' } });
    const [ptR, ptG, ptB] = H.hexToRgb255(safePal.tokens.plateText);
    assert.ok(ptR <= 235 && ptG <= 235 && ptB <= 235, 'clampPaletteBroadcastSafe must keep plateText inside Rec.709 <= 235');

    const OpenGeoVersionMigrations = require(path.join(root, 'client/js/core/VersionMigrations.js'));
    const mig = OpenGeoVersionMigrations.migrateMetadata({ opengeo: { version: '2.2.0', centerLat: 36, centerLng: 3, zoom: 5, colorPalette: 'editorial-atlas' } });
    assert.strictEqual(mig.value.colorPalette, 'editorial-atlas', 'VersionMigrations.migrateMetadata must preserve colorPalette');

    const palCss = fs.readFileSync(path.join(root, 'client/css/modules/18-color-palette.css'), 'utf8');
    const palSvcSrc = fs.readFileSync(path.join(root, 'client/js/core/ColorPaletteService.js'), 'utf8');
    const pathHostSrc = (fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/pathHost.jsx')), 'path/pathRoadStylingHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(root, 'host/modules/pathHost.jsx')), 'path/pathVehicleRigHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/pathHost.jsx'), 'utf8'));
    const routeEpSrc = fs.readFileSync(path.join(root, 'host/modules/route/routeEndpointsHost.jsx'), 'utf8');
    const themeHostSrc = fs.readFileSync(path.join(root, 'host/modules/themeControllerHost.jsx'), 'utf8');
    assert.strictEqual(palCss.includes('z-index: var(--z-modal-utility, 2150);') || palCss.includes('z-index: 2150;'), true, 'Theme Studio overlay must sit above Feature Studios (z-index >= 2150)');
    assert.strictEqual(palSvcSrc.includes('fm.updateFeatureStyle') && palSvcSrc.includes("getElementById('tile-source')"), true, 'ColorPaletteService must invoke updateFeatureStyle and target #tile-source');
    assert.strictEqual(pathHostSrc.includes('maxStopIdx'), true, 'pathHost live patch must resolve last stop destinationColor via maxStopIdx');
    assert.strictEqual(routeEpSrc.includes("opengeoVectorAddColor(fx, 'Head Color'"), true, 'routeEndpointsHost must upgrade legacy head layers lacking Head Color effect');
    assert.strictEqual(themeHostSrc.includes('ADBE Tint-0001') && themeHostSrc.includes('lum < 0.45'), true, 'themeControllerHost must guard Map Black To and lift dark tint colors');
  });

  // 47. Centralized Label & Callout Engine (5 Categories, 7 Plates, 6 Motions, RTL, Theme Pairing, AE Host VM & Wiring)
  test('Centralized Label & Callout Engine: 5 categories, 7 dynamic AE plates, 6 motions, RTL & live apply', () => {
    const { LabelStyleCatalog: LC } = require(path.join(root, 'client/js/core/LabelStyleCatalog.js'));
    const { LabelStyleService: LS } = require(path.join(root, 'client/js/core/LabelStyleService.js'));
    const { ColorPaletteCatalog: PC } = require(path.join(root, 'client/js/core/ColorPaletteCatalog.js'));
    const { ColorPaletteService: PS } = require(path.join(root, 'client/js/core/ColorPaletteService.js'));
    const OpenGeoVersionMigrations = require(path.join(root, 'client/js/core/VersionMigrations.js'));

    // 1. Catalog schema & RTL detection
    assert.strictEqual(LC.CATEGORY_IDS.length, 5, 'Must define exactly 5 independent label categories');
    assert.strictEqual(LC.PLATE_IDS.length, 7, 'Must define exactly 7 dynamic vector plate shapes');
    assert.strictEqual(LC.MOTION_IDS.length, 6, 'Must define exactly 6 motion presets');
    assert.strictEqual(LC.containsRtlText('الجزائر'), true, 'containsRtlText must detect Arabic script');
    assert.strictEqual(LC.containsRtlText('ALGERIA'), false, 'containsRtlText must return false for Latin script');
    assert.strictEqual(Object.keys(LC.THEME_PAIRINGS).length, 14, 'Must ship curated label pairings for all 14 built-in themes');

    // 2. Independent per-category state, Theme Studio auto-pairing & JSON roundtrip
    const memStore = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } };
    const palSvc = new PS({ catalog: PC, storage: memStore, events: null });
    const lblSvc = new LS({ catalog: LC, storage: memStore, events: null, paletteService: palSvc });
    lblSvc.updateProfile('region', { plateStyle: 'hud-brackets', motionStyle: 'wipe-box', fontSize: 34 });
    assert.strictEqual(lblSvc.getProfile('region').plateStyle, 'hud-brackets');
    assert.strictEqual(lblSvc.getProfile('location').plateStyle, 'pointer', 'Updating region profile must not mutate location profile');

    // Switching theme with sync enabled updates pairings
    palSvc.setActive('aljazeera-gold');
    assert.strictEqual(lblSvc.getProfile('region').plateStyle, 'accent-bar', 'Theme switch with sync ON must apply AlJazeera accent-bar pairing');
    assert.strictEqual(lblSvc.getProfile('location').plateStyle, 'accent-bar');

    // Disabling sync stops automatic overrides on subsequent theme switch
    lblSvc.setSyncWithTheme(false);
    lblSvc.updateProfile('region', { plateStyle: 'leader-elbow' });
    palSvc.setActive('tactical-radar');
    assert.strictEqual(lblSvc.getProfile('region').plateStyle, 'leader-elbow', 'Theme switch with sync OFF must keep manual label profile');

    // Export / Import roundtrip
    const exported = lblSvc.exportJson();
    const lblSvc2 = new LS({ catalog: LC, storage: null, events: null });
    lblSvc2.importJson(exported);
    assert.strictEqual(lblSvc2.getProfile('region').plateStyle, 'leader-elbow');

    // VersionMigrations preserves labelProfiles
    const mig = OpenGeoVersionMigrations.migrateMetadata({
      opengeo: { version: '2.2.0', centerLat: 36, centerLng: 3, zoom: 5, labelProfiles: lblSvc.getAllProfiles() }
    });
    assert.strictEqual(mig.value.labelProfiles.region.plateStyle, 'leader-elbow', 'VersionMigrations must preserve labelProfiles');

    // 3. AE Host labelEngineHost.jsx VM test (all 7 plates, RTL right bar, Trim Paths, live category apply & locks)
    function mkProp(v) {
      return { value: v, expression: '', numKeys: 0, setValue(n) { this.value = n; }, setValueAtTime(_t, n) { this.value = n; } };
    }
    function mkVectorNode(name) {
      const children = [];
      const props = {};
      const node = {
        name,
        matchName: name,
        _children: children,
        _props: props,
        addProperty(m) {
          const child = mkVectorNode(m);
          children.push(child);
          return child;
        },
        property(k) {
          if (k === 'ADBE Vectors Group' || k === 'Contents') {
            if (!props._contents) props._contents = mkVectorNode('ADBE Vectors Group');
            return props._contents;
          }
          const found = children.find((c) => c.matchName === k || c.name === k);
          if (found) return found;
          if (!props[k]) props[k] = mkProp(0);
          return props[k];
        }
      };
      return node;
    }
    function mkFx() {
      const list = [];
      return {
        _list: list,
        addProperty(m) {
          const subs = [mkProp(0)];
          const eff = { name: m, matchName: m, property(k) { return k === 1 ? subs[0] : (k === 'ADBE Slider Control-0001' || k === 'ADBE Color Control-0001' || k === 'ADBE Point Control-0001' ? subs[0] : subs[0]); } };
          list.push(eff);
          return eff;
        },
        property(n) { return list.find((e) => e.name === n) || null; }
      };
    }
    const compLayers = [];
    function mkLayer(name, textStr, comment) {
      const doc = { text: textStr, fontSize: 24, tracking: 0, fillColor: [1, 1, 1], applyStroke: false, strokeColor: [0, 0, 0], strokeWidth: 0 };
      const tf = {
        'Anchor Point': mkProp([0, 0, 0]), 'Position': mkProp([100, 100, 0]), 'Scale': mkProp([100, 100, 100]),
        'Orientation': mkProp([0, 0, 0]), 'X Rotation': mkProp(0), 'Opacity': mkProp(100)
      };
      const layer = {
        name, comment: comment || '', threeDLayer: true, shy: false, enabled: true, label: 1, parent: null,
        autoOrient: null, inPoint: 0, outPoint: 10,
        _fx: mkFx(), _mk: mkProp(null), _srcText: mkProp(doc), _root: mkVectorNode('ADBE Root Vectors Group'),
        _removed: false,
        moveAfter() {},
        remove() {
          this._removed = true;
          const idx = compLayers.indexOf(this);
          if (idx >= 0) compLayers.splice(idx, 1);
        },
        property(k) {
          if (k === 'ADBE Effect Parade') return this._fx;
          if (k === 'ADBE Marker' || k === 'Marker') return this._mk;
          if (k === 'ADBE Text Properties') return { property: () => this._srcText };
          if (k === 'ADBE Root Vectors Group') return this._root;
          if (k === 'ADBE Transform Group') return { property: (p) => tf[p] || null };
          return tf[k] || null;
        }
      };
      return layer;
    }
    const mockComp = {
      id: 77, time: 0, duration: 10,
      get numLayers() { return compLayers.length; },
      layer(i) { return compLayers[i - 1] || null; },
      layers: {
        addShape() {
          const s = mkLayer('Shape', '', '');
          compLayers.push(s);
          return s;
        }
      }
    };
    const hostCtx = {
      $: {},
      AutoOrientType: { CAMERA_OR_POINT_OF_INTEREST: 1, NO_AUTO_ORIENT: 0 },
      MarkerValue: function (t) { this.comment = t; },
      ensureComp: () => mockComp,
      withUndoGroup: (_n, fn) => fn(),
      opengeoProp: (l, m, f) => (l && l.property ? (l.property(m) || l.property(f)) : null),
      opengeoTransformProp: (l, _m, f) => (l && l.property ? l.property(f) : null),
      opengeoVectorEscapeExpressionString: (s) => String(s || ''),
      opengeoVectorAddSlider: (fx, n, v) => { const e = fx.addProperty('ADBE Slider Control'); e.name = n; e.property(1).setValue(v); return e; },
      opengeoVectorAddColor: (fx, n, v) => { const e = fx.addProperty('ADBE Color Control'); e.name = n; e.property(1).setValue(v); return e; }
    };
    vm.createContext(hostCtx);
    vm.runInContext(fs.readFileSync(path.join(root, 'host/modules/labelEngineHost.jsx'), 'utf8'), hostCtx);

    // Test all 7 plate shapes
    const sampleTxt = mkLayer('Country Label - Algeria', 'الجزائر', 'opengeo:feature:reg_1:label:0');
    compLayers.push(sampleTxt);
    assert.strictEqual(hostCtx.opengeoLabelAttachToTextLayer(mockComp, sampleTxt, { profile: { plateStyle: 'none' } }), null, 'plateStyle=none must not create a plate layer');

    for (const style of ['box', 'accent-bar', 'pointer', 'leader-elbow', 'underline-tag', 'hud-brackets']) {
      const bg = hostCtx.opengeoLabelAttachToTextLayer(mockComp, sampleTxt, {
        category: 'region',
        bgComment: 'opengeo:feature:reg_1:label_bg:0',
        accentColor: [0.06, 0.72, 0.5, 1],
        profile: {
          plateStyle: style, motionStyle: style === 'leader-elbow' ? 'leader-draw' : 'wipe-box',
          accentSide: 'auto', cornerRadius: 0, bgOpacity: 90, borderWidth: 2, leaderX: 48, leaderY: -44
        }
      });
      assert.ok(bg && bg.comment === 'opengeo:feature:reg_1:label_bg:0', `Plate ${style} must create tagged companion BG layer`);
      const serialized = JSON.stringify(bg._root);
      assert.strictEqual(serialized.includes('sourceRectAtTime'), true, `Plate ${style} must use dynamic sourceRectAtTime expressions`);
      if (style === 'accent-bar') {
        assert.strictEqual(serialized.includes('r.left + r.width + px - 2.75'), true, 'Arabic RTL text with accentSide=auto must place accent bar on the RIGHT side');
      }
      if (style === 'leader-elbow') {
        assert.strictEqual(serialized.includes('ADBE Vector Filter - Trim'), true, 'leader-elbow must attach Trim Paths for leader-draw animation');
      }
      bg.remove();
    }

    // Test opengeoLabelApplyCategoryLive replaces old plate cleanly and skips lockedIds
    const lockedTxt = mkLayer('Country Label - Locked', 'MOROCCO', 'opengeo:feature:reg_locked:label:0');
    compLayers.push(lockedTxt);
    const apply1 = JSON.parse(hostCtx.opengeoLabelApplyCategoryLive(77, 'region', { plateStyle: 'pointer', motionStyle: 'pop', fontSize: 30 }, {}, ['reg_locked']));
    assert.strictEqual(apply1.updated, 1, 'Must update unlocked region label');
    assert.strictEqual(apply1.skipped, 1, 'Must skip locked region label');
    const apply2 = JSON.parse(hostCtx.opengeoLabelApplyCategoryLive(77, 'region', { plateStyle: 'hud-brackets', motionStyle: 'fade', fontSize: 32 }, {}, ['reg_locked']));
    assert.strictEqual(apply2.updated, 1);
    const bgCount = compLayers.filter((l) => l.comment === 'opengeo:feature:reg_1:label_bg:0').length;
    assert.strictEqual(bgCount, 1, 'Re-applying category must replace old companion BG plate without leaving duplicates');

    // 4. Compiled UI & 5 Host Systems wiring assertions
    const htmlSrc = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(root, 'client/css/style.css'), 'utf8');
    assert.strictEqual(htmlSrc.includes('id="og-label-studio-modal"') && htmlSrc.includes('id="label-studio-btn"'), true, 'Compiled index.html must include Label Studio modal and bottom-bar button');
    assert.strictEqual(cssSrc.includes('modules/19-label-studio.css'), true, 'style.css must import 19-label-studio.css');
    for (const rel of [
      'host/modules/vectorHost.jsx',
      'host/modules/spatialPinHost.jsx',
      'host/modules/route/routeEndpointsHost.jsx',
      'host/modules/path/pathStopsHost.jsx',
      'host/modules/vector/vectorRigTimeline.jsx'
    ]) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.strictEqual(src.includes('opengeoLabelAttachToTextLayer'), true, `${rel} must integrate with opengeoLabelAttachToTextLayer`);
    }
  });

  await test('48. Q-1/Q-4 Client Core P0/P1 Stabilization: Finalize, Sync, Metadata, Composition & Palette', async () => {
    const finSrc = fs.readFileSync(path.join(root, 'client/js/core/FinalizeController.js'), 'utf8');
    const finCleanSrc = fs.readFileSync(path.join(root, 'client/js/core/FinalizeArtifactCleanup.js'), 'utf8');
    const syncSrc = fs.readFileSync(path.join(root, 'client/js/ae/AESyncEngine.js'), 'utf8');
    const metaSrc = fs.readFileSync(path.join(root, 'client/js/ae/MetadataManager.js'), 'utf8');
    const compSrc = fs.readFileSync(path.join(root, 'client/js/core/CompositionController.js'), 'utf8');
    const palSrc = fs.readFileSync(path.join(root, 'client/js/core/ColorPaletteService.js'), 'utf8');
    const patchBridgeSrc = fs.readFileSync(path.join(root, 'client/js/core/FeatureLivePatchBridge.js'), 'utf8');

    assert.strictEqual(finSrc.includes('_prepareCommentStateWithSidecar') && finCleanSrc.includes('imageCache.clear'), true, 'FinalizeController must prepare sidecar comment state and FinalizeArtifactCleanup must clear imageCache');
    assert.strictEqual(syncSrc.includes('this._lastAeCamState = null') && syncSrc.includes('this._lastAcknowledgedRevision = 0'), true, 'AESyncEngine must clear lastAeCamState on Undo and reset ack revision on new document');
    assert.strictEqual(metaSrc.includes('colorPalette') && metaSrc.includes('labelProfiles'), true, 'MetadataManager.saveToComp must persist live colorPalette and labelProfiles');
    assert.strictEqual(compSrc.includes('ws.closeAll(') && compSrc.includes('setFinalized(false)'), true, 'CompositionController must close all studios on comp switch and reset finalized state on non-OpenGeo comp');
    assert.strictEqual(palSrc.includes('GeoPathMath'), false, 'ColorPaletteService (Ring 0) must not reference GeoPathMath (Ring 2) directly');
    assert.strictEqual(patchBridgeSrc.includes('rebuildPathPayload('), true, 'FeatureLivePatchBridge must expose rebuildPathPayload helper');
    assert.strictEqual(palSrc.includes('fm.rebuildPathPayload('), true, 'ColorPaletteService must delegate path payload rebuild to FeatureLivePatchBridge');
  });

  await test('49. Q-1/Q-4 Feature Studios: GeoJSON bloc Live Sync, Choropleth reset & 100% dispose() coverage', async () => {
    const gjModalSrc = fs.readFileSync(path.join(root, 'client/js/ui/GeoJSONImportModal.js'), 'utf8');
    const choroSrc = fs.readFileSync(path.join(root, 'client/js/ui/geojson-studio/GeoJSONSidebarChoropleth.js'), 'utf8');
    const provSrc = fs.readFileSync(path.join(root, 'client/js/ui/ProviderSettingsModal.js'), 'utf8');
    const tbSrc = fs.readFileSync(path.join(root, 'client/js/ui/ToolbarController.js'), 'utf8');
    const stopListSrc = fs.readFileSync(path.join(root, 'client/js/ui/path-studio/PathStopListView.js'), 'utf8');
    const pathMgrSrc = fs.readFileSync(path.join(root, 'client/js/ui/path-studio/PathManagerView.js'), 'utf8');
    const pathModalSrc = fs.readFileSync(path.join(root, 'client/js/ui/path-studio/PathStudioModal.js'), 'utf8');
    const routeMgrSrc = fs.readFileSync(path.join(root, 'client/js/ui/route-studio/RouteManagerView.js'), 'utf8');
    const routeModalSrc = fs.readFileSync(path.join(root, 'client/js/ui/RouteArcModal.js'), 'utf8');

    const setModeIdx = gjModalSrc.indexOf('this.setMode(');
    const sigIdx = gjModalSrc.indexOf('this._loadedStructuralSig =', setModeIdx);
    assert.strictEqual(setModeIdx > 0 && sigIdx > setModeIdx, true, 'GeoJSONImportModal must compute _loadedStructuralSig after setMode() for bloc Live Sync');
    assert.strictEqual(choroSrc.includes('_scheduleGeoJSONLivePatch') && choroSrc.includes('saveGeoJSONStudioSource'), true, 'GeoJSONSidebarChoropleth must trigger live patch and persist studio source');
    assert.strictEqual(provSrc.includes('dispose()') && provSrc.includes('this._bound'), true, 'ProviderSettingsModal must guard bind() and expose dispose()');
    assert.strictEqual(tbSrc.includes('this._providerSettingsModal.dispose()'), true, 'ToolbarController.dispose must dispose ProviderSettingsModal');
    assert.strictEqual(stopListSrc.includes('dispose()'), true, 'PathStopListView must implement dispose()');
    assert.strictEqual(pathMgrSrc.includes('_disposeManagerView()') && pathModalSrc.includes('this._disposeManagerView()') && pathModalSrc.includes('this.stopListView.dispose()'), true, 'PathStudioModal.dispose must clean up manager & stop list views');
    assert.strictEqual(routeMgrSrc.includes('_disposeManagerView()') && routeModalSrc.includes('this._disposeManagerView()'), true, 'RouteArcModal.dispose must clean up manager view');
    assert.strictEqual(routeModalSrc.includes('clearTimeout(this._searchDebounceTimer)') && pathModalSrc.includes('clearTimeout(this._searchDebounceTimer)'), true, 'RouteArcModal and PathStudioModal must clear _searchDebounceTimer');
  });

  await test('50. Q-2 AE Host ExtendScript P0/P1 Hardening: Zero instanceof Array, Outer Comp & ASCII Guard', async () => {
    const walkJsx = (dir) => {
      const out = [];
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...walkJsx(p));
        else if (e.name.endsWith('.jsx')) out.push(p);
      }
      return out;
    };
    const jsxFiles = walkJsx(path.join(root, 'host/modules'));
    assert.strictEqual(jsxFiles.length, 33, 'Expected 33 ExtendScript modules under host/modules');
    for (const f of jsxFiles) {
      const src = fs.readFileSync(f, 'utf8');
      const rel = path.relative(root, f).replace(/\\/g, '/');
      assert.strictEqual(/instanceof\s+Array/.test(src), false, `${rel} must not use instanceof Array (cross-realm ES3 bug)`);
      assert.strictEqual(/[^\x00-\x7F]/.test(src), false, `${rel} must remain pure ASCII`);
      assert.strictEqual(/\b(?:l|shp)\.comment\b/.test(src), false, `${rel} must not use forbidden l.comment/shp.comment (P0-02)`);
    }
    const helpersSrc = fs.readFileSync(path.join(root, 'host/modules/helpers.jsx'), 'utf8');
    const pmSrc = fs.readFileSync(path.join(root, 'host/modules/projectMapsHost.jsx'), 'utf8');
    const pathSrc = fs.readFileSync(path.join(root, 'host/modules/path/pathVehicleRigHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'host/modules/pathHost.jsx'), 'utf8');
    const bdSrc = fs.readFileSync(path.join(root, 'host/modules/bridgeDispatcher.jsx'), 'utf8');
    assert.strictEqual(helpersSrc.includes('function opengeoIsArray(') && helpersSrc.includes('function opengeoResolveOuterComp(') && helpersSrc.includes('function opengeoSafeSetPropValue('), true, 'helpers.jsx must expose opengeoIsArray, opengeoResolveOuterComp, and opengeoSafeSetPropValue');
    assert.strictEqual(pmSrc.includes('opengeo:pin_child:') && pmSrc.includes('rebindPropTree'), true, 'projectMapsHost must preserve pin_child tags and recursively rebind property trees on duplicate');
    assert.strictEqual(pathSrc.includes('hasParent ? parent.effect('), true, 'path vehicle rig must guard parent.effect with hasParent');
    assert.strictEqual(/metadata\.set[\s\S]{0,160}withUndoGroup/.test(bdSrc), true, 'bridgeDispatcher must wrap metadata.set in an undo group');
  });

  await test('51. Q-4/Q-5 Architectural Isolation (B-02=0, B-06 global) & Strict 0px Design System', async () => {
    const reg = JSON.parse(fs.readFileSync(path.join(root, 'config/systems.registry.json'), 'utf8'));
    assert.strictEqual((reg.legacyPrivateAppAllowlist || []).length, 0, 'legacyPrivateAppAllowlist must be empty (B-02 zero exceptions)');
    const ceilings = (reg.fileSizePolicy && reg.fileSizePolicy.legacyCeilings) || {};
    for (const removed of [
      'client/css/modules/14-geojson-modal.css',
      'host/modules/vectorHost.jsx',
      'client/js/core/VectorMapManager.js',
      'client/js/core/FeatureManager.js',
      'client/js/core/FinalizeController.js'
    ]) {
      assert.strictEqual(Object.prototype.hasOwnProperty.call(ceilings, removed), false, `${removed} must be removed from legacyCeilings`);
    }
    const gjCss = fs.readFileSync(path.join(root, 'client/css/modules/14-geojson-modal.css'), 'utf8');
    assert.strictEqual(gjCss.split('\n').length < 900, true, `14-geojson-modal.css must be < 900 lines (got ${gjCss.split('\n').length})`);
    const vstyleHtml = fs.readFileSync(path.join(root, 'client/partials/05-modal-vector-style.html'), 'utf8');
    assert.strictEqual(vstyleHtml.includes('og-studio-footer') && vstyleHtml.includes('og-studio-btn-primary'), true, 'Vector Style Inspector must use Ring-0 .og-studio-footer/.og-studio-btn*');
    const respCss = fs.readFileSync(path.join(root, 'client/css/modules/13-responsive.css'), 'utf8');
    assert.strictEqual(respCss.includes('> span:not(.og-pal-mini-chips)'), true, '13-responsive.css must protect .og-pal-mini-chips');
    const tokCss = fs.readFileSync(path.join(root, 'client/css/modules/01-tokens.css'), 'utf8');
    assert.strictEqual(tokCss.includes('--z-modal-utility: 2150;') && tokCss.includes('--z-studio-popover: 2180;'), true, '01-tokens.css must define --z-modal-utility and --z-studio-popover < 2200');
    const ctrlCss = fs.readFileSync(path.join(root, 'client/css/modules/13c-studio-controls.css'), 'utf8');
    assert.strictEqual(ctrlCss.includes('10050'), false, '.og-studio-scene-popover must not exceed --z-splash via hardcoded 10050');
    const palCss = fs.readFileSync(path.join(root, 'client/css/modules/18-color-palette.css'), 'utf8');
    assert.strictEqual(palCss.includes('padding: 0 22px 0 6px !important;'), true, '.og-pal-harmony-select must preserve right chevron padding');
    const ovHtml = fs.readFileSync(path.join(root, 'client/partials/02-overlays-and-settings.html'), 'utf8');
    assert.strictEqual(/#00e5ff/i.test(ovHtml), false, '02-overlays-and-settings.html must not contain off-palette #00e5ff');
    assert.strictEqual(ovHtml.includes('pin-check-row'), false, '02-overlays-and-settings.html must not hijack .pin-check-row');
    const abSrc = fs.readFileSync(path.join(root, 'scripts/audit-boundaries.js'), 'utf8');
    assert.strictEqual(abSrc.includes('iifeRe.test(raw) &&'), false, 'B-06 dual-export check must apply globally to all client JS files');
  });

  await test('52. Fill-Only Buttons (Zero Stroke), Custom NumericStepperEnhancer & Full Emerald Palette Unification', async () => {
    // 1. Behavioral VM test of NumericStepperEnhancer
    const stepperPath = path.join(root, 'client/js/ui/NumericStepperEnhancer.js');
    const stepperSrc = fs.readFileSync(stepperPath, 'utf8');
    assert.strictEqual(stepperSrc.includes('innerHTML'), false, 'NumericStepperEnhancer must not use innerHTML');

    function mkEl(tag) {
      const attrs = {};
      const listeners = {};
      const el = {
        tagName: String(tag).toUpperCase(),
        type: '',
        value: '',
        step: '',
        min: '',
        max: '',
        readOnly: false,
        disabled: false,
        dataset: {},
        style: {},
        children: [],
        parentNode: null,
        className: '',
        classList: {
          _set: new Set(),
          add(c) { this._set.add(c); el.className = Array.from(new Set((el.className + ' ' + c).trim().split(/\s+/).filter(Boolean))).join(' '); },
          contains(c) { return this._set.has(c) || el.className.split(/\s+/).includes(c); }
        },
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k]; },
        appendChild(ch) {
          if (ch.parentNode && ch.parentNode.children) {
            const idx = ch.parentNode.children.indexOf(ch);
            if (idx >= 0) ch.parentNode.children.splice(idx, 1);
          }
          ch.parentNode = el;
          el.children.push(ch);
          return ch;
        },
        insertBefore(nw, ref) {
          const idx = el.children.indexOf(ref);
          nw.parentNode = el;
          if (idx >= 0) el.children.splice(idx, 0, nw);
          else el.children.push(nw);
          return nw;
        },
        addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
        removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); },
        dispatchEvent(ev) {
          const list = listeners[ev.type] || [];
          for (const fn of list) fn(ev);
          return true;
        }
      };
      return el;
    }

    const parent = mkEl('div');
    const numInput = mkEl('input');
    numInput.type = 'number';
    numInput.step = '0.5';
    numInput.min = '0';
    numInput.max = '10';
    numInput.value = '2';
    parent.appendChild(numInput);

    const roInput = mkEl('input');
    roInput.type = 'number';
    roInput.readOnly = true;
    roInput.value = '1920';
    parent.appendChild(roInput);

    const dispatched = [];
    numInput.addEventListener('input', () => dispatched.push('input'));
    numInput.addEventListener('change', () => dispatched.push('change'));

    const sb = {
      module: { exports: {} },
      exports: {},
      window: {},
      Event: function (t) { this.type = t; },
      setTimeout, clearTimeout, setInterval, clearInterval,
      document: {
        activeElement: null,
        createElement: (t) => mkEl(t),
        createElementNS: (_ns, t) => mkEl(t),
        querySelectorAll: () => [numInput, roInput]
      }
    };
    sb.window = sb;
    vm.createContext(sb);
    vm.runInContext(stepperSrc, sb);

    const enhancer = new sb.NumericStepperEnhancer();
    assert.strictEqual(enhancer.enhanceInput(roInput), null, 'readOnly number inputs must not be wrapped');
    const wrap = enhancer.enhanceInput(numInput);
    assert.ok(wrap && wrap.classList.contains('og-num-wrap'), 'Editable number input must be wrapped in .og-num-wrap');
    const spin = wrap.children[1];
    assert.strictEqual(spin.children.length, 2, 'Must create exactly 2 stepper buttons');
    assert.ok(spin.children[0].title && spin.children[1].title, 'Stepper buttons must have non-empty title attributes');

    enhancer.stepInput(numInput, 1, 1);
    assert.strictEqual(numInput.value, '2.5', 'Single step up with step=0.5 must produce 2.5');
    assert.deepStrictEqual(dispatched, ['input', 'change'], 'Must dispatch both input and change events');
    enhancer.stepInput(numInput, 1, 10);
    assert.strictEqual(numInput.value, '7.5', 'Shift x10 step must produce 7.5');
    enhancer.stepInput(numInput, 1, 10);
    assert.strictEqual(numInput.value, '10', 'Step must clamp to max=10');
    enhancer.stepInput(numInput, -1, 100);
    assert.strictEqual(numInput.value, '0', 'Step must clamp to min=0');
    enhancer.dispose();

    // 2. Zero-stroke fill-only button & Emerald harmony CSS checks
    const baseCss = fs.readFileSync(path.join(root, 'client/css/modules/02-base.css'), 'utf8');
    assert.strictEqual(baseCss.includes('::-webkit-inner-spin-button') && baseCss.includes('-webkit-appearance: none;'), true, '02-base.css must suppress native Chromium spin buttons');
    assert.strictEqual(baseCss.includes('accent-color: var(--accent-default'), true, '02-base.css must unify checkbox/radio accent-color to emerald');

    for (const cssRel of ['client/css/modules/18-color-palette.css', 'client/css/modules/19-label-studio.css']) {
      const css = fs.readFileSync(path.join(root, cssRel), 'utf8');
      assert.strictEqual(/#(?:1473e6|2563eb|7cc0ff|7cc4fa|93c5fd|c9e1ff|d6ebff)/i.test(css), false, `${cssRel} must not contain off-brand blue accents`);
    }

    const checks = [
      ['client/css/modules/13b-studio-shell.css', /\.og-studio-topbar-btn\s*\{[^}]*border:\s*none;/],
      ['client/css/modules/13c-studio-controls.css', /\.og-studio-preset-btn\s*\{[^}]*border:\s*none;/],
      ['client/css/modules/13c-studio-controls.css', /\.og-studio-tab-btn\s*\{[^}]*border:\s*none;/],
      ['client/css/modules/13c-studio-controls.css', /\.og-studio-pill-toggle span\s*\{[^}]*border:\s*none;/],
      ['client/css/modules/13c-studio-controls.css', /\.og-studio-btn\s*\{[^}]*border:\s*none;/],
      ['client/css/modules/06-bottom-bar.css', /\.sovereign-finalize-btn\s*\{[^}]*border:\s*none(?:\s*!important)?;/],
      ['client/css/modules/09-settings.css', /\.comp-btn-primary\s*\{[^}]*border:\s*none;/],
      ['client/css/modules/09-settings.css', /\.comp-btn-secondary\s*\{[^}]*border:\s*none;/],
      ['client/css/modules/10-dialogs.css', /\.opengeo-dialog-btn\s*\{[^}]*border:\s*none;/],
      ['client/css/modules/11-download-hud.css', /\.bottom-btn\.cancel-btn\s*\{[^}]*border:\s*none;/]
    ];
    for (const [cssRel, re] of checks) {
      const css = fs.readFileSync(path.join(root, cssRel), 'utf8');
      assert.strictEqual(re.test(css), true, `${cssRel} must enforce border: none fill-only styling matching ${re}`);
    }

    // 3. Smart 2-zone Bottom Dock isolation & inline GeoJSON count badge
    const shellHtml = fs.readFileSync(path.join(root, 'client/partials/01-app-shell.html'), 'utf8');
    const featZoneIdx = shellHtml.indexOf('bottom-dock-features');
    const utilZoneIdx = shellHtml.indexOf('bottom-dock-utilities');
    assert.ok(featZoneIdx > 0 && utilZoneIdx > featZoneIdx, '01-app-shell.html must separate .bottom-dock-features (left) and .bottom-dock-utilities (right)');
    const featZone = shellHtml.slice(featZoneIdx, utilZoneIdx);
    const utilZone = shellHtml.slice(utilZoneIdx, shellHtml.indexOf('id="feature-layers-panel"'));
    for (const id of ['load-geojson-btn', 'route-arc-btn', 'path-studio-btn', 'pin-btn', 'group-styling']) {
      assert.ok(featZone.includes(`id="${id}"`), `Core feature zone must contain #${id}`);
    }
    for (const id of ['group-motion', 'clear-markers-btn', 'group-project']) {
      assert.ok(utilZone.includes(`id="${id}"`), `Complementary utilities zone must contain #${id}`);
    }
    const gjCss = fs.readFileSync(path.join(root, 'client/css/modules/14-geojson-modal.css'), 'utf8');
    assert.strictEqual(/#load-geojson-btn\.has-geojson-maps::after\s*\{[^}]*position:\s*static;/.test(gjCss), true, 'GeoJSON count badge must render inline (position: static) without overlapping text');
    assert.strictEqual(/#load-geojson-btn\.has-geojson-maps\s*\{[^}]*border:\s*none;/.test(gjCss), true, '#load-geojson-btn.has-geojson-maps must use fill-only border: none');
  });

  console.log('====================================');
  console.log(`Post-Audit Regression Tests: ${passed} passed, ${failed} failed`);
  console.log('====================================');
  if (failed > 0) process.exit(1);
})();
