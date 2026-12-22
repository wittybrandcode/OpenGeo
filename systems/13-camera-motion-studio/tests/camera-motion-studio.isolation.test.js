'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('13-camera-motion-studio', ({ ROOT, assert, fs, path }) => {
  const CameraMotionCatalog = require(path.join(ROOT, 'client/js/core/CameraMotionCatalog.js'));
  const CameraMotionGenerator = require(path.join(ROOT, 'client/js/core/CameraMotionGenerator.js'));
  global.CameraMotionCatalog = CameraMotionCatalog;
  assert.strictEqual(CameraMotionCatalog.listPresets().length, 12, 'Must expose 12 presets');
  const plan = CameraMotionGenerator.generate('parabolic-fly-to', {
    shotA: { lat: 36.75, lng: 3.05, zoom: 7, pitch: 0, bearing: 0 },
    shotB: { lat: 48.85, lng: 2.35, zoom: 7, pitch: 25, bearing: 0 }
  });
  assert.strictEqual(plan.keyframes.length, 3, 'Parabolic fly-to must generate 3 keyframes');
  assert.strictEqual(plan.keyframes[1].lat, undefined, 'Parabolic midpoint apex must stay sparse horizontally');
  const html = fs.readFileSync(path.join(ROOT, 'client/partials/11-modal-camera-motion.html'), 'utf8');
  assert.strictEqual(/(?<![a-z0-9-])(?:route-|geojson-|ps-|pin-)/.test(html), false, 'Camera Motion HTML must stay isolated from peer studios');
});

