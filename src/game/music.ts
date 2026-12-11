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

export interface SoundtrackTrack {
  id: string;
  title: string;
  artist: string;
  filename: string;
}

export const SOUNDTRACK_PLAYLIST: readonly SoundtrackTrack[] = [
  {
    id: 'midnight_max',
    title: 'Midnight Max',
    artist: 'Original Theme',
    filename: 'Midnight_Max_20756e19.mp3',
  },
  {
    id: 'cant_deny',
    title: "Can't Deny",
    artist: 'if found [NCS]',
    filename: 'if_found_-_Can_t_Deny__NCS_Release__73c38a9d.mp3',
  },
  {
    id: 'fearless_pt2',
    title: 'Fearless Pt. II',
    artist: 'Lost Sky x Chris Linton [NCS]',
    filename: 'Lost_Sky_x_Chris_Linton_-_Fearless_Pt._II__NCS_Release__283e0e4f.mp3',
  },
  {
    id: 'mortals',
    title: 'Mortals',
    artist: 'Warriyo feat. Laura Brehm [NCS]',
    filename: 'Warriyo_-_Mortals__feat._Laura_Brehm___NCS_Release__913ad8af.mp3',
  },
] as const;

/** Seconds before track end when standby deck starts preloading the next MP3. */
export const PRELOAD_LEAD_SEC = 8.0;
/** Smooth equal-power crossfade duration for automatic end-of-track transitions. */
export const AUTO_CROSSFADE_SEC = 2.6;
/** Crisp crossfade duration for manual track switches (Next / Prev / Select). */
export const MANUAL_CROSSFADE_SEC = 0.65;

export function normalizeTrackIndex(index: number, length = SOUNDTRACK_PLAYLIST.length): number {
  if (length <= 0) return 0;
  const floored = Math.floor(Number.isFinite(index) ? index : 0);
  return ((floored % length) + length) % length;
}

export function getNextTrackIndex(currentIndex: number, length = SOUNDTRACK_PLAYLIST.length): number {
  return normalizeTrackIndex(currentIndex + 1, length);
}

export function getPrevTrackIndex(currentIndex: number, length = SOUNDTRACK_PLAYLIST.length): number {
  return normalizeTrackIndex(currentIndex - 1, length);
}

export function resolveTrackUrl(filename: string, baseUrl?: string): string {
  let rawBase = baseUrl;
  if (rawBase === undefined) {
    const metaEnv = (import.meta as { env?: { BASE_URL?: string } }).env;
    rawBase =
      typeof metaEnv?.BASE_URL === 'string' && metaEnv.BASE_URL.length > 0
        ? metaEnv.BASE_URL
        : './';
  }
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const cleanFile = filename.replace(/^\/+/, '');
  return `${normalizedBase}assets/aistudio/${cleanFile}`;
}

export interface AdaptiveMusicMix {
  gain: number;
  cutoffHz: number;
  q: number;
}

/**
 * Pure adaptive mix calculation for real MP3 soundtrack playback:
 * - Full-spectrum clarity during active highway racing (up to 20 kHz open filter)
 * - Subtle energy lift during Nitrous, Apex Overdrive, Rival duels, or high speed
 * - Resonant low-pass acoustic sweep inside tunnels
 * - Soft ambient ducking on Title / Garage and Pause screens
 */
