'use strict';

const { assertSystemContract } = require('../../_test-kit/systemTestKit');

assertSystemContract('00-platform-kernel', ({ ROOT, assert, fs, path }) => {

  const { SystemContext } = require(path.join(ROOT, 'client/js/core/SystemContext.js'));
  const ctx = new SystemContext({ activeCompId: '101' }).createFacade();
  assert.strictEqual(Object.isFrozen(ctx), true);
  assert.strictEqual(ctx.comp.getActiveId(), '101');

  const PixelWaveBackdrop = require(path.join(ROOT, 'client/js/ui/PixelWaveBackdrop.js'));
  let fillCalls = 0;
  const mockCtx = {
    setTransform() {},
    clearRect() {},
    beginPath() {},
    moveTo() {},
    arc() {},
    rect() {},
    fill() { fillCalls++; }
  };
  const mockCanvas = {
    width: 0,
    height: 0,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }),
    getContext: () => mockCtx
  };
  const backdrop = new PixelWaveBackdrop(mockCanvas);
  assert.strictEqual(backdrop.options.shape, 'square');
  assert.strictEqual(backdrop.options.worldMask, true);
  assert.deepStrictEqual(backdrop.options.colors, ['#065F46', '#10B981', '#34D399', '#A7F3D0']);
  backdrop.start();
  assert(fillCalls > 0, 'PixelWaveBackdrop must paint world-masked emerald square buckets on start');

  const centerHit = backdrop.clientPointToWorld(200, 100);
  assert(centerHit && Number.isFinite(centerHit.lat) && Number.isFinite(centerHit.lng), 'clientPointToWorld must return valid lat/lng inside map rect');
  assert.strictEqual(backdrop.clientPointToWorld(-50, -50), null, 'clientPointToWorld must return null outside map rect');
  backdrop.setHoverPoint(200, 100);
  backdrop.drawFrame(1.6);
  backdrop.clearHoverPoint();

  backdrop.dispose();
  assert.strictEqual(backdrop._running, false);

  const { StudioBusyOverlay } = require(path.join(ROOT, 'client/js/ui/StudioBusyOverlay.js'));
  const busy = new StudioBusyOverlay();
  assert.strictEqual(typeof busy.markDone, 'function');
  busy.dispose();
});
