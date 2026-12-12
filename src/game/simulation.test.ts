import test from 'node:test';
import assert from 'node:assert/strict';
import { getHighwayCurvature, getZoneAtDistance } from './generator';
import {
  CAR_CATALOG,
  LANE_CENTERS,
  MAX_MULTIPLIER,
  OVERDRIVE_CHAIN_THRESHOLD,
  PLAYER_MAX_X,
  RaceSimulation,
  buyCar,
  computeGearAndRpm,
  evaluateNearMissTier,
  loadBestRecords,
  loadLeaderboard,
  STORAGE_KEY_CARS,
  loadSelectedCar,
  loadTotalCoins,
  loadUnlockedCars,
  loadSettings,
  saveSettings,
  saveBestRecords,
  saveSelectedCar,
  saveTotalCoins,
  saveUnlockedCars,
} from './simulation';
import type { InputIntent } from './types';

const IDLE_INPUT: InputIntent = {
  steerLeft: false,
  steerRight: false,
  mouseTargetX: null,
  useMouseSteering: false,
  nitrousHeld: false,
};

test('gearbox and RPM scale monotonically across 7 gears', () => {
  const g1 = computeGearAndRpm(40);
  const g3 = computeGearAndRpm(140);
  const g6 = computeGearAndRpm(290);
  const g7 = computeGearAndRpm(370);

  assert.equal(g1.gear, 1);
  assert.equal(g3.gear, 3);
  assert.equal(g6.gear, 6);
  assert.equal(g7.gear, 7);
  assert.ok(g1.rpm >= 0.22 && g1.rpm <= 1);
  assert.ok(g7.rpm > 0.5 && g7.rpm <= 1);
});

test('near-miss tiering classifies INSANE, RAZOR EDGE, and CLOSE CALL accurately', () => {
  const insane = evaluateNearMissTier(0.2);
  assert.ok(insane);
  assert.equal(insane.tier, 'INSANE');
  assert.equal(insane.brushSparks, true);

  const razor = evaluateNearMissTier(0.75);
  assert.ok(razor);
  assert.equal(razor.tier, 'RAZOR EDGE');
  assert.equal(razor.brushSparks, false);

  const close = evaluateNearMissTier(1.3);
  assert.ok(close);
  assert.equal(close.tier, 'CLOSE CALL');

  const miss = evaluateNearMissTier(2.1);
  assert.equal(miss, null);
});

test('game survives opening 4 seconds cleanly without player input', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 12345);
  sim.startRun();
  assert.equal(sim.state, 'playing');

  for (let i = 0; i < 240; i++) {
    const ev = sim.step(1 / 60, IDLE_INPUT);
    assert.equal(ev.crashTriggered, false, `Unexpected crash at frame ${i}`);
    assert.equal(ev.gameOverTriggered, false);
  }
  assert.equal(sim.state, 'playing');
  assert.ok(sim.score > 0);
  assert.ok(sim.player.speedKmh > 180);
});

test('steering clamps to highway guardrails and reports scrape sparks', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 999);
  sim.startRun();

  let sawScrape = false;
  for (let i = 0; i < 150; i++) {
    const ev = sim.step(1 / 60, { ...IDLE_INPUT, steerRight: true });
    if (ev.scrapeIntensity > 0 && ev.scrapeSide === 1) {
      sawScrape = true;
    }
  }
  assert.ok(sawScrape, 'Expected right guardrail scrape sparks');
  assert.ok(Math.abs(sim.player.x - PLAYER_MAX_X) < 0.01);
});

test('nitrous overdrive increases speed, drains nitrous, and triggers backfire pop on release', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 777);
  sim.startRun();
  const initialNitrous = sim.player.nitrous;
  const initialSpeed = sim.player.speedKmh;

  for (let i = 0; i < 90; i++) {
    sim.step(1 / 60, { ...IDLE_INPUT, nitrousHeld: true });
  }
  assert.ok(sim.player.speedKmh > initialSpeed + 80);
  assert.ok(sim.player.nitrous < initialNitrous - 15);
  assert.equal(sim.player.nitrousActive, true);

  const releaseEv = sim.step(1 / 60, { ...IDLE_INPUT, nitrousHeld: false });
  assert.equal(releaseEv.backfirePop, true);
});

test('chaining near-misses escalates multiplier up to x50 and triggers APEX OVERDRIVE', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 2026);
  sim.startRun();
  sim.traffic = [];

  let overdriveTriggered = false;
  for (let pass = 0; pass < OVERDRIVE_CHAIN_THRESHOLD; pass++) {
    // Place traffic just beside player in adjacent lane with ~0.3m lateral gap
    const car = sim.createTrafficVehicle('sedan', 2, -0.8);
    car.x = sim.player.x + (0.98 + car.halfWidth + 0.25);
    car.speedMs = 20;
    sim.traffic = [car];

    const ev = sim.step(1 / 60, IDLE_INPUT);
    assert.equal(ev.nearMisses.length, 1, `Expected near miss on pass ${pass}`);
    if (ev.nearMisses[0].overdriveJustActivated) {
      overdriveTriggered = true;
    }
  }

  assert.equal(sim.nearMissChain, OVERDRIVE_CHAIN_THRESHOLD);
  assert.equal(sim.apexOverdrive, true);
  assert.equal(overdriveTriggered, true);
  assert.ok(sim.multiplier > 10 && sim.multiplier <= MAX_MULTIPLIER);
});

test('combo decay resets multiplier and exits APEX OVERDRIVE when timer expires', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 5150);
  sim.startRun();
  sim.multiplier = 14;
  sim.nearMissChain = 6;
  sim.apexOverdrive = true;
  sim.comboTimer = 0.05;
  sim.traffic = [];

  for (let i = 0; i < 40; i++) {
    sim.step(1 / 60, IDLE_INPUT);
  }
  assert.equal(sim.comboTimer, 0);
  assert.equal(sim.multiplier, 1);
  assert.equal(sim.nearMissChain, 0);
  assert.equal(sim.apexOverdrive, false);
});

test('collision enters slow-mo crash beat and transitions to gameover with frozen RunStats', () => {
  const sim = new RaceSimulation({ bestScore: 500, topSpeed: 100, longestChain: 0 }, 8888);
  sim.startRun();
  sim.score = 12400;
  sim.longestChain = 4;

  // Put a car directly overlapping the player
  const blocker = sim.createTrafficVehicle('suv', 1, 0);
  blocker.x = LANE_CENTERS[1];
  sim.traffic = [blocker];

  const hitEv = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(hitEv.crashTriggered, true);
  assert.equal(sim.crashing, true);
  assert.equal(sim.state, 'playing');

  let gameOverSeen = false;
  for (let i = 0; i < 60; i++) {
    const ev = sim.step(1 / 60, IDLE_INPUT);
    if (ev.gameOverTriggered) {
      gameOverSeen = true;
      break;
    }
  }
  assert.equal(gameOverSeen, true);
  assert.equal(sim.state, 'gameover');
  assert.ok(sim.lastRun);
  assert.ok(sim.lastRun.score >= 12400);
  assert.equal(sim.lastRun.isNewBestScore, true);
  assert.equal(sim.lastRun.longestChain, 4);
  assert.equal(sim.records.bestScore, sim.lastRun.score);
});

