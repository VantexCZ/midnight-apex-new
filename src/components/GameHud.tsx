import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Coins,
  Eye,
  EyeOff,
  Flag,
  Flame,
  Music,
  Octagon,
  Pause,
  Shield,
  SkipForward,
  Target,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SOUNDTRACK_PLAYLIST, normalizeTrackIndex } from '../game/music';
import type { CameraMode, HudSnapshot } from '../game/types';

export interface HudDomRefs {
  scoreEl: React.RefObject<HTMLSpanElement | null>;
  multiplierEl: React.RefObject<HTMLSpanElement | null>;
  comboBarEl: React.RefObject<HTMLDivElement | null>;
  speedEl: React.RefObject<HTMLSpanElement | null>;
  gearEl: React.RefObject<HTMLSpanElement | null>;
  nitrousBarEl: React.RefObject<HTMLDivElement | null>;
  nitrousPctEl: React.RefObject<HTMLSpanElement | null>;
  slipstreamBarEl: React.RefObject<HTMLDivElement | null>;
  rpmLedsRef: React.RefObject<HTMLDivElement | null>;
  radarCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  fpsEl: React.RefObject<HTMLSpanElement | null>;
  distanceEl?: React.RefObject<HTMLSpanElement | null>;
  coinsEl?: React.RefObject<HTMLSpanElement | null>;
  rivalGapEl?: React.RefObject<HTMLSpanElement | null>;
  rivalMeterBarEl?: React.RefObject<HTMLDivElement | null>;
  pbBadgeEl?: React.RefObject<HTMLSpanElement | null>;
  threatLeftEl?: React.RefObject<HTMLDivElement | null>;
  threatRightEl?: React.RefObject<HTMLDivElement | null>;
}

interface GameHudProps {
  hud: HudSnapshot;
  refs: HudDomRefs;
  focusHud: boolean;
  showTouchControls: boolean;
  isPortraitCompact: boolean;
  isShortLandscape: boolean;
  onToggleFocusHud: () => void;
  onToggleMute: () => void;
  onToggleMusic: () => void;
  onNextMusicTrack: () => void;
  onCycleCamera: () => void;
  onPause: () => void;
  onAcceptRival?: () => void;
  onTouchSteerLeft?: (held: boolean) => void;
  onTouchSteerRight?: (held: boolean) => void;
  onTouchBrake?: (held: boolean) => void;
  onTouchNitrous?: (held: boolean) => void;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  hood: 'Hood',
  bumper: 'Bumper',
  drone: 'Drone',
};

const RPM_SEGMENTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

interface TouchPedalButtonProps {
  testId: string;
  ariaLabel: string;
  onHeldChange: (held: boolean) => void;
  className: string;
  activeClassName: string;
  children: React.ReactNode;
}

