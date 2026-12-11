/**
 * Lightweight, zero-allocation highway vertical topography, planetary horizon curvature,
 * and far-horizon emergence optics.
 *
 * Designed to eliminate the "flat scrolling conveyor belt" feel at near-zero CPU/GPU cost:
 *  - Smooth C² rolling viaduct crests & dips relative to the player's tangent plane
 *    (guarantees y = 0 and dy/dz = 0 right under the player's wheels at z = 0!)
 *  - Subtle planetary horizon curvature drop (-k * d²) so distant landmarks, bridges,
 *    skyscrapers, and traffic emerge naturally over the curved horizon instead of popping
 *    onto a flat tabletop
 *  - Smooth far-horizon emergence ease-in near the clip boundary (zero object pop-in)
 *  - Analytical slope & pitch derivatives so cars, portals, and the camera glide smoothly
 *    over hills and valleys
 */

// Multi-octave harmonic frequencies (radians/meter) for natural expressway grades
const ELEV_FREQ_1 = 0.0058; // ~1080m primary rolling viaduct wave
const ELEV_AMP_1 = 4.6;
const ELEV_FREQ_2 = 0.0132; // ~475m secondary bridge crown / overpass undulation
const ELEV_AMP_2 = 1.75;
const ELEV_FREQ_3 = 0.0029; // ~2160m broad coastal rise/fall
const ELEV_AMP_3 = 3.2;

/**
 * Subtle planetary horizon drop coefficient (meters per meter²).
 * At 100m ahead: -0.68m
 * At 200m ahead: -2.72m
 * At 350m ahead: -8.33m
 */
export const HORIZON_CURVE_COEFF = 0.000078;

/** Screen Z where far-horizon emergence sink begins easing distant landmarks smoothly up. */
export const HORIZON_EMERGE_START_Z = -295;
/** Screen Z where distant props wrap/spawn (fully tucked below the curved horizon). */
export const HORIZON_EMERGE_END_Z = -396;

/**
 * Smooth C² continuous world highway elevation (meters) at a given longitudinal distance.
 */
export function getHighwayElevation(worldDistMeters: number): number {
  const s = worldDistMeters;
  return (
    Math.sin(s * ELEV_FREQ_1 + 0.4) * ELEV_AMP_1 +
    Math.sin(s * ELEV_FREQ_2 + 2.1) * ELEV_AMP_2 +
    Math.cos(s * ELEV_FREQ_3 + 0.8) * ELEV_AMP_3
  );
}

/**
 * Exact analytical derivative d(elevation) / d(worldDistMeters) — highway grade tangent.
 * Positive = climbing uphill ahead, negative = descending downhill ahead.
 */
export function getHighwayElevationSlope(worldDistMeters: number): number {
  const s = worldDistMeters;
  return (
    Math.cos(s * ELEV_FREQ_1 + 0.4) * (ELEV_AMP_1 * ELEV_FREQ_1) +
    Math.cos(s * ELEV_FREQ_2 + 2.1) * (ELEV_AMP_2 * ELEV_FREQ_2) -
    Math.sin(s * ELEV_FREQ_3 + 0.8) * (ELEV_AMP_3 * ELEV_FREQ_3)
  );
}

/**
 * Fast tangent-aligned vertical Y offset (meters) at screen-space Z for the current player distance.
 * Pass precomputed `baseElev` and `baseSlope` at `currentDistanceMeters` to avoid redundant trig per frame.
 *
 * Guarantees:
 *  - At screenZ = 0 (player's tires): exact y = 0 and dy/dz = 0 (zero floating, zero collision impact)
 *  - Ahead (screenZ < 0): smooth rolling crests/dips + subtle planetary horizon curvature drop
 */
