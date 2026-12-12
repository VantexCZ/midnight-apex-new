import {
  cancelLaneChange,
  computeRecommendedEscapeLane,
  enforceTrafficCorridorSafety,
  wouldPreservePassableCorridor,
} from './corridorGuard';
import { getZoneAtDistance, sampleHighwayCurvature, type CurvatureSample } from './generator';

const _simCurveScratch: CurvatureSample = { curvature: 0, lateralOffset: 0 };
import {
  advanceMissionProgress,
  generateMission,
  getHighSpeedMissionThreshold,
} from './missions';
import {
  RIVAL_APPROACH_SPEED_DELTA_MS,
  RIVAL_APPROACH_START_Z,
  RIVAL_INTRO_LOCK_SECONDS,
  RIVAL_INTRO_STOP_Z,
  RIVAL_LOSE_GAP_METERS,
  RIVAL_PREFETCH_LEAD_METERS,
  RIVAL_REPEAT_INTERVAL_M,
  RIVAL_WIN_GAP_METERS,
  getNextRivalTriggerDistance,
  pickFallbackRival,
} from './rivalDirector';
import {
  ALL_CAR_IDS,
  computeEffectiveCarSpec,
  loadGarageTuning,
} from './tuning';
import {
  computeTrafficDensityProfile,
  pickTrafficTypeFromProfile,
  type TrafficDensityProfile,
} from './trafficDirector';
import type {
  ActiveMission,
  BestRecords,
  CameraMode,
  CarId,
  CarSpec,
  CoinEntity,
  GameState,
  GarageTuningMap,
  InputIntent,
  LeaderboardEntry,
  MissionType,
  NearMissEvent,
  NearMissTier,
  PlayerState,
  QualityPreset,
  RivalEntity,
  RivalProfile,
  RunStats,
  SimTickEvents,
  TimeOfDay,
  TouchControlMode,
  TrafficEntity,
  TrafficMode,
  TrafficVehicleType,
  UpcomingSpeedTrap,
} from './types';

export const LANE_COUNT = 4;
export const LANE_WIDTH = 3.7;
export const ROAD_WIDTH = LANE_COUNT * LANE_WIDTH; // 14.8m
export const ROAD_HALF_WIDTH = ROAD_WIDTH / 2; // 7.4m
export const LANE_CENTERS: readonly number[] = [-5.55, -1.85, 1.85, 5.55];

export const PLAYER_HALF_WIDTH = 0.98;
export const PLAYER_HALF_LENGTH = 2.32;
export const PLAYER_MAX_X = ROAD_HALF_WIDTH - PLAYER_HALF_WIDTH - 0.08; // 6.34m

export const MAX_MULTIPLIER = 50;
export const OVERDRIVE_CHAIN_THRESHOLD = 5;
export const STORAGE_KEY = 'midnight_max_records_v1';
export const LEADERBOARD_KEY = 'midnight_max_leaderboard_v1';
export const STORAGE_KEY_COINS = 'midnight_max_coins_v1';
export const STORAGE_KEY_CARS = 'midnight_max_unlocked_cars_v1';
export const STORAGE_KEY_SELECTED_CAR = 'midnight_max_selected_car_v1';
export const MAX_LEADERBOARD_ENTRIES = 10;
export const STORAGE_KEY_SETTINGS = 'midnight_max_settings_v1';

export interface PersistentSettings {
  quality: QualityPreset;
  timeOfDay: TimeOfDay;
  carColor: 'default' | 'gold' | 'crimson' | 'white';
  cameraMode: CameraMode;
  muted: boolean;
  sfxVolume: number;
  showFps: boolean;
  trafficMode: TrafficMode;
  musicEnabled: boolean;
  musicVolume: number;
  touchControlMode: TouchControlMode;
  touchSensitivity: number;
}

export const DEFAULT_SETTINGS: PersistentSettings = {
  quality: 'high',
  timeOfDay: 'midnight',
  carColor: 'default',
  cameraMode: 'chase',
  muted: false,
  sfxVolume: 0.85,
  showFps: false,
  trafficMode: 'one_way',
  musicEnabled: true,
  musicVolume: 0.85,
  touchControlMode: 'drag',
  touchSensitivity: 1.15,
};

export function loadSettings(storage?: Pick<Storage, 'getItem'> | null): PersistentSettings {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return { ...DEFAULT_SETTINGS };
    const raw = store.getItem(STORAGE_KEY_SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      quality: parsed.quality === 'smooth' || parsed.quality === 'high' || parsed.quality === 'ultra' ? parsed.quality : DEFAULT_SETTINGS.quality,
      timeOfDay: parsed.timeOfDay === 'sunset' || parsed.timeOfDay === 'midnight' ? parsed.timeOfDay : DEFAULT_SETTINGS.timeOfDay,
      carColor: parsed.carColor === 'gold' || parsed.carColor === 'crimson' || parsed.carColor === 'white' || parsed.carColor === 'default' ? parsed.carColor : DEFAULT_SETTINGS.carColor,
      cameraMode: parsed.cameraMode === 'hood' || parsed.cameraMode === 'bumper' || parsed.cameraMode === 'drone' || parsed.cameraMode === 'chase' ? parsed.cameraMode : DEFAULT_SETTINGS.cameraMode,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
      sfxVolume:
        typeof parsed.sfxVolume === 'number' && Number.isFinite(parsed.sfxVolume)
          ? Math.max(0, Math.min(1, parsed.sfxVolume))
          : DEFAULT_SETTINGS.sfxVolume,
      showFps: typeof parsed.showFps === 'boolean' ? parsed.showFps : DEFAULT_SETTINGS.showFps,
      trafficMode: parsed.trafficMode === 'two_way' || parsed.trafficMode === 'one_way' ? parsed.trafficMode : DEFAULT_SETTINGS.trafficMode,
      musicEnabled: typeof parsed.musicEnabled === 'boolean' ? parsed.musicEnabled : DEFAULT_SETTINGS.musicEnabled,
      musicVolume:
        typeof parsed.musicVolume === 'number' && Number.isFinite(parsed.musicVolume)
          ? Math.max(0, Math.min(1, parsed.musicVolume))
          : DEFAULT_SETTINGS.musicVolume,
      touchControlMode: parsed.touchControlMode === 'buttons' ? 'buttons' : DEFAULT_SETTINGS.touchControlMode,
      touchSensitivity:
        typeof parsed.touchSensitivity === 'number' && Number.isFinite(parsed.touchSensitivity)
          ? Math.max(0.6, Math.min(1.8, parsed.touchSensitivity))
          : DEFAULT_SETTINGS.touchSensitivity,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Partial<PersistentSettings>, storage?: Pick<Storage, 'getItem' | 'setItem'> | null): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return;
    const current = loadSettings(store);
    const updated = { ...current, ...settings };
    store.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(updated));
  } catch {
    // Ignore storage quota
  }
}

export const CAR_CATALOG: Record<CarId, CarSpec> = {
  apex_gtr: {
    id: 'apex_gtr',
    name: 'APEX GT-R',
    subtitle: 'Track-Tuned Prototype',
    price: 0,
    topSpeedKmh: 382,
    handling: 8,
    acceleration: 8,
    nitroPower: 8,
    perkName: 'Apex Momentum',
    perkDescription: 'Multiplier gains build up 15% faster during near-miss streaks.',
    perkIcon: '⚡',
    accentColor: '#38bdf8',
  },
  phantom_hyperion: {
    id: 'phantom_hyperion',
    name: 'PHANTOM HYPERION',
    subtitle: 'Cybernetic Low-Drag Wedge',
    price: 850,
    topSpeedKmh: 408,
    handling: 9,
    acceleration: 9,
    nitroPower: 9,
    perkName: 'Magnetic Collector',
    perkDescription: 'Electro-magnetic field draws in road coins from up to 5.5m away.',
    perkIcon: '🧲',
    accentColor: '#c084fc',
  },
  titan_vulcan: {
    id: 'titan_vulcan',
    name: 'TITAN VULCAN',
    subtitle: 'Reinforced GT Heavyweight',
    price: 2400,
    topSpeedKmh: 396,
    handling: 6,
    acceleration: 10,
    nitroPower: 10,
    perkName: 'Kinetic Aegis & Double Loot',
    perkDescription: 'Shield absorbs 1 collision (recharges every 2 km) + collects 2x coins per pickup!',
    perkIcon: '🛡️',
    accentColor: '#f97316',
  },
  spectre_v12: {
    id: 'spectre_v12',
    name: 'SPECTRE V12',
    subtitle: 'Aero-Draft V12 Hypercar',
    price: 5500,
    topSpeedKmh: 422,
    handling: 10,
    acceleration: 9,
    nitroPower: 9,
    perkName: 'Slipstream Overcharge',
    perkDescription: 'Charges aerodynamic slipstream 2x faster & extends Slingshot speed bursts by 50%!',
    perkIcon: '💨',
    accentColor: '#10b981',
  },
  valkyrie_xr: {
    id: 'valkyrie_xr',
    name: 'VALKYRIE X-R',
    subtitle: 'Cryo-Turbine Track Hypercar',
    price: 12000,
    topSpeedKmh: 434,
    handling: 9,
    acceleration: 10,
    nitroPower: 10,
    perkName: 'Overdrive Reactor',
    perkDescription: 'Ignites APEX OVERDRIVE at 3 near-misses, cuts NOS burn by 25% & grants +15% NOS on INSANE passes!',
    perkIcon: '🔥',
    accentColor: '#f43f5e',
  },
};

export function loadTotalCoins(storage?: Pick<Storage, 'getItem'> | null): number {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return 0;
    const raw = store.getItem(STORAGE_KEY_COINS);
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function saveTotalCoins(coins: number, storage?: Pick<Storage, 'setItem'> | null): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return false;
    store.setItem(STORAGE_KEY_COINS, String(Math.max(0, Math.round(coins))));
    return true;
  } catch {
    return false;
  }
}

export function addTotalCoins(
  amount: number,
  storage?: (Pick<Storage, 'getItem'> & Pick<Storage, 'setItem'>) | null,
): number {
  const current = loadTotalCoins(storage);
  const updated = current + Math.max(0, Math.round(amount));
  saveTotalCoins(updated, storage);
  return updated;
}

export function loadUnlockedCars(storage?: Pick<Storage, 'getItem'> | null): CarId[] {
  const fallback: CarId[] = ['apex_gtr'];
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return fallback;
    const raw = store.getItem(STORAGE_KEY_CARS);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    const valid = parsed.filter((id): id is CarId => ALL_CAR_IDS.includes(id));
    return [...new Set([...fallback, ...valid])];
  } catch {
    return fallback;
  }
}

export function saveUnlockedCars(cars: CarId[], storage?: Pick<Storage, 'setItem'> | null): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return false;
    store.setItem(STORAGE_KEY_CARS, JSON.stringify(cars));
    return true;
  } catch {
    return false;
  }
}

export function loadSelectedCar(storage?: Pick<Storage, 'getItem'> | null): CarId {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return 'apex_gtr';
    const raw = store.getItem(STORAGE_KEY_SELECTED_CAR);
    return loadUnlockedCars(store).find(id => id === raw) ?? 'apex_gtr';
  } catch {
    return 'apex_gtr';
  }
}

export function saveSelectedCar(carId: CarId, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return;
    store.setItem(STORAGE_KEY_SELECTED_CAR, carId);
  } catch {
    // Ignore storage quota
  }
}

