import React from 'react';
import { Coins, RotateCw, Settings, Trophy } from 'lucide-react';
import type { BestRecords, RunStats } from '../game/types';

interface PauseModalProps {
  showFps: boolean;
  onToggleFps: () => void;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
  onOpenSettings?: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  showFps,
  onToggleFps,
  onResume,
  onRestart,
  onTitle,
  onOpenSettings,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-6"
      style={{ backgroundColor: 'rgba(4, 6, 12, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Game Paused"
    >
      <div className="hud-panel hud-chamfer w-full max-w-sm p-7 flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h2 className="font-display font-extrabold text-3xl tracking-[0.14em] text-white m-0">
            PAUSED
          </h2>
          <p className="text-xs text-slate-400 m-0">
            Press P or Esc to resume · R to quick-restart
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="hud-chamfer-sm w-full py-3.5 px-5 bg-[#e11d38] hover:bg-[#f02843] text-white font-display font-bold text-sm tracking-[0.18em] uppercase transition-colors cursor-pointer shadow-[0_4px_16px_rgba(225,29,56,0.35)]"
          >
            Resume
          </button>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="hud-chamfer-sm w-full py-3 px-5 bg-white/[0.07] hover:bg-white/[0.13] border border-white/15 text-slate-100 font-display font-semibold text-sm tracking-[0.14em] uppercase transition-colors cursor-pointer flex items-center justify-between"
            >
              <span className="inline-flex items-center gap-2">
                <Settings className="w-4 h-4 text-amber-300" aria-hidden="true" />
                <span>Settings</span>
              </span>
              <span className="text-[10px] text-amber-300 font-mono">Options</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRestart}
            className="hud-chamfer-sm w-full py-3 px-5 bg-white/[0.04] hover:bg-white/[0.1] border border-white/12 text-slate-200 font-display font-semibold text-sm tracking-[0.14em] uppercase transition-colors cursor-pointer flex items-center justify-between"
          >
            <span className="inline-flex items-center gap-2">
              <RotateCw className="w-4 h-4 text-slate-300" aria-hidden="true" />
              <span>Restart Run</span>
            </span>
            <span className="text-[10px] text-slate-400 font-mono">[R]</span>
          </button>
          <button
            type="button"
            onClick={onToggleFps}
            className="hud-chamfer-sm w-full py-2.5 px-5 bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-slate-200 text-xs font-medium flex items-center justify-between transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>FPS Counter [F]</span>
            <span className={`font-mono-num font-semibold ${showFps ? 'text-sky-300' : 'text-slate-400'}`}>
              {showFps ? 'ON' : 'OFF'}
            </span>
          </button>
          <button
            type="button"
            onClick={onTitle}
            className="hud-chamfer-sm w-full py-3 px-5 bg-transparent hover:bg-white/[0.06] border border-white/10 text-slate-300 font-display font-semibold text-sm tracking-[0.14em] uppercase transition-colors cursor-pointer"
          >
            Title Screen
          </button>
        </div>
      </div>
    </div>
  );
};

interface GameOverModalProps {
  run: RunStats;
  records: BestRecords;
  onRestart: () => void;
  onTitle: () => void;
  onOpenLeaderboard?: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  run,
  records,
  onRestart,
  onTitle,
  onOpenLeaderboard,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-6"
      style={{ backgroundColor: 'rgba(4, 6, 12, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Run Complete"
    >
      <div className="hud-panel hud-chamfer w-full max-w-md p-7 sm:p-8 flex flex-col gap-6">
        <div className="flex items-baseline justify-between border-b border-white/10 pb-4">
          <div>
            <h2 className="font-display font-extrabold text-3xl tracking-[0.12em] text-white m-0">
              WRECKED
            </h2>
            <p className="text-xs text-slate-400 mt-1 mb-0">
              {run.distanceKm.toFixed(2)} km covered · {run.nearMissCount} near misses
              {run.slingshotCount > 0 ? ` · ${run.slingshotCount} slingshots` : ''}
              {run.rivalsDefeated > 0
                ? ` · ${run.rivalsDefeated} rival${run.rivalsDefeated > 1 ? 's' : ''} beaten`
                : ''}
              {(run.speedTrapsCleared ?? 0) > 0
                ? ` · ${run.speedTrapsCleared} speed trap${run.speedTrapsCleared > 1 ? 's' : ''}`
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
            <span className="font-display font-bold text-xs tracking-[0.18em] text-amber-400 uppercase">
              New Best
            </span>
          )}
        </div>

        {/* Primary Run Score */}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold tracking-[0.2em] text-slate-400 uppercase">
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
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-b border-white/10 py-4">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold tracking-[0.16em] text-slate-400 uppercase">
              Best Score
            </span>
            <span className="font-mono-num font-bold text-base text-slate-100">
              {records.bestScore.toLocaleString()}
            </span>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold tracking-[0.16em] text-slate-400 uppercase">
              Top Speed
            </span>
            <span className="font-mono-num font-bold text-base text-amber-400">
              {run.topSpeed} km/h
            </span>
            <span className="text-[10px] text-slate-500 font-mono-num">
              Best {records.topSpeed}
            </span>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold tracking-[0.16em] text-slate-400 uppercase">
              Best Chain
            </span>
            <span className="font-mono-num font-bold text-base text-sky-300">
              {run.longestChain}
            </span>
            <span className="text-[10px] text-slate-500 font-mono-num">
              Best {records.longestChain}
            </span>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold tracking-[0.16em] text-amber-300 uppercase">
              Coins
            </span>
            <span className="font-mono-num font-bold text-base text-amber-400">
              +{run.coinsCollected ?? 0}
            </span>
            <span className="text-[10px] text-amber-500/80 font-mono-num inline-flex items-center gap-1">
              <Coins className="w-3 h-3" aria-hidden="true" />
              <span>Banked</span>
            </span>
          </div>
        </div>

        {/* Instant One-Tap Restart CTA */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onRestart}
            className="hud-chamfer-sm w-full py-4 px-6 bg-[#e11d38] hover:bg-[#f02843] active:scale-[0.99] text-white font-display font-bold text-base tracking-[0.18em] uppercase transition-all cursor-pointer shadow-[0_10px_28px_rgba(225,29,56,0.4)]"
          >
            Drive Again
          </button>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-slate-400">
              Press Space or Enter for instant restart
            </span>
            <div className="flex items-center gap-3">
              {onOpenLeaderboard && (
                <button
                  type="button"
                  onClick={onOpenLeaderboard}
                  className="text-xs font-medium text-amber-400 hover:text-amber-300 underline underline-offset-4 cursor-pointer inline-flex items-center gap-1"
                >
                  <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Leaderboard</span>
                </button>
              )}
              <button
                type="button"
                onClick={onTitle}
                className="text-xs font-medium text-slate-300 hover:text-white underline underline-offset-4 cursor-pointer"
              >
                Title
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
