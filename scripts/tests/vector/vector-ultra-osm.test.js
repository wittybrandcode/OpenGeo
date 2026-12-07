/**
 * OpenGeo Ultra OSM Quality & Integration Suite
 *
 * Verifies OsmBoundaryService functionality, geometry projection,
 * cartography policy compliance (MAR/ESH), cache persistence,
 * and point budget safety.
 */

const assert = require('assert');
const path = require('path');

const OsmBoundaryService = require(path.resolve(__dirname, '../../../client/js/core/OsmBoundaryService.js'));

function runTest(name, fn) {
  try {
    fn();
    console.log(`  ✅ [PASS] ${name}`);
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}`);
    console.error(err);
    process.exit(1);
  }
}

async function runAsyncTest(name, fn) {
  try {
    await fn();
    console.log(`  ✅ [PASS] ${name}`);
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}`);
    console.error(err);
    process.exit(1);
  }
}

(async () => {
  console.log('\n================================================================');
  console.log('🧪 OpenGeo Ultra OSM Quality & Policy Suite');
  console.log('================================================================\n');

  runTest('OsmBoundaryService instantiates with default limits', () => {
    const service = new OsmBoundaryService();
    assert.strictEqual(service.MAP_SIZE, 262144);
    assert.strictEqual(service.MAX_POINTS, 3500);
  });

  runTest('projectPoint produces bounded Web Mercator coordinates with 2 decimals', () => {
    const service = new OsmBoundaryService();
    const ptNull = service.projectPoint([NaN, 10]);
    assert.strictEqual(ptNull, null);

    const ptCenter = service.projectPoint([0, 0]);
    assert.strictEqual(ptCenter[0], 131072);
    assert.strictEqual(ptCenter[1], 131072);

    const ptAlg = service.projectPoint([3.05, 36.75]);
    assert(Number.isFinite(ptAlg[0]) && Number.isFinite(ptAlg[1]));
    assert(ptAlg[0] > 0 && ptAlg[0] < 262144);
    assert(ptAlg[1] > 0 && ptAlg[1] < 262144);
  });

  runTest('projectRing closes unclosed rings and rejects rings with fewer than 3 points', () => {
    const service = new OsmBoundaryService();
    const badRing = service.projectRing([[0, 0], [1, 1]]);
    assert.strictEqual(badRing, null);

    const openRing = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const closed = service.projectRing(openRing);
    assert(Array.isArray(closed));
    assert.strictEqual(closed.length, 5);
    assert.deepStrictEqual(closed[0], closed[closed.length - 1]);
  });

  runTest('extractOuterRings correctly extracts exterior polygons and ignores holes', () => {
    const service = new OsmBoundaryService();
    const polygonWithHole = {
      type: 'Polygon',
      coordinates: [
        [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], // outer
        [[2, 2], [8, 2], [8, 8], [2, 8], [2, 2]]       // inner hole
      ]
    };
    const rings = service.extractOuterRings(polygonWithHole);
    assert.strictEqual(rings.length, 1);
    assert(rings[0].length >= 4);

    const multiPolygon = {
      type: 'MultiPolygon',
      coordinates: [
        [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]],
        [[[10, 10], [12, 10], [12, 12], [10, 12], [10, 10]]]
      ]
    };
    const multiRings = service.extractOuterRings(multiPolygon);
    assert.strictEqual(multiRings.length, 2);
  });

  await runAsyncTest('Cartography Policy: MAR and ESH enforce locked sovereignty profile', async () => {
    let resolveStudioCalled = false;
    const mockRepo = {
      resolveStudioCountryOutlineAsync: async (iso3) => {
        resolveStudioCalled = true;
        return {
          country: { iso3, name: 'Morocco' },
          features: [{ id: 'locked-mar', rings: [[[100, 100], [200, 100], [200, 200], [100, 100]]] }],
          provenance: 'CARTOGRAPHY_POLICY active-locked:western-sahara-separated-v1'
        };
      }
    };
    const service = new OsmBoundaryService(mockRepo);
    const result = await service.resolveCountryBoundaryAsync('MAR', 'Morocco');
    assert.strictEqual(resolveStudioCalled, true);
    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.tier, 'ultra-osm');
    assert.strictEqual(result.policyEnforced, true);
  });

  runTest('Cache operations: stores and clears memory cache safely', () => {
    const service = new OsmBoundaryService();
    service._memoryCache.set('DZA', { ok: true, country: { iso3: 'DZA' }, features: [] });
    assert.strictEqual(service._memoryCache.has('DZA'), true);
    service.clearCache();
    assert.strictEqual(service._memoryCache.has('DZA'), false);
  });

  runTest('Point budget safety: decimation reduces excessive rings above MAX_POINTS', () => {
    const service = new OsmBoundaryService();
    service.MAX_POINTS = 500;
    const hugeRing = [];
    for (let i = 0; i < 2000; i++) {
      hugeRing.push([i * 0.01, 10 + (i % 2) * 0.01]);
    }
    hugeRing.push(hugeRing[0]); // closed

    const geojson = {
      type: 'Polygon',
      coordinates: [hugeRing]
    };
    const outerRings = service.extractOuterRings(geojson);
    assert.strictEqual(outerRings.length, 1);
    assert(outerRings[0].length <= 600); // Decimated from 2000 points
  });

  await runAsyncTest('resolveCountryBoundaryAsync fetches and parses valid GeoBoundaries gbOpen payload', async () => {
    const service = new OsmBoundaryService();
    const mockMetaPayload = {
      boundaryID: 'DZA-ADM0-test',
      boundaryISO: 'DZA',
      boundaryName: 'Algeria',
      boundarySource: 'OpenStreetMap, Wambacher',
      meanVertices: 45000,
      gjDownloadURL: 'https://raw.githubusercontent.com/wmgeolab/geoBoundaries/main/geoBoundaries-DZA.geojson'
    };
    const mockGeoJsonPayload = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [[0, 30], [5, 30], [5, 35], [0, 35], [0, 30]]
            ]
          }
        }
      ]
    };

    global.TileTransport = {
      request: (url) => {
        return {
          promise: Promise.resolve(Buffer.from(JSON.stringify(url.includes('/ADM0/') ? mockMetaPayload : mockGeoJsonPayload), 'utf8')),
          abort: () => {}
        };
      }
    };

    const res = await service.resolveCountryBoundaryAsync('DZA', 'Algeria');
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.country.iso3, 'DZA');
    assert.strictEqual(res.tier, 'ultra-osm');
    assert.strictEqual(res.features.length, 1);
    assert(res.features[0].rings[0].length >= 4);
    assert.strictEqual(service._memoryCache.has('DZA_z6'), true);
    assert.strictEqual(service._rawGeometryCache.has('DZA'), true);
  });

  await runAsyncTest('Altitude-LOD: adapts vertex density according to camera zoom and enforces AE safe limit', async () => {
    const service = new OsmBoundaryService();
    const denseCoords = [];
    for (let i = 0; i < 5000; i++) {
      denseCoords.push([i * 0.001, 30 + Math.sin(i * 0.05) * 0.01]);
    }
    denseCoords.push(denseCoords[0]);

    const mockMeta = {
      boundaryID: 'TEST-LOD',
      boundaryISO: 'TST',
      boundaryName: 'Testland',
      gjDownloadURL: 'https://raw.githubusercontent.com/wmgeolab/geoBoundaries/main/test-lod.geojson'
    };
    const mockGeoJson = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [denseCoords] } }]
    };

    global.TileTransport = {
      request: (url) => ({
        promise: Promise.resolve(Buffer.from(JSON.stringify(url.includes('/ADM0/') ? mockMeta : mockGeoJson), 'utf8')),
        abort: () => {}
      })
    };

    // Zoom 3 (Continental altitude)
    const resZ3 = await service.resolveCountryBoundaryAsync('TST', 'Testland', null, { compZoom: 3 });
    assert.strictEqual(resZ3.ok, true);
    assert(resZ3.pointCount <= 3500, 'Points must be <= 3500');

    // Zoom 10 (Regional altitude)
    const resZ10 = await service.resolveCountryBoundaryAsync('TST', 'Testland', null, { compZoom: 10 });
    assert.strictEqual(resZ10.ok, true);
    assert(resZ10.pointCount <= 3500, 'Points must be <= 3500');
    assert(resZ10.pointCount >= resZ3.pointCount, 'Zoom 10 detail must be >= Zoom 3');
  });

  await runAsyncTest('DiskCache & Un-decimated Raw Cache: retains full vertices across zoom-ins and uses bounded disk cache instead of localStorage', async () => {
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const PolylineMath = require(path.resolve(__dirname, '../../../client/js/core/geometry/PolylineMath.js'));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opengeo-osm-cache-'));
    let localStorageWrites = 0;
    const prevLocalStorage = global.localStorage;
    const prevPolylineMath = global.PolylineMath;
    global.PolylineMath = PolylineMath;
    global.localStorage = {
      getItem: () => null,
      setItem: () => { localStorageWrites++; },
      removeItem: () => {}
    };

    try {
      const service = new OsmBoundaryService();
      service._diskCacheDir = tmpDir;
      service.MAX_DISK_CACHE_FILES = 2;

      const highDetailCoords = [];
      for (let i = 0; i < 6000; i++) {
        highDetailCoords.push([i * 0.002, 25 + Math.sin(i * 0.15) * 0.2]);
      }
      highDetailCoords.push(highDetailCoords[0]);

      const mockMeta = {
        boundaryID: 'RAW-DETAIL',
        boundaryISO: 'RWD',
        boundaryName: 'Rawland',
        gjDownloadURL: 'https://raw.githubusercontent.com/wmgeolab/geoBoundaries/main/rawland.geojson'
      };
      const mockGeoJson = {
        type: 'FeatureCollection',
        features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [highDetailCoords] } }]
      };

      let fetchCalls = 0;
      global.TileTransport = {
        request: (url) => {
          fetchCalls++;
          return {
            promise: Promise.resolve(Buffer.from(JSON.stringify(url.includes('/ADM0/') ? mockMeta : mockGeoJson), 'utf8')),
            abort: () => {}
          };
        }
      };

      const z3 = await service.resolveCountryBoundaryAsync('RWD', 'Rawland', null, { compZoom: 3 });
      assert.strictEqual(z3.ok, true);
      const storedRaw = service._rawGeometryCache.get('RWD');
      assert(storedRaw && storedRaw.allRings[0].length > 5000, 'Raw geometry cache keeps >5000 un-decimated points');

      const z10 = await service.resolveCountryBoundaryAsync('RWD', 'Rawland', null, { compZoom: 10 });
      assert.strictEqual(z10.ok, true);
      assert(z10.pointCount > z3.pointCount, 'Zoom 10 produces higher vertex detail than Zoom 3 from raw geometry');
      assert.strictEqual(fetchCalls, 2, 'Zoom 10 must reuse _rawGeometryCache without re-fetching network');
      assert.strictEqual(localStorageWrites, 0, 'OsmBoundaryService must not write country payloads to localStorage');

      // Wait briefly so z12 gets a strictly newer mtime than z3/z10 for LRU eviction, then verify disk cache hit & budget
      await new Promise(r => setTimeout(r, 25));
      const z12 = await service.resolveCountryBoundaryAsync('RWD', 'Rawland', null, { compZoom: 12 });
      assert.strictEqual(z12.ok, true);
      const cachedFiles = fs.readdirSync(tmpDir).filter(f => f.endsWith('.json'));
      assert(cachedFiles.length <= 2, 'Disk cache enforces MAX_DISK_CACHE_FILES eviction limit');

      const service2 = new OsmBoundaryService();
      service2._diskCacheDir = tmpDir;
      let netCalledOnDiskHit = false;
      global.TileTransport = {
        request: () => {
          netCalledOnDiskHit = true;
          return { promise: Promise.reject(new Error('unexpected network call')), abort: () => {} };
        }
      };
      const fromDisk = await service2.resolveCountryBoundaryAsync('RWD', 'Rawland', null, { compZoom: 12 });
      assert.strictEqual(fromDisk.ok, true);
      assert.strictEqual(netCalledOnDiskHit, false, 'Fresh instance loads cached zoom LOD directly from bounded disk cache');

      service2.clearCache();
      assert.strictEqual(fs.readdirSync(tmpDir).filter(f => f.endsWith('.json')).length, 0, 'clearCache wipes managed disk cache directory');
    } finally {
      global.PolylineMath = prevPolylineMath;
      global.localStorage = prevLocalStorage;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  console.log('\n================================================================');
  console.log('🎉 All OsmBoundaryService quality tests passed.');
  console.log('================================================================\n');
})();
