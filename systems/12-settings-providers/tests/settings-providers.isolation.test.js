'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('12-settings-providers', ({ ROOT, assert, fs, path }) => {

  const { ProviderSettingsModal } = require(path.join(ROOT, 'client/js/ui/ProviderSettingsModal.js'));
  assert.strictEqual(typeof ProviderSettingsModal, 'function');
});
