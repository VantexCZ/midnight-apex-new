export interface AdaptiveMusicTelemetry {
  playing: boolean;
  paused: boolean;
  speedKmh: number;
  nitrousActive: boolean;
  overdrive: boolean;
  inOncomingLane: boolean;
  rivalActive: boolean;
  inTunnel: boolean;
}

const MIDI_D1 = 26;
const MIDI_D2 = 38;

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// 4-bar (64 sixteenth-note) D-minor dark nocturnal cyber-synth chord roots: Dm -> Bb -> C -> Am
const PROGRESSION_OFFSETS = [0, 0, -4, -4, -2, -2, -5, -5] as const;

// D-minor pentatonic + 9th arpeggio step intervals (semitones above chord root)
const ARP_PATTERN = [0, 7, 12, 15, 19, 15, 12, 7, 0, 10, 12, 14, 19, 14, 12, 10] as const;

// Aggressive Overdrive / Rival octave lead motif (null = rest)
const LEAD_MOTIF: Array<number | null> = [
  12, null, 15, null, 19, null, 17, 15,
  14, null, 12, null, 10, null, 12, null,
  12, null, 15, 19, 24, null, 22, 19,
  17, null, 15, null, 14, null, 12, null,
];

/**
 * Pure procedural Web Audio 16th-note lookahead synthesizer for MIDNIGHT APEX.
 * Zero external audio assets — dynamically blends 4 nocturnal dark-synth stems
 * driven by speed, Nitrous, Oncoming risk, Apex Overdrive, Rival duels, and tunnel acoustics.
 */
export class AdaptiveMusicEngine {
  private ctx: AudioContext;
  private noiseBuffer: AudioBuffer;
  private musicBus: GainNode;
  private musicFilter: BiquadFilterNode;
  private masterGain: GainNode;

  private enabled = true;
  private userVolume = 0.55;
  private schedulerId: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private disposed = false;

  // Smoothed musical intensity states (0..1)
  private currentBpm = 124;
  private grooveLevel = 0;
  private arpLevel = 0;
  private leadLevel = 0;
  private telemetry: AdaptiveMusicTelemetry = {
    playing: false,
    paused: false,
    speedKmh: 160,
    nitrousActive: false,
    overdrive: false,
    inOncomingLane: false,
    rivalActive: false,
    inTunnel: false,
  };

  constructor(ctx: AudioContext, destination: AudioNode, noiseBuffer: AudioBuffer) {
    this.ctx = ctx;
    this.noiseBuffer = noiseBuffer;

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.9;

    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 1100;
    this.musicFilter.Q.value = 0.8;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;

    this.musicBus.connect(this.musicFilter);
    this.musicFilter.connect(this.masterGain);
    this.masterGain.connect(destination);

    this.nextStepTime = ctx.currentTime + 0.06;
    this.startScheduler();
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.syncOutputMix();
  }

  public setVolume(volume: number): void {
    this.userVolume = Math.max(0, Math.min(1, volume));
    this.syncOutputMix();
  }

  public update(telemetry: AdaptiveMusicTelemetry): void {
    this.telemetry = telemetry;
    if (this.disposed) return;

    const playing = telemetry.playing && !telemetry.paused;
    const speedNorm = Math.max(0, Math.min(1, (telemetry.speedKmh - 165) / 170));

    const targetGroove = playing
      ? Math.max(0, Math.min(1, (telemetry.speedKmh - 170) / 65))
      : 0;
    const targetArp = playing
      ? Math.max(
          0,
          Math.min(
            1,
            (telemetry.speedKmh - 245) / 70 +
              (telemetry.nitrousActive ? 0.55 : 0) +
              (telemetry.inOncomingLane ? 0.48 : 0),
          ),
        )
      : 0;
    const targetLead = playing && (telemetry.overdrive || telemetry.rivalActive) ? 1 : 0;

    // Smooth layer transitions so stems breathe organically without abrupt pops
    this.grooveLevel += (targetGroove - this.grooveLevel) * 0.14;
    this.arpLevel += (targetArp - this.arpLevel) * 0.14;
    this.leadLevel += (targetLead - this.leadLevel) * 0.12;

    const targetBpm = playing
      ? 124 +
        speedNorm * 6 +
        (telemetry.overdrive ? 4.5 : 0) +
        (telemetry.rivalActive ? 3.0 : 0) +
        (telemetry.inOncomingLane ? 2.5 : 0)
      : 118;
    this.currentBpm += (targetBpm - this.currentBpm) * 0.08;

    this.syncOutputMix();
  }

