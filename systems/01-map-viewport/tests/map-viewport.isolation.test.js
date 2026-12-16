'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('01-map-viewport', ({ ROOT, assert, fs, path }) => {

  const MercatorMath = require(path.join(ROOT, 'client/js/core/geometry/MercatorMath.js'));
  const pt = MercatorMath.latLngToWorldPoint(0, 0, 0, 256);
  assert.ok(Math.abs(pt.x - 128) < 0.01 && Math.abs(pt.y - 128) < 0.01);
});