test('localStorage persistence saves and restores BestRecords cleanly', () => {
  const memory = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v);
    },
  };

  saveBestRecords({ bestScore: 98450, topSpeed: 374, longestChain: 19 }, mockStorage);
  const loaded = loadBestRecords(mockStorage);
  assert.deepEqual(loaded, { bestScore: 98450, topSpeed: 374, longestChain: 19 });
});

test('coin persistence and car purchasing logic', () => {
  const memory = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v);
    },
  };

  assert.equal(loadTotalCoins(mockStorage), 0);
  assert.deepEqual(loadUnlockedCars(mockStorage), ['apex_gtr']);
  assert.equal(loadSelectedCar(mockStorage), 'apex_gtr');

  // Try to buy Phantom Hyperion without enough coins
  const failBuy = buyCar('phantom_hyperion', mockStorage);
  assert.equal(failBuy.success, false);

  // Add coins and buy
  saveTotalCoins(900, mockStorage);
  assert.equal(loadTotalCoins(mockStorage), 900);

  const okBuy = buyCar('phantom_hyperion', mockStorage);
  assert.equal(okBuy.success, true);
  assert.equal(okBuy.coinsRemaining, 50); // 900 - 850 = 50
  assert.deepEqual(loadUnlockedCars(mockStorage), ['apex_gtr', 'phantom_hyperion']);
  assert.equal(loadSelectedCar(mockStorage), 'phantom_hyperion');
});

test('coin spawning, collision pickup, and magnetic pull', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 42);
  sim.startRun('phantom_hyperion');
  assert.equal(sim.selectedCar, 'phantom_hyperion');

  // Place a coin slightly to the side ahead of player (within 5.8m magnet range)
  sim.coins = [
    {
      id: 1,
      lane: 1,
      x: sim.player.x + 2.0,
      z: -2.0,
      collected: false,
    },
  ];

  // Advance simulation frame
  sim.step(1 / 60, IDLE_INPUT);
  // Coin should have moved towards player due to magnet
  assert.ok(sim.coins[0].x < sim.player.x + 2.0);

  // Place coin directly in path of player
  sim.coins = [
    {
      id: 2,
      lane: 1,
      x: sim.player.x,
      z: -0.5,
      collected: false,
    },
  ];
  const pickupEv = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(pickupEv.coinsCollectedCount, 1);
  assert.equal(sim.coinsCollectedInRun, 1);
});

test('titan vulcan kinetic aegis absorbs one crash without game over', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 100);
  sim.startRun('titan_vulcan');
  assert.equal(sim.selectedCar, 'titan_vulcan');
  assert.equal(sim.shieldActive, true);

  // Put a blocker directly overlapping player
  const blocker = sim.createTrafficVehicle('suv', 1, 0);
  blocker.x = sim.player.x;
  blocker.z = sim.player.z;
  sim.traffic = [blocker];

  const ev = sim.step(1 / 60, IDLE_INPUT);
  // Shield should absorb the hit!
  assert.equal(ev.shieldAbsorbed, true);
  assert.equal(ev.crashTriggered, false);
  assert.equal(sim.crashing, false);
  assert.equal(sim.shieldActive, false);
  assert.equal(sim.state, 'playing');

  // Second collision should now crash the vehicle
  const blocker2 = sim.createTrafficVehicle('sedan', 1, 0);
  blocker2.x = sim.player.x;
  blocker2.z = sim.player.z;
  sim.traffic = [blocker2];

  const hitEv = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(hitEv.shieldAbsorbed, false);
  assert.equal(hitEv.crashTriggered, true);
  assert.equal(sim.crashing, true);
});

test('checkpoint system triggers at 1km milestones with bonus points and coins', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 555);
  sim.startRun();
  assert.equal(sim.checkpointCount, 0);

  // Set distance so next step pushes it past 1000m (at 45 m/s, dz ~ 0.75m)
  sim.distanceMeters = 999.5;
  const initialCoins = sim.coinsCollectedInRun;
  const initialScore = sim.score;

  // Step forward so distance crosses 1000m
  const ev = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(ev.checkpointReached, true);
  assert.equal(sim.checkpointCount, 1);
  assert.equal(sim.coinsCollectedInRun, initialCoins + 5);
  assert.ok(sim.score >= initialScore + 500);

  // Next step should not re-trigger checkpoint 1
  const nextEv = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(nextEv.checkpointReached, false);
  assert.equal(sim.checkpointCount, 1);
});

test('passive nitrous regeneration recharges bottle when not boosting', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 123);
  sim.startRun();
  sim.player.nitrous = 50;

  // Run 60 frames (1 second) without boosting
  for (let i = 0; i < 60; i++) {
    sim.step(1 / 60, IDLE_INPUT);
  }

  // Nitrous should have regenerated (at least 6% over 1s)
  assert.ok(sim.player.nitrous > 55);
});

test('near-miss streak awards bonus and streak callout after 3 fast misses', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 777);
  sim.startRun();
  sim.traffic = [];

  let streakCalloutSeen: string | null = null;
  // Trigger 3 near misses in quick succession
  for (let k = 0; k < 3; k++) {
    const car = sim.createTrafficVehicle('sedan', 2, -0.8);
    car.x = sim.player.x + (0.98 + car.halfWidth + 0.25);
    car.speedMs = 20;
    sim.traffic = [car];

    const ev = sim.step(1 / 60, IDLE_INPUT);
    if (ev.streakCallout) {
      streakCalloutSeen = ev.streakCallout;
    }
  }

  assert.equal(streakCalloutSeen, 'TRIPLE THREAT');
});

test('persistent settings load defaults when empty and restore saved preferences', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, val: string) => {
      store.set(key, val);
    },
  };

  const defaults = loadSettings(mockStorage);
  assert.equal(defaults.quality, 'high');
  assert.equal(defaults.timeOfDay, 'midnight');
  assert.equal(defaults.carColor, 'default');
  assert.equal(defaults.cameraMode, 'chase');
  assert.equal(defaults.muted, false);
  assert.equal(defaults.showFps, false);

  saveSettings(
    {
      quality: 'ultra',
      timeOfDay: 'sunset',
      carColor: 'gold',
      cameraMode: 'hood',
      muted: true,
      showFps: true,
    },
    mockStorage
  );

  const reloaded = loadSettings(mockStorage);
  assert.equal(reloaded.quality, 'ultra');
  assert.equal(reloaded.timeOfDay, 'sunset');
  assert.equal(reloaded.carColor, 'gold');
  assert.equal(reloaded.cameraMode, 'hood');
  assert.equal(reloaded.muted, true);
  assert.equal(reloaded.showFps, true);
});