export function buyCar(
  carId: CarId,
  storage?: (Pick<Storage, 'getItem'> & Pick<Storage, 'setItem'>) | null,
): { success: boolean; coinsRemaining: number } {
  const spec = CAR_CATALOG[carId];
  if (!spec) return { success: false, coinsRemaining: loadTotalCoins(storage) };
  const unlocked = loadUnlockedCars(storage);
  if (unlocked.includes(carId)) {
    saveSelectedCar(carId, storage);
    return { success: true, coinsRemaining: loadTotalCoins(storage) };
  }
  const total = loadTotalCoins(storage);
  if (total < spec.price) {
    return { success: false, coinsRemaining: total };
  }
  const remaining = total - spec.price;
  if (!saveTotalCoins(remaining, storage)) return { success: false, coinsRemaining: total };
  if (!saveUnlockedCars([...unlocked, carId], storage)) {
    saveTotalCoins(total, storage);
    return { success: false, coinsRemaining: loadTotalCoins(storage) };
  }
  saveSelectedCar(carId, storage);
  return { success: true, coinsRemaining: remaining };
}

export interface VehicleSpec {
  type: TrafficVehicleType;
  halfWidth: number;
  halfLength: number;
  height: number;
  minSpeedKmh: number;
  maxSpeedKmh: number;
  weight: number;
}

export const VEHICLE_SPECS: Record<TrafficVehicleType, VehicleSpec> = {
  sedan: {
    type: 'sedan',
    halfWidth: 0.94,
    halfLength: 2.35,
    height: 1.42,
    minSpeedKmh: 96,
    maxSpeedKmh: 126,
    weight: 0.36,
  },
  suv: {
    type: 'suv',
    halfWidth: 1.04,
    halfLength: 2.48,
    height: 1.76,
    minSpeedKmh: 92,
    maxSpeedKmh: 118,
    weight: 0.24,
  },
  van: {
    type: 'van',
    halfWidth: 1.05,
    halfLength: 2.75,
    height: 2.26,
    minSpeedKmh: 84,
    maxSpeedKmh: 110,
    weight: 0.14,
  },
  sports: {
    type: 'sports',
    halfWidth: 0.98,
    halfLength: 2.28,
    height: 1.24,
    minSpeedKmh: 118,
    maxSpeedKmh: 152,
    weight: 0.17,
  },
  truck: {
    type: 'truck',
    halfWidth: 1.22,
    halfLength: 4.35,
    height: 2.95,
    minSpeedKmh: 76,
    maxSpeedKmh: 96,
    weight: 0.13,
  },
  motorcycle: {
    type: 'motorcycle',
    halfWidth: 0.42,
    halfLength: 1.12,
    height: 1.18,
    minSpeedKmh: 128,
    maxSpeedKmh: 198,
    weight: 0.11,
  },
  supercar: {
    type: 'supercar',
    halfWidth: 1.04,
    halfLength: 2.38,
    height: 1.12,
    minSpeedKmh: 148,
    maxSpeedKmh: 196,
    weight: 0.10,
  },
};

const GEAR_SPEED_THRESHOLDS_KMH = [0, 74, 126, 178, 228, 278, 336, 445];

export function computeGearAndRpm(speedKmh: number): { gear: number; rpm: number } {
  const clamped = Math.max(0, speedKmh);
  let gear = 1;
  for (let i = 1; i < GEAR_SPEED_THRESHOLDS_KMH.length - 1; i++) {
    if (clamped >= GEAR_SPEED_THRESHOLDS_KMH[i]) {
      gear = i + 1;
    }
  }
  const low = GEAR_SPEED_THRESHOLDS_KMH[gear - 1];
  const high = GEAR_SPEED_THRESHOLDS_KMH[gear];
  const span = Math.max(1, high - low);
  const raw = (clamped - low) / span;
  const rpm = Math.max(0.22, Math.min(0.99, 0.28 + raw * 0.71));
  return { gear, rpm };
}

export function evaluateNearMissTier(gapMeters: number): {
  tier: NearMissTier;
  multBonus: number;
  basePoints: number;
  nitrousRefill: number;
  slowMoDuration: number;
  brushSparks: boolean;
} | null {
  if (gapMeters > 1.55) return null;
  if (gapMeters <= 0.45) {
    return {
      tier: 'INSANE',
      multBonus: 3,
      basePoints: 650,
      nitrousRefill: 28,
      slowMoDuration: 0.14,
      brushSparks: gapMeters <= 0.26,
    };
  }
  if (gapMeters <= 0.92) {
    return {
      tier: 'RAZOR EDGE',
      multBonus: 2,
      basePoints: 380,
      nitrousRefill: 20,
      slowMoDuration: 0.1,
      brushSparks: false,
    };
  }
  return {
    tier: 'CLOSE CALL',
    multBonus: 1,
    basePoints: 200,
    nitrousRefill: 14,
    slowMoDuration: 0.065,
    brushSparks: false,
  };
}

export function loadBestRecords(storage?: Pick<Storage, 'getItem'> | null): BestRecords {
  const fallback: BestRecords = { bestScore: 0, topSpeed: 0, longestChain: 0 };
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return fallback;
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<BestRecords>;
    const result: BestRecords = {
      bestScore: typeof parsed.bestScore === 'number' && Number.isFinite(parsed.bestScore) ? Math.max(0, Math.round(parsed.bestScore)) : 0,
      topSpeed: typeof parsed.topSpeed === 'number' && Number.isFinite(parsed.topSpeed) ? Math.max(0, Math.round(parsed.topSpeed)) : 0,
      longestChain: typeof parsed.longestChain === 'number' && Number.isFinite(parsed.longestChain) ? Math.max(0, Math.round(parsed.longestChain)) : 0,
    };
    if (
      typeof parsed.rivalsDefeated === 'number' &&
      Number.isFinite(parsed.rivalsDefeated) &&
      parsed.rivalsDefeated > 0
    ) {
      result.rivalsDefeated = Math.round(parsed.rivalsDefeated);
    }
    return result;
  } catch {
    return fallback;
  }
}

