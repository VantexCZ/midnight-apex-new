import * as THREE from 'three';
import { SoundEngine } from './audio';
import { WeatherAndEffects } from './effects';
import { HighwayEnvironment } from './environment';
import {
  getHighwayLateralOffset,
  getProceduralZoneAtDistance,
  getZoneAtDistance,
  sampleHighwayCurvature,
  setActiveProceduralMap,
  type CurvatureSample,
  type HighwayBiome,
} from './generator';
import {
  createRandomMapSeed,
  generateProceduralMap,
  isHighwayBiome,
  parseMapSeed,
  type ProceduralMapBlueprint,
} from './proceduralMap';
import {
  adaptExposure,
  computeAtmosphericLightingState,
  computePlayerVehicleLighting,
} from './lightingPhysics';
import {
  computeHighwayRelativePitch,
  getHighwayElevation,
  getHighwayElevationSlope,
  sampleHighwayRelativeElevation,
} from './horizonOptics';
import { RIVAL_WIN_GAP_METERS, RivalStoryDirector } from './rivalDirector';
import {
  PLAYER_MAX_X,
  ROAD_HALF_WIDTH,
  RaceSimulation,
  buyCar,
  clamp,
  damp,
  loadSettings,
  loadTotalCoins,
  loadUnlockedCars,
  saveSelectedCar,
  saveSettings,
  saveTotalCoins,
} from './simulation';
import {
  createMaterialTextureLibrary,
  createNightCityEnvironment,
  createSunsetCityEnvironment,
  type MaterialTextureLibrary,
} from './textures';
import {
  applyVisualTuningPatch,
  loadGarageTuning,
  purchaseUpgradeWithCoins,
  type VisualTuningPatch,
} from './tuning';
import {
  DEFAULT_TOUCH_CONTROL_MODE,
  DEFAULT_TOUCH_SENSITIVITY,
  beginTouchDrag,
  clampTouchSensitivity,
  computeResponsiveCameraAdjustment,
  createTouchDragSession,
  endTouchDrag,
  normalizeTouchControlMode,
  resetTouchDrag,
  triggerMobileHaptic,
  updateTouchDrag,
  type TouchDragSession,
} from './mobileControls';
import type {
  CameraMode,
  CarId,
  GarageTuningMap,
  HudCallout,
  HudSnapshot,
  InputIntent,
  QualityPreset,
  RadarBlip,
  RivalPhase,
  TimeOfDay,
  TouchControlMode,
  TrafficMode,
  UpgradeCategory,
} from './types';
import {
  TrafficVehicleFactory,
  buildPlayerHypercar,
  buildRivalSupercar,
  type PlayerVehicleRig,
  type RivalVehicleRig,
  type TrafficVehicleRig,
} from './vehicles';

export const MAX_RADAR_BLIPS = 40;

export interface LiveTelemetryFrame {
  speedKmh: number;
  gear: number;
  rpm: number;
  nitrous: number;
  nitrousActive: boolean;
  braking: boolean;
  slipstream: number;
  slingshotActive: boolean;
  score: number;
  multiplier: number;
  comboProgress: number;
  apexOverdrive: boolean;
  fps: number;
  frameMs: number;
  fpsUpdated: boolean;
  distanceKm: number;
  zoneName?: string;
  runCoins: number;
  coins: number;
  shieldActive: boolean;
  playerNormX: number;
  recommendedLane: number;
  radarBlipCount: number;
  radarBlips: RadarBlip[];
  rivalActive: boolean;
  rivalPhase: RivalPhase | null;
  rivalGapMeters: number;
  rivalAccentHex: string;
  trafficMode: TrafficMode;
  inOncomingLane: boolean;
}

export interface EngineCallbacks {
  onHudState: (snapshot: HudSnapshot) => void;
  onLiveTelemetry: (frame: LiveTelemetryFrame) => void;
}

const CAMERA_ORDER: CameraMode[] = ['chase', 'hood', 'bumper', 'drone'];

