export type GameState = 'title' | 'playing' | 'paused' | 'gameover';

export type TimeOfDay = 'midnight' | 'sunset';

export type CameraMode = 'chase' | 'hood' | 'bumper' | 'drone';

export type QualityPreset = 'ultra' | 'high' | 'smooth';

export type NearMissTier = 'CLOSE CALL' | 'RAZOR EDGE' | 'INSANE';

export type TrafficVehicleType =
  | 'sedan'
  | 'suv'
  | 'van'
  | 'sports'
  | 'truck'
  | 'motorcycle'
  | 'supercar';

export type CarId = 'apex_gtr' | 'phantom_hyperion' | 'titan_vulcan' | 'spectre_v12';

export interface CarSpec {
  id: CarId;
  name: string;
  subtitle: string;
  price: number;
  topSpeedKmh: number;
  handling: number; // 1..10
  acceleration: number; // 1..10
  nitroPower: number; // 1..10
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
}

export interface RunStats {
  score: number;
  topSpeed: number;
  longestChain: number;
  nearMissCount: number;
  distanceKm: number;
  maxMultiplier: number;
  coinsCollected: number;
  slingshotCount: number;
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
  worldX: number;
  worldZ: number;
}

export interface HudCallout {
  id: number;
  label: string;
  sublabel: string;
  tier: NearMissTier | 'OVERDRIVE' | 'SLINGSHOT';
}

export interface RadarBlip {
  x: number; // -1..1 normalized road X
  z: number; // relative meters (-180..+15)
  type: TrafficVehicleType | 'coin';
  blinkerDir: -1 | 0 | 1;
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
  cameraMode: CameraMode;
  quality: QualityPreset;
  muted: boolean;
  showFps: boolean;
  callout: HudCallout | null;
  records: BestRecords;
  lastRun: RunStats | null;
  timeOfDay: TimeOfDay;
  carColor: 'default' | 'gold' | 'crimson' | 'white';
  distanceKm: number;
  zoneName?: string;
  biome?: string;
  zoneBanner?: string | null;
  coins: number;
  runCoins: number;
  selectedCar: CarId;
  unlockedCars: CarId[];
  checkpointFlash?: boolean;
}

export interface TrafficEntity {
  id: number;
  type: TrafficVehicleType;
  lane: number;
  targetLane: number;
  x: number;
  z: number; // relative to world z; negative is ahead of player
  speedMs: number;
  halfWidth: number;
  halfLength: number;
  height: number;
  colorIndex: number;
  nearMissed: boolean;
  laneChangeTimer: number;
  blinkerDir: -1 | 0 | 1; // -1 left, 1 right
  blinkerTime: number;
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
}

export interface LeaderboardEntry {
  score: number;
  topSpeed: number;
  longestChain: number;
  distanceKm: number;
  nearMissCount: number;
  maxMultiplier: number;
  date: string; // ISO string
}
