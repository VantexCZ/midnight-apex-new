import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyVisualTuningPatch,
  computeEffectiveCarSpec,
  createDefaultGarageTuning,
  getTotalUpgradeCount,
  getUpgradeCost,
  loadGarageTuning,
  MAX_UPGRADE_LEVEL,
  purchaseUpgradeWithCoins,
} from './tuning';
import {
  advanceMissionProgress,
  generateMission,
  getHighSpeedMissionThreshold,
} from './missions';
import {
  computeRecommendedEscapeLane,
  enforceTrafficCorridorSafety,
  evaluateCorridorPassability,
} from './corridorGuard';
import { CAR_CATALOG, LANE_CENTERS, RaceSimulation } from './simulation';
import type { InputIntent, TrafficEntity } from './types';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

const NEUTRAL_INPUT: InputIntent = {
  steerLeft: false,
  steerRight: false,
  mouseTargetX: null,
  useMouseSteering: false,
  nitrousHeld: false,
  brakeHeld: false,
};

test('tuning: upgrade costs, coin purchase limits, cap at level 3, and persistence', () => {
  const storage = createMemoryStorage();
  assert.equal(getUpgradeCost(0), 250);
  assert.equal(getUpgradeCost(1), 650);
  assert.equal(getUpgradeCost(2), 1400);
  assert.equal(getUpgradeCost(MAX_UPGRADE_LEVEL), null);

  let coins = 2600;
  const saveCoins = (remaining: number) => {
    coins = remaining;
  };

  const r1 = purchaseUpgradeWithCoins('apex_gtr', 'engine', coins, saveCoins, storage);
  assert.equal(r1.success, true);
  assert.equal(coins, 2350);
  assert.equal(r1.tuning.apex_gtr.engine, 1);

  const r2 = purchaseUpgradeWithCoins('apex_gtr', 'engine', coins, saveCoins, storage);
  assert.equal(r2.success, true);
  assert.equal(coins, 1700);
  assert.equal(r2.tuning.apex_gtr.engine, 2);

  const r3 = purchaseUpgradeWithCoins('apex_gtr', 'engine', coins, saveCoins, storage);
  assert.equal(r3.success, true);
  assert.equal(coins, 300);
  assert.equal(r3.tuning.apex_gtr.engine, 3);

  const r4 = purchaseUpgradeWithCoins('apex_gtr', 'engine', coins, saveCoins, storage);
  assert.equal(r4.success, false);
  assert.equal(coins, 300);
  assert.equal(r4.tuning.apex_gtr.engine, 3);

  const r5 = purchaseUpgradeWithCoins('apex_gtr', 'handling', coins, saveCoins, storage);
  assert.equal(r5.success, true);
  assert.equal(coins, 50);

  const r6 = purchaseUpgradeWithCoins('apex_gtr', 'nitro', coins, saveCoins, storage);
  assert.equal(r6.success, false);
  assert.equal(coins, 50);

  const afterVisual = applyVisualTuningPatch(
    'apex_gtr',
    { underglow: 'cyan', finish: 'carbon_hood', rimFinish: 'bronze', caliperColor: 'gold' },
    storage,
  );
  assert.equal(afterVisual.apex_gtr.underglow, 'cyan');
  assert.equal(afterVisual.apex_gtr.finish, 'carbon_hood');
  assert.equal(afterVisual.apex_gtr.rimFinish, 'bronze');
  assert.equal(afterVisual.apex_gtr.caliperColor, 'gold');

  const reloaded = loadGarageTuning(storage);
  assert.equal(reloaded.apex_gtr.engine, 3);
  assert.equal(reloaded.apex_gtr.handling, 1);
  assert.equal(reloaded.apex_gtr.underglow, 'cyan');
  assert.equal(getTotalUpgradeCount(reloaded.apex_gtr), 4);
});

test('tuning: computeEffectiveCarSpec boosts top speed, accel, handling, and nitro power', () => {
  const base = CAR_CATALOG.apex_gtr;
  const tuning = createDefaultGarageTuning();
  tuning.apex_gtr.engine = 3;
  tuning.apex_gtr.acceleration = 2;
  tuning.apex_gtr.handling = 3;
  tuning.apex_gtr.nitro = 2;

  const effective = computeEffectiveCarSpec(base, tuning.apex_gtr);
  assert.equal(effective.topSpeedKmh, base.topSpeedKmh + 24);
  assert.equal(effective.acceleration, Number((base.acceleration + 1.6).toFixed(1)));
  assert.equal(effective.handling, Number((base.handling + 2.1).toFixed(1)));
  assert.equal(effective.nitroPower, Number((base.nitroPower + 1.6).toFixed(1)));
});

