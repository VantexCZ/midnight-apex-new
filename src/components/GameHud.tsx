import React from 'react';
import {
  Camera,
  Coins,
  Eye,
  EyeOff,
  Flag,
  Music,
  Pause,
  Shield,
  Target,
  Volume2,
  VolumeX,
} from 'lucide-react';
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
  onToggleFocusHud: () => void;
  onToggleMute: () => void;
  onToggleMusic: () => void;
  onCycleCamera: () => void;
  onPause: () => void;
  onAcceptRival?: () => void;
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

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  refs,
  focusHud,
  onToggleFocusHud,
  onToggleMute,
  onToggleMusic,
  onCycleCamera,
  onPause,
  onAcceptRival,
  onTouchBrake,
  onTouchNitrous,
}) => {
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

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none">
      {/* Peripheral Oncoming / Close-Proximity Threat Edge Glow (60Hz direct opacity) */}
      <div
        ref={refs.threatLeftEl}
        data-testid="hud-threat-edge"
        className="fixed inset-y-0 left-0 w-24 pointer-events-none transition-opacity duration-75"
        style={{
          opacity: 0,
          background:
            'linear-gradient(90deg, rgba(245, 158, 11, 0.42) 0%, rgba(244, 63, 94, 0.14) 45%, transparent 100%)',
        }}
      />
      <div
        ref={refs.threatRightEl}
        className="fixed inset-y-0 right-0 w-24 pointer-events-none transition-opacity duration-75"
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
        <div className="fixed inset-x-0 top-1/3 flex justify-center pointer-events-none z-20">
          <div className="animate-callout flex items-center gap-3 px-7 py-2.5 hud-panel hud-chamfer border-amber-400/60">
            <Flag className="w-6 h-6 text-amber-300 shrink-0" aria-hidden="true" />
            <span className="font-display font-extrabold text-2xl sm:text-3xl tracking-[0.18em] text-amber-300 hud-text-stroke">
              CHECKPOINT +500
            </span>
          </div>
        </div>
      )}

      {/* Zone Transition Banner (quiet floating headline) */}
      {hud.zoneBanner && !hud.checkpointFlash && (
        <div className="fixed inset-x-0 top-24 sm:top-28 flex justify-center pointer-events-none z-18">
          <div className="animate-callout flex flex-col items-center gap-0.5 px-5 py-1.5 hud-panel hud-chamfer-sm border-sky-400/45">
            <div className="flex items-center gap-2 text-xs">
              {hud.routeShield && (
                <span className="font-display font-extrabold text-sky-300 tracking-wider">
                  {hud.routeShield}
                </span>
              )}
              <span className="font-display font-bold tracking-[0.16em] text-white uppercase">
                {hud.zoneBanner}
              </span>
            </div>
            {hud.zoneDescription && (
              <span className="text-[10px] tracking-[0.12em] text-slate-300">
                {hud.zoneDescription}
              </span>
            )}
          </div>
        </div>
      )}

      {/* DRIVING COCKPIT HUD (hidden during rival_intro freeze-frame) */}
      {!isRivalIntro && (
        <>
          {/* TOP-LEFT: Frameless Glanceable Run Strip & Active Contract (hidden in Focus HUD except Aegis) */}
          <div className="fixed top-4 sm:top-5 left-4 sm:left-6 flex flex-col gap-2 max-w-[240px] sm:max-w-[270px]">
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
                {/* Unified 1-line Route / Coins / Distance glance strip (zero stacked boxes!) */}
                <div className="hud-rail pl-2.5 pr-5 py-1.5 flex flex-col gap-1">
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

                {/* Active Mid-Run Highway Contract (compact, zero box clutter) */}
                {hud.activeMission && (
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
                )}
              </>
            )}

            {/* Actionable Dynamic Shield Status (Titan Vulcan only — kept visible even in Focus HUD) */}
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
          <div className="fixed top-3.5 sm:top-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 w-[260px] sm:w-[320px]">
            <div className="w-full px-3 py-1 flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <span
                  ref={refs.scoreEl}
                  data-testid="hud-score"
                  className="font-display font-extrabold text-3xl sm:text-[36px] leading-none text-white tabular-nums hud-text-stroke"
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
                className={`font-display font-extrabold text-2xl sm:text-[30px] leading-none tabular-nums hud-text-stroke ${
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

            {/* Razor-crisp Combo Decay Bar */}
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

            {/* SINGLE PRIORITY STATUS SLOT (never stacks multiple distracting banners over the road!) */}
            {hud.gameState === 'playing' && hud.rival ? (
              <div
                data-testid="hud-rival-meter"
                className="hud-panel hud-chamfer-sm w-full px-3 py-1.5 mt-1 flex flex-col gap-1"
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
              <div className="flex items-center justify-center gap-3 min-h-[18px]">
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

            {/* Crisp Near-Miss / Contract / Rival Callout Flash */}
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

          {/* TOP-RIGHT: Minimal Driver Quick-Controls (Camera, Focus HUD, Music, Audio, Pause) */}
          <div className="fixed top-4 sm:top-5 right-4 sm:right-6 flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleCamera();
              }}
              aria-label={`Camera: ${CAMERA_LABELS[hud.cameraMode]}`}
              title="Switch Camera (C)"
              className="hud-panel hud-chamfer-sm h-9 px-2.5 text-[11px] font-display font-bold tracking-wider text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <span className="hidden sm:inline">{CAMERA_LABELS[hud.cameraMode]}</span>
              <span className="font-mono-num text-sky-300">[C]</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-focus-toggle"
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

            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-music-quick"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMusic();
              }}
              aria-label={hud.musicEnabled ? 'Mute soundtrack' : 'Enable soundtrack'}
              aria-pressed={hud.musicEnabled && !hud.muted}
              title="Toggle Music (N)"
              className={`hud-panel hud-chamfer-sm w-9 h-9 hidden sm:flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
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

          {/* BOTTOM-LEFT: Tactical 4-Lane Proximity Radar + Touch-Only Brake */}
          <div className="fixed bottom-4 sm:bottom-5 left-4 sm:left-6 flex items-end gap-2.5">
            <div
              data-testid="hud-radar"
              className="hud-panel hud-chamfer-sm p-1.5 flex flex-col items-center gap-1"
            >
              <div className="flex items-center justify-between w-full px-0.5">
                <span className="text-[9px] font-display font-bold tracking-[0.2em] text-slate-400 uppercase leading-none">
                  RADAR
                </span>
                {hud.trafficMode === 'two_way' && (
                  <span className="text-[9px] font-mono-num font-bold text-amber-300 leading-none">
                    2-WAY
                  </span>
                )}
              </div>
              <canvas
                ref={refs.radarCanvasRef}
                width={92}
                height={120}
                className="block rounded-[2px]"
                style={{ width: 92, height: 120 }}
              />
            </div>

            {onTouchBrake && (
              <button
                type="button"
                data-ui-interactive="true"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onTouchBrake(true);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  onTouchBrake(false);
                }}
                onPointerCancel={() => onTouchBrake(false)}
                onPointerLeave={() => onTouchBrake(false)}
                className="hidden [@media(pointer:coarse)]:flex pointer-events-auto hud-panel hud-chamfer-sm w-16 h-16 items-center justify-center border-rose-500/60 bg-rose-950/70 active:bg-rose-600/85 text-rose-200 font-display font-extrabold text-xs tracking-widest uppercase select-none touch-none"
              >
                BRK
              </button>
            )}
          </div>

          {/* BOTTOM-RIGHT: High-Visibility Peripheral Speedometer, Gear, RPM & Thick NOS Bar */}
          <div className="fixed bottom-4 sm:bottom-5 right-4 sm:right-6 flex items-end gap-2.5">
            {onTouchNitrous && (
              <button
                type="button"
                data-ui-interactive="true"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onTouchNitrous(true);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  onTouchNitrous(false);
                }}
                onPointerCancel={() => onTouchNitrous(false)}
                onPointerLeave={() => onTouchNitrous(false)}
                className="hidden [@media(pointer:coarse)]:flex pointer-events-auto hud-panel hud-chamfer-sm w-16 h-16 items-center justify-center border-sky-400/60 bg-sky-950/70 active:bg-sky-500/85 text-sky-200 font-display font-extrabold text-xs tracking-widest uppercase select-none touch-none"
              >
                NOS
              </button>
            )}

            <div className="hud-rail-right pr-3 pl-8 py-2.5 w-[228px] sm:w-[258px] flex flex-col gap-2">
              {/* Speed + Gear (glanceable in 150ms!) */}
              <div className="flex items-end justify-between gap-2">
                <div className="flex items-baseline gap-1.5">
                  <span
                    ref={refs.speedEl}
                    data-testid="hud-speed"
                    className={`font-display font-extrabold text-[48px] sm:text-[56px] leading-[0.88] tabular-nums hud-text-stroke transition-colors ${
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
                        className="text-[10px] font-display font-extrabold tracking-[0.16em] text-rose-400 uppercase leading-none mb-0.5 hud-text-stroke"
                      >
                        BRK
                      </span>
                    )}
                    <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase leading-none hud-text-stroke">
                      km/h
                    </span>
                  </div>
                </div>

                <div className="flex flex-col items-end leading-none">
                  <span className="text-[9px] font-semibold tracking-[0.16em] text-slate-400 uppercase hud-text-stroke">
                    GEAR
                  </span>
                  <span
                    ref={refs.gearEl}
                    data-testid="hud-gear"
                    className="font-display font-extrabold text-2xl sm:text-3xl text-amber-400 tabular-nums hud-text-stroke"
                  >
                    {hud.gear}
                  </span>
                </div>
              </div>

              {/* 10-segment motorsport RPM shift strip */}
              <div ref={refs.rpmLedsRef} className="grid grid-cols-10 gap-1 h-2">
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

              {/* High-visibility Nitrous Gauge (readable purely with peripheral vision) */}
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10px] font-display font-bold tracking-[0.16em] uppercase hud-text-stroke">
                  <span className={hud.nitrousActive ? 'text-sky-300' : 'text-slate-300'}>
                    {hud.nitrousActive ? 'NOS ACTIVE' : 'NITROUS'}
                  </span>
                  <span ref={refs.nitrousPctEl} className="font-mono-num text-white">
                    {hud.nitrous}%
                  </span>
                </div>
                <div className="w-full h-2.5 bg-black/75 border border-white/15 overflow-hidden">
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

              {/* Contextual Slipstream Bar — only pops into view when actually drafting/slingshotting! */}
              <div
                className={`flex flex-col gap-1 transition-opacity duration-150 ${
                  showSlipstreamBar ? 'opacity-100' : 'opacity-0 pointer-events-none h-0 overflow-hidden'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-display font-bold tracking-[0.16em] uppercase hud-text-stroke">
                  <span className={hud.slingshotActive ? 'text-emerald-300' : 'text-cyan-300'}>
                    {hud.slingshotActive ? 'SLINGSHOT' : 'SLIPSTREAM'}
                  </span>
                  <span className="font-mono-num text-emerald-300">
                    {hud.slingshotActive ? 'SURGE' : hud.slipstream >= 0.45 ? 'PULL OUT!' : 'DRAFT'}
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
        </>
      )}

      {/* DRAMATIC FREEZE-FRAME RIVAL CHALLENGE DOSSIER (aligned left so 3D Rival Supercar shines on right) */}
      {isRivalIntro && hud.rival && (
        <div
          data-testid="rival-dossier-overlay"
          className="fixed inset-0 z-30 flex items-center justify-start p-5 sm:p-10 pointer-events-auto"
          style={{
            background:
              'linear-gradient(90deg, rgba(4, 7, 14, 0.88) 0%, rgba(4, 7, 14, 0.62) 44%, rgba(4, 7, 14, 0.08) 76%, rgba(4, 7, 14, 0.0) 100%)',
          }}
        >
          <div
            className="hud-panel hud-chamfer w-full max-w-[480px] p-6 sm:p-7 flex flex-col gap-5"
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

            <div className="border-t border-white/10 pt-3 flex flex-col gap-3 text-sm leading-relaxed">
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
              className={`hud-chamfer-sm w-full py-3.5 px-5 font-display font-extrabold text-sm tracking-[0.16em] uppercase transition-all ${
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
              {hud.rival.canDismissIntro ? 'Accept & Floor It [Space]' : 'Engaging Launch Control...'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
