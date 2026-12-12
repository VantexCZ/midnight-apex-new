export type GameState = 'title' | 'playing' | 'rival_intro' | 'paused' | 'gameover';

export type TimeOfDay = 'midnight' | 'sunset';

export type TrafficMode = 'one_way' | 'two_way';

export type CameraMode = 'chase' | 'hood' | 'bumper' | 'drone';

export type QualityPreset = 'ultra' | 'high' | 'smooth';

export type TouchControlMode = 'drag' | 'buttons';

export type NearMissTier = 'CLOSE CALL' | 'RAZOR EDGE' | 'INSANE';

export type UpgradeCategory = 'engine' | 'acceleration' | 'handling' | 'nitro';

export type UnderglowColor = 'none' | 'cyan' | 'crimson' | 'amber' | 'violet' | 'emerald';

export type BodyFinish = 'gloss' | 'carbon_hood' | 'stealth_matte';

export type RimFinish = 'titanium' | 'obsidian' | 'bronze' | 'chrome';

export type CaliperColor = 'crimson' | 'gold' | 'cyan' | 'lime';

export interface CarTuningProfile {
  engine: number; // 0..3
  acceleration: number; // 0..3
  handling: number; // 0..3
  nitro: number; // 0..3
  underglow: UnderglowColor;
  finish: BodyFinish;
  rimFinish: RimFinish;
  caliperColor: CaliperColor;
}

export type GarageTuningMap = Record<CarId, CarTuningProfile>;

export type MissionType =
  | 'near_miss'
  | 'high_speed'
  | 'coins'
  | 'slingshot'
  | 'speed_trap'
  | 'oncoming_distance';

export interface ActiveMission {
  id: number;
  type: MissionType;
  title: string;
  progress: number;
  target: number;
  unit: string;
  coinReward: number;
  scoreReward: number;
}

export interface MissionCompletedEvent {
  mission: ActiveMission;
  coinReward: number;
  scoreReward: number;
}

export type TrafficVehicleType =
  | 'sedan'
  | 'suv'
  | 'van'
  | 'sports'
  | 'truck'
  | 'motorcycle'
  | 'supercar';

export type CarId =
  | 'apex_gtr'
  | 'phantom_hyperion'
  | 'titan_vulcan'
  | 'spectre_v12'
  | 'valkyrie_xr';

export type RivalPhase = 'approaching' | 'intro_pause' | 'racing';

export interface RivalProfile {
  id: string;
  driverName: string;
  crewTag: string;
  carTitle: string;
  accentHex: string;
  raceTitle: string;
  whatItsAbout: string;
  whyItStarted: string;
  whatsBehindIt: string;
  coinReward: number;
  scoreReward: number;
  source: 'gemini' | 'fallback';
}

export interface RivalEntity {
  id: number;
  profile: RivalProfile;
  phase: RivalPhase;
  lane: number;
  targetLane: number;
  x: number;
  z: number; // relative to player; negative = ahead, positive = behind
  speedMs: number;
  halfWidth: number;
  halfLength: number;
  yaw: number;
  roll: number;
  laneSwitchCooldown: number;
  /** Player lead over rival in meters (+ = player ahead, - = rival ahead). */
  gapMeters: number;
  /** Remaining input-lock seconds during intro_pause so player cannot dismiss mid-steers. */
  introLockRemaining: number;
}

export interface RivalHudState {
  profile: RivalProfile;
  phase: RivalPhase;
  gapMeters: number;
  targetGapMeters: number;
  canDismissIntro: boolean;
  introLockRemaining: number;
}

export interface RivalOutcomeEvent {
  won: boolean;
  profile: RivalProfile;
  coinReward: number;
  scoreReward: number;
}

export interface SpeedTrapEvent {
  passed: boolean;
  clockedKmh: number;
  targetKmh: number;
  coinReward: number;
  scoreReward: number;
}

export interface UpcomingSpeedTrap {
  distanceMeters: number;
  targetKmh: number;
}

export interface CarSpec {
  id: CarId;
  name: string;
  subtitle: string;
  price: number;
  topSpeedKmh: number;
  handling: number; // 1..10 (up to 12.1 tuned)
  acceleration: number; // 1..10 (up to 12.4 tuned)
  nitroPower: number; // 1..10 (up to 12.4 tuned)
  perkName: string;
  perkDescription: string;
  perkIcon: string;
  accentColor: string;
}

export interface CoinEntity {
  id: number;
  lane: number;
  x: number;
  z: number;
  collected: boolean;
}

export interface BestRecords {
  bestScore: number;
  topSpeed: number;
  longestChain: number;
  rivalsDefeated?: number;
}

export interface RunStats {
  score: number;
  topSpeed: number;
  longestChain: number;
  nearMissCount: number;
  distanceKm: number;
  maxMultiplier: number;
  coinsCollected: number;
  coinsPending?: boolean;
  slingshotCount: number;
  rivalsDefeated: number;
  speedTrapsCleared: number;
  missionsCompleted?: number;
  oncomingDistanceKm?: number;
  trafficMode?: TrafficMode;
  isNewBestScore: boolean;
  isNewTopSpeed: boolean;
  isNewLongestChain: boolean;
}

export interface NearMissEvent {
  id: number;
  tier: NearMissTier;
  points: number;
  multiplier: number;
  side: -1 | 1; // -1: traffic on left, +1: traffic on right
  gap: number;
  overdriveJustActivated: boolean;
  brushSparks: boolean;
  oncoming?: boolean;
  worldX: number;
  worldZ: number;
}

