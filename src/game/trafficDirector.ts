import { getZoneAtDistance, type HighwayZone } from './generator';
import type { TrafficVehicleType } from './types';

export const TRAFFIC_VEHICLE_TYPES: readonly TrafficVehicleType[] = [
  'sedan',
  'suv',
  'van',
  'sports',
  'truck',
  'motorcycle',
  'supercar',
] as const;

export type TrafficDensityTier = 0 | 1 | 2 | 3 | 4;

export interface TrafficDensityProfile {
  distanceKm: number;
  biome: HighwayZone['biome'];
  tier: TrafficDensityTier;
  tierLabel: string;
  /** Smooth 0..1 overall density ramp across 0..10+ km */
  densityProgress: number;
  /** Maximum active NPC vehicles on highway */
  targetTrafficCount: number;
  /** Base interval (seconds) between traffic spawn attempts */
  spawnIntervalSec: number;
  /** Probability [0..1] of spawning a staggered second vehicle in another safe lane */
  packSpawnChance: number;
  /** Multiplier applied to NPC vehicle cruise speed */
  speedMultiplier: number;
  /** Multiplier (< 1 = faster cadence) applied to safe telegraphed lane-change timers */
  laneChangeCadenceMultiplier: number;
  /** Vehicle archetypes permitted to perform telegraphed lane changes at this distance */
  laneChangerTypes: readonly TrafficVehicleType[];
  /** Normalized probability weights across all archetypes (always sums to 1.0) */
  typeWeights: Record<TrafficVehicleType, number>;
  /** Unlocked vehicle archetypes with strictly positive spawn probability */
  activeTypes: TrafficVehicleType[];
}

interface TierUnlockConfig {
  minKm: number;
  tier: TrafficDensityTier;
  label: string;
}

const DENSITY_TIERS: readonly TierUnlockConfig[] = [
  { minKm: 0.0, tier: 0, label: 'LIGHT CRUISE' },
  { minKm: 0.6, tier: 1, label: 'COMMUTER FLOW' },
  { minKm: 1.4, tier: 2, label: 'HIGHWAY SURGE' },
  { minKm: 2.6, tier: 3, label: 'MIDNIGHT RUSH' },
  { minKm: 4.5, tier: 4, label: 'APEX GRIDLOCK' },
];

/** Distance (in km) at which each NPC archetype enters highway traffic and reaches full mix weight */
interface ArchetypeCurve {
  unlockKm: number;
  rampSpanKm: number;
  baseWeight: number;
  lateWeight: number;
}

const ARCHETYPE_CURVES: Record<TrafficVehicleType, ArchetypeCurve> = {
  sedan: { unlockKm: 0.0, rampSpanKm: 0.1, baseWeight: 0.58, lateWeight: 0.17 },
  suv: { unlockKm: 0.0, rampSpanKm: 0.1, baseWeight: 0.42, lateWeight: 0.15 },
  van: { unlockKm: 0.6, rampSpanKm: 1.0, baseWeight: 0.10, lateWeight: 0.13 },
  sports: { unlockKm: 0.6, rampSpanKm: 1.4, baseWeight: 0.12, lateWeight: 0.17 },
  truck: { unlockKm: 1.4, rampSpanKm: 1.6, baseWeight: 0.09, lateWeight: 0.14 },
  motorcycle: { unlockKm: 2.6, rampSpanKm: 2.0, baseWeight: 0.08, lateWeight: 0.13 },
  supercar: { unlockKm: 4.5, rampSpanKm: 2.4, baseWeight: 0.07, lateWeight: 0.13 },
};

/** Biome flavor multipliers applied ONLY to already-unlocked archetypes */
const BIOME_WEIGHT_MODIFIERS: Record<
  HighwayZone['biome'],
  Partial<Record<TrafficVehicleType, number>>