test('missions: mode-aware contract generation and progress capping', () => {
  let seed = 1;
  const detRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 30; i++) {
    const m = generateMission(i, 'one_way', 360, detRand);
    assert.notEqual(m.type, 'oncoming_distance');
  }

  const firstTwoWay = generateMission(0, 'two_way', 360, detRand);
  assert.equal(firstTwoWay.type, 'oncoming_distance');
  assert.ok(firstTwoWay.target >= 300);

  const hsMission = {
    id: 2,
    type: 'high_speed' as const,
    title: 'Hold 280+ km/h',
    progress: 0,
    target: 8,
    unit: 's',
    coinReward: 50,
    scoreReward: 3000,
  };
  assert.equal(getHighSpeedMissionThreshold(hsMission), 280);

  const step1 = advanceMissionProgress(firstTwoWay, 120);
  assert.equal(step1.completed, false);
  assert.equal(step1.mission.progress, 120);

  const step2 = advanceMissionProgress(step1.mission, 9999);
  assert.equal(step2.completed, true);
  assert.equal(step2.mission.progress, firstTwoWay.target);
});

test('simulation: two-way oncoming spawning, 2x head-on near miss, oncoming lane bonus, and head-on crash', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 919191);
  sim.setTrafficMode('two_way');
  sim.startRun('apex_gtr');

  for (let i = 0; i < 180; i++) {
    sim.step(1 / 60, { ...NEUTRAL_INPUT, mouseTargetX: LANE_CENTERS[3], useMouseSteering: true });
    if (sim.state !== 'playing') {
      sim.startRun('apex_gtr');
    }
  }
  const oncomingCars = sim.traffic.filter((c) => c.direction === -1);
  assert.ok(oncomingCars.length > 0, 'Expected oncoming vehicles in two-way mode');
  for (const car of oncomingCars) {
    assert.ok(car.lane === 0 || car.lane === 1, 'Oncoming cars must occupy lanes 0 or 1');
  }

  // Verify Head-On Near Miss awards 2x points and oncoming=true compared to same-way near miss
  const simSame = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 101);
  simSame.setTrafficMode('one_way');
  simSame.startRun('apex_gtr');
  simSame.traffic = [];
  simSame.player.x = LANE_CENTERS[2];
  simSame.player.speedMs = 60;
  simSame.player.nitrous = 20;
  simSame.traffic.push({
    id: 501,
    type: 'sedan',
    lane: 1,
    targetLane: 1,
    x: LANE_CENTERS[2] - 2.35,
    z: -1.2,
    speedMs: 30,
    direction: 1,
    halfWidth: 0.92,
    halfLength: 2.3,
    height: 1.45,
    colorIndex: 0,
    nearMissed: false,
    laneChangeTimer: 99,
    blinkerDir: 0,
    blinkerTime: 0,
    crashed: false,
    crashVx: 0,
    crashVz: 0,
    crashSpin: 0,
    yaw: 0,
  });
  const evSame = simSame.step(1 / 20, { ...NEUTRAL_INPUT, mouseTargetX: LANE_CENTERS[2], useMouseSteering: true });
  assert.equal(evSame.nearMisses.length, 1);
  assert.equal(evSame.nearMisses[0].oncoming, false);

  const simHeadOn = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 101);
  simHeadOn.setTrafficMode('two_way');
  simHeadOn.startRun('apex_gtr');
  simHeadOn.traffic = [];
  simHeadOn.player.x = LANE_CENTERS[2];
  simHeadOn.player.speedMs = 60;
  simHeadOn.player.nitrous = 20;
  simHeadOn.traffic.push({
    id: 502,
    type: 'sedan',
    lane: 1,
    targetLane: 1,
    x: LANE_CENTERS[2] - 2.35,
    z: -1.2,
    speedMs: 30,
    direction: -1,
    halfWidth: 0.92,
    halfLength: 2.3,
    height: 1.45,
    colorIndex: 0,
    nearMissed: false,
    laneChangeTimer: 99,
    blinkerDir: 0,
    blinkerTime: 0,
    crashed: false,
    crashVx: 0,
    crashVz: 0,
    crashSpin: 0,
    yaw: 0,
  });
  const evHeadOn = simHeadOn.step(1 / 20, { ...NEUTRAL_INPUT, mouseTargetX: LANE_CENTERS[2], useMouseSteering: true });
  assert.equal(evHeadOn.nearMisses.length, 1);
  assert.equal(evHeadOn.nearMisses[0].oncoming, true);
  assert.ok(
    evHeadOn.nearMisses[0].points >= evSame.nearMisses[0].points * 2,
    `Expected head-on near miss (${evHeadOn.nearMisses[0].points}) >= 2x same-way (${evSame.nearMisses[0].points})`,
  );
  assert.ok(
    evHeadOn.nearMisses[0].multiplier > evSame.nearMisses[0].multiplier,
    'Head-on near miss must award bonus multiplier',
  );
  assert.ok(simHeadOn.player.nitrous > simSame.player.nitrous, 'Head-on near miss must award extra NOS');

  // Verify oncoming continuous risk boosts passive score & progresses oncoming_distance mission
  const simRisk = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 202);
  simRisk.setTrafficMode('two_way');
  simRisk.startRun('apex_gtr');
  simRisk.traffic = [];
  simRisk.player.x = LANE_CENTERS[1];
  simRisk.player.speedMs = 55;
  simRisk.player.nitrous = 40;
  assert.equal(simRisk.activeMission?.type, 'oncoming_distance');
  const startProgress = simRisk.activeMission!.progress;
  for (let i = 0; i < 20; i++) {
    simRisk.step(1 / 60, { ...NEUTRAL_INPUT, mouseTargetX: LANE_CENTERS[1], useMouseSteering: true });
  }
  assert.equal(simRisk.inOncomingLane, true);
  assert.ok(simRisk.oncomingDistanceMeters > 10);
  assert.ok((simRisk.activeMission?.progress ?? 0) > startProgress);

  // Verify swept-Z head-on collision triggers crash even when closing fast across a frame
  const simCrash = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 303);
  simCrash.setTrafficMode('two_way');
  simCrash.startRun('apex_gtr');
  simCrash.traffic = [];
  simCrash.player.x = LANE_CENTERS[1];
  simCrash.player.speedMs = 80;
  simCrash.traffic.push({
    id: 503,
    type: 'sedan',
    lane: 1,
    targetLane: 1,
    x: LANE_CENTERS[1],
    z: -3.5,
    speedMs: 36,
    direction: -1,
    halfWidth: 0.92,
    halfLength: 2.3,
    height: 1.45,
    colorIndex: 0,
    nearMissed: false,
    laneChangeTimer: 99,
    blinkerDir: 0,
    blinkerTime: 0,
    crashed: false,
    crashVx: 0,
    crashVz: 0,
    crashSpin: 0,
    yaw: 0,
  });
  const evCrash = simCrash.step(0.08, { ...NEUTRAL_INPUT, mouseTargetX: LANE_CENTERS[1], useMouseSteering: true });
  assert.equal(evCrash.crashTriggered, true);
});

