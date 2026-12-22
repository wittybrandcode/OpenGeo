'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('08-spatial-pins', ({ ROOT, assert, fs, path }) => {

  const { SpatialPinModal } = require(path.join(ROOT, 'client/js/ui/SpatialPinModal.js'));
  assert.strictEqual(typeof SpatialPinModal, 'function');
  const pinHost = (fs.readFileSync(path.join(path.dirname(path.join(ROOT, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinGeometryHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(path.dirname(path.join(ROOT, 'host/modules/spatialPinHost.jsx')), 'pin/spatialPinPatchHost.jsx'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'host/modules/spatialPinHost.jsx'), 'utf8'));
  assert.strictEqual(pinHost.includes('function opengeoAddSpatialPin('), true);
});
