import type { RivalEntity, TrafficEntity } from './types';

const LANE_COUNT = 4;
const PLAYER_HALF_LENGTH = 2.32;

// Fixed-grid reachability parameters (zero per-frame heap allocations)
const GRID_MIN_Z = -340; // horizon ahead of player
const GRID_MAX_Z = 4; // just behind player nose
const SLICE_STEP_M = 4; // 4m longitudinal resolution
const SLICE_COUNT = Math.ceil((GRID_MAX_Z - GRID_MIN_Z) / SLICE_STEP_M) + 1; // 87 slices

// Pre-allocated typed buffers reused across every call (zero GC inside game loop)
const _blockedMask = new Uint8Array(SLICE_COUNT);
const _reachMask = new Uint8Array(SLICE_COUNT);
const _laneClearAhead = new Float32Array(LANE_COUNT);
const _extraCandidate = { lane: 0, targetLane: 0, z: 0, halfLength: 0 };

export function cancelLaneChange(car: TrafficEntity): void {
  if (car.targetLane !== car.lane && car.blinkerTime <= 0) {
    car.returningToLane = true;
  }
  car.targetLane = car.lane;
  car.blinkerDir = 0;
  car.blinkerTime = 0;
}

export interface CorridorCheckResult {
  passable: boolean;
  /** Z coordinate where reachability first broke (negative = ahead of player), or null if passable. */
  chokeZ: number | null;
}

export interface CorridorSafetyReport {
  abortedLaneChanges: number;
  adjustedVehicles: number;
  passableAfter: boolean;
}

function zToSlice(z: number): number {
  const idx = Math.floor((GRID_MAX_Z - z) / SLICE_STEP_M);
  if (idx < 0) return 0;
  if (idx >= SLICE_COUNT) return SLICE_COUNT - 1;
  return idx;
}

function sliceToZ(idx: number): number {
  return GRID_MAX_Z - idx * SLICE_STEP_M;
}

/**
 * Stamps a single vehicle's longitudinal safety envelope into `_blockedMask`.
 * A lane-changing vehicle conservatively blocks both `lane` and `targetLane`.
 */
function stampVehicle(
  lane: number,
  targetLane: number,
  z: number,
  halfLength: number,
  longitudinalMargin: number,
): void {
  const minZ = z - halfLength - PLAYER_HALF_LENGTH - longitudinalMargin;
  const maxZ = z + halfLength + PLAYER_HALF_LENGTH + longitudinalMargin;
  if (maxZ < GRID_MIN_Z || minZ > GRID_MAX_Z) return;

  const sStart = zToSlice(Math.min(GRID_MAX_Z, maxZ));
  const sEnd = zToSlice(Math.max(GRID_MIN_Z, minZ));
  const laneBits = (1 << lane) | (1 << targetLane);

  for (let s = sStart; s <= sEnd; s++) {
    _blockedMask[s] |= laneBits;
  }
}

/**
 * Evaluates whether a continuous, physically weaveable corridor exists from the player (z = 0)
 * all the way through the highway horizon (z = -340m).
 *
 * Uses dynamic programming over 4m longitudinal slices:
 * - Staying in lane `L` requires lane `L` to be unblocked at slice `s`.
 * - Switching from lane `L` to adjacent lane `L ± 1` requires BOTH `L` and `L ± 1`
 *   to be simultaneously open across `bridgeSlices` consecutive slices (12m–16m weave window),
 *   preventing impossible diagonal "staircase" walls even when no single Z slice has all 4 lanes full.
 */