test('procedural highway generator returns continuous curvature and zone transitions', () => {
  const zoneStart = getZoneAtDistance(500);
  assert.equal(zoneStart.biome, 'metropolis');
  assert.equal(zoneStart.name, 'Neo-Tokyo Expressway');

  const zoneBridge = getZoneAtDistance(2200);
  assert.equal(zoneBridge.biome, 'bridge');
  assert.equal(zoneBridge.name, 'Bayside Suspension Link');

  const zoneTunnel = getZoneAtDistance(4200);
  assert.equal(zoneTunnel.biome, 'tunnel');

  const curve1 = getHighwayCurvature(100);
  const curve2 = getHighwayCurvature(100.1);
  assert.ok(typeof curve1.curvature === 'number');
  assert.ok(typeof curve1.lateralOffset === 'number');
  // C2 smoothness: 0.1m difference has minuscule change in offset
  assert.ok(Math.abs(curve1.lateralOffset - curve2.lateralOffset) < 0.05);
});

test('returnToTitle purges active run coins and resets player state cleanly', () => {
  const sim = new RaceSimulation();
  sim.startRun('phantom_hyperion');
  sim.coins = [
    { id: 1, lane: 1, x: -1.85, z: -50, collected: false },
    { id: 2, lane: 2, x: 1.85, z: -70, collected: false },
  ];
  sim.coinsCollectedInRun = 5;
  assert.equal(sim.coins.length, 2);
  assert.equal(sim.coinsCollectedInRun, 5);

  sim.returnToTitle();
  assert.equal(sim.state, 'title');
  assert.equal(sim.coins.length, 0);
  assert.equal(sim.coinsCollectedInRun, 0);
  assert.equal(sim.crashing, false);
  assert.equal(sim.player.braking, false);
  assert.equal(sim.player.slipstream, 0);
  assert.equal(sim.player.slingshotTimer, 0);
});

test('tactical braking slows player smoothly, tilts pitch forward, and suppresses nitrous', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 3141);
  sim.startRun();
  sim.player.speedMs = 280 / 3.6;
  sim.player.speedKmh = 280;

  for (let i = 0; i < 45; i++) {
    sim.step(1 / 60, { ...IDLE_INPUT, brakeHeld: true, nitrousHeld: true });
  }

  assert.equal(sim.player.braking, true);
  assert.equal(sim.player.nitrousActive, false);
  assert.ok(sim.player.speedKmh < 165, `Expected brake deceleration below 165 km/h, got ${sim.player.speedKmh}`);
  assert.ok(sim.player.pitch > 0.01, `Expected forward brake pitch dive, got ${sim.player.pitch}`);
});

test('slipstream drafting charges behind traffic and triggers slingshot boost on overtake', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 4242);
  sim.startRun('apex_gtr');
  sim.player.nitrous = 40;
  sim.traffic = [];

  const control = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 4242);
  control.startRun('apex_gtr');
  control.player.nitrous = 40;
  control.traffic = [];

  // Place a traffic vehicle 14m directly ahead in the player's lane moving at similar speed
  const lead = sim.createTrafficVehicle('sedan', 1, -14);
  lead.x = sim.player.x;
  lead.speedMs = sim.player.speedMs;
  sim.traffic = [lead];

  for (let i = 0; i < 48; i++) {
    lead.z = -14; // keep car ahead in draft pocket
    sim.step(1 / 60, IDLE_INPUT);
    control.step(1 / 60, IDLE_INPUT);
  }
  assert.ok(sim.player.slipstream >= 0.45, `Expected slipstream >= 0.45, got ${sim.player.slipstream}`);
  assert.ok(
    sim.player.nitrous > control.player.nitrous + 2.0,
    `Expected drafting nitrous (${sim.player.nitrous.toFixed(2)}) to beat non-drafting (${control.player.nitrous.toFixed(2)})`,
  );

  // Pull lead car to adjacent lane to simulate player pulling out to overtake
  lead.x = LANE_CENTERS[2];
  const scoreBefore = sim.score;
  const ev = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(ev.slingshotTriggered, true);
  assert.ok(ev.slingshotPoints >= 450);
  assert.ok(sim.player.slingshotTimer > 1.4);
  assert.equal(sim.slingshotCount, 1);
  assert.ok(sim.score > scoreBefore + 450);
});

test('SPECTRE V12 catalog, purchase flow, and 2x slipstream overcharge perk', () => {
  assert.ok(CAR_CATALOG.spectre_v12);
  assert.equal(CAR_CATALOG.spectre_v12.price, 5500);
  assert.equal(CAR_CATALOG.spectre_v12.topSpeedKmh, 422);

  const memory = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v);
    },
  };
  saveTotalCoins(5550, mockStorage);
  const res = buyCar('spectre_v12', mockStorage);
  assert.equal(res.success, true);
  assert.equal(res.coinsRemaining, 50);
  assert.equal(loadSelectedCar(mockStorage), 'spectre_v12');

  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 7001);
  sim.startRun('spectre_v12');
  const lead = sim.createTrafficVehicle('sports', 1, -14);
  lead.x = sim.player.x;
  lead.speedMs = sim.player.speedMs;
  sim.traffic = [lead];

  // Spectre charges slipstream >= 0.45 in just ~22 frames (~0.36s)
  for (let i = 0; i < 24; i++) {
    lead.z = -14;
    sim.step(1 / 60, IDLE_INPUT);
  }
  assert.ok(sim.player.slipstream >= 0.55);

  lead.x = LANE_CENTERS[2];
  const ev = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(ev.slingshotTriggered, true);
  assert.ok(sim.player.slingshotTimer > 2.2, 'Expected Spectre V12 extended ~2.4s slingshot');
});

test('titan vulcan Aegis Shield recharges automatically on 2km checkpoint', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 9090);
  sim.startRun('titan_vulcan');
  sim.shieldActive = false;
  sim.traffic = [];

  // Cross 1km (odd checkpoint): shield should stay recharging
  sim.distanceMeters = 999.5;
  const cp1 = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(cp1.checkpointReached, true);
  assert.equal(cp1.shieldRecharged, false);
  assert.equal(sim.shieldActive, false);

  // Cross 2km (even checkpoint): shield should recharge!
  sim.distanceMeters = 1999.5;
  const cp2 = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(cp2.checkpointReached, true);
  assert.equal(cp2.shieldRecharged, true);
  assert.equal(sim.shieldActive, true);
});

