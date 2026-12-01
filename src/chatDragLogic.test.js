import test from 'node:test';
import assert from 'node:assert/strict';
import { clampDockPosition, isDragDistance } from './chatDragLogic.js';

test('clampDockPosition keeps floating chat dock inside viewport margins', () => {
  const topLeft = clampDockPosition({
    left: -40,
    top: -10,
    dockWidth: 360,
    dockHeight: 460,
    viewportWidth: 1440,
    viewportHeight: 900,
    margin: 12,
  });
  assert.deepEqual(topLeft, { left: 12, top: 12 });

  const bottomRight = clampDockPosition({
    left: 1350,
    top: 850,
    dockWidth: 360,
    dockHeight: 460,
    viewportWidth: 1440,
    viewportHeight: 900,
    margin: 12,
  });
  assert.deepEqual(bottomRight, { left: 1068, top: 428 });
});

test('clampDockPosition safely clamps when viewport is narrow on mobile', () => {
  const mobile = clampDockPosition({
    left: 200,
    top: 600,
    dockWidth: 358,
    dockHeight: 360,
    viewportWidth: 390,
    viewportHeight: 844,
    margin: 12,
  });
  assert.deepEqual(mobile, { left: 20, top: 472 });
});

test('isDragDistance distinguishes clicks from drags using threshold', () => {
  assert.equal(isDragDistance(2, 3), false);
  assert.equal(isDragDistance(4, 3), true);
  assert.equal(isDragDistance(18, 0), true);
});
