import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AUTO_CROSSFADE_SEC,
  PRELOAD_LEAD_SEC,
  SOUNDTRACK_PLAYLIST,
  computeAdaptiveMusicMix,
  evaluateTrackProgress,
  getNextTrackIndex,
  getPrevTrackIndex,
  isAutoplayBlockedError,
  normalizeTrackIndex,
  resolveTrackUrl,
  type AdaptiveMusicTelemetry,
} from './music';

const BASE_TELEMETRY: AdaptiveMusicTelemetry = {
  playing: true,
  paused: false,
  speedKmh: 210,
  nitrousActive: false,
  overdrive: false,
  inOncomingLane: false,
  rivalActive: false,
  inTunnel: false,
};

test('SOUNDTRACK_PLAYLIST registers all 4 uploaded MP3 files and each exists on disk', () => {
  assert.equal(SOUNDTRACK_PLAYLIST.length, 4);

  const expectedFiles = [
    'Midnight_Max_20756e19.mp3',
    'if_found_-_Can_t_Deny__NCS_Release__73c38a9d.mp3',
    'Lost_Sky_x_Chris_Linton_-_Fearless_Pt._II__NCS_Release__283e0e4f.mp3',
    'Warriyo_-_Mortals__feat._Laura_Brehm___NCS_Release__913ad8af.mp3',
  ];

  assert.deepEqual(
    SOUNDTRACK_PLAYLIST.map((t) => t.filename),
    expectedFiles,
  );

  for (const track of SOUNDTRACK_PLAYLIST) {
    const absPath = path.resolve(process.cwd(), 'public/assets/aistudio', track.filename);
    assert.equal(fs.existsSync(absPath), true, `Missing MP3 asset on disk: ${track.filename}`);
    const stat = fs.statSync(absPath);
    assert.ok(stat.size > 10_000, `Expected real MP3 audio file (>10KB) for ${track.filename}`);
  }
});

test('resolveTrackUrl builds clean paths with Vite base URL (relative or rooted)', () => {
  assert.equal(
    resolveTrackUrl('Midnight_Max_20756e19.mp3', './'),
    './assets/aistudio/Midnight_Max_20756e19.mp3',
  );
  assert.equal(
    resolveTrackUrl('Midnight_Max_20756e19.mp3', '/midnight-max/'),
    '/midnight-max/assets/aistudio/Midnight_Max_20756e19.mp3',
  );
  assert.equal(
    resolveTrackUrl('/Midnight_Max_20756e19.mp3', '/midnight-max'),
    '/midnight-max/assets/aistudio/Midnight_Max_20756e19.mp3',
  );
  assert.equal(
    resolveTrackUrl('Midnight_Max_20756e19.mp3', '/'),
    '/assets/aistudio/Midnight_Max_20756e19.mp3',
  );
});

test('playlist index helpers wrap cleanly in both directions', () => {
  assert.equal(normalizeTrackIndex(0), 0);
  assert.equal(normalizeTrackIndex(4), 0);
  assert.equal(normalizeTrackIndex(-1), 3);
  assert.equal(normalizeTrackIndex(Number.NaN), 0);

  assert.equal(getNextTrackIndex(0), 1);
  assert.equal(getNextTrackIndex(3), 0);
  assert.equal(getPrevTrackIndex(0), 3);
  assert.equal(getPrevTrackIndex(2), 1);
});

test('evaluateTrackProgress triggers standby preload then smooth auto crossfade before track ends', () => {
  const duration = 180;
  assert.equal(evaluateTrackProgress(0, duration), 'none');
  assert.equal(evaluateTrackProgress(60, duration), 'none');
  assert.equal(evaluateTrackProgress(duration - PRELOAD_LEAD_SEC + 0.5, duration), 'preload_next');
  assert.equal(
    evaluateTrackProgress(duration - AUTO_CROSSFADE_SEC + 0.2, duration),
    'start_crossfade',
  );
  // Invalid / unknown durations never fire premature transitions
  assert.equal(evaluateTrackProgress(10, Number.NaN), 'none');
  assert.equal(evaluateTrackProgress(10, 0), 'none');
});

test('isAutoplayBlockedError distinguishes NotAllowedError from AbortError', () => {
  assert.equal(isAutoplayBlockedError({ name: 'NotAllowedError' }), true);
  assert.equal(isAutoplayBlockedError({ name: 'AbortError' }), false);
  assert.equal(isAutoplayBlockedError(null), false);
});

test('computeAdaptiveMusicMix adapts gain and filter across driving states', () => {
  const disabled = computeAdaptiveMusicMix(BASE_TELEMETRY, false, 0.8);
  assert.equal(disabled.gain, 0);

  const zeroVol = computeAdaptiveMusicMix(BASE_TELEMETRY, true, 0);
  assert.equal(zeroVol.gain, 0);

  const paused = computeAdaptiveMusicMix({ ...BASE_TELEMETRY, paused: true }, true, 0.8);
  const title = computeAdaptiveMusicMix({ ...BASE_TELEMETRY, playing: false }, true, 0.8);
  const cruising = computeAdaptiveMusicMix(BASE_TELEMETRY, true, 0.8);
  const tunnel = computeAdaptiveMusicMix({ ...BASE_TELEMETRY, inTunnel: true }, true, 0.8);
  const overdrive = computeAdaptiveMusicMix(
    { ...BASE_TELEMETRY, speedKmh: 340, overdrive: true, nitrousActive: true },
    true,
    0.8,
  );

  assert.ok(paused.gain < title.gain, 'Paused mix should be quieter than title screen');
  assert.ok(title.gain < cruising.gain, 'Title screen mix should be quieter than active racing');
  assert.ok(cruising.gain < overdrive.gain, 'Overdrive + Nitrous should gently lift energy');
  assert.ok(title.gain >= 0.65, 'Title screen music should play loud and clear at 80% volume');
  assert.ok(cruising.gain >= 0.8, 'Active racing music should play at full punchy presence');
  assert.ok(overdrive.gain > 0.9, 'Overdrive music should deliver strong energy lift');
  assert.ok(paused.cutoffHz < tunnel.cutoffHz, 'Pause filter should be warmer/more muffled than tunnel');
  assert.ok(tunnel.cutoffHz < cruising.cutoffHz, 'Tunnel filter should low-pass the soundtrack');
  assert.ok(tunnel.q > cruising.q, 'Tunnel acoustics should add subtle resonance');
  assert.ok(overdrive.cutoffHz <= 20000 && overdrive.cutoffHz >= 18000, 'Open highway keeps full frequency clarity');
});