test('deterministic PRNG produces identical runs for identical seeds on APEX GT-R', () => {
  const runSeeded = () => {
    const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 123456);
    sim.startRun('apex_gtr');
    sim.traffic = [];
    for (let pass = 0; pass < 8; pass++) {
      const car = sim.createTrafficVehicle('sedan', 2, -0.8);
      car.x = sim.player.x + (0.98 + car.halfWidth + 0.25);
      car.speedMs = 20;
      sim.traffic = [car];
      sim.step(1 / 60, IDLE_INPUT);
    }
    return { score: Math.round(sim.score), mult: sim.multiplier };
  };

  const a = runSeeded();
  const b = runSeeded();
  assert.deepEqual(a, b);
});

test('coins never spawn overlapping existing traffic vehicles', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 8181);
  sim.startRun();
  sim.coins = [];
  // Block lanes 0, 1, 2 around z = -240 with long trucks, leaving lane 3 clear
  sim.traffic = [
    sim.createTrafficVehicle('truck', 0, -240),
    sim.createTrafficVehicle('truck', 1, -240),
    sim.createTrafficVehicle('truck', 2, -240),
  ];

  const seenCoinIds = new Set<number>();
  let spawnedCount = 0;
  for (let i = 0; i < 200; i++) {
    sim.step(1 / 60, IDLE_INPUT);
    for (const coin of sim.coins) {
      if (seenCoinIds.has(coin.id)) continue;
      seenCoinIds.add(coin.id);
      spawnedCount++;
      for (const car of sim.traffic) {
        if (car.lane === coin.lane || car.targetLane === coin.lane) {
          assert.ok(
            Math.abs(car.z - coin.z) >= car.halfLength + 4.0,
            `Newly spawned coin ${coin.id} overlapped traffic car ${car.id} in lane ${coin.lane}`,
          );
        }
      }
    }
  }
  assert.ok(spawnedCount > 0, 'Expected at least one safe coin line to spawn');
});

test('rival spawns at 1.2km, overtakes from +26m to -14m, freezes into rival_intro with 0.5s lock, and resumes into racing', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 90210);
  sim.startRun();
  sim.traffic = [];

  // Advance close to prefetch window (700m -> 500m before 1200m trigger)
  sim.distanceMeters = 710;
  const prefetchTick = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(prefetchTick.rivalPrefetchNeeded, true);
  assert.equal(sim.activeRival, null);

  // Cross 1.2km trigger milestone
  sim.distanceMeters = 1201;
  const approachTick = sim.step(1 / 60, IDLE_INPUT);
  assert.ok(approachTick.rivalApproaching !== null, 'Expected rivalApproaching event at 1.2km');
  const approachingRival = (sim as RaceSimulation).activeRival;
  if (!approachingRival) {
    assert.fail('Expected activeRival to be spawned');
  }
  assert.equal(approachingRival.phase, 'approaching');
  assert.ok(approachingRival.z <= 26 && approachingRival.z > 20);

  // Step until rival rockets past player to z = -14m and freezes into rival_intro
  let introTriggered = false;
  for (let i = 0; i < 200; i++) {
    sim.traffic = [];
    const ev = sim.step(1 / 60, IDLE_INPUT);
    if (ev.rivalIntroTriggered) {
      introTriggered = true;
      break;
    }
  }
  assert.equal(introTriggered, true, 'Rival should reach z = -14m and trigger rival_intro');
  assert.equal(sim.state, 'rival_intro');
  assert.equal(approachingRival.phase, 'intro_pause');
  assert.equal(approachingRival.z, -14);

  // While in rival_intro, distance is frozen and acceptRivalChallenge rejects during 0.5s safety lock
  const frozenDistance = sim.distanceMeters;
  assert.equal(sim.acceptRivalChallenge(), false);
  for (let i = 0; i < 15; i++) {
    sim.step(1 / 60, IDLE_INPUT);
  }
  assert.equal(sim.distanceMeters, frozenDistance);
  assert.equal(sim.acceptRivalChallenge(), false);

  // After remaining lock expires (>0.5s total), acceptRivalChallenge succeeds and starts racing phase
  for (let i = 0; i < 25; i++) {
    sim.step(1 / 60, IDLE_INPUT);
  }
  assert.equal(sim.acceptRivalChallenge(), true);
  assert.equal(sim.state, 'playing');
  assert.equal(approachingRival.phase, 'racing');
});

test('pulling +150m ahead of active rival wins duel and awards exact coin & score bounty', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 5150);
  sim.startRun();
  sim.traffic = [];
  const rival = sim.triggerRivalEncounter();
  rival.phase = 'racing';
  rival.z = 149.2;
  rival.gapMeters = 149.2;
  rival.speedMs = 40;
  sim.player.speedMs = 95;

  const coinsBefore = sim.coinsCollectedInRun;
  const scoreBefore = sim.score;
  const expectedCoins = rival.profile.coinReward;
  const expectedScore = rival.profile.scoreReward;

  const ev = sim.step(0.05, IDLE_INPUT);
  assert.ok(ev.rivalOutcome !== null, 'Expected rivalOutcome win event');
  assert.equal(ev.rivalOutcome.won, true);
  assert.equal(ev.rivalOutcome.coinReward, expectedCoins);
  assert.equal(ev.rivalOutcome.scoreReward, expectedScore);
  assert.equal(sim.coinsCollectedInRun, coinsBefore + expectedCoins);
  assert.ok(sim.score >= scoreBefore + expectedScore);
  assert.equal(sim.activeRival, null);
  assert.equal(sim.rivalEncountersCompleted, 1);
  assert.ok(sim.nextRivalTriggerMeters >= 3200);
});

test('falling -150m behind active rival lets rival escape cleanly without ending the run', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 6160);
  sim.startRun();
  sim.traffic = [];
  const rival = sim.triggerRivalEncounter();
  rival.phase = 'racing';
  rival.z = -149.4;
  rival.gapMeters = -149.4;
  rival.speedMs = 90;
  sim.player.speedMs = 40;

  const coinsBefore = sim.coinsCollectedInRun;
  const ev = sim.step(0.05, { ...IDLE_INPUT, brakeHeld: true });

  assert.ok(ev.rivalOutcome !== null, 'Expected rivalOutcome escape event');
  assert.equal(ev.rivalOutcome.won, false);
  assert.equal(ev.rivalOutcome.coinReward, 0);
  assert.equal(sim.coinsCollectedInRun, coinsBefore);
  assert.equal(sim.activeRival, null);
  assert.equal(sim.state, 'playing', 'Rival escape must not end the player run');
  assert.equal(sim.rivalEncountersCompleted, 1);
});