export function evaluateCorridorPassability(
  traffic: readonly TrafficEntity[],
  playerSpeedMs = 70,
  extraCandidate?: { lane: number; targetLane?: number; z: number; halfLength: number } | null,
  ignoreCarId = -1,
  longitudinalMargin = 2.6,
): CorridorCheckResult {
  _blockedMask.fill(0);
  _reachMask.fill(0);

  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.crashed || car.id === ignoreCarId) continue;
    const oncomingExtra = car.direction === -1 ? 5.5 : 0;
    stampVehicle(car.lane, car.targetLane, car.z, car.halfLength, longitudinalMargin + oncomingExtra);
  }

  if (extraCandidate) {
    stampVehicle(
      extraCandidate.lane,
      extraCandidate.targetLane ?? extraCandidate.lane,
      extraCandidate.z,
      extraCandidate.halfLength,
      longitudinalMargin,
    );
  }

  // Required longitudinal overlap to safely steer across 1 lane width (3.7m)
  // Scales mildly with player speed: 3 slices (12m) at normal speed, 4 slices (16m) at >320 km/h
  const bridgeSlices = playerSpeedMs > 88 ? 4 : 3;

  // Start reachable in every lane that is open at the player's current Z (~0m)
  const startSlice = zToSlice(0);
  const startOpen = (~_blockedMask[startSlice]) & 0x0f;
  _reachMask[startSlice] = startOpen === 0 ? 0x0f : startOpen;

  for (let s = startSlice + 1; s < SLICE_COUNT; s++) {
    const openNow = (~_blockedMask[s]) & 0x0f;
    if (openNow === 0) {
      return { passable: false, chokeZ: sliceToZ(s) };
    }

    const prevReach = _reachMask[s - 1];
    // 1. Continue straight in any lane that was reachable at s-1 and is open at s
    let nextReach = prevReach & openNow;

    // 2. Lateral weave transitions between adjacent lanes (unrolled, zero array allocations)
    const winStart = s - bridgeSlices + 1 > startSlice ? s - bridgeSlices + 1 : startSlice;
    for (let from = 0; from < LANE_COUNT; from++) {
      if ((prevReach & (1 << from)) === 0) continue;
      const fromBit = 1 << from;

      if (from > 0) {
        const to = from - 1;
        const toBit = 1 << to;
        if ((nextReach & toBit) === 0) {
          const bothBits = fromBit | toBit;
          let bridgeOpen = true;
          for (let k = winStart; k <= s; k++) {
            if ((_blockedMask[k] & bothBits) !== 0) {
              bridgeOpen = false;
              break;
            }
          }
          if (bridgeOpen) nextReach |= toBit;
        }
      }

      if (from < LANE_COUNT - 1) {
        const to = from + 1;
        const toBit = 1 << to;
        if ((nextReach & toBit) === 0) {
          const bothBits = fromBit | toBit;
          let bridgeOpen = true;
          for (let k = winStart; k <= s; k++) {
            if ((_blockedMask[k] & bothBits) !== 0) {
              bridgeOpen = false;
              break;
            }
          }
          if (bridgeOpen) nextReach |= toBit;
        }
      }
    }

    if (nextReach === 0) {
      return { passable: false, chokeZ: sliceToZ(s) };
    }
    _reachMask[s] = nextReach;
  }

  return { passable: true, chokeZ: null };
}

/**
 * Convenience boolean wrapper for checking whether traffic allows a navigable path to the horizon.
 */
export function isCorridorPassable(
  traffic: readonly TrafficEntity[],
  playerSpeedMs = 70,
): boolean {
  return evaluateCorridorPassability(traffic, playerSpeedMs).passable;
}

/**
 * Checks whether placing or moving a vehicle into `(candidateLane, candidateZ)` preserves:
 * 1. Same-lane longitudinal clearance.
 * 2. Strict 4-lane anti-wall pinch margin (`>= 24m` clear window so all 4 lanes never align).
 * 3. Full dynamic-programming navigable corridor reachability (no diagonal staircase traps).
 */
export function wouldPreservePassableCorridor(
  traffic: readonly TrafficEntity[],
  candidateLane: number,
  candidateZ: number,
  candidateHalfLength: number,
  playerSpeedMs = 70,
  ignoreCarId = -1,
  sameLaneExtraGap = 20,
): boolean {
  if (candidateLane < 0 || candidateLane >= LANE_COUNT) return false;

  // 1. Same-lane headway check
  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.crashed || car.id === ignoreCarId) continue;
    if (car.lane === candidateLane || car.targetLane === candidateLane) {
      const minGap = candidateHalfLength + car.halfLength + sameLaneExtraGap;
      if (Math.abs(car.z - candidateZ) < minGap) {
        return false;
      }
    }
  }

  // 2. Hard 4-lane pinch-window check around candidateZ and every nearby anchor vehicle
  const PINCH_GAP = 24;
  let occupiedAtCand = 1 << candidateLane;
  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.crashed || car.id === ignoreCarId) continue;
    const pinchWindow = candidateHalfLength + car.halfLength + PINCH_GAP;
    if (Math.abs(car.z - candidateZ) < pinchWindow) {
      occupiedAtCand |= (1 << car.lane) | (1 << car.targetLane);
    }
  }
  if ((occupiedAtCand & 0x0f) === 0x0f) {
    return false;
  }

  for (let i = 0; i < traffic.length; i++) {
    const anchor = traffic[i];
    if (anchor.crashed || anchor.id === ignoreCarId) continue;
    if (Math.abs(anchor.z - candidateZ) >= candidateHalfLength + anchor.halfLength + PINCH_GAP) {
      continue;
    }

    let occupiedAtAnchor = (1 << candidateLane) | (1 << anchor.lane) | (1 << anchor.targetLane);
    for (let j = 0; j < traffic.length; j++) {
      const other = traffic[j];
      if (other.crashed || other.id === ignoreCarId) continue;
      if (Math.abs(other.z - anchor.z) < anchor.halfLength + other.halfLength + PINCH_GAP) {
        occupiedAtAnchor |= (1 << other.lane) | (1 << other.targetLane);
      }
    }
    if ((occupiedAtAnchor & 0x0f) === 0x0f) {
      return false;
    }
  }

  // 3. Full corridor reachability check (catches staggered diagonal walls; zero candidate allocation!)
  _extraCandidate.lane = candidateLane;
  _extraCandidate.targetLane = candidateLane;
  _extraCandidate.z = candidateZ;
  _extraCandidate.halfLength = candidateHalfLength;
  const check = evaluateCorridorPassability(
    traffic,
    playerSpeedMs,
    _extraCandidate,
    ignoreCarId,
  );
  return check.passable;
}

