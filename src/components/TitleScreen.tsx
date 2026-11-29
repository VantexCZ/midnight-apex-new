import React, { useState } from 'react';
import { CAR_CATALOG } from '../game/simulation';
import type { BestRecords, CarId } from '../game/types';

interface TitleScreenProps {
  records: BestRecords;
  muted: boolean;
  coins: number;
  selectedCar: CarId;
  unlockedCars: CarId[];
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
}

const GARAGE_ORDER: CarId[] = [
  'apex_gtr',
  'phantom_hyperion',
  'titan_vulcan',
  'spectre_v12',
  'valkyrie_xr',
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  records,
  muted,
  coins,
  selectedCar,
  unlockedCars,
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
}) => {
  const [inspectedCar, setInspectedCar] = useState<CarId | null>(null);

  const hasRecords =
    records.bestScore > 0 ||
    records.topSpeed > 0 ||
    records.longestChain > 0 ||
    (records.rivalsDefeated ?? 0) > 0;

  // Car details to display on hover/inspect or fallback to currently selected car
  const activeCarSpec = CAR_CATALOG[inspectedCar || selectedCar];

  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 sm:p-10 md:p-12"
      style={{
        background:
          'linear-gradient(18deg, rgba(4,6,11,0.88) 0%, rgba(4,6,11,0.48) 38%, rgba(4,6,11,0.08) 72%, rgba(4,6,11,0.25) 100%)',
      }}
    >
      {/* Top utility controls, Total Coins & Procedural Route Strip */}
      <div className="flex justify-between items-center gap-3 w-full pointer-events-auto">
        <div className="flex items-center gap-2.5 flex-wrap min-w-0">
          {/* Coins Badge */}
          <div className="hud-panel hud-chamfer-sm px-4 py-2 flex items-center gap-2 border border-amber-500/40 bg-amber-500/10 shadow-[0_0_15px_rgba(245,158,11,0.25)] shrink-0">
            <span className="text-base">🪙</span>
            <span className="font-display font-bold text-sm text-amber-300 tracking-wider">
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
              className="hud-panel hud-chamfer-sm pl-3 pr-1.5 py-1.5 flex items-center gap-2.5 border border-sky-400/35 bg-slate-950/75 shadow-[0_4px_18px_rgba(0,0,0,0.4)] max-w-full"
            >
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
                  className="text-[9px] font-mono-num tracking-[0.16em] text-slate-400 uppercase truncate"
                >
                  {districtTag ? `${districtTag} · ` : ''}
                  {routeCode ?? 'ROUTE'}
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
                className="hud-chamfer-sm px-2.5 py-1.5 bg-white/[0.07] hover:bg-sky-500/25 border border-white/15 hover:border-sky-400/60 text-[10px] font-display font-bold tracking-[0.14em] uppercase text-sky-200 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="w-3 h-3"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  aria-hidden="true"
                >
                  <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                  <path d="M3 3v5h5" />
                  <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                  <path d="M16 16h5v5" />
                </svg>
                <span>NEW ROUTE</span>
              </button>
            </div>
          )}
        </div>

        {/* Sleek Settings & Audio controls */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenSettings();
            }}
            tabIndex={-1}
            aria-label="Open Settings"
            className="hud-panel hud-chamfer-sm px-4 py-2 text-xs font-semibold text-slate-200 hover:text-white hover:border-amber-400/60 hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-2 shadow-[0_4px_16px_rgba(0,0,0,0.3)]"
          >
            <span className="text-sm">⚙️</span>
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
            className="hud-panel hud-chamfer-sm px-3 py-2 text-xs font-medium text-slate-200 hover:text-white hover:border-white/25 transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            {muted ? (
              <svg viewBox="0 0 24 24" className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <path d="M22 9l-6 6M16 9l6 6" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4 text-sky-300" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <path d="M15.54 8.46a5 5 0 010 7.07M19.07 4.93a10 10 0 010 14.14" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Main Title, Garage Car Selector, Hover Tooltip & CTA */}
      <div className="flex flex-col items-start gap-4 max-w-3xl mb-2 sm:mb-4">
        {/* SVG Wordmark */}
        <div className="w-full max-w-[420px]">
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

        {/* GARAGE / CAR SELECTOR with Live 3D Preview & Perks */}
        <div
          className="pointer-events-auto flex flex-col gap-2 w-full max-w-[820px] mt-1"
          onMouseLeave={() => {
            setInspectedCar(null);
            onPreviewCar?.(null);
          }}
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-widest text-slate-400">
            <span>Select Hypercar (Hover 3D · Drag Scene to Orbit)</span>
            <span className="text-[11px] text-slate-500 font-mono-num">
              {unlockedCars.length}/{GARAGE_ORDER.length} Unlocked
            </span>
          </div>

          {/* Car Selector Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {GARAGE_ORDER.map((cId) => {
              const spec = CAR_CATALOG[cId];
              const isSelected = selectedCar === cId;
              const isUnlocked = unlockedCars.includes(cId);
              const isInspected = inspectedCar === cId;

              return (
                <button
                  key={cId}
                  type="button"
                  onMouseEnter={() => {
                    setInspectedCar(cId);
                    onPreviewCar?.(cId);
                  }}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setInspectedCar(cId);
                    onPreviewCar?.(cId);
                    if (isUnlocked) {
                      onSelectCar(cId);
                    } else if (coins >= spec.price) {
                      onBuyCar(cId);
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
                    <span className="text-xs shrink-0">{spec.perkIcon}</span>
                  </div>

                  <div className="flex items-center justify-between w-full mt-0.5 text-[10px]">
                    {isUnlocked ? (
                      <span className={isSelected ? 'text-sky-300 font-bold' : 'text-slate-400'}>
                        {isSelected ? '✓ ACTIVE' : 'EQUIP'}
                      </span>
                    ) : (
                      <span className={coins >= spec.price ? 'text-amber-300 font-bold' : 'text-slate-500'}>
                        🪙 {spec.price}
                      </span>
                    )}
                    <span className="text-slate-400 font-mono-num">{spec.topSpeedKmh}k</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* ACTIVE / HOVERED CAR DETAILS CARD (Shows Unique Perks on Hover!) */}
          <div
            className="hud-panel hud-chamfer p-3.5 flex flex-col gap-2 border border-white/15 bg-black/60 shadow-xl transition-all"
            style={{ borderColor: activeCarSpec.accentColor }}
          >
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display font-bold text-base text-white tracking-wider m-0">
                    {activeCarSpec.name}
                  </h3>
                  <span
                    className="text-[10px] px-2 py-0.5 font-bold uppercase tracking-widest rounded"
                    style={{
                      backgroundColor: `${activeCarSpec.accentColor}25`,
                      color: activeCarSpec.accentColor,
                      border: `1px solid ${activeCarSpec.accentColor}60`,
                    }}
                  >
                    {unlockedCars.includes(activeCarSpec.id)
                      ? selectedCar === activeCarSpec.id
                        ? 'EQUIPPED'
                        : 'UNLOCKED'
                      : `🪙 ${activeCarSpec.price} COINS`}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 m-0 mt-0.5">
                  {activeCarSpec.subtitle}
                </p>
              </div>

              {/* Action Button inside Card if not equipped */}
              {!unlockedCars.includes(activeCarSpec.id) ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onBuyCar(activeCarSpec.id);
                  }}
                  disabled={coins < activeCarSpec.price}
                  className={`hud-chamfer-sm px-3 py-1.5 text-xs font-bold font-display uppercase tracking-wider cursor-pointer ${
                    coins >= activeCarSpec.price
                      ? 'bg-amber-500 hover:bg-amber-400 text-black shadow-[0_0_12px_rgba(245,158,11,0.4)]'
                      : 'bg-white/10 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  BUY 🪙 {activeCarSpec.price}
                </button>
              ) : selectedCar !== activeCarSpec.id ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectCar(activeCarSpec.id);
                  }}
                  className="hud-chamfer-sm px-3 py-1.5 text-xs font-bold font-display uppercase tracking-wider bg-sky-500 hover:bg-sky-400 text-white cursor-pointer shadow-[0_0_12px_rgba(56,189,248,0.4)]"
                >
                  EQUIP
                </button>
              ) : null}
            </div>

            {/* Unique Perk Highlight Box */}
            <div
              className="p-2.5 rounded flex items-start gap-2.5 text-xs"
              style={{
                backgroundColor: `${activeCarSpec.accentColor}14`,
                border: `1px solid ${activeCarSpec.accentColor}40`,
              }}
            >
              <span className="text-xl">{activeCarSpec.perkIcon}</span>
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

            {/* Performance Stat Meters */}
            <div className="grid grid-cols-4 gap-3 text-[10px] text-slate-400 uppercase tracking-wider pt-1 border-t border-white/5 font-mono-num">
              <div>
                <span>Speed: </span>
                <strong className="text-amber-400">{activeCarSpec.topSpeedKmh}</strong>
              </div>
              <div>
                <span>Handling: </span>
                <strong className="text-sky-300">{activeCarSpec.handling}/10</strong>
              </div>
              <div>
                <span>Accel: </span>
                <strong className="text-emerald-400">{activeCarSpec.acceleration}/10</strong>
              </div>
              <div>
                <span>Nitro: </span>
                <strong className="text-rose-400">{activeCarSpec.nitroPower}/10</strong>
              </div>
            </div>
          </div>
        </div>

        {/* Primary Start & Leaderboard CTAs */}
        <div className="pointer-events-auto flex items-center gap-4 mt-2">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="hud-chamfer bg-[#e11d38] hover:bg-[#f02843] active:scale-[0.98] text-white font-display font-bold text-lg tracking-[0.18em] px-10 py-4 transition-all duration-150 cursor-pointer shadow-[0_12px_34px_rgba(225,29,56,0.45)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap shrink-0"
          >
            DRIVE
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onShowLeaderboard();
            }}
            className="hud-panel hud-chamfer px-6 py-4 font-display font-bold text-sm tracking-[0.18em] text-slate-200 hover:text-white hover:border-amber-400/50 hover:bg-white/[0.04] transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <span>🏆</span>
            <span>LEADERBOARD</span>
          </button>
        </div>
      </div>

      {/* Clean Control Hint Footer */}
      <div className="flex items-center justify-between text-xs text-slate-300/85 hud-text-stroke">
        <p className="m-0 tracking-wide">
          Mouse / A D Steer <span className="mx-1.5 text-slate-500">·</span> S / ↓ Brake{' '}
          <span className="mx-1.5 text-slate-500">·</span> Space / Click Nitrous{' '}
          <span className="mx-1.5 text-slate-500">·</span> C Camera{' '}
          <span className="mx-1.5 text-slate-500">·</span> P Pause
        </p>
      </div>
    </div>
  );
};
