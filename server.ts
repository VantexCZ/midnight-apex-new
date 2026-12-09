import 'dotenv/config';
import express from 'express';
import path from 'path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const BASE_PATH = '/midnight-max';

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const RIVAL_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    driverName: {
      type: Type.STRING,
      description: 'Memorable nocturnal street racer full name with callsign in quotes, uppercase, e.g. KAI "GHOSTLINE" TAKAHASHI.',
    },
    crewTag: {
      type: Type.STRING,
      description: 'Bracketed underground racing crew tag, uppercase, e.g. [WANGAN SYNDICATE].',
    },
    carTitle: {
      type: Type.STRING,
      description: 'Custom-tuned nocturnal exotic or JDM street weapon name, e.g. Twin-Turbo R34 GT-R Spec-V "Nightshade".',
    },
    accentHex: {
      type: Type.STRING,
      description: 'Vibrant neon livery/underglow hex color string like #a855f7, #10b981, #f59e0b, #e11d48, or #06b6d4.',
    },
    raceTitle: {
      type: Type.STRING,
      description: 'Dramatic short uppercase title for this 1v1 outrun grudge match, e.g. THE BAYSIDE PINK-SLIP GRUDGE.',
    },
    whatItsAbout: {
      type: Type.STRING,
      description: '1 punchy English sentence describing the immediate high-speed outrun stakes.',
    },
    whyItStarted: {
      type: Type.STRING,
      description: '1-2 gritty English sentences explaining the rivalry backstory (betrayal, territory war, stolen prototype ECU, undefeated midnight streak).',
    },
    whatsBehindIt: {
      type: Type.STRING,
      description: '1 sharp English sentence revealing the hidden syndicate backing or secret motive behind the race.',
    },
    coinReward: {
      type: Type.INTEGER,
      description: 'Integer coin bounty between 75 and 150.',
    },
    scoreReward: {
      type: Type.INTEGER,
      description: 'Integer score bounty between 15000 and 30000.',
    },
  },
  required: [
    'driverName',
    'crewTag',
    'carTitle',
    'accentHex',
    'raceTitle',
    'whatItsAbout',
    'whyItStarted',
    'whatsBehindIt',
    'coinReward',
    'scoreReward',
  ],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const RATE_WINDOW_MS = 60_000;
  const MAX_REQUESTS_PER_WINDOW = 20;
  const MAX_TRACKED_IPS = 500;
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();

  const isRateLimited = (ip: string): boolean => {
    const now = Date.now();
    if (!rateBuckets.has(ip) && rateBuckets.size >= MAX_TRACKED_IPS) {
      for (const [key, entry] of rateBuckets) {
        if (entry.resetAt <= now) rateBuckets.delete(key);
      }
      if (rateBuckets.size >= MAX_TRACKED_IPS) {
        const oldestKey = rateBuckets.keys().next().value;
        if (oldestKey !== undefined) rateBuckets.delete(oldestKey);
      }
    }
    const existing = rateBuckets.get(ip);
    if (!existing || existing.resetAt <= now) {
      rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
      return false;
    }
    existing.count += 1;
    return existing.count > MAX_REQUESTS_PER_WINDOW;
  };

  const handleRivalStory: express.RequestHandler = async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (isRateLimited(clientIp)) {
      res.status(429).json({
        rival: null,
        source: 'fallback',
        reason: 'Rate limit exceeded.',
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(200).json({
        rival: null,
        source: 'fallback',
        reason: 'Story generation unavailable.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      zoneName?: string;
      biome?: string;
      distanceKm?: number;
      encounterIndex?: number;
      playerCarName?: string;
      excludeDrivers?: string[];
    };

    const zoneName = typeof body.zoneName === 'string' && body.zoneName.trim() ? body.zoneName.trim().slice(0, 64) : 'Neo-Tokyo Expressway';
    const biome = typeof body.biome === 'string' && body.biome.trim() ? body.biome.trim().slice(0, 32) : 'metropolis';
    const distanceKm = typeof body.distanceKm === 'number' && Number.isFinite(body.distanceKm) ? Math.max(0, body.distanceKm) : 1.2;
    const encounterIndex = typeof body.encounterIndex === 'number' && Number.isFinite(body.encounterIndex) ? Math.max(0, Math.floor(body.encounterIndex)) : 0;
    const playerCarName = typeof body.playerCarName === 'string' && body.playerCarName.trim() ? body.playerCarName.trim().slice(0, 48) : 'APEX GT-R';
    const excludeDrivers = Array.isArray(body.excludeDrivers)
      ? body.excludeDrivers
          .filter((d): d is string => typeof d === 'string')
          .map((d) => d.trim().slice(0, 64))
          .filter((d) => d.length > 0)
          .slice(0, 12)
      : [];

    const rewardTier = Math.min(4, encounterIndex);
    const minCoins = 75 + rewardTier * 15;
    const maxCoins = Math.min(150, minCoins + 25);
    const minScore = 15000 + rewardTier * 3000;
    const maxScore = Math.min(30000, minScore + 5000);

    const prompt = [
      `Invent a brand-new, cinematic midnight highway street-racing rival for an intense 1v1 outrun duel in English.`,
      `Location: ${zoneName} (biome: ${biome}), ${distanceKm.toFixed(1)} km into a rain-soaked night run.`,
      `Player vehicle: ${playerCarName}. Encounter #${encounterIndex + 1}.`,
      excludeDrivers.length > 0 ? `Do NOT reuse any of these driver names: ${excludeDrivers.join(', ')}.` : '',
      `Set coinReward between ${minCoins} and ${maxCoins}, and scoreReward between ${minScore} and ${maxScore}.`,
      `Keep every narrative field concise, atmospheric, grounded in underground expressway motorsport culture (like Wangan Midnight / Need for Speed Carbon), and written in punchy natural English.`,
    ]
      .filter(Boolean)
      .join('\n');

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => reject(new Error('Gemini request timed out')), 12000);
      });

      const response = await Promise.race([
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            systemInstruction:
              'You are the narrative director for MIDNIGHT MAX, a photorealistic rain-soaked midnight highway street-racing game. Output valid JSON strictly matching the schema.',
            responseMimeType: 'application/json',
            responseSchema: RIVAL_RESPONSE_SCHEMA,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
        timeoutPromise,
      ]);

      const rawText = response.text?.trim();
      if (!rawText) {
        res.status(200).json({ rival: null, source: 'fallback', reason: 'Empty story response.' });
        return;
      }

      const parsed: unknown = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        res.status(200).json({ rival: null, source: 'fallback', reason: 'Malformed story response.' });
        return;
      }
      res.json({ rival: parsed, source: 'gemini' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate rival story.';
      console.error('[rival-story] Gemini API error:', message);
      res.status(200).json({ rival: null, source: 'fallback', reason: 'Story generation unavailable.' });
    } finally {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
      }
    }
  };

  app.post(['/api/rival-story', `${BASE_PATH}/api/rival-story`], handleRivalStory);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(BASE_PATH, express.static(distDir));
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MIDNIGHT MAX server listening on http://0.0.0.0:${PORT}${BASE_PATH}/`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
