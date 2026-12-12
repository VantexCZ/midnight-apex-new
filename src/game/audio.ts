import { AdaptiveMusicEngine, normalizeTrackIndex } from './music';
import type { CarId, NearMissTier } from './types';

// A cycle spans two exhaust pulses. Odd harmonics emphasize uneven firing.
const voices = {
  apex_gtr:         { peak: 345, intake: 3, bass: 0.56, spectrum: [0.34, 1, 0.24, 0.62, 0.13, 0.39, 0.1, 0.22] },
  phantom_hyperion: { peak: 405, intake: 4, bass: 0.42, spectrum: [0.18, 1, 0.12, 0.44, 0.21, 0.65, 0.1, 0.32] },
  titan_vulcan:     { peak: 265, intake: 2, bass: 0.85, spectrum: [0.78, 1, 0.55, 0.48, 0.29, 0.21, 0.1, 0.08] },
  spectre_v12:      { peak: 520, intake: 3, bass: 0.32, spectrum: [0.09, 1, 0.06, 0.67, 0.04, 0.23, 0.02, 0.12] },
  valkyrie_xr:      { peak: 465, intake: 5, bass: 0.39, spectrum: [0.22, 1, 0.38, 0.36, 0.12, 0.46, 0.1, 0.39] },
} satisfies Record<CarId, { peak: number; intake: number; bass: number; spectrum: number[] }>;

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicOutGain: GainNode | null = null;
  private musicLimiter: DynamicsCompressorNode | null = null;
  private music: AdaptiveMusicEngine | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private activeVoice?: CarId;
  private bassGain?: GainNode;
  private intakeGain?: GainNode;
  private reflections?: GainNode;
  private wind?: GainNode;
  private boosting = false;
  private rainGain: GainNode | null = null;
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private nosGain: GainNode | null = null;
  private scrapeGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private sfxVolume = 0.85;
  private musicEnabled = true;
  private musicVolume = 0.85;
  private musicTrackIndex = 0;
  private onTrackChange?: (index: number) => void;
  private initialized = false;
  private paused = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public getMusicVolume(): number {
    return this.musicVolume;
  }

  public getMusicTrackIndex(): number {
    return this.music?.getTrackIndex() ?? this.musicTrackIndex;
  }

  public setOnMusicTrackChange(cb?: (index: number) => void): void {
    this.onTrackChange = cb;
    this.music?.setOnTrackChange((idx) => {
      this.musicTrackIndex = idx;
      this.onTrackChange?.(idx);
    });
  }

  public setSfxVolume(volume: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.85));
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(this.getEffectiveSfxMasterGain(), now, 0.035);
    }
  }

  private getEffectiveSfxMasterGain(): number {
    return this.muted ? 0 : 0.82 * this.sfxVolume;
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    this.music?.setEnabled(enabled);
  }

  public setMusicVolume(volume: number): void {
    this.musicVolume = Math.max(0, Math.min(1, volume));
    this.music?.setVolume(this.musicVolume);
  }

  public nextMusicTrack(): number {
    if (this.music) {
      this.musicTrackIndex = this.music.nextTrack();
    } else {
      this.musicTrackIndex = normalizeTrackIndex(this.musicTrackIndex + 1);
      this.onTrackChange?.(this.musicTrackIndex);
    }
    return this.musicTrackIndex;
  }

  public prevMusicTrack(): number {
    if (this.music) {
      this.musicTrackIndex = this.music.prevTrack();
    } else {
      this.musicTrackIndex = normalizeTrackIndex(this.musicTrackIndex - 1);
      this.onTrackChange?.(this.musicTrackIndex);
    }
    return this.musicTrackIndex;
  }

  public selectMusicTrack(index: number): number {
    if (this.music) {
      this.musicTrackIndex = this.music.selectTrack(index, true);
    } else {
      const nextIdx = normalizeTrackIndex(index);
      const changed = nextIdx !== this.musicTrackIndex;
      this.musicTrackIndex = nextIdx;
      if (changed) {
        this.onTrackChange?.(this.musicTrackIndex);
      }
    }
    return this.musicTrackIndex;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.initialized) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      try {
        this.ctx = new AudioCtx();
        this.setupGraph(this.ctx);
        this.initialized = true;
      } catch {
        return;
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx
        .resume()
        .then(() => {
          this.music?.ensurePlayback();
        })
        .catch(() => {});
    } else {
      this.music?.ensurePlayback();
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private setupGraph(ctx: AudioContext): void {
    this.noiseBuffer = this.createNoiseBuffer(ctx);

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.getEffectiveSfxMasterGain();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -9;
    compressor.knee.value = 5;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.14;
    this.masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    // Separate SFX bus so pausing silences engine/rain/tire loops while music softly ducks
    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = this.paused ? 0 : 1.0;
    this.sfxGain.connect(this.masterGain);

    // Dedicated full-headroom music output bus with gentle limiter so soundtrack hits loud & clean independently of SFX
    this.musicOutGain = ctx.createGain();
    this.musicOutGain.gain.value = this.muted ? 0 : 1.0;
    this.musicOutGain.connect(ctx.destination);

    let musicDestination: AudioNode = this.musicOutGain;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2.0;
      limiter.knee.value = 6.0;
      limiter.ratio.value = 6.0;
      limiter.attack.value = 0.004;
      limiter.release.value = 0.12;
      limiter.connect(this.musicOutGain);
      this.musicLimiter = limiter;
      musicDestination = limiter;
    }

    // MP3 playlist soundtrack routed through dedicated music output bus
    this.music = new AdaptiveMusicEngine(ctx, musicDestination, this.musicTrackIndex, (idx) => {
      this.musicTrackIndex = idx;
      this.onTrackChange?.(idx);
    });
    this.music.setEnabled(this.musicEnabled);
    this.music.setVolume(this.musicVolume);

    // 1. Multi-oscillator supercar engine voice
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 340;
    this.engineFilter.Q.value = 0.5;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;

    // Gentle soft-clipping saturation for rich automotive exhaust harmonics
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(257);
    for (let i = 0; i < curve.length; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 1.45);
    }
    shaper.curve = curve;

    this.engineOsc1 = ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 88;

    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 176;

    this.engineSub = ctx.createOscillator();
    this.engineSub.type = 'sine';
    this.engineSub.frequency.value = 44;

    this.intakeGain = ctx.createGain();
    this.bassGain = ctx.createGain();
    this.engineOsc1.connect(shaper);
    this.engineOsc2.connect(this.intakeGain).connect(shaper);
    this.engineSub.connect(this.bassGain).connect(shaper);

    shaper.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.sfxGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
    this.engineSub.start();

    // Short, asymmetric wall reflections with a damped tail.
    this.reflections = ctx.createGain();
    this.reflections.gain.value = 0;
    const wall = ctx.createBiquadFilter();
    wall.frequency.value = 1700;
    this.engineGain.connect(wall);
    wall.connect(this.reflections);
    for (const [seconds, pan, level] of [[0.033, -0.8, 0.36], [0.057, 0.8, 0.31], [0.111, 0, 0.17]]) {
      const delay = ctx.createDelay();
      delay.delayTime.value = seconds;
      const stereo = ctx.createStereoPanner();
      stereo.pan.value = pan;
      const tap = ctx.createGain();
      tap.gain.value = level;
      this.reflections.connect(delay).connect(stereo).connect(tap).connect(this.sfxGain);
    }

    this.wind = ctx.createGain();
    this.wind.gain.value = 0;
    this.wind.connect(this.sfxGain);
    for (const side of [-1, 1]) {
      const air = ctx.createBufferSource();
      air.buffer = this.noiseBuffer;
      air.loop = true;
      air.playbackRate.value = 1 + side * 0.07;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 410;
      band.Q.value = 0.55;
      const stereo = ctx.createStereoPanner();
      stereo.pan.value = side;
      air.connect(band).connect(stereo).connect(this.wind);
      air.start(0, 0.8 + side * 0.3);
    }

    // 2. Steady ambient nocturnal rain hiss
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuffer;
    rainSrc.loop = true;
    const rainHp = ctx.createBiquadFilter();
    rainHp.type = 'bandpass';
    rainHp.frequency.value = 2800;
    rainHp.Q.value = 0.65;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0.05;
    rainSrc.connect(rainHp);
    rainHp.connect(this.rainGain);
    this.rainGain.connect(this.sfxGain);
    rainSrc.start();

    // 3. Wet tire hydroplaning texture
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = this.noiseBuffer;
    tireSrc.loop = true;
    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 620;
    this.tireFilter.Q.value = 1.1;
    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0.0;
    tireSrc.connect(this.tireFilter);
    this.tireFilter.connect(this.tireGain);
    this.tireGain.connect(this.sfxGain);
    tireSrc.start(0, 0.41);

    // 4. Nitrous jet roar loop
    const nosSrc = ctx.createBufferSource();
    nosSrc.buffer = this.noiseBuffer;
    nosSrc.loop = true;
    const nosFilter = ctx.createBiquadFilter();
    nosFilter.type = 'bandpass';
    nosFilter.frequency.value = 980;
    nosFilter.Q.value = 1.6;
    this.nosGain = ctx.createGain();
    this.nosGain.gain.value = 0.0;
    nosSrc.connect(nosFilter);
    nosFilter.connect(this.nosGain);
    this.nosGain.connect(this.sfxGain);
    nosSrc.start(0, 0.82);

    // 5. Metallic guardrail scrape loop
    const scrapeSrc = ctx.createBufferSource();
    scrapeSrc.buffer = this.noiseBuffer;
    scrapeSrc.loop = true;
    const scrapeFilter = ctx.createBiquadFilter();
    scrapeFilter.type = 'bandpass';
    scrapeFilter.frequency.value = 3400;
    scrapeFilter.Q.value = 4.5;
    this.scrapeGain = ctx.createGain();
    this.scrapeGain.gain.value = 0.0;
    scrapeSrc.connect(scrapeFilter);
    scrapeFilter.connect(this.scrapeGain);
    this.scrapeGain.connect(this.sfxGain);
    scrapeSrc.start(0, 1.23);
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(this.getEffectiveSfxMasterGain(), now, 0.04);
      }
      if (this.musicOutGain) {
        this.musicOutGain.gain.setTargetAtTime(mute ? 0 : 1.0, now, 0.04);
      }
    }
  }

  public setPaused(isPaused: boolean): void {
    this.paused = isPaused;
    if (this.ctx && this.sfxGain) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.setTargetAtTime(isPaused ? 0 : 1.0, now, 0.05);
    }
  }

  public updateContinuous(params: {
    playing: boolean;
    paused?: boolean;
    speedKmh: number;
    rpm: number;
    gear: number;
    nitrousActive: boolean;
    braking?: boolean;
    slipstream?: number;
    slingshotActive?: boolean;
    carId?: CarId;
    overdrive: boolean;
    scrapeIntensity: number;
    inTunnel?: boolean;
    isSunset?: boolean;
    inOncomingLane?: boolean;
    rivalActive?: boolean;
  }): void {
    if (!this.ctx || !this.initialized || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const inTunnel = Boolean(params.inTunnel);
    const isSunset = Boolean(params.isSunset);

    this.music?.update({
      playing: params.playing,
      paused: Boolean(params.paused ?? this.paused),
      speedKmh: params.speedKmh,
      nitrousActive: params.nitrousActive,
      overdrive: params.overdrive,
      inOncomingLane: Boolean(params.inOncomingLane),
      rivalActive: Boolean(params.rivalActive),
      inTunnel,
    });

    const speedNorm = Math.max(0, Math.min(1, params.speedKmh / 380));
    const id = params.carId ?? 'apex_gtr';
    const voice = voices[id];
    if (this.activeVoice !== id) {
      const harmonics = Float32Array.of(0, ...voice.spectrum);
      this.engineOsc1?.setPeriodicWave(this.ctx.createPeriodicWave(new Float32Array(harmonics.length), harmonics));
      this.activeVoice = id;
    }

    // The simulation normalizes RPM separately in each gear. Higher gears
    // have closer ratios, so their starting pitch is closer to redline.
    const rev = Math.max(0, Math.min(1, (params.rpm - 0.28) / 0.71));
    const floor = params.gear === 1 ? 0.18 : Math.min(0.78, 0.44 + params.gear * 0.055);
    const rpm = params.playing ? floor + (1 - floor) * rev : 0.16;
    const pulse = voice.peak * rpm * (1 + 0.004 * Math.sin(now * 23));
    const boost = params.playing && params.nitrousActive;
    const load = !params.playing ? 0 : params.braking ? 0.14 : boost ? 1 : 0.72;
    this.engineOsc1?.frequency.setTargetAtTime(pulse / 2, now, 0.035);
    this.engineOsc2?.frequency.setTargetAtTime(pulse * voice.intake * 0.998, now, 0.042);
    this.engineSub?.frequency.setTargetAtTime(pulse / 4, now, 0.035);
    this.bassGain?.gain.setTargetAtTime(voice.bass, now, 0.05);
    this.intakeGain?.gain.setTargetAtTime(0.04 + rpm * load * 0.31, now, 0.05);
    this.engineFilter?.frequency.setTargetAtTime(220 + pulse * (1.4 + load * 3.6), now, 0.045);
    this.engineGain?.gain.setTargetAtTime(params.playing ? 0.09 + load * 0.081 + rpm * 0.04 : 0.024, now, 0.055);
    this.reflections?.gain.setTargetAtTime(inTunnel && params.playing ? 1 : 0, now, 0.1);
    const draft = params.slipstream ?? 0;
    this.wind?.gain.setTargetAtTime(params.playing ? speedNorm ** 2 * (0.32 - draft * 0.19) : 0, now, 0.12);
    if (boost !== this.boosting && params.playing && !this.paused && !this.muted) {
      this.burst(now, boost ? 320 : 2600, boost ? 3200 : 650, 0.32, 0.23);
    }
    this.boosting = boost;

    const targetRainVol =
      inTunnel || isSunset
        ? 0.0
        : params.playing
          ? params.overdrive
            ? 0.046
            : 0.036
          : 0.045;
    this.rainGain?.gain.setTargetAtTime(targetRainVol, now, 0.12);

    const brakeTireAdd = params.braking && params.speedKmh > 115 ? 0.12 : 0;
    const surfaceTireScale = inTunnel ? 1.15 : isSunset ? 0.68 : 1.0;
    const targetTireVol = params.playing
      ? (0.02 + speedNorm * 0.095 + brakeTireAdd) * surfaceTireScale
      : 0.015 * surfaceTireScale;
    this.tireGain?.gain.setTargetAtTime(targetTireVol, now, 0.07);
    this.tireFilter?.Q.setTargetAtTime(params.braking ? 6 : inTunnel ? 2.1 : 1.1, now, 0.08);
    this.tireFilter?.frequency.setTargetAtTime(
      (inTunnel ? 340 + speedNorm * 820 : 420 + speedNorm * 1150) +
        (params.braking ? 480 : 0) +
        (params.slipstream ?? 0) * 350,
      now,
      0.07,
    );

    const jetVol = params.playing
      ? params.nitrousActive
        ? 0.18
        : params.slingshotActive
          ? 0.11
          : (params.slipstream ?? 0) * 0.06
      : 0;
    this.nosGain?.gain.setTargetAtTime(jetVol, now, 0.06);

    this.scrapeGain?.gain.setTargetAtTime(
      params.playing ? params.scrapeIntensity * 0.22 : 0,
      now,
      0.025,
    );
  }

  private burst(time: number, from: number, to: number, duration: number, volume: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(from, time);
    filter.frequency.exponentialRampToValueAtTime(to, time + duration);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    src.connect(filter).connect(gain).connect(this.sfxGain);
    src.start(time, Math.random());
    src.stop(time + duration);
  }

  private thump(time: number, from: number, to: number, duration: number, volume: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const tone = this.ctx.createOscillator();
    tone.frequency.setValueAtTime(from, time);
    tone.frequency.exponentialRampToValueAtTime(to, time + duration);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    tone.connect(gain).connect(this.sfxGain);
    tone.start(time);
    tone.stop(time + duration);
  }

  public playGearShift(dir: 'up' | 'down'): void {
    if (!this.ctx || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    this.thump(now, 155, 54, 0.13, 0.15);
    if (dir === 'up') {
      this.burst(now, 3100, 820, 0.26, 0.17);
      this.burst(now + 0.07, 2100, 740, 0.16, 0.09);
    } else {
      this.thump(now + 0.02, 98, 225, 0.24, 0.13);
      this.burst(now, 450, 1550, 0.18, 0.15);
    }
  }

  public playBackfirePop(): void {
    if (!this.ctx || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    for (const offset of [0, 0.045 + Math.random() * 0.065]) {
      const strength = offset ? 0.48 : 1;
      this.thump(now + offset, 125, 48, 0.14, 0.17 * strength);
      this.burst(now + offset, 1450, 280, 0.11, 0.38 * strength);
    }
  }

  /** Stereo-panned Doppler air-whoosh burst on near-miss */
  public playNearMiss(side: -1 | 1, tier: NearMissTier, overdriveJustActivated: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(side * 0.75, now);
    panner.connect(this.masterGain);

    // Doppler swept bandpass air-whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const startFreq = tier === 'INSANE' ? 1900 : tier === 'RAZOR EDGE' ? 1500 : 1200;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(190, now + 0.28);
    filter.Q.value = 1.9;

    const whooshGain = this.ctx.createGain();
    const peak = tier === 'INSANE' ? 0.42 : tier === 'RAZOR EDGE' ? 0.32 : 0.22;
    whooshGain.gain.setValueAtTime(0.001, now);
    whooshGain.gain.linearRampToValueAtTime(peak, now + 0.04);
    whooshGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

    src.connect(filter);
    filter.connect(whooshGain);
    whooshGain.connect(panner);
    src.start(now);
    src.stop(now + 0.34);

    // Sub-bass pressure wave punch
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(tier === 'INSANE' ? 135 : 105, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    const punchGain = this.ctx.createGain();
    punchGain.gain.setValueAtTime(0.24, now);
    punchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(punchGain);
    punchGain.connect(panner);
    osc.start(now);
    osc.stop(now + 0.19);

    // Subtle crisp harmonic ping for escalating multiplier satisfaction
    const ping = this.ctx.createOscillator();
    ping.type = 'triangle';
    const pitch = tier === 'INSANE' ? 880 : tier === 'RAZOR EDGE' ? 660 : 520;
    ping.frequency.setValueAtTime(pitch, now);
    ping.frequency.exponentialRampToValueAtTime(pitch * 1.18, now + 0.12);
    const pingGain = this.ctx.createGain();
    pingGain.gain.setValueAtTime(0.08, now);
    pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    ping.connect(pingGain);
    pingGain.connect(this.masterGain);
    ping.start(now);
    ping.stop(now + 0.18);

    if (overdriveJustActivated) {
      const notes = [440, 659.25, 880];
      notes.forEach((freq, idx) => {
        if (!this.ctx || !this.masterGain) return;
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth';
        const f = this.ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 1800;
        const g = this.ctx.createGain();
        const t = now + idx * 0.055;
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.09, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        o.connect(f);
        f.connect(g);
        g.connect(this.masterGain);
        o.start(t);
        o.stop(t + 0.45);
      });
    }
  }

  /** Heavy layered impact + glass shatter on collision */
  public playCrash(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    this.thump(now, 132, 32, 0.65, 0.4);
    this.burst(now, 920, 160, 0.48, 0.58);
    this.burst(now + 0.095, 2100, 490, 0.38, 0.24);
    this.thump(now + 0.16, 81, 40, 0.35, 0.16);

    // High-frequency glass/metal burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1400, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.19, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.65);
  }

  /** Crisp FM chime on collecting a road coin */
  public playCoinPickup(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(987.77, now); // B5
    osc1.frequency.setValueAtTime(1318.51, now + 0.065); // E6

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(1975.53, now); // B6
    osc2.frequency.setValueAtTime(2637.02, now + 0.065); // E7

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.35);
    osc2.stop(now + 0.35);
  }

  /** Triumphant 3-note ascending arpeggio on checkpoint reached */
  public playCheckpoint(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    // Three ascending notes: C5 → E5 → G5 (major triad)
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.11;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.04, t + 0.08);

      const shimmer = this.ctx.createOscillator();
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(freq * 2, t);

      const shimmerGain = this.ctx.createGain();
      shimmerGain.gain.setValueAtTime(0.03, t);
      shimmerGain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.18, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 3200;

      osc.connect(filter);
      shimmer.connect(shimmerGain);
      filter.connect(gain);
      shimmerGain.connect(gain);
      gain.connect(this.masterGain);

      osc.start(t);
      shimmer.start(t);
      osc.stop(t + 0.45);
      shimmer.stop(t + 0.45);
    });
  }

  /** Heavy kinetic deflection boom when shield absorbs crash */
  public playShieldAbsorb(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.42);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.38, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  /** Aerodynamic slingshot surge sting when overtaking from slipstream */
  public playSlingshot(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, now);
    bp.frequency.exponentialRampToValueAtTime(2800, now + 0.22);
    bp.Q.value = 2.4;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.22, now + 0.05);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    src.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.36);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(360, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.16);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.001, now);
    oGain.gain.linearRampToValueAtTime(0.11, now + 0.02);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(oGain);
    oGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  /** Harmonic power-up shimmer when Titan Vulcan Aegis Shield recharges at 2km */
  public playShieldRecharge(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 880];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.08;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.32);
    });
  }

  /** Aggressive twin-turbo exhaust roar + Doppler air-whoosh as a Rival rockets past from behind */
  public playRivalOvertake(side: -1 | 1 = 1): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(side * 0.4, now);
    panner.pan.linearRampToValueAtTime(side * 0.85, now + 0.55);
    panner.pan.linearRampToValueAtTime(side * 0.2, now + 1.45);
    panner.connect(this.masterGain);

    // Sawtooth V12/twin-turbo Doppler scream rising then falling as rival rockets past
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(285, now + 0.65);
    osc.frequency.exponentialRampToValueAtTime(160, now + 1.45);

    const harmonic = this.ctx.createOscillator();
    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(230, now);
    harmonic.frequency.exponentialRampToValueAtTime(570, now + 0.65);
    harmonic.frequency.exponentialRampToValueAtTime(320, now + 1.45);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, now);
    lp.frequency.exponentialRampToValueAtTime(2600, now + 0.65);
    lp.frequency.exponentialRampToValueAtTime(900, now + 1.45);
    lp.Q.value = 3.6;

    const engGain = this.ctx.createGain();
    engGain.gain.setValueAtTime(0.001, now);
    engGain.gain.linearRampToValueAtTime(0.24, now + 0.55);
    engGain.gain.exponentialRampToValueAtTime(0.001, now + 1.5);

    osc.connect(lp);
    harmonic.connect(lp);
    lp.connect(engGain);
    engGain.connect(panner);
    osc.start(now);
    harmonic.start(now);
    osc.stop(now + 1.52);
    harmonic.stop(now + 1.52);

    // Turbulent Doppler air whoosh + turbo wastegate flutter
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(340, now);
    bp.frequency.exponentialRampToValueAtTime(2200, now + 0.68);
    bp.frequency.exponentialRampToValueAtTime(500, now + 1.35);
    bp.Q.value = 1.9;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.28, now + 0.62);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.38);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(panner);
    noise.start(now);
    noise.stop(now + 1.42);
  }

  /** Dramatic freeze-frame bass drop & tension chord when Rival Dossier snaps in */
  public playRivalIntroSting(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.58);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.32, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.64);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.66);

    // Dark minor-9th nocturnal tension stab
    const chord = [220, 261.63, 329.63, 493.88];
    for (const freq of chord) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.065, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.75);
    }
  }

  /** Triumphant ascending harmonic fanfare when player dominates a Rival (+150m) */
  public playRivalVictory(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880, 1108.73];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.085;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const shimmer = this.ctx.createOscillator();
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(freq * 1.5, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(0.04, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.36);

      osc.connect(g);
      shimmer.connect(sg);
      sg.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      shimmer.start(t);
      osc.stop(t + 0.55);
      shimmer.stop(t + 0.55);
    });
  }

  /** Moody descending synth sting when a Rival escapes (-150m) */
  public playRivalEscape(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const notes = [392, 311.13, 233.08];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.12;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1100;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.42);
    });
  }

  /** Crisp radar camera-shutter flash + ascending reward chime on Highway Speed Trap */
  public playSpeedTrap(passed: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    // Short high-frequency radar camera shutter click
    const shutter = this.ctx.createBufferSource();
    shutter.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(3600, now);
    hp.Q.value = 2.2;
    const sGain = this.ctx.createGain();
    sGain.gain.setValueAtTime(0.001, now);
    sGain.gain.linearRampToValueAtTime(0.18, now + 0.008);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    shutter.connect(hp);
    hp.connect(sGain);
    sGain.connect(this.masterGain);
    shutter.start(now);
    shutter.stop(now + 0.085);

    const notes = passed ? [587.33, 880, 1174.66] : [330, 261.63];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + 0.03 + idx * 0.075;
      const osc = this.ctx.createOscillator();
      osc.type = passed ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(passed ? 0.14 : 0.09, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.35);
    });
  }

  /** Crisp ascending 4-note emerald synth chord on live Highway Contract completion */
  public playMissionComplete(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 739.99, 880.0, 1174.66]; // D5 -> F#5 -> A5 -> D6
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.068;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const overtone = this.ctx.createOscillator();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2, t);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);

      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.035, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

      osc.connect(g);
      overtone.connect(og);
      og.connect(g);
      g.connect(this.masterGain);

      osc.start(t);
      overtone.start(t);
      osc.stop(t + 0.38);
      overtone.stop(t + 0.38);
    });
  }

  /** Crisp pneumatic garage ratchet + harmonic confirmation tick on Tuning upgrade / visual change */
  public playTuningConfirm(isUpgrade = true): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (this.noiseBuffer && isUpgrade) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2900, now);
      bp.Q.value = 3.2;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.12, now + 0.008);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.095);
    }

    const freqs = isUpgrade ? [523.25, 783.99] : [659.25];
    freqs.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(isUpgrade ? 0.12 : 0.07, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  public dispose(): void {
    this.music?.dispose();
    this.music = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.initialized = false;
    }
    this.masterGain = null;
    this.sfxGain = null;
    this.musicOutGain = null;
    this.musicLimiter = null;
    this.activeVoice = undefined;
    this.bassGain = this.intakeGain = this.wind = this.reflections = undefined;
    this.boosting = false;
    this.engineGain = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineSub = null;
    this.engineFilter = null;
    this.rainGain = null;
    this.tireGain = null;
    this.tireFilter = null;
    this.nosGain = null;
    this.scrapeGain = null;
    this.noiseBuffer = null;
  }
}
