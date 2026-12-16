'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('10-route-arc-studio', ({ ROOT, assert, fs, path }) => {

  const GeoRouteMath = require(path.join(ROOT, 'client/js/core/geometry/GeoRouteMath.js'));
  const p = GeoRouteMath.buildRoutePayload({ startLat: 36.75, startLng: 3.05, endLat: 48.85, endLng: 2.35, arcMode: 'arch3d' });
  assert.strictEqual(p.dataset, 'geodesic-route');
  const html = fs.readFileSync(path.join(ROOT, 'client/partials/06-modal-route-arc-studio.html'), 'utf8');
  assert.strictEqual(/(?<![a-z0-9-])(?:geojson-|ps-)/.test(html), false, 'Route Arc HTML must stay isolated from peer studios');
});