test('approaching rival stays locked to its chosen overtake side and never crosses through player', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 7171);
  sim.startRun();
  sim.traffic = [];
  sim.player.x = LANE_CENTERS[1]; // -1.85

  const rival = sim.triggerRivalEncounter();
  const initialSide = Math.sign(rival.x - sim.player.x);
  assert.ok(initialSide !== 0, 'Rival must spawn to the left or right of player');

  // Place a blocker in the rival's lane near z = 5 to tempt a lane flip while passing player
  const blocker = sim.createTrafficVehicle('truck', rival.lane, 4);
  sim.traffic = [blocker];

  for (let i = 0; i < 160; i++) {
    const ev = sim.step(1 / 60, IDLE_INPUT);
    if (sim.activeRival) {
      const currentSide = Math.sign(sim.activeRival.x - sim.player.x);
      assert.equal(
        currentSide,
        initialSide,
        `Rival crossed player lane at z=${sim.activeRival.z.toFixed(1)} (rival.x=${sim.activeRival.x.toFixed(2)}, player.x=${sim.player.x.toFixed(2)})`,
      );
    }
    if (ev.rivalIntroTriggered) break;
  }
  assert.equal(sim.state, 'rival_intro');
});

test('winning a rival duel increments rivalsDefeated, grants +50% nitrous & slingshot surge, and persists records on game over', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 8282);
  sim.startRun();
  sim.traffic = [];
  sim.player.nitrous = 20;

  const rival = sim.triggerRivalEncounter();
  rival.phase = 'racing';
  rival.z = 149.3;
  rival.gapMeters = 149.3;
  rival.speedMs = 40;
  sim.player.speedMs = 95;

  const winEv = sim.step(0.05, IDLE_INPUT);
  assert.equal(winEv.rivalOutcome?.won, true);
  assert.equal(sim.rivalsDefeated, 1);
  assert.ok(sim.player.nitrous >= 69, `Expected +50% nitrous victory refill, got ${sim.player.nitrous}`);
  assert.ok(sim.player.slingshotTimer >= 2.0, `Expected 2.2s victory slingshot surge, got ${sim.player.slingshotTimer}`);

  // Trigger a second rival and crash during the duel; rival must keep moving during crash beat and clear on gameover
  const rival2 = sim.triggerRivalEncounter();
  rival2.phase = 'racing';
  rival2.z = -18;
  rival2.speedMs = 75;
  const blocker = sim.createTrafficVehicle('suv', 1, 0);
  blocker.x = sim.player.x;
  sim.traffic = [blocker];

  const crashEv = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(crashEv.crashTriggered, true);
  const rivalZAtCrash = sim.activeRival?.z ?? 0;

  let gameOver = false;
  for (let i = 0; i < 60; i++) {
    const ev = sim.step(1 / 60, IDLE_INPUT);
    if (i === 2 && sim.activeRival) {
      assert.notEqual(sim.activeRival.z, rivalZAtCrash, 'Rival should not freeze in place during crash slow-mo');
    }
    if (ev.gameOverTriggered) {
      gameOver = true;
      break;
    }
  }
  assert.equal(gameOver, true);
  assert.equal(sim.activeRival, null, 'Game over must clear activeRival');
  assert.equal(sim.player.slingshotTimer, 0);
  assert.equal(sim.player.slipstream, 0);
  assert.equal(sim.player.braking, false);
  assert.equal(sim.lastRun?.rivalsDefeated, 1);
  assert.equal(sim.records.rivalsDefeated, 1);
});

test('returnToTitle banks earned mid-run coins without double-counting', () => {
  const memory = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v);
    },
  };

  saveTotalCoins(25, mockStorage);
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 9393);
  sim.startRun();
  sim.coinsCollectedInRun = 90;

  // Banking once persists 90 coins -> 115 total
  sim.returnToTitle(mockStorage);
  assert.equal(loadTotalCoins(mockStorage), 115);
  assert.equal(sim.coinsCollectedInRun, 0);

  // Calling returnToTitle again does not double-bank
  sim.returnToTitle(mockStorage);
  assert.equal(loadTotalCoins(mockStorage), 115);
});

test('VALKYRIE X-R catalog, purchase flow, 3-chain Overdrive Reactor, 25% lower NOS burn & +15% INSANE NOS bonus', () => {
  assert.ok(CAR_CATALOG.valkyrie_xr);
  assert.equal(CAR_CATALOG.valkyrie_xr.price, 12000);
  assert.equal(CAR_CATALOG.valkyrie_xr.topSpeedKmh, 434);

  const memory = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v);
    },
  };
  saveTotalCoins(12050, mockStorage);
  const res = buyCar('valkyrie_xr', mockStorage);
  assert.equal(res.success, true);
  assert.equal(res.coinsRemaining, 50);
  assert.equal(loadSelectedCar(mockStorage), 'valkyrie_xr');

  // Compare Nitrous burn rate: VALKYRIE X-R should consume ~25% less NOS than APEX GT-R
  const valkyrie = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 5050);
  valkyrie.startRun('valkyrie_xr');
  valkyrie.traffic = [];
  const apex = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 5050);
  apex.startRun('apex_gtr');
  apex.traffic = [];

  for (let i = 0; i < 60; i++) {
    valkyrie.step(1 / 60, { ...IDLE_INPUT, nitrousHeld: true });
    apex.step(1 / 60, { ...IDLE_INPUT, nitrousHeld: true });
  }
  assert.ok(
    valkyrie.player.nitrous > apex.player.nitrous + 4.5,
    `Expected VALKYRIE X-R NOS (${valkyrie.player.nitrous.toFixed(1)}) to exceed APEX GT-R (${apex.player.nitrous.toFixed(1)})`,
  );

  // Verify 3-near-miss APEX OVERDRIVE ignition and +15% extra NOS on INSANE pass
  valkyrie.player.nitrous = 20;
  let overdriveIgnitedAtPass = -1;
  for (let pass = 1; pass <= 3; pass++) {
    const car = valkyrie.createTrafficVehicle('sedan', 2, -0.8);
    car.x = valkyrie.player.x + (0.98 + car.halfWidth + 0.18); // <0.42m -> INSANE
    car.speedMs = 20;
    valkyrie.traffic = [car];

    const nosBefore = valkyrie.player.nitrous;
    const ev = valkyrie.step(1 / 60, IDLE_INPUT);
    assert.equal(ev.nearMisses.length, 1);
    assert.equal(ev.nearMisses[0].tier, 'INSANE');
    // Standard INSANE gives +18% NOS; VALKYRIE adds +15% -> >= +32% gain
    assert.ok(
      valkyrie.player.nitrous >= Math.min(100, nosBefore + 32),
      `Expected INSANE pass to grant +33% NOS on VALKYRIE X-R (before=${nosBefore}, after=${valkyrie.player.nitrous})`,
    );
    if (ev.nearMisses[0].overdriveJustActivated) {
      overdriveIgnitedAtPass = pass;
    }
  }
  assert.equal(overdriveIgnitedAtPass, 3);
  assert.equal(valkyrie.apexOverdrive, true);
});

