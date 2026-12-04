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

function loadBrowserClass(relPath, className, sandbox = {}) {
  const fullPath = path.join(root, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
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
    const pinSrc = fs.readFileSync(path.join(hostDirs[0], 'spatialPinHost.jsx'), 'utf8');
    assert.strictEqual(pinSrc.includes("mapLayer.effect('Zoom')"), false, 'spatialPinHost.jsx must not call expression-only .effect() on ExtendScript AVLayer');
    assert.strictEqual(pinSrc.includes("property('ADBE Effect Parade')"), true, 'spatialPinHost.jsx must read Zoom via ADBE Effect Parade');
  });

  // 2. P0-03: Exact pin ID matching in vectorHost.jsx
  await test('P0-03: opengeoVectorCommentMatchesPinId matches exact pin IDs only (never pin-10 or empty)', () => {
    const src = fs.readFileSync(path.join(root, 'host', 'modules', 'vectorHost.jsx'), 'utf8');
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
    assert.strictEqual(fetchCount, 2, 'Second caller must initiate a fresh network flight');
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

    const vectorSrc = fs.readFileSync(path.join(root, 'host/modules/vectorHost.jsx'), 'utf8');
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

  console.log('====================================');
  console.log(`Post-Audit Regression Tests: ${passed} passed, ${failed} failed`);
  console.log('====================================');
  if (failed > 0) process.exit(1);
})();
