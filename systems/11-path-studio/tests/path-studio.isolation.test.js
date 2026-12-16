'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('11-path-studio', ({ ROOT, assert, fs, path }) => {

  const GeoPathMath = require(path.join(ROOT, 'client/js/core/geometry/GeoPathMath.js'));
  const p = GeoPathMath.buildPathPayload({
    nodes: [
      { lat: 36.75, lng: 3.05, name: 'Start', pointType: 'stop', discStyle: 'circle' },
      { lat: 35.69, lng: -0.63, name: 'End', pointType: 'stop', discStyle: 'location' }
    ]
  });
  assert.strictEqual(p.dataset, 'ground-path');
  assert.strictEqual(p.pathStops.length, 2);
  const html = fs.readFileSync(path.join(ROOT, 'client/partials/08-modal-path-studio.html'), 'utf8');
  assert.strictEqual(/(?<![a-z0-9-])(?:route-|geojson-)/.test(html), false, 'Path Studio HTML must stay isolated from peer studios');
});
