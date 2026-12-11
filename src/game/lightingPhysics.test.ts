import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ASPHALT_F0,
  WATER_F0,
  adaptExposure,
  blendHexColor,
  computeAtmosphericLightingState,
  computeBeerLambertTransmittance,
  computeInverseSquareAttenuation,
  computeOverheadLampPhotometry,
  computePlayerVehicleLighting,
  computeSchlickFresnel,
} from './lightingPhysics';

describe('lightingPhysics — core optical laws', () => {
  it('enforces singularity-free inverse-square attenuation', () => {
    const atZero = computeInverseSquareAttenuation(0, 0.5);
    const atOne = computeInverseSquareAttenuation(1, 0.5);
    const atTen = computeInverseSquareAttenuation(10, 0.5);
    assert.ok(Number.isFinite(atZero) && atZero > atOne);
    assert.ok(atOne > atTen);
    // At d >> r0, doubling distance cuts irradiance to ~1/4
    const atTwenty = computeInverseSquareAttenuation(20, 0.5);
    const ratio = atTen / atTwenty;
    assert.ok(ratio > 3.9 && ratio < 4.1, `Expected ~4x drop, got ${ratio}`);
  });

  it('matches Schlick Fresnel reflectance at normal and grazing angles', () => {
    const normalWater = computeSchlickFresnel(1.0, WATER_F0);
    const grazingWater = computeSchlickFresnel(0.0, WATER_F0);
    const midWater = computeSchlickFresnel(0.25, WATER_F0);
    assert.ok(Math.abs(normalWater - WATER_F0) < 1e-6);
    assert.ok(Math.abs(grazingWater - 1.0) < 1e-6);
    assert.ok(midWater > normalWater && midWater < grazingWater);
    assert.ok(computeSchlickFresnel(1.0, ASPHALT_F0) > normalWater);
  });

  it('computes Beer-Lambert transmittance monotonically in [0, 1]', () => {
    assert.equal(computeBeerLambertTransmittance(0, 0.05), 1);
    const near = computeBeerLambertTransmittance(10, 0.05);
    const far = computeBeerLambertTransmittance(40, 0.05);
    assert.ok(near > far && far > 0);
  });

  it('adapts exposure asymmetrically (faster bright-adaptation than dark-adaptation)', () => {
    const dt = 0.2;
    // Entering dark tunnel (1.22 -> 1.54): dark-adaptation (slower)
    const darkStep = adaptExposure(1.22, 1.54, dt) - 1.22;
    // Exiting tunnel into bright sky (1.54 -> 1.22): bright-adaptation (faster)
    const brightStep = 1.54 - adaptExposure(1.54, 1.22, dt);
    assert.ok(brightStep > darkStep * 1.5, `Expected brightStep (${brightStep}) > darkStep (${darkStep})`);
  });

  it('blends 24-bit hex colors accurately at endpoints and midpoint', () => {
    assert.equal(blendHexColor(0x000000, 0xffffff, 0), 0x000000);
    assert.equal(blendHexColor(0x000000, 0xffffff, 1), 0xffffff);
    const mid = blendHexColor(0x000000, 0x804020, 0.5);
    assert.equal(mid, 0x402010);
  });
});

describe('lightingPhysics — atmospheric rig & tunnel occlusion', () => {
  it('occludes exterior sun/sky/lightning irradiance inside enclosed tunnels and dilates target exposure', () => {
    const openMidnight = computeAtmosphericLightingState({
      timeOfDay: 'midnight',
      tunnelPresence: 0,
      lightningIntensity: 0,
      overdriveIntensity: 0,
      quality: 'ultra',
    });
    const deepTunnel = computeAtmosphericLightingState({
      timeOfDay: 'midnight',
      tunnelPresence: 1,
      lightningIntensity: 1.0, // outdoor lightning should be mostly blocked inside tunnel!
      overdriveIntensity: 0,
      quality: 'ultra',
    });

    assert.ok(deepTunnel.exteriorVisibility < 0.15);
    assert.ok(deepTunnel.keyIntensity < openMidnight.keyIntensity * 0.5);
    assert.ok(deepTunnel.hemiIntensity < openMidnight.hemiIntensity * 0.6);
    assert.ok(deepTunnel.envMapIntensityScale < openMidnight.envMapIntensityScale * 0.6);
    assert.ok(deepTunnel.targetExposure > openMidnight.targetExposure + 0.2);
    assert.ok(deepTunnel.wetness < openMidnight.wetness);
  });

  it('aligns Sunset key light forward toward the low horizon solar disc with dry asphalt', () => {
    const sunset = computeAtmosphericLightingState({
      timeOfDay: 'sunset',
      tunnelPresence: 0,
      lightningIntensity: 0.9, // ignored in sunset
      overdriveIntensity: 0,
      quality: 'ultra',
    });
    assert.equal(sunset.wetness, 0);
    assert.equal(sunset.effectiveLightning, 0);
    assert.ok(sunset.keyDirection.z < -0.8, 'Sunset sun must lie ahead on -Z horizon');
    assert.ok(sunset.keyDirection.y < 0.4, 'Sunset sun must sit low near horizon');
    assert.ok(sunset.volumetricScatter < 0.4, 'Dry sunset air should have low Mie beam scatter');
  });

  it('spikes irradiance during Midnight lightning while protecting highlight exposure', () => {
    const calm = computeAtmosphericLightingState({
      timeOfDay: 'midnight',
      tunnelPresence: 0,
      lightningIntensity: 0,
      overdriveIntensity: 0,
      quality: 'high',
    });
    const flash = computeAtmosphericLightingState({
      timeOfDay: 'midnight',
      tunnelPresence: 0,
      lightningIntensity: 1,
      overdriveIntensity: 0,
      quality: 'high',
    });
    assert.ok(flash.keyIntensity > calm.keyIntensity + 2.0);
    assert.ok(flash.hemiIntensity > calm.hemiIntensity + 1.0);
    assert.ok(flash.targetExposure < calm.targetExposure);
  });
});

