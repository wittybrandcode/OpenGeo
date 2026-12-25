'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const NetworkPolicy = require(path.join(ROOT, 'client/js/core/NetworkPolicy.js'));
const GeoJSONValidator = require(path.join(ROOT, 'client/js/core/GeoJSONValidator.js'));
const StoragePathService = require(path.join(ROOT, 'client/js/core/StoragePathService.js'));
const GeoJSONLibraryService = require(path.join(ROOT, 'client/js/core/GeoJSONLibraryService.js'));
const AdminBoundaryService = require(path.join(ROOT, 'client/js/core/AdminBoundaryService.js'));

global.NetworkPolicy = NetworkPolicy;
global.GeoJSONValidator = GeoJSONValidator;
global.StoragePathService = StoragePathService;

function makeResponse(body, { status = 200, url = '', contentLength } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: {
      get(name) {
        if (String(name).toLowerCase() === 'content-length') {
          return contentLength !== undefined ? String(contentLength) : null;
        }
        return null;
      }
    },
    async text() {
      return text;
    }
  };
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function runTests() {
  const cacheDir = makeTempDir('opengeo-admin-cache-');
  const libDir = makeTempDir('opengeo-admin-lib-');

  try {
    // 1. Metadata + GeoJSON normalization, open-ring closing, coordinate clamping & disk cache
    let calls = 0;
    const mockMeta = {
      boundaryName: 'Algeria',
      boundaryISO: 'DZA',
      boundaryType: 'ADM1',
      boundaryLicense: 'CC-BY 4.0',
      'boundarySource-1': 'geoBoundaries',
      admUnitCount: 2,
      simplifiedGeometryGeoJSON: 'https://github.com/wmgeolab/geoBoundaries/raw/main/dza.geojson'
    };
    const mockGj = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { shapeName: 'Algiers', shapeISO: 'DZ-16' },
          geometry: {
            type: 'Polygon',
            // Intentionally unclosed ring and one slightly out-of-range latitude to test clamping
            coordinates: [[[3.0, 36.7], [3.2, 36.7], [3.2, 92.0], [3.0, 36.9]]]
          }
        },
        {
          type: 'Feature',
          properties: { shapeName: 'Oran', shapeISO: 'DZ-31' },
          geometry: {
            type: 'Polygon',
            coordinates: [[[-0.7, 35.6], [-0.5, 35.6], [-0.5, 35.8], [-0.7, 35.6]]]
          }
        }
      ]
    };
    const svc = new AdminBoundaryService({
      cacheDir,
      fetchImpl: async (url) => {
        calls++;
        if (url.includes('/api/current/gbOpen/DZA/ADM1/')) {
          return makeResponse(mockMeta, { url });
        }
        return makeResponse(mockGj, { url: 'https://github.com/wmgeolab/geoBoundaries/raw/main/dza.geojson' });
      }
    });

    const first = await svc.fetchCountryBoundaries('DZA', { level: 'ADM1', countryName: 'Algeria' });
    assert.strictEqual(first.ok, true, 'first fetch should succeed');
    assert.strictEqual(first.source, 'network');
    assert.strictEqual(first.featureCount, 2);
    assert.strictEqual(first.validation.features[0].properties.name, 'Algiers', 'shapeName must mirror to name');
    assert.strictEqual(first.validation.features[0].properties.isoCode, 'DZ-16', 'shapeISO must mirror to isoCode');
    const ring0 = first.validation.features[0].geometry.coordinates[0];
    assert.deepStrictEqual(ring0[0], ring0[ring0.length - 1], 'open polygon ring must auto-close');
    assert.strictEqual(ring0[2][1], 90, 'out-of-range latitude must clamp to 90');
    assert.strictEqual(calls, 2, 'should fetch metadata + geojson');

    // Second call hits compressed disk cache (0 network calls)
    const second = await svc.fetchCountryBoundaries('DZA', { level: 'ADM1', countryName: 'Algeria' });
    assert.strictEqual(second.ok, true);
    assert.strictEqual(second.source, 'cache');
    assert.strictEqual(calls, 2, 'cache hit must make zero network calls');

    // 2. NetworkPolicy enforcement: reject non-HTTPS redirect
    const redirectSvc = new AdminBoundaryService({
      cacheDir: makeTempDir('opengeo-admin-redir-'),
      fetchImpl: async () => makeResponse(mockMeta, { url: 'http://insecure.example.com/meta.json' })
    });
    const redirRes = await redirectSvc.fetchCountryBoundaries('FRA', { level: 'ADM1', countryName: 'France' });
    assert.strictEqual(redirRes.ok, false);
    assert.strictEqual(redirRes.code, 'NETWORK_REDIRECT_REJECTED');

    // 3. 404 returns ADMIN_BOUNDARY_NOT_FOUND
    const notFoundSvc = new AdminBoundaryService({
      cacheDir,
      fetchImpl: async (url) => makeResponse('Not Found', { status: 404, url })
    });
    const nfRes = await notFoundSvc.fetchCountryBoundaries('MCO', { level: 'ADM1', countryName: 'Monaco' });
    assert.strictEqual(nfRes.ok, false);
    assert.strictEqual(nfRes.code, 'ADMIN_BOUNDARY_NOT_FOUND');

    // 4. Stale cache offline fallback when network fails
    const staleSvc = new AdminBoundaryService({
      cacheDir,
      ttlMs: -1, // force stale
      fetchImpl: async () => { throw new Error('ECONNREFUSED'); }
    });
    const offlineRes = await staleSvc.fetchCountryBoundaries('DZA', { level: 'ADM1', countryName: 'Algeria' });
    assert.strictEqual(offlineRes.ok, true, 'stale cache must serve offline fallback');
    assert.strictEqual(offlineRes.source, 'offline-cache');

    // 5. Adaptive decimation when total points > 100,000
    const denseRing = [];
    for (let i = 0; i < 105000; i++) {
      const angle = (i / 105000) * Math.PI * 2;
      denseRing.push([2 + Math.cos(angle), 35 + Math.sin(angle)]);
    }
    denseRing.push([denseRing[0][0], denseRing[0][1]]);
    const denseRes = svc._finalizeResult('TUN', 'ADM1', 'Tunisia', 'network', {}, {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { shapeName: 'DenseRegion' },
        geometry: { type: 'Polygon', coordinates: [denseRing] }
      }]
    });
    assert.strictEqual(denseRes.ok, true, 'decimated dense polygon must pass GeoJSONValidator');
    assert.ok(denseRes.points <= 90000, `expected <= 90000 points after decimation, got ${denseRes.points}`);

    // 6. Seamless synergy with GeoJSONLibraryService (full + subset + sha256 dedup)
    const lib = new GeoJSONLibraryService({ libraryDir: libDir });
    const fullSave = await lib.saveEntry(first.geojson, { explicitName: 'Algeria — All States', originalFileName: first.fileName });
    assert.strictEqual(fullSave.deduplicated, false);
    assert.strictEqual(fullSave.entry.featureCount, 2);
    const dupSave = await lib.saveEntry(first.geojson, { explicitName: 'Algeria Duplicate', originalFileName: first.fileName });
    assert.strictEqual(dupSave.deduplicated, true, 're-saving identical country states must deduplicate by sha256');
    assert.strictEqual(dupSave.entry.id, fullSave.entry.id);
    const subset = { type: 'FeatureCollection', features: [first.geojson.features[0]] };
    const subSave = await lib.saveEntry(subset, { explicitName: 'Algeria — Algiers Only', originalFileName: 'algiers.geojson', isSubset: true });
    assert.strictEqual(subSave.deduplicated, false);
    assert.strictEqual((await lib.listEntries()).length, 2);

    // 7. ADM3 communes support & graceful 404
    const adm3Svc = new AdminBoundaryService({
      cacheDir,
      fetchImpl: async (url) => {
        if (url.includes('/DZA/ADM3/')) {
          return makeResponse({
            boundaryName: 'Algeria', boundaryISO: 'DZA', boundaryType: 'ADM3',
            simplifiedGeometryGeoJSON: 'https://github.com/wmgeolab/geoBoundaries/raw/main/dza-adm3.geojson'
          }, { url });
        }
        return makeResponse(mockGj, { url: 'https://github.com/wmgeolab/geoBoundaries/raw/main/dza-adm3.geojson' });
      }
    });
    const adm3Res = await adm3Svc.fetchCountryBoundaries('DZA', { level: 'ADM3', countryName: 'Algeria' });
    assert.strictEqual(adm3Res.ok, true, 'ADM3 fetch should succeed');
    assert.strictEqual(adm3Res.level, 'ADM3');
    assert.ok(adm3Res.fileName.includes('Communes (ADM3)'), `expected Communes label, got ${adm3Res.fileName}`);

    // 8. searchRegions filters node entries, ranks relation/municipality first, caches query
    let searchCalls = 0;
    const osmCacheDir = makeTempDir('opengeo-osm-cache-');
    try {
      const osmSvc = new AdminBoundaryService({
        cacheDir: osmCacheDir,
        fetchImpl: async (url) => {
          searchCalls++;
          if (url.includes('nominatim.openstreetmap.org/search')) {
            return makeResponse([
              { osm_type: 'node', osm_id: 999, name: 'Point Only', display_name: 'Point Only', type: 'bus_stop', lat: '36.7', lon: '3.1' },
              { osm_type: 'way', osm_id: 222, name: 'Quartier Test', display_name: 'Quartier Test, Algiers', addresstype: 'neighbourhood', lat: '36.7', lon: '3.1' },
              { osm_type: 'relation', osm_id: 111, name: 'Bab Ezzouar', display_name: 'Bab Ezzouar, Algiers, Algeria', addresstype: 'municipality', address: { country_code: 'dz' }, lat: '36.72', lon: '3.18' }
            ], { url });
          }
          if (url.includes('osm_ids=R111')) {
            return makeResponse({
              type: 'FeatureCollection',
              features: [{
                type: 'Feature',
                properties: { name: 'Bab Ezzouar', display_name: 'Bab Ezzouar, Algiers, Algeria', addresstype: 'municipality' },
                geometry: { type: 'Polygon', coordinates: [[[3.15, 36.70], [3.20, 36.70], [3.20, 36.75], [3.15, 36.70]]] }
              }]
            }, { url });
          }
          if (url.includes('osm_ids=W222')) {
            return makeResponse({
              type: 'FeatureCollection',
              features: [{
                type: 'Feature',
                properties: { name: 'Quartier Test', display_name: 'Quartier Test, Algiers', addresstype: 'neighbourhood' },
                geometry: { type: 'Polygon', coordinates: [[[3.10, 36.70], [3.14, 36.70], [3.14, 36.74], [3.10, 36.70]]] }
              }]
            }, { url });
          }
          if (url.includes('osm_ids=R333')) {
            return makeResponse({
              type: 'FeatureCollection',
              features: [{ type: 'Feature', properties: { name: 'NoPoly' }, geometry: { type: 'Point', coordinates: [3.1, 36.7] } }]
            }, { url });
          }
          return makeResponse('Not Found', { status: 404, url });
        }
      });

      const s1 = await osmSvc.searchRegions('بلدية باب الزوار');
      assert.strictEqual(s1.ok, true);
      assert.strictEqual(s1.results.length, 2, 'node results must be filtered out');
      assert.strictEqual(s1.results[0].key, 'R111', 'municipality relation must rank first');
      assert.strictEqual(s1.results[0].countryCode, 'DZ');
      const s2 = await osmSvc.searchRegions('بلدية باب الزوار');
      assert.strictEqual(s2.cached, true);
      assert.strictEqual(searchCalls, 1, 'repeated search must hit memory cache');

      // 9. fetchOsmRegionBoundary lookup, cache, no-polygon error, and redirect guard
      const b1 = await osmSvc.fetchOsmRegionBoundary({ osmType: 'relation', osmId: '111', name: 'Bab Ezzouar', adminType: 'municipality' });
      assert.strictEqual(b1.ok, true);
      assert.strictEqual(b1.source, 'network');
      assert.strictEqual(b1.geojson.features[0].properties.osmId, 'R111');
      assert.strictEqual(b1.geojson.features[0].properties.name, 'Bab Ezzouar');
      const callsAfterFirst = searchCalls;
      const b2 = await osmSvc.fetchOsmRegionBoundary({ osmType: 'relation', osmId: '111', name: 'Bab Ezzouar', adminType: 'municipality' });
      assert.strictEqual(b2.ok, true);
      assert.strictEqual(b2.source, 'cache');
      assert.strictEqual(searchCalls, callsAfterFirst, 'OSM cache hit must make 0 network calls');

      const noPoly = await osmSvc.fetchOsmRegionBoundary({ osmType: 'relation', osmId: '333', name: 'NoPoly' });
      assert.strictEqual(noPoly.ok, false);
      assert.strictEqual(noPoly.code, 'ADMIN_BOUNDARY_NO_POLYGON');

      // 9b. Offline stale fallback & insecure redirect guard for OSM lookup
      const osmOffline = new AdminBoundaryService({
        cacheDir: osmCacheDir, ttlMs: -1,
        fetchImpl: async () => { throw new Error('ENETUNREACH'); }
      });
      const bOffline = await osmOffline.fetchOsmRegionBoundary({ osmType: 'relation', osmId: '111' });
      assert.strictEqual(bOffline.ok, true);
      assert.strictEqual(bOffline.source, 'offline-cache');

      const osmRedir = new AdminBoundaryService({
        cacheDir: makeTempDir('opengeo-osm-redir-'),
        fetchImpl: async () => makeResponse({}, { url: 'http://insecure.example.com/lookup' })
      });
      const bRedir = await osmRedir.fetchOsmRegionBoundary({ osmType: 'relation', osmId: '555' });
      assert.strictEqual(bRedir.ok, false);
      assert.strictEqual(bRedir.code, 'NETWORK_REDIRECT_REJECTED');

      // 10. mergeFeatureCollections appends & deduplicates by osmId, validates & saves to Library
      const bOther = await osmSvc.fetchOsmRegionBoundary({ osmType: 'way', osmId: '222', name: 'Quartier Test', adminType: 'neighbourhood' });
      assert.strictEqual(bOther.ok, true);
      const merged1 = AdminBoundaryService.mergeFeatureCollections(b1.geojson.features, bOther.geojson.features);
      assert.strictEqual(merged1.addedCount, 1);
      assert.strictEqual(merged1.geojson.features.length, 2);
      const mergedDup = AdminBoundaryService.mergeFeatureCollections(merged1.geojson.features, b1.geojson.features);
      assert.strictEqual(mergedDup.addedCount, 0);
      assert.strictEqual(mergedDup.skippedCount, 1);
      const mergedVal = new GeoJSONValidator().parse(merged1.geojson, { sourceBytes: 2048 });
      assert.strictEqual(mergedVal.ok, true, 'merged multi-municipality collection must pass GeoJSONValidator');
      const savedMerged = await lib.saveEntry(merged1.geojson, { explicitName: 'Bab Ezzouar + Quartier', originalFileName: 'merged-communes.geojson' });
      assert.strictEqual(savedMerged.entry.featureCount, 2);
    } finally {
      fs.rmSync(osmCacheDir, { recursive: true, force: true });
    }

    console.log('[PASS] admin-boundary-service.test.js (10/10 assertions passed)');
  } finally {
    fs.rmSync(cacheDir, { recursive: true, force: true });
    fs.rmSync(libDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('[FAIL] admin-boundary-service.test.js:', err);
  process.exit(1);
});
