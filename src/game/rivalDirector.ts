import type { RivalProfile } from './types';

export const RIVAL_TRIGGER_MILESTONES_M = [1200, 3200, 5800] as const;
export const RIVAL_REPEAT_INTERVAL_M = 3000;
export const RIVAL_PREFETCH_LEAD_METERS = 500;
export const RIVAL_APPROACH_START_Z = 26;
export const RIVAL_INTRO_STOP_Z = -14;
export const RIVAL_APPROACH_SPEED_DELTA_MS = 24;
export const RIVAL_INTRO_LOCK_SECONDS = 0.5;
export const RIVAL_WIN_GAP_METERS = 150;
export const RIVAL_LOSE_GAP_METERS = -150;

export interface RivalStoryContext {
  zoneName: string;
  biome: string;
  distanceKm: number;
  encounterIndex: number;
  playerCarName: string;
}

const VALID_HEX_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Curated offline / keyless fallback roster of midnight expressway rivals.
 * Guarantees instant zero-stutter encounters with distinctive stories and liveries.
 */
export const CURATED_FALLBACK_RIVALS: readonly Omit<RivalProfile, 'id' | 'source'>[] = [
  {
    driverName: 'KAI "GHOSTLINE" TAKAHASHI',
    crewTag: '[WANGAN SYNDICATE]',
    carTitle: 'R34 GT-R Spec-V "Nightshade"',
    accentHex: '#a855f7',
    raceTitle: 'THE BAYSIDE PINK-SLIP GRUDGE',
    whatItsAbout: 'Hold a 150m midnight lead before the bridge tollgates or forfeit street rights to the bay.',
    whyItStarted: 'Takahashi held the unbroken 3:00 AM expressway record until your telemetry tripped his crew’s speed traps last week. He swore no outsider leaves Neo-Tokyo faster than a Syndicate twin-turbo.',
    whatsBehindIt: 'High-stakes underground brokers placed a six-figure side bet that his titanium-sleeved RB26 cannot be dropped in heavy rain.',
    coinReward: 45,
    scoreReward: 18000,
  },
  {
    driverName: 'ELENA "APEX VIPER" KOVACS',
    crewTag: '[OBSIDIAN DIVISION]',
    carTitle: 'Carbon V10 Interceptor "Venom-9"',
    accentHex: '#10b981',
    raceTitle: 'PROTOCOL ZERO INTERCEPT',
    whatItsAbout: 'Outrun Kovacs across four rain-slick lanes and break her sensor lock at +150m.',
    whyItStarted: 'An experimental active-aero ECU vanished from Obsidian’s private test track three nights ago. Kovacs traced its encrypted exhaust signature straight to your chassis.',
    whatsBehindIt: 'Obsidian’s corporate test director offered her a blank check to recover the prototype telemetry before sunrise.',
    coinReward: 55,
    scoreReward: 21000,
  },
  {
    driverName: 'RENJI "REDLINE" KURODA',
    crewTag: '[CRIMSON TOUGE]',
    carTitle: 'Widebody Rotary FD3S "Kagero"',
    accentHex: '#e11d48',
    raceTitle: 'BURNING BRIDGES RUN',
    whatItsAbout: 'Drop Kuroda’s screaming triple-rotor machine by 150m without lifting off the throttle.',
    whyItStarted: 'After Crimson Touge lost their mountain pass to police blockades, Kuroda moved his entire crew onto the inner loop expressway. Taking down the fastest lone wolf is how he plans to claim the highway.',
    whatsBehindIt: 'Rival garage owners are watching live dashcam feeds to decide which crew gets exclusive race-fuel and tire supply.',
    coinReward: 60,
    scoreReward: 23500,
  },
  {
    driverName: 'MARCUS "GOLD RUSH" VANCE',
    crewTag: '[SOVEREIGN GT]',
    carTitle: 'Bi-Turbo GT Black Series "Midas"',
    accentHex: '#f59e0b',
    raceTitle: 'MIDNIGHT SOVEREIGN BOUNTY',
    whatItsAbout: 'Beat Vance to a clean +150m separation and collect the sovereign purse on the spot.',
    whyItStarted: 'Vance bankrolls the city’s invite-only midnight sprints and treats the outer ring as his private showroom. Your uninvited speed run bruised his ego in front of his inner circle.',
    whatsBehindIt: 'He is secretly testing a black-market methanol injection kit and needs a live 350 km/h rabbit to calibrate boost pressure.',
    coinReward: 70,
    scoreReward: 26000,
  },
  {
    driverName: 'SORA "CRYO" WATANABE',
    crewTag: '[ZERO KELVIN]',
    carTitle: 'Cryo-Cooled Mid-Engine V12 "Glacier"',
    accentHex: '#06b6d4',
    raceTitle: 'COLD PURSUIT EXPRESS',
    whatItsAbout: 'Shake Watanabe’s relentless slipstream assault and open a decisive 150m gap.',
    whyItStarted: 'Zero Kelvin engineers build cars specifically for wet tarmac when everyone else backs off the throttle. Watanabe claims you only look fast when traffic is light.',
    whatsBehindIt: 'Her crew is scouting one final driver for an international underground grand tour—and this duel is the unannounced audition.',
    coinReward: 65,
    scoreReward: 24500,
  },
  {
    driverName: 'DANTE "EMBER" MORETTI',
    crewTag: '[SCUDERIA NOTTE]',
    carTitle: 'Twin-Scroll V12 Corsa "Inferno"',
    accentHex: '#f97316',
    raceTitle: 'THE HARBOR TUNNEL SHOWDOWN',
    whatItsAbout: 'Out-brake, out-draft, and leave Moretti 150m behind in your wake.',
    whyItStarted: 'Moretti shipped his track-only Italian prototype through the harbor docks strictly for nocturnal top-speed runs. He saw your taillights vanish past the gantry and chased you down on sight.',
    whatsBehindIt: 'A shadowy European collector paid him to prove the chassis can dominate Tokyo’s tightest traffic gauntlet at full boost.',
    coinReward: 75,
    scoreReward: 28000,
  },
  {
    driverName: 'YUKI "NEON PULSE" SATO',
    crewTag: '[SHIBUYA PHANTOMS]',
    carTitle: 'Hybrid Aero Coupe "Pulse-X"',
    accentHex: '#ec4899',
    raceTitle: 'STATIC OVERLOAD DUEL',
    whatItsAbout: 'Survive Sato’s instant electric torque launches and stretch a 150m lead.',
    whyItStarted: 'Sato streams encrypted underground telemetry to thousands of midnight spectators across the skyline. Beating a rising legend live on feed would cement her crew as the undisputed city kings.',
    whatsBehindIt: 'An anonymous crypto-bookie doubled the payout pool the moment both cars entered the same sector.',
    coinReward: 65,
    scoreReward: 25000,
  },
  {
    driverName: 'VIKTOR "COBALT" DRAGOV',
    crewTag: '[IRON APEX]',
    carTitle: 'Armored Twin-Turbo Coupe "Valkyrie"',
    accentHex: '#38bdf8',
    raceTitle: 'LAST MAN AT 380 KM/H',
    whatItsAbout: 'Break Dragov’s iron nerve in dense traffic and pull +150m clear.',
    whyItStarted: 'A former endurance champion banned for illegal boost mapping, Dragov now hunts top-tier street racers in the dead of night. He never refuses a duel once he locks onto your rear diffuser.',
    whatsBehindIt: 'Iron Apex is settling an old garage debt—win tonight, and his crew’s seized workshop keys are handed back.',
    coinReward: 85,
    scoreReward: 30000,
  },
];

