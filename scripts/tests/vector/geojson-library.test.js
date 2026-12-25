'use strict';

/**
 * Local Reusable GeoJSON Library Tests
 * Verifies:
 *  1. StoragePathService.getGeoJSONLibraryDir() resolves outside volatile cache.
 *  2. GeoJSONLibraryService saves gzipped .geojson.gz + lightweight index.json.
 *  3. sha256 deduplication prevents duplicate files.
 *  4. loadEntry, renameEntry, toggleFavorite (sorts favorites first), deleteEntry.
 *  5. Path traversal rejection & GeoJSONLibraryView full/subset builder.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '..', '..', '..');
const StoragePathService = require(path.join(root, 'client/js/core/StoragePathService.js'));
const GeoJSONLibraryService = require(path.join(root, 'client/js/core/GeoJSONLibraryService.js'));
const GeoJSONLibraryView = require(path.join(root, 'client/js/ui/geojson-studio/GeoJSONLibraryView.js'));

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

const sampleFC = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Algiers' },
      geometry: {
        type: 'Polygon',
        coordinates: [[[3.0, 36.7], [3.2, 36.7], [3.2, 36.9], [3.0, 36.9], [3.0, 36.7]]]
      }
    },
    {
      type: 'Feature',
      properties: { name: 'Oran' },
      geometry: {
        type: 'Point',
        coordinates: [-0.63, 35.69]
      }
    }
  ]
};

(async () => {
  console.log('Running Local GeoJSON Library tests...');

  await test('StoragePathService.getGeoJSONLibraryDir resolves a persistent library path', () => {
    const dir = StoragePathService.getGeoJSONLibraryDir();
    assert(typeof dir === 'string' && dir.length > 0, 'Library dir must be non-empty');
    assert(dir.toLowerCase().includes('geojson'), 'Library dir must target geojson folder');
  });

  await test('GeoJSONLibraryService handles gzip save, dedup, load, favorite sort, rename, delete & traversal guard', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opengeo-gjlib-'));
    try {
      const svc = new GeoJSONLibraryService({ libraryDir: tmpDir });
      assert.strictEqual(svc.isAvailable(), true);

      // Save #1
      const r1 = await svc.saveEntry(sampleFC, { originalFileName: 'algeria-test.geojson' });
      assert.strictEqual(r1.deduplicated, false);
      assert.strictEqual(r1.entry.name, 'algeria-test');
      assert.strictEqual(r1.entry.featureCount, 2);
      assert.strictEqual(r1.entry.geometrySummary, 'Mixed');
      assert(fs.existsSync(path.join(tmpDir, `${r1.entry.id}.geojson.gz`)));
      assert(fs.existsSync(path.join(tmpDir, 'index.json')));

      // Dedup save
      const rDup = await svc.saveEntry(sampleFC, { originalFileName: 'duplicate.geojson' });
      assert.strictEqual(rDup.deduplicated, true);
      assert.strictEqual(rDup.entry.id, r1.entry.id);

      // Save #2 (different content)
      const secondFC = { type: 'FeatureCollection', features: [sampleFC.features[0]] };
      const r2 = await svc.saveEntry(secondFC, { explicitName: 'Algiers Only', isSubset: true });
      assert.strictEqual(r2.deduplicated, false);

      // Favorite #1 so it sorts first
      await svc.toggleFavorite(r1.entry.id);
      let list = await svc.listEntries();
      assert.strictEqual(list.length, 2);
      assert.strictEqual(list[0].id, r1.entry.id, 'Favorite entry must sort first');

      // Rename #2
      const renamed = await svc.renameEntry(r2.entry.id, 'Algiers Wilaya');
      assert.strictEqual(renamed.name, 'Algiers Wilaya');

      // Load #1 and verify round-trip
      const loaded = await svc.loadEntry(r1.entry.id);
      assert.deepStrictEqual(loaded.data, sampleFC);
      assert(loaded.rawBytes > 0);

      // Stats
      const stats = await svc.getStats();
      assert.strictEqual(stats.count, 2);
      assert(stats.totalCompressedBytes > 0 && stats.totalRawBytes >= stats.totalCompressedBytes);

      // Traversal rejection
      let rejected = false;
      try { await svc.loadEntry('../escape'); } catch (_e) { rejected = true; }
      assert.strictEqual(rejected, true, 'Path traversal must be rejected');

      // Delete #1
      const deleted = await svc.deleteEntry(r1.entry.id);
      assert.strictEqual(deleted, true);
      assert.strictEqual(fs.existsSync(path.join(tmpDir, `${r1.entry.id}.geojson.gz`)), false);
      list = await svc.listEntries();
      assert.strictEqual(list.length, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('GeoJSONLibraryView builds both full and selectedOnly FeatureCollections', () => {
    const fakeModal = Object.assign({
      validation: { features: sampleFC.features },
      features: [
        { selected: true, rawFeature: sampleFC.features[0] },
        { selected: false, rawFeature: sampleFC.features[1] }
      ]
    }, GeoJSONLibraryView);

    const full = fakeModal._buildCurrentGeoJSONObject(false);
    assert.strictEqual(full.type, 'FeatureCollection');
    assert.strictEqual(full.features.length, 2);

    const subset = fakeModal._buildCurrentGeoJSONObject(true);
    assert.strictEqual(subset.type, 'FeatureCollection');
    assert.strictEqual(subset.features.length, 1);
    assert.strictEqual(subset.features[0].properties.name, 'Algiers');
  });

  console.log(`ALL ${passed} Local GeoJSON Library tests passed.`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

