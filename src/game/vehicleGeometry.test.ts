import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAirfoilWingGeometry,
  createLatheTireGeometry,
  createSculptedWheelBundle,
  createSwanNeckPylonGeometry,
  loftSymmetricCarBody,
  type BodyStation,
} from './vehicleGeometry';

const SAMPLE_HYPERCAR_STATIONS: BodyStation[] = [
  { z: -2.35, yBot: 0.16, yBelt: 0.34, yTop: 0.36, wBot: 0.72, wBelt: 0.80, wTop: 0.56 },
  { z: -1.85, yBot: 0.15, yBelt: 0.62, yTop: 0.60, wBot: 0.94, wBelt: 1.00, wTop: 0.74, crownLift: 0.04 },
  { z: -0.95, yBot: 0.15, yBelt: 0.72, yTop: 0.74, wBot: 0.92, wBelt: 0.96, wTop: 0.76, sideSculpt: 0.08 },
  { z: 0.15, yBot: 0.15, yBelt: 0.78, yTop: 0.82, wBot: 0.93, wBelt: 0.98, wTop: 0.74, sideSculpt: 0.12 },
  { z: 1.35, yBot: 0.16, yBelt: 0.86, yTop: 0.88, wBot: 1.02, wBelt: 1.08, wTop: 0.80 },
  { z: 2.32, yBot: 0.24, yBelt: 0.76, yTop: 0.80, wBot: 0.92, wBelt: 0.98, wTop: 0.74 },
];

test('loftSymmetricCarBody produces watertight finite geometry grounded above Y=0 and symmetric in X', () => {
  const geo = loftSymmetricCarBody(SAMPLE_HYPERCAR_STATIONS);
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;

  assert.ok(geo.attributes.position.count > 200, 'Expected dense smooth lofted vertex count');
  assert.ok(geo.attributes.normal, 'Expected computed vertex normals');
  assert.ok(geo.attributes.uv, 'Expected UV coordinates');

  // Verify symmetry in X
  assert.ok(Math.abs(bb.min.x + bb.max.x) < 1e-4, `Expected X symmetry, got [${bb.min.x}, ${bb.max.x}]`);
  // Grounded above tarmac
  assert.ok(bb.min.y >= 0.14 && bb.min.y <= 0.17, `Expected min Y near 0.15, got ${bb.min.y}`);
  // All normals are unit-length and finite
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  let signedVol6 = 0;
  for (let i = 0; i < pos.count; i += 3) {
    const ax = pos.getX(i), ay = pos.getY(i), az = pos.getZ(i);
    const bx = pos.getX(i + 1), by = pos.getY(i + 1), bz = pos.getZ(i + 1);
    const cx = pos.getX(i + 2), cy = pos.getY(i + 2), cz = pos.getZ(i + 2);
    // 6 * signed tetrahedron volume: a . (b x c) — strictly positive for outward CCW closed mesh!
    signedVol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  assert.ok(signedVol6 > 1.0, `Expected strictly positive outward-facing signed volume, got ${signedVol6 / 6}`);

  for (let i = 0; i < norm.count; i++) {
    const nx = norm.getX(i), ny = norm.getY(i), nz = norm.getZ(i);
    const len = Math.hypot(nx, ny, nz);
    assert.ok(Number.isFinite(len) && Math.abs(len - 1) < 0.02, `Invalid normal length ${len} at ${i}`);
    // Verify top crown points upward (+Y) and vertical right flank points outward (+X)
    if (pos.getY(i) > 0.85 && Math.abs(pos.getX(i)) < 0.05) {
      assert.ok(ny > 0.4, `Expected top crown normal +Y, got (${nx}, ${ny}, ${nz})`);
    }
    if (pos.getX(i) > 1.01 && pos.getY(i) > 0.30 && pos.getY(i) < 0.72) {
      assert.ok(nx > 0.4, `Expected right flank normal +X, got (${nx}, ${ny}, ${nz})`);
    }
  }
  geo.dispose();
});

test('createSculptedWheelBundle builds contoured Lathe tire, rim, rotor, and hero caliper', () => {
  const heroWheel = createSculptedWheelBundle(0.36, 0.30, true, 'y_spoke');
  heroWheel.tireGeo.computeBoundingBox();
  const tireBb = heroWheel.tireGeo.boundingBox!;
  assert.ok(Math.abs(tireBb.max.y - 0.36) < 0.01, `Expected tire radius ~0.36, got ${tireBb.max.y}`);
  assert.ok(heroWheel.rimGeo.attributes.position.count > 300, 'Expected detailed forged rim mesh');
  assert.ok(heroWheel.caliperGeo !== null, 'Expected hero Brembo brake caliper');

  const trafficWheel = createSculptedWheelBundle(0.34, 0.24, false, 'standard');
  assert.equal(trafficWheel.caliperGeo, null);

  heroWheel.tireGeo.dispose();
  heroWheel.rimGeo.dispose();
  heroWheel.rotorGeo.dispose();
  heroWheel.caliperGeo?.dispose();
  trafficWheel.tireGeo.dispose();
  trafficWheel.rimGeo.dispose();
  trafficWheel.rotorGeo.dispose();
});

test('createLatheTireGeometry, createAirfoilWingGeometry, and createSwanNeckPylonGeometry produce finite geometry', () => {
  const tire = createLatheTireGeometry(0.35, 0.28, 24);
  const wing = createAirfoilWingGeometry(2.05, 0.34, 0.05, 0.03);
  const pylon = createSwanNeckPylonGeometry(0.36, 0.22, 0.036);

  for (const g of [tire, wing, pylon]) {
    assert.ok(g.attributes.position.count > 30);
    g.computeBoundingBox();
    assert.ok(Number.isFinite(g.boundingBox!.min.x));
    assert.ok(Number.isFinite(g.boundingBox!.max.y));
    g.dispose();
  }
});