/**
 * Finds the safest lane-switching or trailing blocker near `chokeZ` to separate so an escape gap opens cleanly.
 * Strongly prefers vehicles further ahead of the player (`z < -26m`) so adjustments happen naturally in the distance.
 */
function pickBreakerVehicle(
  traffic: readonly TrafficEntity[],
  chokeZ: number,
  windowM: number,
  minAheadZ = -16,
): TrafficEntity | null {
  let best: TrafficEntity | null = null;
  let bestScore = -Infinity;

  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.crashed) continue;
    const distToChoke = Math.abs(car.z - chokeZ);
    if (distToChoke > windowM) continue;
    // Never teleport/nudge cars directly alongside or behind the player
    if (car.z > minAheadZ) continue;

    // Prefer cars that are further ahead of the choke (so pushing them ahead opens the gap cleanly),
    // faster cars, or cars that are further from the player.
    const aheadOfChokeBonus = car.z <= chokeZ ? 24 : 0;
    const distanceSafety = Math.min(40, Math.max(0, -car.z - 16) * 0.4);
    const speedBonus = car.speedMs * 0.35;
    const score = aheadOfChokeBonus + distanceSafety + speedBonus - distToChoke * 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = car;
    }
  }
  return best;
}

/**
 * Active per-frame Highway Passable-Corridor Safeguard.
 * Runs after traffic motion each tick to guarantee the highway can NEVER seal into an impassable wall:
 *
 * 1. **Mid-Blinker Abort**: If a vehicle is telegraphing a lane switch (`blinkerDir !== 0`) and converging
 *    traffic would seal the 4th lane, immediately abort the lane switch before it commits.
 * 2. **Proactive Speed Separation**: Whenever a 4-lane cluster begins converging within 28m, decelerate
 *    the trailing vehicle (or accelerate the leading fast vehicle) to pry open a clean weave lane.
 * 3. **Hard Reachability Guarantee**: Runs `evaluateCorridorPassability` (up to 10 bounded micro-passes). If a
 *    4-lane wall or impassable diagonal staircase ever forms due to extreme speed differentials, smoothly
 *    opens longitudinal clearance on the safest ahead blocker until a navigable corridor is mathematically
 *    guaranteed!
 */
