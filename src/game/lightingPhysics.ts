import type { QualityPreset, TimeOfDay } from './types';
import type { LampColorMode } from './proceduralMap';

/** Dielectric normal-incidence Fresnel reflectance for standing water (IOR = 1.333). */
export const WATER_F0 = 0.02037;

/** Dielectric normal-incidence Fresnel reflectance for damp/wet bitumen asphalt (IOR ≈ 1.50). */
export const ASPHALT_F0 = 0.04;

/** Normalized solar direction in Golden Sunset mode (low warm horizon key with sculpted side angle). */
export const SUNSET_SUN_DIR = Object.freeze({
  x: 0.265,
  y: 0.325,
  z: -0.908,
});

/** Normalized key light direction in Midnight Storm mode (elevated moon + skyline bounce). */
export const MIDNIGHT_KEY_DIR = Object.freeze({
  x: 0.422,
  y: 0.796,
  z: 0.434,
});

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface AtmosphericLightingInput {
  timeOfDay: TimeOfDay;
  tunnelPresence: number; // 0 = open sky, 1 = deep inside tunnel
  lightningIntensity: number; // 0..1 thunderstorm flash
  overdriveIntensity: number; // 0..1 apex overdrive
  quality: QualityPreset;
}

export interface AtmosphericLightingState {
  wetness: number; // 0 (dry sunset) .. 1 (open rainy midnight)
  exteriorVisibility: number; // 0.08 (deep tunnel) .. 1 (open sky)
  effectiveLightning: number; // occluded lightning irradiance
  keyDirection: Vec3Like;
  keyColorHex: number;
  keyIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  rimColorHex: number;
  rimIntensity: number;
  envMapIntensityScale: number;
  roadEnvIntensity: number;
  volumetricScatter: number;
  targetExposure: number;
  fogDensity: number;
}

export interface VehicleLightingInput {
  pitch: number; // suspension pitch radians (negative = nose dive under braking, positive = nose lift)
  roll: number; // chassis roll radians
  braking: boolean;
  nitrousActive: boolean;
  slingshotActive: boolean;
  backfireActive: boolean;
  nitrousLevel: number; // 0..100
  overdriveIntensity: number; // 0..1
  underglowHex: number; // 0 when no underglow equipped
  wetness: number; // 0..1
  tunnelPresence: number; // 0..1
  timeOfDay: TimeOfDay;
  volumetricScatter: number; // 0..1
}

export interface VehicleLightingState {
  headlightIntensity: number; // Physical SpotLight intensity (decay = 2)
  headlightDistance: number;
  headlightTargetX: number; // Local target offset X relative to vehicle
  headlightTargetY: number; // Local target height Y (responds to suspension pitch)
  headlightTargetZ: number; // Forward projection distance (-Z)
  headlightConeOpacity: number;
  headlightGroundOpacity: number;
  rearLightColorHex: number; // Physical PointLight color (decay = 2)
  rearLightIntensity: number; // Physical PointLight intensity
  rearLightDistance: number;
  tailGroundOpacity: number;
  nitrousGroundColorHex: number;
  nitrousGroundOpacity: number;
  underglowGroundOpacity: number;
}

export interface OverheadLampInput {
  normZ: number; // 0..1 across active leapfrog span
  inTunnel: boolean;
  tunnelLightHex: number;
  lampColorMode: LampColorMode;
  lampIndex: number; // 0 or 1
  sunsetVal: number; // 0..1
}