test('corridorGuard: keeps passable escape lane under dense two-way oncoming traffic', () => {
  const traffic: TrafficEntity[] = [
    {
      id: 1,
      type: 'sedan',
      lane: 0,
      targetLane: 0,
      x: LANE_CENTERS[0],
      z: -60,
      speedMs: 32,
      direction: -1,
      halfWidth: 0.92,
      halfLength: 2.3,
      height: 1.45,
      colorIndex: 0,
      nearMissed: false,
      laneChangeTimer: 10,
      blinkerDir: 0,
      blinkerTime: 0,
      crashed: false,
      crashVx: 0,
      crashVz: 0,
      crashSpin: 0,
      yaw: 0,
    },
    {
      id: 2,
      type: 'suv',
      lane: 1,
      targetLane: 1,
      x: LANE_CENTERS[1],
      z: -62,
      speedMs: 30,
      direction: -1,
      halfWidth: 1.0,
      halfLength: 2.5,
      height: 1.75,
      colorIndex: 1,
      nearMissed: false,
      laneChangeTimer: 10,
      blinkerDir: 0,
      blinkerTime: 0,
      crashed: false,
      crashVx: 0,
      crashVz: 0,
      crashSpin: 0,
      yaw: 0,
    },
    {
      id: 3,
      type: 'truck',
      lane: 2,
      targetLane: 2,
      x: LANE_CENTERS[2],
      z: -58,
      speedMs: 22,
      direction: 1,
      halfWidth: 1.25,
      halfLength: 4.5,
      height: 3.1,
      colorIndex: 2,
      nearMissed: false,
      laneChangeTimer: 10,
      blinkerDir: 0,
      blinkerTime: 0,
      crashed: false,
      crashVx: 0,
      crashVz: 0,
      crashSpin: 0,
      yaw: 0,
    },
  ];

  const pass = evaluateCorridorPassability(traffic, 60);
  assert.equal(pass.passable, true);
  const escapeLane = computeRecommendedEscapeLane(traffic, 3, 135, true);
  assert.equal(escapeLane, 3);
});