  private syncOutputMix(): void {
    if (this.disposed || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const t = this.telemetry;

    const stateGainScale = !this.enabled
      ? 0
      : t.paused
        ? 0.28
        : t.playing
          ? 0.42
          : 0.24; // Warm ambient title cruise pulse
    this.masterGain.gain.setTargetAtTime(this.userVolume * stateGainScale, now, 0.09);

    let targetCutoff = 13500;
    let targetQ = 0.7;
    if (!t.playing || t.paused) {
      targetCutoff = 980;
      targetQ = 0.9;
    } else if (t.inTunnel) {
      targetCutoff = 1950;
      targetQ = 2.6;
    } else {
      targetCutoff = 4200 + this.grooveLevel * 3200 + this.arpLevel * 4800 + this.leadLevel * 2200;
      targetQ = 0.8 + (t.nitrousActive ? 0.8 : 0);
    }
    this.musicFilter.frequency.setTargetAtTime(targetCutoff, now, 0.1);
    this.musicFilter.Q.setTargetAtTime(targetQ, now, 0.1);
  }

  private startScheduler(): void {
    if (typeof window === 'undefined' || this.schedulerId !== null) return;
    this.schedulerId = window.setInterval(() => this.schedulerTick(), 35);
  }

  private schedulerTick(): void {
    if (this.disposed || this.ctx.state !== 'running') return;
    if (!this.enabled || this.userVolume <= 0.005) {
      this.nextStepTime = this.ctx.currentTime + 0.08;
      return;
    }

    const now = this.ctx.currentTime;
    if (this.nextStepTime < now - 0.15) {
      this.nextStepTime = now + 0.04;
    }

    const lookaheadSec = 0.115;
    while (this.nextStepTime < now + lookaheadSec) {
      this.scheduleStep(this.stepIndex, this.nextStepTime);
      const sixteenthSec = 60 / this.currentBpm / 4;
      this.nextStepTime += sixteenthSec;
      this.stepIndex = (this.stepIndex + 1) % 64;
    }
  }

  private scheduleStep(step: number, time: number): void {
    const barHalf = Math.floor(step / 8) % PROGRESSION_OFFSETS.length;
    const rootOffset = PROGRESSION_OFFSETS[barHalf];
    const stepInBar = step % 16;
    const sixteenth = 60 / this.currentBpm / 4;
    const playing = this.telemetry.playing && !this.telemetry.paused;

    // --- STEM 1: Nocturnal D-minor rolling bassline + warm atmospheric pad ---
    if (playing) {
      // Driving 8th-note rolling octave synth bass
      if (step % 2 === 0) {
        const octaveLift = stepInBar % 4 === 2 ? 12 : 0;
        const bassHz = midiToHz(MIDI_D1 + rootOffset + octaveLift);
        this.triggerBassNote(bassHz, time, sixteenth * 1.7, stepInBar % 4 === 0 ? 0.34 : 0.24);
      }
    } else {
      // Title / paused: deep nocturnal pulsing sub on quarter beats
      if (stepInBar % 4 === 0) {
        const bassHz = midiToHz(MIDI_D1 + rootOffset);
        this.triggerBassNote(bassHz, time, sixteenth * 3.4, 0.26);
      }
    }

    // Warm dark pad swell at the start of every 2-bar chord change
    if (step % 16 === 0) {
      const chordRoot = MIDI_D2 + rootOffset;
      this.triggerPadChord([chordRoot, chordRoot + 7, chordRoot + 15], time, sixteenth * 15.2, playing ? 0.085 : 0.11);
    }

    // --- STEM 2: Driving Groove (Kick, Snare/Clap, 16th Hi-hats) ---
    if (this.grooveLevel > 0.04) {
      const g = this.grooveLevel;
      if (stepInBar % 4 === 0) {
        this.triggerKick(time, 0.42 * g);
      }
      if (stepInBar === 4 || stepInBar === 12) {
        this.triggerSnare(time, 0.24 * g);
      }
      if (stepInBar % 2 === 1 || (g > 0.55 && stepInBar % 4 === 2)) {
        const accent = stepInBar % 4 === 2 ? 1.15 : 0.65;
        this.triggerHiHat(time, 0.095 * g * accent, stepInBar % 4 === 2 ? 0.055 : 0.028);
      }
    }

    // --- STEM 3: High-Speed / NOS / Oncoming 16th Cyber Arpeggio ---
    if (this.arpLevel > 0.05) {
      const interval = ARP_PATTERN[stepInBar];
      const arpHz = midiToHz(MIDI_D2 + rootOffset + interval);
      const accent = stepInBar % 4 === 0 ? 1.2 : 0.85;
      this.triggerArpNote(arpHz, time, sixteenth * 0.85, 0.145 * this.arpLevel * accent);
    }

    // --- STEM 4: Apex Overdrive / Rival Duel Aggressive Saw Lead ---
    if (this.leadLevel > 0.05) {
      const motifStep = LEAD_MOTIF[step % LEAD_MOTIF.length];
      if (motifStep !== null) {
        const leadHz = midiToHz(MIDI_D2 + rootOffset + motifStep);
        this.triggerLeadNote(leadHz, time, sixteenth * 1.8, 0.14 * this.leadLevel);
      }
    }
  }

  private triggerBassNote(freq: number, time: number, dur: number, level: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq * 0.5, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(640 + this.arpLevel * 420, time);
    filter.frequency.exponentialRampToValueAtTime(160, time + dur);
    filter.Q.value = 2.8;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    const subGain = this.ctx.createGain();
    subGain.gain.value = 0.55;

    osc.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus);

    osc.start(time);
    sub.start(time);
    osc.stop(time + dur + 0.02);
    sub.stop(time + dur + 0.02);
  }