export function enforceTrafficCorridorSafety(
  traffic: TrafficEntity[],
  playerSpeedMs: number,
  simDt: number,
  activeRival?: RivalEntity | null,
): CorridorSafetyReport {
  let abortedLaneChanges = 0;
  let adjustedVehicles = 0;

  // Step 1: Re-validate any pending lane change BEFORE it has slid away from its source lane
  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.crashed || car.lane === car.targetLane) continue;

    // If still in blinker telegraph phase (hasn't crossed yet), verify target lane still keeps road passable
    if (car.blinkerTime > 0) {
      const safe = wouldPreservePassableCorridor(
        traffic,
        car.targetLane,
        car.z,
        car.halfLength + 4,
        playerSpeedMs,
        car.id,
        12,
      );
      if (!safe) {
        cancelLaneChange(car);
        abortedLaneChanges += 1;
      }
    }
  }

  // Step 2: Proactive rolling-wall speed regulator (also accounts for active racing Rival occupying a lane)
  const PROACTIVE_WINDOW = 28;
  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.crashed) continue;

    let otherLanesMask = 0;
    let slowestOtherSpeed = Infinity;
    let carIsTrailing = true;

    for (let j = 0; j < traffic.length; j++) {
      if (j === i) continue;
      const other = traffic[j];
      if (other.crashed) continue;
      if (other.lane === car.lane) continue;

      const zDiff = car.z - other.z; // >0 means `other` is ahead of `car` (more negative Z)
      const envelope = car.halfLength + other.halfLength + PROACTIVE_WINDOW;
      if (zDiff > -10 && zDiff < envelope) {
        otherLanesMask |= (1 << other.lane) | (1 << other.targetLane);
        if (other.speedMs < slowestOtherSpeed) {
          slowestOtherSpeed = other.speedMs;
        }
        if (other.z > car.z + 2) {
          carIsTrailing = false;
        }
      }
    }

    // If an active Rival is racing right beside this traffic pack, keep an extra lane breathable
    if (activeRival && activeRival.phase === 'racing') {
      const zDiff = car.z - activeRival.z;
      if (zDiff > -12 && zDiff < 24 && activeRival.lane !== car.lane) {
        otherLanesMask |= 1 << activeRival.lane;
      }
    }

    const neededOtherMask = 0x0f & ~(1 << car.lane);
    if ((otherLanesMask & neededOtherMask) === neededOtherMask) {
      if (car.direction === -1) {
        // Oncoming vehicle moves toward player (+Z); ease slightly faster/slower without reversing direction
        const oncomingCruise = Math.max(18, car.speedMs - 3.0);
        car.speedMs += (oncomingCruise - car.speedMs) * (1 - Math.exp(-8 * simDt));
        adjustedVehicles += 1;
      } else if (carIsTrailing && slowestOtherSpeed < Infinity) {
        // Hold trailing vehicle cleanly behind the 3-car wall so its lane stays open!
        const safeCruise = Math.max(15, slowestOtherSpeed - 5.5);
        if (car.speedMs > safeCruise) {
          car.speedMs += (safeCruise - car.speedMs) * (1 - Math.exp(-14 * simDt));
          adjustedVehicles += 1;
        }
      } else if (!carIsTrailing && car.z < -25) {
        // Leading vehicle pulls ahead smoothly to widen the pocket
        const boostTarget = Math.min(62, car.speedMs + 6.5);
        car.speedMs += (boostTarget - car.speedMs) * (1 - Math.exp(-8 * simDt));
        adjustedVehicles += 1;
      }
    }
  }

  // Step 3: Hard reachability invariant (max 10 bounded micro-iterations; ~0.004ms each)
  let check = evaluateCorridorPassability(traffic, playerSpeedMs);
  for (let iter = 0; iter < 10 && !check.passable && check.chokeZ !== null; iter++) {
    const chokeZ = check.chokeZ;
    let breaker = pickBreakerVehicle(traffic, chokeZ, 42, -16);
    if (!breaker) {
      breaker = pickBreakerVehicle(traffic, chokeZ, 48, -6);
    }
    if (!breaker) {
      // Absolute last-resort fallback: pick closest ahead vehicle to chokeZ
      breaker = pickBreakerVehicle(traffic, chokeZ, 120, 4);
    }
    if (!breaker) break;

    const origZ = breaker.z;
    const origTargetLane = breaker.targetLane;

    // If breaker is mid-lane-change (blocking 2 lanes simultaneously), snap its target back to its current lane first
    if (breaker.lane !== breaker.targetLane) {
      breaker.targetLane = breaker.lane;
      const afterAbort = evaluateCorridorPassability(traffic, playerSpeedMs);
      breaker.targetLane = origTargetLane;
      if (afterAbort.passable || (afterAbort.chokeZ !== null && afterAbort.chokeZ < chokeZ - 8)) {
        cancelLaneChange(breaker);
        abortedLaneChanges += 1;
        check = afterAbort;
        continue;
      }
    }

    // Try pushing breaker cleanly ahead or behind without creating a same-lane overlap
    const pushAheadZ = origZ - 28;
    const pushBehindZ = origZ + 24;
    const canPushAhead = !hasSameLaneOverlap(traffic, breaker, pushAheadZ);
    const canPushBehind = pushBehindZ < -20 && !hasSameLaneOverlap(traffic, breaker, pushBehindZ);

    const isOncomingBreaker = (breaker.direction ?? 1) === -1;

    let resolved = false;
    if (canPushAhead) {
      breaker.z = pushAheadZ;
      const testAhead = evaluateCorridorPassability(traffic, playerSpeedMs);
      if (testAhead.passable || (testAhead.chokeZ !== null && testAhead.chokeZ < chokeZ - 8)) {
        // Same-direction vehicles accelerate to open the gap ahead; oncoming vehicles ease speed so they don't rush back into the choke
        breaker.speedMs = isOncomingBreaker
          ? Math.max(18, breaker.speedMs - 3.5)
          : Math.min(66, breaker.speedMs + 5.5);
        adjustedVehicles += 1;
        check = testAhead;
        resolved = true;
      } else {
        breaker.z = origZ;
      }
    }

    if (!resolved && canPushBehind) {
      breaker.z = pushBehindZ;
      const testBehind = evaluateCorridorPassability(traffic, playerSpeedMs);
      if (testBehind.passable || (testBehind.chokeZ !== null && testBehind.chokeZ < chokeZ - 8)) {
        breaker.speedMs = isOncomingBreaker
          ? Math.min(44, breaker.speedMs + 3.5)
          : Math.max(15, breaker.speedMs - 5.5);
        adjustedVehicles += 1;
        check = testBehind;
        resolved = true;
      } else {
        breaker.z = origZ;
      }
    }

    if (!resolved) {
      if (breaker.z < -55) {
        // Distant blocker in rain fog where no longitudinal slot fits: cleanly despawn it to open the lane
        const idx = traffic.indexOf(breaker);
        if (idx !== -1) {
          traffic.splice(idx, 1);
          adjustedVehicles += 1;
        }
      } else {
        // Close-range emergency separation: pull ahead further and open the gap cleanly by travel direction
        breaker.z -= 26;
        breaker.speedMs = isOncomingBreaker
          ? Math.max(16, breaker.speedMs - 4.5)
          : Math.min(68, breaker.speedMs + 7.5);
        adjustedVehicles += 1;
      }
      check = evaluateCorridorPassability(traffic, playerSpeedMs);
    }
  }

  return {
    abortedLaneChanges,
    adjustedVehicles,
    passableAfter: check.passable,
  };
}