test('mid-run setTrafficMode: normalizes opposing traffic and replaces impossible oncoming contract', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 901);
  sim.setTrafficMode('two_way');
  sim.startRun('apex_gtr');
  assert.equal(sim.activeMission?.type, 'oncoming_distance');

  // Seed both close-range and distant oncoming traffic on lanes 0-1
  sim.traffic = [
    {
      id: 701,
      type: 'sedan',
      lane: 0,
      targetLane: 0,
      x: LANE_CENTERS[0],
      z: -24,
      speedMs: 30,
      direction: -1,
      halfWidth: 0.92,
      halfLength: 2.3,
      height: 1.45,
      colorIndex: 0,
      nearMissed: false,
      laneChangeTimer: 10,
      blinkerDir: 0,
      blinkerTime: 0,
      crashed: false,
      crashVx: 0,
      crashVz: 0,
      crashSpin: 0,
      yaw: 0,
    },
    {
      id: 702,
      type: 'suv',
      lane: 1,
      targetLane: 1,
      x: LANE_CENTERS[1],
      z: -110,
      speedMs: 30,
      direction: -1,
      halfWidth: 1.0,
      halfLength: 2.5,
      height: 1.75,
      colorIndex: 1,
      nearMissed: false,
      laneChangeTimer: 10,
      blinkerDir: 0,
      blinkerTime: 0,
      crashed: false,
      crashVx: 0,
      crashVz: 0,
      crashSpin: 0,
      yaw: 0,
    },
  ];
  sim.player.x = LANE_CENTERS[0];
  sim.inOncomingLane = true;

  sim.pause();
  sim.setTrafficMode('one_way');

  // Close oncoming car removed; distant oncoming car converted to same-way
  assert.equal(sim.traffic.some((c) => c.id === 701), false);
  const distant = sim.traffic.find((c) => c.id === 702);
  assert.ok(distant);
  assert.equal(distant.direction, 1);
  assert.equal(sim.inOncomingLane, false);
  assert.notEqual(
    sim.activeMission?.type,
    'oncoming_distance',
    'Switching to one_way mid-run must replace impossible oncoming_distance contract',
  );
});

test('swept-Z head-on near-miss fires reliably at 434+ km/h across a coarse frame', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 902);
  sim.setTrafficMode('two_way');
  sim.startRun('valkyrie_xr');
  sim.traffic = [];
  sim.player.x = LANE_CENTERS[2];
  sim.player.speedMs = 122; // ~439 km/h
  sim.traffic.push({
    id: 801,
    type: 'motorcycle',
    lane: 1,
    targetLane: 1,
    x: LANE_CENTERS[2] - 2.05,
    z: -1.8, // in 0.05s at ~152 m/s closing speed, jumps to +5.8m (past center without swept check!)
    speedMs: 30,
    direction: -1,
    halfWidth: 0.45,
    halfLength: 1.12,
    height: 1.15,
    colorIndex: 0,
    nearMissed: false,
    laneChangeTimer: 99,
    blinkerDir: 0,
    blinkerTime: 0,
    crashed: false,
    crashVx: 0,
    crashVz: 0,
    crashSpin: 0,
    yaw: 0,
  });

  const events = sim.step(0.05, {
    ...NEUTRAL_INPUT,
    mouseTargetX: LANE_CENTERS[2],
    useMouseSteering: true,
  });
  assert.equal(events.nearMisses.length, 1);
  assert.equal(events.nearMisses[0].oncoming, true);
});

