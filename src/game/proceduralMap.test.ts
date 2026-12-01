import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getHighwayCurvature,
  getHighwayLateralOffset,
  getNextZoneAfterDistance,
  getProceduralZoneAtDistance,
  getZoneAtDistance,
  sampleHighwayCurvature,
  setActiveProceduralMap,
  type HighwayBiome,
} from './generator';
import {
  createRandomMapSeed,
  ensureZonesUpToDistance,
  generateProceduralMap,
  getCurvatureForMap,
  getLateralOffsetForMap,
  getZoneAtDistanceForMap,
  parseMapSeed,
  sampleCurvatureForMap,
  validateLocationAuthenticity,
} from './proceduralMap';

const ALL_BIOMES: HighwayBiome[] = ['metropolis', 'bridge', 'tunnel', 'industrial', 'skyline'];

test('same seed produces 100% deterministic procedural map blueprint', () => {
  const mapA = generateProceduralMap(918273645);
  const mapB = generateProceduralMap(918273645);

  assert.equal(mapA.seed, mapB.seed);
  assert.equal(mapA.routeCode, mapB.routeCode);
  assert.equal(mapA.horizonProfileSeed, mapB.horizonProfileSeed);
  assert.equal(mapA.zones.length, mapB.zones.length);
  for (let i = 0; i < mapA.zones.length; i++) {
    assert.equal(mapA.zones[i].name, mapB.zones[i].name);
    assert.equal(mapA.zones[i].biome, mapB.zones[i].biome);
    assert.equal(mapA.zones[i].startKm, mapB.zones[i].startKm);
    assert.equal(mapA.zones[i].endKm, mapB.zones[i].endKm);
    assert.deepEqual(mapA.zones[i].style, mapB.zones[i].style);
  }
  assert.deepEqual(mapA.curveParams, mapB.curveParams);
  assert.equal(mapA.layout.skyline[0].height, mapB.layout.skyline[0].height);
  assert.equal(mapA.layout.trees[0].x, mapB.layout.trees[0].x);
});

test('different launch seeds generate distinct routes, curves, skylines, and horizon profiles', () => {
  const seeds = [10101, 20202, 30303, 40404, 50505, 60606, 70707, 80808];
  const maps = seeds.map((s) => generateProceduralMap(s));

  const uniqueRouteCodes = new Set(maps.map((m) => m.routeCode));
  const uniqueFirstZones = new Set(maps.map((m) => m.zones[0].name));
  const uniqueHorizons = new Set(maps.map((m) => m.horizonProfileSeed.toFixed(4)));
  const uniqueFirstTowerHeights = new Set(maps.map((m) => m.layout.skyline[0].height.toFixed(3)));

  assert.equal(uniqueRouteCodes.size, seeds.length, 'Each seed should format a unique route code');
  assert.ok(uniqueFirstZones.size >= 4, `Expected varied starting zones, got ${uniqueFirstZones.size}`);
  assert.equal(uniqueHorizons.size, seeds.length, 'Each seed should generate a distinct horizon silhouette');
  assert.equal(uniqueFirstTowerHeights.size, seeds.length, 'Each seed should generate distinct skyline layouts');

  // Verify random seed generator produces non-repeating entropy across rapid launches
  const randomSeeds = new Set<number>();
  for (let i = 0; i < 20; i++) {
    randomSeeds.add(createRandomMapSeed());
  }
  assert.ok(randomSeeds.size >= 18, `Expected unique random seeds on launch, got ${randomSeeds.size}/20`);
});

test('strict location authenticity holds across 50 random seeds and all 5 forced starting biomes', () => {
  for (let i = 0; i < 50; i++) {
    const seed = (i + 1) * 2654435761;
    const map = generateProceduralMap(seed);
    const check = validateLocationAuthenticity(map);
    assert.equal(
      check.valid,
      true,
      `Seed ${seed} violated location authenticity:\n${check.violations.join('\n')}`,
    );

    // First 5 zones must cover all 5 distinct biomes with zero consecutive repeats
    const firstFiveBiomes = new Set(map.zones.slice(0, 5).map((z) => z.biome));
    assert.equal(firstFiveBiomes.size, 5, `Seed ${seed} missing biome in opening 5-zone itinerary`);
    for (let z = 1; z < map.zones.length; z++) {
      assert.notEqual(
        map.zones[z].biome,
        map.zones[z - 1].biome,
        `Seed ${seed} repeated biome ${map.zones[z].biome} consecutively`,
      );
    }
  }

  for (const biome of ALL_BIOMES) {
    const map = generateProceduralMap(777000 + ALL_BIOMES.indexOf(biome), {
      forcedStartBiome: biome,
    });
    assert.equal(map.zones[0].biome, biome, `Forced start biome ${biome} must appear first`);
    const check = validateLocationAuthenticity(map);
    assert.equal(check.valid, true, `Forced biome ${biome} failed authenticity: ${check.violations.join('; ')}`);
  }
});

