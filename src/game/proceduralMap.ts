import type { HighwayBiome, HighwayZone } from './generator';

export type LampColorMode = 'alternating' | 'warm_sodium' | 'cool_led' | 'cyan_orbital';
export type GroundMode = 'city' | 'ocean' | 'tunnel' | 'industrial' | 'abyss';

export interface ProceduralBiomeStyle {
  biome: HighwayBiome;
  groundMode: GroundMode;
  treeDensity: number; // 0..1 (strictly 0 outside metropolis)
  midriseDensity: number; // 0..1 (retail in metropolis, dark warehouses in industrial, 0 elsewhere)
  midriseIndustrial: boolean; // true = flat dark warehouse blocks instead of retail storefronts
  glassTowerRatio: number; // 0..1 (0 in industrial/tunnel)
  skyscraperDensity: number; // 0..1 (far shoreline only on bridge)
  skylineLateralPush: number; // extra meters outward (e.g. +75m on bridge shoreline)
  skylineElevationY: number; // -6 city, -44 elevated orbital skyway
  skylineHeightScale: number; // 1.0 city, 1.45 skyway megatowers
  billboardDensity: number; // 0..1 (metropolis & skyline only)
  overpassEnabled: boolean; // metropolis & industrial only
  acousticWallCoverage: number; // 0..1
  craneDensity: number; // 0..1 (high in industrial, optional distant harbor on bridge)
  siloDensity: number; // 0..1 (high in industrial only)
  suspensionSpansEnabled: boolean; // bridge only
  skyArchesEnabled: boolean; // skyline only
  distantBridgeVisible: boolean; // metropolis & bridge
  sideAsymmetry: number; // -1 (dense left / open right) .. +1 (open left / dense right)
  lampColorMode: LampColorMode;
  fogTintHex: number;
  skyGlowTintHex: number;
  accentHex: number;
  bridgePaintHex: number;
  bridgeCableHex: number;
  tunnelLightHex: number;
  tunnelWallHex: number;
  tunnelBaySpacing: number;
  skyArchGlowHex: number;
}

export interface ProceduralZoneSegment extends HighwayZone {
  id: string;
  routeShield: string;
  districtTag: string;
  style: ProceduralBiomeStyle;
}

export interface ProceduralCurveParams {
  phase1: number;
  phase2: number;
  phase3: number;
  polarity: -1 | 1;
  weight2: number;
  weight3: number;
  amplitudeScale: number;
  freqScale1: number;
  freqScale2: number;
  freqScale3: number;
}

export interface TreePlacement {
  x: number;
  z: number;
  scale: number;
  rotY: number;
  side: -1 | 1;
  shade: number;
  slotNorm: number; // 0..1 density threshold for per-zone filtering
}

export interface MidrisePlacement {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  side: -1 | 1;
  rotY: number;
  tint: [number, number, number];
  slotNorm: number;
}

export interface SkylinePlacement {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  side: -1 | 1;
  archetype: 'glass' | 'ribbed';
  hasBeacon: boolean;
  beaconPhase: number;
  hasBillboard: boolean;
  bbQuad: number;
  bbX: number;
  bbY: number;
  bbH: number;
  bbW: number;
  isLandmark: boolean;
  slotNorm: number;
}

export interface CranePlacement {
  x: number;
  z: number;
  side: -1 | 1;
  scale: number;
  yawOffset: number;
  slotNorm: number;
}

export interface SiloPlacement {
  x: number;
  z: number;
  side: -1 | 1;
  scale: number;
  rotY: number;
  beaconPhase: number;
  slotNorm: number;
}

export interface AcousticBayPlacement {
  side: -1 | 1;
  z: number;
  clusterNorm: number;
}

export interface LampPlacement {
  z: number;
  isWarm: boolean;
}

export interface ProceduralLayoutData {
  trees: TreePlacement[];
  midrises: MidrisePlacement[];
  skyline: SkylinePlacement[];
  cranes: CranePlacement[];
  silos: SiloPlacement[];
  acousticBays: AcousticBayPlacement[];
  lamps: LampPlacement[];
  gantryZ: number[];
  overpassZ: number[];
  signZ: number[];
  bridgeSpanZ: number[];
  skyArchZ: number[];
  distantBridgeSide: -1 | 1;
  distantBridgeOffsetX: number;
  distantBridgeZ: number;
}

export interface ProceduralMapBlueprint {
  seed: number;
  routeCode: string;
  routeSummary: string;
  horizonProfileSeed: number;
  curveParams: ProceduralCurveParams;
  zones: ProceduralZoneSegment[];
  layout: ProceduralLayoutData;
}

export interface GenerateMapOptions {
  /** Optional starting biome override (e.g. from ?biome=bridge). */
  forcedStartBiome?: HighwayBiome;
  /** Number of initial zones to pre-generate (default 10, covering ~17-20km; endless beyond). */
  initialZoneCount?: number;
}

export const ALL_BIOMES: readonly HighwayBiome[] = [
  'metropolis',
  'bridge',
  'tunnel',
  'industrial',
  'skyline',
] as const;

export const OPEN_START_BIOMES: readonly HighwayBiome[] = [
  'metropolis',
  'bridge',
  'industrial',
  'skyline',
] as const;

interface DistrictTemplate {
  name: string;
  routeShield: string;
  districtTag: string;
  ambientDescription: string;
  curveAmpRange: [number, number];
  curveFreq: number;
}