/**
 * Returns the distance (in meters) when the Nth rival encounter triggers (0-indexed).
 * Milestones: 1.2 km, 3.2 km, 5.8 km, then every +3.0 km thereafter.
 */
export function getNextRivalTriggerDistance(encountersCompleted: number): number {
  const idx = Math.max(0, Math.floor(encountersCompleted));
  if (idx < RIVAL_TRIGGER_MILESTONES_M.length) {
    return RIVAL_TRIGGER_MILESTONES_M[idx];
  }
  const extra = idx - (RIVAL_TRIGGER_MILESTONES_M.length - 1);
  return RIVAL_TRIGGER_MILESTONES_M[RIVAL_TRIGGER_MILESTONES_M.length - 1] + extra * RIVAL_REPEAT_INTERVAL_M;
}

export function pickFallbackRival(
  encounterIndex: number,
  excludeDrivers?: ReadonlySet<string>,
): RivalProfile {
  const startIdx = Math.abs(Math.floor(encounterIndex)) % CURATED_FALLBACK_RIVALS.length;
  let chosen = CURATED_FALLBACK_RIVALS[startIdx];

  if (excludeDrivers && excludeDrivers.size > 0) {
    for (let offset = 0; offset < CURATED_FALLBACK_RIVALS.length; offset++) {
      const candidate = CURATED_FALLBACK_RIVALS[(startIdx + offset) % CURATED_FALLBACK_RIVALS.length];
      if (!excludeDrivers.has(candidate.driverName)) {
        chosen = candidate;
        break;
      }
    }
  }

  return {
    ...chosen,
    id: `fallback-${encounterIndex}-${chosen.driverName.slice(0, 8)}`,
    source: 'fallback',
  };
}

/**
 * Validates and normalizes untrusted JSON returned by the Gemini storytelling endpoint.
 */
