import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  HORIZON_CURVE_COEFF,
  HORIZON_EMERGE_END_Z,
  HORIZON_EMERGE_START_Z,
  computeHighwayRelativePitch,
  computeHorizonBackdropParallax,
  computeHorizonEmergenceSink,
  getHighwayElevation,
  getHighwayElevationSlope,
  getHighwayRelativeElevation,
  sampleHighwayRelativeElevation,
} from './horizonOptics';

describe('horizonOptics — rolling topography & planetary horizon curve', () => {
  it('guarantees exact y = 0 and near-zero pitch at screenZ = 0 across all distances', () => {
    for (const dist of [0, 250, 912.5, 2400, 8750]) {
      const baseElev = getHighwayElevation(dist);
      const baseSlope = getHighwayElevationSlope(dist);
      const yAtPlayer = sampleHighwayRelativeElevation(0, dist, baseElev, baseSlope);
      const pitchAtPlayer = computeHighwayRelativePitch(0, dist, baseElev, baseSlope);
      assert.ok(Math.abs(yAtPlayer) < 1e-9, `Expected y=0 at player (dist=${dist}), got ${yAtPlayer}`);
      assert.ok(Math.abs(pitchAtPlayer) < 0.002, `Expected ~0 relative pitch at player, got ${pitchAtPlayer}`);
    }
  });

  it('matches analytical slope derivative against numerical finite difference', () => {
    for (const dist of [50, 420, 1337, 4100]) {
      const analytic = getHighwayElevationSlope(dist);
      const eps = 0.01;
      const numeric = (getHighwayElevation(dist + eps) - getHighwayElevation(dist - eps)) / (2 * eps);
      assert.ok(
        Math.abs(analytic - numeric) < 1e-5,
        `Slope mismatch at ${dist}: analytic=${analytic}, numeric=${numeric}`,
      );
    }
  });

  it('curves distant road gently downward over the horizon while remaining finite and smooth', () => {
    const dist = 600;
    const yNear = getHighwayRelativeElevation(-20, dist);
    const yFar = getHighwayRelativeElevation(-340, dist);
    assert.ok(Number.isFinite(yNear) && Number.isFinite(yFar));
    assert.ok(Math.abs(yNear) < 1.2, `Near road (-20m) should stay gentle, got ${yNear}`);
    assert.ok(yFar < -3.0, `Far horizon (-340m) should curve gracefully downward, got ${yFar}`);
    assert.ok(HORIZON_CURVE_COEFF > 0);
  });

  it('keeps far-horizon emergence sink at 0 for mid/near range and smoothly eases down near clip edge', () => {
    assert.equal(computeHorizonEmergenceSink(0, 30), 0);
    assert.equal(computeHorizonEmergenceSink(HORIZON_EMERGE_START_Z, 30), 0);
    const midZ = (HORIZON_EMERGE_START_Z + HORIZON_EMERGE_END_Z) * 0.5;
    const midSink = computeHorizonEmergenceSink(midZ, 30);
    const farSink = computeHorizonEmergenceSink(HORIZON_EMERGE_END_Z, 30);
    assert.ok(Math.abs(midSink + 15) < 1e-6);
    assert.ok(Math.abs(farSink + 30) < 1e-6);
  });

  it('computes bounded backdrop parallax response to hill slope and curvature', () => {
    const uphill = computeHorizonBackdropParallax(1000, 0.04, 1.5);
    const downhill = computeHorizonBackdropParallax(1000, -0.04, -1.5);
    assert.ok(uphill.yOffset < 0, 'Climbing uphill should lower distant skyline behind rising crest');
    assert.ok(downhill.yOffset > 0, 'Descending downhill should lift distant skyline into view');
    assert.ok(uphill.yawRad !== downhill.yawRad);
  });
});
