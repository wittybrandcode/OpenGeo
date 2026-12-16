'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('05-project-maps', ({ ROOT, assert, fs, path }) => {

  const hostSrc = fs.readFileSync(path.join(ROOT, 'host/modules/projectMapsHost.jsx'), 'utf8');
  assert.strictEqual(hostSrc.includes('function opengeoListProjectMaps('), true);
});