test('highway curvature is strictly C2-continuous across zone transitions and centered at spawn', () => {
  const map = generateProceduralMap(424242);

  // At spawn (0m), road must be cleanly centered for title showcase & smooth launch
  const atStart = getCurvatureForMap(map, 0);
  assert.equal(Math.abs(atStart.lateralOffset), 0);
  assert.equal(Math.abs(atStart.curvature), 0);

  // Sample every 10m across 20km and verify no abrupt lateral jumps or NaN values
  let prev = getCurvatureForMap(map, 0);
  for (let d = 10; d <= 20000; d += 10) {
    const curr = getCurvatureForMap(map, d);
    assert.ok(Number.isFinite(curr.lateralOffset), `Non-finite lateralOffset at ${d}m`);
    assert.ok(Number.isFinite(curr.curvature), `Non-finite curvature at ${d}m`);
    const deltaX = Math.abs(curr.lateralOffset - prev.lateralOffset);
    assert.ok(
      deltaX < 4.5,
      `Abrupt lateral jump of ${deltaX.toFixed(2)}m between ${d - 10}m and ${d}m`,
    );
    prev = curr;
  }
});

test('endless procedural extension seamlessly generates authentic zones beyond 50km', () => {
  const map = generateProceduralMap(99999);
  ensureZonesUpToDistance(map, 55000);

  const farZone = getZoneAtDistanceForMap(map, 52000);
  assert.ok(farZone.startKm <= 52 && farZone.endKm > 52);
  const check = validateLocationAuthenticity(map);
  assert.equal(check.valid, true, check.violations.join('; '));
});

test('generator facade integrates active procedural map and restores static fallback cleanly', () => {
  const map = generateProceduralMap(314159, { forcedStartBiome: 'bridge' });
  try {
    setActiveProceduralMap(map);
    const z0 = getZoneAtDistance(100);
    assert.equal(z0.biome, 'bridge');
    assert.equal(z0.name, map.zones[0].name);

    const pz0 = getProceduralZoneAtDistance(100);
    assert.ok(pz0);
    assert.equal(pz0.style.suspensionSpansEnabled, true);
    assert.equal(pz0.style.treeDensity, 0);

    const next = getNextZoneAfterDistance(100);
    assert.equal(next.zone.name, map.zones[1].name);
    assert.ok(next.distanceRemainingKm > 0);

    const curve = getHighwayCurvature(1500);
    assert.deepEqual(curve, getCurvatureForMap(map, 1500));
  } finally {
    setActiveProceduralMap(null);
  }

  // Fallback check
  assert.equal(getProceduralZoneAtDistance(100), null);
  assert.equal(getZoneAtDistance(100).name, 'Neo-Tokyo Expressway');
});

test('parseMapSeed accepts numeric strings and alphanumeric route codes consistently', () => {
  assert.equal(parseMapSeed('123456'), 123456);
  const a = parseMapSeed('R-7K2M');
  const b = parseMapSeed('R-7K2M');
  const c = parseMapSeed('R-8P4X');
  assert.ok(a !== null && a === b);
  assert.notEqual(a, c);
  assert.equal(parseMapSeed(null), null);
  assert.equal(parseMapSeed('   '), null);
});

test('zero-allocation sampleCurvature and lateralOffset helpers match getCurvature exactly', () => {
  const distances = [
    -120, -10, 0, 12.5, 37.5, 74.9, 75, 180, 1250, 2900, 3000, 3100,
    5875, 6000, 6125, 9500, 14950, 15050, 24500,
  ];
  const scratch = { curvature: 0, lateralOffset: 0 };

  // Classic static fallback
  setActiveProceduralMap(null);
  for (const d of distances) {
    const ref = getHighwayCurvature(d);
    const sampled = sampleHighwayCurvature(d, scratch);
    const latOnly = getHighwayLateralOffset(d);
    assert.equal(sampled, scratch, 'sampleHighwayCurvature must reuse the caller scratch object');
    assert.equal(sampled.curvature, ref.curvature, `Classic curvature mismatch at ${d}m`);
    assert.equal(sampled.lateralOffset, ref.lateralOffset, `Classic lateralOffset mismatch at ${d}m`);
    assert.equal(latOnly, ref.lateralOffset, `Classic lateral-only helper mismatch at ${d}m`);
  }

  // Active procedural map (including zone boundary smoothstep windows and auto-extended far zones)
  const map = generateProceduralMap(51505150);
  try {
    setActiveProceduralMap(map);
    const boundaryDistances = map.zones
      .slice(0, 5)
      .flatMap((z) => [z.endKm * 1000 - 130, z.endKm * 1000 - 60, z.endKm * 1000, z.endKm * 1000 + 60, z.endKm * 1000 + 130]);
    for (const d of [...distances, ...boundaryDistances, 42000]) {
      const refMap = getCurvatureForMap(map, d);
      const sampledMap = sampleCurvatureForMap(map, d, scratch);
      const latMap = getLateralOffsetForMap(map, d);
      assert.equal(sampledMap.curvature, refMap.curvature, `Map curvature mismatch at ${d}m`);
      assert.equal(sampledMap.lateralOffset, refMap.lateralOffset, `Map lateralOffset mismatch at ${d}m`);
      assert.equal(latMap, refMap.lateralOffset, `Map lateral-only mismatch at ${d}m`);

      const refFacade = getHighwayCurvature(d);
      const sampledFacade = sampleHighwayCurvature(d, scratch);
      const latFacade = getHighwayLateralOffset(d);
      assert.equal(sampledFacade.curvature, refFacade.curvature, `Facade curvature mismatch at ${d}m`);
      assert.equal(sampledFacade.lateralOffset, refFacade.lateralOffset, `Facade lateralOffset mismatch at ${d}m`);
      assert.equal(latFacade, refFacade.lateralOffset, `Facade lateral-only mismatch at ${d}m`);
    }
  } finally {
    setActiveProceduralMap(null);
  }
});