> = {
  metropolis: { sedan: 1.08, van: 1.06, sports: 1.05 },
  bridge: { sports: 1.25, motorcycle: 1.25, supercar: 1.20, truck: 0.82 },
  tunnel: { van: 1.18, truck: 1.15, motorcycle: 1.12, sedan: 0.92 },
  industrial: { truck: 1.55, van: 1.32, suv: 1.08, sports: 0.78, supercar: 0.72 },
  skyline: { supercar: 1.45, sports: 1.32, motorcycle: 1.28, sedan: 0.78, truck: 0.72 },
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Pure, deterministic distance-driven traffic director.
 * Smoothly increases spawn frequency, active vehicle cap, multi-lane pack spawning,
 * cruise speed, lane-change activity, and NPC vehicle archetype variety as player distance grows.
 */
export function computeTrafficDensityProfile(
  distanceMeters: number,
  apexOverdrive = false,
): TrafficDensityProfile {
  const safeDistM = Number.isFinite(distanceMeters) ? Math.max(0, distanceMeters) : 0;
  const distKm = safeDistM / 1000;
  const zone = getZoneAtDistance(safeDistM);

  // Smooth monotonically increasing 0..1 progress curve over 0..10+ km
  // Exponential + linear blend gives crisp early-km feel while keeping escalation alive past 8km
  const expCurve = 1 - Math.exp(-distKm / 4.2);
  const linCurve = clamp01(distKm / 11.0);
  const densityProgress = clamp01(expCurve * 0.65 + linCurve * 0.35);

  let tier: TrafficDensityTier = 0;
  let tierLabel = DENSITY_TIERS[0].label;
  for (const cfg of DENSITY_TIERS) {
    if (distKm >= cfg.minKm) {
      tier = cfg.tier;
      tierLabel = cfg.label;
    }
  }

  // Active traffic cap: 7 at 0 km -> 22 at deep distance (+2 in Overdrive, max 24)
  const baseTargetCount = 7 + densityProgress * 15;
  const targetTrafficCount = Math.min(
    24,
    Math.round(baseTargetCount + (apexOverdrive ? 2 : 0)),
  );

  // Spawn interval shrinks smoothly from 0.94s -> 0.18s (-0.05s in Overdrive, min 0.14s)
  const baseInterval = 0.94 - densityProgress * 0.76;
  const spawnIntervalSec = Math.max(
    0.14,
    Number((baseInterval - (apexOverdrive ? 0.05 : 0)).toFixed(4)),
  );

  // Multi-lane staggered platoon chance unlocks at 1.6 km and ramps to 0.42 (+0.08 in Overdrive)
  const packRamp = smoothstep(1.6, 9.5, distKm);
  const packSpawnChance =
    distKm < 1.6
      ? 0
      : clamp01(packRamp * 0.42 + (apexOverdrive ? 0.08 : 0));

  // NPC highway cruise speed climbs gently from 1.0x -> 1.28x (+0.08x in Overdrive)
  const speedMultiplier =
    1.0 + densityProgress * 0.28 + (apexOverdrive ? 0.08 : 0);

  // Lane-change wait multiplier shrinks from 1.0x -> 0.58x as highway pressure rises
  const laneChangeCadenceMultiplier = Math.max(
    0.55,
    1.0 - densityProgress * 0.42 - (apexOverdrive ? 0.05 : 0),
  );

  // Progressive expansion of lane-changing vehicle classes (trucks & vans hold lanes steadily)
  let laneChangerTypes: readonly TrafficVehicleType[];
  if (tier >= 4) {
    laneChangerTypes = ['sedan', 'sports', 'suv', 'motorcycle', 'supercar'];
  } else if (tier >= 3) {
    laneChangerTypes = ['sedan', 'sports', 'suv', 'motorcycle'];
  } else if (tier >= 2) {
    laneChangerTypes = ['sedan', 'sports', 'suv'];
  } else {
    laneChangerTypes = ['sedan', 'sports'];
  }

  // Compute distance-driven archetype weights + biome flavor
  const rawWeights: Record<TrafficVehicleType, number> = {
    sedan: 0,
    suv: 0,
    van: 0,
    sports: 0,
    truck: 0,
    motorcycle: 0,
    supercar: 0,
  };

  const biomeMods = BIOME_WEIGHT_MODIFIERS[zone.biome] ?? {};
  const lateBlend = smoothstep(0.6, 8.5, distKm);
  let weightSum = 0;

  for (const type of TRAFFIC_VEHICLE_TYPES) {
    const curve = ARCHETYPE_CURVES[type];
    if (distKm < curve.unlockKm) {
      rawWeights[type] = 0;
      continue;
    }

    let w: number;
    if (curve.unlockKm === 0) {
      // Starting commuters smoothly taper down as newer archetypes join the highway
      w = curve.baseWeight + (curve.lateWeight - curve.baseWeight) * lateBlend;
    } else {
      // Newly unlocked archetypes ramp cleanly from baseWeight -> lateWeight over rampSpanKm
      const localRamp = smoothstep(curve.unlockKm, curve.unlockKm + curve.rampSpanKm, distKm);
      w = curve.baseWeight + (curve.lateWeight - curve.baseWeight) * localRamp;
    }

    // Overdrive subtly elevates fast exotic traffic when unlocked
    if (apexOverdrive && (type === 'sports' || type === 'motorcycle' || type === 'supercar')) {
      w *= 1.18;
    }

    const biomeMod = biomeMods[type] ?? 1.0;
    w *= biomeMod;

    rawWeights[type] = Math.max(0, w);
    weightSum += rawWeights[type];
  }

  // Normalize strictly to sum = 1.0
  const typeWeights: Record<TrafficVehicleType, number> = {
    sedan: 0,
    suv: 0,
    van: 0,
    sports: 0,
    truck: 0,
    motorcycle: 0,
    supercar: 0,
  };
  const activeTypes: TrafficVehicleType[] = [];

  if (weightSum > 0) {
    for (const type of TRAFFIC_VEHICLE_TYPES) {
      const normalized = rawWeights[type] / weightSum;
      typeWeights[type] = normalized;
      if (normalized > 0) {
        activeTypes.push(type);
      }
    }
  } else {
    typeWeights.sedan = 1;
    activeTypes.push('sedan');
  }

  return {
    distanceKm: distKm,
    biome: zone.biome,
    tier,
    tierLabel,
    densityProgress,
    targetTrafficCount,
    spawnIntervalSec,
    packSpawnChance,
    speedMultiplier,
    laneChangeCadenceMultiplier,
    laneChangerTypes,
    typeWeights,
    activeTypes,
  };
}

/**
 * Deterministic weighted vehicle picker using a [0, 1) random value and a normalized density profile.
 */
export function pickTrafficTypeFromProfile(
  randVal: number,
  profile: TrafficDensityProfile,
): TrafficVehicleType {
  const r = clamp01(Number.isFinite(randVal) ? randVal : 0);
  let acc = 0;
  let lastActive: TrafficVehicleType = profile.activeTypes[0] ?? 'sedan';

  for (const type of TRAFFIC_VEHICLE_TYPES) {
    const w = profile.typeWeights[type];
    if (w <= 0) continue;
    lastActive = type;
    acc += w;
    if (r < acc) {
      return type;
    }
  }
  return lastActive;
}

/**
 * Shannon diversity entropy (in nats) of a normalized traffic weight distribution.
 * Higher values mean greater effective NPC vehicle variety.
 */
export function computeWeightEntropy(
  weights: Record<TrafficVehicleType, number>,
): number {
  let h = 0;
  for (const type of TRAFFIC_VEHICLE_TYPES) {
    const p = weights[type];
    if (p > 0) {
      h -= p * Math.log(p);
    }
  }
  return h;
}
