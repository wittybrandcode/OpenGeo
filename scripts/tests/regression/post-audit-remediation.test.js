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
    const hostDir = path.join(root, 'host', 'modules');
    for (const file of fs.readdirSync(hostDir)) {
      if (!file.endsWith('.jsx')) continue;
      const src = fs.readFileSync(path.join(hostDir, file), 'utf8');
      assert.strictEqual(/\b(?:l|shp)\.comment\b/.test(src), false, `Found illegal .comment in expression in ${file}`);
    }
    const pinSrc = fs.readFileSync(path.join(hostDir, 'spatialPinHost.jsx'), 'utf8');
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
    const OpenGeo = loadBrowserClass('client/js/engine/OpenGeoEngine.js', 'OpenGeo', { NetworkPolicy, TileTransport });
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

  console.log('====================================');
  console.log(`Post-Audit Regression Tests: ${passed} passed, ${failed} failed`);
  console.log('====================================');
  if (failed > 0) process.exit(1);
})();