  private triggerPadChord(midis: number[], time: number, dur: number, level: number): void {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1250, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.35);
    gain.gain.setValueAtTime(level * 0.85, time + dur * 0.72);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    filter.connect(gain);
    gain.connect(this.musicBus);

    for (const midi of midis) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToHz(midi), time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + dur + 0.04);
    }
  }

  private triggerKick(time: number, level: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(138, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.095);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);

    osc.connect(gain);
    gain.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + 0.24);
  }

  private triggerSnare(time: number, level: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1950, time);
    bp.Q.value = 1.1;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.musicBus);
    src.start(time);
    src.stop(time + 0.15);

    // Subtle body thump
    const body = this.ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(210, time);
    body.frequency.exponentialRampToValueAtTime(110, time + 0.07);
    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(level * 0.45, time);
    bGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.08);
    body.connect(bGain);
    bGain.connect(this.musicBus);
    body.start(time);
    body.stop(time + 0.09);
  }

  private triggerHiHat(time: number, level: number, dur: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(7600, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.musicBus);
    src.start(time);
    src.stop(time + dur + 0.01);
  }

  private triggerArpNote(freq: number, time: number, dur: number, level: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const peakCut = this.telemetry.inOncomingLane ? 3600 : 2500;
    filter.frequency.setValueAtTime(peakCut, time);
    filter.frequency.exponentialRampToValueAtTime(520, time + dur);
    filter.Q.value = 3.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private triggerLeadNote(freq: number, time: number, dur: number, level: number): void {
    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, time);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(freq * 1.005, time); // subtle chorus detune

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(4200, time);
    filter.frequency.exponentialRampToValueAtTime(1100, time + dur);
    filter.Q.value = 2.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + dur + 0.02);
    osc2.stop(time + dur + 0.02);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    try {
      this.musicBus.disconnect();
      this.musicFilter.disconnect();
      this.masterGain.disconnect();
    } catch {
      // Ignore already-disconnected AudioNode errors
    }
  }
}