export interface HudCallout {
  id: number;
  label: string;
  sublabel: string;
  tier:
    | NearMissTier
    | 'OVERDRIVE'
    | 'SLINGSHOT'
    | 'RIVAL_WIN'
    | 'RIVAL_LOSS'
    | 'SPEED_TRAP'
    | 'MISSION'
    | 'ONCOMING';
}

export interface RadarBlip {
  x: number; // -1..1 normalized road X
  z: number; // relative meters (-180..+15)
  type: TrafficVehicleType | 'coin' | 'rival';
  blinkerDir: -1 | 0 | 1;
  direction?: 1 | -1;
}

export interface HudSnapshot {
  gameState: GameState;
  score: number;
  multiplier: number;
  comboProgress: number; // 0..1
  nearMissChain: number;
  apexOverdrive: boolean;
  speedKmh: number;
  gear: number;
  rpm: number; // 0..1
  nitrous: number; // 0..100
  nitrousActive: boolean;
  braking: boolean;
  slipstream: number; // 0..1
  slingshotActive: boolean;
  shieldActive: boolean;
  shieldRechargeRemainingKm?: number | null;
  cameraMode: CameraMode;
  quality: QualityPreset;
  muted: boolean;
  sfxVolume: number;
  musicEnabled: boolean;
  musicVolume: number;
  musicTrackIndex: number;
  showFps: boolean;
  trafficMode: TrafficMode;
  touchControlMode: TouchControlMode;
  touchSensitivity: number;
  inOncomingLane: boolean;
  oncomingRiskActive: boolean;
  activeMission: ActiveMission | null;
  missionsCompleted: number;
  garageTuning: GarageTuningMap;
  callout: HudCallout | null;
  records: BestRecords;
  lastRun: RunStats | null;
  timeOfDay: TimeOfDay;
  carColor: 'default' | 'gold' | 'crimson' | 'white';
  distanceKm: number;
  zoneName?: string;
  biome?: string;
  routeShield?: string;
  districtTag?: string;
  zoneDescription?: string;
  routeCode?: string;
  routeSeed?: number;
  routeSummary?: string;
  zoneBanner?: string | null;
  coins: number;
  runCoins: number;
  selectedCar: CarId;
  unlockedCars: CarId[];
  checkpointFlash?: boolean;
  rival: RivalHudState | null;
  upcomingSpeedTrap: UpcomingSpeedTrap | null;
}

export interface TrafficEntity {
  id: number;
  type: TrafficVehicleType;
  lane: number;
  targetLane: number;
  x: number;
  z: number; // relative to world z; negative is ahead of player
  previousX?: number;
  previousZ?: number;
  speedMs: number;
  direction?: 1 | -1; // 1 = same direction as player, -1 = oncoming (two-way lanes 0 & 1)
  halfWidth: number;
  halfLength: number;
  height: number;
  colorIndex: number;
  nearMissed: boolean;
  laneChangeTimer: number;
  blinkerDir: -1 | 0 | 1; // -1 left, 1 right
  blinkerTime: number;
  returningToLane?: boolean;
  crashed: boolean;
  crashVx: number;
  crashVz: number;
  crashSpin: number;
  yaw: number;
}

export interface PlayerState {
  x: number;
  vx: number;
  z: number;
  speedMs: number; // m/s forward
  speedKmh: number;
  roll: number;
  yaw: number;
  pitch: number;
  gear: number;
  rpm: number; // 0..1
  nitrous: number; // 0..100
  nitrousActive: boolean;
  braking: boolean;
  slipstream: number; // 0..1 aerodynamic draft charge
  slingshotTimer: number; // >0 seconds of active slingshot surge
  scrapingSide: -1 | 0 | 1;
  backfireTimer: number;
  crashSpinVel: number;
  crashYaw: number;
  crashVx: number;
}

export interface InputIntent {
  steerLeft: boolean;
  steerRight: boolean;
  mouseTargetX: number | null; // road space X target from pointer
  useMouseSteering: boolean;
  nitrousHeld: boolean;
  brakeHeld?: boolean;
}

export interface SimTickEvents {
  nearMisses: NearMissEvent[];
  gearShift: 'up' | 'down' | null;
  backfirePop: boolean;
  scrapeIntensity: number; // 0..1
  scrapeSide: -1 | 0 | 1;
  crashTriggered: boolean;
  crashPoint: { x: number; z: number } | null;
  gameOverTriggered: boolean;
  coinsCollectedCount: number;
  shieldAbsorbed: boolean;
  shieldRecharged: boolean;
  slingshotTriggered: boolean;
  slingshotPoints: number;
  checkpointReached: boolean;
  streakCallout: string | null;
  streakBonusPoints?: number;
  rivalPrefetchNeeded: boolean;
  rivalApproaching: RivalProfile | null;
  rivalIntroTriggered: RivalProfile | null;
  rivalOutcome: RivalOutcomeEvent | null;
  speedTrap: SpeedTrapEvent | null;
  missionCompleted: MissionCompletedEvent | null;
}

export interface LeaderboardEntry {
  score: number;
  topSpeed: number;
  longestChain: number;
  distanceKm: number;
  nearMissCount: number;
  maxMultiplier: number;
  rivalsDefeated?: number;
  date: string; // ISO string
}