describe('lightingPhysics — vehicle optics & overhead streetlamp photometry', () => {
  it('couples headlamp pitch aim to braking nose-dive and nitrous nose-lift', () => {
    const level = computePlayerVehicleLighting({
      pitch: 0,
      roll: 0,
      braking: false,
      nitrousActive: false,
      slingshotActive: false,
      backfireActive: false,
      nitrousLevel: 80,
      overdriveIntensity: 0,
      underglowHex: 0,
      wetness: 1,
      tunnelPresence: 0,
      timeOfDay: 'midnight',
      volumetricScatter: 1,
    });
    const brakingDive = computePlayerVehicleLighting({
      pitch: -0.045,
      roll: 0,
      braking: true,
      nitrousActive: false,
      slingshotActive: false,
      backfireActive: false,
      nitrousLevel: 80,
      overdriveIntensity: 0,
      underglowHex: 0,
      wetness: 1,
      tunnelPresence: 0,
      timeOfDay: 'midnight',
      volumetricScatter: 1,
    });
    const nitrousLift = computePlayerVehicleLighting({
      pitch: 0.04,
      roll: 0,
      braking: false,
      nitrousActive: true,
      slingshotActive: false,
      backfireActive: false,
      nitrousLevel: 90,
      overdriveIntensity: 0,
      underglowHex: 0,
      wetness: 1,
      tunnelPresence: 0,
      timeOfDay: 'midnight',
      volumetricScatter: 1,
    });

    assert.ok(brakingDive.headlightTargetY < level.headlightTargetY);
    assert.ok(nitrousLift.headlightTargetY > level.headlightTargetY);
    assert.ok(brakingDive.rearLightIntensity > level.rearLightIntensity * 3);
    assert.ok(nitrousLift.rearLightIntensity > level.rearLightIntensity * 3);
    assert.ok(nitrousLift.headlightIntensity > level.headlightIntensity);
  });

  it('produces zero-pop C1 smooth boundary fade for inverse-square overhead streetlamps', () => {
    const startEdge = computeOverheadLampPhotometry({
      normZ: 0,
      inTunnel: false,
      tunnelLightHex: 0xffc87a,
      lampColorMode: 'warm_sodium',
      lampIndex: 0,
      sunsetVal: 0,
    });
    const midSpan = computeOverheadLampPhotometry({
      normZ: 0.5,
      inTunnel: false,
      tunnelLightHex: 0xffc87a,
      lampColorMode: 'warm_sodium',
      lampIndex: 0,
      sunsetVal: 0,
    });
    const endEdge = computeOverheadLampPhotometry({
      normZ: 1,
      inTunnel: false,
      tunnelLightHex: 0xffc87a,
      lampColorMode: 'warm_sodium',
      lampIndex: 0,
      sunsetVal: 0,
    });
    assert.ok(startEdge.intensity < 1e-6);
    assert.ok(endEdge.intensity < 1e-6);
    assert.ok(midSpan.intensity > 150, 'Physical decay=2 luminaire needs candela-scale intensity at ~9m height');

    const tunnelLamp = computeOverheadLampPhotometry({
      normZ: 0.5,
      inTunnel: true,
      tunnelLightHex: 0x38bdf8,
      lampColorMode: 'warm_sodium',
      lampIndex: 0,
      sunsetVal: 1, // sunset shouldn't dim interior tunnel lights!
    });
    assert.equal(tunnelLamp.colorHex, 0x38bdf8);
    assert.ok(tunnelLamp.intensity > 140);
  });
});