test('Highway Speed Trap alerts within 280m, rewards passing at target speed, and advances every 1.5km', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 6060);
  sim.startRun('apex_gtr');
  sim.traffic = [];
  sim.nextRivalTriggerMeters = 999999;

  // Before 1220m, no upcoming speed trap alert
  sim.distanceMeters = 1000;
  assert.equal(sim.getUpcomingSpeedTrap(), null);

  // Within 280m of 1500m trap, alert appears with target 240 km/h
  sim.distanceMeters = 1320;
  const upcoming = sim.getUpcomingSpeedTrap();
  assert.ok(upcoming !== null);
  assert.equal(upcoming.distanceMeters, 180);
  assert.equal(upcoming.targetKmh, 240);

  // Cross 1500m at 280 km/h -> PASS!
  sim.distanceMeters = 1499.2;
  sim.player.speedMs = 280 / 3.6;
  sim.player.speedKmh = 280;
  sim.player.nitrous = 40;
  const coinsBefore = sim.coinsCollectedInRun;
  const scoreBefore = sim.score;

  const passEv = sim.step(1 / 60, IDLE_INPUT);
  assert.ok(passEv.speedTrap !== null);
  assert.equal(passEv.speedTrap.passed, true);
  assert.equal(passEv.speedTrap.targetKmh, 240);
  assert.equal(passEv.speedTrap.coinReward, 12);
  assert.equal(sim.speedTrapsCleared, 1);
  const expectedCheckpointCoins = passEv.checkpointReached ? 5 : 0;
  assert.equal(sim.coinsCollectedInRun, coinsBefore + 12 + expectedCheckpointCoins);
  assert.ok(sim.score >= scoreBefore + 2500);
  assert.ok(sim.player.nitrous >= 64);

  // Next trap is at 3000m with escalated target 270 km/h; cross slowly -> MISS
  sim.distanceMeters = 2999.5;
  sim.player.speedMs = 170 / 3.6;
  sim.player.speedKmh = 170;
  const coinsBeforeMiss = sim.coinsCollectedInRun;
  const missEv = sim.step(1 / 60, { ...IDLE_INPUT, brakeHeld: true });
  assert.ok(missEv.speedTrap !== null);
  assert.equal(missEv.speedTrap.passed, false);
  assert.equal(missEv.speedTrap.targetKmh, 270);
  assert.equal(missEv.speedTrap.coinReward, 0);
  const missCheckpointCoins = missEv.checkpointReached ? 5 : 0;
  assert.equal(sim.coinsCollectedInRun, coinsBeforeMiss + missCheckpointCoins);
  assert.equal(sim.speedTrapsCleared, 1);
});

test('returnToTitle completely resets run distance, score, checkpoints, traps, rivals, and Aegis shield', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 424242);
  sim.startRun('titan_vulcan');
  sim.distanceMeters = 3850;
  sim.score = 45000;
  sim.multiplier = 12;
  sim.checkpointCount = 3;
  sim.speedTrapIndex = 2;
  sim.speedTrapsCleared = 2;
  sim.rivalEncountersCompleted = 1;
  sim.shieldActive = false;

  sim.returnToTitle();

  assert.equal(sim.state, 'title');
  assert.equal(sim.distanceMeters, 0);
  assert.equal(sim.score, 0);
  assert.equal(sim.multiplier, 1);
  assert.equal(sim.checkpointCount, 0);
  assert.equal(sim.speedTrapIndex, 0);
  assert.equal(sim.speedTrapsCleared, 0);
  assert.equal(sim.rivalEncountersCompleted, 0);
  assert.equal(sim.shieldActive, true);
  assert.equal(sim.getShieldRechargeRemainingKm(), null);
});

test('escalating near-miss streaks fire TRIPLE THREAT, QUAD THREAT, and UNSTOPPABLE in sequence', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 8182);
  sim.startRun('apex_gtr');
  sim.traffic = [];

  const callouts: Array<{ label: string; bonus: number }> = [];
  for (let pass = 0; pass < 5; pass++) {
    const car = sim.createTrafficVehicle('sedan', 2, -0.8);
    car.x = sim.player.x + (0.98 + car.halfWidth + 0.25);
    car.speedMs = 20;
    sim.traffic = [car];

    const ev = sim.step(1 / 60, IDLE_INPUT);
    if (ev.streakCallout) {
      callouts.push({ label: ev.streakCallout, bonus: ev.streakBonusPoints ?? 0 });
    }
  }

  assert.deepEqual(callouts, [
    { label: 'TRIPLE THREAT', bonus: 1000 },
    { label: 'QUAD THREAT', bonus: 1500 },
    { label: 'UNSTOPPABLE', bonus: 2500 },
  ]);
});

test('swept-Z detection prevents coin and motorcycle tunneling at 434 km/h on 20 FPS frames', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 9901);
  sim.startRun('valkyrie_xr');
  sim.traffic = [];
  sim.player.speedMs = 434 / 3.6; // ~120.55 m/s -> advances ~6.03m on dt = 0.05
  sim.player.speedKmh = 434;

  // Coin sits at z = -3.2; single dt=0.05 frame moves it to z = +2.83, completely jumping [-1.4, +1.4] without sweep
  sim.coins = [{ id: 1, lane: 1, x: sim.player.x, z: -3.2, collected: false }];
  const coinEv = sim.step(0.05, IDLE_INPUT);
  assert.equal(coinEv.coinsCollectedCount, 1, 'High-speed coin should be collected via swept-Z');

  // Thin motorcycle sits at z = -3.8; single dt=0.05 frame moves it past player without sweep
  const moto = sim.createTrafficVehicle('motorcycle', 1, -3.8);
  moto.x = sim.player.x;
  moto.speedMs = 20;
  sim.traffic = [moto];
  const hitEv = sim.step(0.05, IDLE_INPUT);
  assert.equal(hitEv.crashTriggered, true, 'Thin motorcycle should not tunnel past player at 434 km/h');
});

test('titan vulcan Aegis shield tracks exact 2.0 km recharge countdown after absorbing an impact', () => {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 7474);
  sim.startRun('titan_vulcan');
  sim.distanceMeters = 500; // impact mid-way between checkpoints
  sim.nextRivalTriggerMeters = 999999;

  const blocker = sim.createTrafficVehicle('suv', 1, 0);
  blocker.x = sim.player.x;
  sim.traffic = [blocker];

  const absorbEv = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(absorbEv.shieldAbsorbed, true);
  assert.equal(sim.shieldActive, false);

  const remAfterHit = sim.getShieldRechargeRemainingKm();
  assert.ok(remAfterHit !== null && remAfterHit > 1.95 && remAfterHit <= 2.01);

  // At 2000m (only 1.5km after hit), shield should still have ~0.5km remaining (NOT falsely restored early)
  sim.traffic = [];
  sim.distanceMeters = 1999.5;
  const earlyCp = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(earlyCp.shieldRecharged, false);
  assert.equal(sim.shieldActive, false);
  const remMid = sim.getShieldRechargeRemainingKm();
  assert.ok(remMid !== null && remMid > 0.45 && remMid < 0.55);

  // Crossing 2500.8m (exact +2.0km from impact) recharges Aegis immediately!
  sim.distanceMeters = 2501.0;
  const rechargeEv = sim.step(1 / 60, IDLE_INPUT);
  assert.equal(rechargeEv.shieldRecharged, true);
  assert.equal(sim.shieldActive, true);
  assert.equal(sim.getShieldRechargeRemainingKm(), null);
});

