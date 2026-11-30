import React from 'react';
import {
  Camera,
  Coins,
  Flag,
  Flame,
  Magnet,
  MapPin,
  Settings,
  Shield,
  Target,
  Wind,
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
}

interface GameHudProps {
  hud: HudSnapshot;
  refs: HudDomRefs;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onOpenSettings?: () => void;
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
  onToggleMute,
  onCycleCamera,
  onOpenSettings,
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

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none p-4 sm:p-6">
      {/* Subtle peripheral adrenaline vignette during APEX OVERDRIVE */}
      {hud.apexOverdrive && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-300"
          style={{
            boxShadow: 'inset 0 0 110px rgba(225, 29, 56, 0.28)',
          }}
        />
      )}

      {/* Speed Lines overlay at extreme speed (>280 km/h) */}
      {hud.speedKmh > 280 && (
        <div
          className="fixed inset-0 pointer-events-none speed-lines-overlay"
          style={{
            opacity: Math.min(1, (hud.speedKmh - 280) / 80) * 0.55,
            background: `conic-gradient(
              from 0deg at 50% 50%,
              transparent 0deg,
              rgba(255,255,255,0.08) 1.5deg,
              transparent 3deg,
              transparent 9deg,
              rgba(0,220,255,0.07) 10.5deg,
              transparent 12deg,
              transparent 18deg,
              rgba(255,255,255,0.06) 19.5deg,
              transparent 21deg,
              transparent 27deg,
              rgba(0,220,255,0.08) 28.5deg,
              transparent 30deg,
              transparent 36deg,
              rgba(255,255,255,0.07) 37.5deg,
              transparent 39deg,
              transparent 45deg,
              rgba(0,220,255,0.06) 46.5deg,
              transparent 48deg,
              transparent 54deg,
              rgba(255,255,255,0.08) 55.5deg,
              transparent 57deg,
              transparent 63deg,
              rgba(0,220,255,0.07) 64.5deg,
              transparent 66deg,
              transparent 72deg,
              rgba(255,255,255,0.06) 73.5deg,
              transparent 75deg,
              transparent 81deg,
              rgba(0,220,255,0.08) 82.5deg,
              transparent 84deg,
              transparent 90deg,
              rgba(255,255,255,0.07) 91.5deg,
              transparent 93deg,
              transparent 99deg,
              rgba(0,220,255,0.06) 100.5deg,
              transparent 102deg,
              transparent 108deg,
              rgba(255,255,255,0.08) 109.5deg,
              transparent 111deg,
              transparent 117deg,
              rgba(0,220,255,0.07) 118.5deg,
              transparent 120deg,
              transparent 126deg,
              rgba(255,255,255,0.06) 127.5deg,
              transparent 129deg,
              transparent 135deg,
              rgba(0,220,255,0.08) 136.5deg,
              transparent 138deg,
              transparent 144deg,
              rgba(255,255,255,0.07) 145.5deg,
              transparent 147deg,
              transparent 153deg,
              rgba(0,220,255,0.06) 154.5deg,
              transparent 156deg,
              transparent 162deg,
              rgba(255,255,255,0.08) 163.5deg,
              transparent 165deg,
              transparent 171deg,
              rgba(0,220,255,0.07) 172.5deg,
              transparent 174deg,
              transparent 180deg,
              rgba(255,255,255,0.06) 181.5deg,
              transparent 183deg,
              transparent 189deg,
              rgba(0,220,255,0.08) 190.5deg,
              transparent 192deg,
              transparent 198deg,
              rgba(255,255,255,0.07) 199.5deg,
              transparent 201deg,
              transparent 207deg,
              rgba(0,220,255,0.06) 208.5deg,
              transparent 210deg,
              transparent 216deg,
              rgba(255,255,255,0.08) 217.5deg,
              transparent 219deg,
              transparent 225deg,
              rgba(0,220,255,0.07) 226.5deg,
              transparent 228deg,
              transparent 234deg,
              rgba(255,255,255,0.06) 235.5deg,
              transparent 237deg,
              transparent 243deg,
              rgba(0,220,255,0.08) 244.5deg,
              transparent 246deg,
              transparent 252deg,
              rgba(255,255,255,0.07) 253.5deg,
              transparent 255deg,
              transparent 261deg,
              rgba(0,220,255,0.06) 262.5deg,
              transparent 264deg,
              transparent 270deg,
              rgba(255,255,255,0.08) 271.5deg,
              transparent 273deg,
              transparent 279deg,
              rgba(0,220,255,0.07) 280.5deg,
              transparent 282deg,
              transparent 288deg,
              rgba(255,255,255,0.06) 289.5deg,
              transparent 291deg,
              transparent 297deg,
              rgba(0,220,255,0.08) 298.5deg,
              transparent 300deg,
              transparent 306deg,
              rgba(255,255,255,0.07) 307.5deg,
              transparent 309deg,
              transparent 315deg,
              rgba(0,220,255,0.06) 316.5deg,
              transparent 318deg,
              transparent 324deg,
              rgba(255,255,255,0.08) 325.5deg,
              transparent 327deg,
              transparent 333deg,
              rgba(0,220,255,0.07) 334.5deg,
              transparent 336deg,
              transparent 342deg,
              rgba(255,255,255,0.06) 343.5deg,
              transparent 345deg,
              transparent 351deg,
              rgba(0,220,255,0.08) 352.5deg,
              transparent 354deg,
              transparent 360deg
            )`,
            maskImage: 'radial-gradient(ellipse 55% 55% at 50% 50%, transparent 18%, black 60%, transparent 100%)',
            WebkitMaskImage: 'radial-gradient(ellipse 55% 55% at 50% 50%, transparent 18%, black 60%, transparent 100%)',
            animation: 'speedLinesRotate 0.35s linear infinite',
          }}
        />
      )}

      {/* Checkpoint Flash Banner */}
      {hud.checkpointFlash && (
        <div
          className="fixed inset-x-0 top-1/3 flex justify-center pointer-events-none"
          style={{ zIndex: 20 }}
        >
          <div
            className="animate-callout flex flex-col items-center px-8 py-3 rounded"
            style={{
              background: 'linear-gradient(135deg, rgba(0,0,0,0.75) 0%, rgba(20,15,0,0.85) 100%)',
              border: '1px solid rgba(234,179,8,0.6)',
              boxShadow: '0 0 32px rgba(234,179,8,0.35), 0 0 8px rgba(234,179,8,0.25)',
            }}
          >
            <span
              className="font-display font-extrabold text-3xl sm:text-4xl tracking-[0.18em] hud-text-stroke inline-flex items-center gap-3"
              style={{ color: '#facc15', textShadow: '0 0 18px rgba(250,204,21,0.8)' }}
            >
              <Flag className="w-7 h-7 sm:w-8 sm:h-8 text-amber-300 shrink-0" aria-hidden="true" />
              <span>CHECKPOINT +500</span>
            </span>
          </div>
        </div>
      )}

      {/* Zone Transition Banner */}
      {hud.zoneBanner && !hud.checkpointFlash && (
        <div
          className="fixed inset-x-0 top-28 sm:top-32 flex justify-center pointer-events-none"
          style={{ zIndex: 18 }}
        >
          <div className="animate-callout hud-panel hud-chamfer-sm px-5 py-2 border border-cyan-400/50 bg-black/80 flex flex-col items-center gap-0.5">
            <div className="flex items-center gap-2">
              {hud.routeShield && (
                <span className="px-1.5 py-0.5 bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-display font-extrabold text-[10px] tracking-wider">
                  {hud.routeShield}
                </span>
              )}
              <span className="text-[10px] font-bold tracking-[0.24em] text-cyan-400 uppercase">
                ENTERING
              </span>
              <span className="font-display font-bold text-sm tracking-[0.16em] text-white uppercase">
                {hud.zoneBanner}
              </span>
            </div>
            {hud.zoneDescription && (
              <span className="text-[10px] tracking-[0.14em] text-slate-300 uppercase">
                {hud.zoneDescription}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Driving HUD clusters hidden cleanly during dramatic rival_intro freeze-frame */}
      {!isRivalIntro && (
        <>
      {/* TOP-LEFT: Status, Run Coins & Perks */}
      <div className="fixed top-4 sm:top-5 left-4 sm:left-6 flex flex-col gap-2">
        {hud.showFps && (
          <div
            data-testid="hud-fps"
            className="hud-panel hud-chamfer-sm px-3 py-1.5 flex items-center gap-2 text-xs font-mono-num text-slate-200 tabular-nums"
          >
            <span ref={refs.fpsEl}>60 FPS · 16.6 ms</span>
          </div>
        )}

        {hud.zoneName && (
          <div
            data-testid="hud-zone"
            className="hud-panel hud-chamfer-sm px-3 py-1.5 flex items-center gap-2 border-cyan-500/30 bg-black/65 shadow-[0_4px_16px_rgba(6,182,212,0.15)]"
          >
            {hud.routeShield ? (
              <span className="px-1.5 py-0.5 bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-display font-extrabold text-[11px] tracking-wider shrink-0">
                {hud.routeShield}
              </span>
            ) : (
              <MapPin className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />
            )}
            <div className="flex flex-col leading-tight">
              <span className="text-[9px] font-bold tracking-[0.18em] text-cyan-400 uppercase">
                {hud.districtTag ?? 'ZONE'}
                {hud.routeCode ? ` · ${hud.routeCode}` : ''}
              </span>
              <span className="font-display font-bold text-xs text-slate-100 tracking-wider">
                {hud.zoneName}
              </span>
            </div>
          </div>
        )}

        <div className="hud-panel hud-chamfer-sm px-3 py-1.5 flex items-center gap-2 border-amber-500/30 bg-black/60 shadow-[0_4px_16px_rgba(245,158,11,0.15)]">
          <Coins className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          <span className="text-[10px] font-semibold tracking-wider text-amber-300 uppercase">COINS</span>
          <span
            ref={refs.coinsEl}
            data-testid="hud-coins"
            className="font-display font-bold text-base text-amber-400 tabular-nums ml-1"
          >
            {hud.runCoins ?? 0}
          </span>
        </div>

        {/* Active Mid-Run Highway Contract Card */}
        {hud.activeMission && (
          <div
            data-testid="hud-mission"
            className={`hud-panel hud-chamfer-sm w-[210px] sm:w-[232px] px-3 py-2 flex flex-col gap-1 border bg-black/72 transition-colors ${
              hud.activeMission.progress >= hud.activeMission.target
                ? 'border-emerald-400/70 shadow-[0_0_18px_rgba(16,185,129,0.28)]'
                : 'border-sky-400/35'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[9px] font-display font-bold tracking-[0.18em] uppercase">
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <Target className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>CONTRACT</span>
              </span>
              <span className="font-mono-num text-amber-300">
                +{hud.activeMission.coinReward} COINS
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-semibold text-white leading-tight truncate">
                {hud.activeMission.title}
              </span>
              <span className="font-mono-num text-[10px] font-bold text-sky-200 tabular-nums shrink-0">
                {Math.min(hud.activeMission.target, Math.floor(hud.activeMission.progress))}/
                {hud.activeMission.target}
                {hud.activeMission.unit}
              </span>
            </div>
            <div className="w-full h-1 bg-white/10 overflow-hidden">
              <div
                className="h-full transition-[width] duration-150"
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(100, (hud.activeMission.progress / Math.max(1, hud.activeMission.target)) * 100),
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

        {hud.selectedCar === 'titan_vulcan' && (
          <div
            data-testid="hud-aegis-badge"
            className={`hud-panel hud-chamfer-sm px-2.5 py-1 flex items-center gap-1.5 transition-colors ${
              hud.shieldActive
                ? 'border-emerald-500/50 bg-emerald-950/50 shadow-[0_4px_12px_rgba(16,185,129,0.22)]'
                : 'border-amber-500/30 bg-black/60 opacity-85'
            }`}
          >
            <Shield
              className={`w-3.5 h-3.5 shrink-0 ${
                hud.shieldActive ? 'text-emerald-300' : 'text-amber-300/80'
              }`}
              aria-hidden="true"
            />
            <span
              className={`text-[10px] font-display font-bold tracking-wider uppercase font-mono-num ${
                hud.shieldActive ? 'text-emerald-300' : 'text-amber-300/90'
              }`}
            >
              {hud.shieldActive
                ? 'AEGIS READY'
                : hud.shieldRechargeRemainingKm != null
                  ? `AEGIS · ${hud.shieldRechargeRemainingKm.toFixed(1)} KM`
                  : 'AEGIS · 2.0 KM'}
            </span>
          </div>
        )}

        {hud.selectedCar === 'phantom_hyperion' && (
          <div className="hud-panel hud-chamfer-sm px-2.5 py-1 flex items-center gap-1.5 border-cyan-500/40 bg-cyan-950/40 shadow-[0_4px_12px_rgba(6,182,212,0.2)]">
            <Magnet className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />
            <span className="text-[10px] font-display font-bold tracking-wider text-cyan-300 uppercase">
              MAGNET COILS
            </span>
          </div>
        )}

        {hud.selectedCar === 'spectre_v12' && (
          <div className="hud-panel hud-chamfer-sm px-2.5 py-1 flex items-center gap-1.5 border-emerald-500/40 bg-emerald-950/40 shadow-[0_4px_12px_rgba(16,185,129,0.2)]">
            <Wind className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
            <span className="text-[10px] font-display font-bold tracking-wider text-emerald-300 uppercase">
              SLIPSTREAM 2X
            </span>
          </div>
        )}

        {hud.selectedCar === 'valkyrie_xr' && (
          <div
            data-testid="hud-valkyrie-badge"
            className="hud-panel hud-chamfer-sm px-2.5 py-1 flex items-center gap-1.5 border-rose-500/45 bg-rose-950/45 shadow-[0_4px_12px_rgba(244,63,94,0.24)]"
          >
            <Flame className="w-3.5 h-3.5 text-rose-300 shrink-0" aria-hidden="true" />
            <span className="text-[10px] font-display font-bold tracking-wider text-rose-300 uppercase">
              REACTOR · 3-CHAIN
            </span>
          </div>
        )}
      </div>

      {/* TOP-CENTER: Score, Multiplier & Draining Adrenaline Combo Timer */}
      <div className="fixed top-4 sm:top-5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 w-[270px] sm:w-[320px]">
        <div className="hud-panel hud-chamfer-sm w-full px-4 py-2.5 flex items-baseline justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-[10px] font-semibold tracking-[0.2em] text-slate-400 uppercase">
              Score
            </span>
            <span
              ref={refs.scoreEl}
              data-testid="hud-score"
              className="font-display font-bold text-2xl sm:text-[28px] leading-none text-white tabular-nums hud-text-stroke"
            >
              {hud.score.toLocaleString()}
            </span>
          </div>

          <div className="flex flex-col items-end">
            <span className="text-[10px] font-semibold tracking-[0.2em] text-slate-400 uppercase">
              {hud.apexOverdrive ? 'Overdrive' : 'Mult'}
            </span>
            <span
              ref={refs.multiplierEl}
              data-testid="hud-multiplier"
              className={`font-display font-extrabold text-2xl sm:text-[28px] leading-none tabular-nums hud-text-stroke ${
                hud.apexOverdrive
                  ? 'text-amber-400'
                  : hud.multiplier >= 10
                    ? 'text-rose-400'
                    : hud.multiplier > 1
                      ? 'text-sky-300'
                      : 'text-slate-300'
              }`}
            >
              x{hud.multiplier}
            </span>
          </div>
        </div>

        {/* Draining Adrenaline Combo Timer Bar */}
        <div className="w-full h-1.5 bg-black/75 border border-white/10 overflow-hidden">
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

        {/* Active Oncoming Risk Bonus Strip (Two-Way Mode) */}
        {hud.oncomingRiskActive && (
          <div
            data-testid="hud-oncoming"
            className="text-[11px] font-display font-extrabold tracking-[0.24em] text-amber-300 hud-text-stroke uppercase"
          >
            ONCOMING · 2X RISK
          </div>
        )}

        {/* Active Apex Overdrive strip */}
        {hud.apexOverdrive && (
          <div className="text-[11px] font-display font-bold tracking-[0.26em] text-amber-400 hud-text-stroke">
            APEX OVERDRIVE · CHAIN {hud.nearMissChain}
          </div>
        )}

        {/* Approaching Highway Speed Trap Radar Alert (within 280m) */}
        {hud.gameState === 'playing' && hud.upcomingSpeedTrap && !hud.rival && (
          <div
            data-testid="hud-speed-trap"
            className={`hud-panel hud-chamfer-sm w-full px-3 py-1.5 mt-0.5 flex items-center justify-between gap-2 border transition-colors ${
              hud.speedKmh >= hud.upcomingSpeedTrap.targetKmh
                ? 'border-emerald-400/60 bg-emerald-950/55'
                : 'border-cyan-400/50 bg-black/80'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Camera className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />
              <span className="font-display font-bold text-[10px] tracking-[0.18em] uppercase text-cyan-200 truncate">
                SPEED TRAP · {hud.upcomingSpeedTrap.distanceMeters}m
              </span>
            </div>
            <span
              className={`font-mono-num text-[11px] font-bold shrink-0 ${
                hud.speedKmh >= hud.upcomingSpeedTrap.targetKmh
                  ? 'text-emerald-300'
                  : 'text-amber-300'
              }`}
            >
              {hud.upcomingSpeedTrap.targetKmh} KM/H
            </span>
          </div>
        )}

        {/* Live 1v1 Street Rival Gap Meter during approaching & racing phases */}
        {hud.gameState === 'playing' && hud.rival && (
          <div
            data-testid="hud-rival-meter"
            className="hud-panel hud-chamfer-sm w-full px-3.5 py-2 mt-0.5 flex flex-col gap-1.5 border border-white/15 bg-black/80"
            style={{ borderTopColor: rivalAccent, borderTopWidth: '2px' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span
                  className="text-[9px] font-display font-bold tracking-[0.2em] uppercase truncate"
                  style={{ color: rivalAccent }}
                >
                  {hud.rival.phase === 'approaching'
                    ? 'RIVAL APPROACHING'
                    : hud.rival.profile.crewTag}
                </span>
                <span className="font-display font-bold text-xs tracking-wider text-white truncate">
                  {hud.rival.profile.driverName}
                </span>
              </div>
              <span
                ref={refs.rivalGapEl}
                data-testid="hud-rival-gap"
                className="font-mono-num text-sm font-bold tabular-nums text-white shrink-0"
              >
                {hud.rival.phase === 'approaching'
                  ? 'INCOMING'
                  : `${hud.rival.gapMeters >= 0 ? '+' : ''}${hud.rival.gapMeters}m`}
              </span>
            </div>

            {hud.rival.phase === 'racing' && (
              <>
                <div className="relative w-full h-2 bg-white/10 overflow-hidden">
                  {/* Center zero-gap marker */}
                  <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/40 z-10" />
                  <div
                    ref={refs.rivalMeterBarEl}
                    className="h-full transition-[width] duration-75"
                    style={{
                      width: `${rivalProgressPct}%`,
                      background: `linear-gradient(90deg, #f43f5e 0%, ${rivalAccent} 50%, #34d399 100%)`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[9px] font-mono-num tracking-[0.12em] uppercase text-slate-400">
                  <span>-150m ESCAPING</span>
                  <span>+150m DROP RIVAL</span>
                </div>
              </>
            )}
          </div>
        )}

        {/* Crisp Near-Miss / Rival Callout Flash */}
        {hud.callout && (
          <div
            key={hud.callout.id}
            className="animate-callout flex flex-col items-center mt-1"
          >
            <span
              className={`font-display font-extrabold text-xl sm:text-2xl tracking-[0.16em] hud-text-stroke ${calloutAccent}`}
            >
              {hud.callout.label}
            </span>
            <span className="font-mono-num text-xs font-semibold text-white/95 hud-text-stroke">
              {hud.callout.sublabel}
            </span>
          </div>
        )}
      </div>

      {/* TOP-RIGHT: Subtle Utility Controls (Audio, Camera, Quality, Pause) */}
      <div className="fixed top-4 sm:top-5 right-4 sm:right-6 flex items-center gap-1.5 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onCycleCamera();
          }}
          aria-label={`Camera angle: ${CAMERA_LABELS[hud.cameraMode]}`}
          title="Switch Camera (C)"
          className="hud-panel hud-chamfer-sm px-2.5 py-2 text-xs font-medium text-slate-200 hover:text-white hover:border-white/25 transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
        >
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-sky-300" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M23 7l-7 5 7 5V7z" />
            <rect x="1" y="5" width="15" height="14" rx="2" />
          </svg>
          <span className="hidden sm:inline">{CAMERA_LABELS[hud.cameraMode]}</span>
          <span className="text-[10px] font-mono-num text-slate-400">[C]</span>
        </button>

        {onOpenSettings && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenSettings();
            }}
            aria-label="Open Settings"
            title="Settings (Configure graphics, audio & camera)"
            className="hud-panel hud-chamfer-sm w-9 h-9 flex items-center justify-center text-slate-200 hover:text-white hover:border-amber-400/50 hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
          >
            <Settings className="w-4 h-4 text-amber-300" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
          title="Toggle Audio (M)"
          className="hud-panel hud-chamfer-sm w-9 h-9 flex items-center justify-center text-slate-200 hover:text-white hover:border-white/25 transition-colors cursor-pointer shrink-0"
        >
          {hud.muted ? (
            <svg viewBox="0 0 24 24" className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <path d="M22 9l-6 6M16 9l6 6" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="w-4 h-4 text-sky-300" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <path d="M15.54 8.46a5 5 0 010 7.07" />
            </svg>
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
          className="hud-panel hud-chamfer-sm w-9 h-9 flex items-center justify-center text-slate-200 hover:text-white hover:border-white/25 transition-colors cursor-pointer shrink-0"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" />
            <rect x="14" y="4" width="4" height="16" />
          </svg>
        </button>
      </div>

      {/* BOTTOM-LEFT: Compact 4-Lane Proximity Radar + Touch-Only Brake Pad */}
      <div className="fixed bottom-4 sm:bottom-6 left-4 sm:left-6 flex items-end gap-2.5">
        <div
          data-testid="hud-radar"
          className="hud-panel hud-chamfer-sm p-2 flex flex-col items-center gap-1 border border-white/12 bg-black/65"
        >
          <div className="flex items-center justify-between w-full px-0.5">
            <span className="text-[9px] font-display font-bold tracking-[0.22em] text-slate-400 uppercase leading-none">
              RADAR
            </span>
            {hud.trafficMode === 'two_way' && (
              <span className="text-[8px] font-mono-num font-bold tracking-wider text-amber-300 uppercase leading-none">
                2-WAY
              </span>
            )}
          </div>
          <canvas
            ref={refs.radarCanvasRef}
            width={88}
            height={116}
            className="block rounded-[2px]"
            style={{ width: 88, height: 116 }}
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
            className="hidden [@media(pointer:coarse)]:flex pointer-events-auto hud-panel hud-chamfer-sm w-16 h-16 items-center justify-center border border-rose-500/50 bg-rose-950/60 active:bg-rose-600/80 text-rose-200 font-display font-bold text-xs tracking-widest uppercase select-none touch-none"
          >
            BRK
          </button>
        )}
      </div>

      {/* BOTTOM-RIGHT: Sleek Digital Speedometer, Active Gear, RPM, Slipstream & Nitrous Bar */}
      <div className="fixed bottom-4 sm:bottom-6 right-4 sm:right-6 flex items-end gap-2.5">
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
            className="hidden [@media(pointer:coarse)]:flex pointer-events-auto hud-panel hud-chamfer-sm w-16 h-16 items-center justify-center border border-sky-400/50 bg-sky-950/60 active:bg-sky-500/80 text-sky-200 font-display font-bold text-xs tracking-widest uppercase select-none touch-none"
          >
            NOS
          </button>
        )}

        <div className="w-[228px] sm:w-[254px]">
          <div className="hud-panel hud-chamfer px-4 py-3.5 flex flex-col gap-2">
            {/* Speed + Gear row */}
            <div className="flex items-end justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span
                  ref={refs.speedEl}
                  data-testid="hud-speed"
                  className={`font-display font-extrabold text-[42px] sm:text-[48px] leading-none tabular-nums hud-text-stroke transition-colors ${
                    hud.braking ? 'text-rose-400' : hud.slingshotActive ? 'text-emerald-300' : 'text-white'
                  }`}
                >
                  {hud.speedKmh}
                </span>
                <div className="flex flex-col">
                  {hud.braking && (
                    <span
                      data-testid="hud-brake-badge"
                      className="text-[9px] font-display font-extrabold tracking-[0.2em] text-rose-400 uppercase leading-none mb-0.5"
                    >
                      BRAKE
                    </span>
                  )}
                  <span className="text-[11px] font-semibold tracking-[0.14em] text-slate-400 uppercase leading-none">
                    km/h
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center w-11 h-11 bg-white/[0.06] border border-white/15 hud-chamfer-sm shrink-0">
                <span className="text-[9px] font-semibold tracking-widest text-slate-400 uppercase leading-none">
                  Gear
                </span>
                <span
                  ref={refs.gearEl}
                  data-testid="hud-gear"
                  className="font-display font-extrabold text-xl leading-tight text-amber-400 tabular-nums"
                >
                  {hud.gear}
                </span>
              </div>
            </div>

            {/* 10-segment motorsport RPM shift strip */}
            <div ref={refs.rpmLedsRef} className="grid grid-cols-10 gap-1 h-1.5">
              {RPM_SEGMENTS.map((idx) => (
                <div
                  key={idx}
                  data-rpm-seg={idx}
                  className="h-full bg-white/10 transition-colors duration-75"
                />
              ))}
            </div>

            {/* Aerodynamic Slipstream / Slingshot bar */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[9px] font-semibold tracking-[0.2em] uppercase">
                <span
                  className={
                    hud.slingshotActive
                      ? 'text-emerald-300'
                      : hud.slipstream > 0.15
                        ? 'text-cyan-300'
                        : 'text-slate-500'
                  }
                >
                  {hud.slingshotActive ? 'SLINGSHOT SURGE' : 'SLIPSTREAM'}
                </span>
                <span className="font-mono-num text-slate-500">
                  {hud.slingshotActive ? 'BOOST' : hud.slipstream >= 0.45 ? 'PULL OUT!' : 'DRAFT'}
                </span>
              </div>
              <div className="w-full h-1.5 bg-black/70 border border-white/10 overflow-hidden">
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

            {/* Nitrous Overdrive gauge */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[10px] font-semibold tracking-[0.18em] uppercase">
                <span className={hud.nitrousActive ? 'text-sky-300' : 'text-slate-400'}>
                  {hud.nitrousActive ? 'NOS ACTIVE' : 'NITROUS'}
                </span>
                <span ref={refs.nitrousPctEl} className="font-mono-num text-slate-300">
                  {hud.nitrous}%
                </span>
              </div>
              <div className="w-full h-2 bg-black/70 border border-white/10 overflow-hidden">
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

            {/* Distance traveled */}
            <div className="flex items-center justify-between text-[10px] font-semibold tracking-wider text-slate-400 border-t border-white/10 pt-1.5">
              <span>DISTANCE</span>
              <span ref={refs.distanceEl} className="font-mono-num text-slate-200">
                {hud.distanceKm.toFixed(2)} km
              </span>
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
            className="hud-panel hud-chamfer w-full max-w-[500px] bg-[#070b14]/92 border border-white/15 p-6 sm:p-7 flex flex-col gap-5 shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
            style={{ borderTopColor: rivalAccent, borderTopWidth: '3px' }}
          >
            {/* Header: Rival Identity, Crew Tag & Machine */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-3 text-[11px] font-display font-bold tracking-[0.22em] uppercase">
                <span style={{ color: rivalAccent }}>STREET RIVAL ENCOUNTER</span>
                <span className="text-slate-400 font-mono-num">1V1 OUTRUN</span>
              </div>

              <h2
                data-testid="rival-driver-name"
                className="font-display font-extrabold text-2xl sm:text-3xl tracking-[0.04em] text-white leading-tight"
              >
                {hud.rival.profile.driverName}
              </h2>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium tracking-[0.14em] uppercase text-slate-300">
                <span style={{ color: rivalAccent }} className="font-bold">
                  {hud.rival.profile.crewTag}
                </span>
                <span className="text-slate-600">·</span>
                <span>{hud.rival.profile.carTitle}</span>
              </div>
            </div>

            {/* Race Title */}
            <div className="border-t border-white/10 pt-3.5">
              <div
                className="font-display font-bold text-sm sm:text-base tracking-[0.14em] uppercase text-white"
              >
                {hud.rival.profile.raceTitle}
              </div>
            </div>

            {/* Narrative Breakdown: THE RACE / THE GRUDGE / HIDDEN STAKES */}
            <div className="flex flex-col gap-3.5 text-sm leading-relaxed">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-display font-bold tracking-[0.22em] uppercase text-slate-400">
                  THE RACE
                </span>
                <p className="text-slate-100 font-normal">
                  {hud.rival.profile.whatItsAbout}
                </p>
              </div>

              <div className="border-t border-white/8 pt-3 flex flex-col gap-1">
                <span className="text-[10px] font-display font-bold tracking-[0.22em] uppercase text-slate-400">
                  THE GRUDGE
                </span>
                <p className="text-slate-200 font-normal">
                  {hud.rival.profile.whyItStarted}
                </p>
              </div>

              <div className="border-t border-white/8 pt-3 flex flex-col gap-1">
                <span
                  className="text-[10px] font-display font-bold tracking-[0.22em] uppercase"
                  style={{ color: rivalAccent }}
                >
                  HIDDEN STAKES
                </span>
                <p className="text-slate-300 font-normal">
                  {hud.rival.profile.whatsBehindIt}
                </p>
              </div>
            </div>

            {/* Bounty & Win Objective */}
            <div className="border-t border-white/12 pt-4 flex items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-4 font-mono-num">
                <span className="text-amber-300 font-bold">
                  +{hud.rival.profile.coinReward} COINS
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-sky-300 font-bold">
                  +{hud.rival.profile.scoreReward.toLocaleString()} PTS
                </span>
              </div>
              <span className="text-[10px] font-display font-semibold tracking-[0.18em] text-slate-400 uppercase">
                DROP BY +150m
              </span>
            </div>

            {/* Primary CTA Button */}
            <button
              type="button"
              data-testid="rival-accept-btn"
              data-ui-interactive="true"
              disabled={!hud.rival.canDismissIntro}
              onClick={() => onAcceptRival?.()}
              className={`hud-chamfer-sm w-full py-3.5 px-5 font-display font-extrabold text-sm tracking-[0.18em] uppercase transition-all ${
                hud.rival.canDismissIntro
                  ? 'text-slate-950 hover:brightness-110 cursor-pointer shadow-[0_0_28px_rgba(255,255,255,0.2)]'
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
                ? 'ACCEPT & FLOOR IT  [SPACE / CLICK]'
                : 'ENGAGING LAUNCH CONTROL...'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
