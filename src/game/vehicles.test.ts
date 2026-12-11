import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildPlayerHypercar, buildRivalSupercar, TrafficVehicleFactory } from './vehicles';
import { ALL_CAR_IDS, createDefaultCarTuning } from './tuning';
import { PLAYER_HALF_LENGTH, PLAYER_HALF_WIDTH, VEHICLE_SPECS } from './simulation';
import type { MaterialTextureLibrary } from './textures';

// No WebGL context is needed for mesh assembly or ray intersections.
const map = new THREE.Texture();
const textures = new Proxy({} as MaterialTextureLibrary, { get: () => map });

function verifyModel(root: THREE.Object3D, halfWidth: number, halfLength: number) {
  const box = new THREE.Box3();
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
    const geo = obj.geometry;
    const pos = geo.attributes.position;
    assert.equal(geo.attributes.uv.count, pos.count);
    assert.equal(geo.attributes.normal.count, pos.count);
    for (const attr of [pos, geo.attributes.normal, geo.attributes.uv]) {
      assert.ok(attr.array.every(Number.isFinite));
    }
    geo.computeBoundingBox();
    box.union(geo.boundingBox.clone().applyMatrix4(obj.matrixWorld));
  });
  // Mirrors and aero may extend past the collision hull, but not into adjacent lanes.
  const w = Math.max(box.max.x, -box.min.x),
    l = Math.max(box.max.z, -box.min.z);
  assert.ok(w >= halfWidth * 0.8 && w < halfWidth + 0.3, 'half-width ' + w);
  assert.ok(l >= halfLength * 0.88 && l < halfLength + 0.32, 'half-length ' + l);
  assert.ok(Math.abs(box.min.y) < 0.001, 'ground contact ' + box.min.y);
}

function verifyWheels(wheels: THREE.Object3D[], body: THREE.Object3D) {
  for (const w of wheels) {
    const { x, y, z } = w.position;
    assert.ok(Math.abs(new THREE.Box3().setFromObject(w).min.y) < 0.001);
    if (!x) continue; // exposed motorcycle wheels
    const sign = Math.sign(x);
    const bounds = new THREE.Box3().setFromObject(w);
    const halfTread = (bounds.max.x - bounds.min.x) * 0.35;
    for (const offset of [-halfTread, 0, halfTread]) {
      const above = new THREE.Raycaster(new THREE.Vector3(x + offset, 3.5, z), new THREE.Vector3(0, -1, 0));
      const cover = above.intersectObject(body).find((h) => h.object.visible);
      // The trailer covers the truck's rear axles separately from its painted cab.
      if (body instanceof THREE.Group) assert.ok(cover, 'missing fender at ' + z);
      if (cover) assert.ok(cover.point.y > 2 * y, 'tread protrudes through fender at ' + z);
    }
    for (const dy of [0, y * 0.6]) {
      const ray = new THREE.Raycaster(
        new THREE.Vector3(sign * 2, y + dy, z),
        new THREE.Vector3(-sign, 0, 0),
        0,
        2 - Math.abs(x),
      );
      assert.equal(
        ray.intersectObject(body).filter((hit) => hit.object.visible).length,
        0,
        'body obscures alloy face at ' + z,
      );
    }
  }
}

for (const id of ALL_CAR_IDS) {
  test(id + ' has open wheel arches, aligned exhausts and live garage tuning', () => {
    const rig = buildPlayerHypercar(textures, 'default', id);
    try {
      verifyModel(rig.group, PLAYER_HALF_WIDTH, PLAYER_HALF_LENGTH);
      assert.equal(rig.wheels.length, 4);
      verifyWheels(rig.wheels, rig.bodyGroup);
      assert.equal(rig.nitrousFlames.length, 4);
      for (const flame of rig.nitrousFlames) {
        const { x, y, z } = flame.position;
        const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z + 0.1), new THREE.Vector3(0, 0, -1), 0, 0.15);
        const hit = ray.intersectObject(rig.bodyGroup).find((h) => h.object !== flame);
        assert.ok(hit && hit.distance > 0.11, 'missing exhaust bore behind flame');
      }
      const defaults = createDefaultCarTuning(id);
      rig.applyVisualTuning({ ...defaults, underglow: 'cyan', finish: 'carbon_hood', rimFinish: 'bronze' });
      assert.equal(rig.getUnderglowHex(), 0x22d3ee);
      assert.ok(rig.underglowGroup.visible);
      rig.applyVisualTuning({ ...defaults, underglow: 'none' });
      assert.equal(rig.underglowGroup.visible, false);
      assert.ok(rig.wheels.every((w) => w.parent === rig.hubs));
    } finally {
      rig.dispose();
    }
  });
}

test('rival body retains accent controls and independent wheels', () => {
  const rig = buildRivalSupercar(textures);
  try {
    verifyModel(rig.group, 1.04, 2.46);
    verifyWheels(rig.wheels, rig.bodyGroup);
    rig.setAccentHex('#1188ff');
    assert.equal(rig.accentMat.color.getHex(), 0x1188ff);
    assert.equal(rig.underglowMat.color.getHex(), 0x1188ff);
  } finally {
    rig.dispose();
  }
});

test('traffic matches simulation envelopes and resets indicators and beams when recycled', () => {
  const factory = new TrafficVehicleFactory(textures);
  try {
    for (const { type, halfLength, halfWidth } of Object.values(VEHICLE_SPECS)) {
      const rig = factory.acquire(type, 1);
      verifyModel(rig.group, halfWidth, halfLength);
      verifyWheels(rig.wheels, rig.paintMesh);
      assert.equal(rig.wheels.length, type === 'truck' ? 6 : type === 'motorcycle' ? 2 : 4);
      rig.leftBlinkerMesh.material = factory.blinkerOnMat;
      rig.leftBlinkerLit = rig.oncomingBeams.visible = true;
      factory.release(rig);
      const next = factory.acquire(type, 2);
      assert.equal(next, rig);
      assert.equal(next.leftBlinkerLit, false);
      assert.equal(next.oncomingBeams.visible, false);
      assert.notEqual(next.leftBlinkerMesh.material, factory.blinkerOnMat);
      factory.release(next);
    }
  } finally {
    factory.dispose();
  }
});
