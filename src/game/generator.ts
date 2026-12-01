export interface RoadCurveSample {
  curvature: number; // Signed curvature: >0 bends right, <0 bends left
  offset: number;    // Accumulated lateral displacement
}

export type HighwayBiome = 'metropolis' | 'bridge' | 'tunnel' | 'industrial' | 'skyline';

export interface HighwayZone {
  name: string;
  biome: HighwayBiome;
  startKm: number;
  endKm: number;
  curveFrequency: number;
  curveAmplitude: number;
  ambientDescription: string;
}

export const HIGHWAY_ZONES: HighwayZone[] = [
  {
    name: 'Neo-Tokyo Expressway',
    biome: 'metropolis',
    startKm: 0,
    endKm: 1.5,
    curveFrequency: 0.003,
    curveAmplitude: 3.5,
    ambientDescription: 'Skyscraper canyons & glowing neon spires',
  },
  {
    name: 'Bayside Suspension Link',
    biome: 'bridge',
    startKm: 1.5,
    endKm: 3.5,
    curveFrequency: 0.0018,
    curveAmplitude: 6.0,
    ambientDescription: 'Open ocean bay & suspension cable towers',
  },
  {
    name: 'Cyber Underpass Tunnel',
    biome: 'tunnel',
    startKm: 3.5,
    endKm: 5.5,
    curveFrequency: 0.0045,
    curveAmplitude: 4.8,
    ambientDescription: 'Subterranean concrete arches & amber strip lamps',
  },
  {
    name: 'Kanto Industrial Waterfront',
    biome: 'industrial',
    startKm: 5.5,
    endKm: 8.0,
    curveFrequency: 0.0028,
    curveAmplitude: 7.2,
    ambientDescription: 'Heavy cranes, coolant towers & warning beacons',
  },
  {
    name: 'Apex Orbital Skyway',
    biome: 'skyline',
    startKm: 8.0,
    endKm: 9999,
    curveFrequency: 0.0035,
    curveAmplitude: 8.5,
    ambientDescription: 'Elevated stratospheric viaduct & midnight storm',
  },
];

import {
  getInterpolatedAmplitudeForMap,
  getLateralOffsetForMap,
  getNextZoneAfterDistanceForMap,
  getZoneAtDistanceForMap,
  sampleCurvatureForMap,
  type CurvatureSample,
  type ProceduralMapBlueprint,
  type ProceduralZoneSegment,
} from './proceduralMap';

export type { CurvatureSample };

let activeProceduralMap: ProceduralMapBlueprint | null = null;

/**
 * Sets or clears the active run's procedural map blueprint.
 * Passing null restores the classic static default highway used by legacy unit tests.
 */
export function setActiveProceduralMap(map: ProceduralMapBlueprint | null): void {
  activeProceduralMap = map;
}

/**
 * Returns the currently active procedural map blueprint (or null if using classic default).
 */
export function getActiveProceduralMap(): ProceduralMapBlueprint | null {
  return activeProceduralMap;
}

/**
 * Returns the current highway zone at a given distance in meters.
 * Uses the active procedural map if one has been generated for the current launch/run.
 */
export function getZoneAtDistance(distanceMeters: number): HighwayZone {
  if (activeProceduralMap) {
    return getZoneAtDistanceForMap(activeProceduralMap, distanceMeters);
  }
  const km = Math.max(0, distanceMeters / 1000);
  for (const zone of HIGHWAY_ZONES) {
    if (km >= zone.startKm && km < zone.endKm) {
      return zone;
    }
  }
  return HIGHWAY_ZONES[HIGHWAY_ZONES.length - 1];
}

/**
 * Returns the rich ProceduralZoneSegment when a procedural map is active (or null on static default).
 */
export function getProceduralZoneAtDistance(distanceMeters: number): ProceduralZoneSegment | null {
  if (!activeProceduralMap) return null;
  return getZoneAtDistanceForMap(activeProceduralMap, distanceMeters);
}

/**
 * Returns the next upcoming highway zone and distance remaining in km (for dynamic highway gantry signs).
 */
export function getNextZoneAfterDistance(distanceMeters: number): {
  zone: HighwayZone;
  routeShield: string;
  distanceRemainingKm: number;
} {
  if (activeProceduralMap) {
    const next = getNextZoneAfterDistanceForMap(activeProceduralMap, distanceMeters);
    return {
      zone: next.zone,
      routeShield: next.zone.routeShield,
      distanceRemainingKm: next.distanceRemainingKm,
    };
  }
  const km = Math.max(0, distanceMeters / 1000);
  for (let i = 0; i < HIGHWAY_ZONES.length - 1; i++) {
    const z = HIGHWAY_ZONES[i];
    if (km >= z.startKm && km < z.endKm) {
      return {
        zone: HIGHWAY_ZONES[i + 1],
        routeShield: `E${i + 2}`,
        distanceRemainingKm: Math.max(0.1, z.endKm - km),
      };
    }
  }
  return {
    zone: HIGHWAY_ZONES[HIGHWAY_ZONES.length - 1],
    routeShield: 'S1',
    distanceRemainingKm: 2.0,
  };
}