export interface OverheadLampPhotometry {
  colorHex: number;
  intensity: number; // Calibrated for physical inverse-square decay = 2
  height: number;
  distance: number;
  fade: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Linearly blends two 24-bit sRGB hex colors in channel space.
 */
export function blendHexColor(hexA: number, hexB: number, t: number): number {
  const f = clamp01(t);
  const rA = (hexA >> 16) & 0xff;
  const gA = (hexA >> 8) & 0xff;
  const bA = hexA & 0xff;
  const rB = (hexB >> 16) & 0xff;
  const gB = (hexB >> 8) & 0xff;
  const bB = hexB & 0xff;
  const r = Math.round(rA + (rB - rA) * f);
  const g = Math.round(gA + (gB - gA) * f);
  const b = Math.round(bA + (bB - bA) * f);
  return (r << 16) | (g << 8) | b;
}

/**
 * Physically-based singularity-free inverse-square attenuation:
 *   E(d) = 1 / (d² + r₀²)
 * Used to model real photometric falloff from headlamps, brake bars, and overhead luminaires.
 */
export function computeInverseSquareAttenuation(distance: number, sourceRadius = 0.35): number {
  const d = Math.max(0, distance);
  const r0 = Math.max(0.05, sourceRadius);
  return 1 / (d * d + r0 * r0);
}

/**
 * Schlick's approximation to the Fresnel equations for dielectrics (water film / wet asphalt):
 *   F(θ) = F₀ + (1 - F₀)(1 - cosθ)⁵
 */
export function computeSchlickFresnel(cosTheta: number, f0 = WATER_F0): number {
  const c = clamp01(cosTheta);
  const oneMinus = 1 - c;
  const pow5 = oneMinus * oneMinus * oneMinus * oneMinus * oneMinus;
  return f0 + (1 - f0) * pow5;
}

/**
 * Beer-Lambert atmospheric light transmittance over path length d:
 *   T(d) = exp(-σ * d)
 */
export function computeBeerLambertTransmittance(distance: number, extinctionCoeff: number): number {
  return Math.exp(-Math.max(0, extinctionCoeff) * Math.max(0, distance));
}

/**
 * Physically asymmetric human-eye / cinema-camera luminance adaptation (auto-exposure).
 * - Iris closes quickly when transitioning from dark tunnel to bright daylight or lightning (bright-adaptation).
 * - Iris dilates more gradually when entering a dark tunnel (dark-adaptation).
 */
export function adaptExposure(currentExposure: number, targetExposure: number, dt: number): number {
  if (dt <= 0) return currentExposure;
  const closingIris = targetExposure < currentExposure;
  // Bright adaptation τ ≈ 0.22s (rate 4.5/s), dark adaptation τ ≈ 0.62s (rate 1.6/s)
  const rate = closingIris ? 4.5 : 1.6;
  const alpha = 1 - Math.exp(-rate * dt);
  return currentExposure + (targetExposure - currentExposure) * alpha;
}

/**
 * Resolves the complete physically-grounded atmospheric lighting rig for the current frame.
 * Handles:
 *  - Golden Sunset low-angle solar key alignment vs Midnight Storm nocturnal skyline key
 *  - Tunnel roof occlusion of exterior sun/sky/lightning irradiance
 *  - Thunderstorm sheet-lightning irradiance spikes + highlight protection
 *  - Wet-asphalt dielectric IBL reflection scaling & Mie volumetric scattering density
 *  - Auto-exposure target for tunnel eye adaptation
 */
export function computeAtmosphericLightingState(
  input: AtmosphericLightingInput,
): AtmosphericLightingState {
  const isSunset = input.timeOfDay === 'sunset';
  const tunnel = clamp01(input.tunnelPresence);
  const overdrive = clamp01(input.overdriveIntensity);
  const rawLightning = isSunset ? 0 : clamp01(input.lightningIntensity);

  // Exterior daylight / sky / lightning is physically blocked by tunnel concrete roof
  const exteriorVisibility = 1 - tunnel * 0.92;
  const effectiveLightning = rawLightning * exteriorVisibility;

  // Surface wetness: dry in Golden Sunset, damp tire-tracked in tunnels, wet mirror tarmac in rain
  const wetness = isSunset ? 0 : clamp01(1 - tunnel * 0.72);

  // Key light direction matches actual Sunset solar disc vs elevated Midnight skyline/moon light
  const keyDirection: Vec3Like = isSunset
    ? {
        x: SUNSET_SUN_DIR.x,
        y: SUNSET_SUN_DIR.y,
        z: SUNSET_SUN_DIR.z,
      }
    : {
        x: lerp(MIDNIGHT_KEY_DIR.x, 0.14, effectiveLightning * 0.6),
        y: lerp(MIDNIGHT_KEY_DIR.y, 0.96, effectiveLightning * 0.6),
        z: lerp(MIDNIGHT_KEY_DIR.z, 0.22, effectiveLightning * 0.6),
      };

  // Base outdoor key intensities calibrated for ACES Filmic HDR
  const qualityKeyScale = input.quality === 'smooth' ? 0.94 : 1.0;
  const baseOutdoorKey = (isSunset ? 1.48 : 1.52) * qualityKeyScale;
  const lightningKeySpike = effectiveLightning * 3.1;
  const keyIntensity = baseOutdoorKey * exteriorVisibility + lightningKeySpike;

  const baseKeyHex = isSunset ? 0xff9448 : 0xffe0b2;
  const keyColorHex =
    effectiveLightning > 0.01
      ? blendHexColor(baseKeyHex, 0xd8eeff, clamp01(effectiveLightning * 0.92))
      : baseKeyHex;

  // Hemisphere diffuse sky-ground fill: drops sharply inside tunnels so headlamps & strips dominate
  const baseHemi = isSunset ? 0.78 : 0.96;
  const tunnelResidualBounce = 0.34 * tunnel;
  const hemiIntensity =
    baseHemi * exteriorVisibility + tunnelResidualBounce + effectiveLightning * 1.45;

  const baseHemiSkyHex = isSunset ? 0xffa870 : 0x5c89cf;
  const hemiSkyHex =
    effectiveLightning > 0.01
      ? blendHexColor(baseHemiSkyHex, 0xbfe2ff, clamp01(effectiveLightning * 0.85))
      : blendHexColor(baseHemiSkyHex, 0x455a7a, tunnel * 0.65);

  const hemiGroundHex = isSunset
    ? blendHexColor(0x24101c, 0x17141c, tunnel)
    : blendHexColor(0x161922, 0x141822, tunnel);

  // Opposing silhouette rim light to carve clearcoat flanks
  const baseRim = (isSunset ? 0.58 : 0.78) * (input.quality === 'smooth' ? 0.82 : 1.0);
  const rimIntensity = baseRim * exteriorVisibility + effectiveLightning * 1.15;
  const rimColorHex = isSunset
    ? 0x7c9eff
    : blendHexColor(0x4cb8ff, 0xe0f2fe, clamp01(effectiveLightning * 0.8));

  // Environment IBL intensity scales down inside enclosed tunnels so bodywork reflects tunnel glow, not open sky
  const envMapIntensityScale =
    lerp(isSunset ? 0.76 : 1.0, 0.48, tunnel) + effectiveLightning * 0.28;

  // Wet tarmac dielectric clearcoat reflection strength
  const baseRoadEnv = isSunset ? 0.68 : 2.45;
  const roadEnvIntensity =
    lerp(baseRoadEnv, 0.92, tunnel) + overdrive * 0.38 + effectiveLightning * 1.35;

  // Volumetric Mie aerosol scattering (strong in rainstorm, crisp in dusty tunnels, subtle in dry sunset)
  const outdoorScatter = isSunset ? 0.22 : 1.0;
  const volumetricScatter = lerp(outdoorScatter, 0.72, tunnel);

  // Target eye-adaptation exposure:
  //  - Slight iris dilation inside dark tunnels (+0.32) for readable road & glowing tiles
  //  - Slight iris constriction during lightning flashes (-0.14) to prevent blown-out clipping
  const outdoorExposure = isSunset ? 1.06 : 1.22;
  const tunnelExposure = 1.56;
  const targetExposure = Math.max(
    0.96,
    lerp(outdoorExposure, tunnelExposure, tunnel) - effectiveLightning * 0.14 + overdrive * 0.04,
  );

  // Physical atmospheric fog density
  const baseFog =
    input.quality === 'ultra' ? 0.0078 : input.quality === 'high' ? 0.0086 : 0.0094;
  const fogDensity = isSunset
    ? lerp(baseFog * 0.92, baseFog * 1.15, tunnel)
    : lerp(baseFog, baseFog * 1.18, tunnel);

  return {
    wetness,
    exteriorVisibility,
    effectiveLightning,
    keyDirection,
    keyColorHex,
    keyIntensity,
    hemiSkyHex,
    hemiGroundHex,
    hemiIntensity,
    rimColorHex,
    rimIntensity,
    envMapIntensityScale,
    roadEnvIntensity,
    volumetricScatter,
    targetExposure,
    fogDensity,
  };
}

/**
 * Computes physically-grounded real-time car optics:
 *  - Projector LED SpotLight (`decay = 2`) with suspension pitch/roll beam aim coupling
 *  - Dynamic rear brake / nitrous / slingshot / backfire / underglow PointLight (`decay = 2`)
 *  - Mie-scattering volumetric headlight cones & wetness-modulated tarmac reflection sheen
 */
export function computePlayerVehicleLighting(input: VehicleLightingInput): VehicleLightingState {
  const isSunset = input.timeOfDay === 'sunset';
  const tunnel = clamp01(input.tunnelPresence);
  const wetness = clamp01(input.wetness);
  const scatter = clamp01(input.volumetricScatter);
  const overdrive = clamp01(input.overdriveIntensity);

  // Projector LED headlights: dramatic throw in Midnight & Tunnels, crisp DRL presence in Golden Sunset
  const baseHeadlight = isSunset ? lerp(64, 158, tunnel) : lerp(148, 178, tunnel);
  const headlightIntensity = baseHeadlight + (input.nitrousActive ? 22 : 0) + overdrive * 14;
  const headlightDistance = isSunset ? lerp(48, 76, tunnel) : 76;

  // Suspension pitch/roll beam aiming:
  // Nose dive (pitch < 0 under braking) dips headlamp aim lower onto tarmac;
  // Nose lift (pitch > 0 on launch/nitrous) lifts beam slightly further down highway.
  const headlightTargetZ = -26;
  const headlightTargetY = Math.max(-1.6, Math.min(2.4, 0.12 + input.pitch * 26));
  const headlightTargetX = Math.max(-2.5, Math.min(2.5, -input.roll * 10));

  // Volumetric Tyndall/Mie cone opacity scales cleanly with atmospheric aerosol scatter
  const headlightConeOpacity = (0.045 + scatter * 0.088) * (1 + (input.nitrousActive ? 0.18 : 0));

  // Subtle wet-tarmac specular reflection wash (kept restrained so real SpotLight + road PBR lead)
  const headlightGroundOpacity =
    (0.06 + wetness * 0.14 + tunnel * 0.07) * (1 + (input.nitrousActive ? 0.16 : 0));

  // Exhaust plasma flame color calculation
  let flameHex = 0x26b8ff;
  if (input.backfireActive && !input.nitrousActive && !input.slingshotActive) {
    flameHex = 0xff7020;
  } else if (input.slingshotActive && !input.nitrousActive) {
    flameHex = 0x10b981;
  } else if (input.nitrousActive) {
    const level = clamp01(input.nitrousLevel / 100);
    flameHex =
      level > 0.6
        ? blendHexColor(0x2cc8ff, 0xe8faff, (level - 0.6) / 0.4)
        : blendHexColor(0xff2a11, 0xff8c1a, level / 0.6);
  }

  // Real physical rear/chassis bounce PointLight (decay = 2, mounted at rear diffuser y ≈ 0.55)
  const hasFlame = input.nitrousActive || input.slingshotActive || input.backfireActive;
  const hasUnderglow = input.underglowHex !== 0;
  const darkBoost = isSunset ? lerp(0.55, 1.05, tunnel) : 1.0 + tunnel * 0.22;

  let rearLightColorHex = 0xe11d2e; // Deep OLED crimson tail default
  let rearLightIntensity = (5.2 + overdrive * 2.4) * darkBoost;

  if (hasUnderglow && !input.braking && !hasFlame) {
    // Blend equipped underglow color with rear taillight bounce
    rearLightColorHex = blendHexColor(0xe11d2e, input.underglowHex, 0.68);
    rearLightIntensity = (9.5 + overdrive * 2.5) * darkBoost;
  }

  if (input.braking) {
    // High-output red brake bar surge illuminates trailing tarmac & guardrails
    rearLightColorHex = 0xff1626;
    rearLightIntensity = 24.0 * darkBoost;
  }

  if (hasFlame) {
    // Intense plasma exhaust light casts cyan/emerald/amber onto wet tarmac & nearby cars
    const flameStrength = input.backfireActive && !input.nitrousActive ? 17.5 : 23.0;
    rearLightColorHex = input.braking
      ? blendHexColor(flameHex, 0xff1626, 0.42)
      : flameHex;
    rearLightIntensity = Math.max(rearLightIntensity, flameStrength * darkBoost);
  }

  // Wet-road additive reflection accents scaled physically by road wetness
  const wetScale = 0.48 + wetness * 0.52 + tunnel * 0.16;
  const tailGroundOpacity = (input.braking ? 0.44 : 0.18 + overdrive * 0.08) * wetScale;
  const nitrousGroundOpacity = hasFlame
    ? (input.backfireActive && !input.nitrousActive ? 0.24 : 0.30) * wetScale
    : 0;
  const underglowGroundOpacity = hasUnderglow
    ? (isSunset ? lerp(0.32, 0.72, tunnel) : 0.68 + wetness * 0.12)
    : 0;

  return {
    headlightIntensity,
    headlightDistance,
    headlightTargetX,
    headlightTargetY,
    headlightTargetZ,
    headlightConeOpacity,
    headlightGroundOpacity,
    rearLightColorHex,
    rearLightIntensity,
    rearLightDistance: 16,
    tailGroundOpacity,
    nitrousGroundColorHex: flameHex,
    nitrousGroundOpacity,
    underglowGroundOpacity,
  };
}

/**
 * Computes physical inverse-square (`decay = 2`) overhead luminaire photometry for
 * leapfrogging highway streetlamps & tunnel ceiling strips.
 * Uses smooth sin² boundary fade to guarantee zero light-popping across wrap boundaries.
 */
export function computeOverheadLampPhotometry(input: OverheadLampInput): OverheadLampPhotometry {
  const n = clamp01(input.normZ);
  const sinVal = Math.sin(n * Math.PI);
  const fade = sinVal * sinVal; // Smooth C¹ boundary fade (zero slope at edges -> zero popping!)
  const sunsetAtten = input.inTunnel ? 1.0 : lerp(1.0, 0.52, clamp01(input.sunsetVal));

  // Height h = 7.6m (tunnel) or 9.2m (highway); with decay = 2, E_road = I / h² ≈ 2.2 - 3.0 lux-equiv
  const height = input.inTunnel ? 7.6 : 9.2;
  const distance = input.inTunnel ? 38 : 48;

  if (input.inTunnel) {
    return {
      colorHex: input.tunnelLightHex,
      intensity: 168 * fade,
      height,
      distance,
      fade,
    };
  }

  if (input.lampColorMode === 'warm_sodium') {
    return {
      colorHex: 0xffa63d, // ~2700K High-Pressure Sodium
      intensity: 205 * fade * sunsetAtten,
      height,
      distance,
      fade,
    };
  }
  if (input.lampColorMode === 'cyan_orbital') {
    return {
      colorHex: input.lampIndex === 0 ? 0x38bdf8 : 0x9cd8ff,
      intensity: 190 * fade * sunsetAtten,
      height,
      distance,
      fade,
    };
  }
  if (input.lampColorMode === 'cool_led') {
    return {
      colorHex: 0xc2e0ff, // ~5600K Highway LED
      intensity: 185 * fade * sunsetAtten,
      height,
      distance,
      fade,
    };
  }

  // Alternating classic sodium & cool LED highway fixtures
  const isWarm = input.lampIndex === 0;
  return {
    colorHex: isWarm ? 0xffb852 : 0xb8dcff,
    intensity: (isWarm ? 205 : 178) * fade * sunsetAtten,
    height,
    distance,
    fade,
  };
}