test('two-way Rival AI avoids oncoming traffic early and favors clear same-direction lanes', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 903);
  sim.setTrafficMode('two_way');
  sim.startRun('apex_gtr');
  sim.traffic = [];
  sim.player.x = LANE_CENTERS[2];

  const rival = sim.triggerRivalEncounter();
  rival.phase = 'racing';
  rival.lane = 1;
  rival.targetLane = 1;
  rival.x = LANE_CENTERS[1];
  rival.z = -18;
  rival.laneSwitchCooldown = 0;

  // Place an oncoming car 95m ahead in lane 1 (beyond old 62m lookahead, inside new 118m lookahead)
  sim.traffic.push({
    id: 811,
    type: 'sedan',
    lane: 1,
    targetLane: 1,
    x: LANE_CENTERS[1],
    z: -113,
    speedMs: 30,
    direction: -1,
    halfWidth: 0.92,
    halfLength: 2.3,
    height: 1.45,
    colorIndex: 0,
    nearMissed: false,
    laneChangeTimer: 99,
    blinkerDir: 0,
    blinkerTime: 0,
    crashed: false,
    crashVx: 0,
    crashVz: 0,
    crashSpin: 0,
    yaw: 0,
  });

  sim.step(1 / 30, { ...NEUTRAL_INPUT, mouseTargetX: LANE_CENTERS[2], useMouseSteering: true });
  assert.ok(
    (sim.activeRival?.targetLane ?? 0) >= 2,
    `Expected rival to move out of oncoming lane into same-direction lane (2 or 3), got lane ${sim.activeRival?.targetLane}`,
  );
});

test('corridorGuard: emergency breaker eases speed of oncoming vehicle instead of accelerating into choke', () => {
  const mkCar = (id: number, lane: number, z: number, speedMs: number, direction: 1 | -1): TrafficEntity => ({
    id,
    type: 'sedan',
    lane,
    targetLane: lane,
    x: LANE_CENTERS[lane],
    z,
    speedMs,
    direction,
    halfWidth: 0.92,
    halfLength: 2.3,
    height: 1.45,
    colorIndex: 0,
    nearMissed: false,
    laneChangeTimer: 10,
    blinkerDir: 0,
    blinkerTime: 0,
    crashed: false,
    crashVx: 0,
    crashVz: 0,
    crashSpin: 0,
    yaw: 0,
  });

  // 4-lane wall where oncoming lane-0 car is furthest ahead (breaker candidate)
  const traffic: TrafficEntity[] = [
    mkCar(1, 0, -48, 32, -1),
    mkCar(2, 1, -44, 30, -1),
    mkCar(3, 2, -45, 28, 1),
    mkCar(4, 3, -44, 28, 1),
  ];
  const initialSpeed = traffic[0].speedMs;
  const result = enforceTrafficCorridorSafety(traffic, 65, 1 / 60, null);
  assert.equal(result.passableAfter, true);
  assert.ok(
    traffic[0].speedMs <= initialSpeed,
    `Oncoming breaker pushed ahead must ease speed (was ${initialSpeed}, now ${traffic[0].speedMs})`,
  );
});


test('tuning: a storage failure does not spend coins or grant a temporary upgrade', () => {
  let balance = 750;
  const result = purchaseUpgradeWithCoins('apex_gtr', 'engine', balance, n => { balance = n; }, {
    getItem: () => null,
    setItem: () => { throw new Error('Storage full'); },
  });
  assert.equal(result.success, false);
  assert.equal(balance, 750);
  assert.equal(result.tuning.apex_gtr.engine, 0);
});

test('tuning: a failed coin debit rolls back the saved upgrade', () => {
  const storage = createMemoryStorage();
  const result = purchaseUpgradeWithCoins('apex_gtr', 'engine', 500, () => false, storage);
  assert.equal(result.success, false);
  assert.equal(result.coinsRemaining, 500);
  assert.equal(loadGarageTuning(storage).apex_gtr.engine, 0);
});