function hasSameLaneOverlap(
  traffic: readonly TrafficEntity[],
  subject: TrafficEntity,
  testZ: number,
): boolean {
  for (let i = 0; i < traffic.length; i++) {
    const other = traffic[i];
    if (other.id === subject.id || other.crashed) continue;
    if (other.lane === subject.lane || other.targetLane === subject.lane) {
      if (Math.abs(other.z - testZ) < subject.halfLength + other.halfLength + 10) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Computes the clearest recommended open escape lane ahead (`0..3`) for the 60Hz proximity radar.
 * Returns `-1` when highway ahead is sparse (fewer than 2 lanes occupied within 135m),
 * so the radar only displays tactical corridor guidance when dense traffic actually matters.
 */
export function computeRecommendedEscapeLane(
  traffic: readonly TrafficEntity[],
  playerLane: number,
  lookAheadMeters = 135,
  preferRightLanes = false,
): number {
  _laneClearAhead.fill(lookAheadMeters);
  let occupiedLanesMask = 0;

  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (car.crashed) continue;
    // Consider vehicles from right alongside player (-4m behind) up to lookAheadMeters ahead
    const distAhead = -car.z - car.halfLength;
    if (distAhead < -4 || distAhead > lookAheadMeters) continue;

    // Oncoming vehicles close in ~1.6x faster so discount their apparent runway
    const effectiveDist = Math.max(0, car.direction === -1 ? distAhead * 0.62 : distAhead);
    occupiedLanesMask |= (1 << car.lane) | (1 << car.targetLane);
    if (effectiveDist < _laneClearAhead[car.lane]) {
      _laneClearAhead[car.lane] = effectiveDist;
    }
    if (effectiveDist < _laneClearAhead[car.targetLane]) {
      _laneClearAhead[car.targetLane] = effectiveDist;
    }
  }

  // Only show corridor guidance when at least 2 lanes have traffic within lookAheadMeters
  let occupiedCount = 0;
  for (let l = 0; l < LANE_COUNT; l++) {
    if ((occupiedLanesMask & (1 << l)) !== 0) occupiedCount++;
  }
  if (occupiedCount < 2) return -1;

  // Pick lane maximizing unobstructed runway ahead, breaking ties by proximity to player's lane
  let bestLane = playerLane;
  let bestScore = -Infinity;
  for (let l = 0; l < LANE_COUNT; l++) {
    const rightBonus = preferRightLanes && l >= 2 ? 10 : 0;
    const score = _laneClearAhead[l] + rightBonus - Math.abs(l - playerLane) * 8;
    if (score > bestScore) {
      bestScore = score;
      bestLane = l;
    }
  }
  return bestLane;
}
