'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('06-search-atlas', ({ ROOT, assert, fs, path }) => {

  const UniversalGeoParser = require(path.join(ROOT, 'client/js/map/UniversalGeoParser.js'));
  const parsed = UniversalGeoParser.parse('36.7538, 3.0588');
  assert.ok(parsed && Math.abs(parsed.lat - 36.7538) < 0.001 && Math.abs(parsed.lng - 3.0588) < 0.001);
});