export function computeAdaptiveMusicMix(
  telemetry: AdaptiveMusicTelemetry,
  enabled: boolean,
  userVolume: number,
): AdaptiveMusicMix {
  const vol = Math.max(0, Math.min(1, Number.isFinite(userVolume) ? userVolume : 0));
  if (!enabled || vol <= 0.001) {
    return { gain: 0, cutoffHz: 1200, q: 0.707 };
  }

  if (telemetry.paused) {
    return {
      gain: vol * 0.48,
      cutoffHz: 1450,
      q: 0.82,
    };
  }

  if (!telemetry.playing) {
    return {
      gain: vol * 0.82,
      cutoffHz: 12000,
      q: 0.707,
    };
  }

  const speedNorm = Math.max(0, Math.min(1, (telemetry.speedKmh - 140) / 220));
  const energyLift =
    speedNorm * 0.06 +
    (telemetry.overdrive ? 0.08 : 0) +
    (telemetry.nitrousActive ? 0.05 : 0) +
    (telemetry.rivalActive ? 0.04 : 0);

  if (telemetry.inTunnel) {
    return {
      gain: vol * Math.min(1.12, 0.92 + energyLift * 0.6),
      cutoffHz: 2900 + speedNorm * 700,
      q: 1.45,
    };
  }

  return {
    gain: vol * Math.min(1.22, 1.0 + energyLift),
    cutoffHz: Math.min(
      20000,
      16500 + speedNorm * 2800 + (telemetry.overdrive || telemetry.nitrousActive ? 1000 : 0),
    ),
    q: 0.707,
  };
}

export type TrackProgressAction = 'none' | 'preload_next' | 'start_crossfade';

/**
 * Pure helper deciding when the active deck should preload the standby deck
 * and when it should kick off the seamless automatic crossfade into the next song.
 */
export function evaluateTrackProgress(
  currentTimeSec: number,
  durationSec: number,
  preloadLeadSec = PRELOAD_LEAD_SEC,
  crossfadeSec = AUTO_CROSSFADE_SEC,
): TrackProgressAction {
  if (!Number.isFinite(durationSec) || !Number.isFinite(currentTimeSec) || durationSec <= 0) {
    return 'none';
  }
  const remaining = durationSec - currentTimeSec;
  // Guard very short clips so we only crossfade once past the halfway mark
  const effectiveCrossfade = Math.min(crossfadeSec, durationSec * 0.35);
  const effectivePreload = Math.min(preloadLeadSec, durationSec * 0.65);

  if (remaining <= effectiveCrossfade && currentTimeSec > 0.25) {
    return 'start_crossfade';
  }
  if (remaining <= effectivePreload && currentTimeSec > 0.25) {
    return 'preload_next';
  }
  return 'none';
}

export function isAutoplayBlockedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err ? String((err as { name?: unknown }).name) : '';
  return name === 'NotAllowedError';
}

interface MusicDeck {
  id: 0 | 1;
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  gainNode: GainNode;
  directWeight: number;
  trackIndex: number;
  loadedUrl: string;
  sessionId: number;
  fadeTimerId: number | null;
  onEnded: () => void;
  onError: () => void;
  onPlaying: () => void;
  onTimeUpdate: () => void;
}

/**
 * Dual-deck (A/B) MP3 playlist soundtrack engine for MIDNIGHT MAX:
 * - Seamless Web Audio crossfading both when tracks finish automatically AND on manual skip/select
 * - Automatic standby deck preloading 8s before track end so transitions never hit dead air
 * - Monotonic transition tokens prevent stale AbortError races during rapid skipping
 * - Adaptive low-pass filter & gain bus for tunnels, pause ducking, and Overdrive lift
 */
export class AdaptiveMusicEngine {
  private ctx: AudioContext;
  private musicFilter: BiquadFilterNode;
  private masterGain: GainNode;
  private decks: [MusicDeck, MusicDeck] | null = null;
  private activeDeckId: 0 | 1 = 0;
  private usingDirectVolume = false;

  private enabled = true;
  private userVolume = 0.85;
  private trackIndex = 0;
  private disposed = false;

  /** Monotonic counter incremented on every intentional track change to ignore stale async callbacks. */
  private transitionToken = 0;
  private autoCrossfadeStartedForToken = -1;
  private preloadedNextForToken = -1;
  private awaitingUserGesture = false;
  private playAttemptPending = false;
  private consecutiveErrors = 0;
  private disablePauseTimerId: number | null = null;
  private onTrackChange?: (index: number) => void;

