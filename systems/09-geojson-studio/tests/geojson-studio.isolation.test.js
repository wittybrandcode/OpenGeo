'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('09-geojson-studio', ({ ROOT, assert, fs, path }) => {

  const { GeoJSONCanvasView } = require(path.join(ROOT, 'client/js/ui/geojson-studio/GeoJSONCanvasView.js'));
  const { GeoJSONTableView } = require(path.join(ROOT, 'client/js/ui/geojson-studio/GeoJSONTableView.js'));
  assert.strictEqual(typeof GeoJSONCanvasView._renderModalMap, 'function');
  assert.strictEqual(typeof GeoJSONTableView._renderVisibleWindow, 'function');
  const css = fs.readFileSync(path.join(ROOT, 'client/css/modules/14-geojson-modal.css'), 'utf8');
  assert.strictEqual(/(?<![a-z0-9-])(?:route-|ps-)/.test(css), false, 'GeoJSON CSS must stay isolated from peer studios');
});
