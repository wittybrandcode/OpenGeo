'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('07-feature-registry', ({ ROOT, assert, fs, path }) => {

  const { FeatureTypeRegistry } = require(path.join(ROOT, 'client/js/core/FeatureTypeRegistry.js'));
  const ftr = new FeatureTypeRegistry();
  assert.strictEqual(ftr.resolveTypeById('route-1'), 'route');
  assert.strictEqual(ftr.resolveTypeById('path-1'), 'path');
  assert.strictEqual(ftr.resolveTypeById('geojson-1'), 'geojson');
});
