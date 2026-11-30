import React, { useState } from 'react';
import {
  ArrowUpDown,
  Coins,
  Flame,
  Magnet,
  RefreshCw,
  Settings,
  Shield,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
  Wrench,
  Zap,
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

function CarPerkIcon({ carId, className = 'w-4 h-4' }: { carId: CarId; className?: string }) {
  switch (carId) {
    case 'phantom_hyperion':
      return <Magnet className={className} aria-hidden="true" />;
    case 'titan_vulcan':
      return <Shield className={className} aria-hidden="true" />;
    case 'spectre_v12':
      return <Wind className={className} aria-hidden="true" />;
    case 'valkyrie_xr':
      return <Flame className={className} aria-hidden="true" />;
    default:
      return <Zap className={className} aria-hidden="true" />;
  }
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
  districtTag,
  routeCode,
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

  // Car details to display on hover/inspect or fallback to currently selected car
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
      className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 sm:p-6 md:px-10 md:py-6 overflow-y-auto"
      style={{
        background:
          'linear-gradient(18deg, rgba(4,6,11,0.88) 0%, rgba(4,6,11,0.48) 38%, rgba(4,6,11,0.08) 72%, rgba(4,6,11,0.25) 100%)',
      }}
    >
      {/* Top utility controls, Total Coins & Procedural Route Strip (stacks cleanly on narrow mobile) */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 w-full pointer-events-auto">
        {/* Coins Badge */}
        <div className="order-1 hud-panel hud-chamfer-sm px-3 sm:px-4 py-2 flex items-center gap-2 border border-amber-500/40 bg-amber-500/10 shadow-[0_0_15px_rgba(245,158,11,0.25)] shrink-0">
          <Coins className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          <span className="font-display font-bold text-sm text-amber-300 tracking-wider tabular-nums">
            {coins.toLocaleString()}
          </span>
          <span className="text-[10px] uppercase tracking-widest text-amber-400/80 font-semibold">
            COINS
          </span>
        </div>

        {/* Procedural Highway Route Indicator & Live Reroll */}
        {zoneName && (
          <div
            data-testid="title-route-bar"
            className="order-3 w-full sm:order-2 sm:w-auto sm:mr-auto hud-panel hud-chamfer-sm pl-3 pr-1.5 py-1.5 flex items-center justify-between sm:justify-start gap-2.5 border border-sky-400/35 bg-slate-950/75 shadow-[0_4px_18px_rgba(0,0,0,0.4)] max-w-full"
          >
            <div className="flex items-center gap-2 min-w-0">
              {routeShield && (
                <span className="px-1.5 py-0.5 bg-sky-500/20 border border-sky-400/50 text-sky-200 font-display font-extrabold text-[11px] tracking-wider shrink-0">
                  {routeShield}
                </span>
              )}
              <div className="flex flex-col leading-tight min-w-0">
                <span
                  data-testid="title-route-zone"
                  className="font-display font-bold text-xs text-white tracking-[0.1em] uppercase truncate"
                >
                  {zoneName}
                </span>
                <span
                  data-testid="title-route-code"
                  className="text-[9px] font-mono-num tracking-[0.14em] text-slate-400 uppercase truncate"
                >
                  {districtTag ? `${districtTag} · ` : ''}
                  {routeCode ?? 'ROUTE'}
                </span>
              </div>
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
              className="hud-chamfer-sm px-2.5 py-1.5 bg-white/[0.07] hover:bg-sky-500/25 border border-white/15 hover:border-sky-400/60 text-[10px] font-display font-bold tracking-[0.14em] uppercase text-sky-200 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <RefreshCw className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>NEW ROUTE</span>
            </button>
          </div>
        )}

        {/* Sleek Settings & Audio controls */}
        <div className="order-2 sm:order-3 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenSettings();
            }}
            tabIndex={-1}
            aria-label="Open Settings"
            className="hud-panel hud-chamfer-sm px-3 sm:px-4 py-2 text-xs font-semibold text-slate-200 hover:text-white hover:border-amber-400/60 hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 sm:gap-2 shadow-[0_4px_16px_rgba(0,0,0,0.3)]"
          >
            <Settings className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
            <span className="tracking-widest uppercase">SETTINGS</span>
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
            className="hud-panel hud-chamfer-sm px-3 py-2 text-xs font-medium text-slate-200 hover:text-white hover:border-white/25 transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center"
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4 text-sky-300" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Main Title, Garage Car Selector, Hover Tooltip & CTA */}
      <div className="flex flex-col items-start gap-2.5 sm:gap-3 max-w-3xl my-1 sm:mb-2">
        {/* SVG Wordmark */}
        <div
          className={`w-full transition-all duration-200 ${
            showTuning ? 'max-w-[230px] sm:max-w-[300px]' : 'max-w-[270px] sm:max-w-[400px]'
          }`}
        >
          <svg
            viewBox="0 0 460 124"
            className="w-full h-auto overflow-visible drop-shadow-[0_10px_28px_rgba(0,0,0,0.85)]"
            role="img"
            aria-label="MIDNIGHT APEX"
          >
            <path d="M2 58 L26 16 L46 16 L22 58 Z" fill="#e11d38" />
            <path d="M32 58 L50 28 L62 28 L44 58 Z" fill="#f59e0b" />
            <path d="M68 20 L432 20 L424 23 L66 23 Z" fill="rgba(226,236,252,0.28)" />
            <text x="66" y="62" fill="#f8fafc" fontFamily="Oxanium, sans-serif" fontWeight="800" fontSize="44" letterSpacing="5">
              MIDNIGHT
            </text>
            <text x="68" y="108" fill="#e11d38" fontFamily="Oxanium, sans-serif" fontWeight="800" fontSize="48" letterSpacing="12">
              APEX
            </text>
            <path d="M2 118 L244 118 L254 114 L2 114 Z" fill="#e11d38" />
            <path d="M262 118 L348 118 L354 114 L268 114 Z" fill="rgba(245,158,11,0.8)" />
          </svg>
        </div>

        {/* Personal Best Records */}
        {hasRecords && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-300 font-mono-num hud-text-stroke">
            <span>
              Best <strong className="text-white font-semibold">{records.bestScore.toLocaleString()}</strong>
            </span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span>
              Top <strong className="text-amber-400 font-semibold">{records.topSpeed} km/h</strong>
            </span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span>
              Chain <strong className="text-sky-300 font-semibold">{records.longestChain}</strong>
            </span>
            {(records.rivalsDefeated ?? 0) > 0 && (
              <>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span>
                  Rivals <strong className="text-purple-300 font-semibold">{records.rivalsDefeated}</strong>
                </span>
              </>
            )}
          </div>
        )}

        {/* GARAGE / CAR SELECTOR with Live 3D Preview, Perks & Tuning Workshop */}
        <div
          className="pointer-events-auto flex flex-col gap-2 w-full max-w-[820px] mt-1"
          onMouseLeave={() => {
            if (garageTab === 'tuning') return;
            setInspectedCar(null);
            onPreviewCar?.(null);
          }}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs font-semibold uppercase tracking-widest text-slate-400">
            <span className="truncate">
              Select Hypercar <span className="hidden sm:inline">(Hover 3D · Drag Scene to Orbit)</span>
            </span>
            <span className="text-[11px] text-slate-500 font-mono-num shrink-0">
              {unlockedCars.length}/{GARAGE_ORDER.length} Unlocked
            </span>
          </div>

          {/* Car Selector Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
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
                      setGarageTab('overview');
                      setInspectedCar(cId);
                      onPreviewCar?.(cId);
                      if (coins >= spec.price) {
                        onBuyCar(cId);
                      }
                    }
                  }}
                  className={`hud-panel hud-chamfer-sm px-2 py-2 flex flex-col items-start gap-1 text-left transition-all cursor-pointer relative overflow-hidden ${
                    isSelected
                      ? 'border-sky-400 bg-sky-500/15 shadow-[0_0_16px_rgba(56,189,248,0.3)]'
                      : isInspected
                        ? 'border-white/40 bg-white/10'
                        : 'border-white/10 bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center justify-between w-full gap-1 min-w-0">
                    <span className="text-[10px] font-display font-bold tracking-wide text-white truncate">
                      {spec.name}
                    </span>
                    <span className="shrink-0" style={{ color: spec.accentColor }}>
                      <CarPerkIcon carId={cId} className="w-3.5 h-3.5" />
                    </span>
                  </div>

                  <div className="flex items-center justify-between w-full mt-0.5 text-[10px]">
                    {isUnlocked ? (
                      <span className={isSelected ? 'text-sky-300 font-bold' : 'text-slate-400'}>
                        {isSelected ? 'ACTIVE' : 'EQUIP'}
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 ${
                          coins >= spec.price ? 'text-amber-300 font-bold' : 'text-slate-500'
                        }`}
                      >
                        <Coins className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>{spec.price}</span>
                      </span>
                    )}
                    <span className="text-slate-400 font-mono-num">{spec.topSpeedKmh}k</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* ACTIVE / HOVERED CAR DETAILS CARD (Overview & Embedded Tuning Workshop) */}
          <div
            className="hud-panel hud-chamfer p-3 sm:p-3.5 flex flex-col gap-2 border border-white/15 bg-black/65 shadow-xl transition-all"
            style={{ borderColor: activeCarSpec.accentColor }}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display font-bold text-sm sm:text-base text-white tracking-wider m-0">
                    {activeCarSpec.name}
                  </h3>
                  <span
                    className="text-[10px] px-2 py-0.5 font-bold uppercase tracking-widest rounded inline-flex items-center gap-1"
                    style={{
                      backgroundColor: `${activeCarSpec.accentColor}25`,
                      color: activeCarSpec.accentColor,
                      border: `1px solid ${activeCarSpec.accentColor}60`,
                    }}
                  >
                    {activeIsUnlocked ? (
                      selectedCar === activeCarSpec.id ? 'EQUIPPED' : 'UNLOCKED'
                    ) : (
                      <>
                        <Coins className="w-3 h-3" aria-hidden="true" />
                        <span>{activeCarSpec.price} COINS</span>
                      </>
                    )}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 m-0 mt-0.5">
                  {activeCarSpec.subtitle}
                </p>
              </div>

              {/* Right Header Controls: Overview/Tuning toggle for unlocked cars, or Buy/Equip CTA */}
              <div className="flex items-center gap-1.5 shrink-0">
                {activeIsUnlocked && (
                  <div className="flex items-center border border-white/15 bg-black/50 p-0.5 hud-chamfer-sm">
                    <button
                      type="button"
                      data-testid="garage-tab-overview"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        setGarageTab('overview');
                      }}
                      className={`px-2.5 py-1 text-[10px] font-display font-bold tracking-[0.14em] uppercase transition-colors cursor-pointer ${
                        !showTuning
                          ? 'bg-white/15 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      OVERVIEW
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
                      className={`px-2.5 py-1 text-[10px] font-display font-bold tracking-[0.14em] uppercase transition-colors cursor-pointer inline-flex items-center gap-1 ${
                        showTuning
                          ? 'bg-amber-500/25 text-amber-300'
                          : 'text-slate-400 hover:text-amber-200'
                      }`}
                    >
                      <Wrench className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>TUNING</span>
                      {activeUpgradeCount > 0 && (
                        <span className="font-mono-num text-[9px] text-emerald-300">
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
                    className={`hud-chamfer-sm px-3 py-1.5 text-xs font-bold font-display uppercase tracking-wider shrink-0 inline-flex items-center gap-1.5 ${
                      coins >= activeCarSpec.price
                        ? 'bg-amber-500 hover:bg-amber-400 text-black cursor-pointer shadow-[0_0_12px_rgba(245,158,11,0.4)]'
                        : 'bg-white/10 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <span>BUY</span>
                    <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{activeCarSpec.price}</span>
                  </button>
                ) : selectedCar !== activeCarSpec.id ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSelectCar(activeCarSpec.id);
                    }}
                    className="hud-chamfer-sm px-3 py-1.5 text-xs font-bold font-display uppercase tracking-wider bg-sky-500 hover:bg-sky-400 text-white cursor-pointer shrink-0 shadow-[0_0_12px_rgba(56,189,248,0.4)]"
                  >
                    EQUIP
                  </button>
                ) : null}
              </div>
            </div>

            {/* Body: Unique Perk Box OR Apex Tuning Workshop */}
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
              <div
                className="p-2.5 rounded flex items-start gap-2.5 text-xs"
                style={{
                  backgroundColor: `${activeCarSpec.accentColor}14`,
                  border: `1px solid ${activeCarSpec.accentColor}40`,
                }}
              >
                <span
                  className="p-1.5 rounded bg-black/40 shrink-0 mt-0.5"
                  style={{ color: activeCarSpec.accentColor }}
                >
                  <CarPerkIcon carId={activeCarSpec.id} className="w-4 h-4" />
                </span>
                <div className="flex flex-col">
                  <span
                    className="font-display font-bold uppercase tracking-wider"
                    style={{ color: activeCarSpec.accentColor }}
                  >
                    {activeCarSpec.perkName}
                  </span>
                  <span className="text-slate-200 text-[11px] leading-snug mt-0.5">
                    {activeCarSpec.perkDescription}
                  </span>
                </div>
              </div>
            )}

            {/* Performance Stat Meters (Live Tuned Effective Values) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 text-[10px] text-slate-400 uppercase tracking-wider pt-1 border-t border-white/5 font-mono-num">
              <div>
                <span>Speed: </span>
                <strong className="text-amber-400">{activeCarSpec.topSpeedKmh}</strong>
                {activeCarSpec.topSpeedKmh > activeCarBase.topSpeedKmh && (
                  <span className="text-emerald-400 ml-1">
                    +{activeCarSpec.topSpeedKmh - activeCarBase.topSpeedKmh}
                  </span>
                )}
              </div>
              <div>
                <span>Handling: </span>
                <strong className="text-sky-300">{activeCarSpec.handling}</strong>
                {activeCarSpec.handling > activeCarBase.handling && (
                  <span className="text-emerald-400 ml-1">
                    +{(activeCarSpec.handling - activeCarBase.handling).toFixed(1)}
                  </span>
                )}
              </div>
              <div>
                <span>Accel: </span>
                <strong className="text-emerald-400">{activeCarSpec.acceleration}</strong>
                {activeCarSpec.acceleration > activeCarBase.acceleration && (
                  <span className="text-emerald-300 ml-1">
                    +{(activeCarSpec.acceleration - activeCarBase.acceleration).toFixed(1)}
                  </span>
                )}
              </div>
              <div>
                <span>Nitro: </span>
                <strong className="text-rose-400">{activeCarSpec.nitroPower}</strong>
                {activeCarSpec.nitroPower > activeCarBase.nitroPower && (
                  <span className="text-emerald-400 ml-1">
                    +{(activeCarSpec.nitroPower - activeCarBase.nitroPower).toFixed(1)}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Primary Start, Traffic Mode & Leaderboard CTAs */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2.5 sm:gap-3 mt-1 sm:mt-2">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="hud-chamfer bg-[#e11d38] hover:bg-[#f02843] active:scale-[0.98] text-white font-display font-bold text-base sm:text-lg tracking-[0.18em] px-8 sm:px-10 py-3.5 sm:py-4 transition-all duration-150 cursor-pointer shadow-[0_12px_34px_rgba(225,29,56,0.45)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap shrink-0"
          >
            DRIVE
          </button>

          {/* Opt-in Highway Traffic Mode Selector (One-Way vs Two-Way Oncoming 2X) */}
          <div
            data-testid="traffic-mode-selector"
            className="hud-panel hud-chamfer p-1 flex items-center gap-1 border border-white/15 bg-black/70 shrink-0"
          >
            <button
              type="button"
              data-testid="traffic-mode-one-way"
              onClick={(e) => {
                e.currentTarget.blur();
                onSetTrafficMode('one_way');
              }}
              className={`hud-chamfer-sm px-3 py-2.5 font-display font-bold text-[11px] tracking-[0.14em] uppercase transition-colors cursor-pointer whitespace-nowrap ${
                trafficMode === 'one_way'
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-400/60'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              ONE-WAY
            </button>
            <button
              type="button"
              data-testid="traffic-mode-two-way"
              onClick={(e) => {
                e.currentTarget.blur();
                onSetTrafficMode('two_way');
              }}
              className={`hud-chamfer-sm px-3 py-2.5 font-display font-bold text-[11px] tracking-[0.14em] uppercase transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                trafficMode === 'two_way'
                  ? 'bg-amber-500/25 text-amber-300 border border-amber-400/70 shadow-[0_0_14px_rgba(245,158,11,0.28)]'
                  : 'text-slate-400 hover:text-amber-200 border border-transparent'
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>TWO-WAY · 2X</span>
            </button>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onShowLeaderboard();
            }}
            className="hud-panel hud-chamfer px-5 sm:px-6 py-3.5 sm:py-4 font-display font-bold text-xs sm:text-sm tracking-[0.18em] text-slate-200 hover:text-white hover:border-amber-400/50 hover:bg-white/[0.04] transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <Trophy className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>LEADERBOARD</span>
          </button>
        </div>
      </div>

      {/* Adaptive Control Hint Footer (Desktop keyboard/mouse vs Mobile touch) */}
      <div className="flex items-center justify-between text-[11px] sm:text-xs text-slate-300/85 hud-text-stroke">
        <p className="m-0 tracking-wide [@media(pointer:coarse)]:hidden">
          Mouse / A D Steer <span className="mx-1.5 text-slate-500">·</span> S / ↓ Brake{' '}
          <span className="mx-1.5 text-slate-500">·</span> Space / Click Nitrous{' '}
          <span className="mx-1.5 text-slate-500">·</span> C Camera{' '}
          <span className="mx-1.5 text-slate-500">·</span> P Pause
        </p>
        <p className="m-0 tracking-wide hidden [@media(pointer:coarse)]:block">
          Drag Road to Steer <span className="mx-1.5 text-slate-500">·</span> Hold NOS to Boost{' '}
          <span className="mx-1.5 text-slate-500">·</span> Hold BRK to Slow
        </p>
      </div>
    </div>
  );
};

