import React, { useState } from 'react';
import { Coins, Sparkles, Wrench } from 'lucide-react';
import {
  BODY_FINISH_PRESETS,
  CALIPER_PRESETS,
  getUpgradeCost,
  MAX_UPGRADE_LEVEL,
  RIM_FINISH_PRESETS,
  UNDERGLOW_PRESETS,
  UPGRADE_META,
  type VisualTuningPatch,
} from '../game/tuning';
import type { CarId, CarTuningProfile, UpgradeCategory } from '../game/types';

interface TuningPanelProps {
  carId: CarId;
  tuning: CarTuningProfile;
  coins: number;
  accentColor: string;
  onBuyUpgrade: (carId: CarId, category: UpgradeCategory) => void;
  onUpdateVisualTuning: (carId: CarId, patch: VisualTuningPatch) => void;
}

const UPGRADE_CATEGORIES: readonly UpgradeCategory[] = [
  'engine',
  'acceleration',
  'handling',
  'nitro',
];

export const TuningPanel: React.FC<TuningPanelProps> = ({
  carId,
  tuning,
  coins,
  accentColor,
  onBuyUpgrade,
  onUpdateVisualTuning,
}) => {
  const [subTab, setSubTab] = useState<'performance' | 'visuals'>('performance');

  return (
    <div data-testid="tuning-panel" className="flex flex-col gap-3">
      {/* Clean segmented mode bar */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div className="inline-flex items-center gap-1 bg-black/50 p-0.5 border border-white/10">
          <button
            type="button"
            data-testid="tuning-subtab-performance"
            onClick={(e) => {
              e.currentTarget.blur();
              setSubTab('performance');
            }}
            className={`px-3 py-1.5 sm:py-1 min-h-[34px] sm:min-h-0 text-[11px] font-display font-bold tracking-[0.12em] uppercase transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
              subTab === 'performance'
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Wrench className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Performance</span>
          </button>

          <button
            type="button"
            data-testid="tuning-subtab-visuals"
            onClick={(e) => {
              e.currentTarget.blur();
              setSubTab('visuals');
            }}
            className={`px-3 py-1.5 sm:py-1 min-h-[34px] sm:min-h-0 text-[11px] font-display font-bold tracking-[0.12em] uppercase transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
              subTab === 'visuals'
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Visuals</span>
          </button>
        </div>

        <span className="text-[11px] text-slate-400 font-mono-num">
          {subTab === 'performance' ? 'Stage 1–3' : 'Live 3D'}
        </span>
      </div>

      {subTab === 'performance' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
          {UPGRADE_CATEGORIES.map((category) => {
            const meta = UPGRADE_META[category];
            const level = tuning[category] ?? 0;
            const cost = getUpgradeCost(level);
            const isMax = cost === null;
            const canAfford = cost !== null && coins >= cost;

            return (
              <div
                key={category}
                className="flex items-center justify-between gap-2.5 py-1.5 border-b border-white/[0.07]"
              >
                <div className="flex flex-col min-w-0">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="font-display font-bold text-xs text-white tracking-wide truncate">
                      {meta.label}
                    </span>
                    <span className="text-[10px] font-mono-num text-slate-400 shrink-0">
                      {level}/{MAX_UPGRADE_LEVEL}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 truncate">
                    {meta.shortDesc}
                  </span>
                  <div className="flex items-center gap-1 mt-1.5" aria-hidden="true">
                    {[0, 1, 2].map((pip) => (
                      <span
                        key={pip}
                        className="h-1 flex-1 max-w-[28px] transition-colors"
                        style={{
                          backgroundColor:
                            pip < level ? accentColor : 'rgba(255,255,255,0.14)',
                        }}
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  data-testid={`upgrade-${category}`}
                  disabled={isMax || !canAfford}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onBuyUpgrade(carId, category);
                  }}
                  className={`hud-chamfer-sm px-3.5 py-2 sm:py-1.5 min-h-[36px] sm:min-h-0 text-[11px] font-display font-bold tracking-wider shrink-0 inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                    isMax
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35 cursor-default'
                      : canAfford
                        ? 'bg-amber-500 hover:bg-amber-400 text-black cursor-pointer'
                        : 'bg-white/[0.06] text-slate-500 border border-white/10 cursor-not-allowed'
                  }`}
                >
                  {isMax ? (
                    <span>MAX</span>
                  ) : (
                    <>
                      <Coins className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="font-mono-num">{cost.toLocaleString()}</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-3 text-[11px]">
          {/* Underglow Neon */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
              Underglow
            </span>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {UNDERGLOW_PRESETS.map((preset) => {
                const active = tuning.underglow === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`visual-underglow-${preset.id}`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onUpdateVisualTuning(carId, { underglow: preset.id });
                    }}
                    className={`px-2 py-2 sm:py-1.5 border transition-colors cursor-pointer flex items-center gap-1.5 min-w-0 ${
                      active
                        ? 'bg-white/15 border-white/75 text-white'
                        : 'bg-black/35 border-white/10 text-slate-300 hover:border-white/30'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                      style={{
                        backgroundColor: preset.hex,
                        boxShadow:
                          preset.id !== 'none' && active
                            ? `0 0 8px ${preset.hex}`
                            : undefined,
                      }}
                    />
                    <span className="font-display font-semibold truncate text-[11px]">
                      {preset.id === 'none' ? 'Off' : preset.label.split(' ')[1] ?? preset.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Body Finish */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
              Body Finish
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {BODY_FINISH_PRESETS.map((preset) => {
                const active = tuning.finish === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`visual-finish-${preset.id}`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onUpdateVisualTuning(carId, { finish: preset.id });
                    }}
                    className={`px-2.5 py-1.5 border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/75 text-white'
                        : 'bg-black/35 border-white/10 text-slate-300 hover:border-white/30'
                    }`}
                  >
                    <div className="font-display font-bold text-[11px] truncate">{preset.label}</div>
                    <div className="text-[10px] text-slate-400 truncate">{preset.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Rims & Calipers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
                Rims
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {RIM_FINISH_PRESETS.map((preset) => {
                  const active = tuning.rimFinish === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`visual-rim-${preset.id}`}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onUpdateVisualTuning(carId, { rimFinish: preset.id });
                      }}
                      className={`px-2 py-2 sm:py-1 border transition-colors cursor-pointer flex items-center gap-1.5 min-w-0 ${
                        active
                          ? 'bg-white/15 border-white/75 text-white'
                          : 'bg-black/35 border-white/10 text-slate-300 hover:border-white/30'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span className="font-display font-semibold truncate text-[11px]">
                        {preset.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
                Calipers
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {CALIPER_PRESETS.map((preset) => {
                  const active = tuning.caliperColor === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`visual-caliper-${preset.id}`}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onUpdateVisualTuning(carId, { caliperColor: preset.id });
                      }}
                      className={`px-2 py-2 sm:py-1 border transition-colors cursor-pointer flex items-center gap-1.5 min-w-0 ${
                        active
                          ? 'bg-white/15 border-white/75 text-white'
                          : 'bg-black/35 border-white/10 text-slate-300 hover:border-white/30'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span className="font-display font-semibold truncate text-[11px]">
                        {preset.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
