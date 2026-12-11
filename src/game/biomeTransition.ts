import {
  getProceduralZoneAtDistance,
  getZoneAtDistance,
  type HighwayBiome,
  type HighwayZone,
} from './generator';
import {
  createBiomeStyle,
  createSeededRng,
  type GroundMode,
  type ProceduralBiomeStyle,
} from './proceduralMap';

export const FALLBACK_BIOME_STYLES: Record<HighwayBiome, ProceduralBiomeStyle> = {
  metropolis: createBiomeStyle('metropolis', createSeededRng(101)),
  bridge: createBiomeStyle('bridge', createSeededRng(202)),
  tunnel: createBiomeStyle('tunnel', createSeededRng(303)),
  industrial: createBiomeStyle('industrial', createSeededRng(404)),
  skyline: createBiomeStyle('skyline', createSeededRng(505)),
};

export interface ResolvedZoneSlice {
  zone: HighwayZone;
  biome: HighwayBiome;
  style: ProceduralBiomeStyle;
  startMeters: number;
  endMeters: number;
}

export interface VisibleTunnelSpan {
  visible: boolean;
  /** World distance where the physical tunnel bore begins (extended negative if startKm === 0). */
  effectiveStartMeters: number;
  /** Raw zone start in meters (where the entry portal headwall stands when hasEntryPortal is true). */
  rawStartMeters: number;
  /** World distance where the physical tunnel bore ends (where the exit portal headwall stands). */
  endMeters: number;
  /** False when the run starts inside a tunnel at 0m so no headwall spawns on top of the camera. */
  hasEntryPortal: boolean;
  /** Screen-space Z of the tunnel entry mouth (negative = ahead, positive = behind player). */
  portalEntryZ: number;
  /** Screen-space Z of the tunnel exit mouth (negative = ahead, positive = behind player). */
  portalExitZ: number;
  /** Clamped visible screen-space Z range of the tunnel shell within [zFar, zNear]. */
  visMinZ: number;
  visMaxZ: number;
  /** True only when the camera is well inside the tunnel AND the exit mouth is still beyond view. */
  deepInside: boolean;
  /** Smooth 0..1 enclosure factor at the player's car (z = 0) across portal entry/exit ramps. */
  presenceAtPlayer: number;
  style: ProceduralBiomeStyle | null;
}

export interface VisibleSpecialBiomeSpan {
  visible: boolean;
  startMeters: number;
  endMeters: number;
  style: ProceduralBiomeStyle | null;
}

export interface VisibleGroundTransition {
  hasSplit: boolean;
  nearMode: GroundMode;
  farMode: GroundMode;
  /** Screen-space Z where the ground plane switches from nearMode to farMode. */
  splitZ: number;
  /** True when transitioning between land (city/industrial) and water/abyss so a seawall/abutment renders. */
  needsCoastBulkhead: boolean;
}

