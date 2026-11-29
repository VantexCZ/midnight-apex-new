import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRAFFIC_VEHICLE_TYPES,
  computeTrafficDensityProfile,
  computeWeightEntropy,
  pickTrafficTypeFromProfile,
} from './trafficDirector';
import { LANE_COUNT, RaceSimulation } from './simulation';
import type { InputIntent, TrafficVehicleType } from './types';

const IDLE_INPUT: InputIntent = {
  steerLeft: false,
  steerRight: false,
  mouseTargetX: null,
  useMouseSteering: false,
  nitrousHeld: false,
};

test('traffic density scales monotonically across distance milestones (frequency, cap, speed, packs)', () => {
  const milestonesMeters = [0, 500, 1000, 2000, 3500, 6000, 9500, 14000];
  const profiles = milestonesMeters.map((m) => computeTrafficDensityProfile(m, false));

  for (let i = 1; i < profiles.length; i++) {
    const prev = profiles[i - 1];
    const curr = profiles[i];
    assert.ok(
      curr.densityProgress >= prev.densityProgress,
      `densityProgress regressed from ${prev.distanceKm}km to ${curr.distanceKm}km`,
    );
    assert.ok(
      curr.targetTrafficCount >= prev.targetTrafficCount,
      `targetTrafficCount regressed (${prev.targetTrafficCount} -> ${curr.targetTrafficCount})`,
    );
    assert.ok(
      curr.spawnIntervalSec <= prev.spawnIntervalSec,
      `spawnIntervalSec increased (${prev.spawnIntervalSec} -> ${curr.spawnIntervalSec})`,
    );
    assert.ok(
      curr.packSpawnChance >= prev.packSpawnChance,
      `packSpawnChance regressed (${prev.packSpawnChance} -> ${curr.packSpawnChance})`,
    );
    assert.ok(
      curr.speedMultiplier >= prev.speedMultiplier,
      `speedMultiplier regressed (${prev.speedMultiplier} -> ${curr.speedMultiplier})`,
    );
    assert.ok(
      curr.laneChangeCadenceMultiplier <= prev.laneChangeCadenceMultiplier,
      `laneChangeCadenceMultiplier regressed`,
    );
  }

  // Meaningful gap between start (0 km) and deep run (9.5 km)
  const start = profiles[0];
  const deep = profiles[profiles.length - 2];
  assert.ok(deep.targetTrafficCount >= start.targetTrafficCount + 10);
  assert.ok(deep.spawnIntervalSec <= start.spawnIntervalSec * 0.35);
  assert.ok(deep.packSpawnChance >= 0.35);
});

test('NPC vehicle variety expands progressively with distance and weights always sum to 1.0', () => {
  const p0 = computeTrafficDensityProfile(0);
  const p1 = computeTrafficDensityProfile(900);
  const p2 = computeTrafficDensityProfile(1800);
  const p3 = computeTrafficDensityProfile(3200);
  const p4 = computeTrafficDensityProfile(5500);
  const p5 = computeTrafficDensityProfile(9000);

  // Strict archetype unlock progression
  assert.equal(p0.activeTypes.length, 2, '0 km starts with calm sedan + suv mix');
  assert.equal(p1.activeTypes.length, 4, '0.9 km unlocks van + sports');
  assert.equal(p2.activeTypes.length, 5, '1.8 km unlocks articulated semi-trucks');
  assert.equal(p3.activeTypes.length, 6, '3.2 km unlocks high-speed motorcycles');
  assert.equal(p4.activeTypes.length, 7, '5.5 km unlocks exotic supercars (all 7 classes)');
  assert.equal(p5.activeTypes.length, 7);

  // Shannon diversity entropy strictly rises from 0 km -> 5.5+ km
  const h0 = computeWeightEntropy(p0.typeWeights);
  const h2 = computeWeightEntropy(p2.typeWeights);
  const h5 = computeWeightEntropy(p5.typeWeights);
  assert.ok(h2 > h0 + 0.5, `Expected higher diversity at 1.8km (${h2}) vs 0km (${h0})`);
  assert.ok(h5 > h2 + 0.25, `Expected higher diversity at 9km (${h5}) vs 1.8km (${h2})`);

  // Every profile's probability weights strictly normalize to 1.0 and every unlocked type is reachable
  for (const p of [p0, p1, p2, p3, p4, p5]) {
    const sum = TRAFFIC_VEHICLE_TYPES.reduce((acc, t) => acc + p.typeWeights[t], 0);
    assert.ok(Math.abs(sum - 1.0) < 1e-9, `Weights at ${p.distanceKm}km summed to ${sum}`);

    const sampled = new Set<TrafficVehicleType>();
    for (let i = 0; i < 1000; i++) {
      sampled.add(pickTrafficTypeFromProfile(i / 1000, p));
    }
    for (const active of p.activeTypes) {
      assert.ok(
        sampled.has(active),
        `Unlocked type '${active}' was never picked at ${p.distanceKm}km`,
      );
    }
  }
});

