import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CURATED_FALLBACK_RIVALS,
  RivalStoryDirector,
  getNextRivalTriggerDistance,
  normalizeRivalProfile,
  pickFallbackRival,
  type RivalStoryContext,
} from './rivalDirector';

const SAMPLE_CONTEXT: RivalStoryContext = {
  zoneName: 'BAYSIDE EXPRESSWAY',
  biome: 'harbor',
  distanceKm: 1.2,
  encounterIndex: 0,
  playerCarName: 'APEX GT-R',
};

test('rival encounter milestones follow 1.2km, 3.2km, 5.8km, and +3.0km repeating cadence', () => {
  assert.equal(getNextRivalTriggerDistance(0), 1200);
  assert.equal(getNextRivalTriggerDistance(1), 3200);
  assert.equal(getNextRivalTriggerDistance(2), 5800);
  assert.equal(getNextRivalTriggerDistance(3), 8800);
  assert.equal(getNextRivalTriggerDistance(4), 11800);
});

test('normalizeRivalProfile validates fields, clamps coin/score rewards, and repairs invalid hex', () => {
  const fallback = pickFallbackRival(0);
  const normalized = normalizeRivalProfile(
    {
      driverName: 'kenji "zero" morita',
      crewTag: '[night owls]',
      carTitle: 'Twin-Turbo NSX-R GT',
      accentHex: 'not-a-hex',
      raceTitle: 'harbor midnight showdown',
      whatItsAbout: 'Hold a 150m lead through the rain-slick toll plaza.',
      whyItStarted: 'He claims you stole his private sector record in last night’s storm.',
      whatsBehindIt: 'Syndicate bookies doubled the midnight bounty.',
      coinReward: 999,
      scoreReward: 5000,
    },
    fallback,
    'gemini',
  );

  assert.equal(normalized.driverName, 'KENJI "ZERO" MORITA');
  assert.equal(normalized.crewTag, '[NIGHT OWLS]');
  assert.equal(normalized.raceTitle, 'HARBOR MIDNIGHT SHOWDOWN');
  assert.equal(normalized.accentHex, fallback.accentHex);
  assert.equal(normalized.coinReward, 90);
  assert.equal(normalized.scoreReward, 15000);
  assert.equal(normalized.source, 'gemini');
});

test('RivalStoryDirector prefetches structured Gemini story asynchronously and serves it with zero latency', async () => {
  let fetchCalls = 0;
  const director = new RivalStoryDirector({
    endpointUrl: '/api/rival-story',
    fetcher: async () => {
      fetchCalls++;
      return {
        ok: true,
        json: async () => ({
          source: 'gemini',
          rival: {
            driverName: 'AKIRA "SHADE" FUJIMOTO',
            crewTag: '[MIDNIGHT CIRCUIT]',
            carTitle: 'Carbon GT3 RS "Phantom"',
            accentHex: '#22d3ee',
            raceTitle: 'THE NEON VIADUCT GRUDGE',
            whatItsAbout: 'Drop Fujimoto by 150m across four lanes of wet expressway traffic.',
            whyItStarted: 'Your prototype out-dragged his crew’s flagship outside the docks last week.',
            whatsBehindIt: 'An underground sponsor is scouting the fastest midnight runner.',
            coinReward: 72,
            scoreReward: 24000,
          },
        }),
      };
    },
  });

  const prefetched = await director.prefetchNext(SAMPLE_CONTEXT);
  assert.equal(fetchCalls, 1);
  assert.equal(director.hasBufferedProfile(), true);
  assert.equal(prefetched.source, 'gemini');
  assert.equal(prefetched.driverName, 'AKIRA "SHADE" FUJIMOTO');

  const consumed = director.consumeNext(SAMPLE_CONTEXT);
  assert.equal(consumed.driverName, 'AKIRA "SHADE" FUJIMOTO');
  assert.equal(consumed.accentHex, '#22d3ee');
  assert.equal(consumed.coinReward, 72);
  assert.equal(consumed.scoreReward, 24000);
  assert.equal(director.hasBufferedProfile(), false);
});

test('RivalStoryDirector falls back cleanly to curated rivals on HTTP 503 or offline failure without repeating consecutive drivers', async () => {
  const director = new RivalStoryDirector({
    fetcher: async () => ({
      ok: false,
      json: async () => ({ error: 'missing_key' }),
    }),
  });

  const first = await director.prefetchNext(SAMPLE_CONTEXT);
  assert.equal(first.source, 'fallback');
  const consumed1 = director.consumeNext(SAMPLE_CONTEXT);

  const secondCtx: RivalStoryContext = { ...SAMPLE_CONTEXT, encounterIndex: 1, distanceKm: 3.2 };
  await director.prefetchNext(secondCtx);
  const consumed2 = director.consumeNext(secondCtx);

  assert.equal(consumed1.source, 'fallback');
  assert.equal(consumed2.source, 'fallback');
  assert.notEqual(consumed1.driverName, consumed2.driverName);
  assert.ok(CURATED_FALLBACK_RIVALS.length >= 6);
});

test('a late response from a previous run cannot replace the current rival or clear the current request', async () => {
  const finish: Array<() => void> = [];
  const director = new RivalStoryDirector({
    fetcher: () => new Promise(resolve => {
      finish.push(() => resolve({ ok: false, json: async () => ({}) }));
    }),
  });
  const old = director.prefetchNext(SAMPLE_CONTEXT);
  director.resetForNewRun();
  const current = director.prefetchNext(SAMPLE_CONTEXT);
  finish[0]();
  await old;
  assert.equal(director.hasBufferedProfile(), false);
  assert.equal(director.prefetchNext(SAMPLE_CONTEXT), current);
  finish[1]();
  assert.equal(await current, director.peekBuffered());
});

test('a consumed offline fallback cannot reappear when a slow request completes', async () => {
  const director = new RivalStoryDirector({
    fetcher: async () => ({ ok: false, json: async () => ({}) }),
  });
  const late = director.prefetchNext(SAMPLE_CONTEXT);
  director.consumeNext(SAMPLE_CONTEXT);
  await late;
  assert.equal(director.hasBufferedProfile(), false);
});