  // Direct-volume crossfade animation fallback (only used if MediaElementAudioSourceNode is unavailable)
  private directFadeStartMs = 0;
  private directFadeDurationMs = 0;
  private directFadeInDeck: 0 | 1 | null = null;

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

  constructor(
    ctx: AudioContext,
    destination: AudioNode,
    initialTrackIndex = 0,
    onTrackChange?: (index: number) => void,
  ) {
    this.ctx = ctx;
    this.trackIndex = normalizeTrackIndex(initialTrackIndex);
    this.onTrackChange = onTrackChange;

    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 16000;
    this.musicFilter.Q.value = 0.707;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;

    this.musicFilter.connect(this.masterGain);
    this.masterGain.connect(destination);

    if (typeof Audio !== 'undefined') {
      const deck0 = this.createDeck(0);
      const deck1 = this.createDeck(1);
      this.decks = [deck0, deck1];
      this.activeDeckId = 0;

      // Active deck starts at unity deck gain; standby deck starts silent
      deck0.gainNode.gain.value = 1;
      deck0.directWeight = 1;
      deck1.gainNode.gain.value = 0;
      deck1.directWeight = 0;

      this.loadDeckTrack(deck0, this.trackIndex, 'metadata');
    }
  }

  private createDeck(id: 0 | 1): MusicDeck {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.loop = false;
    audio.volume = 1;

    const gainNode = this.ctx.createGain();
    gainNode.gain.value = 0;
    gainNode.connect(this.musicFilter);

    let source: MediaElementAudioSourceNode | null = null;
    try {
      source = this.ctx.createMediaElementSource(audio);
      source.connect(gainNode);
    } catch {
      this.usingDirectVolume = true;
    }

    const deck: MusicDeck = {
      id,
      audio,
      source,
      gainNode,
      directWeight: 0,
      trackIndex: -1,
      loadedUrl: '',
      sessionId: 0,
      fadeTimerId: null,
      onEnded: () => this.handleDeckEnded(id),
      onError: () => this.handleDeckError(id),
      onPlaying: () => this.handleDeckPlaying(id),
      onTimeUpdate: () => this.handleDeckTimeUpdate(id),
    };

    audio.addEventListener('ended', deck.onEnded);
    audio.addEventListener('error', deck.onError);
    audio.addEventListener('playing', deck.onPlaying);
    audio.addEventListener('timeupdate', deck.onTimeUpdate);
    return deck;
  }

  private getActiveDeck(): MusicDeck | null {
    return this.decks ? this.decks[this.activeDeckId] : null;
  }

  private getStandbyDeck(): MusicDeck | null {
    return this.decks ? this.decks[this.activeDeckId === 0 ? 1 : 0] : null;
  }

  private handleDeckEnded(deckId: 0 | 1): void {
    if (this.disposed || !this.decks) return;
    // Ignore ended events from an outgoing/standby deck
    if (deckId !== this.activeDeckId) return;
    this.consecutiveErrors = 0;
    if (this.enabled) {
      this.transitionToTrack(getNextTrackIndex(this.trackIndex), true, 0.35);
    }
  }

  private handleDeckError(deckId: 0 | 1): void {
    if (this.disposed || !this.decks) return;
    if (deckId !== this.activeDeckId) return;
    const deck = this.decks[deckId];
    // Ignore spurious error events after deliberate src teardown
    if (!deck.loadedUrl) return;
    this.consecutiveErrors += 1;
    if (this.consecutiveErrors < SOUNDTRACK_PLAYLIST.length && this.enabled) {
      this.transitionToTrack(getNextTrackIndex(this.trackIndex), true, 0.25);
    }
  }

  private handleDeckPlaying(deckId: 0 | 1): void {
    if (this.disposed || !this.decks) return;
    if (deckId !== this.activeDeckId) return;
    this.consecutiveErrors = 0;
    this.awaitingUserGesture = false;
  }

