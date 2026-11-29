import 'dotenv/config';
import express from 'express';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const BASE_PATH = '/midnight-apex-new';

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

  const handleRivalStory: express.RequestHandler = async (req, res) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(200).json({
        rival: null,
        source: 'fallback',
        reason: 'GEMINI_API_KEY is not configured on the server.',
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
      ? body.excludeDrivers.filter((d): d is string => typeof d === 'string').slice(0, 12)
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

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
          systemInstruction:
            'You are the narrative director for MIDNIGHT APEX, a photorealistic rain-soaked midnight highway street-racing game. Output valid JSON strictly matching the schema.',
          responseMimeType: 'application/json',
          responseSchema: RIVAL_RESPONSE_SCHEMA,
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        res.status(200).json({ rival: null, source: 'fallback', reason: 'Empty Gemini response.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({ rival: parsed, source: 'gemini' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate rival story.';
      console.error('[rival-story] Gemini API error:', message);
      res.status(200).json({ rival: null, source: 'fallback', reason: message });
    }
  };

  app.post(['/api/rival-story', `${BASE_PATH}/api/rival-story`], handleRivalStory);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
    console.log(`MIDNIGHT APEX server listening on http://0.0.0.0:${PORT}${BASE_PATH}/`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
