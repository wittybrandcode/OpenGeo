'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('02-tile-pipeline', ({ ROOT, assert, fs, path }) => {

  const TileAddress = require(path.join(ROOT, 'client/js/tiles/TileAddress.js'));
  const key = TileAddress.downloadKey('osm', 'webMercator', 256, 4, 3, 2);
  assert.strictEqual(key, 'osm/webMercator/256/4/3/2');
});