test('settings persist independent sfxVolume and musicVolume with strict 0..1 clamping', () => {
  const memory = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v);
    },
  };

  const defaults = loadSettings(mockStorage);
  assert.equal(defaults.sfxVolume, 0.85);
  assert.equal(defaults.musicVolume, 0.85);

  // Adjusting sfxVolume leaves musicVolume untouched
  saveSettings({ sfxVolume: 0.35 }, mockStorage);
  const afterSfx = loadSettings(mockStorage);
  assert.equal(afterSfx.sfxVolume, 0.35);
  assert.equal(afterSfx.musicVolume, 0.85);

  // Adjusting musicVolume leaves sfxVolume untouched and clamps invalid bounds
  saveSettings({ musicVolume: 1.5, sfxVolume: -0.4 }, mockStorage);
  const clamped = loadSettings(mockStorage);
  assert.equal(clamped.musicVolume, 1);
  assert.equal(clamped.sfxVolume, 0);
});

test('rebalanced car economy enforces steep multi-run progression tiers', () => {
  const prices = [
    CAR_CATALOG.apex_gtr.price,
    CAR_CATALOG.phantom_hyperion.price,
    CAR_CATALOG.titan_vulcan.price,
    CAR_CATALOG.spectre_v12.price,
    CAR_CATALOG.valkyrie_xr.price,
  ];
  assert.deepEqual(prices, [0, 850, 2400, 5500, 12000]);
  const totalGaragePrice = prices.reduce((sum, p) => sum + p, 0);
  assert.ok(totalGaragePrice >= 20000);
});

function rivalTrafficScenario() {
  const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 118);
  sim.setTrafficMode('one_way');
  sim.startRun();
  sim.traffic = [];
  sim.player.x = LANE_CENTERS[0];
  const rival = sim.triggerRivalEncounter();
  rival.phase = 'racing';
  rival.lane = rival.targetLane = 1;
  rival.x = LANE_CENTERS[1];
  rival.z = 0;
  rival.speedMs = 70;
  rival.laneSwitchCooldown = 0;
  const truck = sim.createTrafficVehicle('sedan', 1, -48);
  truck.speedMs = 24;
  sim.traffic.push(truck);
  return { sim, rival };
}

test('rival passes one lane at a time without cutting across the player', () => {
  const { sim, rival } = rivalTrafficScenario();
  sim.step(0.05, IDLE_INPUT);
  assert.equal(rival.targetLane, 2);
  assert.ok(rival.x > LANE_CENTERS[1] && rival.x - LANE_CENTERS[1] <= 0.4);
  for (let i = 0; i < 16; i++) sim.step(0.05, IDLE_INPUT);
  assert.equal(rival.lane, 2);
});

test('rival brakes when a faster car is closing from behind in the passing lane', () => {
  const { sim, rival } = rivalTrafficScenario();
  const fast = sim.createTrafficVehicle('sedan', 2, 17);
  fast.speedMs = 95;
  sim.traffic.push(fast);
  sim.step(0.05, IDLE_INPUT);
  assert.equal(rival.targetLane, 1);
  assert.ok(rival.speedMs < 67);
});

test('rival abandons a merge when traffic moves into the gap', () => {
  const { sim, rival } = rivalTrafficScenario();
  sim.step(0.05, IDLE_INPUT);
  const merging = sim.createTrafficVehicle('sedan', 3, rival.z);
  merging.targetLane = 2;
  merging.speedMs = rival.speedMs;
  sim.traffic.push(merging);
  sim.step(0.05, IDLE_INPUT);
  assert.equal(rival.targetLane, 1);
});

test('scraping a guardrail cannot accelerate a braking car above 108 km/h', () => {
  const sim = new RaceSimulation();
  sim.startRun();
  sim.traffic = [];
  sim.player.x = PLAYER_MAX_X;
  sim.player.speedMs = 30;
  sim.player.speedKmh = 108;
  const events = sim.step(0.05, { ...IDLE_INPUT, brakeHeld: true, steerRight: true });
  assert.equal(events.scrapeSide, 1);
  assert.equal(sim.player.speedKmh, 108);
});

test('a committed merge finishes even when traffic enters the 42 m no-change zone', () => {
  const sim = new RaceSimulation();
  sim.startRun();
  sim.elapsedPlayTime = 10;
  const car = sim.createTrafficVehicle('sedan', 2, -43);
  car.speedMs = 22;
  car.targetLane = 3;
  car.blinkerDir = 1;
  car.blinkerTime = 0;
  sim.traffic = [car];
  for (let i = 0; i < 24; i++) sim.step(0.05, IDLE_INPUT);
  assert.equal(car.lane, 3);
  assert.equal(car.x, LANE_CENTERS[3]);
  assert.equal(car.blinkerDir, 0);
});

test('a pending lane change is cancelled when the player gets too close before the merge', () => {
  const sim = new RaceSimulation();
  sim.startRun();
  sim.elapsedPlayTime = 10;
  const car = sim.createTrafficVehicle('sedan', 2, -42);
  car.targetLane = 3;
  car.blinkerDir = 1;
  car.blinkerTime = 0.6;
  sim.traffic = [car];
  sim.step(0.05, IDLE_INPUT);
  assert.equal(car.targetLane, car.lane);
  assert.equal(car.blinkerDir, 0);
  assert.equal(car.blinkerTime, 0);
});

test('switching to two-way traffic returns an interrupted merge to its own lane', () => {
  const sim = new RaceSimulation();
  sim.startRun();
  const car = sim.createTrafficVehicle('sedan', 2, -120);
  car.targetLane = 1;
  car.x = 0.4;
  car.blinkerDir = -1;
  sim.traffic = [car];
  sim.setTrafficMode('two_way');
  for (let i = 0; i < 24; i++) sim.step(0.05, IDLE_INPUT);
  assert.equal(car.x, LANE_CENTERS[2]);
  assert.equal(car.targetLane, 2);
});

test('two-way radar tracks the lane below the speed threshold without awarding risk distance', () => {
  const sim = new RaceSimulation();
  sim.setTrafficMode('two_way');
  sim.startRun();
  sim.traffic = [];
  sim.player.x = LANE_CENTERS[1];
  sim.player.speedMs = 30;
  sim.player.speedKmh = 108;
  sim.step(0.05, { ...IDLE_INPUT, brakeHeld: true });
  assert.equal(sim.inOncomingLane, true);
  assert.equal(sim.oncomingDistanceMeters, 0);
  assert.equal(sim.activeMission?.progress, 0);
});