const DISTRICT_TEMPLATES: Record<HighwayBiome, readonly DistrictTemplate[]> = {
  metropolis: [
    {
      name: 'Neo-Tokyo Expressway',
      routeShield: 'W1',
      districtTag: 'CENTRAL RING',
      ambientDescription: 'Skyscraper canyons & glowing neon spires',
      curveAmpRange: [3.2, 5.2],
      curveFreq: 0.003,
    },
    {
      name: 'Shinjuku Neon Loop',
      routeShield: 'C2',
      districtTag: 'WEST WARD',
      ambientDescription: 'Tight glass tower avenues & dense digital signage',
      curveAmpRange: [3.8, 5.8],
      curveFreq: 0.0034,
    },
    {
      name: 'Ginza Elevated Ring',
      routeShield: 'R4',
      districtTag: 'METRO CORE',
      ambientDescription: 'Rain-slicked commercial boulevards & corporate monoliths',
      curveAmpRange: [3.0, 4.9],
      curveFreq: 0.0028,
    },
    {
      name: 'Akihabara Arcade Corridor',
      routeShield: 'E7',
      districtTag: 'ELECTRIC DISTRICT',
      ambientDescription: 'Illuminated retail facades & layered expressway overpasses',
      curveAmpRange: [3.6, 5.5],
      curveFreq: 0.0032,
    },
    {
      name: 'Roppongi Spire Deck',
      routeShield: 'M3',
      districtTag: 'MIDTOWN VIADUCT',
      ambientDescription: 'Stepped glass high-rises & boulevard canopy mist',
      curveAmpRange: [3.4, 5.4],
      curveFreq: 0.0031,
    },
  ],
  bridge: [
    {
      name: 'Bayside Suspension Link',
      routeShield: 'B1',
      districtTag: 'HARBOR SPAN',
      ambientDescription: 'Open ocean bay & soaring suspension cable towers',
      curveAmpRange: [4.8, 7.2],
      curveFreq: 0.0019,
    },
    {
      name: 'Rainbow Harbor Crossing',
      routeShield: 'B5',
      districtTag: 'BAY STRAIT',
      ambientDescription: 'Twin suspension pylons straddling dark reflective harbor swells',
      curveAmpRange: [4.4, 6.8],
      curveFreq: 0.0018,
    },
    {
      name: 'Tokyo Bay Skybridge',
      routeShield: 'B9',
      districtTag: 'SEA LINK',
      ambientDescription: 'High-span cable stay deck swept by coastal sea mist',
      curveAmpRange: [5.2, 7.6],
      curveFreq: 0.0021,
    },
    {
      name: 'Odaiba Cable Span',
      routeShield: 'H2',
      districtTag: 'WATERFRONT CROSSING',
      ambientDescription: 'Panoramic ocean deck & illuminated maritime beacons',
      curveAmpRange: [4.6, 7.0],
      curveFreq: 0.002,
    },
    {
      name: 'Yokohama Sea Viaduct',
      routeShield: 'Y6',
      districtTag: 'OUTER BAY',
      ambientDescription: 'Long sweeping coastal arc across open midnight waters',
      curveAmpRange: [5.0, 7.4],
      curveFreq: 0.0018,
    },
  ],
  tunnel: [
    {
      name: 'Cyber Underpass Tunnel',
      routeShield: 'T1',
      districtTag: 'SUB-LEVEL BORE',
      ambientDescription: 'Subterranean concrete arches & high-pressure strip lamps',
      curveAmpRange: [4.2, 6.2],
      curveFreq: 0.0042,
    },
    {
      name: 'Aqua-Line Subsea Bore',
      routeShield: 'T8',
      districtTag: 'UNDERSEA TUBE',
      ambientDescription: 'Deep reinforced seabed bore & jet ventilation turbines',
      curveAmpRange: [4.6, 6.6],
      curveFreq: 0.0045,
    },
    {
      name: 'Yamate Deep Ring Tunnel',
      routeShield: 'T3',
      districtTag: 'DEEP EXPRESS',
      ambientDescription: 'Technical underground S-bends & rhythmic luminaire bays',
      curveAmpRange: [4.8, 6.8],
      curveFreq: 0.0046,
    },
    {
      name: 'Bayshore Express Bore',
      routeShield: 'T5',
      districtTag: 'HARBOR UNDERPASS',
      ambientDescription: 'Echoing concrete rib vaults & glowing wall delineators',
      curveAmpRange: [4.0, 6.0],
      curveFreq: 0.004,
    },
    {
      name: 'Shuto Subterranean Link',
      routeShield: 'T2',
      districtTag: 'CORE TUNNEL',
      ambientDescription: 'Enclosed midnight concrete chute with turbine exhaust fans',
      curveAmpRange: [4.4, 6.4],
      curveFreq: 0.0043,
    },
  ],
  industrial: [
    {
      name: 'Kanto Industrial Waterfront',
      routeShield: 'K4',
      districtTag: 'CARGO SECTOR',
      ambientDescription: 'Container gantry cranes, refinery silos & sodium vapor haze',
      curveAmpRange: [5.4, 7.8],
      curveFreq: 0.0028,
    },
    {
      name: 'Kawasaki Refinery Belt',
      routeShield: 'K9',
      districtTag: 'PETROCHEM PORT',
      ambientDescription: 'Petrochemical storage tanks, flare stacks & heavy steel trusses',
      curveAmpRange: [5.8, 8.2],
      curveFreq: 0.003,
    },
    {
      name: 'Haneda Cargo Expressway',
      routeShield: 'F2',
      districtTag: 'FREIGHT CORRIDOR',
      ambientDescription: 'Dockside cargo yards, amber beacons & freight overpasses',
      curveAmpRange: [5.0, 7.4],
      curveFreq: 0.0027,
    },
    {
      name: 'Keihin Container Causeway',
      routeShield: 'P7',
      districtTag: 'DEEPWATER DOCKS',
      ambientDescription: 'Towering shipyard cranes & industrial warehouse blocks',
      curveAmpRange: [5.6, 8.0],
      curveFreq: 0.0029,
    },
    {
      name: 'Yokohama Drydock Viaduct',
      routeShield: 'D6',
      districtTag: 'SHIPYARD BELT',
      ambientDescription: 'Steel gantries, storage silos & sodium-lit concrete decks',
      curveAmpRange: [5.2, 7.6],
      curveFreq: 0.0028,
    },
  ],
  skyline: [
    {
      name: 'Apex Orbital Skyway',
      routeShield: 'S1',
      districtTag: 'UPPER VIADUCT',
      ambientDescription: 'Elevated stratospheric deck weaving between megatower peaks',
      curveAmpRange: [6.4, 9.0],
      curveFreq: 0.0034,
    },
    {
      name: 'Minato Stratosphere Viaduct',
      routeShield: 'S7',
      districtTag: 'SKY TIER 09',
      ambientDescription: 'Illuminated sky-arches & soaring glass megatowers in storm mist',
      curveAmpRange: [6.0, 8.6],
      curveFreq: 0.0033,
    },
    {
      name: 'Cloudline Express Deck',
      routeShield: 'A3',
      districtTag: 'HIGH ALTITUDE',
      ambientDescription: 'Aerodynamic glass wind-screens high above the glowing metropolis',
      curveAmpRange: [6.6, 9.2],
      curveFreq: 0.0036,
    },
    {
      name: 'Toranomon High-Tier Loop',
      routeShield: 'S4',
      districtTag: 'SPIRE DECK',
      ambientDescription: 'Cobalt portal ribs & vertiginous nocturnal megatower canyons',
      curveAmpRange: [6.2, 8.8],
      curveFreq: 0.0035,
    },
    {
      name: 'Skyline Spire Causeway',
      routeShield: 'X9',
      districtTag: 'APEX SUMMIT',
      ambientDescription: 'Upper-atmosphere expressway cutting through midnight lightning',
      curveAmpRange: [6.8, 9.4],
      curveFreq: 0.0035,
    },
  ],
};

