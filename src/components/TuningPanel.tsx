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
    <div data-testid="tuning-panel" className="flex flex-col gap-2.5 pt-1">
      {/* Sub-tab bar: Performance vs Visuals */}
      <div className="flex items-center gap-1.5 border-b border-white/10 pb-2">
        <button
          type="button"
          data-testid="tuning-subtab-performance"
          onClick={(e) => {
            e.currentTarget.blur();
            setSubTab('performance');
          }}
          className={`hud-chamfer-sm px-2.5 py-1 text-[10px] font-display font-bold tracking-[0.16em] uppercase transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
            subTab === 'performance'
              ? 'bg-amber-500/20 text-amber-300 border border-amber-400/60'
              : 'bg-white/[0.04] text-slate-400 border border-white/10 hover:text-slate-200'
          }`}
        >
          <Wrench className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>PERFORMANCE</span>
        </button>

        <button
          type="button"
          data-testid="tuning-subtab-visuals"
          onClick={(e) => {
            e.currentTarget.blur();
            setSubTab('visuals');
          }}
          className={`hud-chamfer-sm px-2.5 py-1 text-[10px] font-display font-bold tracking-[0.16em] uppercase transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
            subTab === 'visuals'
              ? 'bg-sky-500/20 text-sky-300 border border-sky-400/60'
              : 'bg-white/[0.04] text-slate-400 border border-white/10 hover:text-slate-200'
          }`}
        >
          <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>VISUALS</span>
        </button>

        <span className="ml-auto text-[10px] font-mono-num text-slate-400 uppercase tracking-wider">
          {subTab === 'performance' ? 'STAGE 1–3' : 'LIVE 3D'}
        </span>
      </div>

      {subTab === 'performance' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {UPGRADE_CATEGORIES.map((category) => {
            const meta = UPGRADE_META[category];
            const level = tuning[category] ?? 0;
            const cost = getUpgradeCost(level);
            const isMax = cost === null;
            const canAfford = cost !== null && coins >= cost;

            return (
              <div
                key={category}
                className="px-2.5 py-2 rounded border border-white/10 bg-white/[0.03] flex items-center justify-between gap-2"
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-display font-bold text-[11px] text-white tracking-wider uppercase truncate">
                    {meta.label}
                  </span>
                  <span className="text-[10px] text-slate-400 truncate">
                    {meta.shortDesc}
                  </span>
                  {/* 3-tier segmented pips */}
                  <div className="flex items-center gap-1 mt-1.5" aria-label={`Level ${level} of ${MAX_UPGRADE_LEVEL}`}>
                    {[0, 1, 2].map((pip) => (
                      <span
                        key={pip}
                        className="h-1.5 w-6 transition-colors"
                        style={{
                          backgroundColor:
                            pip < level ? accentColor : 'rgba(255,255,255,0.12)',
                        }}
                      />
                    ))}
                    <span className="text-[9px] font-mono-num text-slate-400 ml-1">
                      {level}/{MAX_UPGRADE_LEVEL}
                    </span>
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
                  className={`hud-chamfer-sm px-2.5 py-1.5 text-[10px] font-display font-bold uppercase tracking-wider shrink-0 inline-flex items-center gap-1 transition-colors ${
                    isMax
                      ? 'bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 cursor-default'
                      : canAfford
                        ? 'bg-amber-500 hover:bg-amber-400 text-black cursor-pointer shadow-[0_0_12px_rgba(245,158,11,0.3)]'
                        : 'bg-white/[0.06] border border-white/10 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {isMax ? (
                    <span>MAX</span>
                  ) : (
                    <>
                      <Coins className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="font-mono-num">{cost}</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 text-[10px]">
          {/* Underglow Neon */}
          <div className="flex flex-col gap-1">
            <span className="font-semibold tracking-[0.16em] text-slate-400 uppercase">
              Chassis Underglow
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
                    className={`px-2 py-1.5 rounded border transition-colors cursor-pointer flex items-center gap-1.5 min-w-0 ${
                      active
                        ? 'bg-white/15 border-white/70 text-white'
                        : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/30'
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
                    <span className="font-display font-semibold truncate">
                      {preset.id === 'none' ? 'Off' : preset.label.split(' ')[1] ?? preset.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Body Finish */}
          <div className="flex flex-col gap-1">
            <span className="font-semibold tracking-[0.16em] text-slate-400 uppercase">
              Body Clearcoat &amp; Aero Spec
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
                    className={`px-2 py-1.5 rounded border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/75 text-white'
                        : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/30'
                    }`}
                  >
                    <div className="font-display font-bold truncate">{preset.label}</div>
                    <div className="text-[9px] text-slate-400 truncate">{preset.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Rims & Calipers side-by-side */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <span className="font-semibold tracking-[0.16em] text-slate-400 uppercase">
                Forged Rims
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
                      className={`px-2 py-1 rounded border transition-colors cursor-pointer flex items-center gap-1.5 min-w-0 ${
                        active
                          ? 'bg-white/15 border-white/70 text-white'
                          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/30'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span className="font-display font-semibold truncate">
                        {preset.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="font-semibold tracking-[0.16em] text-slate-400 uppercase">
                Brake Calipers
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
                      className={`px-2 py-1 rounded border transition-colors cursor-pointer flex items-center gap-1.5 min-w-0 ${
                        active
                          ? 'bg-white/15 border-white/70 text-white'
                          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/30'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span className="font-display font-semibold truncate">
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