  private handleDeckTimeUpdate(deckId: 0 | 1): void {
    if (this.disposed || !this.decks || !this.enabled) return;
    if (deckId !== this.activeDeckId) return;
    const deck = this.decks[deckId];
    if (deck.audio.paused) return;
    this.checkAutoTransition(deck);
  }

  private checkAutoTransition(active: MusicDeck): void {
    const action = evaluateTrackProgress(active.audio.currentTime, active.audio.duration);
    if (action === 'preload_next' && this.preloadedNextForToken !== this.transitionToken) {
      this.preloadedNextForToken = this.transitionToken;
      this.preloadStandbyNextTrack();
    } else if (
      action === 'start_crossfade' &&
      this.autoCrossfadeStartedForToken !== this.transitionToken
    ) {
      this.autoCrossfadeStartedForToken = this.transitionToken;
      this.transitionToTrack(getNextTrackIndex(this.trackIndex), true, AUTO_CROSSFADE_SEC);
    }
  }

  public getTrackIndex(): number {
    return this.trackIndex;
  }

  public getCurrentTrack(): SoundtrackTrack {
    return SOUNDTRACK_PLAYLIST[this.trackIndex] ?? SOUNDTRACK_PLAYLIST[0];
  }

  public setOnTrackChange(cb?: (index: number) => void): void {
    this.onTrackChange = cb;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.clearDisablePauseTimer();

    if (!enabled) {
      this.syncOutputMix();
      if (this.decks) {
        const pauseBoth = () => {
          if (this.enabled || !this.decks) return;
          for (const d of this.decks) {
            this.clearDeckFadeTimer(d);
            if (!d.audio.paused) {
              d.audio.pause();
            }
          }
        };
        if (typeof window !== 'undefined') {
          this.disablePauseTimerId = window.setTimeout(() => {
            this.disablePauseTimerId = null;
            pauseBoth();
          }, 220);
        } else {
          pauseBoth();
        }
      }
      return;
    }

    this.awaitingUserGesture = false;
    this.syncOutputMix();
    this.ensurePlayback();
  }

