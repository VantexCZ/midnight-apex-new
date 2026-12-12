import React, { useEffect } from 'react';
import { Flag, Medal, Trophy, X } from 'lucide-react';
import type { LeaderboardEntry } from '../game/types';

interface LeaderboardModalProps {
  entries: LeaderboardEntry[];
  onClose: () => void;
}

function formatDate(isoString: string): string {
  try {
    const d = new Date(isoString);
    if (!Number.isFinite(d.getTime())) return '—';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}.${mm}.${yyyy}`;
  } catch {
    return '—';
  }
}

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({ entries, onClose }) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center pointer-events-auto"
      style={{
        background: 'rgba(4, 6, 11, 0.90)',
        paddingTop: 'max(0.75rem, var(--safe-top))',
        paddingBottom: 'max(0.75rem, var(--safe-bottom))',
        paddingLeft: 'max(0.75rem, var(--safe-left))',
        paddingRight: 'max(0.75rem, var(--safe-right))',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="High Scores Leaderboard"
      data-modal-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div
        className="hud-panel hud-chamfer w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.9)] border border-white/15"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 sm:pb-4 border-b border-white/10 bg-white/[0.02]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded bg-amber-500/15 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Trophy className="w-5 h-5 text-amber-400" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-lg sm:text-xl tracking-[0.18em] text-white uppercase m-0 truncate">
                Hall of Fame
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 tracking-wide m-0">Top 10 High Scores</p>
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Close leaderboard"
            className="hud-panel hud-chamfer-sm px-3 sm:px-4 py-2 text-xs font-semibold text-slate-200 hover:text-white hover:border-amber-400/60 hover:bg-white/[0.06] transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tracking-widest">CLOSE</span>
          </button>
        </div>

        {/* Responsive Table Header (4 crisp columns on mobile, 7 full columns on sm+) */}
        <div className="px-4 sm:px-6 pt-3 pb-1.5 grid grid-cols-[2.25rem_1fr_4.75rem_3.75rem] sm:grid-cols-[2.25rem_1fr_5.5rem_4rem_4.25rem_3.75rem_5rem] gap-x-2 sm:gap-x-3 text-[10px] font-medium text-slate-400 uppercase tracking-widest border-b border-white/5">
          <span>#</span>
          <span>Score</span>
          <span>Speed</span>
          <span className="hidden sm:block">Chain</span>
          <span>Dist</span>
          <span className="hidden sm:block">Mult</span>
          <span className="hidden sm:block">Date</span>
        </div>

        {/* Entries list */}
        <div className="overflow-y-auto touch-scroll-y flex-1 px-4 sm:px-6 py-3 min-h-[140px]">
          {entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-slate-500">
              <Flag className="w-9 h-9 text-slate-500 mb-3" aria-hidden="true" />
              <p className="text-sm tracking-wide text-slate-400 font-medium m-0">No runs recorded yet</p>
              <p className="text-xs text-slate-500 mt-1 m-0">Hit the highway and set your first record.</p>
            </div>
          ) : (
            <ol className="space-y-1.5 list-none p-0 m-0">
              {entries.map((entry, i) => {
                const rank = i + 1;
                const isTop = rank === 1;
                return (
                  <li
                    key={i}
                    className={`grid grid-cols-[2.25rem_1fr_4.75rem_3.75rem] sm:grid-cols-[2.25rem_1fr_5.5rem_4rem_4.25rem_3.75rem_5rem] gap-x-2 sm:gap-x-3 items-center rounded px-2.5 sm:px-3 py-2.5 transition-colors ${
                      isTop
                        ? 'bg-amber-500/15 border border-amber-500/40 shadow-[0_0_15px_rgba(245,158,11,0.15)]'
                        : rank === 2
                          ? 'bg-slate-300/10 border border-slate-300/20'
                          : rank === 3
                            ? 'bg-amber-700/10 border border-amber-700/20'
                            : 'bg-white/[0.03] border border-white/[0.05]'
                    }`}
                  >
                    {/* Rank */}
                    <span
                      className={`text-xs font-bold font-display inline-flex items-center gap-0.5 ${
                        isTop
                          ? 'text-amber-400'
                          : rank === 2
                            ? 'text-slate-200'
                            : rank === 3
                              ? 'text-amber-500'
                              : 'text-slate-500'
                      }`}
                    >
                      {rank <= 3 ? (
                        <>
                          <Medal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{rank}</span>
                        </>
                      ) : (
                        `#${rank}`
                      )}
                    </span>

                    {/* Score */}
                    <span
                      className={`font-mono-num font-semibold text-xs sm:text-sm truncate ${
                        isTop ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      {entry.score.toLocaleString()}
                    </span>

                    {/* Top Speed */}
                    <span className="text-amber-400 text-[11px] sm:text-xs font-mono-num whitespace-nowrap">
                      {entry.topSpeed} km/h
                    </span>

                    {/* Chain (desktop/tablet) */}
                    <span className="hidden sm:block text-sky-300 text-xs font-mono-num">
                      ×{entry.longestChain}
                    </span>

                    {/* Distance */}
                    <span className="text-slate-300 text-[11px] sm:text-xs font-mono-num whitespace-nowrap">
                      {entry.distanceKm.toFixed(1)} km
                    </span>

                    {/* Max Multiplier (desktop/tablet) */}
                    <span className="hidden sm:block text-slate-300 text-xs font-mono-num">
                      ×{entry.maxMultiplier}
                    </span>

                    {/* Date (desktop/tablet) */}
                    <span className="hidden sm:block text-slate-500 text-xs">
                      {formatDate(entry.date)}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-t border-white/10 bg-black/40">
          <span className="text-xs text-slate-400 hidden sm:inline">
            Press <kbd className="px-1.5 py-0.5 bg-white/10 rounded text-[11px] font-mono text-slate-300">Esc</kbd> or click outside to close
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="ml-auto hud-chamfer-sm min-h-[42px] px-6 py-2.5 bg-white/[0.08] hover:bg-white/[0.18] text-white font-display font-semibold text-xs tracking-[0.16em] uppercase transition-colors cursor-pointer border border-white/15"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