function detectSoftwareWebGLFromContext(gl: WebGLRenderingContext | WebGL2RenderingContext | null): boolean {
  if (!gl) return true;
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function createSafeWebGLRenderer(): THREE.WebGLRenderer {
  const attempts: THREE.WebGLRendererParameters[] = [
    { antialias: true, powerPreference: 'high-performance' },
    { antialias: false, powerPreference: 'default' },
    { antialias: false },
  ];
  let lastError: unknown = null;
  for (const opts of attempts) {
    try {
      return new THREE.WebGLRenderer(opts);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to initialize WebGL graphics context.');
}

export class MidnightMaxEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private contextLost = false;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private nightEnvMap: THREE.Texture;
  private sunsetEnvMap: THREE.Texture | null = null;
  private textures: MaterialTextureLibrary;
  private highway: HighwayEnvironment;
  private playerRig: PlayerVehicleRig;
  private rivalRig: RivalVehicleRig;
  private rivalDirector: RivalStoryDirector;
  private trafficFactory: TrafficVehicleFactory;
  private trafficMeshes = new Map<number, TrafficVehicleRig>();
  private effects: WeatherAndEffects;
  private sound: SoundEngine;
  private sim: RaceSimulation;
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private rivalIntroWasLocked = false;
  private runGeneration = 0;

  // Active procedural map blueprint & launch seeding state
  private currentMap!: ProceduralMapBlueprint;
  private mapUsedInRun = false;
  private pinnedUrlSeed: number | null = null;
  private pinnedStartBiome: HighwayBiome | undefined;
  private readonly _fogTargetColor = new THREE.Color(0x040812);

  // State & settings
  private cameraMode: CameraMode = 'chase';
  private quality: QualityPreset = 'high';
  private showFps = false;
  private callout: HudCallout | null = null;
  private calloutTimer = 0;
  private calloutProtectTimer = 0;
  private nextCalloutId = 1;
  private checkpointFlashTimer = 0;
  private speedTrapFlashTimer = 0;
  private speedTrapFlashPassed = true;
  private lastSpeedTrapGateMeters = 1500;
  private zoneBanner: string | null = null;
  private zoneBannerTimer = 0;
  private lastZoneName = '';
  private timeOfDay: TimeOfDay = 'midnight';
  private carColor: 'default' | 'gold' | 'crimson' | 'white' = 'default';
  private previewCarId: CarId | null = null;
  private displayedCarId: CarId = 'apex_gtr';
  private cachedTotalCoins = 0;
  private cachedUnlockedCars: CarId[] = ['apex_gtr'];
  private trafficMode: TrafficMode = 'one_way';
  private touchControlMode: TouchControlMode = DEFAULT_TOUCH_CONTROL_MODE;
  private touchSensitivity: number = DEFAULT_TOUCH_SENSITIVITY;
  private isCoarsePointer = false;
  private garageTuning: GarageTuningMap = loadGarageTuning();

  // Input state
  private input: InputIntent = {
    steerLeft: false,
    steerRight: false,
    mouseTargetX: null,
    useMouseSteering: false,
    nitrousHeld: false,
    brakeHeld: false,
  };
  private keysHeld = new Set<string>();
  private pointerDown = false;
  private touchBrakeHeld = false;
  private touchNitrousHeld = false;
  private touchSteerLeftHeld = false;
  private touchSteerRightHeld = false;
  private readonly touchDragSession: TouchDragSession = createTouchDragSession();
  private titleOrbitYaw = 0;
  private titleOrbitTargetYaw = 0;
  private titleOrbitDragging = false;
  private titleOrbitPointerId: number | null = null;
  private titleOrbitLastX = 0;

  // Loop, timing & rolling FPS meter (zero-allocation)
  private frameId = 0;
  private disposed = false;
  private lastNow = 0;
  private elapsedTime = 0;
  private lastHudPush = 0;
  private sprayTimer = 0;
  private lightningTimer = 14;
  private lightningActive = 0;
  private adaptedExposure = 1.22;
  private lastWetness = 1;
  private lastVolumetricScatter = 1;
  private fpsSampleStart = 0;
  private fpsFrameCount = 0;
  private smoothedFps = 60;
  private smoothedFrameMs = 16.6;

  // Pre-allocated reusable objects for zero GC inside requestAnimationFrame
  private readonly _activeTrafficIds = new Set<number>();
  private readonly _curveScratch: CurvatureSample = { curvature: 0, lateralOffset: 0 };
  private readonly _audioState = {
    playing: false,
    paused: false,
    speedKmh: 0,
    rpm: 0,
    gear: 1,
    nitrousActive: false,
    braking: false,
    slipstream: 0,
    slingshotActive: false,
    carId: 'apex_gtr' as CarId,
    overdrive: false,
    scrapeIntensity: 0,
    inTunnel: false,
    isSunset: false,
    inOncomingLane: false,
    rivalActive: false,
  };
  private readonly _camPos = new THREE.Vector3(0, 2.5, 6.2);
  private readonly _camLook = new THREE.Vector3(0, 1.0, -18);
  private readonly _desiredCamPos = new THREE.Vector3();
  private readonly _desiredCamLook = new THREE.Vector3();
  private readonly _telemetryFrame: LiveTelemetryFrame = {
    speedKmh: 0,
    gear: 1,
    rpm: 0,
    nitrous: 100,
    nitrousActive: false,
    braking: false,
    slipstream: 0,
    slingshotActive: false,
    score: 0,
    multiplier: 1,
    comboProgress: 0,
    apexOverdrive: false,
    fps: 60,
    frameMs: 16.6,
    fpsUpdated: false,
    distanceKm: 0,
    runCoins: 0,
    coins: 0,
    shieldActive: false,
    playerNormX: 0,
    recommendedLane: -1,
    radarBlipCount: 0,
    radarBlips: Array.from({ length: MAX_RADAR_BLIPS }, () => ({
      x: 0,
      z: 0,
      type: 'sedan' as const,
      blinkerDir: 0 as const,
      direction: 1 as const,
    })),
    rivalActive: false,
    rivalPhase: null,
    rivalGapMeters: 0,
    rivalAccentHex: '#a855f7',
    trafficMode: 'one_way',
    inOncomingLane: false,
  };
  private readonly _boundTick = (): void => this.tick();
  private camFov = 60;
  private camRoll = 0;

  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, autostart = false) {
    this.container = container;
    this.callbacks = callbacks;
    this.sim = new RaceSimulation();
    this.sound = new SoundEngine();

    // Load user persistent settings & cached profile state
    const savedSettings = loadSettings();
    this.quality = savedSettings.quality;
    this.timeOfDay = savedSettings.timeOfDay;
    this.carColor = savedSettings.carColor;
    this.cameraMode = savedSettings.cameraMode;
    this.showFps = savedSettings.showFps;
    this.displayedCarId = this.sim.selectedCar;
    this.cachedTotalCoins = loadTotalCoins();
    this.cachedUnlockedCars = loadUnlockedCars();
    this.trafficMode = savedSettings.trafficMode;
    this.touchControlMode = normalizeTouchControlMode(savedSettings.touchControlMode);
    this.touchSensitivity = clampTouchSensitivity(savedSettings.touchSensitivity);
    this.isCoarsePointer =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    this.garageTuning = loadGarageTuning();
    this.sim.setTrafficMode(this.trafficMode);
    this.sim.setGarageTuning(this.garageTuning);
    this.sound.setSfxVolume(savedSettings.sfxVolume);
    this.sound.setMusicEnabled(savedSettings.musicEnabled);
    this.sound.setMusicVolume(savedSettings.musicVolume);
    this.sound.setOnMusicTrackChange(() => {
      this.pushHudState(true);
    });
    if (savedSettings.muted) {
      this.sound.setMuted(true);
    }

    // 1. Modern HDR WebGLRenderer (inspect real context directly — never create/lose a probe context!)
    this.renderer = createSafeWebGLRenderer();
    this.isSoftwareGl = detectSoftwareWebGLFromContext(this.renderer.getContext());
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    this.renderer.setPixelRatio(this.computeTargetPixelRatio(this.quality));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initW = Math.max(1, container.clientWidth || window.innerWidth);
    const initH = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(initW, initH);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    container.appendChild(this.renderer.domElement);

    // 2. Scene, horizon-matched rain mist FogExp2 & PMREM HDRI
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x040812);
    this.scene.fog = new THREE.FogExp2(0x040812, 0.0082);

    this.nightEnvMap = createNightCityEnvironment(this.renderer);
    this.scene.environment = this.nightEnvMap;

    // 3. Camera
    this.camera = new THREE.PerspectiveCamera(60, initW / initH, 0.15, 520);
    this.camera.position.copy(this._camPos);

    // 4. Sculpted 3-Point Nocturnal/Sunset Rig + 2x pooled leapfrogging overhead PointLights
    this.hemiLight = new THREE.HemisphereLight(0x5c86c8, 0x1a1510, 1.10);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffbe78, 1.75);
    this.keyLight.position.set(14, 26, 10);
    this.keyLight.castShadow = !this.isSoftwareGl && this.quality !== 'smooth';
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 68;
    this.keyLight.shadow.camera.left = -16;
    this.keyLight.shadow.camera.right = 16;
    this.keyLight.shadow.camera.top = 18;
    this.keyLight.shadow.camera.bottom = -16;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.025;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    // Cool opposing rim light to carve out specular body lines along car flanks
    this.rimLight = new THREE.DirectionalLight(0x52b6ff, 0.85);
    this.rimLight.position.set(-16, 12, -14);
    this.rimLight.castShadow = false;
    this.scene.add(this.rimLight);

    this.applyQualitySettings(this.quality);

    // 5. Build procedural PBR textures, instanced highway, sculpted hypercar, pooled traffic & effects
    this.textures = createMaterialTextureLibrary(this.renderer);
    this.highway = new HighwayEnvironment(this.textures);

    // Generate a fresh procedural route on every launch (honoring optional ?seed= and ?biome= query params)
    const urlParams = new URLSearchParams(window.location.search);
    const seedParam = urlParams.get('seed');
    const biomeParam = urlParams.get('biome');
    this.pinnedUrlSeed = seedParam ? parseMapSeed(seedParam) : null;
    this.pinnedStartBiome = isHighwayBiome(biomeParam) ? biomeParam : undefined;
    const initialSeed = this.pinnedUrlSeed ?? createRandomMapSeed();
    this.generateAndApplyNewMap(initialSeed, this.pinnedStartBiome, false);
    this.highway.setTrafficMode(this.trafficMode);

    this.applyTimeOfDayVisuals();
    this.scene.add(this.highway.group);

    // Expose a lightweight read/test bridge for deterministic route & biome inspection
    (window as unknown as Record<string, unknown>).__MIDNIGHT_MAX__ = {
      getMapInfo: () => ({
        seed: this.currentMap.seed,
        routeCode: this.currentMap.routeCode,
        routeSummary: this.currentMap.routeSummary,
        horizonProfileSeed: this.currentMap.horizonProfileSeed,
        currentZone: getProceduralZoneAtDistance(this.sim.distanceMeters),
        zones: this.currentMap.zones.slice(0, 6).map((z) => ({
          name: z.name,
          biome: z.biome,
          routeShield: z.routeShield,
          districtTag: z.districtTag,
          startKm: z.startKm,
          endKm: z.endKm,
        })),
      }),
      regenerateMap: (seed?: number, biome?: HighwayBiome) =>
        this.regenerateProceduralMap(seed, biome),
      jumpToDistance: (meters: number) => {
        this.sim.distanceMeters = Math.max(0, meters);
        this.highway.update(0, 0, this.elapsedTime, this.sim.overdriveIntensity, this.sim.distanceMeters);
        const gateMeters =
          this.speedTrapFlashTimer > 0 ? this.lastSpeedTrapGateMeters : this.sim.nextSpeedTrapMeters;
        const trapTargetKmh = this.sim.getSpeedTrapTargetKmh(this.sim.speedTrapIndex);
        this.highway.updateSpeedTrapGate(
          gateMeters,
          this.sim.distanceMeters,
          Math.round(this.sim.player.speedKmh) >= trapTargetKmh,
          this.speedTrapFlashTimer,
          this.speedTrapFlashPassed,
          this.elapsedTime,
          this.sim.state !== 'title',
        );
        if (this.timeOfDay === 'midnight') {
          const targetHex = this.highway.getTargetFogColorHex();
          if (this.scene.fog instanceof THREE.FogExp2) this.scene.fog.color.setHex(targetHex);
          if (this.scene.background instanceof THREE.Color) this.scene.background.setHex(targetHex);
        }
        const pJump = this.sim.player;
        const pJumpWorldX = pJump.x + getHighwayLateralOffset(this.sim.distanceMeters);
        const jumpClip = this.highway.getVisibleTunnelClipZ();
        this.syncPlayerVisuals(0);
        this.syncLightingRig(0, true);
        this.syncTrafficVisuals(0);
        this.effects.update(
          0.016,
          this.elapsedTime,
          pJumpWorldX,
          pJump.speedMs,
          this.sim.overdriveIntensity,
          pJump.nitrousActive,
          this.quality,
          this.lightningActive,
          this.highway.isTunnelBiome(),
          this.timeOfDay === 'sunset',
          this.highway.getTunnelPresence(),
          jumpClip.active ? jumpClip.minZ : 1e6,
          jumpClip.active ? jumpClip.maxZ : -1e6,
        );
        this.pushHudState(true);
        this.emitLiveTelemetry(false);
        this.updateCamera(0);
        this.effects.render(
          this.renderer,
          this.scene,
          this.camera,
          this.isSoftwareGl,
          this.quality,
        );
      },
      setTimeOfDay: (mode: TimeOfDay) => {
        this.setTimeOfDay(mode);
        this.syncLightingRig(0, true);
      },
      setTrafficMode: (mode: TrafficMode) => this.setTrafficMode(mode),
      setTouchControlMode: (mode: TouchControlMode) => this.setTouchControlMode(mode),
      getLightingTelemetry: () => {
        const dist = this.sim.distanceMeters;
        const baseElev = getHighwayElevation(dist);
        const baseSlope = getHighwayElevationSlope(dist);
        return {
          timeOfDay: this.timeOfDay,
          tunnelPresence: this.highway.getTunnelPresence(),
          adaptedExposure: this.adaptedExposure,
          keyIntensity: this.keyLight.intensity,
          hemiIntensity: this.hemiLight.intensity,
          rimIntensity: this.rimLight.intensity,
          headlightIntensity: this.playerRig.headlightSpot.intensity,
          rearLightIntensity: this.playerRig.rearBounceLight.intensity,
          wetness: this.lastWetness,
          volumetricScatter: this.lastVolumetricScatter,
          highwaySlope: baseSlope,
          horizonElev180: sampleHighwayRelativeElevation(-180, dist, baseElev, baseSlope),
          horizonElev320: sampleHighwayRelativeElevation(-320, dist, baseElev, baseSlope),
        };
      },
      getState: () => ({
        state: this.sim.state,
        trafficMode: this.trafficMode,
        touchControlMode: this.touchControlMode,
        touchSensitivity: this.touchSensitivity,
        playerX: this.sim.player.x,
        nitrousActive: this.sim.player.nitrousActive,
        inOncomingLane: this.sim.inOncomingLane,
        activeMission: this.sim.activeMission,
        missionsCompleted: this.sim.missionsCompleted,
        trafficCount: this.sim.traffic.length,
        oncomingCount: this.sim.traffic.filter((t) => t.direction === -1).length,
      }),
    };

    this.playerRig = buildPlayerHypercar(
      this.textures,
      this.carColor,
      this.sim.selectedCar,
      this.garageTuning[this.sim.selectedCar],
    );
    this.scene.add(this.playerRig.group);
    this.syncLightingRig(0, true);

    this.rivalRig = buildRivalSupercar(this.textures);
    this.scene.add(this.rivalRig.group);
    this.rivalDirector = new RivalStoryDirector({
      endpointUrl: `${import.meta.env.BASE_URL}api/rival-story`,
      // Static GitHub Pages builds have no server for generated stories.
      ...(window.location.hostname.endsWith('.github.io') ? { fetcher: null } : {}),
    });

    this.trafficFactory = new TrafficVehicleFactory(this.textures);
    this.scene.add(this.trafficFactory.poolRoot);

    this.effects = new WeatherAndEffects(
      this.renderer,
      this.scene,
      this.camera,
      this.textures,
      this.isSoftwareGl,
    );
    this.scene.add(this.effects.group);

    // Pre-warm shaders on GPU (skip on software WebGL)
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();

    if (autostart) {
      this.startGame(false);
    } else {
      this.syncBodyState();
      this.pushHudState(true);
    }

    // Snap camera to initial framing and render Frame 0 synchronously so first paint is never black
    const p = this.sim.player;
    const pWorldX0 = p.x + getHighwayLateralOffset(this.sim.distanceMeters);
    const camAdj0 = computeResponsiveCameraAdjustment(this.camera.aspect);
    if (this.sim.state === 'title') {
      this.frameGarage(pWorldX0, 0, this._camPos, this._camLook);
      this.camFov = 50 + camAdj0.extraFov * 0.45;
    }
    this.camera.fov = this.camFov;
    this.camera.updateProjectionMatrix();
    this.syncPlayerVisuals(0.016);
    this.syncTrafficVisuals(0.016);
    const clip0 = this.highway.getVisibleTunnelClipZ();
    this.effects.update(
      0.016,
      0,
      pWorldX0,
      p.speedMs,
      0,
      false,
      this.quality,
      0,
      this.highway.isTunnelBiome(),
      this.timeOfDay === 'sunset',
      this.highway.getTunnelPresence(),
      clip0.active ? clip0.minZ : 1e6,
      clip0.active ? clip0.maxZ : -1e6,
    );
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);
    this.effects.render(
      this.renderer,
      this.scene,
      this.camera,
      this.isSoftwareGl,
      this.quality,
    );

    this.lastNow = performance.now();
    this.fpsSampleStart = this.lastNow;
    this.scheduleNextFrame();
  }

  private computeTargetPixelRatio(preset: QualityPreset): number {
    if (this.isSoftwareGl) return 1;
    const maxCap = this.isCoarsePointer ? 1.25 : 1.5;
    return preset === 'ultra' ? Math.min(window.devicePixelRatio || 1, maxCap) : 1;
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerCancel);
    window.addEventListener('blur', this.handleFocusLoss);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    } else {
      window.addEventListener('resize', this.handleResize);
    }
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    if (this.sim.state === 'playing' && !this.sim.crashing) {
      this.pauseGame();
    }
  };

  private handleContextRestored = (): void => {
    if (this.disposed) return;
    this.contextLost = false;
    this.lastNow = performance.now();
    this.applyResize(true);
    this.scheduleNextFrame();
  };

  private handleResize = (): void => {
    this.applyResize(false);
  };

  private applyResize(force: boolean): void {
    if (this.disposed || this.contextLost) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    if (
      !force &&
      Math.round(this.renderer.domElement.clientWidth) === width &&
      Math.round(this.renderer.domElement.clientHeight) === height &&
      Math.abs(this.camera.aspect - width / height) < 0.001
    ) {
      return;
    }
    const prevAspect = this.camera.aspect;
    const nextAspect = width / height;
    this.camera.aspect = nextAspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.effects.setPixelRatio(this.renderer.getPixelRatio());
    this.effects.resize(width, height);
    if (Math.abs(nextAspect - prevAspect) > 0.25) {
      this.updateCamera(1.0);
    }
    this.effects.render(
      this.renderer,
      this.scene,
      this.camera,
      this.isSoftwareGl,
      this.quality,
    );
  }

  private clearHeldInputs(): void {
    this.keysHeld.clear();
    this.pointerDown = false;
    this.titleOrbitDragging = false;
    this.titleOrbitPointerId = null;
    this.touchBrakeHeld = false;
    this.touchNitrousHeld = false;
    this.touchSteerLeftHeld = false;
    this.touchSteerRightHeld = false;
    resetTouchDrag(this.touchDragSession);
    this.input.steerLeft = false;
    this.input.steerRight = false;
    this.input.useMouseSteering = false;
    this.input.mouseTargetX = null;
    this.input.nitrousHeld = false;
    this.input.brakeHeld = false;
  }

  private handleFocusLoss = (): void => {
    this.clearHeldInputs();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearHeldInputs();
      if (this.sim.state === 'playing' && !this.sim.crashing) {
        this.pauseGame();
      }
    }
  };

  private syncInputFromKeys(): void {
    this.input.steerLeft =
      this.touchSteerLeftHeld ||
      this.keysHeld.has('ArrowLeft') ||
      this.keysHeld.has('KeyA');
    this.input.steerRight =
      this.touchSteerRightHeld ||
      this.keysHeld.has('ArrowRight') ||
      this.keysHeld.has('KeyD');
    this.input.brakeHeld =
      this.touchBrakeHeld ||
      this.keysHeld.has('KeyS') ||
      this.keysHeld.has('ArrowDown');
    this.input.nitrousHeld =
      !this.input.brakeHeld &&
      (this.pointerDown ||
        this.touchNitrousHeld ||
        this.keysHeld.has('Space') ||
        this.keysHeld.has('KeyW') ||
        this.keysHeld.has('ArrowUp'));
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    // Keep native keyboard controls available for sliders, buttons and dialogs.
    const target = e.target;
    if (e.defaultPrevented || document.querySelector('[data-modal-overlay="true"]')) return;
    if (target instanceof HTMLElement && (
      target.isContentEditable || target.matches('input, select, textarea') ||
      ((code === 'Enter' || code === 'Space') && target.closest('button, a'))
    )) return;

    if (this.sim.state === 'playing' && (code === 'Space' || code.startsWith('Arrow'))) {
      e.preventDefault();
    }
    if (e.repeat) return;
    this.sound.unlock();

    // Dramatic Rival Dossier dismissal via Space or Enter (respects 0.5s safety lock)
    if (this.sim.state === 'rival_intro') {
      if (code === 'Space' || code === 'Enter') {
        e.preventDefault();
        this.acceptRivalChallenge();
      }
      return;
    }

    // Title or Game Over instant start/restart via Enter or Space
    if ((this.sim.state === 'title' || this.sim.state === 'gameover') &&
        (code === 'Enter' || code === 'Space')) {
      e.preventDefault();
      this.startGame();
      return;
    }

    // Pause toggle via Escape or P
    if (code === 'Escape' || code === 'KeyP') {
      if (this.sim.state === 'playing' && !this.sim.crashing) {
        this.pauseGame();
      } else if (this.sim.state === 'paused') {
        this.resumeGame();
      }
      return;
    }

    // Quick-restart run from Pause menu via R
    if (code === 'KeyR' && this.sim.state === 'paused') {
      e.preventDefault();
      this.startGame();
      return;
    }

    // Camera switch via C
    if (code === 'KeyC') {
      this.cycleCamera();
      return;
    }

    // Audio mute toggle via M
    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    // Optional FPS / frame-time readout toggle via F
    if (code === 'KeyF') {
      this.toggleFps();
      return;
    }

    if (this.sim.state !== 'playing') return;

    // Steering keys override mouse steering until mouse moves again
    if (code === 'ArrowLeft' || code === 'ArrowRight' || code === 'KeyA' || code === 'KeyD') {
      this.input.useMouseSteering = false;
    }

    this.keysHeld.add(code);
    this.syncInputFromKeys();
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
    this.syncInputFromKeys();
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.sim.state === 'title') {
      if (
        this.titleOrbitDragging &&
        (this.titleOrbitPointerId === null || this.titleOrbitPointerId === e.pointerId)
      ) {
        const dx = e.clientX - this.titleOrbitLastX;
        this.titleOrbitLastX = e.clientX;
        this.titleOrbitTargetYaw += dx * 0.0085;
      }
      return;
    }
    if (this.sim.state !== 'playing') return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0) return;

    if (e.pointerType === 'touch') {
      if (this.touchControlMode !== 'drag') return;
      const targetX = updateTouchDrag(
        this.touchDragSession,
        e.pointerId,
        e.clientX,
        rect.width,
        this.touchSensitivity,
        PLAYER_MAX_X,
      );
      if (targetX !== null) {
        this.input.mouseTargetX = targetX;
        this.input.useMouseSteering = true;
      }
      return;
    }

    if (e.target instanceof Element && e.target.closest('button, input, select, textarea, a, [data-ui-interactive="true"]')) return;

    // Desktop mouse steering: map horizontal viewport position with generous outer deadzones
    const norm = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const roadTarget = clamp(norm * (PLAYER_MAX_X * 1.18), -PLAYER_MAX_X, PLAYER_MAX_X);
    this.input.mouseTargetX = roadTarget;
    this.input.useMouseSteering = true;
  };

  private handlePointerDown = (e: PointerEvent): void => {
    // Always unlock Web Audio on any user gesture (crucial for iOS Safari & Android Chrome)
    this.sound.unlock();

    // Ignore clicks on UI buttons/overlays or when an overlay modal is open
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.closest('button, input, select, textarea, a, [data-ui-interactive="true"]') ||
        document.querySelector('[data-modal-overlay="true"]'))
    ) {
      return;
    }

    if (this.sim.state === 'title') {
      if (e.button === 0 || e.pointerType === 'touch') {
        if (!this.titleOrbitDragging) {
          this.titleOrbitDragging = true;
          this.titleOrbitPointerId = e.pointerId;
          this.titleOrbitLastX = e.clientX;
        }
      }
      return;
    }

    if (this.sim.state === 'playing') {
      if (e.pointerType === 'touch') {
        // Touch canvas strictly steers in 'drag' mode; dedicated NOS/BRK buttons handle boost & braking.
        // Never set pointerDown=true on touch so steering never burns Nitrous unintentionally!
        if (this.touchControlMode === 'drag') {
          const claimed = beginTouchDrag(
            this.touchDragSession,
            e.pointerId,
            e.clientX,
            this.sim.player.x,
          );
          if (claimed) {
            this.input.mouseTargetX = this.sim.player.x;
            this.input.useMouseSteering = true;
          }
        }
        return;
      }
      if (e.button === 0) {
        this.pointerDown = true;
        this.syncInputFromKeys();
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.titleOrbitPointerId === e.pointerId) {
      this.titleOrbitDragging = false;
      this.titleOrbitPointerId = null;
    }
    if (e.pointerType === 'touch') {
      if (endTouchDrag(this.touchDragSession, e.pointerId)) {
        // Hold current lane smoothly once thumb lifts instead of snapping back
        this.input.mouseTargetX = this.sim.player.x;
        this.input.useMouseSteering = false;
      }
      return;
    }
    this.pointerDown = false;
    this.titleOrbitDragging = false;
    this.syncInputFromKeys();
  };

  private handlePointerCancel = (e: PointerEvent): void => {
    if (this.titleOrbitPointerId === e.pointerId) {
      this.titleOrbitDragging = false;
      this.titleOrbitPointerId = null;
    }
    if (e.pointerType === 'touch') {
      if (endTouchDrag(this.touchDragSession, e.pointerId)) {
        this.input.mouseTargetX = this.sim.player.x;
        this.input.useMouseSteering = false;
      }
      return;
    }
    this.pointerDown = false;
    this.syncInputFromKeys();
  };

  // --- Public UI Controls ---

  public setTouchSteerLeft(held: boolean): void {
    this.sound.unlock();
    this.touchSteerLeftHeld = held;
    if (held) {
      this.input.useMouseSteering = false;
    }
    this.syncInputFromKeys();
  }

  public setTouchSteerRight(held: boolean): void {
    this.sound.unlock();
    this.touchSteerRightHeld = held;
    if (held) {
      this.input.useMouseSteering = false;
    }
    this.syncInputFromKeys();
  }

  public setTouchBrake(held: boolean): void {
    this.sound.unlock();
    this.touchBrakeHeld = held;
    this.syncInputFromKeys();
  }

  public setTouchNitrous(held: boolean): void {
    this.sound.unlock();
    this.touchNitrousHeld = held;
    this.syncInputFromKeys();
  }

  public setTouchControlMode(mode: TouchControlMode): void {
    const normalized = normalizeTouchControlMode(mode);
    if (this.touchControlMode === normalized) return;
    this.touchControlMode = normalized;
    this.touchSteerLeftHeld = false;
    this.touchSteerRightHeld = false;
    resetTouchDrag(this.touchDragSession);
    this.input.useMouseSteering = false;
    this.syncInputFromKeys();
    saveSettings({ touchControlMode: normalized });
    this.pushHudState(true);
  }

  public setTouchSensitivity(sensitivity: number): void {
    const clamped = clampTouchSensitivity(sensitivity);
    this.touchSensitivity = clamped;
    saveSettings({ touchSensitivity: clamped });
    this.pushHudState(true);
  }

  public startGame(fromUserGesture = true): void {
    this.runGeneration += 1;
    if (fromUserGesture) {
      this.sound.unlock();
    }
    this.sound.setPaused(false);
    this.clearHeldInputs();
    this.titleOrbitYaw = 0;
    this.titleOrbitTargetYaw = 0;

    // Ensure 3D vehicle matches equipped car (clear any garage hover preview)
    this.previewCarId = null;
    this.rebuildPlayerRigIfNeeded(this.sim.selectedCar);

    // Blur focused DOM button so Space/Enter never re-clicks it
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    // First run seamlessly launches down the procedurally generated route already showcased on Title.
    // Every subsequent restart generates a brand-new procedural highway map automatically!
    if (this.mapUsedInRun && this.pinnedUrlSeed === null) {
      this.generateAndApplyNewMap(createRandomMapSeed(), this.pinnedStartBiome, false);
    }
    this.mapUsedInRun = true;

    this.callout = null;
    this.calloutTimer = 0;
    this.calloutProtectTimer = 0;
    this.checkpointFlashTimer = 0;
    this.speedTrapFlashTimer = 0;
    this.lastSpeedTrapGateMeters = 1500;
    this.zoneBanner = null;
    this.zoneBannerTimer = 0;
    this.rivalIntroWasLocked = false;
    this.rivalRig.group.visible = false;
    this.sim.startRun(this.sim.selectedCar);
    // An orbit or crash can leave the car outside a narrow phone viewport.
    this.updateCamera(1);
    this.lastNow = performance.now();
    this.cachedTotalCoins = loadTotalCoins();

    // Optional ?rival=1 or ?rival=dossier query parameter accelerates verification
    const params = new URLSearchParams(window.location.search);
    const rivalParam = params.get('rival');
    if (rivalParam === '1') {
      this.sim.nextRivalTriggerMeters = 50;
    }

    // Asynchronously pre-fetch first AI rival story in the background so encounter never stutters
    this.rivalDirector.resetForNewRun();
    this.prefetchRivalStory();

    if (rivalParam === 'dossier') {
      const rival = this.sim.triggerRivalEncounter();
      this.rivalDirector.markEncountered(rival.profile);
      rival.z = -12.8;
      rival.gapMeters = -12.8;
      this.rivalRig.setAccentHex(rival.profile.accentHex);
    }

    this.lastZoneName = getZoneAtDistance(0).name;
    this.syncBodyState();
    this.pushHudState(true);
  }

  private prefetchRivalStory(): void {
    if (this.sim.hasBufferedRivalProfile()) return;
    const gen = this.runGeneration;
    const zone = getZoneAtDistance(this.sim.nextRivalTriggerMeters);
    const carNames: Record<CarId, string> = {
      apex_gtr: 'APEX GT-R',
      phantom_hyperion: 'PHANTOM HYPERION',
      titan_vulcan: 'TITAN VULCAN',
      spectre_v12: 'SPECTRE V12',
      valkyrie_xr: 'VALKYRIE X-R',
    };
    const ctx = {
      zoneName: zone.name,
      biome: zone.biome,
      distanceKm: Number((this.sim.nextRivalTriggerMeters / 1000).toFixed(1)),
      playerCarName: carNames[this.sim.selectedCar] ?? 'APEX GT-R',
      encounterIndex: this.sim.rivalEncountersCompleted,
    };
    void this.rivalDirector.prefetchNext(ctx).then(() => {
      if (
        !this.disposed &&
        gen === this.runGeneration &&
        ctx.encounterIndex === this.sim.rivalEncountersCompleted &&
        !this.sim.activeRival &&
        !this.sim.hasBufferedRivalProfile()
      ) {
        const profile = this.rivalDirector.consumeNext(ctx);
        this.sim.setBufferedRivalProfile(profile);
      }
    });
  }

  public acceptRivalChallenge(): void {
    if (this.sim.acceptRivalChallenge()) {
      this.sound.unlock();
      this.clearHeldInputs();
      this.rivalIntroWasLocked = false;
      this.updateCamera(1);
      this.lastNow = performance.now();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      this.syncBodyState();
      this.pushHudState(true);
    }
  }

  public pauseGame(): void {
    if (this.sim.state !== 'playing' || this.sim.crashing) return;
    this.sim.pause();
    this.clearHeldInputs();
    this.sound.setPaused(true);
    this.syncBodyState();
    this.pushHudState(true);
  }

  public resumeGame(): void {
    this.sound.unlock();
    this.clearHeldInputs();
    this.sim.resume();
    this.lastNow = performance.now();
    this.sound.setPaused(false);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.syncBodyState();
    this.pushHudState(true);
  }

  public returnToTitle(): void {
    this.runGeneration += 1;
    this.clearHeldInputs();
    this.callout = null;
    this.calloutTimer = 0;
    this.calloutProtectTimer = 0;
    this.checkpointFlashTimer = 0;
    this.speedTrapFlashTimer = 0;
    this.zoneBanner = null;
    this.zoneBannerTimer = 0;
    this.rivalRig.group.visible = false;
    this.sim.returnToTitle();
    // Show the next route in the garage before launching it.
    if (this.mapUsedInRun && this.pinnedUrlSeed === null) {
      this.generateAndApplyNewMap(createRandomMapSeed(), this.pinnedStartBiome, false);
    }
    this.lastZoneName = getZoneAtDistance(0).name;
    this.highway.update(0, 0, this.elapsedTime, 0, 0);
    if (this.timeOfDay === 'midnight') {
      const targetHex = this.highway.getTargetFogColorHex();
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.setHex(targetHex);
      }
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.setHex(targetHex);
      }
    }
    this.cachedTotalCoins = loadTotalCoins();
    this.sound.setPaused(false);
    this.syncBodyState();
    this.pushHudState(true);
  }

  private generateAndApplyNewMap(
    seed: number,
    forcedStartBiome?: HighwayBiome,
    notifyHud = true,
  ): void {
    const map = generateProceduralMap(seed, { forcedStartBiome });
    this.currentMap = map;
    setActiveProceduralMap(map);
    this.highway.applyProceduralMap(map);
    this.mapUsedInRun = false;
    this.lastZoneName = map.zones[0]?.name ?? getZoneAtDistance(0).name;

    if (this.timeOfDay === 'midnight') {
      const targetHex = this.highway.getTargetFogColorHex();
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.setHex(targetHex);
      }
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.setHex(targetHex);
      }
    }

    if (notifyHud) {
      this.pushHudState(true);
    }
  }

  public regenerateProceduralMap(customSeed?: number, forcedStartBiome?: HighwayBiome): void {
    const prevBiome = this.currentMap?.zones[0]?.biome;
    let seed = customSeed !== undefined ? customSeed : createRandomMapSeed();
    if (customSeed === undefined && !forcedStartBiome && prevBiome) {
      // On manual reroll, prefer a fresh opening biome so each click transforms the highway backdrop noticeably
      for (let attempt = 0; attempt < 4; attempt++) {
        const preview = generateProceduralMap(seed);
        if (preview.zones[0]?.biome !== prevBiome) break;
        seed = createRandomMapSeed();
      }
    }
    this.pinnedUrlSeed = customSeed !== undefined ? seed : null;
    this.pinnedStartBiome = forcedStartBiome;
    this.generateAndApplyNewMap(seed, forcedStartBiome, true);
  }

  public cycleCamera(): void {
    const idx = CAMERA_ORDER.indexOf(this.cameraMode);
    const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    this.setCameraMode(next);
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    saveSettings({ cameraMode: mode });
    this.pushHudState(true);
  }

  private applyQualitySettings(preset: QualityPreset): void {
    if (preset === 'ultra') {
      this.renderer.toneMappingExposure = 1.24;
      if (this.hemiLight) this.hemiLight.intensity = 1.10;
      if (this.keyLight) {
        this.keyLight.intensity = 1.75;
        this.keyLight.castShadow = !this.isSoftwareGl;
      }
      if (this.rimLight) this.rimLight.intensity = 0.72;
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0.0076;
      }
    } else if (preset === 'high') {
      this.renderer.toneMappingExposure = 1.24;
      if (this.hemiLight) this.hemiLight.intensity = 1.09;
      if (this.keyLight) {
        this.keyLight.intensity = 1.72;
        this.keyLight.castShadow = !this.isSoftwareGl;
      }
      if (this.rimLight) this.rimLight.intensity = 0.65;
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0.0086;
      }
    } else {
      this.renderer.toneMappingExposure = 1.25;
      if (this.hemiLight) this.hemiLight.intensity = 1.08;
      if (this.keyLight) {
        this.keyLight.intensity = 1.68;
        this.keyLight.castShadow = false;
      }
      if (this.rimLight) this.rimLight.intensity = 0.58;
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0.0096;
      }
    }
  }

  private applyTimeOfDayVisuals(): void {
    const isSunset = this.timeOfDay === 'sunset';
    if (isSunset) {
      if (!this.sunsetEnvMap) {
        this.sunsetEnvMap = createSunsetCityEnvironment(this.renderer);
      }
      this.scene.environment = this.sunsetEnvMap;
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.setHex(0x1f0f1d);
      }
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.setHex(0x2a1424);
      }
      this.keyLight.color.setHex(0xff9b52);
      this.hemiLight.color.setHex(0xffb480);
      this.hemiLight.groundColor.setHex(0x261420);
      this.rimLight.color.setHex(0x8bb6ff);
    } else {
      this.scene.environment = this.nightEnvMap;
      const fogHex = this.highway ? this.highway.getTargetFogColorHex() : 0x040812;
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.setHex(fogHex);
      }
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.setHex(fogHex);
      }
      this.keyLight.color.setHex(0xffbe78);
      this.hemiLight.color.setHex(0x5c86c8);
      this.hemiLight.groundColor.setHex(0x1a1510);
      this.rimLight.color.setHex(0x52b6ff);
    }
    if (this.highway) {
      this.highway.setSunset(isSunset ? 1 : 0);
    }
    if (this.effects) {
      this.effects.setWeatherVisibility(this.highway ? this.highway.isTunnelBiome() : false, isSunset, this.quality);
    }
    if (this.playerRig && this.highway) {
      this.syncLightingRig(0, true);
    }
  }

  public setQuality(preset: QualityPreset): void {
    this.quality = preset;
    this.applyQualitySettings(preset);
    saveSettings({ quality: preset });
    if (!this.isSoftwareGl) {
      const targetPR = this.computeTargetPixelRatio(preset);
      this.renderer.setPixelRatio(targetPR);
      this.applyResize(true);
    }
    this.pushHudState(true);
  }

  public cycleQuality(): void {
    const order: QualityPreset[] = ['ultra', 'high', 'smooth'];
    const idx = order.indexOf(this.quality);
    this.setQuality(order[(idx + 1) % order.length]);
  }

  public toggleMute(): void {
    this.sound.unlock();
    const next = !this.sound.isMuted();
    this.sound.setMuted(next);
    saveSettings({ muted: next });
    this.pushHudState(true);
  }

  public setSfxVolume(volume: number): void {
    const clamped = clamp(volume, 0, 1);
    this.sound.unlock();
    this.sound.setSfxVolume(clamped);
    saveSettings({ sfxVolume: clamped });
    this.pushHudState(true);
  }

  public setMusicEnabled(enabled: boolean): void {
    this.sound.unlock();
    this.sound.setMusicEnabled(enabled);
    saveSettings({ musicEnabled: enabled });
    this.pushHudState(true);
  }

  public setMusicVolume(volume: number): void {
    const clamped = clamp(volume, 0, 1);
    this.sound.unlock();
    this.sound.setMusicVolume(clamped);
    saveSettings({ musicVolume: clamped });
    this.pushHudState(true);
  }

  public nextMusicTrack(): void {
    this.sound.nextMusicTrack();
    this.sound.unlock();
    this.pushHudState(true);
  }

  public prevMusicTrack(): void {
    this.sound.prevMusicTrack();
    this.sound.unlock();
    this.pushHudState(true);
  }

  public selectMusicTrack(index: number): void {
    this.sound.selectMusicTrack(index);
    this.sound.unlock();
    this.pushHudState(true);
  }

  public setTrafficMode(mode: TrafficMode): void {
    if (this.trafficMode === mode) return;
    this.trafficMode = mode;
    this.sim.setTrafficMode(mode);
    this.highway.setTrafficMode(mode);
    saveSettings({ trafficMode: mode });
    this.pushHudState(true);
    if (this.sim.state === 'paused' || this.sim.state === 'playing') {
      this.emitLiveTelemetry(false);
    }
  }

  public toggleFps(): void {
    this.showFps = !this.showFps;
    saveSettings({ showFps: this.showFps });
    this.pushHudState(true);
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    this.timeOfDay = tod;
    this.applyTimeOfDayVisuals();
    saveSettings({ timeOfDay: tod });
    this.pushHudState(true);
  }

  private rebuildPlayerRigIfNeeded(carId: CarId, force = false): void {
    if (!force && this.displayedCarId === carId) return;
    this.displayedCarId = carId;
    this.scene.remove(this.playerRig.group);
    this.playerRig.dispose();
    this.playerRig = buildPlayerHypercar(
      this.textures,
      this.carColor,
      carId,
      this.garageTuning[carId],
    );
    this.scene.add(this.playerRig.group);
    this.syncPlayerVisuals(0.016);
    this.syncLightingRig(0, true);
  }

  public setCarColor(color: 'default' | 'gold' | 'crimson' | 'white'): void {
    this.carColor = color;
    saveSettings({ carColor: color });
    this.rebuildPlayerRigIfNeeded(this.previewCarId ?? this.sim.selectedCar, true);
    this.pushHudState(true);
  }

  public previewCar(carId: CarId | null): void {
    if (this.sim.state !== 'title') return;
    this.previewCarId = carId;
    this.rebuildPlayerRigIfNeeded(carId ?? this.sim.selectedCar);
  }

  public setSelectedCar(carId: CarId): void {
    this.sim.selectedCar = carId;
    this.previewCarId = null;
    saveSelectedCar(carId);
    this.rebuildPlayerRigIfNeeded(carId, true);
    this.pushHudState(true);
  }

  public buyCar(carId: CarId): boolean {
    const res = buyCar(carId);
    if (res.success) {
      this.sound.unlock();
      this.sound.playMissionComplete();
      this.cachedTotalCoins = res.coinsRemaining;
      this.cachedUnlockedCars = loadUnlockedCars();
      this.setSelectedCar(carId);
      return true;
    }
    return false;
  }

  public buyCarUpgrade(carId: CarId, category: UpgradeCategory): boolean {
    const res = purchaseUpgradeWithCoins(
      carId,
      category,
      loadTotalCoins(),
      saveTotalCoins,
    );
    if (!res.success) return false;
    this.sound.unlock();
    this.sound.playTuningConfirm(true);
    this.cachedTotalCoins = res.coinsRemaining;
    this.garageTuning = res.tuning;
    this.sim.setGarageTuning(this.garageTuning);
    this.pushHudState(true);
    return true;
  }

  public setCarVisualTuning(carId: CarId, patch: VisualTuningPatch): void {
    this.sound.unlock();
    this.sound.playTuningConfirm(false);
    this.garageTuning = applyVisualTuningPatch(carId, patch);
    this.sim.setGarageTuning(this.garageTuning);
    if (this.displayedCarId === carId) {
      this.playerRig.applyVisualTuning(this.garageTuning[carId]);
    }
    this.pushHudState(true);
  }

  private syncBodyState(): void {
    document.body.dataset.state = this.sim.state;
  }

  private pushHudState(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudPush < 110) return;
    this.lastHudPush = now;

    const procZone = getProceduralZoneAtDistance(this.sim.distanceMeters);
    const currentZone = procZone ?? getZoneAtDistance(this.sim.distanceMeters);
    this.callbacks.onHudState({
      gameState: this.sim.state,
      score: Math.round(this.sim.score),
      multiplier: this.sim.multiplier,
      comboProgress: this.sim.comboTimer,
      nearMissChain: this.sim.nearMissChain,
      apexOverdrive: this.sim.apexOverdrive,
      speedKmh: Math.round(this.sim.player.speedKmh),
      gear: this.sim.player.gear,
      rpm: this.sim.player.rpm,
      nitrous: Math.round(this.sim.player.nitrous),
      nitrousActive: this.sim.player.nitrousActive,
      braking: this.sim.player.braking,
      slipstream: this.sim.player.slipstream,
      slingshotActive: this.sim.player.slingshotTimer > 0,
      shieldActive: this.sim.shieldActive,
      shieldRechargeRemainingKm: this.sim.getShieldRechargeRemainingKm(),
      cameraMode: this.cameraMode,
      quality: this.quality,
      muted: this.sound.isMuted(),
      sfxVolume: this.sound.getSfxVolume(),
      musicEnabled: this.sound.isMusicEnabled(),
      musicVolume: this.sound.getMusicVolume(),
      musicTrackIndex: this.sound.getMusicTrackIndex(),
      trafficMode: this.trafficMode,
      touchControlMode: this.touchControlMode,
      touchSensitivity: this.touchSensitivity,
      inOncomingLane: this.sim.inOncomingLane,
      oncomingRiskActive:
        this.sim.state === 'playing' &&
        this.trafficMode === 'two_way' &&
        this.sim.inOncomingLane &&
        this.sim.player.speedKmh >= 135,
      activeMission: this.sim.activeMission ? { ...this.sim.activeMission } : null,
      missionsCompleted: this.sim.missionsCompleted,
      garageTuning: this.garageTuning,
      showFps: this.showFps,
      callout: this.callout,
      records: this.sim.records,
      lastRun: this.sim.lastRun,
      distanceKm: this.sim.distanceMeters / 1000,
      zoneName: currentZone.name,
      biome: currentZone.biome,
      routeShield: procZone?.routeShield,
      districtTag: procZone?.districtTag,
      zoneDescription: procZone?.ambientDescription ?? currentZone.ambientDescription,
      routeCode: this.currentMap?.routeCode,
      routeSeed: this.currentMap?.seed,
      routeSummary: this.currentMap?.routeSummary,
      zoneBanner: this.zoneBanner,
      timeOfDay: this.timeOfDay,
      carColor: this.carColor,
      coins: this.cachedTotalCoins,
      runCoins: this.sim.coinsCollectedInRun,
      selectedCar: this.sim.selectedCar,
      unlockedCars: this.cachedUnlockedCars,
      checkpointFlash: this.checkpointFlashTimer > 0,
      upcomingSpeedTrap: this.sim.getUpcomingSpeedTrap(),
      rival: this.sim.activeRival
        ? {
            phase: this.sim.activeRival.phase,
            profile: this.sim.activeRival.profile,
            gapMeters: Math.round(this.sim.activeRival.gapMeters),
            targetGapMeters: RIVAL_WIN_GAP_METERS,
            canDismissIntro: this.sim.activeRival.introLockRemaining <= 0,
            introLockRemaining: this.sim.activeRival.introLockRemaining,
          }
        : null,
    });
  }

  private triggerCallout(
    label: string,
    sublabel: string,
    tier: HudCallout['tier'],
    durationSec: number,
    priority: 'normal' | 'high' = 'normal',
  ): void {
    // Prevent minor near-miss callouts from instantly overwriting major celebrations (Rival/Contract/Speed Trap/Aegis)
    if (priority === 'normal' && this.calloutProtectTimer > 0) {
      return;
    }
    this.callout = {
      id: this.nextCalloutId++,
      label,
      sublabel,
      tier,
    };
    this.calloutTimer = durationSec;
    if (priority === 'high') {
      this.calloutProtectTimer = Math.min(durationSec * 0.65, 1.25);
    }
    this.pushHudState(true);
  }

  public refreshHudTelemetry(): void {
    if (!this.disposed && this.sim.state === 'playing') this.emitLiveTelemetry(false);
  }

  private emitLiveTelemetry(fpsUpdated: boolean): void {
    const currentZone = getZoneAtDistance(this.sim.distanceMeters);
    const tf = this._telemetryFrame;
    tf.speedKmh = this.sim.player.speedKmh;
    tf.gear = this.sim.player.gear;
    tf.rpm = this.sim.player.rpm;
    tf.nitrous = this.sim.player.nitrous;
    tf.nitrousActive = this.sim.player.nitrousActive;
    tf.braking = this.sim.player.braking;
    tf.slipstream = this.sim.player.slipstream;
    tf.slingshotActive = this.sim.player.slingshotTimer > 0;
    tf.score = this.sim.score;
    tf.multiplier = this.sim.multiplier;
    tf.comboProgress = this.sim.comboTimer;
    tf.apexOverdrive = this.sim.apexOverdrive;
    tf.fps = Math.round(this.smoothedFps);
    tf.frameMs = this.smoothedFrameMs;
    tf.fpsUpdated = fpsUpdated;
    tf.distanceKm = this.sim.distanceMeters / 1000;
    tf.zoneName = currentZone.name;
    tf.coins = this.cachedTotalCoins;
    tf.runCoins = this.sim.coinsCollectedInRun;
    tf.shieldActive = this.sim.shieldActive;
    tf.playerNormX = clamp(this.sim.player.x / ROAD_HALF_WIDTH, -1, 1);
    tf.recommendedLane = this.sim.getRecommendedEscapeLane();
    tf.trafficMode = this.trafficMode;
    tf.inOncomingLane = this.sim.inOncomingLane;

    // Populate pre-allocated radar blips (zero allocations!)
    let blipIdx = 0;
    const traffic = this.sim.traffic;
    for (let i = 0; i < traffic.length && blipIdx < MAX_RADAR_BLIPS; i++) {
      const car = traffic[i];
      if (car.crashed || car.z < -175 || car.z > 16) continue;
      const b = tf.radarBlips[blipIdx++];
      b.x = clamp(car.x / ROAD_HALF_WIDTH, -1, 1);
      b.z = car.z;
      b.type = car.type;
      b.blinkerDir = car.blinkerDir;
      b.direction = car.direction ?? 1;
    }
    const coins = this.sim.coins;
    for (let i = 0; i < coins.length && blipIdx < MAX_RADAR_BLIPS; i++) {
      const coin = coins[i];
      if (coin.collected || coin.z < -175 || coin.z > 12) continue;
      const b = tf.radarBlips[blipIdx++];
      b.x = clamp(coin.x / ROAD_HALF_WIDTH, -1, 1);
      b.z = coin.z;
      b.type = 'coin';
      b.blinkerDir = 0;
      b.direction = 1;
    }
    // Populate active Rival pulsing radar blip (clamped to radar horizon if rival is further ahead/behind)
    const rival = this.sim.activeRival;
    if (rival && blipIdx < MAX_RADAR_BLIPS) {
      const b = tf.radarBlips[blipIdx++];
      b.x = clamp(rival.x / ROAD_HALF_WIDTH, -1, 1);
      b.z = clamp(rival.z, -172, 14);
      b.type = 'rival';
      b.blinkerDir = 0;
      b.direction = 1;
      tf.rivalActive = true;
      tf.rivalPhase = rival.phase;
      tf.rivalGapMeters = rival.gapMeters;
      tf.rivalAccentHex = rival.profile.accentHex;
    } else {
      tf.rivalActive = false;
      tf.rivalPhase = null;
      tf.rivalGapMeters = 0;
    }

    tf.radarBlipCount = blipIdx;

    this.callbacks.onLiveTelemetry(tf);
  }

  // --- Frame Pacing (zero-closure rAF on GPU, afterDraw fence-sync on software WebGL) ---

  private scheduleNextFrame(): void {
    if (this.disposed || this.contextLost) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this._boundTick);
    } else {
      this.frameId = requestAnimationFrame(this._boundTick);
    }
  }

  private afterDraw(cb: () => void): void {
    // Cap software rendering at 30 FPS, counting time already spent drawing.
    const schedule = () => {
      const remaining = Math.max(0, 1000 / 30 - (performance.now() - this.lastNow));
      this.frameId = window.setTimeout(cb, remaining);
    };
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      schedule();
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (status === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        schedule();
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private stepSimulation(dt: number): number {
    const prevState = this.sim.state;
    const events = this.sim.step(dt, this.input);
    if (prevState === 'paused' || prevState === 'gameover') return 0;

    // Handle discrete gameplay events (Audio + Particles + HUD Callouts)
    if (events.gearShift) {
      this.sound.playGearShift(events.gearShift);
    }
    if (events.backfirePop) {
      this.sound.playBackfirePop();
    }
    if (events.scrapeIntensity > 0 && events.scrapeSide !== 0) {
      const pLat = getHighwayLateralOffset(this.sim.distanceMeters);
      const sparkX = this.sim.player.x + pLat + events.scrapeSide * 0.96;
      this.effects.emitSparks(sparkX, 0.52, 0.2, 4, -events.scrapeSide, false);
    }

    for (const nm of events.nearMisses) {
      this.sound.playNearMiss(nm.side, nm.tier, nm.overdriveJustActivated);
      triggerMobileHaptic(nm.overdriveJustActivated ? [18, 24, 24] : 12);
      if (nm.brushSparks) {
        const nmLat = getHighwayLateralOffset(this.sim.distanceMeters - nm.worldZ);
        this.effects.emitSparks(nm.worldX + nmLat, 0.65, nm.worldZ, 12, -nm.side, false);
      }
      const isHeadOn = Boolean(nm.oncoming) && !nm.overdriveJustActivated;
      this.triggerCallout(
        nm.overdriveJustActivated
          ? 'APEX OVERDRIVE'
          : isHeadOn
            ? 'HEAD-ON NEAR MISS'
            : nm.tier,
        isHeadOn
          ? `+${nm.points.toLocaleString()}  ·  2X RISK  ·  x${nm.multiplier}`
          : `+${nm.points.toLocaleString()}  ·  x${nm.multiplier}`,
        nm.overdriveJustActivated ? 'OVERDRIVE' : isHeadOn ? 'ONCOMING' : nm.tier,
        1.25,
        nm.overdriveJustActivated ? 'high' : 'normal',
      );
    }

    if (events.missionCompleted) {
      const mc = events.missionCompleted;
      this.sound.playMissionComplete();
      triggerMobileHaptic([16, 20, 22]);
      this.triggerCallout(
        'CONTRACT COMPLETE',
        `+${mc.coinReward} COINS  ·  +${mc.scoreReward.toLocaleString()} PTS  ·  +20% NOS`,
        'MISSION',
        2.05,
        'high',
      );
    }

    if (events.crashTriggered && events.crashPoint) {
      this.sound.playCrash();
      triggerMobileHaptic([32, 24, 52]);
      const crashLat = getHighwayLateralOffset(this.sim.distanceMeters - events.crashPoint.z);
      this.effects.emitSparks(
        events.crashPoint.x + crashLat,
        0.85,
        events.crashPoint.z,
        54,
        0,
        true,
      );
    }

    if (events.coinsCollectedCount > 0) {
      this.sound.playCoinPickup();
    }

    if (events.checkpointReached) {
      this.checkpointFlashTimer = 0.75;
      this.sound.playCheckpoint();
      this.pushHudState(true);
    }
    if (this.checkpointFlashTimer > 0) {
      this.checkpointFlashTimer = Math.max(0, this.checkpointFlashTimer - dt);
      if (this.checkpointFlashTimer === 0) {
        this.pushHudState(true);
      }
    }

    if (events.shieldRecharged) {
      this.sound.playShieldRecharge();
      this.triggerCallout(
        'AEGIS RECHARGED',
        'KINETIC SHIELD RESTORED',
        'SLINGSHOT',
        1.4,
        'normal',
      );
    }

    if (events.slingshotTriggered) {
      this.sound.playSlingshot();
      triggerMobileHaptic(18);
      this.triggerCallout(
        'SLIPSTREAM SLINGSHOT',
        `+${events.slingshotPoints.toLocaleString()}  ·  +15% NOS`,
        'SLINGSHOT',
        1.25,
        'normal',
      );
    }

    if (events.shieldAbsorbed && events.crashPoint) {
      this.sound.playShieldAbsorb();
      triggerMobileHaptic([22, 18, 28]);
      const shieldLat = getHighwayLateralOffset(this.sim.distanceMeters - events.crashPoint.z);
      this.effects.emitSparks(
        events.crashPoint.x + shieldLat,
        0.85,
        events.crashPoint.z,
        32,
        0,
        true,
      );
      this.triggerCallout(
        'AEGIS ABSORB',
        'KINETIC SHIELD SAVED IMPACT!',
        'OVERDRIVE',
        1.45,
        'high',
      );
    }

    if (events.streakCallout) {
      const streakPts = events.streakBonusPoints ?? 1000;
      this.triggerCallout(
        events.streakCallout,
        `+${streakPts.toLocaleString()} STREAK BONUS`,
        'OVERDRIVE',
        1.35,
        'high',
      );
    }

    if (events.speedTrap) {
      const trap = events.speedTrap;
      this.lastSpeedTrapGateMeters = this.sim.nextSpeedTrapMeters - 1500;
      this.speedTrapFlashTimer = 0.55;
      this.speedTrapFlashPassed = trap.passed;
      this.sound.playSpeedTrap(trap.passed);
      if (trap.passed) {
        this.triggerCallout(
          `SPEED TRAP · ${trap.clockedKmh} KM/H`,
          `+${trap.coinReward} COINS  ·  +${trap.scoreReward.toLocaleString()} PTS  ·  +25% NOS`,
          'SPEED_TRAP',
          2.0,
          'high',
        );
      } else {
        this.triggerCallout(
          'SPEED TRAP MISSED',
          `${trap.clockedKmh} / ${trap.targetKmh} KM/H TARGET`,
          'RIVAL_LOSS',
          1.8,
          'high',
        );
      }
    }
    if (this.speedTrapFlashTimer > 0) {
      this.speedTrapFlashTimer = Math.max(0, this.speedTrapFlashTimer - dt);
    }

    // 1v1 Street Rival discrete events (Gemini prefetch, rear overtake roar, freeze-frame dossier, win/escape)
    if (events.rivalPrefetchNeeded) {
      this.prefetchRivalStory();
    }

    if (events.rivalApproaching) {
      this.rivalDirector.markEncountered(events.rivalApproaching);
      this.rivalRig.setAccentHex(events.rivalApproaching.accentHex);
      const r = this.sim.activeRival;
      const side: -1 | 1 = r && r.x < this.sim.player.x ? -1 : 1;
      this.sound.playRivalOvertake(side);
      this.pushHudState(true);
    }

    if (events.rivalIntroTriggered) {
      this.rivalRig.setAccentHex(events.rivalIntroTriggered.accentHex);
      this.sound.playRivalIntroSting();
      this.clearHeldInputs();
      this.rivalIntroWasLocked = true;
      this.syncBodyState();
      this.pushHudState(true);
    }

    // Push one clean HUD update the moment the 0.5s dossier safety lock expires
    if (
      this.sim.state === 'rival_intro' &&
      this.rivalIntroWasLocked &&
      this.sim.activeRival &&
      this.sim.activeRival.introLockRemaining <= 0
    ) {
      this.rivalIntroWasLocked = false;
      this.pushHudState(true);
    }

    if (events.rivalOutcome) {
      if (events.rivalOutcome.won) {
        this.sound.playRivalVictory();
        this.triggerCallout(
          'RIVAL DOMINATED',
          `+${events.rivalOutcome.coinReward} COINS  ·  +${events.rivalOutcome.scoreReward.toLocaleString()} PTS  ·  +50% NOS`,
          'RIVAL_WIN',
          2.4,
          'high',
        );
      } else {
        this.sound.playRivalEscape();
        this.triggerCallout(
          'RIVAL ESCAPED',
          `${events.rivalOutcome.profile.driverName} PULLED AWAY`,
          'RIVAL_LOSS',
          2.2,
          'high',
        );
      }
      this.prefetchRivalStory();
    }

    // Zone transition detection during active driving
    if (this.sim.state === 'playing') {
      const zName = getZoneAtDistance(this.sim.distanceMeters).name;
      if (this.lastZoneName && zName !== this.lastZoneName) {
        this.zoneBanner = zName;
        this.zoneBannerTimer = 2.4;
        this.pushHudState(true);
      }
      this.lastZoneName = zName;
    }
    if (this.zoneBannerTimer > 0) {
      this.zoneBannerTimer = Math.max(0, this.zoneBannerTimer - dt);
      if (this.zoneBannerTimer === 0 && this.zoneBanner) {
        this.zoneBanner = null;
        this.pushHudState(true);
      }
    }

    if (events.gameOverTriggered || prevState !== this.sim.state) {
      if (events.gameOverTriggered) {
        this.cachedTotalCoins = loadTotalCoins();
      }
      this.syncBodyState();
      this.pushHudState(true);
    }

    if (this.calloutProtectTimer > 0) {
      this.calloutProtectTimer = Math.max(0, this.calloutProtectTimer - dt);
    }
    if (this.calloutTimer > 0) {
      this.calloutTimer = Math.max(0, this.calloutTimer - dt);
      if (this.calloutTimer === 0 && this.callout) {
        this.callout = null;
        this.calloutProtectTimer = 0;
        this.pushHudState(true);
      }
    }
    return events.scrapeIntensity;
  }

  private tick(): void {
    if (this.disposed || this.contextLost) return;

    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastNow) / 1000);
    this.lastNow = now;
    const dt = Math.min(rawDt, 0.15);
    this.elapsedTime += dt;

    // Rolling 250ms FPS / frame-time sampling (zero allocations)
    this.fpsFrameCount++;
    let fpsUpdated = false;
    const sampleElapsed = now - this.fpsSampleStart;
    if (sampleElapsed >= 250) {
      const instantFps = (this.fpsFrameCount * 1000) / sampleElapsed;
      this.smoothedFps = this.smoothedFps * 0.4 + instantFps * 0.6;
      this.smoothedFrameMs = sampleElapsed / this.fpsFrameCount;
      this.fpsFrameCount = 0;
      this.fpsSampleStart = now;
      fpsUpdated = true;
    }

    // Preserve elapsed time on slow frames without exceeding the physics step limit.
    // Stop immediately on a freeze so a long frame cannot bypass the rival lock.
    const intro = this.sim.state === 'rival_intro';
    const steps = intro ? 1 : Math.ceil(dt / 0.05);
    const stepDt = intro ? Math.min(rawDt, 1) : dt / steps;
    let simDt = 0;
    let scrapeIntensity = 0;
    for (let i = 0; i < steps; i++) {
      const state = this.sim.state;
      scrapeIntensity = this.stepSimulation(stepDt);
      simDt += stepDt * this.sim.timeScale;
      if (this.sim.state !== state || state === 'paused' || state === 'gameover') break;
    }

    // 2. Sync 3D Scene transforms, wheels, lights, exhaust flames & traffic
    const isMoving = this.sim.state === 'playing' || this.sim.state === 'title';

    if (isMoving) {
      this.highway.update(
        this.sim.player.speedMs,
        simDt,
        this.elapsedTime,
        this.sim.overdriveIntensity,
        this.sim.distanceMeters,
      );
      if (this.timeOfDay === 'midnight') {
        this._fogTargetColor.setHex(this.highway.getTargetFogColorHex());
        const fogAlpha = 1 - Math.exp(-2.4 * dt);
        if (this.scene.fog instanceof THREE.FogExp2) {
          this.scene.fog.color.lerp(this._fogTargetColor, fogAlpha);
        }
        if (this.scene.background instanceof THREE.Color) {
          this.scene.background.lerp(this._fogTargetColor, fogAlpha);
        }
      }
    }

    const visualSimDt = isMoving ? simDt : 0;
    this.syncPlayerVisuals(visualSimDt);
    this.syncTrafficVisuals(visualSimDt);
    this.syncRivalVisuals(visualSimDt);
    this.highway.updateCoins(this.sim.coins, this.elapsedTime);

    // 3D Highway Speed Trap Laser Portal Gate (curves seamlessly with road & strobes on crossing)
    const gateMeters =
      this.speedTrapFlashTimer > 0 ? this.lastSpeedTrapGateMeters : this.sim.nextSpeedTrapMeters;
    const trapTargetKmh = this.sim.getSpeedTrapTargetKmh(this.sim.speedTrapIndex);
    this.highway.updateSpeedTrapGate(
      gateMeters,
      this.sim.distanceMeters,
      Math.round(this.sim.player.speedKmh) >= trapTargetKmh,
      this.speedTrapFlashTimer,
      this.speedTrapFlashPassed,
      this.elapsedTime,
      this.sim.state !== 'title',
    );

    const isSunset = this.timeOfDay === 'sunset';
    const inTunnel = this.highway.isTunnelBiome();
    const tunnelPresence = this.highway.getTunnelPresence();
    const tunnelClip = this.highway.getVisibleTunnelClipZ();
    const clipMinZ = tunnelClip.active ? tunnelClip.minZ : 1e6;
    const clipMaxZ = tunnelClip.active ? tunnelClip.maxZ : -1e6;

    // Atmospheric distant thunderstorm sheet lightning (Midnight Storm only)
    if (!isSunset) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningActive = 1.0;
        this.lightningTimer = 14 + Math.random() * 18;
      }
      if (this.lightningActive > 0) {
        this.lightningActive = Math.max(0, this.lightningActive - dt * 4.8);
      }
    } else {
      this.lightningActive = 0;
    }
    this.highway.setLightning(this.lightningActive);

    // 2b. Solve physically-based atmospheric rig, eye-adaptation exposure, tunnel occlusion & car optics
    this.syncLightingRig(dt, false);

    // 3. Emit dense low-lying wet tire spray mist aligned to road curvature (wet Midnight Storm tarmac outside tunnels)
    if (isMoving) {
      const p = this.sim.player;
      const pWorldX = p.x + getHighwayLateralOffset(this.sim.distanceMeters);
      const fullyCoveredForSpray = tunnelClip.active && clipMinZ <= -76 && clipMaxZ >= 12;

      if (!isSunset && !fullyCoveredForSpray) {
        this.sprayTimer += dt;
        if (this.sprayTimer >= 0.022) {
          this.sprayTimer = 0;
          if (tunnelPresence < 0.5) {
            this.emitRearSpray(this.playerRig, p.speedMs, 2, true, clipMinZ, clipMaxZ);
          }
          for (const car of this.sim.traffic) {
            if (car.z <= -75 || car.z >= 12) continue;
            const rig = this.trafficMeshes.get(car.id);
            if (rig) this.emitRearSpray(rig, car.speedMs, 1, car.direction !== -1, clipMinZ, clipMaxZ);
          }
          const rival = this.sim.activeRival;
          if (rival && rival.z > -75 && rival.z < 24) {
            this.emitRearSpray(this.rivalRig, rival.speedMs, 2, true, clipMinZ, clipMaxZ);
          }
        }
      }
      this.effects.update(
        dt,
        this.elapsedTime,
        pWorldX,
        this.sim.player.speedMs,
        this.sim.overdriveIntensity,
        this.sim.player.nitrousActive,
        this.quality,
        this.lightningActive,
        inTunnel,
        isSunset,
        tunnelPresence,
        clipMinZ,
        clipMaxZ,
      );
    }

    // 4. Update Camera Rig (Title showcase orbit vs Chase/Hood/Bumper + FOV warp + trauma shake)
    this.updateCamera(dt);

    // 5. Update continuous procedural spatial audio + adaptive soundtrack (zero-alloc reused struct)
    const audio = this._audioState;
    audio.playing = this.sim.state === 'playing' && !this.sim.crashing;
    audio.paused = this.sim.state === 'paused';
    audio.speedKmh = this.sim.player.speedKmh;
    audio.rpm = this.sim.player.rpm;
    audio.gear = this.sim.player.gear;
    audio.nitrousActive = this.sim.player.nitrousActive;
    audio.braking = this.sim.player.braking;
    audio.slipstream = this.sim.player.slipstream;
    audio.slingshotActive = this.sim.player.slingshotTimer > 0;
    audio.carId = this.sim.selectedCar;
    audio.overdrive = this.sim.apexOverdrive;
    audio.scrapeIntensity = scrapeIntensity;
    audio.inTunnel = inTunnel;
    audio.isSunset = isSunset;
    audio.inOncomingLane = this.sim.inOncomingLane;
    audio.rivalActive = this.sim.activeRival !== null;
    this.sound.updateContinuous(audio);

    // 6. Push fast DOM-ref telemetry (reused object, zero GC!) & throttled React HUD snapshot
    if (this.sim.state === 'playing' || (this.showFps && fpsUpdated)) {
      this.emitLiveTelemetry(fpsUpdated);
    }
    if (this.sim.state === 'playing') {
      this.pushHudState(false);
    }

    // 7. Render frame
    this.effects.render(
      this.renderer,
      this.scene,
      this.camera,
      this.isSoftwareGl,
      this.quality,
    );

    this.scheduleNextFrame();
  }

  // Rigs list wheels from front to back. Use the actual last axle, including
  // a single rear wheel for bikes and the third axle of the truck.
  private emitRearSpray(
    rig: PlayerVehicleRig | TrafficVehicleRig | RivalVehicleRig,
    speed: number,
    count: number,
    tint: boolean,
    tunnelStart: number,
    tunnelEnd: number,
  ): void {
    const { wheels, group } = rig;
    const axleZ = wheels[wheels.length - 1].position.z;
    const sin = Math.sin(group.rotation.y), cos = Math.cos(group.rotation.y);
    for (let i = wheels.length - 1; i >= 0; i--) {
      const wheel = wheels[i].position;
      if (wheel.z !== axleZ) break;
      const trail = axleZ + wheel.y;
      const z = group.position.z + cos * trail - sin * wheel.x;
      if (z > tunnelStart && z < tunnelEnd) continue;
      const x = group.position.x + cos * wheel.x + sin * trail;
      this.effects.emitTireSpray(x, z, speed, count, tint);
    }
  }

  private syncPlayerVisuals(simDt: number): void {
    const p = this.sim.player;
    const pWorldX = p.x + getHighwayLateralOffset(this.sim.distanceMeters);
    this.playerRig.group.position.set(pWorldX, 0, p.z);
    this.playerRig.group.rotation.y = p.yaw;

    // Suspension roll & squat on bodyGroup while wheels stay planted flush on tarmac!
    // Limit compression at the outer tire to the wheel-arch clearance.
    // Forward is -Z, so a nose dive needs a negative X rotation.
    this.playerRig.bodyGroup.rotation.z = p.roll * 0.22;
    this.playerRig.bodyGroup.rotation.x = -p.pitch * 0.55;
    this.playerRig.bodyGroup.position.y =
      simDt > 0 ? Math.sin(this.elapsedTime * 28) * 0.004 * Math.min(1, p.speedKmh / 240) : 0;

    // Hide exterior chassis in Bumper Cam while preserving physical headlight SpotLight beam projection!
    const showBody = this.cameraMode !== 'bumper' || this.sim.state === 'title';
    this.playerRig.bodyGroup.visible = showBody;
    this.playerRig.hubs.visible = showBody;

    // Spin wheels proportionally to distance covered
    const wheelDistance = p.speedMs * simDt;
    for (const w of this.playerRig.wheels) {
      w.rotation.x -= wheelDistance / w.position.y;
    }

    // Heated brake rotors glow hotter at extreme speeds, overdrive, or active braking
    this.playerRig.brakeDiscMat.emissiveIntensity =
      0.08 +
      clamp((p.speedKmh - 160) / 180, 0, 1.8) +
      this.sim.overdriveIntensity * 0.9 +
      (p.braking ? 2.4 : 0);

    // Dynamic OLED brake light surge when player applies tactical brakes
    this.playerRig.tailLightMat.emissiveIntensity = p.braking
      ? 5.8
      : 2.1 + this.sim.overdriveIntensity * 0.65;

    // Translucent 3D Kinetic Aegis energy shell around Titan Vulcan while shield is intact (stays visible on pause & rival intro)
    const showShield =
      showBody &&
      ((this.sim.state !== 'title' && this.sim.state !== 'gameover' && this.sim.shieldActive) ||
        (this.sim.state === 'title' && this.displayedCarId === 'titan_vulcan'));
    this.playerRig.shieldShell.visible = showShield;
    if (showShield) {
      this.playerRig.shieldShellMat.uniforms.uTime.value = this.elapsedTime;
    }

    // Nitrous plasma flames, slingshot surge flames & exhaust backfire pops
    const isSlingshot = p.slingshotTimer > 0 && !p.nitrousActive;
    const showFlame = p.nitrousActive || isSlingshot || p.backfireTimer > 0;
    const isBackfire = !p.nitrousActive && !isSlingshot && p.backfireTimer > 0;
    for (let i = 0; i < this.playerRig.nitrousFlames.length; i++) {
      const flame = this.playerRig.nitrousFlames[i];
      flame.visible = showFlame && showBody;
      if (flame.visible) {
        const flicker = 0.76 + Math.random() * 0.48;
        const lenScale = isBackfire
          ? 0.65 * flicker
          : isSlingshot
            ? 0.95 * flicker
            : (1.0 + this.sim.overdriveIntensity * 0.28) * flicker;
        flame.scale.set(0.85 + Math.random() * 0.25, 0.85 + Math.random() * 0.25, lenScale);
        const mat = flame.material as THREE.ShaderMaterial;
        if (mat.uniforms?.uColor) {
          let flameHex: number;
          if (isBackfire) {
            flameHex = 0xff7b22;
          } else if (isSlingshot) {
            flameHex = 0x10b981; // Emerald-cyan aerodynamic slingshot plume
          } else {
            const level = p.nitrous / 100; // 0..1
            if (level > 0.6) {
              const t = (level - 0.6) / 0.4;
              const r = Math.round(0x2c + t * (0xff - 0x2c));
              const g = Math.round(0xc8 + t * (0xff - 0xc8));
              const b = 0xff;
              flameHex = (r << 16) | (g << 8) | b;
            } else {
              const t = level / 0.6;
              const r = 0xff;
              const g = Math.round(0x22 + t * (0x88 - 0x22));
              const bv = Math.round(t * 0x11);
              flameHex = (r << 16) | (g << 8) | bv;
            }
          }
          mat.uniforms.uColor.value.setHex(flameHex);
        }
      }
    }
  }

  private syncLightingRig(dt: number, snapExposure: boolean): void {
    const p = this.sim.player;
    const pWorldX = p.x + getHighwayLateralOffset(this.sim.distanceMeters);
    const tunnelPresence = this.highway.getTunnelPresence();

    const atmo = computeAtmosphericLightingState({
      timeOfDay: this.timeOfDay,
      tunnelPresence,
      lightningIntensity: this.lightningActive,
      overdriveIntensity: this.sim.overdriveIntensity,
      quality: this.quality,
    });

    this.lastWetness = atmo.wetness;
    this.lastVolumetricScatter = atmo.volumetricScatter;

    // 1. Asymmetric human-eye / cinema-camera luminance auto-exposure (tunnel & lightning adaptation)
    this.adaptedExposure = snapExposure
      ? atmo.targetExposure
      : adaptExposure(this.adaptedExposure, atmo.targetExposure, dt);
    this.renderer.toneMappingExposure = this.adaptedExposure;

    // 2. Physically aligned 3-point atmospheric rig (Sunset low horizon solar key vs Midnight skyline key)
    const keyDist = 32;
    this.keyLight.color.setHex(atmo.keyColorHex);
    this.keyLight.intensity = atmo.keyIntensity;
    this.keyLight.position.set(
      pWorldX + atmo.keyDirection.x * keyDist,
      Math.max(5.5, atmo.keyDirection.y * keyDist),
      p.z - 6 + atmo.keyDirection.z * keyDist,
    );
    this.keyLight.target.position.set(pWorldX, 0, p.z - 6);
    this.keyLight.target.updateMatrixWorld();

    this.hemiLight.color.setHex(atmo.hemiSkyHex);
    this.hemiLight.groundColor.setHex(atmo.hemiGroundHex);
    this.hemiLight.intensity = atmo.hemiIntensity;

    this.rimLight.color.setHex(atmo.rimColorHex);
    this.rimLight.intensity = atmo.rimIntensity;
    this.rimLight.position.set(
      pWorldX - atmo.keyDirection.x * 22,
      12.5,
      p.z - atmo.keyDirection.z * 16,
    );

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density =
        snapExposure || dt <= 0
          ? atmo.fogDensity
          : damp(this.scene.fog.density, atmo.fogDensity, 3.2, dt);
    }

    // 3. Real physical vehicle optics (decay = 2 SpotLight with pitch aim + rear brake/nitrous/underglow PointLight)
    const isSlingshot = p.slingshotTimer > 0 && !p.nitrousActive;
    const isBackfire = !p.nitrousActive && !isSlingshot && p.backfireTimer > 0;
    const veh = computePlayerVehicleLighting({
      pitch: p.pitch,
      roll: p.roll,
      braking: p.braking,
      nitrousActive: p.nitrousActive,
      slingshotActive: isSlingshot,
      backfireActive: isBackfire,
      nitrousLevel: p.nitrous,
      overdriveIntensity: this.sim.overdriveIntensity,
      underglowHex: this.playerRig.getUnderglowHex(),
      wetness: atmo.wetness,
      tunnelPresence,
      timeOfDay: this.timeOfDay,
      volumetricScatter: atmo.volumetricScatter,
    });

    this.playerRig.headlightSpot.intensity = veh.headlightIntensity;
    this.playerRig.headlightSpot.distance = veh.headlightDistance;
    this.playerRig.headlightTarget.position.set(
      veh.headlightTargetX,
      veh.headlightTargetY,
      veh.headlightTargetZ,
    );
    this.playerRig.headlightTarget.updateMatrixWorld();

    this.playerRig.rearBounceLight.color.setHex(veh.rearLightColorHex);
    this.playerRig.rearBounceLight.intensity = veh.rearLightIntensity;
    this.playerRig.rearBounceLight.distance = veh.rearLightDistance;

    // Update volumetric Mie headlight cones + wet-tarmac specular bounce planes
    for (let i = 0; i < this.playerRig.headlightCones.length; i++) {
      const mat = this.playerRig.headlightCones[i].material as THREE.ShaderMaterial;
      if (mat.uniforms?.uOpacity) mat.uniforms.uOpacity.value = veh.headlightConeOpacity;
      if (mat.uniforms?.uScatter) mat.uniforms.uScatter.value = atmo.volumetricScatter;
    }
    this.playerRig.headlightGroundMat.opacity = veh.headlightGroundOpacity;
    this.playerRig.tailGroundMat.opacity = veh.tailGroundOpacity;
    this.playerRig.nitrousGroundMat.color.setHex(veh.nitrousGroundColorHex);
    this.playerRig.nitrousGroundMat.opacity = veh.nitrousGroundOpacity;
    if (this.playerRig.underglowGroup.visible) {
      this.playerRig.underglowGroundMat.opacity = veh.underglowGroundOpacity;
    }

    // Scale car clearcoat IBL inside tunnels so bodywork reflects tunnel lights rather than open sky
    this.playerRig.setEnvIntensityScale(atmo.envMapIntensityScale);

    // 4. Push real-time wet-road clearcoat, Fresnel streak & streetlamp scatter parameters to highway shaders
    this.highway.syncLightingPhysics({
      wetness: atmo.wetness,
      roadEnvIntensity: atmo.roadEnvIntensity,
      volumetricScatter: atmo.volumetricScatter,
      playerWorldX: pWorldX,
      playerZ: p.z,
      rearLightHex: veh.rearLightColorHex,
      rearLightIntensity: Math.min(2.2, veh.rearLightIntensity / 11),
    });
  }

  private syncTrafficVisuals(simDt: number): void {
    const activeIds = this._activeTrafficIds;
    activeIds.clear();
    const blinkOn = Math.floor(this.elapsedTime * 6.5) % 2 === 0;
    const traffic = this.sim.traffic;
    const dist = this.sim.distanceMeters;
    const baseElev = getHighwayElevation(dist);
    const baseSlope = getHighwayElevationSlope(dist);

    for (let i = 0; i < traffic.length; i++) {
      const car = traffic[i];
      activeIds.add(car.id);
      let rig = this.trafficMeshes.get(car.id);
      if (!rig) {
        rig = this.trafficFactory.acquire(car.type, car.colorIndex);
        this.trafficMeshes.set(car.id, rig);
      }

      const curve = sampleHighwayCurvature(dist - car.z, this._curveScratch);
      const isOncoming = car.direction === -1;
      const elevY = sampleHighwayRelativeElevation(car.z, dist, baseElev, baseSlope);
      const pitch = computeHighwayRelativePitch(car.z, dist, baseElev, baseSlope);
      rig.group.position.set(car.x + curve.lateralOffset, elevY, car.z);
      rig.group.rotation.order = 'YXZ';
      rig.group.rotation.y = (isOncoming ? Math.PI : 0) + car.yaw - curve.curvature * 0.015;
      rig.group.rotation.x = isOncoming ? -pitch : pitch;
      rig.oncomingBeams.visible = isOncoming;

      const wheelDistance = car.speedMs * simDt;
      const wheels = rig.wheels;
      for (let w = 0; w < wheels.length; w++) {
        wheels[w].rotation.x -= wheelDistance / wheels[w].position.y;
      }

      // Shared material reference swap for blinkers (zero per-car material cloning!)
      const wantLeft = car.blinkerDir === -1 && blinkOn;
      if (wantLeft !== rig.leftBlinkerLit) {
        rig.leftBlinkerMesh.material = wantLeft
          ? this.trafficFactory.blinkerOnMat
          : this.trafficFactory.blinkerOffMat;
        rig.leftBlinkerLit = wantLeft;
      }
      const wantRight = car.blinkerDir === 1 && blinkOn;
      if (wantRight !== rig.rightBlinkerLit) {
        rig.rightBlinkerMesh.material = wantRight
          ? this.trafficFactory.blinkerOnMat
          : this.trafficFactory.blinkerOffMat;
        rig.rightBlinkerLit = wantRight;
      }
    }

    // Recycle despawned traffic rigs back into archetype pool (zero disposal mid-race!)
    for (const [id, rig] of this.trafficMeshes) {
      if (!activeIds.has(id)) {
        this.trafficFactory.release(rig);
        this.trafficMeshes.delete(id);
      }
    }
  }

  private syncRivalVisuals(simDt: number): void {
    const rival = this.sim.activeRival;
    if (!rival) {
      this.rivalRig.group.visible = false;
      return;
    }

    this.rivalRig.group.visible = true;
    const dist = this.sim.distanceMeters;
    const baseElev = getHighwayElevation(dist);
    const baseSlope = getHighwayElevationSlope(dist);
    const curve = sampleHighwayCurvature(dist - rival.z, this._curveScratch);
    const elevY = sampleHighwayRelativeElevation(rival.z, dist, baseElev, baseSlope);
    const pitch = computeHighwayRelativePitch(rival.z, dist, baseElev, baseSlope);
    this.rivalRig.group.position.set(rival.x + curve.lateralOffset, elevY, rival.z);
    this.rivalRig.group.rotation.order = 'YXZ';
    this.rivalRig.group.rotation.y = rival.yaw - curve.curvature * 0.015;
    this.rivalRig.group.rotation.x = pitch;
    this.rivalRig.bodyGroup.rotation.z = rival.roll * 0.22;

    for (const wheel of this.rivalRig.wheels) {
      wheel.rotation.x -= rival.speedMs * simDt / wheel.position.y;
    }

    // Pulse twin-turbo exhaust flames & underglow dramatically (even subtly during freeze-frame intro)
    const isFreeze = this.sim.state === 'rival_intro';
    const pulse = 0.78 + Math.sin(this.elapsedTime * 18) * 0.22;
    this.rivalRig.underglowMat.opacity = isFreeze ? 0.54 + Math.sin(this.elapsedTime * 6) * 0.08 : 0.42;
    this.rivalRig.tailLightMat.emissiveIntensity = isFreeze ? 5.2 : 4.2;

    for (let i = 0; i < this.rivalRig.exhaustFlames.length; i++) {
      const flame = this.rivalRig.exhaustFlames[i];
      flame.visible = rival.phase === 'approaching' || rival.phase === 'intro_pause' || rival.speedMs > 62;
      if (flame.visible) {
        const len = isFreeze ? 0.85 * pulse : (0.75 + Math.random() * 0.55);
        flame.scale.set(0.92, 0.92, len);
      }
    }
  }

  // Keep the entire wheelbase and rear aero above the garage controls.
  // At side-on angles a portrait viewport needs room for the full car length.
  private frameGarage(x: number, yaw: number, position: THREE.Vector3, look: THREE.Vector3): void {
    const adj = computeResponsiveCameraAdjustment(this.camera.aspect);
    const portrait = 1 - adj.titleLookOffsetScale;
    const angle = yaw - 0.62 + 0.31 * portrait + Math.sin(this.elapsedTime * 0.36) * 0.055;
    const dx = Math.sin(angle), dz = Math.cos(angle);
    const halfWidth = 1.24 * Math.abs(dz) + 2.64 * Math.abs(dx);
    const halfFov = THREE.MathUtils.degToRad(25 + adj.extraFov * 0.225);
    // Below the TitleScreen desktop breakpoint the controls stack across
    // the whole width. Leave room for both rows on short landscape screens.
    const height = this.renderer.domElement.height / this.renderer.getPixelRatio();
    const stacked = height * this.camera.aspect < 1024;
    const compact = stacked ? clamp((840 - height) / 240, 0, 1) : 0;
    const distance = Math.max(
      7.05 + adj.titleExtraDistZ + compact * 1.45,
      1.55 + halfWidth / (0.91 * Math.tan(halfFov) * this.camera.aspect),
    );
    const orbit = clamp(Math.abs(yaw) * 2, 0, 1);
    const offset = stacked ? 0 : clamp((this.camera.aspect - 1) * 2.2, 0, 1.34) * (1 - orbit);
    const lift = Math.min(adj.titleLookOffsetY, stacked ? -1.16 - compact * 0.85 : 0);
    position.set(x + dx * distance, 2.02 + adj.titleLiftY, dz * distance);
    look.set(x - dz * offset, 0.46 + lift * distance / 9, dx * offset);
  }

  private updateCamera(dt: number): void {
    const p = this.sim.player;
    const speedNorm = clamp((p.speedKmh - 140) / 230, 0, 1);
    const camAdj = computeResponsiveCameraAdjustment(this.camera.aspect);

    if (this.sim.state === 'title') {
      const pWorldX = p.x + getHighwayLateralOffset(this.sim.distanceMeters);
      const sway = Math.sin(this.elapsedTime * 0.36);
      this.titleOrbitYaw = damp(this.titleOrbitYaw, this.titleOrbitTargetYaw, 8, dt);
      this.frameGarage(pWorldX, this.titleOrbitYaw, this._desiredCamPos, this._desiredCamLook);
      this._camPos.lerp(this._desiredCamPos, 1 - Math.exp(-5.5 * dt));
      this._camLook.lerp(this._desiredCamLook, 1 - Math.exp(-5.5 * dt));
      this.camFov = damp(this.camFov, 50 + camAdj.extraFov * 0.45, 4, dt);
      this.camRoll = damp(this.camRoll, 0.006 * sway, 4, dt);
    } else if (this.sim.state === 'rival_intro' && this.sim.activeRival) {
      // Dramatic Rival Dossier freeze-frame: tighten FOV & frame Rival Supercar cleanly
      // beside the desktop Dossier card or above the mobile Dossier sheet.
      const r = this.sim.activeRival;
      const dist = this.sim.distanceMeters;
      const baseElev = getHighwayElevation(dist);
      const baseSlope = getHighwayElevationSlope(dist);
      const rivalY = sampleHighwayRelativeElevation(r.z, dist, baseElev, baseSlope);
      const pWorldX = p.x + getHighwayLateralOffset(dist);
      const rWorldX = r.x + getHighwayLateralOffset(dist - r.z);
      const sway = Math.sin(this.elapsedTime * 0.85) * 0.24;

      this._desiredCamPos.set(
        pWorldX * 0.55 + rWorldX * 0.45 - 2.25 * camAdj.titleLookOffsetScale + sway,
        1.52 + camAdj.titleLiftY * 0.6 + rivalY * 0.25,
        -2.4 + camAdj.rivalPullBack,
      );
      this._desiredCamLook.set(
        rWorldX - 2.4 * camAdj.titleLookOffsetScale,
        0.82 + camAdj.titleLookOffsetY * 0.5 + rivalY,
        r.z,
      );
      this._camPos.lerp(this._desiredCamPos, 1 - Math.exp(-6.5 * dt));
      this._camLook.lerp(this._desiredCamLook, 1 - Math.exp(-6.5 * dt));
      this.camFov = damp(this.camFov, 46 + camAdj.extraFov * 0.6, 6.5, dt);
      this.camRoll = damp(this.camRoll, -0.025, 6, dt);
    } else {
      // Active driving cameras: Tight Chase, Rain-Streaked Hood, or Low Bumper
      const dist = this.sim.distanceMeters;
      const pWorldX = p.x + getHighwayLateralOffset(dist);
      const lookWorldX = p.x + getHighwayLateralOffset(dist + 35);
      // Anticipate upcoming highway crest/dip smoothly so traffic over hills stays cleanly framed
      const baseElev = getHighwayElevation(dist);
      const baseSlope = getHighwayElevationSlope(dist);
      const aheadY = sampleHighwayRelativeElevation(-46, dist, baseElev, baseSlope);
      const lookAheadElevY = clamp(aheadY * 0.34, -1.25, 1.25);

      let targetFov =
        60 +
        camAdj.extraFov +
        speedNorm * 13 +
        (p.nitrousActive ? 8 : 0) +
        (p.slingshotTimer > 0 ? 5 : 0) -
        (p.braking ? 3.5 : 0) +
        this.sim.overdriveIntensity * 3;
      if (this.cameraMode === 'chase') {
        const pullBack =
          6.14 +
          camAdj.chasePullBack +
          (p.nitrousActive ? 0.55 : 0) +
          (p.slingshotTimer > 0 ? 0.32 : 0) -
          (p.braking ? 0.14 : 0);
        this._desiredCamPos.set(
          pWorldX * 0.94 - p.vx * 0.045,
          2.08 + camAdj.chaseLiftY - (p.nitrousActive ? 0.08 : 0),
          pullBack,
        );
        this._desiredCamLook.set(
          lookWorldX + p.vx * 0.16,
          0.95 - camAdj.chaseLiftY * 0.18 + lookAheadElevY,
          -24,
        );
      } else if (this.cameraMode === 'hood') {
        targetFov += 6;
        this._desiredCamPos.set(pWorldX, 1.05, -0.98);
        this._desiredCamLook.set(lookWorldX + p.vx * 0.22, 0.78 + lookAheadElevY * 0.85, -38);
      } else if (this.cameraMode === 'bumper') {
        // Low Bumper Cam (maximum speed sensation)
        targetFov += 11;
        this._desiredCamPos.set(pWorldX, 0.64, -2.28);
        this._desiredCamLook.set(lookWorldX + p.vx * 0.25, 0.62 + lookAheadElevY * 0.8, -40);
      } else {
        // Bird's eye / Drone cam
        targetFov = 55 + camAdj.extraFov * 0.45;
        this._desiredCamPos.set(pWorldX * 0.7, 32, 4);
        this._desiredCamLook.set(lookWorldX * 0.5, lookAheadElevY * 0.4, -10.5);
      }

      const posLambda = this.cameraMode === 'chase' ? 11.5 : 22;
      this._camPos.x = damp(this._camPos.x, this._desiredCamPos.x, posLambda, dt);
      this._camPos.y = damp(this._camPos.y, this._desiredCamPos.y, posLambda, dt);
      this._camPos.z = damp(this._camPos.z, this._desiredCamPos.z, posLambda, dt);

      this._camLook.x = damp(this._camLook.x, this._desiredCamLook.x, 14, dt);
      this._camLook.y = damp(this._camLook.y, this._desiredCamLook.y, 14, dt);
      this._camLook.z = damp(this._camLook.z, this._desiredCamLook.z, 14, dt);

      this.camFov = damp(this.camFov, targetFov, 7.5, dt);
      this.camRoll = damp(this.camRoll, -p.roll * (this.cameraMode === 'chase' ? 0.52 : 0.85), 9, dt);
    }

    // Subtle high-speed asphalt micro-vibration + squared impact trauma shake
    const microVib =
      this.sim.state === 'playing' ? (0.004 + speedNorm * 0.011 + (p.nitrousActive ? 0.008 : 0)) : 0.001;
    const traumaShake = this.sim.cameraTrauma * this.sim.cameraTrauma * 0.42;
    const shakeX = (Math.sin(this.elapsedTime * 53) * microVib) + (Math.random() - 0.5) * traumaShake;
    const shakeY = (Math.cos(this.elapsedTime * 67) * microVib) + (Math.random() - 0.5) * traumaShake;

    this.camera.position.set(this._camPos.x + shakeX, this._camPos.y + shakeY, this._camPos.z);
    this.camera.lookAt(this._camLook);
    this.camera.rotation.z += this.camRoll + (Math.random() - 0.5) * traumaShake * 0.25;

    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerCancel);
    window.removeEventListener('blur', this.handleFocusLoss);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    } else {
      window.removeEventListener('resize', this.handleResize);
    }

    delete (window as unknown as Record<string, unknown>).__MIDNIGHT_MAX__;

    this.trafficMeshes.clear();

    this.sound.dispose();
    this.effects.dispose();
    this.playerRig.dispose();
    this.rivalRig.dispose();
    this.trafficFactory.dispose();
    this.highway.dispose();
    this.textures.dispose();
    this.nightEnvMap.dispose();
    this.sunsetEnvMap?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