  public setVolume(volume: number): void {
    this.userVolume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0));
    this.syncOutputMix();
  }

  public nextTrack(): number {
    return this.selectTrack(getNextTrackIndex(this.trackIndex), true);
  }

  public prevTrack(): number {
    return this.selectTrack(getPrevTrackIndex(this.trackIndex), true);
  }

  public selectTrack(index: number, autoplayIfEnabled = true): number {
    return this.transitionToTrack(index, autoplayIfEnabled, MANUAL_CROSSFADE_SEC);
  }

  public ensurePlayback(): void {
    if (this.disposed || !this.enabled || !this.decks) return;
    this.awaitingUserGesture = false;
    const active = this.getActiveDeck();
    if (!active) return;

    if (!active.loadedUrl) {
      this.loadDeckTrack(active, this.trackIndex, 'auto');
    }

    if (active.audio.paused && !this.playAttemptPending) {
      // Only reset deck gains when waking up from a stopped/paused state so active crossfades stay smooth
      this.setDeckGainImmediate(active, 1);
      const standby = this.getStandbyDeck();
      if (standby && standby.audio.paused) {
        this.setDeckGainImmediate(standby, 0);
      }
      this.startDeckPlay(active, this.transitionToken, 0);
    }
    this.syncOutputMix();
  }

  public update(telemetry: AdaptiveMusicTelemetry): void {
    this.telemetry = telemetry;
    if (this.disposed) return;

    const active = this.getActiveDeck();
    if (active && this.enabled) {
      // Auto-recover playback if AudioContext is running and active deck is paused without an autoplay block
      if (
        active.audio.paused &&
        !this.playAttemptPending &&
        !this.awaitingUserGesture &&
        this.ctx.state === 'running'
      ) {
        if (active.audio.ended) {
          this.transitionToTrack(getNextTrackIndex(this.trackIndex), true, 0.35);
        } else {
          this.startDeckPlay(active, this.transitionToken, 0);
        }
      } else if (!active.audio.paused) {
        // Also check playback progress on animation frames for sub-second crossfade precision
        this.checkAutoTransition(active);
      }
    }

    this.syncOutputMix();
  }

  private preloadStandbyNextTrack(): void {
    const standby = this.getStandbyDeck();
    if (!standby || !standby.audio.paused) return;
    const nextIdx = getNextTrackIndex(this.trackIndex);
    this.loadDeckTrack(standby, nextIdx, 'auto');
  }

  private transitionToTrack(
    index: number,
    autoplayIfEnabled: boolean,
    crossfadeSec: number,
  ): number {
    const nextIdx = normalizeTrackIndex(index);
    const changed = nextIdx !== this.trackIndex;
    this.trackIndex = nextIdx;
    this.transitionToken += 1;
    const token = this.transitionToken;
    this.autoCrossfadeStartedForToken = -1;
    this.preloadedNextForToken = -1;
    this.awaitingUserGesture = false;
    this.clearDisablePauseTimer();

    if (!this.decks) {
      if (changed) this.onTrackChange?.(this.trackIndex);
      return this.trackIndex;
    }

    const outgoing = this.getActiveDeck()!;
    const incoming = this.getStandbyDeck()!;

    // If audio isn't enabled or shouldn't autoplay, prepare active deck silently without crossfade
    if (!autoplayIfEnabled || !this.enabled) {
      this.stopDeckImmediate(incoming);
      this.stopDeckImmediate(outgoing);
      this.loadDeckTrack(outgoing, this.trackIndex, 'metadata');
      this.setDeckGainImmediate(outgoing, 1);
      if (changed) this.onTrackChange?.(this.trackIndex);
      this.syncOutputMix();
      return this.trackIndex;
    }

    const outgoingWasPlaying = !outgoing.audio.paused && !outgoing.audio.ended;
    const effectiveFade = outgoingWasPlaying ? Math.max(0.15, crossfadeSec) : 0.12;

    // Cancel any leftover fade timer on the incoming deck and reuse it cleanly
    this.clearDeckFadeTimer(incoming);
    incoming.sessionId += 1;

    // Swap active deck pointer immediately so UI, ended-handlers, and rapid skips target incoming
    this.activeDeckId = incoming.id;

    // Load target track onto incoming deck (preserves buffer if standby already preloaded it!)
    const alreadyPreloaded =
      incoming.trackIndex === this.trackIndex &&
      incoming.loadedUrl === resolveTrackUrl(SOUNDTRACK_PLAYLIST[this.trackIndex].filename) &&
      incoming.audio.paused;

    if (alreadyPreloaded) {
      try {
        incoming.audio.currentTime = 0;
      } catch {
        // Ignore if not seekable yet
      }
    } else {
      this.loadDeckTrack(incoming, this.trackIndex, 'auto');
    }

    // Start incoming deck muted (0) so it fades in cleanly once audio frames start flowing
    this.setDeckGainImmediate(incoming, outgoingWasPlaying ? 0 : 1);

    // Ensure Web Audio context is awake
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    const beginCrossfade = () => {
      if (this.disposed || token !== this.transitionToken) return;
      this.runCrossfade(outgoing, incoming, effectiveFade);
    };

    this.startDeckPlay(incoming, token, effectiveFade, beginCrossfade, outgoing);

    if (changed) {
      this.onTrackChange?.(this.trackIndex);
    }
    this.syncOutputMix();
    return this.trackIndex;
  }

  private startDeckPlay(
    deck: MusicDeck,
    token: number,
    fadeSec: number,
    onStarted?: () => void,
    outgoingDeck?: MusicDeck,
  ): void {
    if (this.disposed || !this.enabled) return;
    this.playAttemptPending = true;

    let playResult: Promise<void> | undefined;
    try {
      playResult = deck.audio.play();
    } catch (err) {
      if (token === this.transitionToken) {
        this.playAttemptPending = false;
        if (isAutoplayBlockedError(err)) {
          this.awaitingUserGesture = true;
        }
      }
      return;
    }

    if (playResult && typeof playResult.then === 'function') {
      playResult
        .then(() => {
          if (this.disposed || !this.enabled || token !== this.transitionToken) {
            // A newer transition took over or music was disabled while loading: stop this stale deck
            if (!this.enabled || deck.id !== this.activeDeckId) {
              this.stopDeckImmediate(deck);
            }
            return;
          }
          this.playAttemptPending = false;
          this.awaitingUserGesture = false;
          if (onStarted) {
            onStarted();
          } else {
            this.rampDeckGain(deck, 1, Math.max(0.08, fadeSec));
          }
        })
        .catch((err) => {
          // Completely ignore stale AbortError / rejections from superseded track transitions!
          if (this.disposed || token !== this.transitionToken) {
            return;
          }
          this.playAttemptPending = false;
          if (isAutoplayBlockedError(err)) {
            this.awaitingUserGesture = true;
            // If autoplay blocked on a manual switch while outgoing was paused, keep deck ready
            if (outgoingDeck && !outgoingDeck.audio.paused) {
              this.stopDeckImmediate(outgoingDeck);
            }
            return;
          }
          // Non-autoplay transient load/abort interruption: retry once when playable if still active
          if (deck.id === this.activeDeckId && this.enabled && deck.audio.paused) {
            const retryOnce = () => {
              deck.audio.removeEventListener('canplay', retryOnce);
              if (!this.disposed && token === this.transitionToken && this.enabled && deck.audio.paused) {
                this.startDeckPlay(deck, token, fadeSec, onStarted, outgoingDeck);
              }
            };
            deck.audio.addEventListener('canplay', retryOnce, { once: true });
          }
        });
    } else {
      if (token === this.transitionToken) {
        this.playAttemptPending = false;
        this.awaitingUserGesture = false;
        if (onStarted) {
          onStarted();
        } else {
          this.setDeckGainImmediate(deck, 1);
        }
      }
    }
  }

  private runCrossfade(outgoing: MusicDeck, incoming: MusicDeck, durationSec: number): void {
    const fadeSec = Math.max(0.1, durationSec);
    this.clearDeckFadeTimer(outgoing);
    this.clearDeckFadeTimer(incoming);

    outgoing.sessionId += 1;
    const outgoingSession = outgoing.sessionId;

    if (this.usingDirectVolume) {
      incoming.directWeight = 0;
      this.directFadeStartMs = performance.now();
      this.directFadeDurationMs = fadeSec * 1000;
      this.directFadeInDeck = incoming.id;
    } else {
      this.rampDeckGain(incoming, 1, fadeSec);
      this.rampDeckGain(outgoing, 0, fadeSec);
    }

    if (typeof window !== 'undefined') {
      outgoing.fadeTimerId = window.setTimeout(() => {
        outgoing.fadeTimerId = null;
        if (this.disposed || outgoing.sessionId !== outgoingSession) return;
        if (outgoing.id === this.activeDeckId) return;
        this.stopDeckImmediate(outgoing);
      }, Math.ceil(fadeSec * 1000) + 120);
    } else {
      this.stopDeckImmediate(outgoing);
    }
  }

  private loadDeckTrack(
    deck: MusicDeck,
    index: number,
    preload: 'metadata' | 'auto',
  ): void {
    const track = SOUNDTRACK_PLAYLIST[index] ?? SOUNDTRACK_PLAYLIST[0];
    const url = resolveTrackUrl(track.filename);
    deck.trackIndex = index;
    deck.audio.preload = preload;

    if (deck.loadedUrl !== url) {
      if (!deck.audio.paused) {
        deck.audio.pause();
      }
      deck.loadedUrl = url;
      deck.audio.src = url;
      deck.audio.load();
    } else {
      try {
        deck.audio.currentTime = 0;
      } catch {
        // Ignore if metadata is not yet loaded
      }
    }
  }

  private setDeckGainImmediate(deck: MusicDeck, value: number): void {
    deck.directWeight = value;
    if (this.usingDirectVolume) return;
    const now = this.ctx.currentTime;
    deck.gainNode.gain.cancelScheduledValues(now);
    deck.gainNode.gain.setValueAtTime(value, now);
  }

  private rampDeckGain(deck: MusicDeck, targetValue: number, durationSec: number): void {
    deck.directWeight = targetValue;
    if (this.usingDirectVolume) return;
    const now = this.ctx.currentTime;
    const current = deck.gainNode.gain.value;
    deck.gainNode.gain.cancelScheduledValues(now);
    deck.gainNode.gain.setValueAtTime(current, now);
    deck.gainNode.gain.linearRampToValueAtTime(targetValue, now + Math.max(0.02, durationSec));
  }

  private stopDeckImmediate(deck: MusicDeck): void {
    this.clearDeckFadeTimer(deck);
    if (!deck.audio.paused) {
      deck.audio.pause();
    }
    try {
      if (deck.audio.readyState > 0) {
        deck.audio.currentTime = 0;
      }
    } catch {
      // Ignore seek errors on unloaded media
    }
    this.setDeckGainImmediate(deck, 0);
  }

  private syncOutputMix(): void {
    if (this.disposed) return;
    const mix = computeAdaptiveMusicMix(this.telemetry, this.enabled, this.userVolume);

    if (this.usingDirectVolume && this.decks) {
      if (this.directFadeInDeck !== null && this.directFadeDurationMs > 0) {
        const progress = Math.max(
          0,
          Math.min(1, (performance.now() - this.directFadeStartMs) / this.directFadeDurationMs),
        );
        const inDeck = this.decks[this.directFadeInDeck];
        const outDeck = this.decks[this.directFadeInDeck === 0 ? 1 : 0];
        inDeck.directWeight = progress;
        outDeck.directWeight = 1 - progress;
        if (progress >= 1) {
          this.directFadeInDeck = null;
        }
      }
      for (const d of this.decks) {
        d.audio.volume = Math.max(0, Math.min(1, mix.gain * d.directWeight));
      }
      return;
    }

    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(mix.gain, now, 0.08);
    this.musicFilter.frequency.setTargetAtTime(mix.cutoffHz, now, 0.1);
    this.musicFilter.Q.setTargetAtTime(mix.q, now, 0.1);
  }

  private clearDeckFadeTimer(deck: MusicDeck): void {
    if (deck.fadeTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(deck.fadeTimerId);
      deck.fadeTimerId = null;
    }
  }

  private clearDisablePauseTimer(): void {
    if (this.disablePauseTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.disablePauseTimerId);
      this.disablePauseTimerId = null;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.transitionToken += 1;
    this.clearDisablePauseTimer();

    if (this.decks) {
      for (const deck of this.decks) {
        this.clearDeckFadeTimer(deck);
        deck.audio.removeEventListener('ended', deck.onEnded);
        deck.audio.removeEventListener('error', deck.onError);
        deck.audio.removeEventListener('playing', deck.onPlaying);
        deck.audio.removeEventListener('timeupdate', deck.onTimeUpdate);
        deck.loadedUrl = '';
        try {
          deck.audio.pause();
          deck.audio.removeAttribute('src');
          deck.audio.load();
        } catch {
          // Ignore teardown errors
        }
        try {
          deck.source?.disconnect();
          deck.gainNode.disconnect();
        } catch {
          // Ignore already-disconnected AudioNode errors
        }
      }
      this.decks = null;
    }

    try {
      this.musicFilter.disconnect();
      this.masterGain.disconnect();
    } catch {
      // Ignore already-disconnected AudioNode errors
    }
    this.onTrackChange = undefined;
  }
}