export interface VisibleBiomeWindow {
  currentDistanceMeters: number;
  zNear: number;
  zFar: number;
  /** True when two distinct consecutive zones are visible simultaneously in [zFar, zNear]. */
  hasSplit: boolean;
  /** Exact world distance (meters) of the zone border when hasSplit is true (else Infinity). */
  boundaryMeters: number;
  /** Exact screen-space Z coordinate of the zone border (currentDistanceMeters - boundaryMeters). */
  boundaryZ: number;
  /** Smooth 0..1 blend factor from nearStyle -> farStyle centered across the border. */
  transitionBlend: number;
  near: ResolvedZoneSlice;
  far: ResolvedZoneSlice;
  player: ResolvedZoneSlice;
  tunnel: VisibleTunnelSpan;
  bridge: VisibleSpecialBiomeSpan;
  skyline: VisibleSpecialBiomeSpan;
  ground: VisibleGroundTransition;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function resolveZoneSlice(distanceMeters: number, target: ResolvedZoneSlice): void {
  const clamped = distanceMeters > 0 ? distanceMeters : 0;
  const procZone = getProceduralZoneAtDistance(clamped);
  const zone = procZone ?? getZoneAtDistance(clamped);
  target.zone = zone;
  target.biome = zone.biome;
  target.style = procZone ? procZone.style : FALLBACK_BIOME_STYLES[zone.biome];
  target.startMeters = zone.startKm * 1000;
  target.endMeters = zone.endKm * 1000;
}

function createEmptySlice(): ResolvedZoneSlice {
  const z = getZoneAtDistance(0);
  return {
    zone: z,
    biome: z.biome,
    style: FALLBACK_BIOME_STYLES[z.biome],
    startMeters: 0,
    endMeters: z.endKm * 1000,
  };
}

/**
 * Allocates a reusable VisibleBiomeWindow scratch container so per-frame spatial biome
 * queries incur zero heap allocations inside the 60Hz render loop.
 */
export function createVisibleBiomeWindow(): VisibleBiomeWindow {
  return {
    currentDistanceMeters: 0,
    zNear: 44,
    zFar: -396,
    hasSplit: false,
    boundaryMeters: Infinity,
    boundaryZ: -Infinity,
    transitionBlend: 0,
    near: createEmptySlice(),
    far: createEmptySlice(),
    player: createEmptySlice(),
    tunnel: {
      visible: false,
      effectiveStartMeters: 0,
      rawStartMeters: 0,
      endMeters: 0,
      hasEntryPortal: false,
      portalEntryZ: -1e6,
      portalExitZ: -1e6,
      visMinZ: -1e6,
      visMaxZ: -1e6,
      deepInside: false,
      presenceAtPlayer: 0,
      style: null,
    },
    bridge: { visible: false, startMeters: 0, endMeters: 0, style: null },
    skyline: { visible: false, startMeters: 0, endMeters: 0, style: null },
    ground: {
      hasSplit: false,
      nearMode: 'city',
      farMode: 'city',
      splitZ: -1e6,
      needsCoastBulkhead: false,
    },
  };
}

function isElevatedOpenGround(mode: GroundMode): boolean {
  return mode === 'ocean' || mode === 'abyss';
}

/**
 * Resolves the exact spatial biome layout visible along the highway window [zFar, zNear]
 * around `currentDistanceMeters`. Because every highway zone spans >= 1,250m while the
 * visible road window is ~440m, at most two consecutive zones can ever coexist on screen.
 */
export function resolveVisibleBiomeWindow(
  currentDistanceMeters: number,
  out: VisibleBiomeWindow,
  zNear = 44,
  zFar = -396,
): VisibleBiomeWindow {
  out.currentDistanceMeters = currentDistanceMeters;
  out.zNear = zNear;
  out.zFar = zFar;

  const nearWorldDist = Math.max(0, currentDistanceMeters - zNear);
  const farWorldDist = Math.max(0, currentDistanceMeters - zFar);

  resolveZoneSlice(nearWorldDist, out.near);
  resolveZoneSlice(farWorldDist, out.far);

  const hasSplit =
    out.near.startMeters !== out.far.startMeters || out.near.endMeters !== out.far.endMeters;
  out.hasSplit = hasSplit;

  if (hasSplit) {
    const boundaryMeters = out.near.endMeters;
    out.boundaryMeters = boundaryMeters;
    out.boundaryZ = currentDistanceMeters - boundaryMeters;
    // Smooth 180m atmosphere/palette blend centered slightly ahead of the physical border
    out.transitionBlend = smoothstep(
      boundaryMeters - 110,
      boundaryMeters + 70,
      currentDistanceMeters,
    );
    const active = currentDistanceMeters < boundaryMeters ? out.near : out.far;
    out.player.zone = active.zone;
    out.player.biome = active.biome;
    out.player.style = active.style;
    out.player.startMeters = active.startMeters;
    out.player.endMeters = active.endMeters;
  } else {
    out.boundaryMeters = Infinity;
    out.boundaryZ = -Infinity;
    out.transitionBlend = 0;
    out.player.zone = out.near.zone;
    out.player.biome = out.near.biome;
    out.player.style = out.near.style;
    out.player.startMeters = out.near.startMeters;
    out.player.endMeters = out.near.endMeters;
  }

  // 1. Resolve visible tunnel span & portal Z coordinates
  const t = out.tunnel;
  const tunnelSlice =
    out.near.biome === 'tunnel' ? out.near : out.far.biome === 'tunnel' ? out.far : null;

  if (tunnelSlice) {
    const rawStart = tunnelSlice.startMeters;
    const endM = tunnelSlice.endMeters;
    const hasEntryPortal = rawStart > 1;
    const effectiveStart = hasEntryPortal ? rawStart : -160;
    const portalEntryZ = currentDistanceMeters - effectiveStart;
    const portalExitZ = currentDistanceMeters - endM;
    const visMinZ = Math.max(zFar, portalExitZ);
    const visMaxZ = Math.min(zNear, portalEntryZ);
    const visible = visMaxZ > visMinZ + 0.5;

    t.visible = visible;
    t.rawStartMeters = rawStart;
    t.effectiveStartMeters = effectiveStart;
    t.endMeters = endM;
    t.hasEntryPortal = hasEntryPortal;
    t.portalEntryZ = portalEntryZ;
    t.portalExitZ = portalExitZ;
    t.visMinZ = visMinZ;
    t.visMaxZ = visMaxZ;
    t.style = tunnelSlice.style;

    // Smooth 16m enclosure ramp across tunnel entry and exit portals at z = 0
    const enterRamp = hasEntryPortal
      ? smoothstep(rawStart - 6, rawStart + 10, currentDistanceMeters)
      : 1;
    const exitRamp = 1 - smoothstep(endM - 10, endM + 6, currentDistanceMeters);
    t.presenceAtPlayer = visible ? clamp01(Math.min(enterRamp, exitRamp)) : 0;

    // Only hide sky dome / horizon when deeply enclosed AND exit mouth is still beyond view
    t.deepInside = visible && portalEntryZ > 18 && portalExitZ < zFar + 8;
  } else {
    t.visible = false;
    t.effectiveStartMeters = 0;
    t.rawStartMeters = 0;
    t.endMeters = 0;
    t.hasEntryPortal = false;
    t.portalEntryZ = -1e6;
    t.portalExitZ = -1e6;
    t.visMinZ = -1e6;
    t.visMaxZ = -1e6;
    t.deepInside = false;
    t.presenceAtPlayer = 0;
    t.style = null;
  }

  // 2. Resolve visible suspension bridge zone span
  const bridgeSlice =
    out.near.biome === 'bridge' ? out.near : out.far.biome === 'bridge' ? out.far : null;
  if (bridgeSlice && bridgeSlice.style.suspensionSpansEnabled) {
    out.bridge.visible = true;
    out.bridge.startMeters = bridgeSlice.startMeters;
    out.bridge.endMeters = bridgeSlice.endMeters;
    out.bridge.style = bridgeSlice.style;
  } else {
    out.bridge.visible = false;
    out.bridge.startMeters = 0;
    out.bridge.endMeters = 0;
    out.bridge.style = null;
  }

  // 3. Resolve visible orbital skyway zone span
  const skySlice =
    out.near.biome === 'skyline' ? out.near : out.far.biome === 'skyline' ? out.far : null;
  if (skySlice && skySlice.style.skyArchesEnabled) {
    out.skyline.visible = true;
    out.skyline.startMeters = skySlice.startMeters;
    out.skyline.endMeters = skySlice.endMeters;
    out.skyline.style = skySlice.style;
  } else {
    out.skyline.visible = false;
    out.skyline.startMeters = 0;
    out.skyline.endMeters = 0;
    out.skyline.style = null;
  }

  // 4. Resolve seamless ground deck split (city streets <-> bay ocean <-> industrial <-> skyline abyss)
  const g = out.ground;
  g.nearMode = out.near.style.groundMode;
  g.farMode = out.far.style.groundMode;
  if (hasSplit && g.nearMode !== g.farMode && out.boundaryZ > zFar + 1 && out.boundaryZ < zNear - 1) {
    g.hasSplit = true;
    g.splitZ = out.boundaryZ;
    // Place concrete seawall / viaduct abutment whenever crossing between land and ocean/abyss
    // (skip when either side is an enclosed tunnel, since the tunnel portal headwall covers the seam)
    const involvesTunnel = out.near.biome === 'tunnel' || out.far.biome === 'tunnel';
    g.needsCoastBulkhead =
      !involvesTunnel && isElevatedOpenGround(g.nearMode) !== isElevatedOpenGround(g.farMode);
  } else {
    g.hasSplit = false;
    g.splitZ = -1e6;
    g.needsCoastBulkhead = false;
  }

  return out;
}

/**
 * Returns the exact ResolvedZoneSlice at `worldDist` within an already-resolved VisibleBiomeWindow
 * in O(1) time (single comparison, zero allocations).
 */
export function getSliceAtWorldDistance(
  win: VisibleBiomeWindow,
  worldDist: number,
): ResolvedZoneSlice {
  if (!win.hasSplit) return win.near;
  return worldDist < win.boundaryMeters ? win.near : win.far;
}

/**
 * Returns true if `worldDist` sits within `marginMeters` of a visible tunnel portal mouth
 * so outdoor streetlamps, gantries, overpasses, trees, and buildings never clip into portal concrete.
 */
export function isWithinTunnelPortalClearance(
  tunnel: VisibleTunnelSpan,
  worldDist: number,
  marginMeters: number,
): boolean {
  if (!tunnel.visible) return false;
  if (tunnel.hasEntryPortal && Math.abs(worldDist - tunnel.rawStartMeters) < marginMeters) {
    return true;
  }
  if (Math.abs(worldDist - tunnel.endMeters) < marginMeters) {
    return true;
  }
  return false;
}

/**
 * Populates `outZs` with the exact screen-space Z positions of world-locked repeating structures
 * (bridge suspension pylons, orbital skyway arches, tunnel ribs/lights) strictly bounded inside
 * `[zoneStartMeters + startInset, zoneEndMeters - endInset]` and visible within `[zMin, zMax]`.
 * Returns the number of active instances written (<= outZs.length).
 */
export function fillWorldLockedSpanZs(
  zoneStartMeters: number,
  zoneEndMeters: number,
  startInset: number,
  endInset: number,
  spacing: number,
  currentDistanceMeters: number,
  zMin: number,
  zMax: number,
  outZs: Float32Array,
): number {
  const firstAllowed = zoneStartMeters + startInset;
  const lastAllowed = zoneEndMeters - endInset;
  if (lastAllowed < firstAllowed || spacing <= 0) return 0;

  const minVisibleDist = Math.max(firstAllowed, currentDistanceMeters - zMax);
  const maxVisibleDist = Math.min(lastAllowed, currentDistanceMeters - zMin);
  if (maxVisibleDist < minVisibleDist) return 0;

  const firstIdx = Math.max(0, Math.ceil((minVisibleDist - firstAllowed) / spacing));
  const maxSlots = outZs.length;
  let count = 0;

  for (let k = firstIdx; count < maxSlots; k++) {
    const worldDist = firstAllowed + k * spacing;
    if (worldDist > maxVisibleDist) break;
    outZs[count++] = currentDistanceMeters - worldDist;
  }
  return count;
}

// A prop belongs to one surface in its entirety, including its rotated footprint.
export function fitsZone(slice: ResolvedZoneSlice, meters: number, radius: number): boolean {
  return (slice.startMeters === 0 || meters - radius >= slice.startMeters) &&
    meters + radius <= slice.endMeters;
}

export function coastSide(style: ProceduralBiomeStyle): number {
  return style.sideAsymmetry > 0 ? 1 : -1;
}

export const QUAY_Y = -3.2;