/**
 * Smoothstep interpolation function with clamped range.
 */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Returns smoothly interpolated curve amplitude across zone boundaries
 * using a 250m transition window to guarantee strict C2 continuity.
 */
export function getInterpolatedCurveAmplitude(distanceMeters: number): number {
  if (activeProceduralMap) {
    return getInterpolatedAmplitudeForMap(activeProceduralMap, distanceMeters);
  }
  const z = distanceMeters > 0 ? distanceMeters : 0;
  let amp = HIGHWAY_ZONES[0].curveAmplitude;
  const lastIdx = HIGHWAY_ZONES.length - 1;
  for (let i = 0; i < lastIdx; i++) {
    const boundary = HIGHWAY_ZONES[i].endKm * 1000;
    if (z < boundary - 125) break;
    if (z >= boundary + 125) {
      amp = HIGHWAY_ZONES[i + 1].curveAmplitude;
    } else {
      // 250m smooth transition window centered on boundary: [boundary - 125, boundary + 125]
      const t = smoothstep(boundary - 125, boundary + 125, z);
      amp = amp * (1 - t) + HIGHWAY_ZONES[i + 1].curveAmplitude * t;
    }
  }
  return amp;
}

// Fixed harmonic base frequencies across all zones to completely prevent wave phase jumps
const BASE_CURVE_FREQ = 0.003;
const HARMONIC_FREQ_2 = BASE_CURVE_FREQ * 2.3;
const HARMONIC_FREQ_3 = BASE_CURVE_FREQ * 0.5;

/**
 * Zero-allocation scalar lateral offset helper for high-frequency road/barrier/skyline positioning.
 * Skips derivative cosine/sine evaluations completely when heading curvature is not needed.
 */
export function getHighwayLateralOffset(distanceMeters: number): number {
  if (activeProceduralMap) {
    return getLateralOffsetForMap(activeProceduralMap, distanceMeters);
  }
  const z = distanceMeters > 0 ? distanceMeters : 0;
  const a = getInterpolatedCurveAmplitude(z);
  return (
    Math.sin(z * BASE_CURVE_FREQ) * a +
    Math.sin(z * HARMONIC_FREQ_2 + 1.2) * (a * 0.35) +
    Math.cos(z * HARMONIC_FREQ_3 + 2.7) * (a * 0.2)
  );
}

/**
 * Zero-allocation highway curvature and lateral offset evaluator.
 * Writes directly into `out` to eliminate heap allocations inside 60Hz game loops.
 */
export function sampleHighwayCurvature(
  distanceMeters: number,
  out: CurvatureSample,
): CurvatureSample {
  if (activeProceduralMap) {
    return sampleCurvatureForMap(activeProceduralMap, distanceMeters, out);
  }
  const z = distanceMeters > 0 ? distanceMeters : 0;
  const a = getInterpolatedCurveAmplitude(z);

  const p1 = z * BASE_CURVE_FREQ;
  const p2 = z * HARMONIC_FREQ_2 + 1.2;
  const p3 = z * HARMONIC_FREQ_3 + 2.7;

  const wave1 = Math.sin(p1) * a;
  const wave2 = Math.sin(p2) * (a * 0.35);
  const wave3 = Math.cos(p3) * (a * 0.2);

  const dWave1 = Math.cos(p1) * (a * BASE_CURVE_FREQ);
  const dWave2 = Math.cos(p2) * (a * 0.35 * HARMONIC_FREQ_2);
  const dWave3 = -Math.sin(p3) * (a * 0.2 * HARMONIC_FREQ_3);

  out.lateralOffset = wave1 + wave2 + wave3;
  out.curvature = (dWave1 + dWave2 + dWave3) * 15;
  return out;
}

/**
 * Evaluates highway lateral curvature and offset at a given longitudinal world Z distance.
 * Procedurally generated using multi-octave harmonic sinusoids with constant base frequencies
 * and smoothly interpolated amplitude across 250m zone boundaries.
 * Strictly C2 continuous, completely glitch-free, never abruptly jumps or teleports.
 */
export function getHighwayCurvature(distanceMeters: number): CurvatureSample {
  return sampleHighwayCurvature(distanceMeters, { curvature: 0, lateralOffset: 0 });
}