const TouchPedalButton: React.FC<TouchPedalButtonProps> = ({
  testId,
  ariaLabel,
  onHeldChange,
  className,
  activeClassName,
  children,
}) => {
  const [pressed, setPressed] = useState(false);
  const activePointerIdRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (activePointerIdRef.current !== null) {
        activePointerIdRef.current = null;
        onHeldChange(false);
      }
    };
  }, [onHeldChange]);

  const release = (pointerId?: number) => {
    if (
      activePointerIdRef.current !== null &&
      (pointerId === undefined || activePointerIdRef.current === pointerId)
    ) {
      activePointerIdRef.current = null;
      setPressed(false);
      onHeldChange(false);
    }
  };

  return (
    <button
      type="button"
      tabIndex={-1}
      data-testid={testId}
      data-ui-interactive="true"
      aria-label={ariaLabel}
      aria-pressed={pressed}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        activePointerIdRef.current = e.pointerId;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore pointer capture errors on synthetic test events
        }
        setPressed(true);
        onHeldChange(true);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        release(e.pointerId);
      }}
      onPointerCancel={(e) => {
        e.stopPropagation();
        release(e.pointerId);
      }}
      onLostPointerCapture={(e) => {
        release(e.pointerId);
      }}
      className={`pointer-events-auto select-none touch-none transition-transform duration-75 ${className} ${
        pressed ? `${activeClassName} scale-[0.95]` : ''
      }`}
    >
      {children}
    </button>
  );
};

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  refs,
  focusHud,
  showTouchControls,
  isPortraitCompact,
  isShortLandscape,
  onToggleFocusHud,
  onToggleMute,
  onToggleMusic,
  onNextMusicTrack,
  onCycleCamera,
  onPause,
  onAcceptRival,
  onTouchSteerLeft,
  onTouchSteerRight,
  onTouchBrake,
  onTouchNitrous,
}) => {
  const currentTrack = SOUNDTRACK_PLAYLIST[normalizeTrackIndex(hud.musicTrackIndex)];
  const isRivalIntro = hud.gameState === 'rival_intro' && hud.rival !== null;
  const calloutAccent =
    hud.callout?.tier === 'MISSION'
      ? 'text-emerald-300'
      : hud.callout?.tier === 'ONCOMING'
        ? 'text-amber-300'
        : hud.callout?.tier === 'RIVAL_WIN'
          ? 'text-amber-300'
          : hud.callout?.tier === 'RIVAL_LOSS'
            ? 'text-rose-400'
            : hud.callout?.tier === 'SPEED_TRAP'
              ? 'text-cyan-300'
              : hud.callout?.tier === 'SLINGSHOT'
                ? 'text-emerald-300'
                : hud.callout?.tier === 'OVERDRIVE'
                  ? 'text-amber-300'
                  : hud.callout?.tier === 'INSANE'
                    ? 'text-rose-400'
                    : hud.callout?.tier === 'RAZOR EDGE'
                      ? 'text-amber-400'
                      : 'text-sky-300';

  const rivalAccent = hud.rival?.profile.accentHex ?? '#a855f7';
  const rivalProgressPct = hud.rival
    ? Math.max(
        0,
        Math.min(
          100,
          ((hud.rival.gapMeters + hud.rival.targetGapMeters) /
            (hud.rival.targetGapMeters * 2)) *
            100,
        ),
      )
    : 50;

  const showSlipstreamBar = hud.slingshotActive || hud.slipstream > 0.08;
  const showMobileDragHint =
    showTouchControls &&
    hud.touchControlMode === 'drag' &&
    hud.gameState === 'playing' &&
    hud.distanceKm < 0.22;

  const radarWidth = isPortraitCompact ? 68 : isShortLandscape ? 72 : 92;
  const radarHeight = isPortraitCompact ? 86 : isShortLandscape ? 88 : 120;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none">
      {/* Peripheral Oncoming / Close-Proximity Threat Edge Glow (60Hz direct opacity) */}
      <div
        ref={refs.threatLeftEl}
        data-testid="hud-threat-edge"
        className="fixed inset-y-0 left-0 w-16 sm:w-24 pointer-events-none transition-opacity duration-75"
        style={{
          opacity: 0,
          background:
            'linear-gradient(90deg, rgba(245, 158, 11, 0.42) 0%, rgba(244, 63, 94, 0.14) 45%, transparent 100%)',
        }}
      />
      <div
        ref={refs.threatRightEl}
        className="fixed inset-y-0 right-0 w-16 sm:w-24 pointer-events-none transition-opacity duration-75"
        style={{
          opacity: 0,
          background:
            'linear-gradient(270deg, rgba(245, 158, 11, 0.42) 0%, rgba(244, 63, 94, 0.14) 45%, transparent 100%)',
        }}
      />

      {/* Subtle peripheral adrenaline vignette during APEX OVERDRIVE */}
      {hud.apexOverdrive && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-300"
          style={{
            boxShadow: 'inset 0 0 110px rgba(225, 29, 56, 0.28)',
          }}
        />
      )}

      {/* Speed Lines overlay at extreme speed (>285 km/h) */}
      {hud.speedKmh > 285 && (
        <div
          className="fixed inset-0 pointer-events-none speed-lines-overlay"
          style={{
            opacity: Math.min(1, (hud.speedKmh - 285) / 80) * 0.48,
            background: `repeating-conic-gradient(
              from 0deg at 50% 50%,
              transparent 0deg 8deg,
              rgba(255,255,255,0.07) 8deg 9.2deg,
              transparent 9.2deg 17deg,
              rgba(56,189,248,0.07) 17deg 18.2deg
            )`,
            maskImage:
              'radial-gradient(ellipse 56% 56% at 50% 50%, transparent 22%, black 64%, transparent 100%)',
            WebkitMaskImage:
              'radial-gradient(ellipse 56% 56% at 50% 50%, transparent 22%, black 64%, transparent 100%)',
            animation: 'speedLinesRotate 0.35s linear infinite',
          }}
        />
      )}

      {/* Checkpoint Flash Banner */}
      {hud.checkpointFlash && (
        <div className="fixed inset-x-0 top-1/3 flex justify-center pointer-events-none z-20 px-4">
          <div className="animate-callout flex items-center gap-2.5 px-5 sm:px-7 py-2 sm:py-2.5 hud-panel hud-chamfer border-amber-400/60">
            <Flag className="w-5 h-5 sm:w-6 sm:h-6 text-amber-300 shrink-0" aria-hidden="true" />
            <span className="font-display font-extrabold text-xl sm:text-3xl tracking-[0.16em] text-amber-300 hud-text-stroke">
              CHECKPOINT +500
            </span>
          </div>
        </div>
      )}

      {/* Zone Transition Banner (quiet floating headline) */}
      {hud.zoneBanner && !hud.checkpointFlash && (
        <div className="fixed inset-x-0 top-28 sm:top-28 flex justify-center pointer-events-none z-18 px-4">
          <div className="animate-callout flex flex-col items-center gap-0.5 px-4 sm:px-5 py-1.5 hud-panel hud-chamfer-sm border-sky-400/45 max-w-[92vw]">
            <div className="flex items-center gap-2 text-xs">
              {hud.routeShield && (
                <span className="font-display font-extrabold text-sky-300 tracking-wider shrink-0">
                  {hud.routeShield}
                </span>
              )}
              <span className="font-display font-bold tracking-[0.16em] text-white uppercase truncate">
                {hud.zoneBanner}
              </span>
            </div>
            {hud.zoneDescription && !isPortraitCompact && (
              <span className="text-[10px] tracking-[0.12em] text-slate-300 truncate max-w-full">
                {hud.zoneDescription}
              </span>
            )}
          </div>
        </div>
      )}

      {/* DRIVING COCKPIT HUD (hidden during rival_intro freeze-frame) */}
      {!isRivalIntro && (
        <>
          {isPortraitCompact ? (
            /* =====================================================================
               MOBILE PORTRAIT TOP BAR (< 640px): Zero-Overlap Single-Column Header
               ===================================================================== */
            <div
              data-testid="mobile-top-hud"
              className="fixed top-0 inset-x-0 flex flex-col gap-1.5"
              style={{
                paddingTop: 'max(0.65rem, var(--safe-top))',
                paddingLeft: 'max(0.75rem, var(--safe-left))',
                paddingRight: 'max(0.75rem, var(--safe-right))',
              }}
            >
              {/* Row 1: Left Score + Multiplier + Run Telemetry | Right 3 Crisp Touch Buttons */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-col gap-1 min-w-0 flex-1 max-w-[225px]">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span
                        ref={refs.scoreEl}
                        data-testid="hud-score"
                        className="font-display font-extrabold text-[28px] leading-none text-white tabular-nums hud-text-stroke truncate"
                      >
                        {hud.score.toLocaleString()}
                      </span>
                      <span
                        ref={refs.pbBadgeEl}
                        className="text-[9px] font-display font-extrabold tracking-[0.12em] text-amber-300 uppercase hud-text-stroke opacity-0 transition-opacity duration-200 shrink-0"
                      >
                        PB
                      </span>
                    </div>
                    <span
                      ref={refs.multiplierEl}
                      data-testid="hud-multiplier"
                      className={`font-display font-extrabold text-xl leading-none tabular-nums hud-text-stroke shrink-0 ${
                        hud.apexOverdrive
                          ? 'text-amber-400'
                          : hud.multiplier >= 10
                            ? 'text-rose-400'
                            : hud.multiplier > 1
                              ? 'text-sky-300'
                              : 'text-slate-300'
                      }`}
                    >
                      ×{hud.multiplier}
                    </span>
                  </div>

                  {/* Combo Decay Bar */}
                  <div className="w-full h-1.5 bg-white/15 overflow-hidden">
                    <div
                      ref={refs.comboBarEl}
                      className="h-full origin-left will-change-transform"
                      style={{
                        transform: `scaleX(${hud.comboProgress})`,
                        background: hud.apexOverdrive
                          ? 'linear-gradient(90deg, #e11d38 0%, #f59e0b 100%)'
                          : 'linear-gradient(90deg, #38bdf8 0%, #f59e0b 100%)',
                      }}
                    />
                  </div>

                  {/* Compact 1-line Coins · Distance · Zone strip */}
                  {!focusHud && (
                    <div className="flex items-center gap-1.5 text-[11px] font-mono-num hud-text-stroke truncate">
                      <span className="inline-flex items-center gap-0.5 text-amber-300 font-bold shrink-0">
                        <Coins className="w-3 h-3 text-amber-400 shrink-0" aria-hidden="true" />
                        <span ref={refs.coinsEl} data-testid="hud-coins">
                          {hud.runCoins ?? 0}
                        </span>
                      </span>
                      <span className="text-slate-500" aria-hidden="true">·</span>
                      <span ref={refs.distanceEl} className="text-slate-200 font-semibold shrink-0">
                        {hud.distanceKm.toFixed(2)} km
                      </span>
                      {hud.zoneName && (
                        <>
                          <span className="text-slate-500" aria-hidden="true">·</span>
                          <span
                            data-testid="hud-zone"
                            className="font-display font-bold text-[10px] text-sky-200 truncate"
                          >
                            {hud.zoneName}
                          </span>
                        </>
                      )}
                    </div>
                  )}

                  {hud.showFps && (
                    <div
                      data-testid="hud-fps"
                      className="text-[10px] font-mono-num text-slate-300 hud-text-stroke tabular-nums"
                    >
                      <span ref={refs.fpsEl}>60 FPS · 16.6 ms</span>
                    </div>
                  )}
                </div>

                {/* Right: 3 thumb-sized 42px quick buttons (Cam, Mute, Pause) */}
                <div className="flex items-center gap-1.5 pointer-events-auto shrink-0">
                  <button
                    type="button"
                    tabIndex={-1}
                    data-ui-interactive="true"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onCycleCamera();
                    }}
                    aria-label={`Camera: ${CAMERA_LABELS[hud.cameraMode]}`}
                    className="hud-panel hud-chamfer-sm w-10 h-10 flex items-center justify-center text-sky-300 active:bg-white/15 transition-colors cursor-pointer shrink-0"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    tabIndex={-1}
                    data-ui-interactive="true"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onToggleMute();
                    }}
                    aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
                    className="hud-panel hud-chamfer-sm w-10 h-10 flex items-center justify-center text-slate-200 active:bg-white/15 transition-colors cursor-pointer shrink-0"
                  >
                    {hud.muted ? (
                      <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-sky-300" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    tabIndex={-1}
                    data-ui-interactive="true"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onPause();
                    }}
                    aria-label="Pause game"
                    className="hud-panel hud-chamfer-sm w-10 h-10 flex items-center justify-center text-white active:bg-white/15 transition-colors cursor-pointer shrink-0"
                  >
                    <Pause className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Row 2: Single Priority Status Slot (Rival / Speed Trap / Contract / Risk) */}
              <div className="flex flex-col items-center gap-1 w-full">
                {hud.gameState === 'playing' && hud.rival ? (
                  <div
                    data-testid="hud-rival-meter"
                    className="hud-panel hud-chamfer-sm w-full max-w-[320px] px-3 py-1.5 flex flex-col gap-1"
                    style={{ borderTopColor: rivalAccent, borderTopWidth: '2px' }}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-display font-bold text-white truncate">
                        {hud.rival.phase === 'approaching'
                          ? `Rival · ${hud.rival.profile.driverName}`
                          : hud.rival.profile.driverName}
                      </span>
                      <span
                        ref={refs.rivalGapEl}
                        data-testid="hud-rival-gap"
                        className="font-mono-num font-bold text-white shrink-0"
                      >
                        {hud.rival.phase === 'approaching'
                          ? 'INCOMING'
                          : `${hud.rival.gapMeters >= 0 ? '+' : ''}${hud.rival.gapMeters}m`}
                      </span>
                    </div>
                    {hud.rival.phase === 'racing' && (
                      <div className="relative w-full h-1.5 bg-white/12 overflow-hidden">
                        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/50 z-10" />
                        <div
                          ref={refs.rivalMeterBarEl}
                          className="h-full transition-[width] duration-75"
                          style={{
                            width: `${rivalProgressPct}%`,
                            background: `linear-gradient(90deg, #f43f5e 0%, ${rivalAccent} 50%, #34d399 100%)`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                ) : hud.gameState === 'playing' && hud.upcomingSpeedTrap ? (
                  <div
                    data-testid="hud-speed-trap"
                    className="w-full max-w-[300px] px-3 py-1 flex items-center justify-between gap-2 text-xs hud-panel hud-chamfer-sm"
                    style={{
                      borderColor:
                        hud.speedKmh >= hud.upcomingSpeedTrap.targetKmh
                          ? 'rgba(52, 211, 153, 0.65)'
                          : 'rgba(56, 189, 248, 0.5)',
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5 font-display font-bold tracking-wider text-cyan-200 uppercase">
                      <Camera className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />
                      <span>Trap · {hud.upcomingSpeedTrap.distanceMeters}m</span>
                    </span>
                    <span
                      className={`font-mono-num font-bold ${
                        hud.speedKmh >= hud.upcomingSpeedTrap.targetKmh
                          ? 'text-emerald-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {hud.upcomingSpeedTrap.targetKmh} km/h
                    </span>
                  </div>
                ) : !focusHud && hud.activeMission ? (
                  <div
                    data-testid="hud-mission"
                    className="hud-rail w-full max-w-[300px] pl-2.5 pr-3 py-1 flex flex-col gap-0.5 self-start"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] hud-text-stroke">
                      <span className="inline-flex items-center gap-1 font-semibold text-white truncate">
                        <Target className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
                        <span className="truncate">{hud.activeMission.title}</span>
                      </span>
                      <span className="font-mono-num font-bold text-sky-200 shrink-0">
                        {Math.min(hud.activeMission.target, Math.floor(hud.activeMission.progress))}
                        /{hud.activeMission.target}
                        {hud.activeMission.unit}
                      </span>
                    </div>
                    <div className="w-full h-1 bg-white/15 overflow-hidden">
                      <div
                        className="h-full transition-[width] duration-150"
                        style={{
                          width: `${Math.max(
                            0,
                            Math.min(
                              100,
                              (hud.activeMission.progress / Math.max(1, hud.activeMission.target)) *
                                100,
                            ),
                          ).toFixed(1)}%`,
                          background:
                            hud.activeMission.progress >= hud.activeMission.target
                              ? '#34d399'
                              : 'linear-gradient(90deg, #38bdf8 0%, #34d399 100%)',
                        }}
                      />
                    </div>
                  </div>
                ) : null}

                {/* Compact status indicators (Oncoming, Overdrive, Aegis) */}
                {(hud.oncomingRiskActive ||
                  hud.apexOverdrive ||
                  hud.selectedCar === 'titan_vulcan') && (
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    {hud.oncomingRiskActive && (
                      <span
                        data-testid="hud-oncoming"
                        className="text-[10px] font-display font-extrabold tracking-[0.18em] text-amber-300 hud-text-stroke uppercase"
                      >
                        ONCOMING · 2×
                      </span>
                    )}
                    {hud.apexOverdrive && (
                      <span className="text-[10px] font-display font-extrabold tracking-[0.18em] text-rose-400 hud-text-stroke uppercase">
                        OVERDRIVE · {hud.nearMissChain}
                      </span>
                    )}
                    {hud.selectedCar === 'titan_vulcan' && (
                      <span
                        data-testid="hud-aegis-badge"
                        className={`inline-flex items-center gap-1 text-[10px] font-display font-bold tracking-wider uppercase hud-text-stroke ${
                          hud.shieldActive ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        <Shield className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>
                          {hud.shieldActive
                            ? 'Aegis Ready'
                            : hud.shieldRechargeRemainingKm != null
                              ? `Aegis ${hud.shieldRechargeRemainingKm.toFixed(1)}k`
                              : 'Aegis 2.0k'}
                        </span>
                      </span>
                    )}
                  </div>
                )}

                {/* Crisp Near-Miss / Contract / Rival Callout Flash */}
                {hud.callout && (
                  <div
                    key={hud.callout.id}
                    className="animate-callout flex flex-col items-center mt-0.5 text-center"
                  >
                    <span
                      className={`font-display font-extrabold text-lg tracking-[0.12em] hud-text-stroke ${calloutAccent}`}
                    >
                      {hud.callout.label}
                    </span>
                    <span className="font-mono-num text-[11px] font-bold text-white hud-text-stroke">
                      {hud.callout.sublabel}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* =====================================================================
               DESKTOP & LANDSCAPE TOP BAR (>= 640px): Crisp 3-Zone Cockpit Header
               ===================================================================== */
            <>
              {/* TOP-LEFT: Frameless Glanceable Run Strip & Active Contract */}
              <div
                className={`fixed ${isShortLandscape ? 'top-2.5' : 'top-4 sm:top-5'} flex flex-col gap-1.5 max-w-[220px] sm:max-w-[270px]`}
                style={{ left: 'max(1rem, var(--safe-left))' }}
              >
                {hud.showFps && (
                  <div
                    data-testid="hud-fps"
                    className="text-[11px] font-mono-num text-slate-300 hud-text-stroke tabular-nums"
                  >
                    <span ref={refs.fpsEl}>60 FPS · 16.6 ms</span>
                  </div>
                )}

                {!focusHud && (
                  <>
                    <div className="hud-rail pl-2.5 pr-5 py-1.5 flex flex-col gap-0.5">
                      {hud.zoneName && (
                        <div
                          data-testid="hud-zone"
                          className="flex items-center gap-1.5 text-[11px] font-display font-bold tracking-wider text-slate-200 hud-text-stroke truncate"
                        >
                          {hud.routeShield && (
                            <span className="text-sky-300 shrink-0">{hud.routeShield}</span>
                          )}
                          <span className="truncate">{hud.zoneName}</span>
                        </div>
                      )}

                      <div className="flex items-center gap-2.5 text-xs font-mono-num hud-text-stroke">
                        <span className="inline-flex items-center gap-1 text-amber-300 font-bold">
                          <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                          <span ref={refs.coinsEl} data-testid="hud-coins">
                            {hud.runCoins ?? 0}
                          </span>
                        </span>
                        <span className="text-slate-500" aria-hidden="true">·</span>
                        <span ref={refs.distanceEl} className="text-slate-200 font-semibold">
                          {hud.distanceKm.toFixed(2)} km
                        </span>
                      </div>
                    </div>

                    {hud.activeMission && !isShortLandscape && (
                      <div
                        data-testid="hud-mission"
                        className="hud-rail pl-2.5 pr-5 py-1.5 flex flex-col gap-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] font-display font-bold tracking-[0.14em] uppercase hud-text-stroke">
                          <span className="inline-flex items-center gap-1 text-emerald-300">
                            <Target className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>Contract</span>
                          </span>
                          <span className="font-mono-num text-amber-300">
                            +{hud.activeMission.coinReward}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between gap-2 hud-text-stroke">
                          <span className="text-xs font-semibold text-white leading-tight truncate">
                            {hud.activeMission.title}
                          </span>
                          <span className="font-mono-num text-[11px] font-bold text-sky-200 shrink-0">
                            {Math.min(
                              hud.activeMission.target,
                              Math.floor(hud.activeMission.progress),
                            )}
                            /{hud.activeMission.target}
                            {hud.activeMission.unit}
                          </span>
                        </div>
                        <div className="w-full h-1 bg-white/15 overflow-hidden">
                          <div
                            className="h-full transition-[width] duration-150"
                            style={{
                              width: `${Math.max(
                                0,
                                Math.min(
                                  100,
                                  (hud.activeMission.progress /
                                    Math.max(1, hud.activeMission.target)) *
                                    100,
                                ),
                              ).toFixed(1)}%`,
                              background:
                                hud.activeMission.progress >= hud.activeMission.target
                                  ? '#34d399'
                                  : 'linear-gradient(90deg, #38bdf8 0%, #34d399 100%)',
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </>
                )}

                {hud.selectedCar === 'titan_vulcan' && (
                  <div
                    data-testid="hud-aegis-badge"
                    className="hud-rail pl-2.5 pr-4 py-1 inline-flex items-center gap-1.5 hud-text-stroke"
                  >
                    <Shield
                      className={`w-3.5 h-3.5 shrink-0 ${
                        hud.shieldActive ? 'text-emerald-300' : 'text-amber-300/85'
                      }`}
                      aria-hidden="true"
                    />
                    <span
                      className={`text-[11px] font-display font-bold tracking-wider uppercase font-mono-num ${
                        hud.shieldActive ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
                      {hud.shieldActive
                        ? 'Aegis Ready'
                        : hud.shieldRechargeRemainingKm != null
                          ? `Aegis · ${hud.shieldRechargeRemainingKm.toFixed(1)} km`
                          : 'Aegis · 2.0 km'}
                    </span>
                  </div>
                )}
              </div>

              {/* TOP-CENTER: High-Contrast Floating Score, Multiplier & Single Priority Alert Slot */}
              <div
                className={`fixed ${isShortLandscape ? 'top-2' : 'top-3.5 sm:top-4'} left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 w-[240px] sm:w-[320px]`}
              >
                <div className="w-full px-3 py-0.5 flex items-baseline justify-between gap-3">
                  <div className="flex items-baseline gap-2">
                    <span
                      ref={refs.scoreEl}
                      data-testid="hud-score"
                      className={`font-display font-extrabold ${
                        isShortLandscape ? 'text-2xl' : 'text-3xl sm:text-[36px]'
                      } leading-none text-white tabular-nums hud-text-stroke`}
                    >
                      {hud.score.toLocaleString()}
                    </span>
                    <span
                      ref={refs.pbBadgeEl}
                      className="text-[10px] font-display font-extrabold tracking-[0.14em] text-amber-300 uppercase hud-text-stroke opacity-0 transition-opacity duration-200"
                    >
                      PB
                    </span>
                  </div>

                  <span
                    ref={refs.multiplierEl}
                    data-testid="hud-multiplier"
                    className={`font-display font-extrabold ${
                      isShortLandscape ? 'text-xl' : 'text-2xl sm:text-[30px]'
                    } leading-none tabular-nums hud-text-stroke ${
                      hud.apexOverdrive
                        ? 'text-amber-400'
                        : hud.multiplier >= 10
                          ? 'text-rose-400'
                          : hud.multiplier > 1
                            ? 'text-sky-300'
                            : 'text-slate-300'
                    }`}
                  >
                    ×{hud.multiplier}
                  </span>
                </div>

                <div className="w-full h-1.5 bg-white/15 overflow-hidden">
                  <div
                    ref={refs.comboBarEl}
                    className="h-full origin-left will-change-transform"
                    style={{
                      transform: `scaleX(${hud.comboProgress})`,
                      background: hud.apexOverdrive
                        ? 'linear-gradient(90deg, #e11d38 0%, #f59e0b 100%)'
                        : 'linear-gradient(90deg, #38bdf8 0%, #f59e0b 100%)',
                    }}
                  />
                </div>

                {hud.gameState === 'playing' && hud.rival ? (
                  <div
                    data-testid="hud-rival-meter"
                    className="hud-panel hud-chamfer-sm w-full px-3 py-1.5 mt-0.5 flex flex-col gap-1"
                    style={{ borderTopColor: rivalAccent, borderTopWidth: '2px' }}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-display font-bold text-white truncate">
                        {hud.rival.phase === 'approaching'
                          ? `Rival Incoming · ${hud.rival.profile.driverName}`
                          : hud.rival.profile.driverName}
                      </span>
                      <span
                        ref={refs.rivalGapEl}
                        data-testid="hud-rival-gap"
                        className="font-mono-num font-bold text-white shrink-0"
                      >
                        {hud.rival.phase === 'approaching'
                          ? 'INCOMING'
                          : `${hud.rival.gapMeters >= 0 ? '+' : ''}${hud.rival.gapMeters}m`}
                      </span>
                    </div>
                    {hud.rival.phase === 'racing' && (
                      <div className="relative w-full h-1.5 bg-white/12 overflow-hidden">
                        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/50 z-10" />
                        <div
                          ref={refs.rivalMeterBarEl}
                          className="h-full transition-[width] duration-75"
                          style={{
                            width: `${rivalProgressPct}%`,
                            background: `linear-gradient(90deg, #f43f5e 0%, ${rivalAccent} 50%, #34d399 100%)`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                ) : hud.gameState === 'playing' && hud.upcomingSpeedTrap ? (
                  <div
                    data-testid="hud-speed-trap"
                    className="w-full px-3 py-1 mt-0.5 flex items-center justify-between gap-2 text-xs hud-panel hud-chamfer-sm"
                    style={{
                      borderColor:
                        hud.speedKmh >= hud.upcomingSpeedTrap.targetKmh
                          ? 'rgba(52, 211, 153, 0.65)'
                          : 'rgba(56, 189, 248, 0.5)',
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5 font-display font-bold tracking-wider text-cyan-200 uppercase">
                      <Camera className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />
                      <span>Trap · {hud.upcomingSpeedTrap.distanceMeters}m</span>
                    </span>
                    <span
                      className={`font-mono-num font-bold ${
                        hud.speedKmh >= hud.upcomingSpeedTrap.targetKmh
                          ? 'text-emerald-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {hud.upcomingSpeedTrap.targetKmh} km/h
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-3 min-h-[16px]">
                    {hud.oncomingRiskActive && (
                      <span
                        data-testid="hud-oncoming"
                        className="text-[11px] font-display font-extrabold tracking-[0.22em] text-amber-300 hud-text-stroke uppercase"
                      >
                        ONCOMING · 2× RISK
                      </span>
                    )}
                    {hud.apexOverdrive && (
                      <span className="text-[11px] font-display font-extrabold tracking-[0.22em] text-rose-400 hud-text-stroke uppercase">
                        OVERDRIVE · {hud.nearMissChain}
                      </span>
                    )}
                  </div>
                )}

                {hud.callout && (
                  <div
                    key={hud.callout.id}
                    className="animate-callout flex flex-col items-center mt-0.5"
                  >
                    <span
                      className={`font-display font-extrabold text-xl sm:text-2xl tracking-[0.14em] hud-text-stroke ${calloutAccent}`}
                    >
                      {hud.callout.label}
                    </span>
                    <span className="font-mono-num text-xs font-bold text-white hud-text-stroke">
                      {hud.callout.sublabel}
                    </span>
                  </div>
                )}
              </div>

              {/* TOP-RIGHT: Minimal Driver Quick-Controls */}
              <div
                className={`fixed ${isShortLandscape ? 'top-2.5' : 'top-4 sm:top-5'} flex items-center gap-1.5 pointer-events-auto`}
                style={{ right: 'max(1rem, var(--safe-right))' }}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  data-ui-interactive="true"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onCycleCamera();
                  }}
                  aria-label={`Camera: ${CAMERA_LABELS[hud.cameraMode]}`}
                  title="Switch Camera (C)"
                  className="hud-panel hud-chamfer-sm h-9 px-2.5 text-[11px] font-display font-bold tracking-wider text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
                >
                  <span>{CAMERA_LABELS[hud.cameraMode]}</span>
                  {!showTouchControls && <span className="font-mono-num text-sky-300">[C]</span>}
                </button>

                {!isShortLandscape && (
                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="hud-focus-toggle"
                    data-ui-interactive="true"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onToggleFocusHud();
                    }}
                    aria-label={focusHud ? 'Show full HUD' : 'Enable Focus HUD'}
                    aria-pressed={focusHud}
                    title="Toggle Focus HUD (H)"
                    className={`hud-panel hud-chamfer-sm w-9 h-9 flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                      focusHud
                        ? 'text-sky-300 border-sky-400/55'
                        : 'text-slate-300 hover:text-white hover:border-white/30'
                    }`}
                  >
                    {focusHud ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                )}

                {!isShortLandscape && (
                  <>
                    <button
                      type="button"
                      tabIndex={-1}
                      data-testid="hud-music-quick"
                      data-ui-interactive="true"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onToggleMusic();
                      }}
                      aria-label={hud.musicEnabled ? 'Mute soundtrack' : 'Enable soundtrack'}
                      aria-pressed={hud.musicEnabled && !hud.muted}
                      title={`Toggle Music (N) · ${currentTrack.title}`}
                      className={`hud-panel hud-chamfer-sm w-9 h-9 flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                        hud.musicEnabled && !hud.muted
                          ? 'text-amber-300 hover:border-amber-400/50'
                          : 'text-slate-500 hover:text-slate-200'
                      }`}
                    >
                      <Music className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      tabIndex={-1}
                      data-testid="hud-music-next"
                      data-ui-interactive="true"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onNextMusicTrack();
                      }}
                      aria-label={`Next track, currently ${currentTrack.title}`}
                      title={`Next Track (B) · ${currentTrack.title}`}
                      className="hud-panel hud-chamfer-sm w-9 h-9 flex items-center justify-center text-slate-300 hover:text-amber-300 hover:border-amber-400/50 transition-colors cursor-pointer shrink-0"
                    >
                      <SkipForward className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  tabIndex={-1}
                  data-ui-interactive="true"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onToggleMute();
                  }}
                  aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
                  title="Mute All (M)"
                  className="hud-panel hud-chamfer-sm w-9 h-9 flex items-center justify-center text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer shrink-0"
                >
                  {hud.muted ? (
                    <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-sky-300" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  data-ui-interactive="true"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onPause();
                  }}
                  aria-label="Pause game"
                  title="Pause (P / Esc)"
                  className="hud-panel hud-chamfer-sm w-9 h-9 flex items-center justify-center text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer shrink-0"
                >
                  <Pause className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </>
          )}

          {/* =====================================================================
              BOTTOM-LEFT: Tactical 4-Lane Proximity Radar
              Sits cleanly above touch pedals on mobile so nothing ever collides!
              ===================================================================== */}
          {!(showTouchControls && focusHud) && (
            <div
              className="fixed flex items-end"
              style={{
                left: 'max(0.75rem, var(--safe-left))',
                bottom: showTouchControls
                  ? isShortLandscape
                    ? 'calc(max(0.55rem, var(--safe-bottom)) + 4.35rem)'
                    : 'calc(max(0.75rem, var(--safe-bottom)) + 4.75rem)'
                  : 'max(1.25rem, var(--safe-bottom))',
              }}
            >
              <div
                data-testid="hud-radar"
                className="hud-panel hud-chamfer-sm p-1 sm:p-1.5 flex flex-col items-center gap-0.5 sm:gap-1"
              >
                <div className="flex items-center justify-between w-full px-0.5">
                  <span className="text-[8px] sm:text-[9px] font-display font-bold tracking-[0.18em] text-slate-400 uppercase leading-none">
                    RADAR
                  </span>
                  {hud.trafficMode === 'two_way' && (
                    <span className="text-[8px] sm:text-[9px] font-mono-num font-bold text-amber-300 leading-none">
                      2W
                    </span>
                  )}
                </div>
                <canvas
                  ref={refs.radarCanvasRef}
                  width={radarWidth}
                  height={radarHeight}
                  className="block rounded-[2px]"
                  style={{ width: radarWidth, height: radarHeight }}
                />
              </div>
            </div>
          )}

          {/* =====================================================================
              BOTTOM-RIGHT: High-Visibility Speedometer, Gear, RPM & Thick NOS Bar
              Compact & elevated above thumb pedals on mobile, full size on desktop
              ===================================================================== */}
          <div
            className="fixed flex items-end"
            style={{
              right: 'max(0.75rem, var(--safe-right))',
              bottom: showTouchControls
                ? isShortLandscape
                  ? 'calc(max(0.55rem, var(--safe-bottom)) + 4.35rem)'
                  : 'calc(max(0.75rem, var(--safe-bottom)) + 4.75rem)'
                : 'max(1.25rem, var(--safe-bottom))',
            }}
          >
            <div
              className={`hud-rail-right flex flex-col ${
                isPortraitCompact
                  ? 'pr-2.5 pl-5 py-2 w-[168px] gap-1.5'
                  : isShortLandscape
                    ? 'pr-2.5 pl-6 py-1.5 w-[198px] gap-1.5'
                    : 'pr-3 pl-8 py-2.5 w-[258px] gap-2'
              }`}
            >
              <div className="flex items-end justify-between gap-1.5">
                <div className="flex items-baseline gap-1">
                  <span
                    ref={refs.speedEl}
                    data-testid="hud-speed"
                    className={`font-display font-extrabold ${
                      isPortraitCompact
                        ? 'text-[36px]'
                        : isShortLandscape
                          ? 'text-[40px]'
                          : 'text-[56px]'
                    } leading-[0.88] tabular-nums hud-text-stroke transition-colors ${
                      hud.braking
                        ? 'text-rose-400'
                        : hud.slingshotActive
                          ? 'text-emerald-300'
                          : hud.nitrousActive
                            ? 'text-sky-200'
                            : 'text-white'
                    }`}
                  >
                    {hud.speedKmh}
                  </span>
                  <div className="flex flex-col">
                    {hud.braking && (
                      <span
                        data-testid="hud-brake-badge"
                        className="text-[9px] sm:text-[10px] font-display font-extrabold tracking-[0.14em] text-rose-400 uppercase leading-none mb-0.5 hud-text-stroke"
                      >
                        BRK
                      </span>
                    )}
                    <span className="text-[10px] sm:text-[11px] font-semibold tracking-wider text-slate-400 uppercase leading-none hud-text-stroke">
                      km/h
                    </span>
                  </div>
                </div>

                <div className="flex flex-col items-end leading-none">
                  <span className="text-[8px] sm:text-[9px] font-semibold tracking-[0.14em] text-slate-400 uppercase hud-text-stroke">
                    GEAR
                  </span>
                  <span
                    ref={refs.gearEl}
                    data-testid="hud-gear"
                    className={`font-display font-extrabold ${
                      isPortraitCompact ? 'text-xl' : isShortLandscape ? 'text-2xl' : 'text-3xl'
                    } text-amber-400 tabular-nums hud-text-stroke`}
                  >
                    {hud.gear}
                  </span>
                </div>
              </div>

              {/* 10-segment motorsport RPM shift strip */}
              <div
                ref={refs.rpmLedsRef}
                className={`grid grid-cols-10 gap-0.5 sm:gap-1 ${
                  isPortraitCompact || isShortLandscape ? 'h-1.5' : 'h-2'
                }`}
              >
                {RPM_SEGMENTS.map((idx) => {
                  const lit = idx < Math.round(hud.rpm * 10);
                  return (
                    <div
                      key={idx}
                      data-rpm-seg={idx}
                      className="h-full transition-colors duration-75"
                      style={{
                        backgroundColor: lit
                          ? idx >= 8
                            ? '#e11d38'
                            : idx >= 6
                              ? '#f59e0b'
                              : '#38bdf8'
                          : 'rgba(255,255,255,0.1)',
                      }}
                    />
                  );
                })}
              </div>

              {/* High-visibility Nitrous Gauge */}
              <div className="flex flex-col gap-0.5 sm:gap-1">
                <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-display font-bold tracking-[0.14em] uppercase hud-text-stroke">
                  <span className={hud.nitrousActive ? 'text-sky-300' : 'text-slate-300'}>
                    {hud.nitrousActive ? 'NOS ACTIVE' : 'NITROUS'}
                  </span>
                  <span ref={refs.nitrousPctEl} className="font-mono-num text-white">
                    {hud.nitrous}%
                  </span>
                </div>
                <div className="w-full h-2 sm:h-2.5 bg-black/75 border border-white/15 overflow-hidden">
                  <div
                    ref={refs.nitrousBarEl}
                    data-testid="hud-nitrous-bar"
                    className="h-full origin-left will-change-transform"
                    style={{
                      transform: `scaleX(${hud.nitrous / 100})`,
                      background: hud.nitrousActive
                        ? 'linear-gradient(90deg, #38bdf8 0%, #ffffff 100%)'
                        : 'linear-gradient(90deg, #0284c7 0%, #38bdf8 100%)',
                    }}
                  />
                </div>
              </div>

              {/* Contextual Slipstream Bar */}
              <div
                className={`flex flex-col gap-0.5 transition-opacity duration-150 ${
                  showSlipstreamBar ? 'opacity-100' : 'opacity-0 pointer-events-none h-0 overflow-hidden'
                }`}
              >
                <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-display font-bold tracking-[0.14em] uppercase hud-text-stroke">
                  <span className={hud.slingshotActive ? 'text-emerald-300' : 'text-cyan-300'}>
                    {hud.slingshotActive ? 'SLINGSHOT' : 'SLIPSTREAM'}
                  </span>
                  <span className="font-mono-num text-emerald-300">
                    {hud.slingshotActive ? 'SURGE' : hud.slipstream >= 0.45 ? 'PULL!' : 'DRAFT'}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-black/75 overflow-hidden">
                  <div
                    ref={refs.slipstreamBarEl}
                    data-testid="hud-slipstream-bar"
                    className="h-full origin-left will-change-transform"
                    style={{
                      transform: `scaleX(${hud.slingshotActive ? 1 : hud.slipstream})`,
                      background: hud.slingshotActive
                        ? 'linear-gradient(90deg, #10b981 0%, #a7f3d0 100%)'
                        : 'linear-gradient(90deg, #06b6d4 0%, #34d399 100%)',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* =====================================================================
              MOBILE THUMB-ZONE PEDAL DOCK (Strictly mobile/touch — never on desktop!)
              Supports both Thumb Drag ([BRK] ... [NOS]) and Steer Pedals ([◄][►] ... [BRK][NOS])
              ===================================================================== */}
          {showTouchControls && (
            <div
              data-testid="mobile-touch-dock"
              className="fixed bottom-0 inset-x-0 flex items-end justify-between gap-2 pointer-events-none"
              style={{
                paddingBottom: isShortLandscape
                  ? 'max(0.5rem, var(--safe-bottom))'
                  : 'max(0.75rem, var(--safe-bottom))',
                paddingLeft: 'max(0.75rem, var(--safe-left))',
                paddingRight: 'max(0.75rem, var(--safe-right))',
              }}
            >
              {hud.touchControlMode === 'buttons' ? (
                <>
                  {/* Left thumb: Steer Left & Steer Right Pedals */}
                  <div className="flex items-center gap-2">
                    {onTouchSteerLeft && (
                      <TouchPedalButton
                        testId="touch-steer-left"
                        ariaLabel="Steer Left"
                        onHeldChange={onTouchSteerLeft}
                        className={`hud-panel hud-chamfer-sm ${
                          isShortLandscape ? 'w-16 h-14' : 'w-[72px] h-[60px]'
                        } flex items-center justify-center border-white/25 bg-slate-950/75 text-white`}
                        activeClassName="border-sky-400 bg-sky-500/35 text-sky-200"
                      >
                        <ChevronLeft className="w-7 h-7" aria-hidden="true" />
                      </TouchPedalButton>
                    )}
                    {onTouchSteerRight && (
                      <TouchPedalButton
                        testId="touch-steer-right"
                        ariaLabel="Steer Right"
                        onHeldChange={onTouchSteerRight}
                        className={`hud-panel hud-chamfer-sm ${
                          isShortLandscape ? 'w-16 h-14' : 'w-[72px] h-[60px]'
                        } flex items-center justify-center border-white/25 bg-slate-950/75 text-white`}
                        activeClassName="border-sky-400 bg-sky-500/35 text-sky-200"
                      >
                        <ChevronRight className="w-7 h-7" aria-hidden="true" />
                      </TouchPedalButton>
                    )}
                  </div>

                  {/* Right thumb: Brake & Nitrous Pedals */}
                  <div className="flex items-center gap-2">
                    {onTouchBrake && (
                      <TouchPedalButton
                        testId="touch-brake"
                        ariaLabel="Brake"
                        onHeldChange={onTouchBrake}
                        className={`hud-panel hud-chamfer-sm ${
                          isShortLandscape ? 'w-15 h-14' : 'w-[62px] h-[60px]'
                        } flex flex-col items-center justify-center gap-0.5 border-rose-500/60 bg-rose-950/75 text-rose-200 font-display font-extrabold text-[11px] tracking-widest uppercase`}
                        activeClassName="bg-rose-600/90 border-rose-300 text-white"
                      >
                        <Octagon className="w-4 h-4" aria-hidden="true" />
                        <span>BRK</span>
                      </TouchPedalButton>
                    )}
                    {onTouchNitrous && (
                      <TouchPedalButton
                        testId="touch-nitrous"
                        ariaLabel="Nitrous Boost"
                        onHeldChange={onTouchNitrous}
                        className={`hud-panel hud-chamfer-sm ${
                          isShortLandscape ? 'w-18 h-14' : 'w-[74px] h-[60px]'
                        } flex flex-col items-center justify-center gap-0.5 border-sky-400/70 bg-sky-950/80 text-sky-200 font-display font-extrabold text-[11px] tracking-widest uppercase ${
                          hud.nitrous < 8 ? 'opacity-50' : ''
                        }`}
                        activeClassName="bg-sky-500/90 border-white text-slate-950"
                      >
                        <Flame className="w-4 h-4" aria-hidden="true" />
                        <span>NOS</span>
                      </TouchPedalButton>
                    )}
                  </div>
                </>
              ) : (
                <>
                  {/* Thumb Drag Mode: Left BRK pedal + brief center swipe cue + Right NOS pedal */}
                  {onTouchBrake && (
                    <TouchPedalButton
                      testId="touch-brake"
                      ariaLabel="Brake"
                      onHeldChange={onTouchBrake}
                      className={`hud-panel hud-chamfer-sm ${
                        isShortLandscape ? 'w-20 h-14' : 'w-[78px] h-[60px]'
                      } flex flex-col items-center justify-center gap-0.5 border-rose-500/60 bg-rose-950/75 text-rose-200 font-display font-extrabold text-xs tracking-widest uppercase`}
                      activeClassName="bg-rose-600/90 border-rose-300 text-white"
                    >
                      <Octagon className="w-4 h-4" aria-hidden="true" />
                      <span>BRK</span>
                    </TouchPedalButton>
                  )}

                  {showMobileDragHint && (
                    <div className="flex-1 flex justify-center pb-2 pointer-events-none">
                      <span className="px-2.5 py-1 bg-black/55 border border-white/15 text-[10px] font-display font-bold tracking-[0.16em] text-slate-200 uppercase hud-text-stroke whitespace-nowrap">
                        Slide Road to Steer
                      </span>
                    </div>
                  )}

                  {onTouchNitrous && (
                    <TouchPedalButton
                      testId="touch-nitrous"
                      ariaLabel="Nitrous Boost"
                      onHeldChange={onTouchNitrous}
                      className={`hud-panel hud-chamfer-sm ${
                        isShortLandscape ? 'w-22 h-14' : 'w-[84px] h-[60px]'
                      } flex flex-col items-center justify-center gap-0.5 border-sky-400/70 bg-sky-950/80 text-sky-200 font-display font-extrabold text-xs tracking-widest uppercase ${
                        hud.nitrous < 8 ? 'opacity-50' : ''
                      }`}
                      activeClassName="bg-sky-500/90 border-white text-slate-950"
                    >
                      <Flame className="w-4 h-4" aria-hidden="true" />
                      <span>NOS</span>
                    </TouchPedalButton>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}

      {/* DRAMATIC FREEZE-FRAME RIVAL CHALLENGE DOSSIER (scrollable on mobile portrait & landscape!) */}
      {isRivalIntro && hud.rival && (
        <div
          data-testid="rival-dossier-overlay"
          className="fixed inset-0 z-30 flex items-end sm:items-center justify-center sm:justify-start pointer-events-auto overflow-y-auto touch-scroll-y"
          style={{
            paddingTop: 'max(1rem, var(--safe-top))',
            paddingBottom: 'max(1rem, var(--safe-bottom))',
            paddingLeft: 'max(1rem, var(--safe-left))',
            paddingRight: 'max(1rem, var(--safe-right))',
            background: isPortraitCompact
              ? 'linear-gradient(0deg, rgba(4, 7, 14, 0.94) 0%, rgba(4, 7, 14, 0.72) 52%, rgba(4, 7, 14, 0.08) 100%)'
              : 'linear-gradient(90deg, rgba(4, 7, 14, 0.88) 0%, rgba(4, 7, 14, 0.62) 44%, rgba(4, 7, 14, 0.08) 76%, rgba(4, 7, 14, 0.0) 100%)',
          }}
        >
          <div
            className="hud-panel hud-chamfer w-full max-w-[480px] max-h-[88dvh] overflow-y-auto touch-scroll-y p-5 sm:p-7 flex flex-col gap-4 sm:gap-5"
            style={{ borderTopColor: rivalAccent, borderTopWidth: '3px' }}
          >
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-3 text-[11px] font-display font-bold tracking-[0.2em] uppercase">
                <span style={{ color: rivalAccent }}>Street Rival</span>
                <span className="text-slate-400 font-mono-num">1v1 Outrun</span>
              </div>
              <h2
                data-testid="rival-driver-name"
                className="font-display font-extrabold text-2xl sm:text-3xl tracking-wide text-white leading-tight m-0"
              >
                {hud.rival.profile.driverName}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span style={{ color: rivalAccent }} className="font-bold">
                  {hud.rival.profile.crewTag}
                </span>
                <span className="text-slate-600">·</span>
                <span>{hud.rival.profile.carTitle}</span>
              </div>
            </div>

            <div className="border-t border-white/10 pt-3 flex flex-col gap-2.5 text-sm leading-relaxed">
              <div className="font-display font-bold text-sm tracking-wider uppercase text-white">
                {hud.rival.profile.raceTitle}
              </div>
              <p className="text-slate-200 m-0">{hud.rival.profile.whatItsAbout}</p>
              <p className="text-slate-400 text-xs m-0">{hud.rival.profile.whyItStarted}</p>
            </div>

            <div className="border-t border-white/10 pt-3 flex items-center justify-between gap-4 text-xs font-mono-num">
              <div className="flex items-center gap-3">
                <span className="text-amber-300 font-bold">
                  +{hud.rival.profile.coinReward} COINS
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-sky-300 font-bold">
                  +{hud.rival.profile.scoreReward.toLocaleString()} PTS
                </span>
              </div>
              <span className="text-[11px] font-display font-semibold text-slate-400 uppercase">
                Lead +150m
              </span>
            </div>

            <button
              type="button"
              data-testid="rival-accept-btn"
              data-ui-interactive="true"
              disabled={!hud.rival.canDismissIntro}
              onClick={() => onAcceptRival?.()}
              className={`hud-chamfer-sm w-full min-h-[48px] py-3.5 px-5 font-display font-extrabold text-sm tracking-[0.16em] uppercase transition-all ${
                hud.rival.canDismissIntro
                  ? 'text-slate-950 hover:brightness-110 cursor-pointer'
                  : 'bg-white/15 text-slate-400 cursor-wait'
              }`}
              style={
                hud.rival.canDismissIntro
                  ? {
                      background: `linear-gradient(90deg, #f8fafc 0%, ${rivalAccent} 100%)`,
                    }
                  : undefined
              }
            >
              {hud.rival.canDismissIntro
                ? showTouchControls
                  ? 'Accept & Floor It'
                  : 'Accept & Floor It [Space]'
                : 'Engaging Launch Control...'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
