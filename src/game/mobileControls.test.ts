import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginTouchDrag,
  clampTouchSensitivity,
  computeResponsiveCameraAdjustment,
  createTouchDragSession,
  endTouchDrag,
  normalizeTouchControlMode,
  updateTouchDrag,
} from './mobileControls';

test('relative touch drag steers smoothly from current car X without snapping on initial touch', () => {
  const session = createTouchDragSession();
  const maxRoadX = 6.34;

  // Car starts at x = 2.4m; user places thumb on far left of a 390px phone screen (clientX = 60)
  assert.equal(beginTouchDrag(session, 1, 60, 2.4), true);

  // Zero movement -> car stays exactly at 2.4m (zero sudden snap across lanes!)
  const target0 = updateTouchDrag(session, 1, 60, 390, 1.15, maxRoadX);
  assert.ok(target0 !== null);
  assert.ok(Math.abs(target0 - 2.4) < 1e-6);

  // Dragging thumb 90px right moves smoothly right and stays clamped inside road boundaries
  const targetRight = updateTouchDrag(session, 1, 150, 390, 1.15, maxRoadX);
  assert.ok(targetRight !== null && targetRight > 2.4 && targetRight <= maxRoadX);

  // Dragging far past the right guardrail clamps to maxRoadX and re-anchors cleanly
  const targetWall = updateTouchDrag(session, 1, 500, 390, 1.15, maxRoadX);
  assert.equal(targetWall, maxRoadX);

  // Pulling back left immediately responds from the guardrail without dead-travel lag
  const targetBack = updateTouchDrag(session, 1, 460, 390, 1.15, maxRoadX);
  assert.ok(targetBack !== null && targetBack < maxRoadX);
});

test('multi-touch isolation prevents a second finger from hijacking or canceling active steering', () => {
  const session = createTouchDragSession();
  const maxRoadX = 6.34;

  assert.equal(beginTouchDrag(session, 10, 180, 0), true);
  // Second finger (e.g., tapping NOS or accidental palm touch) cannot hijack pointerId 10
  assert.equal(beginTouchDrag(session, 20, 340, 0), false);
  assert.equal(updateTouchDrag(session, 20, 360, 390, 1.15, maxRoadX), null);
  assert.equal(endTouchDrag(session, 20), false);
  assert.equal(session.activePointerId, 10);

  // Original finger continues steering uninterrupted until it lifts
  const steered = updateTouchDrag(session, 10, 120, 390, 1.15, maxRoadX);
  assert.ok(steered !== null && steered < 0);
  assert.equal(endTouchDrag(session, 10), true);
  assert.equal(session.activePointerId, null);
});

test('responsive camera adjustment leaves desktop untouched and widens portrait phone view', () => {
  const desktop = computeResponsiveCameraAdjustment(1440 / 900);
  assert.equal(desktop.extraFov, 0);
  assert.equal(desktop.chasePullBack, 0);
  assert.equal(desktop.chaseLiftY, 0);
  assert.equal(desktop.titleLookOffsetScale, 1);

  const portrait = computeResponsiveCameraAdjustment(390 / 844);
  assert.ok(portrait.extraFov >= 18 && portrait.extraFov <= 22);
  assert.ok(portrait.chasePullBack >= 2.0);
  assert.ok(portrait.chaseLiftY >= 0.5);
  assert.ok(portrait.titleLookOffsetScale < 0.25);
  assert.ok(portrait.titleExtraDistZ >= 1.0);
  assert.ok(portrait.titleLookOffsetY < -1.0);
});

test('touch sensitivity and control mode normalization clamp and guard invalid inputs', () => {
  assert.equal(clampTouchSensitivity(Number.NaN), 1.15);
  assert.equal(clampTouchSensitivity(0.1), 0.6);
  assert.equal(clampTouchSensitivity(5.0), 1.8);
  assert.equal(clampTouchSensitivity(1.25), 1.25);

  assert.equal(normalizeTouchControlMode('buttons'), 'buttons');
  assert.equal(normalizeTouchControlMode('drag'), 'drag');
  assert.equal(normalizeTouchControlMode('unknown'), 'drag');
});
