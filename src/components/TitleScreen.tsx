import React, { useState } from 'react';
import {
  ArrowUpDown,
  Coins,
  RefreshCw,
  Settings,
  Trophy,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { CAR_CATALOG } from '../game/simulation';
import {
  computeEffectiveCarSpec,
  getTotalUpgradeCount,
  type VisualTuningPatch,
} from '../game/tuning';
import type {
  BestRecords,
  CarId,
  GarageTuningMap,
  TrafficMode,
  UpgradeCategory,
} from '../game/types';
import { TuningPanel } from './TuningPanel';

interface TitleScreenProps {
  records: BestRecords;
  muted: boolean;
  coins: number;
  selectedCar: CarId;
  unlockedCars: CarId[];
  trafficMode: TrafficMode;
  garageTuning: GarageTuningMap;
  zoneName?: string;
  routeShield?: string;
  districtTag?: string;
  routeCode?: string;
  onStart: () => void;
  onRegenerateRoute: () => void;
  onOpenSettings: () => void;
  onToggleMute: () => void;
  onShowLeaderboard: () => void;
  onSelectCar: (carId: CarId) => void;
  onBuyCar: (carId: CarId) => void;
  onPreviewCar?: (carId: CarId | null) => void;
  onSetTrafficMode: (mode: TrafficMode) => void;
  onBuyUpgrade: (carId: CarId, category: UpgradeCategory) => void;
  onUpdateVisualTuning: (carId: CarId, patch: VisualTuningPatch) => void;
}

const GARAGE_ORDER: CarId[] = [
  'apex_gtr',
  'phantom_hyperion',
  'titan_vulcan',
  'spectre_v12',
  'valkyrie_xr',
];

function StatBarRow({
  label,
  valueText,
  basePct,
  effectivePct,
  deltaText,
  color,
}: {
  label: string;
  valueText: string;
  basePct: number;
  effectivePct: number;
  deltaText?: string;
  color: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between text-[11px]">
        <span className="text-slate-400 font-medium">{label}</span>
        <span className="font-mono-num text-white font-semibold">
          {valueText}
          {deltaText && <span className="text-emerald-400 ml-1">{deltaText}</span>}
        </span>
      </div>
      <div className="relative w-full h-1.5 bg-white/10 overflow-hidden">
        <div
          className="absolute inset-y-0 left-0 transition-[width] duration-200"
          style={{ width: `${Math.min(100, effectivePct)}%`, backgroundColor: '#34d399' }}
        />
        <div
          className="absolute inset-y-0 left-0 transition-[width] duration-200"
          style={{ width: `${Math.min(100, basePct)}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  records,
  muted,
  coins,
  selectedCar,
  unlockedCars,
  trafficMode,
  garageTuning,
  zoneName,
  routeShield,
  onStart,
  onRegenerateRoute,
  onOpenSettings,
  onToggleMute,
  onShowLeaderboard,
  onSelectCar,
  onBuyCar,
  onPreviewCar,
  onSetTrafficMode,
  onBuyUpgrade,
  onUpdateVisualTuning,
}) => {
  const [inspectedCar, setInspectedCar] = useState<CarId | null>(null);
  const [garageTab, setGarageTab] = useState<'overview' | 'tuning'>('overview');

  const hasRecords =
    records.bestScore > 0 ||
    records.topSpeed > 0 ||
    records.longestChain > 0 ||
    (records.rivalsDefeated ?? 0) > 0;

  const activeCarId: CarId =
    garageTab === 'tuning' ? selectedCar : inspectedCar || selectedCar;
  const activeCarBase = CAR_CATALOG[activeCarId];
  const activeCarTuning = garageTuning[activeCarId];
  const activeCarSpec = computeEffectiveCarSpec(activeCarBase, activeCarTuning);
  const activeIsUnlocked = unlockedCars.includes(activeCarId);
  const activeUpgradeCount = getTotalUpgradeCount(activeCarTuning);
  const showTuning = garageTab === 'tuning' && activeIsUnlocked;

  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between overflow-y-auto touch-scroll-y"
      style={{
        paddingTop: 'max(0.85rem, var(--safe-top))',
        paddingBottom: 'max(0.85rem, var(--safe-bottom))',
        paddingLeft: 'max(0.9rem, var(--safe-left))',
        paddingRight: 'max(0.9rem, var(--safe-right))',
        background:
          'linear-gradient(180deg, rgba(4,6,11,0.72) 0%, rgba(4,6,11,0.08) 28%, rgba(4,6,11,0.05) 58%, rgba(4,6,11,0.88) 100%)',
      }}
    >
      {/* TOP BAR: Clean 3-zone layout leaving the center 3D hypercar showcase completely unobstructed */}
      <header className="flex flex-wrap items-center justify-between gap-3 w-full pointer-events-auto">
        {/* Zone 1: Iconic Compact Wordmark + quiet personal records */}
        <div className="flex flex-col gap-1 shrink-0">
          <div className="w-[146px] sm:w-[244px]">
            <svg
              viewBox="0 0 460 112"
              className="w-full h-auto overflow-visible drop-shadow-[0_6px_20px_rgba(0,0,0,0.85)]"
              role="img"
              aria-label="MIDNIGHT MAX"
            >
              <path d="M2 54 L24 14 L42 14 L20 54 Z" fill="#e11d38" />
              <path d="M30 54 L46 26 L57 26 L41 54 Z" fill="#f59e0b" />
              <text
                x="62"
                y="56"
                fill="#f8fafc"
                fontFamily="Oxanium, sans-serif"
                fontWeight="800"
                fontSize="44"
                letterSpacing="5"
              >
                MIDNIGHT
              </text>
              <text
                x="64"
                y="98"
                fill="#e11d38"
                fontFamily="Oxanium, sans-serif"
                fontWeight="800"
                fontSize="44"
                letterSpacing="14"
              >
                MAX
              </text>
              <path d="M2 108 L236 108 L244 104 L2 104 Z" fill="#e11d38" />
              <path d="M252 108 L334 108 L340 104 L258 104 Z" fill="rgba(245,158,11,0.8)" />
            </svg>
          </div>
          {hasRecords && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300 font-mono-num hud-text-stroke pl-1">
              <span>
                Best <strong className="text-white">{records.bestScore.toLocaleString()}</strong>
              </span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span>
                Top <strong className="text-amber-300">{records.topSpeed} km/h</strong>
              </span>
              <span className="text-slate-500 hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline">
                Chain <strong className="text-sky-300">{records.longestChain}</strong>
              </span>
            </div>
          )}
        </div>

        {/* Zone 2: Minimal Procedural Route Selector */}
        {zoneName && (
          <div
            data-testid="title-route-bar"
            className="order-3 w-full sm:order-2 sm:w-auto flex items-center justify-between sm:justify-center gap-3 px-3.5 py-2 hud-panel hud-chamfer-sm"
          >
            <div className="flex items-center gap-2 min-w-0 text-xs">
              {routeShield && (
                <span className="font-display font-extrabold text-sky-300 tracking-wider shrink-0">
                  {routeShield}
                </span>
              )}
              <span className="text-slate-600" aria-hidden="true">/</span>
              <span
                data-testid="title-route-zone"
                className="font-display font-bold text-white tracking-wider truncate"
              >
                {zoneName}
              </span>
            </div>
            <button
              type="button"
              data-testid="new-route-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                onRegenerateRoute();
              }}
              tabIndex={-1}
              title="Generate a fresh procedural highway route"
              className="px-2.5 py-1.5 min-h-[34px] bg-white/[0.07] hover:bg-sky-500/25 border border-white/12 hover:border-sky-400/50 text-[11px] font-display font-bold tracking-wider text-sky-200 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>New Route</span>
            </button>
          </div>
        )}

        {/* Zone 3: Unboxed Coins + Utility Icons */}
        <div className="order-2 sm:order-3 flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="px-2.5 sm:px-3 h-10 sm:h-9 hud-panel hud-chamfer-sm flex items-center gap-1.5 border-amber-500/35">
            <Coins className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="font-display font-bold text-xs sm:text-sm text-amber-300 tabular-nums">
              {coins.toLocaleString()}
            </span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onShowLeaderboard();
            }}
            tabIndex={-1}
            aria-label="Open Leaderboard"
            title="Hall of Fame"
            className="hud-panel hud-chamfer-sm min-w-[40px] h-10 sm:h-9 px-2.5 sm:px-3 text-xs font-display font-bold tracking-wider text-slate-200 hover:text-white hover:border-amber-400/55 transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5"
          >
            <Trophy className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline">Ranks</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenSettings();
            }}
            tabIndex={-1}
            aria-label="Open Settings"
            title="Settings"
            className="hud-panel hud-chamfer-sm min-w-[40px] h-10 sm:h-9 px-2.5 sm:px-3 text-xs font-display font-bold tracking-wider text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5"
          >
            <Settings className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-300 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline">Settings</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            tabIndex={-1}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            title="Toggle Audio (M)"
            className="hud-panel hud-chamfer-sm w-10 h-10 sm:w-9 sm:h-9 text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer shrink-0 flex items-center justify-center"
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4 text-sky-300" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {/* BOTTOM DOCK: Garage & Tuning left, Single Dominant Launch Control right */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 w-full mt-auto pt-4">
        {/* Left: Compact Garage & Embedded Tuning Panel */}
        <section
          aria-label="Garage"
          className="pointer-events-auto flex flex-col gap-2 w-full lg:max-w-[710px]"
          onMouseLeave={() => {
            if (garageTab === 'tuning') return;
            setInspectedCar(null);
            onPreviewCar?.(null);
          }}
        >
          {/* 5-car clean selector strip (horizontal touch scroll on mobile to keep 3D car open) */}
          <div className="flex overflow-x-auto touch-scroll-x sm:grid sm:grid-cols-5 sm:overflow-visible gap-1.5 pb-0.5">
            {GARAGE_ORDER.map((cId) => {
              const spec = computeEffectiveCarSpec(CAR_CATALOG[cId], garageTuning[cId]);
              const isSelected = selectedCar === cId;
              const isUnlocked = unlockedCars.includes(cId);
              const isInspected = inspectedCar === cId && garageTab !== 'tuning';

              return (
                <button
                  key={cId}
                  type="button"
                  onMouseEnter={() => {
                    if (garageTab === 'tuning') return;
                    setInspectedCar(cId);
                    onPreviewCar?.(cId);
                  }}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    if (isUnlocked) {
                      setInspectedCar(cId);
                      onSelectCar(cId);
                      onPreviewCar?.(null);
                    } else {
                      // Always preview locked hypercars first so touch users never accidentally spend coins!
                      setGarageTab('overview');
                      setInspectedCar(cId);
                      onPreviewCar?.(cId);
                    }
                  }}
                  style={{
                    borderTopColor: isSelected ? spec.accentColor : undefined,
                    borderTopWidth: isSelected ? '2px' : undefined,
                  }}
                  className={`hud-panel px-2.5 py-2.5 sm:py-2 flex flex-col items-start gap-0.5 text-left transition-colors cursor-pointer min-w-[132px] shrink-0 sm:min-w-0 ${
                    isSelected
                      ? 'bg-white/[0.11] border-white/30'
                      : isInspected
                        ? 'bg-white/[0.08] border-white/25'
                        : 'bg-black/55 border-white/10 hover:border-white/25'
                  }`}
                >
                  <span className="text-[11px] font-display font-bold text-white truncate w-full">
                    {spec.name}
                  </span>
                  <div className="flex items-center justify-between w-full text-[10px] font-mono-num">
                    {isUnlocked ? (
                      <span className={isSelected ? 'text-sky-300 font-semibold' : 'text-slate-400'}>
                        {isSelected ? 'Equipped' : 'Owned'}
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-0.5 ${
                          coins >= spec.price ? 'text-amber-300 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        <Coins className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        <span>{spec.price.toLocaleString()}</span>
                      </span>
                    )}
                    <span className="text-slate-400">{spec.topSpeedKmh}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Focused Car Details / Tuning Drawer (single elevation, clean hairline dividers) */}
          <div className="hud-panel hud-chamfer p-3.5 sm:p-4 flex flex-col gap-3">
            {/* Header row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2.5 min-w-0">
                <h2 className="font-display font-extrabold text-base sm:text-lg text-white tracking-wider m-0 truncate">
                  {activeCarSpec.name}
                </h2>
                <span className="text-xs text-slate-400 truncate hidden sm:inline">
                  {activeCarSpec.subtitle}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeIsUnlocked && (
                  <div className="inline-flex items-center bg-black/55 border border-white/12 p-0.5">
                    <button
                      type="button"
                      data-testid="garage-tab-overview"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        setGarageTab('overview');
                      }}
                      className={`px-2.5 py-1 text-[11px] font-display font-bold tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap ${
                        !showTuning
                          ? 'bg-white/15 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Overview
                    </button>
                    <button
                      type="button"
                      data-testid="garage-tab-tuning"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        if (selectedCar !== activeCarId) {
                          onSelectCar(activeCarId);
                          onPreviewCar?.(null);
                        }
                        setGarageTab('tuning');
                      }}
                      className={`px-2.5 py-1 text-[11px] font-display font-bold tracking-wider uppercase transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap ${
                        showTuning
                          ? 'bg-amber-500/25 text-amber-300'
                          : 'text-slate-400 hover:text-amber-200'
                      }`}
                    >
                      <Wrench className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Tuning</span>
                      {activeUpgradeCount > 0 && (
                        <span className="font-mono-num text-[10px] text-emerald-300">
                          {activeUpgradeCount}/12
                        </span>
                      )}
                    </button>
                  </div>
                )}

                {!activeIsUnlocked ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onBuyCar(activeCarSpec.id);
                    }}
                    disabled={coins < activeCarSpec.price}
                    className={`hud-chamfer-sm px-3.5 py-1.5 text-xs font-display font-bold tracking-wider inline-flex items-center gap-1.5 whitespace-nowrap ${
                      coins >= activeCarSpec.price
                        ? 'bg-amber-500 hover:bg-amber-400 text-black cursor-pointer'
                        : 'bg-white/10 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <span>Buy</span>
                    <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="font-mono-num">{activeCarSpec.price.toLocaleString()}</span>
                  </button>
                ) : selectedCar !== activeCarSpec.id ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSelectCar(activeCarSpec.id);
                    }}
                    className="hud-chamfer-sm px-3.5 py-1.5 text-xs font-display font-bold tracking-wider bg-sky-500 hover:bg-sky-400 text-white cursor-pointer whitespace-nowrap"
                  >
                    Equip
                  </button>
                ) : null}
              </div>
            </div>

            {showTuning ? (
              <TuningPanel
                carId={activeCarId}
                tuning={activeCarTuning}
                coins={coins}
                accentColor={activeCarSpec.accentColor}
                onBuyUpgrade={onBuyUpgrade}
                onUpdateVisualTuning={onUpdateVisualTuning}
              />
            ) : (
              /* Clean unboxed Perk line (no card-inside-card clutter) */
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs border-t border-white/8 pt-2.5">
                <span
                  className="font-display font-bold uppercase tracking-wider shrink-0"
                  style={{ color: activeCarSpec.accentColor }}
                >
                  {activeCarSpec.perkName}
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="text-slate-300 leading-snug">
                  {activeCarSpec.perkDescription}
                </span>
              </div>
            )}

            {/* 4 Visual Motorsport Stat Bars */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-white/8 pt-2.5">
              <StatBarRow
                label="Top Speed"
                valueText={`${activeCarSpec.topSpeedKmh}`}
                deltaText={
                  activeCarSpec.topSpeedKmh > activeCarBase.topSpeedKmh
                    ? `+${activeCarSpec.topSpeedKmh - activeCarBase.topSpeedKmh}`
                    : undefined
                }
                basePct={(activeCarBase.topSpeedKmh / 460) * 100}
                effectivePct={(activeCarSpec.topSpeedKmh / 460) * 100}
                color="#f59e0b"
              />
              <StatBarRow
                label="Handling"
                valueText={`${activeCarSpec.handling}`}
                deltaText={
                  activeCarSpec.handling > activeCarBase.handling
                    ? `+${(activeCarSpec.handling - activeCarBase.handling).toFixed(1)}`
                    : undefined
                }
                basePct={(activeCarBase.handling / 12.5) * 100}
                effectivePct={(activeCarSpec.handling / 12.5) * 100}
                color="#38bdf8"
              />
              <StatBarRow
                label="Accel"
                valueText={`${activeCarSpec.acceleration}`}
                deltaText={
                  activeCarSpec.acceleration > activeCarBase.acceleration
                    ? `+${(activeCarSpec.acceleration - activeCarBase.acceleration).toFixed(1)}`
                    : undefined
                }
                basePct={(activeCarBase.acceleration / 12.5) * 100}
                effectivePct={(activeCarSpec.acceleration / 12.5) * 100}
                color="#22d3ee"
              />
              <StatBarRow
                label="Nitro"
                valueText={`${activeCarSpec.nitroPower}`}
                deltaText={
                  activeCarSpec.nitroPower > activeCarBase.nitroPower
                    ? `+${(activeCarSpec.nitroPower - activeCarBase.nitroPower).toFixed(1)}`
                    : undefined
                }
                basePct={(activeCarBase.nitroPower / 12.5) * 100}
                effectivePct={(activeCarSpec.nitroPower / 12.5) * 100}
                color="#f43f5e"
              />
            </div>
          </div>
        </section>

        {/* Right: Single Dominant Focal Launch Cluster */}
        <div className="pointer-events-auto flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2.5 shrink-0">
          {/* Traffic Mode Switch */}
          <div
            data-testid="traffic-mode-selector"
            className="hud-panel p-1 grid grid-cols-2 sm:inline-flex items-center gap-1 w-full sm:w-auto lg:self-end"
          >
            <button
              type="button"
              data-testid="traffic-mode-one-way"
              onClick={(e) => {
                e.currentTarget.blur();
                onSetTrafficMode('one_way');
              }}
              className={`px-3 py-2 sm:py-1.5 font-display font-bold text-xs tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap text-center ${
                trafficMode === 'one_way'
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-400/55'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              One-Way
            </button>
            <button
              type="button"
              data-testid="traffic-mode-two-way"
              onClick={(e) => {
                e.currentTarget.blur();
                onSetTrafficMode('two_way');
              }}
              className={`px-3 py-2 sm:py-1.5 font-display font-bold text-xs tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                trafficMode === 'two_way'
                  ? 'bg-amber-500/25 text-amber-300 border border-amber-400/65'
                  : 'text-slate-400 hover:text-amber-200 border border-transparent'
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Two-Way · 2×</span>
            </button>
          </div>

          {/* Primary Launch CTA */}
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="hud-chamfer bg-[#e11d38] hover:bg-[#f02843] active:scale-[0.98] text-white font-display font-extrabold text-lg sm:text-xl tracking-[0.22em] px-10 sm:px-12 py-3.5 sm:py-4 min-h-[52px] transition-all duration-150 cursor-pointer shadow-[0_14px_38px_rgba(225,29,56,0.48)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap"
          >
            DRIVE
          </button>

          {/* Quiet single-line controls hint */}
          <p className="m-0 text-[11px] text-slate-400 hud-text-stroke hidden lg:block text-right">
            A/D or Mouse Steer · Space Boost · S Brake · H Focus HUD
          </p>
        </div>
      </div>
    </div>
  );
};
