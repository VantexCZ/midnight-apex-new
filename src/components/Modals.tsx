import React from 'react';
import {
  Camera,
  Coins,
  Eye,
  EyeOff,
  Hand,
  Music,
  RotateCw,
  Settings,
  SkipForward,
  Trophy,
} from 'lucide-react';
import { SOUNDTRACK_PLAYLIST, normalizeTrackIndex } from '../game/music';
import type { BestRecords, CameraMode, RunStats, TouchControlMode } from '../game/types';

interface PauseModalProps {
  showFps: boolean;
  focusHud: boolean;
  musicEnabled: boolean;
  musicTrackIndex: number;
  cameraMode: CameraMode;
  showTouchControls?: boolean;
  touchControlMode?: TouchControlMode;
  onToggleFps: () => void;
  onToggleFocusHud: () => void;
  onToggleMusic: () => void;
  onNextMusicTrack: () => void;
  onCycleCamera: () => void;
  onSetTouchControlMode?: (mode: TouchControlMode) => void;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
  onOpenSettings?: () => void;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  hood: 'Hood',
  bumper: 'Bumper',
  drone: 'Drone',
};

export const PauseModal: React.FC<PauseModalProps> = ({
  showFps,
  focusHud,
  musicEnabled,
  musicTrackIndex,
  cameraMode,
  showTouchControls = false,
  touchControlMode = 'drag',
  onToggleFps,
  onToggleFocusHud,
  onToggleMusic,
  onNextMusicTrack,
  onCycleCamera,
  onSetTouchControlMode,
  onResume,
  onRestart,
  onTitle,
  onOpenSettings,
}) => {
  const currentTrack = SOUNDTRACK_PLAYLIST[normalizeTrackIndex(musicTrackIndex)];
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center overflow-y-auto touch-scroll-y"
      style={{
        backgroundColor: 'rgba(4, 6, 12, 0.78)',
        paddingTop: 'max(0.75rem, var(--safe-top))',
        paddingBottom: 'max(0.75rem, var(--safe-bottom))',
        paddingLeft: 'max(0.75rem, var(--safe-left))',
        paddingRight: 'max(0.75rem, var(--safe-right))',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Game Paused"
    >
      <div className="hud-panel hud-chamfer w-full max-w-sm max-h-[90dvh] overflow-y-auto touch-scroll-y p-5 sm:p-7 flex flex-col gap-4 sm:gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="font-display font-extrabold text-2xl sm:text-3xl tracking-[0.14em] text-white m-0">
            PAUSED
          </h2>
          <p className="text-xs text-slate-400 m-0">
            {showTouchControls
              ? 'Tap Resume to jump back onto the highway'
              : 'Esc / P to resume · R to quick-restart'}
          </p>
        </div>

        {/* Driver Quick-Pitstop Toggles (instant 1-click control without opening Settings) */}
        <div className="grid grid-cols-2 gap-2 border-y border-white/10 py-3 text-xs">
          <button
            type="button"
            onClick={onCycleCamera}
            className="px-3 py-2 bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <Camera className="w-3.5 h-3.5 text-sky-300 shrink-0" aria-hidden="true" />
              <span>Cam</span>
            </span>
            <span className="font-mono-num font-bold text-white">{CAMERA_LABELS[cameraMode]}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMusic}
            className="px-3 py-2 bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <Music className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
              <span>Music</span>
            </span>
            <span
              className={`font-mono-num font-bold ${musicEnabled ? 'text-amber-300' : 'text-slate-500'}`}
            >
              {musicEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            data-testid="pause-next-track"
            onClick={onNextMusicTrack}
            aria-label={`Next track, currently ${currentTrack.title}`}
            className="col-span-2 px-3 py-2 bg-white/[0.03] hover:bg-white/[0.09] border border-white/10 flex items-center justify-between gap-2 transition-colors cursor-pointer min-w-0"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Music className="w-3.5 h-3.5 text-amber-300/80 shrink-0" aria-hidden="true" />
              <span className="text-left truncate text-slate-200 font-medium">
                {currentTrack.title}
                <span className="text-slate-400 font-normal"> · {currentTrack.artist}</span>
              </span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono-num font-bold text-amber-300 shrink-0">
              <span>NEXT</span>
              <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleFocusHud}
            className="px-3 py-2 bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              {focusHud ? (
                <EyeOff className="w-3.5 h-3.5 text-sky-300 shrink-0" aria-hidden="true" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              )}
              <span>HUD</span>
            </span>
            <span
              className={`font-mono-num font-bold ${focusHud ? 'text-sky-300' : 'text-slate-300'}`}
            >
              {focusHud ? 'FOCUS' : 'FULL'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleFps}
            className="px-3 py-2.5 sm:py-2 bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="text-slate-300">{showTouchControls ? 'FPS' : 'FPS [F]'}</span>
            <span
              className={`font-mono-num font-bold ${showFps ? 'text-sky-300' : 'text-slate-500'}`}
            >
              {showFps ? 'ON' : 'OFF'}
            </span>
          </button>

          {showTouchControls && onSetTouchControlMode && (
            <button
              type="button"
              data-testid="pause-touch-mode-toggle"
              onClick={() =>
                onSetTouchControlMode(touchControlMode === 'drag' ? 'buttons' : 'drag')
              }
              className="col-span-2 px-3 py-2.5 bg-white/[0.04] hover:bg-white/[0.1] border border-sky-400/25 flex items-center justify-between gap-2 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 text-slate-200">
                <Hand className="w-3.5 h-3.5 text-sky-300 shrink-0" aria-hidden="true" />
                <span>Touch Steering</span>
              </span>
              <span className="font-mono-num font-bold text-sky-300 uppercase">
                {touchControlMode === 'drag' ? 'Thumb Drag' : 'Steer Pedals'}
              </span>
            </button>
          )}
        </div>

        {/* Primary Actions */}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onResume}
            className="hud-chamfer-sm w-full min-h-[46px] py-3 px-5 bg-[#e11d38] hover:bg-[#f02843] text-white font-display font-bold text-sm tracking-[0.18em] uppercase transition-colors cursor-pointer shadow-[0_6px_20px_rgba(225,29,56,0.38)]"
          >
            Resume
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="hud-chamfer-sm w-full min-h-[44px] py-2.5 px-5 bg-white/[0.05] hover:bg-white/[0.11] border border-white/12 text-slate-100 font-display font-semibold text-xs tracking-[0.16em] uppercase transition-colors cursor-pointer flex items-center justify-between"
          >
            <span className="inline-flex items-center gap-2">
              <RotateCw className="w-4 h-4 text-slate-300" aria-hidden="true" />
              <span>Restart Run</span>
            </span>
            {!showTouchControls && <span className="text-[10px] text-slate-400 font-mono-num">[R]</span>}
          </button>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="hud-chamfer-sm w-full min-h-[44px] py-2.5 px-5 bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-slate-200 font-display font-semibold text-xs tracking-[0.16em] uppercase transition-colors cursor-pointer flex items-center justify-between"
            >
              <span className="inline-flex items-center gap-2">
                <Settings className="w-4 h-4 text-amber-300" aria-hidden="true" />
                <span>All Settings</span>
              </span>
              <span className="text-[10px] text-slate-400">
                {showTouchControls ? 'Touch · Audio' : 'Graphics · Audio'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onTitle}
            className="w-full min-h-[40px] py-2 text-center text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            Return to Garage
          </button>
        </div>
      </div>
    </div>
  );
};