test('biome flavor modulates unlocked vehicle shares (industrial freight vs skyline exotics)', () => {
  const industrial = computeTrafficDensityProfile(6500); // industrial corridor (5.5–8.0 km)
  const skyline = computeTrafficDensityProfile(9200); // skyline (8.0+ km)

  assert.equal(industrial.biome, 'industrial');
  assert.equal(skyline.biome, 'skyline');
  assert.ok(
    industrial.typeWeights.truck > skyline.typeWeights.truck * 1.4,
    `Expected industrial truck weight (${industrial.typeWeights.truck}) to exceed skyline (${skyline.typeWeights.truck})`,
  );
  assert.ok(
    skyline.typeWeights.supercar > industrial.typeWeights.supercar * 1.4,
    `Expected skyline supercar weight (${skyline.typeWeights.supercar}) to exceed industrial (${industrial.typeWeights.supercar})`,
  );
});

test('RaceSimulation spawns higher traffic frequency and wider vehicle variety at 7km than at 0km while preserving passable lanes', () => {
  const sampleTrafficAtDistance = (startMeters: number) => {
    const sim = new RaceSimulation({ bestScore: 0, topSpeed: 0, longestChain: 0 }, 424242);
    sim.startRun('apex_gtr');
    sim.nextRivalTriggerMeters = Number.POSITIVE_INFINITY;
    sim.distanceMeters = startMeters;
    sim.elapsedPlayTime = 12; // past 3s safe-lane window
    sim.traffic = [];

    const seenIds = new Set<number>();
    const seenTypes = new Set<TrafficVehicleType>();
    let peakActiveCount = 0;

    // Step 12 seconds keeping player invulnerable by clearing near-player cars before collision range
    for (let f = 0; f < 720; f++) {
      sim.distanceMeters = startMeters; // hold distance band constant for clean measurement
      // Remove cars once they pass z > -40 so we isolate spawn rate & variety without crashing
      sim.traffic = sim.traffic.filter((c) => c.z < -40);
      sim.step(1 / 60, IDLE_INPUT);

      peakActiveCount = Math.max(peakActiveCount, sim.traffic.length);
      for (const car of sim.traffic) {
        if (!seenIds.has(car.id)) {
          seenIds.add(car.id);
          seenTypes.add(car.type);
        }
      }

      // Passable-lane invariant: never allow an impassable 4-lane wall (within 12m longitudinal overlap)
      for (const car of sim.traffic) {
        const blocked = new Set<number>([car.lane, car.targetLane]);
        for (const other of sim.traffic) {
          if (Math.abs(other.z - car.z) < 12) {
            blocked.add(other.lane);
            blocked.add(other.targetLane);
          }
        }
        assert.ok(
          blocked.size < LANE_COUNT,
          `Impassable 4-lane wall formed around z=${car.z.toFixed(1)} at ${startMeters}m`,
        );
      }
    }

    return { totalSpawned: seenIds.size, uniqueTypes: seenTypes.size, peakActiveCount, seenTypes };
  };

  const early = sampleTrafficAtDistance(0);
  const deep = sampleTrafficAtDistance(7200);

  assert.ok(
    deep.totalSpawned >= early.totalSpawned * 2.2,
    `Expected deep run to spawn >=2.2x more vehicles (${deep.totalSpawned} vs ${early.totalSpawned})`,
  );
  assert.ok(
    deep.uniqueTypes >= 6 && deep.uniqueTypes > early.uniqueTypes,
    `Expected deep run to have much wider variety (${deep.uniqueTypes} types vs ${early.uniqueTypes} types)`,
  );
  assert.equal(early.uniqueTypes, 2, 'At 0m only sedan & suv should spawn');
  assert.ok(deep.seenTypes.has('motorcycle'), 'Expected motorcycles to spawn in deep run');
  assert.ok(deep.seenTypes.has('supercar'), 'Expected supercars to spawn in deep run');
  assert.ok(deep.seenTypes.has('van'), 'Expected vans to spawn in deep run');
  assert.ok(deep.seenTypes.has('truck'), 'Expected trucks to spawn in deep run');
});
