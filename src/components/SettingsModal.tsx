import React, { useEffect, useState } from 'react';
import {
  ArrowUpDown,
  Gamepad2,
  Gauge,
  Hand,
  Moon,
  Music,
  Palette,
  Settings,
  SkipBack,
  SkipForward,
  Smartphone,
  Sunset,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SOUNDTRACK_PLAYLIST, normalizeTrackIndex } from '../game/music';
import type {
  CameraMode,
  QualityPreset,
  TimeOfDay,
  TouchControlMode,
  TrafficMode,
} from '../game/types';

export interface SettingsModalProps {
  quality: QualityPreset;
  timeOfDay: TimeOfDay;
  trafficMode: TrafficMode;
  carColor: 'default' | 'gold' | 'crimson' | 'white';
  cameraMode: CameraMode;
  muted: boolean;
  sfxVolume: number;
  musicEnabled: boolean;
  musicVolume: number;
  musicTrackIndex: number;
  showFps: boolean;
  touchControlMode: TouchControlMode;
  touchSensitivity: number;
  onSetQuality: (q: QualityPreset) => void;
  onSetTimeOfDay: (t: TimeOfDay) => void;
  onSetTrafficMode: (m: TrafficMode) => void;
  onSetCarColor: (c: 'default' | 'gold' | 'crimson' | 'white') => void;
  onSetCameraMode: (c: CameraMode) => void;
  onToggleMute: () => void;
  onSetSfxVolume: (volume: number) => void;
  onSetMusicEnabled: (enabled: boolean) => void;
  onSetMusicVolume: (volume: number) => void;
  onNextMusicTrack: () => void;
  onPrevMusicTrack: () => void;
  onSelectMusicTrack: (index: number) => void;
  onToggleFps: () => void;
  onSetTouchControlMode: (mode: TouchControlMode) => void;
  onSetTouchSensitivity: (sensitivity: number) => void;
  onClose: () => void;
}

const QUALITY_INFO: Record<QualityPreset, { title: string; desc: string; badge: string }> = {
  ultra: {
    title: 'Ultra Clarity',
    desc: 'Brightened PBR clearcoat, high-exposure tone mapping, full post-processing & 64-building skyline.',
    badge: 'Recommended',
  },
  high: {
    title: 'High Dynamic',
    desc: 'Balanced reflections, weather rain streaks, and smooth 60 FPS performance.',
    badge: 'Balanced',
  },
  smooth: {
    title: 'Smooth Flow',
    desc: 'Maximum frame rate with optimized shaders for portable & lower-end devices.',
    badge: 'Fast',
  },
};

const CAR_COLORS: Array<{ id: 'default' | 'gold' | 'crimson' | 'white'; label: string; hex: string }> = [
  { id: 'default', label: 'Midnight Blue', hex: '#1e3a8a' },
  { id: 'gold', label: 'Sovereign Gold', hex: '#c8a040' },
  { id: 'crimson', label: 'Apex Crimson', hex: '#c81828' },
  { id: 'white', label: 'Pearl White', hex: '#f8fafc' },
];

