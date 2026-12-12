import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GameHud, type HudDomRefs } from './components/GameHud';
import { GameOverModal, PauseModal } from './components/Modals';
import { TitleScreen } from './components/TitleScreen';
import { MidnightMaxEngine, type LiveTelemetryFrame } from './game/engine';

const LeaderboardModal = lazy(() =>
  import('./components/LeaderboardModal').then((m) => ({ default: m.LeaderboardModal })),
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
import {
  loadBestRecords,
  loadLeaderboard,
  loadSelectedCar,
  loadSettings,
  loadTotalCoins,
  loadUnlockedCars,
} from './game/simulation';
import { loadGarageTuning, type VisualTuningPatch } from './game/tuning';
import type {
  CameraMode,
  CarId,
  HudSnapshot,
  QualityPreset,
  TimeOfDay,
  TouchControlMode,
  TrafficMode,
  UpgradeCategory,
} from './game/types';

function createInitialHud(): HudSnapshot {
  const settings = loadSettings();
  return {
    gameState: 'title',
    score: 0,
    multiplier: 1,
    comboProgress: 0,
    nearMissChain: 0,
    apexOverdrive: false,
    speedKmh: 162,
    gear: 3,
    rpm: 0.55,
    nitrous: 100,
    nitrousActive: false,
    braking: false,
    slipstream: 0,
    slingshotActive: false,
    shieldActive: loadSelectedCar() === 'titan_vulcan',
    cameraMode: settings.cameraMode,
    quality: settings.quality,
    muted: settings.muted,
    sfxVolume: settings.sfxVolume,
    musicEnabled: settings.musicEnabled,
    musicVolume: settings.musicVolume,
    musicTrackIndex: 0,
    showFps: settings.showFps,
    trafficMode: settings.trafficMode,
    touchControlMode: settings.touchControlMode,
    touchSensitivity: settings.touchSensitivity,
    inOncomingLane: false,
    oncomingRiskActive: false,
    activeMission: null,
    missionsCompleted: 0,
    garageTuning: loadGarageTuning(),
    callout: null,
    records: loadBestRecords(),
    lastRun: null,
    timeOfDay: settings.timeOfDay,
    carColor: settings.carColor,
    distanceKm: 0,
    zoneBanner: null,
    coins: loadTotalCoins(),
    runCoins: 0,
    selectedCar: loadSelectedCar(),
    unlockedCars: loadUnlockedCars(),
    checkpointFlash: false,
    upcomingSpeedTrap: null,
    rival: null,
  };
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MidnightMaxEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(createInitialHud);
  const [focusHud, setFocusHud] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('midnight_max_focus_hud_v1') === '1';
    } catch {
      return false;
    }
  });
  const [webglError, setWebglError] = useState<string | null>(null);
  const [mountNonce, setMountNonce] = useState(0);
  const [viewportInfo, setViewportInfo] = useState(() => {
    if (typeof window === 'undefined') {
      return { showTouchControls: false, isPortraitCompact: false, isShortLandscape: false };
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    return {
      showTouchControls: coarse || w < 640 || (h < 500 && w < 960),
      isPortraitCompact: w < 640,
      isShortLandscape: h < 480 && w >= 640,
    };
  });
  const bestScoreRef = useRef<number>(hud.records.bestScore);
  bestScoreRef.current = hud.records.bestScore;

  useEffect(() => {
    const updateViewport = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
      const nextShowTouch = coarse || w < 640 || (h < 500 && w < 960);
      const nextPortrait = w < 640;
      const nextShortLand = h < 480 && w >= 640;
      setViewportInfo((prev) =>
        prev.showTouchControls === nextShowTouch &&
        prev.isPortraitCompact === nextPortrait &&
        prev.isShortLandscape === nextShortLand
          ? prev
          : {
              showTouchControls: nextShowTouch,
              isPortraitCompact: nextPortrait,
              isShortLandscape: nextShortLand,
            },
      );
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    const mq = window.matchMedia?.('(pointer: coarse)');
    mq?.addEventListener?.('change', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
      mq?.removeEventListener?.('change', updateViewport);
    };
  }, []);

  // Direct DOM refs for 60Hz HUD telemetry without React reconciliation
  const scoreEl = useRef<HTMLSpanElement | null>(null);
  const multiplierEl = useRef<HTMLSpanElement | null>(null);
  const comboBarEl = useRef<HTMLDivElement | null>(null);
  const speedEl = useRef<HTMLSpanElement | null>(null);
  const gearEl = useRef<HTMLSpanElement | null>(null);
  const nitrousBarEl = useRef<HTMLDivElement | null>(null);
  const nitrousPctEl = useRef<HTMLSpanElement | null>(null);
  const slipstreamBarEl = useRef<HTMLDivElement | null>(null);
  const rpmLedsRef = useRef<HTMLDivElement | null>(null);
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fpsEl = useRef<HTMLSpanElement | null>(null);
  const distanceEl = useRef<HTMLSpanElement | null>(null);
  const coinsEl = useRef<HTMLSpanElement | null>(null);
  const rivalGapEl = useRef<HTMLSpanElement | null>(null);
  const rivalMeterBarEl = useRef<HTMLDivElement | null>(null);
  const pbBadgeEl = useRef<HTMLSpanElement | null>(null);
  const threatLeftEl = useRef<HTMLDivElement | null>(null);
  const threatRightEl = useRef<HTMLDivElement | null>(null);

  const hudDomRefs = useMemo<HudDomRefs>(
    () => ({
      scoreEl,
      multiplierEl,
      comboBarEl,
      speedEl,
      gearEl,
      nitrousBarEl,
      nitrousPctEl,
      slipstreamBarEl,
      rpmLedsRef,
      radarCanvasRef,
      fpsEl,
      distanceEl,
      coinsEl,
      rivalGapEl,
      rivalMeterBarEl,
      pbBadgeEl,
      threatLeftEl,
      threatRightEl,
    }),
    [],
  );

  // Cached 60Hz DOM telemetry state + radar 2D context/gradient to skip redundant DOM/layout writes
  const telemetryCacheRef = useRef({
    scoreInt: -1,
    beatingBest: null as boolean | null,
    multiplier: -1,
    comboScale: -1,
    speedInt: -1,
    gear: -1,
    nitrousScale: -1,
    nitrousInt: -1,
    slipScale: -1,
    distCenti: -1,
    runCoins: -1,
    rivalText: '',
    rivalPctTenths: -1,
    litRpmCount: -1,
    leftThreatPct: -1,
    rightThreatPct: -1,
    radarCanvas: null as HTMLCanvasElement | null,
    radarCtx: null as CanvasRenderingContext2D | null,
    radarEscapeGrad: null as CanvasGradient | null,
    radarEscapeGradH: -1,
  });

  const applyLiveTelemetry = useCallback((frame: LiveTelemetryFrame) => {
    const cache = telemetryCacheRef.current;

    if (scoreEl.current) {
      const scoreInt = Math.round(frame.score);
      if (scoreInt !== cache.scoreInt) {
        cache.scoreInt = scoreInt;
        scoreEl.current.textContent = scoreInt.toLocaleString();
      }
    }
    if (pbBadgeEl.current) {
      const beatingBest = bestScoreRef.current > 0 && frame.score > bestScoreRef.current;
      if (beatingBest !== cache.beatingBest) {
        cache.beatingBest = beatingBest;
        pbBadgeEl.current.style.opacity = beatingBest ? '1' : '0';
      }
    }
    if (multiplierEl.current && frame.multiplier !== cache.multiplier) {
      cache.multiplier = frame.multiplier;
      multiplierEl.current.textContent = `×${frame.multiplier}`;
    }
    if (comboBarEl.current) {
      const comboScale = Math.round(Math.max(0, Math.min(1, frame.comboProgress)) * 200);
      if (comboScale !== cache.comboScale) {
        cache.comboScale = comboScale;
        comboBarEl.current.style.transform = `scaleX(${comboScale / 200})`;
      }
    }
    if (speedEl.current) {
      const speedInt = Math.round(frame.speedKmh);
      if (speedInt !== cache.speedInt) {
        cache.speedInt = speedInt;
        speedEl.current.textContent = String(speedInt);
      }
    }
    if (gearEl.current && frame.gear !== cache.gear) {
      cache.gear = frame.gear;
      gearEl.current.textContent = String(frame.gear);
    }
    if (nitrousBarEl.current) {
      const nitrousScale = Math.round(Math.max(0, Math.min(1, frame.nitrous / 100)) * 200);
      if (nitrousScale !== cache.nitrousScale) {
        cache.nitrousScale = nitrousScale;
        nitrousBarEl.current.style.transform = `scaleX(${nitrousScale / 200})`;
      }
    }
    if (nitrousPctEl.current) {
      const nitrousInt = Math.round(frame.nitrous);
      if (nitrousInt !== cache.nitrousInt) {
        cache.nitrousInt = nitrousInt;
        nitrousPctEl.current.textContent = `${nitrousInt}%`;
      }
    }
    if (slipstreamBarEl.current) {
      const slipVal = frame.slingshotActive ? 1 : Math.max(0, Math.min(1, frame.slipstream));
      const slipScale = Math.round(slipVal * 200);
      if (slipScale !== cache.slipScale) {
        cache.slipScale = slipScale;
        slipstreamBarEl.current.style.transform = `scaleX(${slipScale / 200})`;
      }
    }
    if (distanceEl.current) {
      const distCenti = Math.round(frame.distanceKm * 100);
      if (distCenti !== cache.distCenti) {
        cache.distCenti = distCenti;
        distanceEl.current.textContent = `${(distCenti / 100).toFixed(2)} km`;
      }
    }
    if (coinsEl.current && frame.runCoins !== undefined && frame.runCoins !== cache.runCoins) {
      cache.runCoins = frame.runCoins;
      coinsEl.current.textContent = String(frame.runCoins);
    }
    if (frame.rivalActive) {
      if (rivalGapEl.current) {
        const nextText =
          frame.rivalPhase === 'approaching'
            ? 'INCOMING'
            : `${Math.round(frame.rivalGapMeters) >= 0 ? '+' : ''}${Math.round(frame.rivalGapMeters)}m`;
        if (nextText !== cache.rivalText) {
          cache.rivalText = nextText;
          rivalGapEl.current.textContent = nextText;
        }
      }
      if (rivalMeterBarEl.current && frame.rivalPhase === 'racing') {
        const pctTenths = Math.round(
          Math.max(0, Math.min(100, ((frame.rivalGapMeters + 150) / 300) * 100)) * 10,
        );
        if (pctTenths !== cache.rivalPctTenths) {
          cache.rivalPctTenths = pctTenths;
          rivalMeterBarEl.current.style.width = `${(pctTenths / 10).toFixed(1)}%`;
        }
      }
    } else if (cache.rivalText !== '' || cache.rivalPctTenths !== -1) {
      cache.rivalText = '';
      cache.rivalPctTenths = -1;
    }
    if (rpmLedsRef.current) {
      const litCount = Math.round(frame.rpm * 10);
      if (litCount !== cache.litRpmCount) {
        cache.litRpmCount = litCount;
        const children = rpmLedsRef.current.children;
        for (let i = 0; i < children.length; i++) {
          const el = children[i] as HTMLElement;
          if (i < litCount) {
            el.style.backgroundColor =
              i >= 8 ? '#e11d38' : i >= 6 ? '#f59e0b' : '#38bdf8';
          } else {
            el.style.backgroundColor = 'rgba(255,255,255,0.1)';
          }
        }
      }
    }

    // Draw crisp 4-Lane Proximity Radar directly on canvas at 60Hz (zero React overhead)
    const radar = radarCanvasRef.current;
    if (radar) {
      if (cache.radarCanvas !== radar) {
        cache.radarCanvas = radar;
        cache.radarCtx = radar.getContext('2d');
        cache.radarEscapeGrad = null;
        cache.radarEscapeGradH = -1;
      }
      const ctx = cache.radarCtx;
      if (ctx) {
        const w = radar.width;
        const h = radar.height;
        const nowMs = performance.now();

        // Dark asphalt radar field (opaque fill replaces redundant clearRect)
        ctx.fillStyle = 'rgba(6, 10, 18, 0.94)';
        ctx.fillRect(0, 0, w, h);

        const isTwoWay = frame.trafficMode === 'two_way';
        if (isTwoWay) {
          // Subtle amber hazard wash on oncoming lanes 0-1 (left half)
          ctx.fillStyle = frame.inOncomingLane
            ? 'rgba(245, 158, 11, 0.14)'
            : 'rgba(245, 158, 11, 0.065)';
          ctx.fillRect(1, 1, w * 0.5 - 1, h - 2);
        }

        // Live Open-Corridor Guidance: highlight guaranteed passable escape lane in dense traffic
        if (frame.recommendedLane >= 0 && frame.recommendedLane < 4) {
          const laneW = w / 4;
          const laneX = frame.recommendedLane * laneW;
          if (!cache.radarEscapeGrad || cache.radarEscapeGradH !== h) {
            const grad = ctx.createLinearGradient(0, 0, 0, h);
            grad.addColorStop(0, 'rgba(16, 185, 129, 0.22)');
            grad.addColorStop(0.75, 'rgba(16, 185, 129, 0.08)');
            grad.addColorStop(1, 'rgba(16, 185, 129, 0.02)');
            cache.radarEscapeGrad = grad;
            cache.radarEscapeGradH = h;
          }
          ctx.fillStyle = cache.radarEscapeGrad;
          ctx.fillRect(laneX + 1, 2, laneW - 2, h - 4);

          const cx = laneX + laneW * 0.5;
          ctx.fillStyle = 'rgba(52, 211, 153, 0.85)';
          ctx.beginPath();
          ctx.moveTo(cx, 5);
          ctx.lineTo(cx + 4, 10);
          ctx.lineTo(cx - 4, 10);
          ctx.closePath();
          ctx.fill();
        }

        // 4-lane dashed dividers (or double solid amber centerline in two-way mode)
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (let lane = 1; lane < 4; lane++) {
          if (isTwoWay && lane === 2) continue;
          const lx = (w * lane) / 4;
          ctx.moveTo(lx, 2);
          ctx.lineTo(lx, h - 2);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        if (isTwoWay) {
          const midX = w * 0.5;
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(midX - 1.5, 2);
          ctx.lineTo(midX - 1.5, h - 2);
          ctx.moveTo(midX + 1.5, 2);
          ctx.lineTo(midX + 1.5, h - 2);
          ctx.stroke();
        }

        ctx.strokeStyle = isTwoWay ? 'rgba(245, 158, 11, 0.36)' : 'rgba(56, 189, 248, 0.28)';
        ctx.strokeRect(0.5, 0.5, w - 1, h - 1);

        // Coordinate mapping: z in [-175, +16] -> y in [4, h-4]; player at z=0 -> y ≈ h - 16
        const playerY = h - 16;
        const zScale = (playerY - 6) / 175;
        const xSpan = (w - 10) * 0.5;

        const blinkFlash = (Math.floor(nowMs / 160) & 1) === 0;
        for (let i = 0; i < frame.radarBlipCount; i++) {
          const b = frame.radarBlips[i];
          const bx = (b.x + 1) * xSpan + 5;
          const by = playerY + b.z * zScale;
          if (by < 2 || by > h - 2) continue;

          if (b.type === 'coin') {
            ctx.fillStyle = '#facc15';
            ctx.beginPath();
            ctx.arc(bx, by, 2.0, 0, Math.PI * 2);
            ctx.fill();
            continue;
          }

          if (b.type === 'rival') {
            const pulse = 0.65 + 0.35 * Math.sin(nowMs * 0.012);
            ctx.save();
            ctx.strokeStyle = frame.rivalAccentHex || '#a855f7';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(bx, by, 5.5 + pulse * 3.5, 0, Math.PI * 2);
            ctx.stroke();

            ctx.fillStyle = frame.rivalAccentHex || '#a855f7';
            ctx.beginPath();
            ctx.moveTo(bx, by - 6);
            ctx.lineTo(bx + 5, by);
            ctx.lineTo(bx, by + 6);
            ctx.lineTo(bx - 5, by);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
            continue;
          }

          const isTruck = b.type === 'truck';
          const isVan = b.type === 'van';
          const isMoto = b.type === 'motorcycle';
          const isSupercar = b.type === 'supercar';
          const bw = isTruck ? 10 : isVan ? 9 : isMoto ? 4 : 8;
          const bh = isTruck ? 16 : isVan ? 12 : isMoto ? 6 : isSupercar ? 10 : 9;
          const closeThreat = b.z > -55 && b.z < 6;

          if (b.direction === -1) {
            // Downward-pointing oncoming threat chevron with bright xenon headlight tip
            const halfW = bw * 0.56;
            const halfH = Math.max(5.5, bh * 0.56);
            ctx.fillStyle = closeThreat ? '#f43f5e' : '#f59e0b';
            ctx.beginPath();
            ctx.moveTo(bx, by + halfH);
            ctx.lineTo(bx + halfW, by - halfH * 0.8);
            ctx.lineTo(bx - halfW, by - halfH * 0.8);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = '#e0f2fe';
            ctx.fillRect(bx - 1.5, by + halfH - 1.5, 3, 2);
            continue;
          }

          ctx.fillStyle =
            b.blinkerDir !== 0 && blinkFlash
              ? '#f59e0b'
              : closeThreat
                ? '#fb7185'
                : isSupercar
                  ? '#c084fc'
                  : '#94a3b8';
          ctx.fillRect(bx - bw * 0.5, by - bh * 0.5, bw, bh);

          // Lane-change warning chevron pointing toward target lane
          if (b.blinkerDir !== 0 && blinkFlash) {
            ctx.fillStyle = '#fbbf24';
            const dir = b.blinkerDir;
            const ax = bx + dir * (bw * 0.5 + 4);
            ctx.beginPath();
            ctx.moveTo(ax + dir * 3, by);
            ctx.lineTo(ax - dir * 2, by - 3);
            ctx.lineTo(ax - dir * 2, by + 3);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Player hypercar chevron at bottom
        const px = (frame.playerNormX + 1) * xSpan + 5;
        ctx.fillStyle = frame.braking
          ? '#f43f5e'
          : frame.slingshotActive
            ? '#34d399'
            : frame.nitrousActive
              ? '#38bdf8'
              : '#f8fafc';
        ctx.beginPath();
        ctx.moveTo(px, playerY - 7);
        ctx.lineTo(px + 5.5, playerY + 5);
        ctx.lineTo(px, playerY + 2.5);
        ctx.lineTo(px - 5.5, playerY + 5);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 60Hz Peripheral Oncoming / Close-Proximity Edge Threat Glow (zero React re-renders)
    if (threatLeftEl.current && threatRightEl.current) {
      let leftIntensity = 0;
      let rightIntensity = 0;
      for (let i = 0; i < frame.radarBlipCount; i++) {
        const b = frame.radarBlips[i];
        if (b.type === 'coin' || b.type === 'rival') continue;
        const isOncoming = b.direction === -1;
        const warnDist = isOncoming ? -82 : -36;
        if (b.z > warnDist && b.z < 2) {
          const dx = b.x - frame.playerNormX;
          const absDx = Math.abs(dx);
          if (absDx < 0.72) {
            const prox = Math.max(0, Math.min(1, 1 - Math.abs(b.z) / Math.abs(warnDist)));
            const weight = (isOncoming ? 1.0 : 0.65) * prox;
            if (dx <= 0.08 && weight > leftIntensity) leftIntensity = weight;
            if (dx >= -0.08 && weight > rightIntensity) rightIntensity = weight;
          }
        }
      }
      const leftPct = leftIntensity > 0.12 ? Math.round(leftIntensity * 100) : 0;
      const rightPct = rightIntensity > 0.12 ? Math.round(rightIntensity * 100) : 0;
      if (leftPct !== cache.leftThreatPct) {
        cache.leftThreatPct = leftPct;
        threatLeftEl.current.style.opacity = leftPct > 0 ? (leftPct / 100).toFixed(2) : '0';
      }
      if (rightPct !== cache.rightThreatPct) {
        cache.rightThreatPct = rightPct;
        threatRightEl.current.style.opacity = rightPct > 0 ? (rightPct / 100).toFixed(2) : '0';
      }
    }

    if (frame.fpsUpdated && fpsEl.current) {
      fpsEl.current.textContent = `${frame.fps} FPS · ${frame.frameMs.toFixed(1)} ms`;
    }
  }, []);

  // Mount Three.js WebGL renderer once in isolated container
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    let engine: MidnightMaxEngine | null = null;
    try {
      setWebglError(null);
      engine = new MidnightMaxEngine(
        container,
        {
          onHudState: (snapshot) => {
            setHud(snapshot);
          },
          onLiveTelemetry: applyLiveTelemetry,
        },
        autostart,
      );
      engineRef.current = engine;
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'WebGL graphics context could not be initialized.';
      setWebglError(msg);
      return;
    }

    return () => {
      engine?.dispose();
      engineRef.current = null;
    };
  }, [applyLiveTelemetry, mountNonce]);

  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const handleStart = useCallback(() => engineRef.current?.startGame(), []);
  const handleRegenerateRoute = useCallback(() => engineRef.current?.regenerateProceduralMap(), []);
  const handlePause = useCallback(() => engineRef.current?.pauseGame(), []);
  const handleResume = useCallback(() => engineRef.current?.resumeGame(), []);
  const handleTitle = useCallback(() => engineRef.current?.returnToTitle(), []);
  const handleCycleCamera = useCallback(() => engineRef.current?.cycleCamera(), []);
  const handleToggleMute = useCallback(() => engineRef.current?.toggleMute(), []);
  const handleToggleFps = useCallback(() => engineRef.current?.toggleFps(), []);
  const handleSetQuality = useCallback((q: QualityPreset) => engineRef.current?.setQuality(q), []);
  const handleSetTimeOfDay = useCallback((t: TimeOfDay) => engineRef.current?.setTimeOfDay(t), []);
  const handleSetCarColor = useCallback((c: 'default' | 'gold' | 'crimson' | 'white') => engineRef.current?.setCarColor(c), []);
  const handleSetCameraMode = useCallback((cam: CameraMode) => engineRef.current?.setCameraMode(cam), []);
  const handleSelectCar = useCallback((carId: CarId) => {
    engineRef.current?.setSelectedCar(carId);
  }, []);
  const handleBuyCar = useCallback((carId: CarId) => {
    engineRef.current?.buyCar(carId);
  }, []);
  const handlePreviewCar = useCallback((carId: CarId | null) => {
    engineRef.current?.previewCar(carId);
  }, []);
  const handleTouchSteerLeft = useCallback((held: boolean) => {
    engineRef.current?.setTouchSteerLeft(held);
  }, []);
  const handleTouchSteerRight = useCallback((held: boolean) => {
    engineRef.current?.setTouchSteerRight(held);
  }, []);
  const handleTouchBrake = useCallback((held: boolean) => {
    engineRef.current?.setTouchBrake(held);
  }, []);
  const handleTouchNitrous = useCallback((held: boolean) => {
    engineRef.current?.setTouchNitrous(held);
  }, []);
  const handleSetTouchControlMode = useCallback((mode: TouchControlMode) => {
    engineRef.current?.setTouchControlMode(mode);
  }, []);
  const handleSetTouchSensitivity = useCallback((sensitivity: number) => {
    engineRef.current?.setTouchSensitivity(sensitivity);
  }, []);
  const handleAcceptRival = useCallback(() => {
    engineRef.current?.acceptRivalChallenge();
  }, []);
  const handleSetTrafficMode = useCallback((mode: TrafficMode) => {
    engineRef.current?.setTrafficMode(mode);
  }, []);
  const handleSetSfxVolume = useCallback((volume: number) => {
    engineRef.current?.setSfxVolume(volume);
  }, []);
  const handleSetMusicEnabled = useCallback((enabled: boolean) => {
    engineRef.current?.setMusicEnabled(enabled);
  }, []);
  const handleSetMusicVolume = useCallback((volume: number) => {
    engineRef.current?.setMusicVolume(volume);
  }, []);
  const handleNextMusicTrack = useCallback(() => {
    engineRef.current?.nextMusicTrack();
  }, []);
  const handlePrevMusicTrack = useCallback(() => {
    engineRef.current?.prevMusicTrack();
  }, []);
  const handleSelectMusicTrack = useCallback((index: number) => {
    engineRef.current?.selectMusicTrack(index);
  }, []);
  const handleBuyUpgrade = useCallback((carId: CarId, category: UpgradeCategory) => {
    engineRef.current?.buyCarUpgrade(carId, category);
  }, []);
  const handleUpdateVisualTuning = useCallback((carId: CarId, patch: VisualTuningPatch) => {
    engineRef.current?.setCarVisualTuning(carId, patch);
  }, []);
  const handleToggleFocusHud = useCallback(() => {
    setFocusHud((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('midnight_max_focus_hud_v1', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);
  const handleToggleMusic = useCallback(() => {
    engineRef.current?.setMusicEnabled(!hud.musicEnabled);
  }, [hud.musicEnabled]);

  // Reset cached DOM telemetry values whenever HUD DOM nodes mount/remount or Focus HUD toggles
  useLayoutEffect(() => {
    const cache = telemetryCacheRef.current;
    cache.scoreInt = -1;
    cache.beatingBest = null;
    cache.multiplier = -1;
    cache.comboScale = -1;
    cache.speedInt = -1;
    cache.gear = -1;
    cache.nitrousScale = -1;
    cache.nitrousInt = -1;
    cache.slipScale = -1;
    cache.distCenti = -1;
    cache.runCoins = -1;
    cache.rivalText = '';
    cache.rivalPctTenths = -1;
    cache.litRpmCount = -1;
    cache.leftThreatPct = -1;
    cache.rightThreatPct = -1;
    if (hud.gameState === 'playing') {
      engineRef.current?.refreshHudTelemetry();
    } else {
      if (threatLeftEl.current) threatLeftEl.current.style.opacity = '0';
      if (threatRightEl.current) threatRightEl.current.style.opacity = '0';
    }
  }, [hud.gameState, focusHud, viewportInfo.isPortraitCompact, viewportInfo.isShortLandscape, viewportInfo.showTouchControls]);

  // Driver keyboard hotkeys for Focus HUD (H), Quick Music Toggle (N), and Next Track (B)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (document.querySelector('[data-modal-overlay="true"]')) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.code === 'KeyH') {
        if (hud.gameState === 'playing' || hud.gameState === 'paused') {
          handleToggleFocusHud();
        }
      } else if (e.code === 'KeyN') {
        handleToggleMusic();
      } else if (e.code === 'KeyB') {
        handleNextMusicTrack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleFocusHud, handleToggleMusic, handleNextMusicTrack, hud.gameState]);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#04060b]">
      {/* Isolated WebGL viewport mount container */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full" />

      {webglError && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-[#04060b]/95"
          role="alert"
        >
          <div className="hud-panel hud-chamfer max-w-md w-full p-7 flex flex-col gap-4 border border-rose-500/40">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold tracking-[0.2em] text-rose-400 uppercase">
                Graphics Context Unavailable
              </span>
              <h2 className="font-display font-extrabold text-2xl tracking-[0.12em] text-white m-0">
                WEBGL RESET REQUIRED
              </h2>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed m-0">
              Your browser temporarily paused or blocked 3D WebGL rendering for this tab. Retry below or reload the page to restore the 3D engine.
            </p>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setMountNonce((n) => n + 1)}
                className="hud-chamfer-sm flex-1 py-3 px-4 bg-[#e11d38] hover:bg-[#f02843] text-white font-display font-bold text-xs tracking-[0.16em] uppercase cursor-pointer"
              >
                Retry 3D Engine
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="hud-chamfer-sm py-3 px-4 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 font-display font-semibold text-xs tracking-[0.14em] uppercase cursor-pointer"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      )}

      {!webglError && hud.gameState === 'title' && (
        <TitleScreen
          records={hud.records}
          muted={hud.muted}
          coins={hud.coins ?? 0}
          selectedCar={hud.selectedCar ?? 'apex_gtr'}
          unlockedCars={hud.unlockedCars ?? ['apex_gtr']}
          trafficMode={hud.trafficMode}
          garageTuning={hud.garageTuning}
          zoneName={hud.zoneName}
          routeShield={hud.routeShield}
          districtTag={hud.districtTag}
          routeCode={hud.routeCode}
          onStart={handleStart}
          onRegenerateRoute={handleRegenerateRoute}
          onOpenSettings={() => setShowSettings(true)}
          onShowLeaderboard={() => setShowLeaderboard(true)}
          onToggleMute={handleToggleMute}
          onSelectCar={handleSelectCar}
          onBuyCar={handleBuyCar}
          onPreviewCar={handlePreviewCar}
          onSetTrafficMode={handleSetTrafficMode}
          onBuyUpgrade={handleBuyUpgrade}
          onUpdateVisualTuning={handleUpdateVisualTuning}
        />
      )}

      {(hud.gameState === 'playing' || hud.gameState === 'rival_intro') && (
        <GameHud
          hud={hud}
          refs={hudDomRefs}
          focusHud={focusHud}
          showTouchControls={viewportInfo.showTouchControls}
          isPortraitCompact={viewportInfo.isPortraitCompact}
          isShortLandscape={viewportInfo.isShortLandscape}
          onToggleFocusHud={handleToggleFocusHud}
          onToggleMute={handleToggleMute}
          onToggleMusic={handleToggleMusic}
          onNextMusicTrack={handleNextMusicTrack}
          onCycleCamera={handleCycleCamera}
          onPause={handlePause}
          onAcceptRival={handleAcceptRival}
          onTouchSteerLeft={handleTouchSteerLeft}
          onTouchSteerRight={handleTouchSteerRight}
          onTouchBrake={handleTouchBrake}
          onTouchNitrous={handleTouchNitrous}
        />
      )}

      {hud.gameState === 'paused' && (
        <PauseModal
          showFps={hud.showFps}
          focusHud={focusHud}
          musicEnabled={hud.musicEnabled}
          musicTrackIndex={hud.musicTrackIndex}
          cameraMode={hud.cameraMode}
          showTouchControls={viewportInfo.showTouchControls}
          touchControlMode={hud.touchControlMode}
          onToggleFps={handleToggleFps}
          onToggleFocusHud={handleToggleFocusHud}
          onToggleMusic={handleToggleMusic}
          onNextMusicTrack={handleNextMusicTrack}
          onCycleCamera={handleCycleCamera}
          onSetTouchControlMode={handleSetTouchControlMode}
          onResume={handleResume}
          onRestart={handleStart}
          onTitle={handleTitle}
          onOpenSettings={() => setShowSettings(true)}
        />
      )}

      {hud.gameState === 'gameover' && hud.lastRun && (
        <GameOverModal
          run={hud.lastRun}
          records={hud.records}
          isMobile={viewportInfo.showTouchControls}
          onRestart={handleStart}
          onTitle={handleTitle}
          onOpenLeaderboard={() => setShowLeaderboard(true)}
        />
      )}

      {/* Top-Level Leaderboard Modal (lazy-loaded on demand) */}
      {showLeaderboard && (
        <Suspense fallback={null}>
          <LeaderboardModal
            entries={loadLeaderboard()}
            onClose={() => setShowLeaderboard(false)}
          />
        </Suspense>
      )}

      {/* Top-Level Settings Modal (lazy-loaded on demand) */}
      {showSettings && (
        <Suspense fallback={null}>
          <SettingsModal
            quality={hud.quality}
            timeOfDay={hud.timeOfDay}
            trafficMode={hud.trafficMode}
            carColor={hud.carColor}
            cameraMode={hud.cameraMode}
            muted={hud.muted}
            sfxVolume={hud.sfxVolume}
            musicEnabled={hud.musicEnabled}
            musicVolume={hud.musicVolume}
            musicTrackIndex={hud.musicTrackIndex}
            showFps={hud.showFps}
            touchControlMode={hud.touchControlMode}
            touchSensitivity={hud.touchSensitivity}
            onSetQuality={handleSetQuality}
            onSetTimeOfDay={handleSetTimeOfDay}
            onSetTrafficMode={handleSetTrafficMode}
            onSetCarColor={handleSetCarColor}
            onSetCameraMode={handleSetCameraMode}
            onToggleMute={handleToggleMute}
            onSetSfxVolume={handleSetSfxVolume}
            onSetMusicEnabled={handleSetMusicEnabled}
            onSetMusicVolume={handleSetMusicVolume}
            onNextMusicTrack={handleNextMusicTrack}
            onPrevMusicTrack={handlePrevMusicTrack}
            onSelectMusicTrack={handleSelectMusicTrack}
            onToggleFps={handleToggleFps}
            onSetTouchControlMode={handleSetTouchControlMode}
            onSetTouchSensitivity={handleSetTouchSensitivity}
            onClose={() => setShowSettings(false)}
          />
        </Suspense>
      )}
    </main>
  );
}