export function saveBestRecords(
  records: BestRecords,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return;
    store.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function loadLeaderboard(storage?: Pick<Storage, 'getItem'> | null): LeaderboardEntry[] {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return [];
    const raw = store.getItem(LEADERBOARD_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LeaderboardEntry[];
    if (!Array.isArray(parsed)) return [];
    const nonnegative = (n: number) => Number.isFinite(n) && n >= 0 ? n : 0;
    return parsed
      .filter(e => e && Number.isFinite(e.score) && e.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_LEADERBOARD_ENTRIES)
      .map(e => ({
        score: e.score,
        topSpeed: nonnegative(e.topSpeed),
        longestChain: nonnegative(e.longestChain),
        distanceKm: nonnegative(e.distanceKm),
        nearMissCount: nonnegative(e.nearMissCount),
        maxMultiplier: Math.max(1, nonnegative(e.maxMultiplier)),
        ...(e.rivalsDefeated && nonnegative(e.rivalsDefeated) ? { rivalsDefeated: e.rivalsDefeated } : {}),
        date: typeof e.date === 'string' ? e.date : '',
      }));
  } catch {
    return [];
  }
}

export function saveLeaderboard(
  entries: LeaderboardEntry[],
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return;
    store.setItem(LEADERBOARD_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage errors
  }
}

export function addLeaderboardEntry(run: RunStats): LeaderboardEntry[] {
  const existing = loadLeaderboard();
  const entry: LeaderboardEntry = {
    score: run.score,
    topSpeed: run.topSpeed,
    longestChain: run.longestChain,
    distanceKm: run.distanceKm,
    nearMissCount: run.nearMissCount,
    maxMultiplier: run.maxMultiplier,
    ...(run.rivalsDefeated > 0 ? { rivalsDefeated: run.rivalsDefeated } : {}),
    date: new Date().toISOString(),
  };
  const updated = [...existing, entry]
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_LEADERBOARD_ENTRIES);
  saveLeaderboard(updated);
  return updated;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

// Minimum lateral separation during the part of this frame spent inside
// the longitudinal hitbox. Both axes must overlap at the same instant.
function sweptSeparation(
  x0: number, x1: number, z0: number, z1: number, halfLength: number,
): number {
  if (Math.min(z0, z1) > halfLength || Math.max(z0, z1) < -halfLength) return Infinity;
  const dz = z1 - z0;
  let start = 0;
  let end = 1;
  if (dz !== 0) {
    const a = (-halfLength - z0) / dz;
    const b = (halfLength - z0) / dz;
    start = Math.max(0, Math.min(a, b));
    end = Math.min(1, Math.max(a, b));
  }
  const first = x0 + (x1 - x0) * start;
  const last = x0 + (x1 - x0) * end;
  return first * last <= 0 ? 0 : Math.min(Math.abs(first), Math.abs(last));
}

export class RaceSimulation {
  public state: GameState = 'title';
  public player: PlayerState;
  public traffic: TrafficEntity[] = [];
  public coins: CoinEntity[] = [];
  public coinsCollectedInRun = 0;
  private coinsQueuedInRun = 0;
  // Keep failed deposits in memory across restarts until storage accepts them.
  private pendingDeposit = 0;
  public selectedCar: CarId = loadSelectedCar();
  public shieldActive = false;
  private coinSpawnTimer = 0;
  private nextCoinId = 1;

  public score = 0;
  public multiplier = 1;
  public maxMultiplier = 1;
  public comboTimer = 0; // 0..1 normalized
  public nearMissChain = 0;
  public longestChain = 0;
  public nearMissCount = 0;
  public topSpeedKmh = 0;
  public distanceMeters = 0;
  public elapsedPlayTime = 0;
  public apexOverdrive = false;
  public overdriveIntensity = 0; // 0..1 smoothed for visuals
  public timeScale = 1;
  public slowMoTimer = 0;
  public slowMoTarget = 1;
  public crashing = false;
  public crashTimer = 0;
  public cameraTrauma = 0;
  public records: BestRecords;
  public lastRun: RunStats | null = null;

  public checkpointCount = 0;
  public slingshotCount = 0;
  public speedTrapsCleared = 0;
  public speedTrapIndex = 0;
  public nextSpeedTrapMeters = 1500;
  private nextCheckpointMeters = 1000;
  private shieldRechargeAtMeters: number | null = null;
  private nearMissStreakTimes: number[] = []; // timestamps (elapsedPlayTime) of recent near-misses
  private streakTierAwarded = 0;
  private draftingCarId: number | null = null;

  // 1v1 Street Rival Outrun state
  public activeRival: RivalEntity | null = null;
  public rivalEncountersCompleted = 0;
  public rivalsDefeated = 0;
  public nextRivalTriggerMeters = getNextRivalTriggerDistance(0);
  private bufferedRivalProfile: RivalProfile | null = null;
  private rivalPrefetchTargetMeters = -1;
  private rivalApproachSide: -1 | 1 = 1;

  // Expansion: Two-Way Oncoming Traffic, Live Highway Contracts & Garage Tuning
  public trafficMode: TrafficMode = 'one_way';
  public garageTuning: GarageTuningMap = loadGarageTuning();
  public activeMission: ActiveMission | null = null;
  public missionsCompleted = 0;
  public inOncomingLane = false;
  public oncomingDistanceMeters = 0;
  private missionIndex = 0;
  private missionCooldownTimer = 0;
  private lastMissionType: MissionType | null = null;

  private nextEntityId = 1;
  private nextEventId = 1;
  private spawnCooldown = 0;
  private rngState = 133791;
  private wasNitrousActive = false;

  constructor(records?: BestRecords, seed = 420719) {
    this.records = records ?? loadBestRecords();
    this.rngState = seed >>> 0 || 1;
    this.player = this.createInitialPlayer();
    this.seedTitleTraffic();
  }

  public getEffectiveCarSpec(carId: CarId = this.selectedCar): CarSpec {
    const base = CAR_CATALOG[carId] ?? CAR_CATALOG.apex_gtr;
    return computeEffectiveCarSpec(base, this.garageTuning[carId]);
  }

  public setGarageTuning(tuning: GarageTuningMap): void {
    this.garageTuning = tuning;
  }

  public setTrafficMode(mode: TrafficMode): void {
    const prev = this.trafficMode;
    this.trafficMode = mode;
    if (this.state === 'title') {
      const safeLane = mode === 'two_way' ? 2 : 1;
      this.player.x = LANE_CENTERS[safeLane];
      this.seedTitleTraffic();
      this.inOncomingLane = false;
      return;
    }

    if (prev !== mode) {
      // Normalize existing left-lane traffic so opposing cars never pass through each other after a mid-run toggle
      for (let i = this.traffic.length - 1; i >= 0; i--) {
        const car = this.traffic[i];
        if (car.crashed) continue;
        if (mode === 'one_way') {
          if (car.direction === -1) {
            if (car.z > -42) {
              // Remove close-range oncoming cars safely so they don't suddenly snap direction right in front of the player
              this.traffic.splice(i, 1);
            } else {
              car.direction = 1;
              car.speedMs = Math.max(24, Math.min(44, car.speedMs));
            }
          }
        } else if (car.lane < 2) {
          // Switching into two_way: abort cross-centerline lane changes and convert distant left-lane traffic cleanly
          if (car.z > -58) {
            this.traffic.splice(i, 1);
          } else {
            car.direction = -1;
            cancelLaneChange(car);
            car.speedMs = Math.max(22, Math.min(34, car.speedMs));
          }
        } else if (car.targetLane < 2) {
          // Right-lane car was blinking into lanes 0-1; keep it on the same-direction side
          cancelLaneChange(car);
        }
      }

      this.inOncomingLane = mode === 'two_way' && this.player.x < -0.25;

      // Replace an impossible oncoming_distance contract immediately if the player switches to one_way mid-run
      if (mode === 'one_way' && this.activeMission?.type === 'oncoming_distance') {
        this.activeMission = generateMission(
          this.missionIndex,
          mode,
          this.getEffectiveCarSpec().topSpeedKmh,
          () => this.missionRand(),
          'oncoming_distance',
        );
        this.lastMissionType = this.activeMission.type;
      }
    }
  }

  private missionRngState = 0x51a7c3f1;

  private rand(): number {
    // Mulberry32 deterministic PRNG
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private missionRand(): number {
    this.missionRngState = (this.missionRngState + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.missionRngState ^ (this.missionRngState >>> 15), 1 | this.missionRngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private createInitialPlayer(): PlayerState {
    const startSpeedKmh = 162;
    const { gear, rpm } = computeGearAndRpm(startSpeedKmh);
    const startLane = this.trafficMode === 'two_way' ? 2 : 1;
    return {
      x: LANE_CENTERS[startLane],
      vx: 0,
      z: 0,
      speedMs: startSpeedKmh / 3.6,
      speedKmh: startSpeedKmh,
      roll: 0,
      yaw: 0,
      pitch: 0,
      gear,
      rpm,
      nitrous: 100,
      nitrousActive: false,
      braking: false,
      slipstream: 0,
      slingshotTimer: 0,
      scrapingSide: 0,
      backfireTimer: 0,
      crashSpinVel: 0,
      crashYaw: 0,
      crashVx: 0,
    };
  }

  public seedTitleTraffic(): void {
    this.traffic = [];
    // Populate scenic traffic leaving player's showcase lane clear (lane 2 in two-way, lane 1 in one-way)
    const preset: Array<{ lane: number; z: number; type: TrafficVehicleType }> =
      this.trafficMode === 'two_way'
        ? [
            { lane: 3, z: -56, type: 'sports' },
            { lane: 1, z: -98, type: 'sedan' },
            { lane: 0, z: -154, type: 'suv' },
            { lane: 3, z: -195, type: 'sedan' },
            { lane: 1, z: -248, type: 'sports' },
          ]
        : [
            { lane: 2, z: -48, type: 'sports' },
            { lane: 0, z: -76, type: 'sedan' },
            { lane: 3, z: -112, type: 'suv' },
            { lane: 0, z: -158, type: 'truck' },
            { lane: 2, z: -195, type: 'sedan' },
            { lane: 3, z: -245, type: 'sports' },
          ];
    for (const item of preset) {
      this.traffic.push(this.createTrafficVehicle(item.type, item.lane, item.z));
    }
  }

  public bankPendingRunCoins(
    storage?: (Pick<Storage, 'getItem'> & Pick<Storage, 'setItem'>) | null,
  ): number {
    this.pendingDeposit += Math.max(0, this.coinsCollectedInRun - this.coinsQueuedInRun);
    this.coinsQueuedInRun = this.coinsCollectedInRun;
    if (this.pendingDeposit === 0) return 0;
    const deposit = this.pendingDeposit;
    if (!saveTotalCoins(loadTotalCoins(storage) + deposit, storage)) return 0;
    this.pendingDeposit = 0;
    return deposit;
  }

  public startRun(carId?: CarId): void {
    // Bank any earned coins if restarting mid-run so players never lose collected coins or rival bounties
    this.bankPendingRunCoins();

    this.state = 'playing';
    this.player = this.createInitialPlayer();
    this.score = 0;
    this.multiplier = 1;
    this.maxMultiplier = 1;
    this.comboTimer = 0;
    this.nearMissChain = 0;
    this.longestChain = 0;
    this.nearMissCount = 0;
    this.topSpeedKmh = Math.round(this.player.speedKmh);
    this.distanceMeters = 0;
    this.elapsedPlayTime = 0;
    this.apexOverdrive = false;
    this.overdriveIntensity = 0;
    this.timeScale = 1;
    this.slowMoTimer = 0;
    this.slowMoTarget = 1;
    this.crashing = false;
    this.crashTimer = 0;
    this.cameraTrauma = 0;
    this.wasNitrousActive = false;
    this.lastRun = null;
    this.spawnCooldown = 0.65;
    this.coins = [];
    this.coinsCollectedInRun = 0;
    this.coinsQueuedInRun = 0;
    this.selectedCar = carId ?? loadSelectedCar();
    this.shieldActive = this.selectedCar === 'titan_vulcan';
    this.shieldRechargeAtMeters = null;
    this.coinSpawnTimer = 0.8;
    this.checkpointCount = 0;
    this.slingshotCount = 0;
    this.speedTrapsCleared = 0;
    this.speedTrapIndex = 0;
    this.nextSpeedTrapMeters = 1500;
    this.nextCheckpointMeters = 1000;
    this.nearMissStreakTimes = [];
    this.streakTierAwarded = 0;
    this.draftingCarId = null;
    this.activeRival = null;
    this.rivalEncountersCompleted = 0;
    this.rivalsDefeated = 0;
    this.nextRivalTriggerMeters = getNextRivalTriggerDistance(0);
    this.bufferedRivalProfile = null;
    this.rivalPrefetchTargetMeters = -1;
    this.rivalApproachSide = 1;
    this.inOncomingLane = false;
    this.oncomingDistanceMeters = 0;
    this.missionsCompleted = 0;
    this.missionIndex = 0;
    this.missionCooldownTimer = 0;
    this.lastMissionType = null;
    this.missionRngState = (this.rngState ^ 0x9e3779b9) >>> 0;
    const effSpec = this.getEffectiveCarSpec(this.selectedCar);
    this.activeMission = generateMission(
      this.missionIndex,
      this.trafficMode,
      effSpec.topSpeedKmh,
      () => this.missionRand(),
      null,
    );

    // Seed an inviting opening traffic pack: player's starting lane is completely open for >5 seconds!
    this.traffic = [];
    const openingPack: Array<{ lane: number; z: number; type: TrafficVehicleType }> =
      this.trafficMode === 'two_way'
        ? [
            { lane: 3, z: -86, type: 'sports' },
            { lane: 1, z: -140, type: 'sedan' },
            { lane: 0, z: -210, type: 'suv' },
            { lane: 3, z: -230, type: 'sedan' },
            { lane: 1, z: -290, type: 'sports' },
          ]
        : [
            { lane: 2, z: -82, type: 'sports' },
            { lane: 0, z: -112, type: 'sedan' },
            { lane: 3, z: -148, type: 'suv' },
            { lane: 0, z: -190, type: 'truck' },
            { lane: 2, z: -225, type: 'sedan' },
            { lane: 3, z: -268, type: 'sports' },
          ];
    for (const item of openingPack) {
      this.traffic.push(this.createTrafficVehicle(item.type, item.lane, item.z));
    }
  }

  public setBufferedRivalProfile(profile: RivalProfile | null): void {
    this.bufferedRivalProfile = profile;
  }

  public hasBufferedRivalProfile(): boolean {
    return this.bufferedRivalProfile !== null;
  }

  private pickAdjacentOpenLaneForRival(
    referenceZ: number,
    sideLock?: -1 | 1,
    fallbackLane?: number,
  ): number {
    // Prefer an adjacent lane right next to the player that is clear of traffic near referenceZ
    let playerLane = 1;
    let bestDist = Infinity;
    for (let i = 0; i < LANE_COUNT; i++) {
      const d = Math.abs(this.player.x - LANE_CENTERS[i]);
      if (d < bestDist) {
        bestDist = d;
        playerLane = i;
      }
    }

    const candidates: number[] = [];
    if (playerLane + 1 < LANE_COUNT) candidates.push(playerLane + 1);
    if (playerLane - 1 >= 0) candidates.push(playerLane - 1);
    for (let i = 0; i < LANE_COUNT; i++) {
      if (i !== playerLane && !candidates.includes(i)) candidates.push(i);
    }

    const filtered = sideLock
      ? candidates.filter((lane) =>
          sideLock === 1
            ? LANE_CENTERS[lane] > this.player.x + 1.2
            : LANE_CENTERS[lane] < this.player.x - 1.2,
        )
      : candidates;

    if (filtered.length === 0 && fallbackLane !== undefined) {
      return fallbackLane;
    }

    const prioritized =
      this.trafficMode === 'two_way'
        ? [...filtered].sort((a, b) => {
            const aRight = a >= 2 ? 0 : 1;
            const bRight = b >= 2 ? 0 : 1;
            return aRight - bRight;
          })
        : filtered;

    for (const lane of prioritized) {
      let clear = true;
      for (const car of this.traffic) {
        if (car.crashed) continue;
        if (car.lane === lane || car.targetLane === lane) {
          const clearance = car.direction === -1 ? 65 : 26;
          if (Math.abs(car.z - referenceZ) < clearance) {
            clear = false;
            break;
          }
        }
      }
      if (clear) return lane;
    }

    return prioritized[0] ?? fallbackLane ?? (playerLane === 0 ? 1 : 0);
  }

  public triggerRivalEncounter(profileOverride?: RivalProfile): RivalEntity {
    const profile =
      profileOverride ??
      this.bufferedRivalProfile ??
      pickFallbackRival(this.rivalEncountersCompleted);
    this.bufferedRivalProfile = null;

    const lane = this.pickAdjacentOpenLaneForRival(RIVAL_APPROACH_START_Z);
    this.rivalApproachSide = LANE_CENTERS[lane] >= this.player.x ? 1 : -1;
    const rival: RivalEntity = {
      id: this.nextEntityId++,
      profile,
      phase: 'approaching',
      lane,
      targetLane: lane,
      x: LANE_CENTERS[lane],
      z: RIVAL_APPROACH_START_Z,
      speedMs: this.player.speedMs + RIVAL_APPROACH_SPEED_DELTA_MS,
      halfWidth: 1.04,
      halfLength: 2.46,
      yaw: 0,
      roll: 0,
      introLockRemaining: 0,
      gapMeters: RIVAL_APPROACH_START_Z,
      laneSwitchCooldown: 0.25,
    };
    this.activeRival = rival;
    return rival;
  }

  public acceptRivalChallenge(force = false): boolean {
    if (this.state !== 'rival_intro' || !this.activeRival) {
      return false;
    }
    if (!force && this.activeRival.introLockRemaining > 0) {
      return false;
    }
    this.state = 'playing';
    this.activeRival.phase = 'racing';
    this.activeRival.lane = this.activeRival.targetLane;
    this.activeRival.introLockRemaining = 0;
    // Give the rival an assertive launch pace just above player's current speed so the duel is immediately tense
    this.activeRival.speedMs = Math.max(this.player.speedMs + 5.5, 246 / 3.6);
    this.activeRival.laneSwitchCooldown = 0.2;
    return true;
  }

  public pause(): void {
    if (this.state === 'playing' && !this.crashing) {
      this.state = 'paused';
    }
  }

  public resume(): void {
    if (this.state === 'paused') {
      this.state = 'playing';
    }
  }

  public returnToTitle(
    storage?: (Pick<Storage, 'getItem'> & Pick<Storage, 'setItem'>) | null,
  ): void {
    // Bank any unbanked coins collected before returning to Garage/Title
    this.bankPendingRunCoins(storage);
    this.state = 'title';
    this.crashing = false;
    this.crashTimer = 0;
    this.timeScale = 1;
    this.slowMoTimer = 0;
    this.slowMoTarget = 1;
    this.cameraTrauma = 0;
    this.wasNitrousActive = false;
    this.score = 0;
    this.multiplier = 1;
    this.maxMultiplier = 1;
    this.comboTimer = 0;
    this.nearMissChain = 0;
    this.longestChain = 0;
    this.nearMissCount = 0;
    this.distanceMeters = 0;
    this.elapsedPlayTime = 0;
    this.apexOverdrive = false;
    this.overdriveIntensity = 0;
    this.coins = [];
    this.coinsCollectedInRun = 0;
    this.coinsQueuedInRun = 0;
    this.checkpointCount = 0;
    this.nextCheckpointMeters = 1000;
    this.slingshotCount = 0;
    this.speedTrapsCleared = 0;
    this.speedTrapIndex = 0;
    this.nextSpeedTrapMeters = 1500;
    this.nearMissStreakTimes = [];
    this.streakTierAwarded = 0;
    this.shieldActive = this.selectedCar === 'titan_vulcan';
    this.shieldRechargeAtMeters = null;
    this.rivalEncountersCompleted = 0;
    this.rivalsDefeated = 0;
    this.nextRivalTriggerMeters = getNextRivalTriggerDistance(0);
    this.draftingCarId = null;
    this.activeRival = null;
    this.bufferedRivalProfile = null;
    this.rivalPrefetchTargetMeters = -1;
    this.activeMission = null;
    this.missionsCompleted = 0;
    this.missionIndex = 0;
    this.missionCooldownTimer = 0;
    this.lastMissionType = null;
    this.inOncomingLane = false;
    this.oncomingDistanceMeters = 0;
    this.player = this.createInitialPlayer();
    this.topSpeedKmh = Math.round(this.player.speedKmh);
    this.seedTitleTraffic();
  }

  public createTrafficVehicle(
    type: TrafficVehicleType,
    lane: number,
    z: number,
    directionOverride?: 1 | -1,
  ): TrafficEntity {
    const spec = VEHICLE_SPECS[type];
    const direction: 1 | -1 =
      directionOverride ?? (this.trafficMode === 'two_way' && lane < 2 ? -1 : 1);
    const speedKmh =
      direction === -1
        ? 78 + this.rand() * 34 // Readable 78..112 km/h oncoming pace
        : spec.minSpeedKmh + this.rand() * (spec.maxSpeedKmh - spec.minSpeedKmh);
    return {
      id: this.nextEntityId++,
      type,
      lane,
      targetLane: lane,
      x: LANE_CENTERS[lane],
      z,
      speedMs: speedKmh / 3.6,
      direction,
      halfWidth: spec.halfWidth,
      halfLength: spec.halfLength,
      height: spec.height,
      colorIndex: Math.floor(this.rand() * 12),
      nearMissed: false,
      laneChangeTimer: 1.6 + this.rand() * 3.8,
      blinkerDir: 0,
      blinkerTime: 0,
      crashed: false,
      crashVx: 0,
      crashVz: 0,
      crashSpin: 0,
      yaw: 0,
    };
  }

  public getTrafficDensityProfile(): TrafficDensityProfile {
    return computeTrafficDensityProfile(this.distanceMeters, this.apexOverdrive);
  }

  public pickRandomVehicleType(profile?: TrafficDensityProfile): TrafficVehicleType {
    const activeProfile = profile ?? this.getTrafficDensityProfile();
    return pickTrafficTypeFromProfile(this.rand(), activeProfile);
  }

  public getSpeedTrapTargetKmh(trapIdx: number): number {
    const carSpec = this.getEffectiveCarSpec(this.selectedCar);
    const desired = 240 + trapIdx * 30;
    return Math.min(carSpec.topSpeedKmh - 22, desired);
  }

  public getUpcomingSpeedTrap(): UpcomingSpeedTrap | null {
    if (this.state !== 'playing') return null;
    const remaining = this.nextSpeedTrapMeters - this.distanceMeters;
    if (remaining <= 0 || remaining > 280) return null;
    return {
      distanceMeters: Math.ceil(remaining),
      targetKmh: this.getSpeedTrapTargetKmh(this.speedTrapIndex),
    };
  }

  public getShieldRechargeRemainingKm(): number | null {
    if (this.selectedCar !== 'titan_vulcan' || this.shieldActive) {
      return null;
    }
    const targetMeters =
      this.shieldRechargeAtMeters ?? (Math.floor(this.checkpointCount / 2) + 1) * 2000;
    return Math.max(0, (targetMeters - this.distanceMeters) / 1000);
  }

  public getRecommendedEscapeLane(): number {
    let playerLane = 1;
    let bestDist = Infinity;
    for (let i = 0; i < LANE_COUNT; i++) {
      const d = Math.abs(this.player.x - LANE_CENTERS[i]);
      if (d < bestDist) {
        bestDist = d;
        playerLane = i;
      }
    }
    return computeRecommendedEscapeLane(
      this.traffic,
      playerLane,
      135,
      this.trafficMode === 'two_way',
    );
  }

  public canSpawnInLane(lane: number, spawnZ: number, halfLength: number): boolean {
    return wouldPreservePassableCorridor(
      this.traffic,
      lane,
      spawnZ,
      halfLength,
      this.player.speedMs,
      -1,
      20,
    );
  }

  private trySpawnTraffic(
    safePlayerLaneOnly = false,
    profile?: TrafficDensityProfile,
    spawnZOverride?: number,
    excludeLane = -1,
  ): { lane: number; z: number } | null {
    const activeProfile = profile ?? this.getTrafficDensityProfile();
    const baseSpawnZ = spawnZOverride ?? -285 - this.rand() * 68;
    const type = this.pickRandomVehicleType(activeProfile);
    const spec = VEHICLE_SPECS[type];
    const safeLane = this.trafficMode === 'two_way' ? 2 : 1;

    // Try lanes in shuffled order
    const lanes = [0, 1, 2, 3];
    for (let i = lanes.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      const tmp = lanes[i];
      lanes[i] = lanes[j];
      lanes[j] = tmp;
    }

    for (const lane of lanes) {
      if (safePlayerLaneOnly && lane === safeLane) continue;
      if (lane === excludeLane) continue;
      const isOncoming = this.trafficMode === 'two_way' && lane < 2;
      // Give oncoming traffic extra horizon lead so xenon beams are readable well ahead
      const laneSpawnZ = isOncoming && spawnZOverride === undefined ? Math.min(baseSpawnZ, -315 - this.rand() * 55) : baseSpawnZ;
      if (this.canSpawnInLane(lane, laneSpawnZ, spec.halfLength + (isOncoming ? 4 : 0))) {
        const entity = this.createTrafficVehicle(type, lane, laneSpawnZ);
        // Scale same-direction traffic speed with distance progression; keep oncoming readable
        entity.speedMs *= isOncoming ? Math.min(1.12, activeProfile.speedMultiplier) : activeProfile.speedMultiplier;
        this.traffic.push(entity);
        return { lane, z: laneSpawnZ };
      }
    }
    return null;
  }

  public step(rawDt: number, input: InputIntent): SimTickEvents {
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
    const events: SimTickEvents = {
      nearMisses: [],
      gearShift: null,
      backfirePop: false,
      scrapeIntensity: 0,
      scrapeSide: 0,
      crashTriggered: false,
      crashPoint: null,
      gameOverTriggered: false,
      coinsCollectedCount: 0,
      shieldAbsorbed: false,
      shieldRecharged: false,
      slingshotTriggered: false,
      slingshotPoints: 0,
      checkpointReached: false,
      streakCallout: null,
      rivalPrefetchNeeded: false,
      rivalApproaching: null,
      rivalIntroTriggered: null,
      rivalOutcome: null,
      speedTrap: null,
      missionCompleted: null,
    };

    if (this.state === 'paused' || this.state === 'gameover') {
      return events;
    }

    // Freeze simulation during dramatic Rival Dossier intro; tick down 0.5s safety lock in real time
    if (this.state === 'rival_intro') {
      if (this.activeRival && this.activeRival.introLockRemaining > 0) {
        const realDt = Math.min(Math.max(rawDt, 0.0001), 1.0);
        this.activeRival.introLockRemaining = Math.max(0, this.activeRival.introLockRemaining - realDt);
      }
      return events;
    }

    // Smooth camera trauma decay in real time
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.65);

    // Smooth overdrive intensity transition
    this.overdriveIntensity = damp(
      this.overdriveIntensity,
      this.apexOverdrive ? 1 : 0,
      4.5,
      dt,
    );

    if (this.state === 'title') {
      this.stepTitleCruise(dt);
      return events;
    }

    // Active play or slow-motion crash beat
    if (this.crashing) {
      this.crashTimer -= dt;
      this.timeScale = damp(this.timeScale, 0.16, 12, dt);
      const simDt = dt * this.timeScale;

      this.player.speedMs = Math.max(12, this.player.speedMs * Math.exp(-2.8 * simDt));
      this.player.speedKmh = this.player.speedMs * 3.6;
      this.player.x = clamp(this.player.x + this.player.crashVx * simDt, -PLAYER_MAX_X, PLAYER_MAX_X);
      this.player.crashYaw += this.player.crashSpinVel * simDt;
      this.player.yaw = this.player.crashYaw;
      this.player.roll = damp(this.player.roll, 0.22 * Math.sign(this.player.crashSpinVel || 1), 6, dt);

      this.advanceTraffic(simDt, dt, false);
      if (this.activeRival) {
        this.activeRival.z += (this.player.speedMs - this.activeRival.speedMs) * simDt;
        this.activeRival.gapMeters = this.activeRival.z;
      }

      if (this.crashTimer <= 0) {
        this.finalizeGameOver();
        events.gameOverTriggered = true;
      }
      return events;
    }

    // Slow-mo near-miss micro-hitstop / impact feel
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - dt);
      this.timeScale = damp(this.timeScale, this.slowMoTarget, 24, dt);
    } else {
      this.timeScale = damp(this.timeScale, 1, 14, dt);
    }

    const simDt = dt * this.timeScale;
    this.elapsedPlayTime += simDt;

    const carSpec = this.getEffectiveCarSpec(this.selectedCar);
    const handlingScale = carSpec.handling / 8; // baseline 8 -> 1.0, scales with garage tuning
    const accelScale = carSpec.acceleration / 8;
    const nitroScale = carSpec.nitroPower / 8;
    const isSpectre = this.selectedCar === 'spectre_v12';
    const isValkyrie = this.selectedCar === 'valkyrie_xr';
    const wasAtRisk =
      this.trafficMode === 'two_way' &&
      this.player.x < -0.25 &&
      this.player.speedKmh >= 135;

    // 1. Tactical Braking, Slipstream Drafting, Nitrous & Forward Acceleration
    const isBraking = Boolean(input.brakeHeld);
    this.player.braking = isBraking;

    // Aerodynamic Slipstream detection (trailing behind a same-direction car, zero-alloc)
    let draftCandidateId: number | null = null;
    if (!isBraking && this.player.speedKmh >= 135) {
      let closestDist = 34;
      for (const car of this.traffic) {
        if (car.crashed || car.direction === -1) continue;
        // Negative z is ahead of the player
        const longitudinalGap = -car.z - (PLAYER_HALF_LENGTH + car.halfLength);
        if (longitudinalGap > 1.2 && longitudinalGap < closestDist) {
          const lateralDiff = Math.abs(this.player.x - car.x);
          if (lateralDiff < car.halfWidth + 0.42) {
            closestDist = longitudinalGap;
            draftCandidateId = car.id;
          }
        }
      }
      // Allow drafting behind an active racing Rival supercar too!
      if (this.activeRival && this.activeRival.phase === 'racing') {
        const r = this.activeRival;
        const longitudinalGap = -r.z - (PLAYER_HALF_LENGTH + r.halfLength);
        if (longitudinalGap > 1.2 && longitudinalGap < closestDist) {
          const lateralDiff = Math.abs(this.player.x - r.x);
          if (lateralDiff < r.halfWidth + 0.55) {
            closestDist = longitudinalGap;
            draftCandidateId = r.id;
          }
        }
      }
    }

    if (draftCandidateId !== null) {
      const chargeRate = 0.85 * (isSpectre ? 2 : 1);
      this.player.slipstream = Math.min(1, this.player.slipstream + chargeRate * simDt);
      this.draftingCarId = draftCandidateId;
    } else {
      // Trigger SLIPSTREAM SLINGSHOT when pulling out after sufficient draft charge
      const lead = this.draftingCarId === null ? null
        : this.activeRival?.id === this.draftingCarId ? this.activeRival
        : this.traffic.find(car => car.id === this.draftingCarId);
      const clearance = lead === this.activeRival ? 0.55 : 0.42;
      if (lead && Math.abs(lead.x - this.player.x) >= lead.halfWidth + clearance &&
          this.player.slipstream >= 0.45 && !isBraking) {
        this.player.slipstream = 0;
        const slingshotDuration = isSpectre ? 2.4 : 1.6;
        this.player.slingshotTimer = Math.max(this.player.slingshotTimer, slingshotDuration);
        this.player.nitrous = Math.min(100, this.player.nitrous + 15);
        const bonusPoints = Math.round(450 * this.multiplier * (this.apexOverdrive ? 1.5 : 1));
        this.score += bonusPoints;
        this.slingshotCount += 1;
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.14);
        events.slingshotTriggered = true;
        events.slingshotPoints = bonusPoints;
      }
      this.draftingCarId = null;
      this.player.slipstream = Math.max(0, this.player.slipstream - 1.45 * simDt);
    }

    if (this.player.slingshotTimer > 0) {
      this.player.slingshotTimer = Math.max(0, this.player.slingshotTimer - simDt);
    }

    const canBoost =
      !isBraking &&
      input.nitrousHeld &&
      this.player.nitrous > (this.wasNitrousActive ? 0.5 : 6);
    this.player.nitrousActive = canBoost;

    if (canBoost) {
      // VALKYRIE X-R Overdrive Reactor perk: 25% lower Nitrous burn rate
      const drainRate = isValkyrie ? 18 : 24;
      this.player.nitrous = Math.max(0, this.player.nitrous - drainRate * simDt);
    } else {
      // Passive steady recharge (faster at high speed / overdrive / drafting / oncoming risk / nitro tuning)
      const regenRate = this.apexOverdrive ? 7.5 : 4.8;
      const passiveRegen = 2.0 * nitroScale;
      const draftRegen = this.player.slipstream > 0.15 ? 11.0 * this.player.slipstream : 0;
      const oncomingRegenMult = wasAtRisk ? 2.0 : 1.0;
      this.player.nitrous = Math.min(
        100,
        this.player.nitrous + (regenRate + passiveRegen + draftRegen) * oncomingRegenMult * simDt,
      );
    }

    // Detect nitrous lift-off for exhaust backfire crackle
    if (this.wasNitrousActive && !canBoost && this.player.speedKmh > 210) {
      this.player.backfireTimer = 0.26;
      events.backfirePop = true;
    }
    this.wasNitrousActive = canBoost;

    if (this.player.backfireTimer > 0) {
      this.player.backfireTimer = Math.max(0, this.player.backfireTimer - dt);
    }

    // Target speed ramps progressively with play time, overdrive, drafting & slingshot
    const progressionBonusKmh = Math.min(48, this.elapsedPlayTime * 0.72);
    const overdriveBonusKmh = this.apexOverdrive ? 24 : 0;
    const draftPullKmh = this.player.slipstream > 0.15 ? 14 * this.player.slipstream : 0;
    const slingshotBonusKmh = this.player.slingshotTimer > 0 ? 36 : 0;
    const baseTargetKmh =
      (232 + progressionBonusKmh + overdriveBonusKmh) * (carSpec.topSpeedKmh / 382) +
      draftPullKmh +
      slingshotBonusKmh;
    const boostBonusKmh = 88 * nitroScale;
    const maxCeilingKmh =
      carSpec.topSpeedKmh + (this.apexOverdrive ? 18 : 6) + (this.player.slingshotTimer > 0 ? 18 : 0);

    let targetSpeedKmh: number;
    let accelLambda: number;
    if (isBraking) {
      // Tactical braking: drop smoothly to a controlled 108 km/h cruise floor for gap threading
      targetSpeedKmh = 108;
      accelLambda = 3.4;
    } else {
      targetSpeedKmh = canBoost
        ? Math.min(maxCeilingKmh, baseTargetKmh + boostBonusKmh)
        : Math.min(maxCeilingKmh, baseTargetKmh);
      accelLambda =
        (canBoost || this.player.slingshotTimer > 0
          ? 2.45 * nitroScale
          : this.player.speedMs < targetSpeedKmh / 3.6
            ? 0.62
            : 1.15) * accelScale;
    }

    const targetSpeedMs = targetSpeedKmh / 3.6;
    this.player.speedMs = damp(this.player.speedMs, targetSpeedMs, accelLambda, simDt);
    this.player.speedKmh = this.player.speedMs * 3.6;

    // Update top speed
    if (this.player.speedKmh > this.topSpeedKmh) {
      this.topSpeedKmh = this.player.speedKmh;
    }

    // Gearbox & RPM
    const prevGear = this.player.gear;
    const { gear, rpm } = computeGearAndRpm(this.player.speedKmh);
    this.player.gear = gear;
    this.player.rpm = rpm;
    if (gear > prevGear) {
      events.gearShift = 'up';
      if (canBoost || this.apexOverdrive) {
        this.player.backfireTimer = 0.18;
        events.backfirePop = true;
      }
    } else if (gear < prevGear) {
      events.gearShift = 'down';
    }

    // 2. Lateral steering with realistic weight transfer & subtle drift physics
    const prevX = this.player.x;
    const steerKeyAxis = (input.steerRight ? 1 : 0) - (input.steerLeft ? 1 : 0);

    if (steerKeyAxis !== 0) {
      const maxLatSpeed = (12.2 + (this.player.speedKmh - 160) * 0.012) * handlingScale;
      const desiredVx = steerKeyAxis * maxLatSpeed;
      this.player.vx = damp(this.player.vx, desiredVx, 14.5 * handlingScale, simDt);
    } else if (input.useMouseSteering && input.mouseTargetX !== null) {
      const targetX = clamp(input.mouseTargetX, -PLAYER_MAX_X, PLAYER_MAX_X);
      const diff = targetX - this.player.x;
      const desiredVx = clamp(diff * 8.6 * handlingScale, -15.5 * handlingScale, 15.5 * handlingScale);
      this.player.vx = damp(this.player.vx, desiredVx, 16.0 * handlingScale, simDt);
    } else {
      this.player.vx = damp(this.player.vx, 0, 12.5, simDt);
    }

    const curveInfo = sampleHighwayCurvature(this.distanceMeters, _simCurveScratch);
    // Apply steering velocity + subtle lateral centrifugal curve drift BEFORE guardrail contact check
    const curveDriftDx = -curveInfo.curvature * 0.016 * (this.player.speedMs / 60) * simDt;
    this.player.x += this.player.vx * simDt + curveDriftDx;

    // Guardrail contact & spark scrape
    this.player.scrapingSide = 0;
    if (this.player.x <= -PLAYER_MAX_X) {
      this.player.x = -PLAYER_MAX_X;
      if (this.player.vx < -0.5) {
        this.player.vx *= -0.15;
      }
      this.player.scrapingSide = -1;
    } else if (this.player.x >= PLAYER_MAX_X) {
      this.player.x = PLAYER_MAX_X;
      if (this.player.vx > 0.5) {
        this.player.vx *= -0.15;
      }
      this.player.scrapingSide = 1;
    }

    if (this.player.scrapingSide !== 0 && this.player.speedKmh > 90) {
      this.player.speedMs = Math.max(108 / 3.6, this.player.speedMs - 8.5 * simDt);
      this.player.speedKmh = this.player.speedMs * 3.6;
      events.scrapeIntensity = clamp((this.player.speedKmh - 80) / 220, 0.25, 1);
      events.scrapeSide = this.player.scrapingSide;
      this.cameraTrauma = Math.min(1, this.cameraTrauma + dt * 0.7);
    }

    const actualVx = (this.player.x - prevX) / Math.max(simDt, 0.0001);
    const targetYaw = clamp(-actualVx * 0.0155 - curveInfo.curvature * 0.022, -0.22, 0.22);
    const targetRoll = clamp(-actualVx * 0.0115 - curveInfo.curvature * 0.014, -0.14, 0.14);
    const targetPitch = isBraking ? 0.024 : canBoost || this.player.slingshotTimer > 0 ? -0.024 : 0;

    this.player.yaw = damp(this.player.yaw, targetYaw, 12, simDt);
    this.player.roll = damp(this.player.roll, targetRoll, 11, simDt);
    this.player.pitch = damp(this.player.pitch, targetPitch, 9, simDt);

    // 3. Distance & passive speed scoring (with Two-Way Oncoming Risk bonus)
    const dz = this.player.speedMs * simDt;
    this.distanceMeters += dz;
    this.inOncomingLane = this.trafficMode === 'two_way' && this.player.x < -0.25;
    const oncomingRiskActive = this.inOncomingLane && this.player.speedKmh >= 135;
    if (oncomingRiskActive) {
      this.oncomingDistanceMeters += dz;
    }
    const speedFactor = this.player.speedKmh / 100;
    const boostMult = canBoost ? 2.0 : this.player.slingshotTimer > 0 ? 1.5 : 1.0;
    const overdriveMult = this.apexOverdrive ? 1.5 : 1.0;
    const oncomingScoreMult = oncomingRiskActive ? 1.65 : 1.0;
    this.score += dz * 2.2 * speedFactor * this.multiplier * boostMult * overdriveMult * oncomingScoreMult;

    // Exact 2.0 km Titan Vulcan Aegis Shield recharge after absorbing a crash
    if (
      this.selectedCar === 'titan_vulcan' &&
      !this.shieldActive &&
      this.shieldRechargeAtMeters !== null &&
      this.distanceMeters >= this.shieldRechargeAtMeters
    ) {
      this.shieldActive = true;
      this.shieldRechargeAtMeters = null;
      events.shieldRecharged = true;
    }

    // Checkpoint: every 1km award 500 points + 5 coins (and fallback 2km even-checkpoint recharge if shield was depleted externally)
    if (this.distanceMeters >= this.nextCheckpointMeters) {
      this.nextCheckpointMeters += 1000;
      this.checkpointCount += 1;
      this.score += 500;
      this.coinsCollectedInRun += 5;
      events.checkpointReached = true;
      if (
        this.selectedCar === 'titan_vulcan' &&
        !this.shieldActive &&
        this.shieldRechargeAtMeters === null &&
        this.checkpointCount % 2 === 0
      ) {
        this.shieldActive = true;
        events.shieldRecharged = true;
      }
    }

    // Highway Speed Trap: every 1.5km clock speed against escalating target for bonus coins, score & NOS
    if (this.distanceMeters >= this.nextSpeedTrapMeters) {
      const targetKmh = this.getSpeedTrapTargetKmh(this.speedTrapIndex);
      const clockedKmh = Math.round(this.player.speedKmh);
      const passed = clockedKmh >= targetKmh;
      this.speedTrapIndex += 1;
      this.nextSpeedTrapMeters += 1500;

      if (passed) {
        const coinReward = 12;
        const scoreReward = Math.round(2500 * this.multiplier);
        this.speedTrapsCleared += 1;
        this.coinsCollectedInRun += coinReward;
        this.score += scoreReward;
        this.player.nitrous = Math.min(100, this.player.nitrous + 25);
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.16);
        events.speedTrap = {
          passed: true,
          clockedKmh,
          targetKmh,
          coinReward,
          scoreReward,
        };
      } else {
        events.speedTrap = {
          passed: false,
          clockedKmh,
          targetKmh,
          coinReward: 0,
          scoreReward: 0,
        };
      }
    }

    // 4. Adrenaline Combo Timer decay
    if (this.comboTimer > 0) {
      // APEX GT-R perk: 15% slower combo timer decay
      const comboPerkMult = this.selectedCar === 'apex_gtr' ? 1.15 : 1.0;
      const drainSeconds = Math.max(3.1, (4.9 - this.multiplier * 0.035) * comboPerkMult);
      this.comboTimer = Math.max(0, this.comboTimer - simDt / drainSeconds);
      if (this.comboTimer === 0) {
        this.multiplier = 1;
        this.nearMissChain = 0;
        this.apexOverdrive = false;
      }
    }

    // 5. Advance traffic & spawn new vehicles using distance-driven density & variety director
    const densityProfile = this.getTrafficDensityProfile();
    this.advanceTraffic(simDt, dt, true, densityProfile);
    this.advanceCoins(simDt, events, prevX);

    this.spawnCooldown -= simDt;
    if (this.spawnCooldown <= 0 && this.traffic.length < densityProfile.targetTrafficCount) {
      const safePlayerLaneOnly = this.elapsedPlayTime < 3.0;
      const primary = this.trySpawnTraffic(safePlayerLaneOnly, densityProfile);

      // At deeper distances, occasionally spawn a staggered companion vehicle in another safe lane
      if (
        primary &&
        this.traffic.length < densityProfile.targetTrafficCount &&
        this.rand() < densityProfile.packSpawnChance
      ) {
        const companionZ = primary.z - (27 + this.rand() * 19);
        this.trySpawnTraffic(safePlayerLaneOnly, densityProfile, companionZ, primary.lane);
      }

      this.spawnCooldown = densityProfile.spawnIntervalSec * (0.76 + this.rand() * 0.48);
    }

    // Racing rivals can bump the player before collision detection.
    const racingRival = this.activeRival?.phase === 'racing';
    if (racingRival) this.advanceRival(simDt, events);

    // 6. Collision & Near-Miss detection
    for (const car of this.traffic) {
      if (car.crashed) continue;

      const dir = car.direction ?? 1;
      const prevCarZ = car.previousZ ?? car.z;
      const x0 = prevX - (car.previousX ?? car.x);
      const x1 = this.player.x - car.x;
      const hitHalfW = (PLAYER_HALF_WIDTH + car.halfWidth) * 0.85;
      const hitHalfL = (PLAYER_HALF_LENGTH + car.halfLength) * 0.86;
      if (sweptSeparation(x0, x1, prevCarZ, car.z, hitHalfL) < hitHalfW) {
        this.triggerCollision(car, events);
        break;
      }

      // Near-miss triggers when passing alongside/just past the traffic vehicle (swept-Z prevents tunneling at 434+ km/h)
      const passWindowZ = PLAYER_HALF_LENGTH + car.halfLength + 1.4;
      if (!car.nearMissed && Math.max(prevCarZ, car.z) >= -passWindowZ * 0.25) {
        const dx = sweptSeparation(x0, x1, prevCarZ, car.z, passWindowZ);
        const edgeGap = dx - (PLAYER_HALF_WIDTH + car.halfWidth);
        if (edgeGap >= -0.25 && this.player.speedKmh >= 135) {
          const result = evaluateNearMissTier(Math.max(0, edgeGap));
          if (result) {
            const isHeadOn = dir === -1;
            car.nearMissed = true;
            this.nearMissCount += 1;
            this.nearMissChain += 1;
            if (this.nearMissChain > this.longestChain) {
              this.longestChain = this.nearMissChain;
            }
            // APEX GT-R perk: +15% multiplier build up (deterministic PRNG for reproducible tests)
            const multAdd =
              (this.selectedCar === 'apex_gtr' && this.rand() < 0.15 ? result.multBonus + 1 : result.multBonus) +
              (isHeadOn ? 1 : 0);
            this.multiplier = Math.min(MAX_MULTIPLIER, this.multiplier + multAdd);
            if (this.multiplier > this.maxMultiplier) {
              this.maxMultiplier = this.multiplier;
            }
            this.comboTimer = 1.0;

            const wasOverdrive = this.apexOverdrive;
            // VALKYRIE X-R Overdrive Reactor perk: ignites APEX OVERDRIVE at 3 near-misses instead of 5
            const overdriveThreshold = isValkyrie ? 3 : OVERDRIVE_CHAIN_THRESHOLD;
            if (this.nearMissChain >= overdriveThreshold) {
              this.apexOverdrive = true;
            }
            const overdriveJustActivated = !wasOverdrive && this.apexOverdrive;

            const points = Math.round(
              result.basePoints *
                this.multiplier *
                (canBoost ? 2 : 1) *
                (this.apexOverdrive ? 1.5 : 1) *
                (isHeadOn ? 2.0 : 1),
            );
            this.score += points;
            const reactorBonusNos = isValkyrie && result.tier === 'INSANE' ? 15 : 0;
            const headOnNosBonus = isHeadOn ? Math.round(result.nitrousRefill * 0.5) : 0;
            this.player.nitrous = Math.min(
              100,
              this.player.nitrous + result.nitrousRefill + reactorBonusNos + headOnNosBonus,
            );

            // Micro slow-motion impact pulse + tactile camera jolt
            this.slowMoTimer = Math.max(this.slowMoTimer, result.slowMoDuration);
            this.slowMoTarget = result.tier === 'INSANE' ? 0.42 : result.tier === 'RAZOR EDGE' ? 0.56 : 0.72;
            this.cameraTrauma = Math.min(
              1,
              this.cameraTrauma + (result.tier === 'INSANE' ? 0.36 : result.tier === 'RAZOR EDGE' ? 0.22 : 0.12),
            );

            const side: -1 | 1 = car.x < this.player.x ? -1 : 1;
            const nmEvent: NearMissEvent = {
              id: this.nextEventId++,
              tier: result.tier,
              points,
              multiplier: this.multiplier,
              side,
              gap: Math.max(0, edgeGap),
              overdriveJustActivated,
              brushSparks: result.brushSparks,
              oncoming: isHeadOn,
              worldX: (this.player.x + car.x) * 0.5,
              worldZ: car.z,
            };
            events.nearMisses.push(nmEvent);

            // Escalating near-miss streaks within a rolling 4s window: TRIPLE THREAT -> QUAD THREAT -> UNSTOPPABLE
            const now = this.elapsedPlayTime;
            this.nearMissStreakTimes = this.nearMissStreakTimes.filter((t) => now - t <= 4.0);
            if (this.nearMissStreakTimes.length < 3) {
              this.streakTierAwarded = 0;
            }
            this.nearMissStreakTimes.push(now);
            const streakCount = this.nearMissStreakTimes.length;
            if (streakCount >= 5) {
              events.streakCallout = 'UNSTOPPABLE';
              events.streakBonusPoints = 2500;
              this.score += 2500;
              // Reset window after reaching top tier so player can chain a fresh streak
              this.nearMissStreakTimes = [];
              this.streakTierAwarded = 0;
            } else if (streakCount === 4 && this.streakTierAwarded < 4) {
              events.streakCallout = 'QUAD THREAT';
              events.streakBonusPoints = 1500;
              this.score += 1500;
              this.streakTierAwarded = 4;
            } else if (streakCount === 3 && this.streakTierAwarded < 3) {
              events.streakCallout = 'TRIPLE THREAT';
              events.streakBonusPoints = 1000;
              this.score += 1000;
              this.streakTierAwarded = 3;
            }
          }
        }
      }
    }

    // 7. Live Highway Contracts progression & escalating handoff
    this.advanceActiveMission(simDt, dz, oncomingRiskActive, carSpec.topSpeedKmh, events);

    // Finish this frame's pickups, contracts and impacts before freezing for the dossier.
    if (!racingRival && !this.crashing) this.advanceRival(simDt, events);
    return events;
  }

  private advanceActiveMission(
    simDt: number,
    dz: number,
    oncomingRiskActive: boolean,
    effectiveTopSpeedKmh: number,
    events: SimTickEvents,
  ): void {
    if (!this.activeMission) {
      if (this.missionCooldownTimer > 0) {
        this.missionCooldownTimer = Math.max(0, this.missionCooldownTimer - simDt);
      }
      if (this.missionCooldownTimer <= 0) {
        this.activeMission = generateMission(
          this.missionIndex,
          this.trafficMode,
          effectiveTopSpeedKmh,
          () => this.missionRand(),
          this.lastMissionType,
        );
      }
      return;
    }

    let delta = 0;
    switch (this.activeMission.type) {
      case 'near_miss':
        delta = events.nearMisses.length;
        break;
      case 'high_speed': {
        const threshold = getHighSpeedMissionThreshold(this.activeMission);
        if (this.player.speedKmh >= threshold) {
          delta = simDt;
        }
        break;
      }
      case 'coins':
        delta = events.coinsCollectedCount;
        break;
      case 'slingshot':
        delta = events.slingshotTriggered ? 1 : 0;
        break;
      case 'speed_trap':
        delta = events.speedTrap?.passed ? 1 : 0;
        break;
      case 'oncoming_distance':
        delta = oncomingRiskActive ? dz : 0;
        break;
    }

    if (delta > 0) {
      const next = advanceMissionProgress(this.activeMission, delta);
      this.activeMission = next.mission;
      if (next.completed) {
        const completed = next.mission;
        this.missionsCompleted += 1;
        this.missionIndex += 1;
        this.lastMissionType = completed.type;
        this.coinsCollectedInRun += completed.coinReward;
        this.score += completed.scoreReward;
        this.player.nitrous = Math.min(100, this.player.nitrous + 20);
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.12);
        events.missionCompleted = {
          mission: completed,
          coinReward: completed.coinReward,
          scoreReward: completed.scoreReward,
        };
        this.activeMission = null;
        this.missionCooldownTimer = 1.6;
      }
    }
  }

  private stepTitleCruise(dt: number): void {
    const cruiseKmh = 188;
    this.player.speedMs = damp(this.player.speedMs, cruiseKmh / 3.6, 2.0, dt);
    this.player.speedKmh = this.player.speedMs * 3.6;
    const { gear, rpm } = computeGearAndRpm(this.player.speedKmh);
    this.player.gear = gear;
    this.player.rpm = rpm;
    this.distanceMeters += this.player.speedMs * dt;

    // Gentle weaving showcase inside safe lane (lane 2 in two-way, lane 1 in one-way)
    const showcaseLane = this.trafficMode === 'two_way' ? 2 : 1;
    const targetX = LANE_CENTERS[showcaseLane] + Math.sin(this.distanceMeters * 0.012) * 0.45;
    const prevX = this.player.x;
    this.player.x = damp(this.player.x, targetX, 3.0, dt);
    const vx = (this.player.x - prevX) / Math.max(dt, 0.0001);
    this.player.yaw = damp(this.player.yaw, -vx * 0.012, 6, dt);
    this.player.roll = damp(this.player.roll, -vx * 0.008, 6, dt);

    this.advanceTraffic(dt, dt, false);
    this.spawnCooldown -= dt;
    if (this.spawnCooldown <= 0 && this.traffic.length < 7) {
      this.trySpawnTraffic(true);
      this.spawnCooldown = 1.1;
    }
  }

  private advanceTraffic(
    simDt: number,
    realDt: number,
    allowLaneChange: boolean,
    densityProfile?: TrafficDensityProfile,
  ): void {
    const profile = allowLaneChange ? (densityProfile ?? this.getTrafficDensityProfile()) : null;
    for (let i = this.traffic.length - 1; i >= 0; i--) {
      const car = this.traffic[i];
      car.previousX = car.x;
      car.previousZ = car.z;
      const dir = car.direction ?? 1;
      if (car.crashed) {
        car.x = clamp(car.x + car.crashVx * simDt, -ROAD_HALF_WIDTH + 0.8, ROAD_HALF_WIDTH - 0.8);
        car.z += (this.player.speedMs - car.speedMs * dir + car.crashVz) * simDt;
        car.yaw += car.crashSpin * simDt;
      } else {
        // Same-lane adaptive cruise spacing + 4-lane rolling-wall prevention
        let wallOtherLanes = 0;
        let wallSlowestSpeed = Infinity;
        for (let j = 0; j < this.traffic.length; j++) {
          if (j === i) continue;
          const other = this.traffic[j];
          if (other.crashed) continue;

          // Negative z is further ahead down the highway; positive zDelta means `other` is ahead of `car`
          const zDelta = car.z - other.z;
          const otherDir = other.direction ?? 1;
          if (otherDir === dir && (other.lane === car.lane || other.targetLane === car.lane)) {
            const aheadGap =
              dir === 1
                ? zDelta - (car.halfLength + other.halfLength)
                : -zDelta - (car.halfLength + other.halfLength);
            if (aheadGap > 0 && aheadGap < 14 && car.speedMs > other.speedMs) {
              car.speedMs = damp(car.speedMs, other.speedMs, 7.5, simDt);
            }
          } else if (zDelta > -6 && zDelta < 24) {
            wallOtherLanes |= (1 << other.lane) | (1 << other.targetLane);
            if (otherDir === 1 && other.speedMs < wallSlowestSpeed) {
              wallSlowestSpeed = other.speedMs;
            }
          }
        }
        // If all 3 other lanes are occupied just ahead, hold back slightly so 4th lane never seals into a wall
        const allOtherLanesMask = ((1 << LANE_COUNT) - 1) & ~(1 << car.lane);
        if (
          dir === 1 &&
          (wallOtherLanes & allOtherLanesMask) === allOtherLanesMask &&
          car.speedMs > wallSlowestSpeed
        ) {
          car.speedMs = damp(car.speedMs, Math.max(16, wallSlowestSpeed - 2.5), 10, simDt);
        }

        // Relative longitudinal motion: player moves toward -Z; oncoming cars (dir = -1) close faster!
        const relSpeed = this.player.speedMs - car.speedMs * dir;
        car.z += relSpeed * simDt;

        // A merge must finish even after leaving the zone where it may begin.
        const minAllowedLane = this.trafficMode === 'two_way' ? 2 : 0;
        const canSignal = allowLaneChange && dir === 1 && profile &&
          this.elapsedPlayTime > 8 && profile.laneChangerTypes.includes(car.type) &&
          car.z < -42 && car.z > -185;
        if (car.blinkerTime > 0) {
          if (!canSignal) cancelLaneChange(car);
          else car.blinkerTime = Math.max(0, car.blinkerTime - simDt);
        }

        if (allowLaneChange && (car.returningToLane || (car.blinkerDir !== 0 && car.blinkerTime <= 0))) {
          const targetX = LANE_CENTERS[car.targetLane];
          const prevCarX = car.x;
          car.x = damp(car.x, targetX, 4.4, simDt);
          const latVel = (car.x - prevCarX) / Math.max(simDt, 0.0001);
          car.yaw = damp(car.yaw, clamp(-latVel * 0.025, -0.14, 0.14), 8, simDt);
          if (Math.abs(car.x - targetX) < 0.06) {
            car.x = targetX;
            car.lane = car.targetLane;
            car.blinkerDir = 0;
            car.returningToLane = false;
          }
        } else {
          car.yaw = damp(car.yaw, 0, 8, realDt);
          if (canSignal && car.blinkerDir === 0) {
            car.laneChangeTimer -= simDt;
            if (car.laneChangeTimer <= 0) {
              car.laneChangeTimer =
                (4.5 + this.rand() * 4.0) * profile.laneChangeCadenceMultiplier;
              const laneDir: -1 | 1 = this.rand() < 0.5 ? -1 : 1;
              const candidate = car.lane + laneDir;
              if (
                candidate >= minAllowedLane &&
                candidate < LANE_COUNT &&
                wouldPreservePassableCorridor(
                  this.traffic,
                  candidate,
                  car.z,
                  car.halfLength + 6,
                  this.player.speedMs,
                  car.id,
                  14,
                )
              ) {
                car.targetLane = candidate;
                car.blinkerDir = laneDir;
                car.blinkerTime = 0.85; // 0.85s visible blinker telegraph before moving
              }
            }
          }
        }
      }

      if (car.z > 42 || car.z < -410) {
        this.traffic.splice(i, 1);
      }
    }

    // Active Highway Passable-Corridor Safeguard: aborts unsafe blinkers, breaks converging
    // 4-lane speed walls, and mathematically guarantees a navigable lane path to the horizon.
    enforceTrafficCorridorSafety(
      this.traffic,
      this.player.speedMs,
      simDt,
      allowLaneChange ? this.activeRival : null,
    );
  }

  // Score usable headway in seconds. A merge needs a clear swept gap
  // both ahead and behind for the entire lateral manoeuvre.
  private rivalLaneScore(rival: RivalEntity, lane: number): number {
    const merging = lane !== rival.lane;
    const x = LANE_CENTERS[lane];
    let headway = 2.2;
    for (let i = -1; i < this.traffic.length; i++) {
      const car = i < 0 ? undefined : this.traffic[i];
      if (car?.crashed) continue;
      const vehicle = car ?? this.player;
      const width = rival.halfWidth + (car?.halfWidth ?? PLAYER_HALF_WIDTH) + 0.3;
      const endX = car ? LANE_CENTERS[car.targetLane] : clamp(vehicle.x + this.player.vx * 0.5, -PLAYER_MAX_X, PLAYER_MAX_X);
      if (x < Math.min(vehicle.x, endX) - width || x > Math.max(vehicle.x, endX) + width) continue;
      const gap = rival.z - vehicle.z;
      const buffer = rival.halfLength + (car?.halfLength ?? PLAYER_HALF_LENGTH) + 3;
      const closing = rival.speedMs - vehicle.speedMs * (car?.direction ?? 1);
      const projected = gap - closing * 0.85;
      if (merging && Math.min(gap, projected) <= buffer && Math.max(gap, projected) >= -buffer) {
        return -Infinity;
      }
      if (gap > 0) {
        headway = Math.min(headway, (gap - buffer) / Math.max(12, closing));
      }
    }
    return headway;
  }

  private chooseBestRivalLane(rival: RivalEntity): number {
    let best = rival.lane;
    let score = this.rivalLaneScore(rival, best);
    const wrongWay = this.trafficMode === 'two_way' && best < 2;
    if (!wrongWay && score >= 1.8) return best;
    for (const lane of [rival.lane - 1, rival.lane + 1]) {
      if (lane < 0 || lane >= LANE_COUNT) continue;
      if (this.trafficMode === 'two_way' && lane < 2 && lane <= rival.lane) continue;
      const next = this.rivalLaneScore(rival, lane);
      if (next > score + 0.3 || (wrongWay && next >= 1.2)) {
        best = lane;
        score = next;
      }
    }
    return best;
  }

  private rivalFollowingSpeed(rival: RivalEntity, cruise: number): number {
    let limit = cruise;
    for (let i = -1; i < this.traffic.length; i++) {
      const car = i < 0 ? undefined : this.traffic[i];
      if (car?.crashed) continue;
      const lead = car ?? this.player;
      if (lead.z >= rival.z) continue;
      if (Math.abs(lead.x - rival.x) > rival.halfWidth + (car?.halfWidth ?? PLAYER_HALF_WIDTH) + 0.2) continue;
      const gap = rival.z - lead.z - rival.halfLength - (car?.halfLength ?? PLAYER_HALF_LENGTH);
      const leadSpeed = lead.speedMs * (car?.direction ?? 1);
      // Match the leader at a short racing gap and brake earlier at high closing speeds.
      limit = Math.min(limit, leadSpeed + (gap - 4) / 1.25);
    }
    return Math.max(0, limit);
  }

  private advanceRival(simDt: number, events: SimTickEvents): void {
    // 1. Trigger asynchronous Gemini prefetch 500m before encounter distance
    if (
      !this.activeRival &&
      this.distanceMeters >= this.nextRivalTriggerMeters - RIVAL_PREFETCH_LEAD_METERS &&
      this.rivalPrefetchTargetMeters !== this.nextRivalTriggerMeters
    ) {
      this.rivalPrefetchTargetMeters = this.nextRivalTriggerMeters;
      events.rivalPrefetchNeeded = true;
    }

    // 2. Spawn Rival behind player once encounter distance is reached
    if (!this.activeRival && this.distanceMeters >= this.nextRivalTriggerMeters) {
      const rival = this.triggerRivalEncounter();
      events.rivalApproaching = rival.profile;
    }

    const rival = this.activeRival;
    if (!rival) return;

    if (rival.phase === 'approaching') {
      // Lock approach to the chosen pass side so rival never weaves across the player's lane mid-overtake
      if (rival.z > 10) {
        rival.targetLane = this.pickAdjacentOpenLaneForRival(
          rival.z,
          this.rivalApproachSide,
          rival.targetLane,
        );
      }
      const targetX = LANE_CENTERS[rival.targetLane];
      const prevX = rival.x;
      rival.x = damp(rival.x, targetX, 7.2, simDt);
      const latVel = (rival.x - prevX) / Math.max(simDt, 0.0001);
      rival.yaw = damp(rival.yaw, clamp(-latVel * 0.018, -0.2, 0.2), 10, simDt);
      rival.roll = damp(rival.roll, clamp(-latVel * 0.012, -0.14, 0.14), 10, simDt);

      // Rocket past the player from z = +26m to z = -14m at +24 m/s relative speed
      rival.speedMs = this.player.speedMs + RIVAL_APPROACH_SPEED_DELTA_MS;
      rival.z += (this.player.speedMs - rival.speedMs) * simDt;
      rival.gapMeters = rival.z;

      if (rival.z <= RIVAL_INTRO_STOP_Z) {
        rival.z = RIVAL_INTRO_STOP_Z;
        rival.gapMeters = RIVAL_INTRO_STOP_Z;
        rival.phase = 'intro_pause';
        rival.introLockRemaining = RIVAL_INTRO_LOCK_SECONDS;
        rival.yaw = 0;
        rival.roll = 0;
        this.state = 'rival_intro';
        events.rivalIntroTriggered = rival.profile;
      }
      return;
    }

    if (rival.phase === 'racing') {
      // Intelligent traffic-weaving lane selector
      rival.laneSwitchCooldown -= simDt;
      if (rival.lane === rival.targetLane && rival.laneSwitchCooldown <= 0) {
        rival.laneSwitchCooldown = 0.16;
        rival.targetLane = this.chooseBestRivalLane(rival);
      }

      const targetX = LANE_CENTERS[rival.targetLane];
      const prevX = rival.x;
      // Recheck the gap before crossing the stripe if another car cuts in.
      if (rival.lane !== rival.targetLane && Math.abs(prevX - targetX) > LANE_WIDTH / 2 &&
          this.rivalLaneScore(rival, rival.targetLane) === -Infinity) {
        rival.targetLane = rival.lane;
        rival.laneSwitchCooldown = 0.36;
      }
      const remaining = LANE_CENTERS[rival.targetLane] - prevX;
      const lateralSpeed = 2.8 + 5.2 * Math.sin(Math.PI * Math.min(1, Math.abs(remaining) / LANE_WIDTH));
      rival.x += clamp(remaining, -lateralSpeed * simDt, lateralSpeed * simDt);
      if (rival.lane !== rival.targetLane && Math.abs(rival.x - targetX) < 0.12) {
        rival.laneSwitchCooldown = 0.18;
        rival.lane = rival.targetLane;
      }
      const latVel = (rival.x - prevX) / Math.max(simDt, 0.0001);
      rival.yaw = damp(rival.yaw, clamp(-latVel * 0.02, -0.22, 0.22), 10, simDt);
      rival.roll = damp(rival.roll, clamp(-latVel * 0.013, -0.14, 0.14), 10, simDt);

      // Dynamic competitive pacing:
      // Cruises slightly faster than unboosted base speed so drafting, clean near-misses,
      // slingshots, and Nitrous boosts are decisive to overtake and build a +150m lead.
      const carSpec = this.getEffectiveCarSpec(this.selectedCar);
      const progressionBonusKmh = Math.min(48, this.elapsedPlayTime * 0.72);
      const baseCruiseKmh = (232 + progressionBonusKmh) * (carSpec.topSpeedKmh / 382);
      const difficultyScale = 1 + Math.min(0.08, this.rivalEncountersCompleted * 0.02);

      // Gentle rubber-banding keeps the duel thrilling without feeling unfair
      let rubberBandKmh = 0;
      if (rival.z < -55) {
        // Rival is pulling far ahead: ease off slightly so player can catch with draft/NOS
        rubberBandKmh = -12;
      } else if (rival.z > 35) {
        // Player is pulling away: rival pushes hard, but NOS/Overdrive/Slingshot still drops them
        rubberBandKmh = 9;
      }

      const cruise = clamp(
        (baseCruiseKmh + 8 + rubberBandKmh) * difficultyScale,
        175,
        carSpec.topSpeedKmh - 14,
      ) / 3.6;
      const safeSpeed = this.rivalFollowingSpeed(rival, cruise);
      const rate = safeSpeed < rival.speedMs ? 5 : 2.2;
      rival.speedMs = damp(rival.speedMs, safeSpeed, rate, simDt);
      rival.z += (this.player.speedMs - rival.speedMs) * simDt;
      rival.gapMeters = rival.z;

      // Rubbin' is racin': side-by-side paint trading gently bumps apart instead of cheap instant-death
      const dx = this.player.x - rival.x;
      const dz = Math.abs(this.player.z - rival.z);
      const minSepX = PLAYER_HALF_WIDTH + rival.halfWidth;
      const minSepZ = PLAYER_HALF_LENGTH + rival.halfLength;
      if (Math.abs(dx) < minSepX && dz < minSepZ) {
        const pushSign = dx >= 0 ? 1 : -1;
        this.player.x = clamp(this.player.x + pushSign * 0.35, -PLAYER_MAX_X, PLAYER_MAX_X);
        this.player.vx += pushSign * 4.5;
        rival.x = clamp(rival.x - pushSign * 0.35, -PLAYER_MAX_X, PLAYER_MAX_X);
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.18);
      }

      // Win condition: player pulls +150m ahead (rival.z >= +150)
      if (rival.gapMeters >= RIVAL_WIN_GAP_METERS) {
        const profile = rival.profile;
        this.coinsCollectedInRun += profile.coinReward;
        this.score += profile.scoreReward;
        this.rivalEncountersCompleted += 1;
        this.rivalsDefeated += 1;
        // Victory adrenaline surge: +50% Nitrous refill + 2.2s Slingshot rush!
        this.player.nitrous = Math.min(100, this.player.nitrous + 50);
        this.player.slingshotTimer = Math.max(this.player.slingshotTimer, 2.2);
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.22);
        this.nextRivalTriggerMeters = Math.max(
          getNextRivalTriggerDistance(this.rivalEncountersCompleted),
          this.distanceMeters + RIVAL_REPEAT_INTERVAL_M,
        );
        this.activeRival = null;
        events.rivalOutcome = {
          won: true,
          profile,
          coinReward: profile.coinReward,
          scoreReward: profile.scoreReward,
        };
        return;
      }

      // Lose condition: rival pulls 150m ahead (rival.z <= -150) — escapes cleanly without ending run
      if (rival.gapMeters <= RIVAL_LOSE_GAP_METERS) {
        const profile = rival.profile;
        this.rivalEncountersCompleted += 1;
        this.nextRivalTriggerMeters = Math.max(
          getNextRivalTriggerDistance(this.rivalEncountersCompleted),
          this.distanceMeters + RIVAL_REPEAT_INTERVAL_M,
        );
        this.activeRival = null;
        events.rivalOutcome = {
          won: false,
          profile,
          coinReward: 0,
          scoreReward: 0,
        };
      }
    }
  }

  private advanceCoins(simDt: number, events: SimTickEvents, prevPlayerX: number): void {
    const isPhantom = this.selectedCar === 'phantom_hyperion';
    const isTitan = this.selectedCar === 'titan_vulcan';
    const magnetRadius = 5.8;

    for (let i = this.coins.length - 1; i >= 0; i--) {
      const coin = this.coins[i];
      const prevCoinX = coin.x;
      const prevZ = coin.z;
      coin.z += this.player.speedMs * simDt;

      // Magnetic collector perk for PHANTOM HYPERION
      if (isPhantom && !coin.collected) {
        const dx = this.player.x - coin.x;
        const dz = coin.z;
        const dist = Math.hypot(dx, dz);
        if (dist < magnetRadius) {
          const pull = 16.0 * (1 - dist / magnetRadius);
          coin.x += (dx / (dist + 0.0001)) * pull * simDt;
        }
      }

      const dx = sweptSeparation(prevPlayerX - prevCoinX, this.player.x - coin.x, prevZ, coin.z, 1.4);
      if (!coin.collected && dx < 1.15) {
        coin.collected = true;
        const add = isTitan ? 2 : 1;
        this.coinsCollectedInRun += add;
        events.coinsCollectedCount += add;
      }

      // Despawn behind camera or when collected
      if (coin.z > 25 || coin.collected) {
        this.coins.splice(i, 1);
      }
    }

    // Spawn new coin lines safely away from traffic vehicles
    this.coinSpawnTimer -= simDt;
    if (this.coinSpawnTimer <= 0) {
      this.coinSpawnTimer = 2.4 + this.rand() * 2.6;
      const startLane = Math.floor(this.rand() * LANE_COUNT);
      const count = 3 + Math.floor(this.rand() * 4);
      const startZ = -220 - this.rand() * 50;

      // Pick the first lane with clear space for at least half the line
      let chosenLane = -1;
      for (let attempt = 0; attempt < LANE_COUNT; attempt++) {
        const candLane = (startLane + attempt) % LANE_COUNT;
        const midZ = startZ - (count * 7.5) * 0.5;
        let blocked = false;
        for (const car of this.traffic) {
          if (car.lane === candLane || car.targetLane === candLane) {
            if (Math.abs(car.z - midZ) < car.halfLength + count * 3.8 + 4) {
              blocked = true;
              break;
            }
          }
        }
        if (!blocked) {
          chosenLane = candLane;
          break;
        }
      }

      if (chosenLane !== -1) {
        const laneX = LANE_CENTERS[chosenLane];
        for (let k = 0; k < count; k++) {
          const cz = startZ - k * 7.5;
          let overlapsCar = false;
          for (const car of this.traffic) {
            if (
              (car.lane === chosenLane || car.targetLane === chosenLane) &&
              Math.abs(car.z - cz) < car.halfLength + 4.5
            ) {
              overlapsCar = true;
              break;
            }
          }
          if (!overlapsCar) {
            this.coins.push({
              id: this.nextCoinId++,
              lane: chosenLane,
              x: laneX,
              z: cz,
              collected: false,
            });
          }
        }
      }
    }
  }

  private triggerCollision(car: TrafficEntity, events: SimTickEvents): void {
    if (this.shieldActive) {
      // Kinetic Aegis absorbs 1 full collision and begins exact 2.0 km recharge!
      this.shieldActive = false;
      this.shieldRechargeAtMeters = this.distanceMeters + 2000;
      this.cameraTrauma = 0.72;
      const sideSign = this.player.x >= car.x ? 1 : -1;
      this.player.vx = sideSign * 4.5;
      car.crashed = true;
      car.crashVx = -sideSign * 11.5;
      car.crashVz = -24;
      car.crashSpin = sideSign * 5.0;
      events.shieldAbsorbed = true;
      events.crashPoint = {
        x: (this.player.x + car.x) * 0.5,
        z: (this.player.z + car.z) * 0.5,
      };
      return;
    }

    this.crashing = true;
    this.crashTimer = 0.68;
    this.timeScale = 0.18;
    this.cameraTrauma = 1.0;
    this.player.nitrousActive = false;
    this.nearMissStreakTimes = []; // reset near-miss streak on crash
    this.streakTierAwarded = 0;

    const sideSign = this.player.x >= car.x ? 1 : -1;
    this.player.crashVx = sideSign * (7.5 + this.rand() * 3.5);
    this.player.crashSpinVel = -sideSign * (3.6 + this.rand() * 2.2);

    car.crashed = true;
    car.crashVx = -sideSign * (6.2 + this.rand() * 3.0);
    car.crashVz = -14;
    car.crashSpin = sideSign * (2.8 + this.rand() * 2.0);

    events.crashTriggered = true;
    events.crashPoint = {
      x: (this.player.x + car.x) * 0.5,
      z: (this.player.z + car.z) * 0.5,
    };
  }

  private finalizeGameOver(): void {
    this.crashing = false;
    this.state = 'gameover';
    this.timeScale = 1;
    this.activeRival = null;
    this.draftingCarId = null;
    this.player.slingshotTimer = 0;
    this.player.slipstream = 0;
    this.player.braking = false;

    const finalScore = Math.round(this.score);
    const finalTopSpeed = Math.round(this.topSpeedKmh);
    const finalChain = this.longestChain;

    const isNewBestScore = finalScore > this.records.bestScore;
    const isNewTopSpeed = finalTopSpeed > this.records.topSpeed;
    const isNewLongestChain = finalChain > this.records.longestChain;

    if (isNewBestScore || isNewTopSpeed || isNewLongestChain || this.rivalsDefeated > 0) {
      const totalRivalsDefeated = (this.records.rivalsDefeated ?? 0) + this.rivalsDefeated;
      this.records = {
        bestScore: Math.max(this.records.bestScore, finalScore),
        topSpeed: Math.max(this.records.topSpeed, finalTopSpeed),
        longestChain: Math.max(this.records.longestChain, finalChain),
        ...(totalRivalsDefeated > 0 ? { rivalsDefeated: totalRivalsDefeated } : {}),
      };
      saveBestRecords(this.records);
    }

    // Persist any unbanked coins collected during this run (prevents double-banking)
    this.bankPendingRunCoins();

    this.lastRun = {
      score: finalScore,
      topSpeed: finalTopSpeed,
      longestChain: finalChain,
      nearMissCount: this.nearMissCount,
      distanceKm: this.distanceMeters / 1000,
      maxMultiplier: this.maxMultiplier,
      coinsCollected: this.coinsCollectedInRun,
      coinsPending: this.pendingDeposit > 0,
      slingshotCount: this.slingshotCount,
      rivalsDefeated: this.rivalsDefeated,
      speedTrapsCleared: this.speedTrapsCleared,
      missionsCompleted: this.missionsCompleted,
      oncomingDistanceKm: this.oncomingDistanceMeters / 1000,
      trafficMode: this.trafficMode,
      isNewBestScore,
      isNewTopSpeed,
      isNewLongestChain,
    };

    // Update leaderboard with this run
    addLeaderboardEntry(this.lastRun);
  }

  public getLeaderboard(): LeaderboardEntry[] {
    return loadLeaderboard();
  }
}