const CAMERAS: Array<{ id: CameraMode; label: string; desc: string }> = [
  { id: 'chase', label: 'Chase', desc: 'Dynamic following camera with speed lag' },
  { id: 'hood', label: 'Hood', desc: 'Low-slung front view, maximum road speed feel' },
  { id: 'bumper', label: 'Bumper', desc: 'Asphalt-level tarmac rush perspective' },
  { id: 'drone', label: 'Drone', desc: 'Overhead cinematic bird-eye surveillance' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  quality,
  timeOfDay,
  trafficMode,
  carColor,
  cameraMode,
  muted,
  sfxVolume,
  musicEnabled,
  musicVolume,
  musicTrackIndex,
  showFps,
  touchControlMode,
  touchSensitivity,
  onSetQuality,
  onSetTimeOfDay,
  onSetTrafficMode,
  onSetCarColor,
  onSetCameraMode,
  onToggleMute,
  onSetSfxVolume,
  onSetMusicEnabled,
  onSetMusicVolume,
  onNextMusicTrack,
  onPrevMusicTrack,
  onSelectMusicTrack,
  onToggleFps,
  onSetTouchControlMode,
  onSetTouchSensitivity,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'graphics' | 'audio_hud' | 'controls'>('graphics');
  const activeTrackIdx = normalizeTrackIndex(musicTrackIndex);
  const currentTrack = SOUNDTRACK_PLAYLIST[activeTrackIdx];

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
      className="fixed inset-0 z-50 flex items-center justify-center pointer-events-auto select-none"
      style={{
        background: 'rgba(4, 6, 11, 0.90)',
        paddingTop: 'max(0.75rem, var(--safe-top))',
        paddingBottom: 'max(0.75rem, var(--safe-bottom))',
        paddingLeft: 'max(0.75rem, var(--safe-left))',
        paddingRight: 'max(0.75rem, var(--safe-right))',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Game Settings"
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
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 sm:pb-4 border-b border-white/10 bg-white/[0.02]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded bg-amber-500/15 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Settings className="w-5 h-5 text-amber-300" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base sm:text-xl tracking-[0.14em] sm:tracking-[0.16em] text-white uppercase m-0 truncate">
                Settings<span className="hidden sm:inline"> &amp; Configuration</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 tracking-wide m-0 truncate">
                Customize your racing experience
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Close settings"
            className="hud-panel hud-chamfer-sm px-3 sm:px-4 py-2 text-xs font-semibold text-slate-200 hover:text-white hover:border-amber-400/60 hover:bg-white/[0.06] transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tracking-widest">CLOSE</span>
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex shrink-0 border-b border-white/10 px-2 sm:px-6 bg-black/30 overflow-x-auto touch-scroll-x">
          <button
            type="button"
            onClick={() => setActiveTab('graphics')}
            className={`flex-1 sm:flex-none justify-center py-3 px-2.5 sm:px-4 min-h-[44px] font-display font-bold text-xs tracking-wider uppercase border-b-2 transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'graphics'
                ? 'border-amber-400 text-amber-300 bg-white/[0.03]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Palette className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Graphics</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audio_hud')}
            className={`flex-1 sm:flex-none justify-center py-3 px-2.5 sm:px-4 min-h-[44px] font-display font-bold text-xs tracking-wider uppercase border-b-2 transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'audio_hud'
                ? 'border-amber-400 text-amber-300 bg-white/[0.03]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Audio<span className="hidden sm:inline"> &amp; HUD</span></span>
          </button>
          <button
            type="button"
            data-testid="settings-tab-controls"
            onClick={() => setActiveTab('controls')}
            className={`flex-1 sm:flex-none justify-center py-3 px-2.5 sm:px-4 min-h-[44px] font-display font-bold text-xs tracking-wider uppercase border-b-2 transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'controls'
                ? 'border-amber-400 text-amber-300 bg-white/[0.03]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Gamepad2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Controls<span className="hidden sm:inline"> &amp; Camera</span></span>
          </button>
        </div>

        {/* Tab Contents */}
        <div className="overflow-y-auto touch-scroll-y flex-1 px-4 sm:px-6 py-4 sm:py-5 space-y-5 sm:space-y-6">
          {activeTab === 'graphics' && (
            <>
              {/* Graphics Quality */}
              <div>
                <label className="block text-xs font-semibold tracking-wider text-slate-300 uppercase mb-2.5">
                  Visual Fidelity & Lighting Preset
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(['ultra', 'high', 'smooth'] as QualityPreset[]).map((q) => {
                    const active = quality === q;
                    const info = QUALITY_INFO[q];
                    return (
                      <button
                        key={q}
                        type="button"
                        onClick={() => onSetQuality(q)}
                        className={`p-3.5 text-left rounded border transition-all cursor-pointer flex flex-col justify-between ${
                          active
                            ? 'bg-amber-500/15 border-amber-400/80 shadow-[0_0_15px_rgba(245,158,11,0.2)]'
                            : 'bg-white/[0.03] border-white/10 hover:border-white/25 hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span
                            className={`font-display font-bold text-sm uppercase tracking-wider ${
                              active ? 'text-amber-300' : 'text-slate-200'
                            }`}
                          >
                            {info.title}
                          </span>
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded font-mono uppercase tracking-wider ${
                              active ? 'bg-amber-400/20 text-amber-300' : 'bg-white/10 text-slate-400'
                            }`}
                          >
                            {info.badge}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed m-0 mt-1">
                          {info.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Time of Day */}
              <div className="border-t border-white/10 pt-4">
                <label className="block text-xs font-semibold tracking-wider text-slate-300 uppercase mb-2.5">
                  Atmosphere & Environment
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    data-testid="tod-midnight"
                    onClick={() => onSetTimeOfDay('midnight')}
                    className={`p-3.5 text-left rounded border transition-all cursor-pointer flex items-center gap-3 ${
                      timeOfDay === 'midnight'
                        ? 'bg-indigo-500/20 border-indigo-400/80 shadow-[0_0_15px_rgba(99,102,241,0.2)]'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="w-9 h-9 rounded bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center shrink-0">
                      <Moon className="w-5 h-5 text-indigo-300" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="font-display font-bold text-sm text-white uppercase tracking-wider">
                        Midnight Storm
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Reflective wet tarmac, rain streaks, city neon reflections & sheet lightning
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="tod-sunset"
                    onClick={() => onSetTimeOfDay('sunset')}
                    className={`p-3.5 text-left rounded border transition-all cursor-pointer flex items-center gap-3 ${
                      timeOfDay === 'sunset'
                        ? 'bg-amber-500/20 border-amber-400/80 shadow-[0_0_15px_rgba(245,158,11,0.2)]'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="w-9 h-9 rounded bg-amber-500/20 border border-amber-400/35 flex items-center justify-center shrink-0">
                      <Sunset className="w-5 h-5 text-amber-300" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="font-display font-bold text-sm text-white uppercase tracking-wider">
                        Golden Sunset
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Warm amber horizon, clear dry dusk tarmac & glowing sunset sky
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Highway Traffic Mode */}
              <div className="border-t border-white/10 pt-4">
                <label className="block text-xs font-semibold tracking-wider text-slate-300 uppercase mb-2.5">
                  Highway Traffic Mode
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    data-testid="settings-traffic-one-way"
                    onClick={() => onSetTrafficMode('one_way')}
                    className={`p-3.5 text-left rounded border transition-all cursor-pointer flex items-center gap-3 ${
                      trafficMode === 'one_way'
                        ? 'bg-sky-500/20 border-sky-400/80 shadow-[0_0_15px_rgba(56,189,248,0.2)]'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="w-9 h-9 rounded bg-sky-500/20 border border-sky-400/35 flex items-center justify-center shrink-0 font-display font-bold text-xs text-sky-300">
                      1W
                    </div>
                    <div>
                      <div className="font-display font-bold text-sm text-white uppercase tracking-wider">
                        One-Way Expressway
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        All 4 lanes flow forward for clean high-speed weaving
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="settings-traffic-two-way"
                    onClick={() => onSetTrafficMode('two_way')}
                    className={`p-3.5 text-left rounded border transition-all cursor-pointer flex items-center gap-3 ${
                      trafficMode === 'two_way'
                        ? 'bg-amber-500/20 border-amber-400/80 shadow-[0_0_15px_rgba(245,158,11,0.22)]'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="w-9 h-9 rounded bg-amber-500/20 border border-amber-400/35 flex items-center justify-center shrink-0">
                      <ArrowUpDown className="w-5 h-5 text-amber-300" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="font-display font-bold text-sm text-white uppercase tracking-wider">
                        Two-Way Oncoming · 2×
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Left 2 lanes carry oncoming xenon traffic for 2× head-on bonuses
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Hypercar Paint */}
              <div className="border-t border-white/10 pt-4">
                <label className="block text-xs font-semibold tracking-wider text-slate-300 uppercase mb-2.5">
                  Automotive Paint Finish
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {CAR_COLORS.map((c) => {
                    const active = carColor === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onSetCarColor(c.id)}
                        className={`p-2.5 rounded border transition-all cursor-pointer flex items-center gap-2.5 ${
                          active
                            ? 'bg-white/10 border-white/60 shadow-[0_0_12px_rgba(255,255,255,0.2)]'
                            : 'bg-white/[0.03] border-white/10 hover:border-white/25 hover:bg-white/[0.06]'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded-full border border-white/40 shrink-0"
                          style={{ backgroundColor: c.hex }}
                        />
                        <span className="font-display font-medium text-xs text-slate-200 truncate">
                          {c.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {activeTab === 'audio_hud' && (
            <>
              {/* Audio Settings */}
              <div>
                <label className="block text-xs font-semibold tracking-wider text-slate-300 uppercase mb-2.5">
                  Audio & Sound Effects
                </label>
                <div className="p-4 rounded border border-white/10 bg-white/[0.02] flex flex-col gap-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded bg-white/[0.06] border border-white/10 flex items-center justify-center shrink-0">
                        {muted ? (
                          <VolumeX className="w-5 h-5 text-rose-300" aria-hidden="true" />
                        ) : (
                          <Volume2 className="w-5 h-5 text-emerald-300" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-display font-bold text-sm text-white uppercase tracking-wider">
                          Master Sound &amp; Effects
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          Engine roar, tires, rain, nitrous, near-miss whooshes, crashes &amp; UI
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleMute}
                      className={`hud-chamfer-sm px-4 sm:px-5 py-2 font-display font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer shrink-0 ${
                        muted
                          ? 'bg-rose-900/40 text-rose-300 border border-rose-500/50 hover:bg-rose-900/60'
                          : 'bg-emerald-900/40 text-emerald-300 border border-emerald-500/50 hover:bg-emerald-900/60'
                      }`}
                    >
                      {muted ? 'MUTED [M]' : 'ACTIVE [M]'}
                    </button>
                  </div>

                  {/* Dedicated Non-Music SFX & Engine Volume Slider */}
                  <div className="p-3 rounded border border-emerald-400/25 bg-emerald-500/[0.05] flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <label
                          htmlFor="settings-sfx-volume-slider"
                          className="text-xs font-display font-bold tracking-wider text-white uppercase"
                        >
                          Effects &amp; Engine Volume
                        </label>
                        <span className="text-[10px] font-display font-bold tracking-wider uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/35 shrink-0">
                          Non-Music Only
                        </span>
                      </div>
                      <span
                        data-testid="sfx-volume-value"
                        className="font-mono-num text-sm font-bold text-emerald-300 tabular-nums shrink-0"
                      >
                        {`${Math.round(sfxVolume * 100)}%`}
                      </span>
                    </div>
                    <input
                      id="settings-sfx-volume-slider"
                      type="range"
                      data-testid="sfx-volume"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round(sfxVolume * 100)}
                      onChange={(e) => {
                        const pct = Number(e.target.value);
                        onSetSfxVolume(pct / 100);
                      }}
                      aria-label="Sound effects and engine volume only"
                      className="w-full h-2.5 accent-emerald-400 cursor-pointer"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-400 gap-2">
                      <span>
                        {muted
                          ? 'Master sound is muted — unmute [M] to hear engines & effects'
                          : 'Adjusts engines, weather, crashes & UI only — soundtrack stays unchanged'}
                      </span>
                      <span className="font-mono-num text-[10px] text-slate-500 shrink-0">0–100%</span>
                    </div>
                  </div>
                </div>

                {/* Midnight Max Soundtrack Playlist */}
                <div className="mt-3 p-4 rounded border border-white/10 bg-white/[0.02] flex flex-col gap-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
                        <Music className="w-5 h-5 text-amber-300" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-display font-bold text-sm text-white uppercase tracking-wider">
                          Midnight Max Soundtrack
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5 truncate">
                          {currentTrack.title} · {currentTrack.artist}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-testid="music-prev-track"
                        onClick={onPrevMusicTrack}
                        aria-label="Previous track"
                        title="Previous Track"
                        className="hud-chamfer-sm w-9 h-9 flex items-center justify-center bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-slate-200 transition-colors cursor-pointer"
                      >
                        <SkipBack className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-testid="music-next-track"
                        onClick={onNextMusicTrack}
                        aria-label="Next track"
                        title="Next Track (B)"
                        className="hud-chamfer-sm w-9 h-9 flex items-center justify-center bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-slate-200 transition-colors cursor-pointer"
                      >
                        <SkipForward className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-testid="music-toggle"
                        onClick={() => onSetMusicEnabled(!musicEnabled)}
                        className={`hud-chamfer-sm px-4 sm:px-5 py-2 font-display font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer shrink-0 ${
                          musicEnabled
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-400/60 hover:bg-amber-500/30'
                            : 'bg-white/[0.05] text-slate-400 border border-white/10 hover:bg-white/[0.1]'
                        }`}
                      >
                        {musicEnabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>

                  {/* Dedicated Music-Only Volume Slider */}
                  <div className="p-3 rounded border border-amber-400/25 bg-amber-500/[0.05] flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <label
                          htmlFor="settings-music-volume-slider"
                          className="text-xs font-display font-bold tracking-wider text-white uppercase"
                        >
                          Music Volume
                        </label>
                        <span className="text-[10px] font-display font-bold tracking-wider uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/35 shrink-0">
                          Music Only
                        </span>
                      </div>
                      <span
                        data-testid="music-volume-value"
                        className="font-mono-num text-sm font-bold text-amber-300 tabular-nums shrink-0"
                      >
                        {musicEnabled ? `${Math.round(musicVolume * 100)}%` : '0%'}
                      </span>
                    </div>
                    <input
                      id="settings-music-volume-slider"
                      type="range"
                      data-testid="music-volume"
                      min={0}
                      max={100}
                      step={1}
                      value={musicEnabled ? Math.round(musicVolume * 100) : 0}
                      onChange={(e) => {
                        const pct = Number(e.target.value);
                        const nextVol = pct / 100;
                        if (pct > 0 && !musicEnabled) {
                          onSetMusicEnabled(true);
                        }
                        onSetMusicVolume(nextVol);
                      }}
                      aria-label="Music volume only"
                      className="w-full h-2.5 accent-amber-400 cursor-pointer"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-400 gap-2">
                      <span>
                        {muted
                          ? 'Master sound is muted — unmute [M] to hear music'
                          : 'Adjusts soundtrack only — engine & sound effects stay unchanged'}
                      </span>
                      <span className="font-mono-num text-[10px] text-slate-500 shrink-0">0–100%</span>
                    </div>
                  </div>

                  {/* Tracklist selector */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-white/8" data-testid="music-tracklist">
                    {SOUNDTRACK_PLAYLIST.map((track, idx) => {
                      const isActive = idx === activeTrackIdx;
                      return (
                        <button
                          key={track.id}
                          type="button"
                          data-testid={`music-track-${idx}`}
                          aria-pressed={isActive}
                          onClick={() => onSelectMusicTrack(idx)}
                          className={`px-3 py-2 rounded border text-left cursor-pointer flex items-center justify-between gap-2 min-w-0 ${
                            isActive
                              ? 'bg-amber-500/15 border-amber-400/55 text-white'
                              : 'bg-white/[0.02] border-white/8 text-slate-300 hover:bg-white/[0.06] hover:text-white'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">
                              <span className="font-mono-num text-[10px] text-amber-300/80 mr-1.5">
                                0{idx + 1}
                              </span>
                              {track.title}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">{track.artist}</div>
                          </div>
                          {isActive && (
                            <span className="text-[10px] font-display font-bold tracking-wider uppercase text-amber-300 shrink-0">
                              {musicEnabled && !muted && musicVolume > 0 ? 'PLAYING' : 'SELECTED'}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* HUD Readout */}
              <div className="border-t border-white/10 pt-4">
                <label className="block text-xs font-semibold tracking-wider text-slate-300 uppercase mb-2.5">
                  Telemetry & HUD Display
                </label>
                <div className="p-4 rounded border border-white/10 bg-white/[0.02] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded bg-white/[0.06] border border-white/10 flex items-center justify-center shrink-0">
                      <Gauge className="w-5 h-5 text-sky-300" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="font-display font-bold text-sm text-white uppercase tracking-wider">
                        FPS & Frame-Time Telemetry
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        Live 60Hz frame counter and rendering latency monitor in upper-left corner
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleFps}
                    className={`hud-chamfer-sm px-4 sm:px-5 py-2 font-display font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer shrink-0 ${
                      showFps
                        ? 'bg-sky-900/40 text-sky-300 border border-sky-500/50 hover:bg-sky-900/60'
                        : 'bg-white/[0.05] text-slate-400 border border-white/10 hover:bg-white/[0.1]'
                    }`}
                  >
                    {showFps ? 'VISIBLE [F]' : 'HIDDEN [F]'}
                  </button>
                </div>
              </div>
            </>
          )}

          {activeTab === 'controls' && (
            <>
              {/* Camera Perspective */}
              <div>
                <label className="block text-xs font-semibold tracking-wider text-slate-300 uppercase mb-2.5">
                  Default Camera Perspective [C]
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {CAMERAS.map((cam) => {
                    const active = cameraMode === cam.id;
                    return (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => onSetCameraMode(cam.id)}
                        className={`p-3 text-left rounded border transition-all cursor-pointer ${
                          active
                            ? 'bg-amber-500/15 border-amber-400/80 shadow-[0_0_12px_rgba(245,158,11,0.2)]'
                            : 'bg-white/[0.03] border-white/10 hover:border-white/25 hover:bg-white/[0.06]'
                        }`}
                      >
                        <div
                          className={`font-display font-bold text-xs uppercase tracking-wider ${
                            active ? 'text-amber-300' : 'text-slate-200'
                          }`}
                        >
                          {cam.label}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-1 leading-normal">
                          {cam.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Mobile Touch Controls */}
              <div className="border-t border-white/10 pt-4">
                <label className="block text-xs font-semibold tracking-wider text-slate-300 uppercase mb-2.5">
                  Mobile Touch Controls
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    data-testid="touch-mode-drag"
                    onClick={() => onSetTouchControlMode('drag')}
                    className={`p-3.5 text-left rounded border transition-all cursor-pointer flex items-center gap-3 ${
                      touchControlMode === 'drag'
                        ? 'bg-sky-500/20 border-sky-400/80 shadow-[0_0_15px_rgba(56,189,248,0.2)]'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="w-9 h-9 rounded bg-sky-500/20 border border-sky-400/35 flex items-center justify-center shrink-0">
                      <Hand className="w-5 h-5 text-sky-300" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="font-display font-bold text-sm text-white uppercase tracking-wider">
                        Thumb Drag
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Slide anywhere on the road to steer smoothly with dedicated BRK &amp; NOS pedals
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="touch-mode-buttons"
                    onClick={() => onSetTouchControlMode('buttons')}
                    className={`p-3.5 text-left rounded border transition-all cursor-pointer flex items-center gap-3 ${
                      touchControlMode === 'buttons'
                        ? 'bg-amber-500/20 border-amber-400/80 shadow-[0_0_15px_rgba(245,158,11,0.22)]'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="w-9 h-9 rounded bg-amber-500/20 border border-amber-400/35 flex items-center justify-center shrink-0">
                      <Smartphone className="w-5 h-5 text-amber-300" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="font-display font-bold text-sm text-white uppercase tracking-wider">
                        Steer Pedals
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Classic left-thumb ◄ / ► steering pedals with right-thumb BRK &amp; NOS
                      </div>
                    </div>
                  </button>
                </div>

                {/* Drag Steering Sensitivity Slider */}
                <div className="mt-3 p-3.5 rounded border border-white/10 bg-white/[0.02] flex items-center gap-3">
                  <span className="text-[11px] font-semibold tracking-wider text-slate-300 uppercase shrink-0">
                    Drag Sensitivity
                  </span>
                  <input
                    type="range"
                    data-testid="touch-sensitivity-slider"
                    min={60}
                    max={180}
                    step={5}
                    value={Math.round(touchSensitivity * 100)}
                    disabled={touchControlMode !== 'drag'}
                    onChange={(e) => onSetTouchSensitivity(Number(e.target.value) / 100)}
                    aria-label="Touch drag steering sensitivity"
                    className="flex-1 accent-sky-400 cursor-pointer disabled:opacity-40"
                  />
                  <span className="font-mono-num text-xs font-semibold text-sky-300 w-11 text-right tabular-nums">
                    {Math.round(touchSensitivity * 100)}%
                  </span>
                </div>
              </div>

              {/* Keybindings Reference */}
              <div className="border-t border-white/10 pt-4">
                <label className="block text-xs font-semibold tracking-wider text-slate-300 uppercase mb-2.5">
                  Controls Guide
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="p-3 bg-white/[0.02] border border-white/8 rounded flex items-center justify-between gap-2">
                    <span className="text-slate-300">Touch Steering</span>
                    <span className="font-mono text-sky-300 font-semibold text-right">
                      {touchControlMode === 'drag' ? 'Slide Road' : '◄ / ► Pedals'}
                    </span>
                  </div>
                  <div className="p-3 bg-white/[0.02] border border-white/8 rounded flex items-center justify-between gap-2">
                    <span className="text-slate-300">Touch Boost / Brake</span>
                    <span className="font-mono text-amber-300 font-semibold text-right">NOS / BRK Pads</span>
                  </div>
                  <div className="p-3 bg-white/[0.02] border border-white/8 rounded flex items-center justify-between gap-2">
                    <span className="text-slate-300">Desktop Steering</span>
                    <span className="font-mono text-amber-300 font-semibold">Mouse or A / D</span>
                  </div>
                  <div className="p-3 bg-white/[0.02] border border-white/8 rounded flex items-center justify-between gap-2">
                    <span className="text-slate-300">Nitrous Boost</span>
                    <span className="font-mono text-amber-300 font-semibold">Space / W / Click</span>
                  </div>
                  <div className="p-3 bg-white/[0.02] border border-white/8 rounded flex items-center justify-between gap-2">
                    <span className="text-slate-300">Tactical Brake</span>
                    <span className="font-mono text-rose-400 font-semibold">Hold S or ↓</span>
                  </div>
                  <div className="p-3 bg-white/[0.02] border border-white/8 rounded flex items-center justify-between gap-2">
                    <span className="text-slate-300">Slipstream Slingshot</span>
                    <span className="font-mono text-emerald-300 font-semibold">Draft &amp; Pull Out</span>
                  </div>
                  <div className="p-3 bg-white/[0.02] border border-white/8 rounded flex items-center justify-between gap-2">
                    <span className="text-slate-300">Switch Camera</span>
                    <span className="font-mono text-sky-300 font-semibold">C</span>
                  </div>
                  <div className="p-3 bg-white/[0.02] border border-white/8 rounded flex items-center justify-between gap-2">
                    <span className="text-slate-300">Pause Game</span>
                    <span className="font-mono text-sky-300 font-semibold">P or Esc</span>
                  </div>
                  <div className="p-3 bg-white/[0.02] border border-white/8 rounded flex items-center justify-between gap-2">
                    <span className="text-slate-300">Focus HUD</span>
                    <span className="font-mono text-sky-300 font-semibold">H</span>
                  </div>
                  <div className="p-3 bg-white/[0.02] border border-white/8 rounded flex items-center justify-between gap-2">
                    <span className="text-slate-300">Music / Skip / Mute</span>
                    <span className="font-mono text-sky-300 font-semibold">N / B / M</span>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-3.5 border-t border-white/10 bg-black/40">
          <span className="text-xs text-slate-400 hidden sm:inline">
            Press <kbd className="px-1.5 py-0.5 bg-white/10 rounded text-[11px] font-mono text-slate-300">Esc</kbd> or click outside to save &amp; close
          </span>
          <span className="text-xs text-slate-400 sm:hidden">Saved automatically</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="hud-chamfer-sm min-h-[42px] px-5 sm:px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-black font-display font-bold text-xs tracking-[0.16em] uppercase transition-colors cursor-pointer shadow-[0_4px_16px_rgba(245,158,11,0.35)] shrink-0"
          >
            Apply &amp; Close
          </button>
        </div>
      </div>
    </div>
  );
};