test('replacing a two-way contract does not skip the following contract number', () => {
  const sim = new RaceSimulation();
  sim.setTrafficMode('two_way');
  sim.startRun();
  sim.setTrafficMode('one_way');
  sim.traffic = [];
  assert.ok(sim.activeMission);
  sim.activeMission = { ...sim.activeMission, type: 'coins', target: 1 };
  sim.coins = [{ id: 1, lane: 2, x: sim.player.x, z: -1, collected: false }];
  sim.step(0.05, IDLE_INPUT);
  assert.equal(sim.missionsCompleted, 1);
  for (let i = 0; i < 34; i++) sim.step(0.05, IDLE_INPUT);
  assert.equal(sim.activeMission?.id, 2);
});

test('one draft charge can only trigger one slingshot and needs lateral clearance', () => {
  const sim = new RaceSimulation();
  sim.startRun();
  const car = sim.createTrafficVehicle('sports', 1, -14);
  sim.traffic = [car];
  sim.player.slipstream = 0.9;
  sim.step(1 / 60, IDLE_INPUT);
  car.z = -5;
  assert.equal(sim.step(1 / 60, IDLE_INPUT).slingshotTriggered, false);
  car.z = -14;
  sim.step(1 / 60, IDLE_INPUT);
  car.x = LANE_CENTERS[2];
  assert.equal(sim.step(1 / 60, IDLE_INPUT).slingshotTriggered, true);
  car.x = sim.player.x;
  sim.step(1 / 60, IDLE_INPUT);
  car.x = LANE_CENTERS[2];
  assert.equal(sim.step(1 / 60, IDLE_INPUT).slingshotTriggered, false);
  assert.equal(sim.slingshotCount, 1);
});

test('Spectre charges slipstream exactly twice as fast as Apex', () => {
  const charge = (id: 'spectre_v12' | 'apex_gtr') => {
    const sim = new RaceSimulation();
    sim.startRun(id);
    sim.traffic = [sim.createTrafficVehicle('sports', 1, -14)];
    sim.step(0.05, IDLE_INPUT);
    return sim.player.slipstream;
  };
  assert.equal(charge('spectre_v12'), 2 * charge('apex_gtr'));
});

test('invalid saved car IDs are ignored and a locked car cannot be equipped on load', () => {
  const storage = {
    getItem: (key: string) => key === STORAGE_KEY_CARS
      ? JSON.stringify(['phantom_hyperion', null, 'phantom_hyperion', 'bogus'])
      : 'titan_vulcan',
  };
  assert.deepEqual(loadUnlockedCars(storage), ['apex_gtr', 'phantom_hyperion']);
  assert.equal(loadSelectedCar(storage), 'apex_gtr');
});

test('a failed unlock write refunds the purchase and keeps the selected car', () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem(key: string, value: string) {
      if (key === STORAGE_KEY_CARS) throw new Error('Storage full');
      memory.set(key, value);
    },
  };
  saveTotalCoins(900, storage);
  assert.deepEqual(buyCar('phantom_hyperion', storage), { success: false, coinsRemaining: 900 });
  assert.equal(loadTotalCoins(storage), 900);
  assert.equal(loadSelectedCar(storage), 'apex_gtr');
});

test('leaderboard handles incomplete older saves without exposing invalid fields to React', () => {
  const entries = loadLeaderboard({
    getItem: () => JSON.stringify([null, { score: 9, distanceKm: 'bad', longestChain: {} },
      { score: 10, distanceKm: 2.5 }, { score: -10 }]),
  });
  assert.deepEqual(entries.map(row => row.score), [10, 9]);
  assert.deepEqual(entries.map(row => row.distanceKm.toFixed(1)), ['2.5', '0.0']);
  assert.equal(entries[1].longestChain, 0);
});

test('steering behind an already cleared motorcycle does not cause a phantom crash at 20 FPS', () => {
  const sim = new RaceSimulation();
  sim.startRun('valkyrie_xr');
  sim.player.speedMs = 120;
  sim.player.speedKmh = 432;
  sim.player.vx = 16;
  const bike = sim.createTrafficVehicle('motorcycle', 2, 2.8, -1);
  bike.x = sim.player.x + 1.8;
  sim.traffic = [bike];
  const events = sim.step(0.05, { ...IDLE_INPUT, steerRight: true });
  assert.equal(events.crashTriggered, false);
});

test('high-speed steering collects coins only where the two paths overlap', () => {
  const sim = new RaceSimulation();
  sim.startRun('valkyrie_xr');
  sim.traffic = [];
  sim.player.speedMs = 120;
  sim.player.speedKmh = 432;
  sim.player.vx = 16;
  sim.coins = [
    { id: 1, lane: 1, x: sim.player.x - 0.9, z: -0.5, collected: false },
    { id: 2, lane: 1, x: sim.player.x + 1.8, z: -0.5, collected: false },
  ];
  sim.step(0.05, { ...IDLE_INPUT, steerRight: true });
  assert.deepEqual(sim.coins.map(c => c.id), [2]);
});

test('a rival intro cannot erase contract progress on the same frame', () => {
  const sim = new RaceSimulation();
  sim.startRun();
  sim.traffic = [];
  const rival = sim.triggerRivalEncounter();
  rival.z = -13.9;
  assert.ok(sim.activeMission);
  sim.activeMission = { ...sim.activeMission, type: 'coins', target: 1 };
  sim.coins = [{ id: 1, lane: 1, x: sim.player.x, z: -1, collected: false }];
  const events = sim.step(0.05, IDLE_INPUT);
  assert.ok(events.rivalIntroTriggered);
  assert.equal(events.coinsCollectedCount, 1);
  assert.equal(sim.missionsCompleted, 1);
});

test('a crash takes precedence over a rival dossier opening on the same frame', () => {
  const sim = new RaceSimulation();
  sim.startRun();
  const rival = sim.triggerRivalEncounter();
  rival.z = -13.9;
  sim.traffic = [sim.createTrafficVehicle('sedan', 1, 0)];
  const events = sim.step(0.05, IDLE_INPUT);
  assert.equal(events.crashTriggered, true);
  assert.equal(events.rivalIntroTriggered, null);
  assert.equal(sim.state, 'playing');
});

test('failed coin deposits can be retried after returning to the garage without duplication', () => {
  const sim = new RaceSimulation();
  let total = '30';
  let blocked = true;
  const store = {
    getItem: () => total,
    setItem(_key: string, value: string) {
      if (blocked) throw new Error('Storage full');
      total = value;
    },
  };
  sim.startRun();
  sim.coinsCollectedInRun = 15;
  assert.equal(sim.bankPendingRunCoins(store), 0);
  sim.returnToTitle(store);
  assert.equal(total, '30');
  blocked = false;
  assert.equal(sim.bankPendingRunCoins(store), 15);
  assert.equal(sim.bankPendingRunCoins(store), 0);
  assert.equal(total, '45');
});
