'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('03-ae-sync', ({ ROOT, assert, fs, path }) => {

  const { SyncStateMachine } = require(path.join(ROOT, 'client/js/core/fsm/SyncStateMachine.js'));
  const fsm = new SyncStateMachine();
  assert.ok(fsm && typeof fsm.transition === 'function');
});