export function sampleHighwayRelativeElevation(
  screenZ: number,
  currentDistanceMeters: number,
  baseElev: number,
  baseSlope: number,
): number {
  const aheadDist = -screenZ; // > 0 ahead of player, < 0 behind player
  const worldDist = currentDistanceMeters + aheadDist;

  // Tangent-plane relative vertical undulation (vanishes with zero slope at aheadDist = 0)
  const rawGradeY = getHighwayElevation(worldDist) - baseElev - baseSlope * aheadDist;
  // Softly taper extreme long-range tangent leverage beyond 150m so far horizon stays framed gracefully
  const tangentDamp = 1 / (1 + aheadDist * aheadDist * 0.000024);
  const gradeY = rawGradeY * tangentDamp;

  // Subtle planetary curvature drop over distance (curves road gently down over the horizon)
  const horizonDrop = -HORIZON_CURVE_COEFF * aheadDist * aheadDist;

  return gradeY + horizonDrop;
}

/**
 * Convenience wrapper that computes baseElev/baseSlope on demand (for low-frequency callers).
 */
export function getHighwayRelativeElevation(
  screenZ: number,
  currentDistanceMeters: number,
): number {
  const baseElev = getHighwayElevation(currentDistanceMeters);
  const baseSlope = getHighwayElevationSlope(currentDistanceMeters);
  return sampleHighwayRelativeElevation(screenZ, currentDistanceMeters, baseElev, baseSlope);
}

/**
 * Computes exact local visual pitch angle (radians, Three.js rotation.x) for a vehicle
 * or structure sitting at `screenZ`, so cars tilt naturally over crests and into dips.
 * Positive rotation.x tilts nose UP (climbing); negative tilts nose DOWN (cresting over horizon).
 */
export function computeHighwayRelativePitch(
  screenZ: number,
  currentDistanceMeters: number,
  baseElev: number,
  baseSlope: number,
): number {
  const eps = 2.0;
  const yFront = sampleHighwayRelativeElevation(screenZ - eps, currentDistanceMeters, baseElev, baseSlope);
  const yBack = sampleHighwayRelativeElevation(screenZ + eps, currentDistanceMeters, baseElev, baseSlope);
  // Rise over run along -Z (forward direction)
  const rise = yFront - yBack;
  const pitch = Math.atan2(rise, eps * 2);
  return Math.max(-0.22, Math.min(0.22, pitch));
}

/**
 * Smooth far-horizon emergence offset (<= 0 meters) for large distant scenery (towers,
 * cranes, billboards, silos, ships) so newly wrapped objects rise smoothly from below
 * the curved horizon mist instead of abruptly popping into view at the far clip plane.
 */
export function computeHorizonEmergenceSink(screenZ: number, maxSinkMeters = 28): number {
  if (screenZ >= HORIZON_EMERGE_START_Z) return 0;
  const t = Math.max(
    0,
    Math.min(1, (HORIZON_EMERGE_START_Z - screenZ) / (HORIZON_EMERGE_START_Z - HORIZON_EMERGE_END_Z)),
  );
  // Smooth cubic ease-in (zero derivative at entry into full height)
  return -t * t * (3 - 2 * t) * maxSinkMeters;
}

export interface HorizonBackdropParallax {
  yOffset: number; // Vertical shift of distant horizon skyline silhouette as car climbs/descends
  yawRad: number;  // Subtle horizontal parallax yaw coupled to road heading/curvature
}

/**
 * Computes subtle, natural distant-horizon parallax (skyline dips slightly as you climb a crest
 * and sweeps upward as you top the hill; gently pans with highway sweeping curves).
 */
export function computeHorizonBackdropParallax(
  currentDistanceMeters: number,
  baseSlope: number,
  roadCurvature: number,
): HorizonBackdropParallax {
  const yOffset = Math.max(-9, Math.min(9, -baseSlope * 150));
  // Slow bounded heading drift + gentle live curve anticipation
  const gentleDrift = Math.sin(currentDistanceMeters * 0.00055) * 0.14;
  const curveShift = Math.max(-0.12, Math.min(0.12, roadCurvature * 0.032));
  return {
    yOffset,
    yawRad: gentleDrift + curveShift,
  };
}