export function normalizeRivalProfile(
  raw: unknown,
  fallback: RivalProfile,
  source: 'gemini' | 'fallback' = 'gemini',
): RivalProfile {
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;

  const pickStr = (key: string, def: string, maxLen: number): string => {
    const val = obj[key];
    if (typeof val !== 'string') return def;
    const trimmed = val.trim();
    return trimmed.length >= 2 ? trimmed.slice(0, maxLen) : def;
  };

  const rawHex = typeof obj.accentHex === 'string' ? obj.accentHex.trim() : '';
  const accentHex = VALID_HEX_RE.test(rawHex) ? rawHex : fallback.accentHex;

  const rawCoins = typeof obj.coinReward === 'number' && Number.isFinite(obj.coinReward)
    ? Math.round(obj.coinReward)
    : fallback.coinReward;
  const coinReward = Math.max(40, Math.min(90, rawCoins));

  const rawScore = typeof obj.scoreReward === 'number' && Number.isFinite(obj.scoreReward)
    ? Math.round(obj.scoreReward / 500) * 500
    : fallback.scoreReward;
  const scoreReward = Math.max(15000, Math.min(30000, rawScore));

  return {
    id: `${source}-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    driverName: pickStr('driverName', fallback.driverName, 48).toUpperCase(),
    crewTag: pickStr('crewTag', fallback.crewTag, 32).toUpperCase(),
    carTitle: pickStr('carTitle', fallback.carTitle, 56),
    accentHex,
    raceTitle: pickStr('raceTitle', fallback.raceTitle, 56).toUpperCase(),
    whatItsAbout: pickStr('whatItsAbout', fallback.whatItsAbout, 220),
    whyItStarted: pickStr('whyItStarted', fallback.whyItStarted, 320),
    whatsBehindIt: pickStr('whatsBehindIt', fallback.whatsBehindIt, 240),
    coinReward,
    scoreReward,
    source,
  };
}

export type RivalStoryFetcher = (
  url: string,
  init: RequestInit,
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/**
 * Asynchronous pre-fetching Rival Story Director.
 * Communicates with the server-side Gemini endpoint (/api/rival-story) in the background
 * so gameplay NEVER blocks or stutters when a rival overtakes.
 */
export class RivalStoryDirector {
  private buffered: RivalProfile | null = null;
  private inFlight: Promise<RivalProfile> | null = null;
  private usedDrivers = new Set<string>();
  private readonly endpointUrl: string;
  private readonly fetcher: RivalStoryFetcher | null;

  constructor(options?: { endpointUrl?: string; fetcher?: RivalStoryFetcher | null }) {
    this.endpointUrl = options?.endpointUrl ?? '/api/rival-story';
    this.fetcher =
      options?.fetcher !== undefined
        ? options.fetcher
        : typeof fetch === 'function'
          ? (url, init) => fetch(url, init)
          : null;
  }

  public resetForNewRun(): void {
    this.buffered = null;
    this.inFlight = null;
    this.usedDrivers.clear();
  }

  public hasBufferedProfile(): boolean {
    return this.buffered !== null;
  }

  public peekBuffered(): RivalProfile | null {
    return this.buffered;
  }

  /**
   * Starts an asynchronous background fetch for the next rival story.
   * Safe to call repeatedly; deduplicates concurrent requests and never throws.
   */
  public prefetchNext(context: RivalStoryContext): Promise<RivalProfile> {
    if (this.buffered) {
      return Promise.resolve(this.buffered);
    }
    if (this.inFlight) {
      return this.inFlight;
    }

    const fallback = pickFallbackRival(context.encounterIndex, this.usedDrivers);

    if (!this.fetcher) {
      this.buffered = fallback;
      return Promise.resolve(fallback);
    }

    const request = (async () => {
      try {
        const res = await this.fetcher!(this.endpointUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zoneName: context.zoneName,
            biome: context.biome,
            distanceKm: context.distanceKm,
            encounterIndex: context.encounterIndex,
            playerCarName: context.playerCarName,
            excludeDrivers: Array.from(this.usedDrivers),
          }),
        });

        if (!res.ok) return fallback;

        const payload = (await res.json()) as { rival?: unknown; source?: string };
        return normalizeRivalProfile(
          payload?.rival,
          fallback,
          payload?.source === 'gemini' ? 'gemini' : 'fallback',
        );
      } catch {
        return fallback;
      }
    })().then(profile => {
      // Resetting or consuming a fallback invalidates any pending response.
      if (this.inFlight === request) {
        this.buffered = profile;
        this.inFlight = null;
      }
      return profile;
    });

    this.inFlight = request;
    return request;
  }

  /**
   * Synchronously consumes the pre-fetched rival profile (zero latency!).
   * Falls back instantly to an unused curated rival if the network request has not finished yet.
   */
  public consumeNext(context: RivalStoryContext): RivalProfile {
    const profile =
      this.buffered ?? pickFallbackRival(context.encounterIndex, this.usedDrivers);
    this.markEncountered(profile);
    return profile;
  }

  public markEncountered(profile: RivalProfile): void {
    this.buffered = null;
    this.inFlight = null;
    this.usedDrivers.add(profile.driverName);
    if (this.usedDrivers.size >= CURATED_FALLBACK_RIVALS.length) {
      // Keep only the 3 most recent drivers to allow fresh cycles in ultra-long runs
      const recent = Array.from(this.usedDrivers).slice(-3);
      this.usedDrivers = new Set(recent);
    }
  }
}