/** Fast deterministic Mulberry32 PRNG */
export function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Creates a high-entropy 32-bit unsigned seed for a brand-new procedural map on every launch/run */
export function createRandomMapSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return (arr[0] ^ (Date.now() >>> 0)) >>> 0 || 1337;
  }
  return ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 1337;
}

/** Parses an arbitrary string or numeric seed (e.g. from `?seed=`) into a stable 32-bit uint */
export function parseMapSeed(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return (Math.floor(Math.abs(raw)) >>> 0) || 1;
  }
  const str = String(raw).trim();
  if (!str) return null;
  const asNum = Number(str);
  if (Number.isFinite(asNum) && /^\d+$/.test(str)) {
    return (Math.floor(asNum) >>> 0) || 1;
  }
  // FNV-1a 32-bit hash for alphanumeric route seeds
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

/** Formats a 32-bit seed into a crisp motorsport route code (e.g. `R-7K2M`) */
export function formatRouteCode(seed: number): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let n = (seed >>> 0) || 1;
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += alphabet[n % alphabet.length];
    n = Math.floor(n / alphabet.length) ^ ((seed >>> (i * 5)) & 0x1f);
  }
  return `R-${code}`;
}

export function isHighwayBiome(val: string | null | undefined): val is HighwayBiome {
  return (
    val === 'metropolis' ||
    val === 'bridge' ||
    val === 'tunnel' ||
    val === 'industrial' ||
    val === 'skyline'
  );
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

function range(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

/**
 * Generates a location-authentic biome style with rich per-run procedural variation
 * while strictly guaranteeing that every prop, color palette, lighting signature, and
 * silhouette fits the physical reality of that specific location.
 */
export function createBiomeStyle(biome: HighwayBiome, rng: () => number): ProceduralBiomeStyle {
  if (biome === 'metropolis') {
    const fogOptions = [0x152043, 0x23193d, 0x191d42, 0x092237];
    const accentOptions = [0x38bdf8, 0xf59e0b, 0xe11d48, 0x60a5fa];
    const lampModes: LampColorMode[] = ['alternating', 'alternating', 'cool_led', 'warm_sodium'];
    return {
      biome,
      groundMode: 'city',
      treeDensity: range(rng, 0.58, 1.0),
      midriseDensity: range(rng, 0.65, 1.0),
      midriseIndustrial: false,
      glassTowerRatio: range(rng, 0.45, 0.72),
      skyscraperDensity: range(rng, 0.75, 1.0),
      skylineLateralPush: 0,
      skylineElevationY: -6.0,
      skylineHeightScale: range(rng, 0.92, 1.15),
      billboardDensity: range(rng, 0.55, 1.0),
      overpassEnabled: true,
      acousticWallCoverage: range(rng, 0.55, 1.0),
      craneDensity: 0,
      siloDensity: 0,
      suspensionSpansEnabled: false,
      skyArchesEnabled: false,
      distantBridgeVisible: true,
      sideAsymmetry: range(rng, -0.45, 0.45),
      lampColorMode: pick(rng, lampModes),
      fogTintHex: pick(rng, fogOptions),
      skyGlowTintHex: pick(rng, [0x2a3c60, 0x3b2c4e, 0x263b52]),
      accentHex: pick(rng, accentOptions),
      bridgePaintHex: 0x162438,
      bridgeCableHex: 0x7ab4e8,
      tunnelLightHex: 0xff9412,
      tunnelWallHex: 0x161b26,
      tunnelBaySpacing: 24,
      skyArchGlowHex: 0x38bdf8,
    };
  }

  if (biome === 'bridge') {
    // Authentic ocean/bay suspension bridge: zero trees, zero storefronts, zero overpasses;
    // soaring suspension pylons & cables over dark glossy water + distant bay city on one coast
    const bridgePalettes = [
      { paint: 0x1c314a, cable: 0x7ab4e8, fog: 0x0d2f4d, accent: 0x38bdf8 }, // Steel Marine Blue
      { paint: 0x6e2418, cable: 0xffc068, fog: 0x1b263e, accent: 0xf59e0b }, // International Vermilion
      { paint: 0x2b3646, cable: 0xd6eeff, fog: 0x112844, accent: 0x93c5fd }, // Silver Graphite
      { paint: 0x15363d, cable: 0x5eead4, fog: 0x092e38, accent: 0x2dd4bf }, // Harbor Teal
    ];
    const pal = pick(rng, bridgePalettes);
    const coastSide = rng() > 0.5 ? 1 : -1;
    return {
      biome,
      groundMode: 'ocean',
      treeDensity: 0,
      midriseDensity: 0,
      midriseIndustrial: false,
      glassTowerRatio: 0.65,
      skyscraperDensity: range(rng, 0.32, 0.58), // distant shoreline skyline only
      skylineLateralPush: range(rng, 72, 108), // pushed far across open bay water
      skylineElevationY: -10.0,
      skylineHeightScale: range(rng, 0.78, 1.05),
      billboardDensity: 0,
      overpassEnabled: false,
      acousticWallCoverage: 0,
      craneDensity: rng() > 0.5 ? range(rng, 0.25, 0.45) : 0, // optional distant harbor docks
      siloDensity: 0,
      suspensionSpansEnabled: true,
      skyArchesEnabled: false,
      distantBridgeVisible: true,
      sideAsymmetry: coastSide * range(rng, 0.72, 0.95), // city shoreline on one side, open sea on other
      lampColorMode: pick(rng, ['cool_led', 'alternating']),
      fogTintHex: pal.fog,
      skyGlowTintHex: 0x18304d,
      accentHex: pal.accent,
      bridgePaintHex: pal.paint,
      bridgeCableHex: pal.cable,
      tunnelLightHex: 0xff9412,
      tunnelWallHex: 0x161b26,
      tunnelBaySpacing: 24,
      skyArchGlowHex: pal.cable,
    };
  }

  if (biome === 'tunnel') {
    // Subterranean enclosed expressway bore: zero outdoor sky/trees/buildings/overpasses
    const tunnelPalettes = [
      { light: 0xff9412, wall: 0x161b26, fog: 0x291b12, accent: 0xf59e0b }, // Classic Sodium Amber
      { light: 0xcce8ff, wall: 0x181e28, fog: 0x19273e, accent: 0x38bdf8 }, // Modern Crisp White LED
      { light: 0x22d3ee, wall: 0x111c24, fog: 0x0b3141, accent: 0x22d3ee }, // Aqua-Line Subsea Cyan
      { light: 0xffb44c, wall: 0x1c1917, fog: 0x251b13, accent: 0xfbbf24 }, // Warm Halogen Concrete
    ];
    const pal = pick(rng, tunnelPalettes);
    return {
      biome,
      groundMode: 'tunnel',
      treeDensity: 0,
      midriseDensity: 0,
      midriseIndustrial: false,
      glassTowerRatio: 0,
      skyscraperDensity: 0,
      skylineLateralPush: 0,
      skylineElevationY: -6,
      skylineHeightScale: 1,
      billboardDensity: 0,
      overpassEnabled: false,
      acousticWallCoverage: 0,
      craneDensity: 0,
      siloDensity: 0,
      suspensionSpansEnabled: false,
      skyArchesEnabled: false,
      distantBridgeVisible: false,
      sideAsymmetry: 0,
      lampColorMode: 'warm_sodium',
      fogTintHex: pal.fog,
      skyGlowTintHex: 0x0b0908,
      accentHex: pal.accent,
      bridgePaintHex: 0x162438,
      bridgeCableHex: 0x7ab4e8,
      tunnelLightHex: pal.light,
      tunnelWallHex: pal.wall,
      tunnelBaySpacing: Math.round(range(rng, 20, 28)),
      skyArchGlowHex: pal.light,
    };
  }

  if (biome === 'industrial') {
    // Heavy cargo waterfront & petrochemical port: gantry cranes, storage silos, flare stacks,
    // low dark warehouses, sodium vapor lighting; strictly zero boulevard trees, zero corporate glass towers, zero fashion billboards
    const indPalettes = [
      { fog: 0x392123, accent: 0xf97316, skyGlow: 0x422414 }, // Sodium Refinery Haze
      { fog: 0x302229, accent: 0xf59e0b, skyGlow: 0x3b2818 }, // Amber Dockyard Fog
      { fog: 0x221e2a, accent: 0xea580c, skyGlow: 0x2e231c }, // Steel Shipyard Mist
    ];
    const pal = pick(rng, indPalettes);
    return {
      biome,
      groundMode: 'industrial',
      treeDensity: 0,
      midriseDensity: range(rng, 0.45, 0.78), // low flattened industrial cargo warehouses
      midriseIndustrial: true,
      glassTowerRatio: 0, // no glossy corporate glass skyscrapers in the port!
      skyscraperDensity: range(rng, 0.35, 0.55), // dark industrial plant blocks far behind docks
      skylineLateralPush: range(rng, 18, 34),
      skylineElevationY: -6.0,
      skylineHeightScale: range(rng, 0.55, 0.74), // lower industrial silhouettes
      billboardDensity: 0, // no commercial fashion billboards in the cargo docks!
      overpassEnabled: true,
      acousticWallCoverage: range(rng, 0.35, 0.65),
      craneDensity: range(rng, 0.72, 1.0),
      siloDensity: range(rng, 0.72, 1.0),
      suspensionSpansEnabled: false,
      skyArchesEnabled: false,
      distantBridgeVisible: false,
      sideAsymmetry: range(rng, -0.5, 0.5),
      lampColorMode: 'warm_sodium',
      fogTintHex: pal.fog,
      skyGlowTintHex: pal.skyGlow,
      accentHex: pal.accent,
      bridgePaintHex: 0x2a1f1b,
      bridgeCableHex: 0xf97316,
      tunnelLightHex: 0xff9412,
      tunnelWallHex: 0x161b26,
      tunnelBaySpacing: 24,
      skyArchGlowHex: pal.accent,
    };
  }

  // biome === 'skyline' (Elevated Stratospheric Orbital Viaduct)
  // High-altitude deck weaving between megatower peaks with sleek portal sky-arches;
  // zero street trees, zero ground storefronts, zero low cross-street overpasses
  const skyPalettes = [
    { fog: 0x19245b, accent: 0x38bdf8, arch: 0x38bdf8, glow: 0x1b345c }, // Electric Cyan Stratosphere
    { fog: 0x241951, accent: 0x818cf8, arch: 0x818cf8, glow: 0x2b2862 }, // Midnight Cobalt Viaduct
    { fog: 0x0d3450, accent: 0x2dd4bf, arch: 0x2dd4bf, glow: 0x153a4a }, // Arctic Teal Skyway
    { fog: 0x361640, accent: 0xf43f5e, arch: 0xf43f5e, glow: 0x451a36 }, // Apex Crimson Spire Deck
  ];
  const pal = pick(rng, skyPalettes);
  return {
    biome: 'skyline',
    groundMode: 'abyss',
    treeDensity: 0,
    midriseDensity: 0,
    midriseIndustrial: false,
    glassTowerRatio: range(rng, 0.68, 0.88),
    skyscraperDensity: range(rng, 0.82, 1.0),
    skylineLateralPush: -4, // megatowers loom dramatically close on the upper deck
    skylineElevationY: -44.0, // highway flies 40m above ground between upper stories!
    skylineHeightScale: range(rng, 1.35, 1.62),
    billboardDensity: range(rng, 0.45, 0.82),
    overpassEnabled: false,
    acousticWallCoverage: range(rng, 0.7, 1.0), // sleek glass wind-screens
    craneDensity: 0,
    siloDensity: 0,
    suspensionSpansEnabled: false,
    skyArchesEnabled: true,
    distantBridgeVisible: false,
    sideAsymmetry: range(rng, -0.3, 0.3),
    lampColorMode: pick(rng, ['cyan_orbital', 'cool_led']),
    fogTintHex: pal.fog,
    skyGlowTintHex: pal.glow,
    accentHex: pal.accent,
    bridgePaintHex: 0x14223a,
    bridgeCableHex: pal.arch,
    tunnelLightHex: 0x22d3ee,
    tunnelWallHex: 0x111c24,
    tunnelBaySpacing: 22,
    skyArchGlowHex: pal.arch,
  };
}

function pickNextBiome(
  rng: () => number,
  prevBiome: HighwayBiome | null,
  recentBiomes: HighwayBiome[],
  zoneIndex: number,
  forcedStartBiome?: HighwayBiome,
): HighwayBiome {
  if (zoneIndex === 0) {
    if (forcedStartBiome) {
      return forcedStartBiome;
    }
    // Weighted open-sky starting locations so Title Screen & launch always show dramatic sky + architecture
    const r = rng();
    if (r < 0.42) return 'metropolis';
    if (r < 0.64) return 'bridge';
    if (r < 0.82) return 'industrial';
    return 'skyline';
  }

  // Ensure every single one of the 5 distinct biomes appears within the first 5 zones!
  if (zoneIndex < 5) {
    const unseen = ALL_BIOMES.filter((b) => !recentBiomes.includes(b) && b !== prevBiome);
    if (unseen.length > 0) {
      return pick(rng, unseen);
    }
  }

  // Beyond zone 5: never repeat the previous biome, and prefer biomes not seen in the last 2 zones
  const fresh = ALL_BIOMES.filter(
    (b) => b !== prevBiome && !recentBiomes.slice(-2).includes(b),
  );
  if (fresh.length > 0) {
    return pick(rng, fresh);
  }
  const fallback = ALL_BIOMES.filter((b) => b !== prevBiome);
  return pick(rng, fallback);
}

function createZoneSegment(
  rng: () => number,
  zoneIndex: number,
  biome: HighwayBiome,
  startKm: number,
  usedDistrictNames: Set<string>,
): ProceduralZoneSegment {
  const pool = DISTRICT_TEMPLATES[biome];
  const unused = pool.filter((d) => !usedDistrictNames.has(d.name));
  const template = pick(rng, unused.length > 0 ? unused : pool);
  usedDistrictNames.add(template.name);

  // Authentic varied segment length: 1.3km - 2.3km (opening zone ~1.4-1.9km so players see transitions quickly!)
  const rawLengthKm =
    zoneIndex === 0
      ? range(rng, 1.35, 1.85)
      : biome === 'tunnel'
        ? range(rng, 1.25, 1.85)
        : range(rng, 1.55, 2.35);
  const lengthKm = Math.round(rawLengthKm * 10) / 10;
  const endKm = Math.round((startKm + lengthKm) * 10) / 10;

  const curveAmplitude = Number(
    range(rng, template.curveAmpRange[0], template.curveAmpRange[1]).toFixed(2),
  );

  return {
    id: `zone-${zoneIndex}-${biome}`,
    name: template.name,
    biome,
    routeShield: template.routeShield,
    districtTag: template.districtTag,
    startKm,
    endKm,
    curveFrequency: template.curveFreq,
    curveAmplitude,
    ambientDescription: template.ambientDescription,
    style: createBiomeStyle(biome, rng),
  };
}

// Capacity constants matching HighwayEnvironment's pre-allocated InstancedMesh pools
export const LAYOUT_COUNTS = {
  ROAD_HALF_WIDTH: 7.4,
  TREE_COUNT: 48,
  TREE_SPAN: 420,
  MIDRISE_COUNT: 48,
  MIDRISE_SPAN: 430,
  SKYLINE_COUNT: 56,
  SKYLINE_SPAN: 440,
  CRANE_COUNT: 14,
  SILO_COUNT: 14,
  ACOUSTIC_BAY_COUNT: 44,
  LAMP_COUNT: 14,
  LAMP_SPACING: 30,
  GANTRY_COUNT: 3,
  GANTRY_SPACING: 145,
  OVERPASS_COUNT: 2,
  OVERPASS_SPACING: 290,
  SIGN_POST_COUNT: 14,
  BRIDGE_SPAN_COUNT: 5,
  BRIDGE_SPAN_SPACING: 92,
  SKY_ARCH_COUNT: 7,
  SKY_ARCH_SPACING: 64,
} as const;

function buildProceduralLayout(rng: () => number, initialStyle: ProceduralBiomeStyle): ProceduralLayoutData {
  const rwHalf = LAYOUT_COUNTS.ROAD_HALF_WIDTH;

  // 1. Boulevard trees (seeded clustering, grove variation, organic scale/rotation)
  const trees: TreePlacement[] = [];
  for (let i = 0; i < LAYOUT_COUNTS.TREE_COUNT; i++) {
    const side: -1 | 1 = rng() > 0.5 ? 1 : -1;
    const distOut = rwHalf + 5.8 + rng() * 5.2;
    const zBase = 32 - (i / LAYOUT_COUNTS.TREE_COUNT) * LAYOUT_COUNTS.TREE_SPAN;
    const zJitter = (rng() - 0.5) * 6.0;
    trees.push({
      x: side * distOut,
      z: zBase + zJitter,
      scale: 0.78 + rng() * 0.44,
      rotY: rng() * Math.PI * 2,
      side,
      shade: 0.68 + rng() * 0.42,
      slotNorm: rng(),
    });
  }

  // 2. Mid-rise storefront & warehouse blocks (seeded dimensions, setbacks & warm/cool facade tints)
  const midrises: MidrisePlacement[] = [];
  for (let i = 0; i < LAYOUT_COUNTS.MIDRISE_COUNT; i++) {
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const width = 9.5 + rng() * 11.5;
    const depth = 10.5 + rng() * 12.0;
    const height = 13.0 + rng() * 16.0;
    const distOut = rwHalf + 14.2 + width * 0.5 + rng() * 8.5;
    const zBase = 38 - (i / LAYOUT_COUNTS.MIDRISE_COUNT) * LAYOUT_COUNTS.MIDRISE_SPAN;
    const zJitter = (rng() - 0.5) * 5.5;
    const warmShift = 0.82 + rng() * 0.30;
    midrises.push({
      x: side * distOut,
      z: zBase + zJitter,
      width,
      depth,
      height,
      side,
      rotY: rng() > 0.5 ? 0 : Math.PI * 0.5,
      tint: [warmShift, 0.86 + rng() * 0.18, 0.84 + rng() * 0.22],
      slotNorm: rng(),
    });
  }

  // 3. Multi-archetype background skyscrapers (seeded landmarks, glass/ribbed split, setbacks, billboards)
  const skyline: SkylinePlacement[] = [];
  const landmarkSlots = new Set<number>([
    Math.floor(range(rng, 3, 12)),
    Math.floor(range(rng, 18, 30)),
    Math.floor(range(rng, 34, 46)),
    Math.floor(range(rng, 47, 54)),
  ]);

  for (let i = 0; i < LAYOUT_COUNTS.SKYLINE_COUNT; i++) {
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const isLandmark = landmarkSlots.has(i);
    const archetype: 'glass' | 'ribbed' =
      isLandmark || rng() < initialStyle.glassTowerRatio ? 'glass' : 'ribbed';

    const width = isLandmark ? 22 + rng() * 8 : 14 + rng() * 20;
    const depth = isLandmark ? 22 + rng() * 8 : 14 + rng() * 20;
    const height = isLandmark
      ? 152 + rng() * 52
      : rng() > 0.74
        ? 98 + rng() * 62
        : 42 + rng() * 64;
    const distOut = rwHalf + 33 + width * 0.5 + rng() * 48;
    const zBase = 44 - (i / LAYOUT_COUNTS.SKYLINE_COUNT) * LAYOUT_COUNTS.SKYLINE_SPAN;
    const zJitter = (rng() - 0.5) * 6.5;

    const hasBeacon = height > 72 || isLandmark;
    const hasBillboard = rng() > 0.48 && distOut < rwHalf + 72;
    const bbQuad = Math.floor(rng() * 4);
    const bbW = Math.min(depth * 0.74, 14.0);
    const bbH = bbW * (0.56 + rng() * 0.12);
    const bbX = -side * (width * 0.5 + 0.35);
    const bbY = Math.min(height * 0.48, 32 + rng() * 22);

    skyline.push({
      x: side * distOut,
      z: zBase + zJitter,
      width,
      depth,
      height,
      side,
      archetype,
      hasBeacon,
      beaconPhase: rng() * Math.PI * 2,
      hasBillboard,
      bbQuad,
      bbX,
      bbY,
      bbH,
      bbW,
      isLandmark,
      slotNorm: isLandmark ? 0.05 : rng(),
    });
  }

  // 4. Industrial Waterfront Container Gantry Cranes
  const cranes: CranePlacement[] = [];
  for (let i = 0; i < LAYOUT_COUNTS.CRANE_COUNT; i++) {
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const distOut = rwHalf + 26 + rng() * 26;
    cranes.push({
      x: side * distOut,
      z: 24 - (i / LAYOUT_COUNTS.CRANE_COUNT) * LAYOUT_COUNTS.SKYLINE_SPAN + (rng() - 0.5) * 14,
      side,
      scale: 0.85 + rng() * 0.34,
      yawOffset: (rng() - 0.5) * 0.22,
      slotNorm: rng(),
    });
  }

  // 5. Industrial Petrochemical Silos & Refinery Flare Stacks
  const silos: SiloPlacement[] = [];
  for (let i = 0; i < LAYOUT_COUNTS.SILO_COUNT; i++) {
    const side: -1 | 1 = i % 2 === 0 ? 1 : -1;
    const distOut = rwHalf + 22 + rng() * 24;
    silos.push({
      x: side * distOut,
      z: 18 - (i / LAYOUT_COUNTS.SILO_COUNT) * LAYOUT_COUNTS.SKYLINE_SPAN + (rng() - 0.5) * 16,
      side,
      scale: 0.82 + rng() * 0.38,
      rotY: rng() * Math.PI * 2,
      beaconPhase: rng() * Math.PI * 2,
      slotNorm: rng(),
    });
  }

  // 6. Intermittent acoustic sound-wall runs (seeded run start offsets & cluster lengths)
  const acousticBays: AcousticBayPlacement[] = [];
  const baysPerSide = LAYOUT_COUNTS.ACOUSTIC_BAY_COUNT / 2;
  const runLength = 4 + Math.floor(rng() * 3); // 4..6 contiguous bays per run
  const rightPhase = 24 + rng() * 48;
  for (let s = 0; s < 2; s++) {
    const side: -1 | 1 = s === 0 ? -1 : 1;
    const sidePhase = s === 0 ? rng() * 18 : rightPhase;
    for (let b = 0; b < baysPerSide; b++) {
      const cluster = Math.floor(b / runLength);
      const withinCluster = b % runLength;
      const z = 24 - sidePhase - cluster * 92 - withinCluster * 4.02;
      acousticBays.push({
        side,
        z,
        clusterNorm: (cluster % 4) / 4,
      });
    }
  }

  // 7. Streetlamps (seeded warm/cool phase)
  const lampStartWarm = rng() > 0.5 ? 0 : 1;
  const lampPhase = rng() * 12;
  const lamps: LampPlacement[] = [];
  for (let i = 0; i < LAYOUT_COUNTS.LAMP_COUNT; i++) {
    lamps.push({
      z: 25 - lampPhase - i * LAYOUT_COUNTS.LAMP_SPACING,
      isWarm: (i + lampStartWarm) % 2 === 0,
    });
  }

  // 8. Gantries & Overpasses (kept non-overlapping by offsetting overpass halfway between gantries)
  const gantryOffset = 68 + rng() * 26;
  const gantryZ: number[] = [];
  for (let i = 0; i < LAYOUT_COUNTS.GANTRY_COUNT; i++) {
    gantryZ.push(-gantryOffset - i * LAYOUT_COUNTS.GANTRY_SPACING);
  }
  const overpassZ: number[] = [];
  for (let i = 0; i < LAYOUT_COUNTS.OVERPASS_COUNT; i++) {
    overpassZ.push(
      -(gantryOffset + LAYOUT_COUNTS.GANTRY_SPACING * 0.5) - i * LAYOUT_COUNTS.OVERPASS_SPACING,
    );
  }

  // 9. Roadside sign posts
  const signPhase = rng() * 14;
  const signZ: number[] = [];
  for (let i = 0; i < LAYOUT_COUNTS.SIGN_POST_COUNT; i++) {
    signZ.push(12 - signPhase - i * 31);
  }

  // 10. Suspension Bridge Pylon Spans (for `bridge` biome)
  const bridgeSpanPhase = 18 + rng() * 28;
  const bridgeSpanZ: number[] = [];
  for (let i = 0; i < LAYOUT_COUNTS.BRIDGE_SPAN_COUNT; i++) {
    bridgeSpanZ.push(-bridgeSpanPhase - i * LAYOUT_COUNTS.BRIDGE_SPAN_SPACING);
  }

  // 11. Orbital Skyway Portal Arches (for `skyline` biome)
  const skyArchPhase = 14 + rng() * 20;
  const skyArchZ: number[] = [];
  for (let i = 0; i < LAYOUT_COUNTS.SKY_ARCH_COUNT; i++) {
    skyArchZ.push(-skyArchPhase - i * LAYOUT_COUNTS.SKY_ARCH_SPACING);
  }

  // 12. Distant Cable-Stayed Bay Bridge Landmark side & offset
  const distantBridgeSide: -1 | 1 = rng() > 0.5 ? 1 : -1;
  const distantBridgeOffsetX = distantBridgeSide * (rwHalf + 82 + rng() * 26);
  const distantBridgeZ = -235 - rng() * 38;

  return {
    trees,
    midrises,
    skyline,
    cranes,
    silos,
    acousticBays,
    lamps,
    gantryZ,
    overpassZ,
    signZ,
    bridgeSpanZ,
    skyArchZ,
    distantBridgeSide,
    distantBridgeOffsetX,
    distantBridgeZ,
  };
}

/**
 * Generates a complete, location-authentic procedural highway map blueprint for a run.
 * Every seed produces a distinct route itinerary, curve topology, horizon silhouette,
 * lighting mood, and roadside layout — while strictly honoring each location's architecture.
 */
export function generateProceduralMap(
  seedInput?: number,
  options: GenerateMapOptions = {},
): ProceduralMapBlueprint {
  const seed = (seedInput !== undefined ? seedInput >>> 0 : createRandomMapSeed()) || 1337;
  const rng = createSeededRng(seed);
  const initialZoneCount = Math.max(6, options.initialZoneCount ?? 10);

  const zones: ProceduralZoneSegment[] = [];
  const usedDistrictNames = new Set<string>();
  const recentBiomes: HighwayBiome[] = [];
  let cursorKm = 0;
  let prevBiome: HighwayBiome | null = null;

  for (let i = 0; i < initialZoneCount; i++) {
    const biome = pickNextBiome(rng, prevBiome, recentBiomes, i, options.forcedStartBiome);
    const segment = createZoneSegment(rng, i, biome, cursorKm, usedDistrictNames);
    zones.push(segment);
    cursorKm = segment.endKm;
    prevBiome = biome;
    recentBiomes.push(biome);
  }

  // Seeded C2-continuous harmonic curve parameters
  const curveParams: ProceduralCurveParams = {
    phase1: range(rng, 0, Math.PI * 2),
    phase2: range(rng, 0, Math.PI * 2),
    phase3: range(rng, 0, Math.PI * 2),
    polarity: rng() > 0.5 ? 1 : -1,
    weight2: range(rng, 0.24, 0.44),
    weight3: range(rng, 0.14, 0.28),
    amplitudeScale: range(rng, 0.88, 1.14),
    freqScale1: range(rng, 0.88, 1.15),
    freqScale2: range(rng, 2.05, 2.55),
    freqScale3: range(rng, 0.42, 0.62),
  };

  const horizonProfileSeed = range(rng, 1, 999);
  const layout = buildProceduralLayout(rng, zones[0].style);
  const routeCode = formatRouteCode(seed);
  const routeSummary = `${zones[0].districtTag} → ${zones[1].districtTag}`;

  return {
    seed,
    routeCode,
    routeSummary,
    horizonProfileSeed,
    curveParams,
    zones,
    layout,
  };
}

/**
 * Deterministically extends a procedural map's zone itinerary if the player drives
 * beyond the pre-generated distance (e.g. > 18 km), keeping the highway endless.
 */
export function ensureZonesUpToDistance(
  map: ProceduralMapBlueprint,
  distanceMeters: number,
): void {
  const targetKm = Math.max(0, distanceMeters / 1000) + 2.5;
  let lastZone = map.zones[map.zones.length - 1];
  if (!lastZone || lastZone.endKm >= targetKm) return;

  const usedNames = new Set(map.zones.slice(-4).map((z) => z.name));
  while (lastZone.endKm < targetKm) {
    const nextIdx = map.zones.length;
    const extRng = createSeededRng((map.seed ^ Math.imul(nextIdx + 17, 0x9e3779b1)) >>> 0);
    const recentBiomes = map.zones.slice(-3).map((z) => z.biome);
    const nextBiome = pickNextBiome(extRng, lastZone.biome, recentBiomes, nextIdx);
    const nextSeg = createZoneSegment(extRng, nextIdx, nextBiome, lastZone.endKm, usedNames);
    map.zones.push(nextSeg);
    lastZone = nextSeg;
  }
}

export function getZoneAtDistanceForMap(
  map: ProceduralMapBlueprint,
  distanceMeters: number,
): ProceduralZoneSegment {
  ensureZonesUpToDistance(map, distanceMeters);
  const km = Math.max(0, distanceMeters / 1000);
  for (let i = 0; i < map.zones.length; i++) {
    const zone = map.zones[i];
    if (km >= zone.startKm && km < zone.endKm) {
      return zone;
    }
  }
  return map.zones[map.zones.length - 1];
}

export function getNextZoneAfterDistanceForMap(
  map: ProceduralMapBlueprint,
  distanceMeters: number,
): { zone: ProceduralZoneSegment; distanceRemainingKm: number } {
  ensureZonesUpToDistance(map, distanceMeters + 3000);
  const km = Math.max(0, distanceMeters / 1000);
  for (let i = 0; i < map.zones.length - 1; i++) {
    const zone = map.zones[i];
    if (km >= zone.startKm && km < zone.endKm) {
      return {
        zone: map.zones[i + 1],
        distanceRemainingKm: Math.max(0.1, zone.endKm - km),
      };
    }
  }
  const last = map.zones[map.zones.length - 1];
  return { zone: last, distanceRemainingKm: 1.5 };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const BASE_CURVE_FREQ = 0.003;

export interface CurvatureSample {
  curvature: number;
  lateralOffset: number;
}

/**
 * Evaluates smoothly interpolated curve amplitude across procedural zone boundaries
 * using a 250m smoothstep transition window for strict C2 continuity.
 */
export function getInterpolatedAmplitudeForMap(
  map: ProceduralMapBlueprint,
  distanceMeters: number,
): number {
  const zones = map.zones;
  const lastZone = zones[zones.length - 1];
  const z = distanceMeters > 0 ? distanceMeters : 0;
  if (!lastZone || z + 300 >= lastZone.endKm * 1000) {
    ensureZonesUpToDistance(map, z + 300);
  }
  let amp = zones[0].curveAmplitude;
  const lastIdx = zones.length - 1;
  for (let i = 0; i < lastIdx; i++) {
    const boundary = zones[i].endKm * 1000;
    if (z < boundary - 125) break;
    if (z >= boundary + 125) {
      amp = zones[i + 1].curveAmplitude;
    } else {
      const t = smoothstep(boundary - 125, boundary + 125, z);
      amp = amp * (1 - t) + zones[i + 1].curveAmplitude * t;
    }
  }
  return amp * map.curveParams.amplitudeScale;
}

/**
 * Zero-allocation scalar lateral offset evaluator for high-frequency vertex deformation
 * and position-only instanced mesh queries (skips derivative trigonometry entirely).
 */
export function getLateralOffsetForMap(
  map: ProceduralMapBlueprint,
  distanceMeters: number,
): number {
  const z = distanceMeters > 0 ? distanceMeters : 0;
  if (z === 0) return 0;
  const cp = map.curveParams;
  const rawAmp = getInterpolatedAmplitudeForMap(map, z);
  const a = rawAmp * cp.polarity;

  const baseWave =
    Math.sin(z * (BASE_CURVE_FREQ * cp.freqScale1) + cp.phase1) * a +
    Math.sin(z * (BASE_CURVE_FREQ * cp.freqScale2) + cp.phase2) * (a * cp.weight2) +
    Math.cos(z * (BASE_CURVE_FREQ * cp.freqScale3) + cp.phase3) * (a * cp.weight3);

  return z < 75 ? baseWave * smoothstep(0, 75, z) : baseWave;
}

/**
 * Zero-allocation C2-continuous seeded highway curvature & lateral offset evaluator.
 * Writes directly into `out` to eliminate heap pressure inside 60Hz render/physics loops.
 */
export function sampleCurvatureForMap(
  map: ProceduralMapBlueprint,
  distanceMeters: number,
  out: CurvatureSample,
): CurvatureSample {
  const z = distanceMeters > 0 ? distanceMeters : 0;
  if (z === 0) {
    out.lateralOffset = 0;
    out.curvature = 0;
    return out;
  }
  const cp = map.curveParams;
  const f1 = BASE_CURVE_FREQ * cp.freqScale1;
  const f2 = BASE_CURVE_FREQ * cp.freqScale2;
  const f3 = BASE_CURVE_FREQ * cp.freqScale3;
  const rawAmp = getInterpolatedAmplitudeForMap(map, z);

  // Gentle opening envelope at the start apron so distance=0 starts straight under the title showcase
  // and curves gracefully ahead down the highway
  const launchEnvelope = z < 75 ? smoothstep(0, 75, z) : 1;
  const dLaunchEnvelope =
    z > 0 && z < 75 ? (6 * (z / 75) * (1 - z / 75)) / 75 : 0;

  const a = rawAmp * cp.polarity;
  const p1 = z * f1 + cp.phase1;
  const p2 = z * f2 + cp.phase2;
  const p3 = z * f3 + cp.phase3;
  const a2 = a * cp.weight2;
  const a3 = a * cp.weight3;

  const baseWave =
    Math.sin(p1) * a +
    Math.sin(p2) * a2 +
    Math.cos(p3) * a3;

  const dBaseWave =
    Math.cos(p1) * (a * f1) +
    Math.cos(p2) * (a2 * f2) -
    Math.sin(p3) * (a3 * f3);

  out.lateralOffset = baseWave * launchEnvelope;
  out.curvature = (dBaseWave * launchEnvelope + baseWave * dLaunchEnvelope) * 15;
  return out;
}

/**
 * Evaluates strictly C2-continuous seeded highway curvature & lateral offset at longitudinal distance Z.
 * Smoothly blends away from zero at the launch apron (0..75m) so Title showcase & first seconds
 * always stay centered and aligned while revealing a sweeping curve directly ahead!
 */
export function getCurvatureForMap(
  map: ProceduralMapBlueprint,
  distanceMeters: number,
): CurvatureSample {
  return sampleCurvatureForMap(map, distanceMeters, { curvature: 0, lateralOffset: 0 });
}

/**
 * Validates that every zone in a procedural map strictly obeys its physical location rules
 * (e.g. no trees on bridges/tunnels/industrial/skyline, suspension spans only on bridges,
 * industrial cranes/silos in industrial ports, elevated megatowers & sky-arches in skyline).
 */
export function validateLocationAuthenticity(map: ProceduralMapBlueprint): {
  valid: boolean;
  violations: string[];
} {
  const violations: string[] = [];

  if (map.zones.length === 0) {
    violations.push('Map contains zero zones');
    return { valid: false, violations };
  }

  for (let i = 0; i < map.zones.length; i++) {
    const z = map.zones[i];
    const s = z.style;

    if (i > 0 && map.zones[i - 1].biome === z.biome) {
      violations.push(`Consecutive duplicate biome "${z.biome}" at index ${i}`);
    }
    if (z.endKm <= z.startKm) {
      violations.push(`Zone "${z.name}" has invalid km span [${z.startKm}, ${z.endKm}]`);
    }

    switch (z.biome) {
      case 'metropolis':
        if (s.treeDensity <= 0) violations.push(`Metropolis "${z.name}" missing boulevard trees`);
        if (s.midriseDensity <= 0 || s.midriseIndustrial)
          violations.push(`Metropolis "${z.name}" must have urban retail midrises`);
        if (s.suspensionSpansEnabled || s.skyArchesEnabled || s.siloDensity > 0)
          violations.push(`Metropolis "${z.name}" contains non-urban landmark props`);
        break;
      case 'bridge':
        if (!s.suspensionSpansEnabled)
          violations.push(`Bridge "${z.name}" missing suspension span pylons`);
        if (s.groundMode !== 'ocean')
          violations.push(`Bridge "${z.name}" must use ocean ground mode`);
        if (s.treeDensity > 0 || s.midriseDensity > 0 || s.overpassEnabled || s.billboardDensity > 0 || s.siloDensity > 0)
          violations.push(`Bridge "${z.name}" contains forbidden street-level props`);
        break;
      case 'tunnel':
        if (s.groundMode !== 'tunnel')
          violations.push(`Tunnel "${z.name}" must use tunnel ground mode`);
        if (
          s.treeDensity > 0 ||
          s.midriseDensity > 0 ||
          s.skyscraperDensity > 0 ||
          s.overpassEnabled ||
          s.suspensionSpansEnabled ||
          s.skyArchesEnabled ||
          s.craneDensity > 0 ||
          s.siloDensity > 0
        ) {
          violations.push(`Tunnel "${z.name}" contains forbidden outdoor props`);
        }
        break;
      case 'industrial':
        if (s.craneDensity <= 0 || s.siloDensity <= 0)
          violations.push(`Industrial "${z.name}" missing cranes or refinery silos`);
        if (s.treeDensity > 0 || s.glassTowerRatio > 0 || s.billboardDensity > 0)
          violations.push(`Industrial "${z.name}" contains non-industrial trees/glass/billboards`);
        if (!s.midriseIndustrial)
          violations.push(`Industrial "${z.name}" midrises must use industrial warehouse mode`);
        break;
      case 'skyline':
        if (!s.skyArchesEnabled)
          violations.push(`Skyline "${z.name}" missing elevated skyway portal arches`);
        if (s.groundMode !== 'abyss')
          violations.push(`Skyline "${z.name}" must use elevated abyss ground mode`);
        if (s.treeDensity > 0 || s.midriseDensity > 0 || s.overpassEnabled || s.craneDensity > 0 || s.siloDensity > 0)
          violations.push(`Skyline "${z.name}" contains forbidden ground-level props`);
        if (s.skylineElevationY >= -20)
          violations.push(`Skyline "${z.name}" towers should drop well below viaduct deck`);
        break;
    }
  }

  return { valid: violations.length === 0, violations };
}
