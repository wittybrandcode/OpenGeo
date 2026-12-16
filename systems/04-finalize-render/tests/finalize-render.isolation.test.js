'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('04-finalize-render', ({ ROOT, assert, fs, path }) => {

  const { FinalizeStateMachine } = require(path.join(ROOT, 'client/js/core/fsm/FinalizeStateMachine.js'));
  const fsm = new FinalizeStateMachine();
  assert.ok(fsm && typeof fsm.transition === 'function');
});