interface GameOverModalProps {
  run: RunStats;
  records: BestRecords;
  isMobile?: boolean;
  onRestart: () => void;
  onTitle: () => void;
  onOpenLeaderboard?: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  run,
  records,
  isMobile = false,
  onRestart,
  onTitle,
  onOpenLeaderboard,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center overflow-y-auto touch-scroll-y"
      style={{
        backgroundColor: 'rgba(4, 6, 12, 0.82)',
        paddingTop: 'max(0.75rem, var(--safe-top))',
        paddingBottom: 'max(0.75rem, var(--safe-bottom))',
        paddingLeft: 'max(0.75rem, var(--safe-left))',
        paddingRight: 'max(0.75rem, var(--safe-right))',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Run Complete"
    >
      <div className="hud-panel hud-chamfer w-full max-w-md max-h-[90dvh] overflow-y-auto touch-scroll-y p-5 sm:p-7 flex flex-col gap-4 sm:gap-5">
        <div className="flex items-baseline justify-between border-b border-white/10 pb-3.5">
          <div>
            <h2 className="font-display font-extrabold text-3xl tracking-[0.12em] text-white m-0">
              WRECKED
            </h2>
            <p className="text-xs text-slate-400 mt-1 mb-0">
              {run.distanceKm.toFixed(2)} km · {run.nearMissCount} near misses
              {run.slingshotCount > 0 ? ` · ${run.slingshotCount} slingshots` : ''}
              {run.rivalsDefeated > 0
                ? ` · ${run.rivalsDefeated} rival${run.rivalsDefeated > 1 ? 's' : ''}`
                : ''}
              {(run.speedTrapsCleared ?? 0) > 0
                ? ` · ${run.speedTrapsCleared} trap${run.speedTrapsCleared > 1 ? 's' : ''}`
                : ''}
              {(run.missionsCompleted ?? 0) > 0
                ? ` · ${run.missionsCompleted} contract${(run.missionsCompleted ?? 0) > 1 ? 's' : ''}`
                : ''}
              {(run.oncomingDistanceKm ?? 0) >= 0.05
                ? ` · ${(run.oncomingDistanceKm ?? 0).toFixed(2)} km oncoming`
                : ''}
            </p>
          </div>
          {run.isNewBestScore && (
            <span className="font-display font-extrabold text-xs tracking-[0.16em] text-amber-400 uppercase shrink-0">
              New Best
            </span>
          )}
        </div>

        {/* Primary Run Score */}
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] font-semibold tracking-[0.18em] text-slate-400 uppercase">
            Final Score
          </span>
          <span
            data-testid="gameover-score"
            className="font-display font-extrabold text-5xl leading-none text-white tabular-nums"
          >
            {run.score.toLocaleString()}
          </span>
        </div>

        {/* 4 Crisp Motorsport Stat Columns */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-y border-white/10 py-3.5">
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Best
            </span>
            <span className="font-mono-num font-bold text-base text-slate-100">
              {records.bestScore.toLocaleString()}
            </span>
          </div>

          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Top Speed
            </span>
            <span className="font-mono-num font-bold text-base text-amber-400">
              {run.topSpeed}
            </span>
            <span className="text-[10px] text-slate-500 font-mono-num">
              PB {records.topSpeed} km/h
            </span>
          </div>

          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Chain
            </span>
            <span className="font-mono-num font-bold text-base text-sky-300">
              {run.longestChain}
            </span>
            <span className="text-[10px] text-slate-500 font-mono-num">
              PB {records.longestChain}
            </span>
          </div>

          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold tracking-wider text-amber-300 uppercase">
              Coins
            </span>
            <span className="font-mono-num font-bold text-base text-amber-400">
              +{run.coinsCollected ?? 0}
            </span>
            <span className="text-[10px] text-amber-500/80 font-mono-num inline-flex items-center gap-1">
              <Coins className="w-3 h-3" aria-hidden="true" />
              <span>{run.coinsPending ? 'Save pending' : 'Banked'}</span>
            </span>
          </div>
        </div>

        {/* Instant One-Tap Restart CTA */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onRestart}
            className="hud-chamfer-sm w-full min-h-[48px] py-3.5 px-6 bg-[#e11d38] hover:bg-[#f02843] active:scale-[0.99] text-white font-display font-bold text-base tracking-[0.18em] uppercase transition-all cursor-pointer shadow-[0_10px_28px_rgba(225,29,56,0.4)]"
          >
            Drive Again
          </button>
          <div className="flex items-center justify-between pt-0.5 gap-2">
            {!isMobile ? (
              <span className="text-[11px] text-slate-400">Space / Enter to restart</span>
            ) : (
              <span className="text-[11px] text-slate-400">New route ready</span>
            )}
            <div className="flex items-center gap-3">
              {onOpenLeaderboard && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.currentTarget.blur();
                    onOpenLeaderboard();
                  }}
                  className="min-h-[38px] px-2 text-xs font-medium text-amber-400 hover:text-amber-300 cursor-pointer inline-flex items-center gap-1"
                >
                  <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ranks</span>
                </button>
              )}
              <button
                type="button"
                onClick={onTitle}
                className="min-h-[38px] px-2 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                Garage
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
