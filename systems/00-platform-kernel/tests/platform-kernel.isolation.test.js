'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('00-platform-kernel', ({ ROOT, assert, fs, path }) => {

  const { SystemContext } = require(path.join(ROOT, 'client/js/core/SystemContext.js'));
  const ctx = new SystemContext({ activeCompId: '101' }).createFacade();
  assert.strictEqual(Object.isFrozen(ctx), true);
  assert.strictEqual(ctx.comp.getActiveId(), '101');
});
