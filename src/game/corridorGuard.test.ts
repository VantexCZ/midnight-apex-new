import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRecommendedEscapeLane,
  enforceTrafficCorridorSafety,
  evaluateCorridorPassability,
  isCorridorPassable,
  wouldPreservePassableCorridor,
} from './corridorGuard';
import { LANE_CENTERS, RaceSimulation } from './simulation';
import type { InputIntent, TrafficEntity } from './types';

const IDLE_INPUT: InputIntent = {
  steerLeft: false,
  steerRight: false,
  mouseTargetX: null,
  useMouseSteering: false,
  nitrousHeld: false,
};

function makeCar(
  id: number,
  lane: number,
  z: number,
  opts?: Partial<TrafficEntity>,
): TrafficEntity {
  return {
    id,
    type: opts?.type ?? 'sedan',
    lane,
    targetLane: opts?.targetLane ?? lane,
    x: LANE_CENTERS[lane],
    z,
    speedMs: opts?.speedMs ?? 30,
    halfWidth: opts?.halfWidth ?? 0.94,
    halfLength: opts?.halfLength ?? 2.38,
    height: opts?.height ?? 1.48,
    colorIndex: 0,
    nearMissed: false,
    crashed: false,
    laneChangeTimer: opts?.laneChangeTimer ?? 0,
    blinkerDir: opts?.blinkerDir ?? 0,
    blinkerTime: opts?.blinkerTime ?? 0,
    yaw: 0,
    crashVx: 0,
    crashVz: 0,
    crashSpin: 0,
  };
}

test('isCorridorPassable rejects a full 4-lane wall and accepts staggered navigable traffic', () => {
  const wall = [
    makeCar(1, 0, -120),
    makeCar(2, 1, -120),
    makeCar(3, 2, -120),
    makeCar(4, 3, -120),
  ];
  const wallResult = evaluateCorridorPassability(wall, 75);
  assert.equal(wallResult.passable, false);
  assert.ok(wallResult.chokeZ !== null);

  // Staggered 3-car formation with wide open weave corridor
  const openPack = [
    makeCar(1, 0, -120),
    makeCar(2, 1, -120),
    makeCar(3, 3, -155),
  ];
  assert.equal(isCorridorPassable(openPack, 75), true);
});

test('isCorridorPassable catches impossible tight diagonal staircase pinch traps', () => {
  // Lanes 0, 1, 2 blocked at -100m; lane 3 blocked just 8m further ahead (-108m) while lane 2 stays blocked via truck
  // No single slice has all 4 lanes open for a 12-16m lateral weave!
  const staircaseTrap = [
    makeCar(1, 0, -100, { type: 'truck', halfLength: 5.5 }),
    makeCar(2, 1, -100, { type: 'truck', halfLength: 5.5 }),
    makeCar(3, 2, -100, { type: 'truck', halfLength: 5.5 }),
    makeCar(4, 3, -116, { type: 'truck', halfLength: 5.5 }),
  ];
  assert.equal(isCorridorPassable(staircaseTrap, 80), false);

  // Separate lane 3 truck enough to leave a generous weave bridge (>22m clear overlap)
  staircaseTrap[3].z = -155;
  assert.equal(isCorridorPassable(staircaseTrap, 80), true);
});

test('wouldPreservePassableCorridor blocks spawning a 4th-lane wall or unsafe lane switch', () => {
  const threeLanePack = [
    makeCar(1, 0, -210),
    makeCar(2, 1, -210),
    makeCar(3, 2, -210),
  ];

  // Attempting to spawn a car in lane 3 at -210m (or within 24m pinch window) must be rejected
  assert.equal(wouldPreservePassableCorridor(threeLanePack, 3, -210, 2.4, 75), false);
  assert.equal(wouldPreservePassableCorridor(threeLanePack, 3, -225, 2.4, 75), false);

  // Farther ahead with wide clear weave room is allowed
  assert.equal(wouldPreservePassableCorridor(threeLanePack, 3, -270, 2.4, 75), true);
});

test('enforceTrafficCorridorSafety aborts unsafe pending blinkers and breaks converging 4-lane walls', () => {
  // Scenario A: Car 4 is blinking from lane 2 -> lane 3 while lanes 0, 1, 2 are about to seal
  const blinkingPack = [
    makeCar(1, 0, -140),
    makeCar(2, 1, -140),
    makeCar(3, 2, -140),
    makeCar(4, 2, -165, { targetLane: 3, blinkerDir: 1, blinkerTime: 0.4 }),
  ];
  const reportA = enforceTrafficCorridorSafety(blinkingPack, 78, 1 / 60);
  assert.equal(reportA.abortedLaneChanges, 1);
  assert.equal(blinkingPack[3].targetLane, 2);
  assert.equal(blinkingPack[3].blinkerDir, 0);
  assert.equal(reportA.passableAfter, true);

  // Scenario B: Forced 4-lane wall ahead at -120m must be actively broken open to restore passability
  const forcedWall = [
    makeCar(1, 0, -120, { speedMs: 26 }),
    makeCar(2, 1, -120, { speedMs: 28 }),
    makeCar(3, 2, -120, { speedMs: 32 }),
    makeCar(4, 3, -120, { speedMs: 38 }),
  ];
  assert.equal(isCorridorPassable(forcedWall, 80), false);
  const reportB = enforceTrafficCorridorSafety(forcedWall, 80, 1 / 60);
  assert.equal(reportB.passableAfter, true);
  assert.equal(isCorridorPassable(forcedWall, 80), true);
  assert.ok(reportB.adjustedVehicles >= 1);
});

test('computeRecommendedEscapeLane returns -1 on sparse road and clearest open lane in dense traffic', () => {
  assert.equal(computeRecommendedEscapeLane([makeCar(1, 0, -60)], 1), -1);

  const dense = [
    makeCar(1, 0, -50),
    makeCar(2, 1, -45),
    makeCar(3, 2, -65),
    // Lane 3 is completely clear!
  ];
  assert.equal(computeRecommendedEscapeLane(dense, 1), 3);
});

test('max-density RaceSimulation stress test maintains a mathematically passable corridor on every frame', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 202605);
  sim.startRun('valkyrie_xr');
  // Simulate deep-run maximum density (12 km) + Apex Overdrive high speed
  sim.distanceMeters = 12000;
  sim.apexOverdrive = true;
  sim.nextRivalTriggerMeters = 999999; // keep pure high-density traffic focus
  sim.player.speedMs = 98;
  sim.player.speedKmh = 98 * 3.6;

  // Autopilot steers into the recommended open escape lane while traffic runs at peak density for 1,800 frames (30s)
  for (let frame = 0; frame < 1800; frame++) {
    const safeLane = sim.getRecommendedEscapeLane();
    const targetX = safeLane >= 0 ? LANE_CENTERS[safeLane] : sim.player.x;
    const ev = sim.step(1 / 60, {
      ...IDLE_INPUT,
      useMouseSteering: true,
      mouseTargetX: targetX,
    });
    assert.equal(
      isCorridorPassable(sim.traffic, sim.player.speedMs),
      true,
      `Corridor sealed at frame ${frame} with ${sim.traffic.length} traffic vehicles`,
    );
    // Keep simulation cruising even if autopilot clips a car while aggressively crossing lanes
    if (ev.crashTriggered) {
      sim.crashing = false;
      sim.timeScale = 1;
      sim.traffic = sim.traffic.filter((c) => Math.abs(c.z) > 18);
    }
  }
  assert.ok(sim.traffic.length >= 6, 'Expected high-density traffic to remain active throughout stress test');
});
