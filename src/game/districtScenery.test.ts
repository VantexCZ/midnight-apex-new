import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  coastSide,
  fitsZone,
  QUAY_Y,
  createVisibleBiomeWindow,
  resolveVisibleBiomeWindow,
} from './biomeTransition';
import { DistrictScenery } from './districtScenery';
import { getHighwayLateralOffset, setActiveProceduralMap } from './generator';
import { getHighwayElevation, getHighwayElevationSlope } from './horizonOptics';
import { generateProceduralMap } from './proceduralMap';
import { laneTracks, outerDividers, ROAD_DECK_WIDTH, shoulderX } from './roadLayout';
import { LANE_CENTERS, ROAD_HALF_WIDTH } from './simulation';

test('tyre tracks and paint align with traffic even with extra asphalt under the barriers', () => {
  const x = (u: number) => (u - 0.5) * ROAD_DECK_WIDTH;
  const lines = [-shoulderX, x(outerDividers[0]), 0, x(outerDividers[1]), shoulderX];
  assert.ok(shoulderX < ROAD_HALF_WIDTH);
  LANE_CENTERS.forEach((lane, i) => {
    assert.ok(Math.abs(x(laneTracks[i]) - lane) < 1e-6);
    assert.ok(lane - lines[i] > 1.5 && lines[i + 1] - lane > 1.5);
    if (i > 0) assert.ok(Math.abs(lines[i] - (lane + LANE_CENTERS[i - 1]) / 2) < 1e-6);
  });
});

function sceneForRoute() {
  const scene = new DistrictScenery(new THREE.Texture());
  const win = createVisibleBiomeWindow();
  function at(distance: number, time = 0) {
    resolveVisibleBiomeWindow(distance, win);
    scene.update(win, 228, getHighwayElevation(distance), getHighwayElevationSlope(distance), time, 0);
  }
  return { scene, at };
}

test('landmarks stay off every lane on curves and are cleared when entering the tunnel', (t) => {
  const route = generateProceduralMap(228, { forcedStartBiome: 'metropolis' });
  setActiveProceduralMap(route);
  const { scene, at } = sceneForRoute();
  t.after(() => {
    scene.dispose();
    setActiveProceduralMap(null);
  });
  const matrix = new THREE.Matrix4();
  const box = new THREE.Box3();
  const visited = new Set<string>();
  for (const zone of route.zones.slice(0, 5)) {
    const distance = zone.startKm * 1000 + 420;
    at(distance);
    scene.group.traverseVisible((obj) => {
      if (!(obj instanceof THREE.InstancedMesh)) return;
      assert.notEqual(zone.biome, 'tunnel');
      assert.ok(obj.count > 0 && obj.count <= obj.instanceMatrix.count);
      if (obj.name) {
        visited.add(obj.name);
        assert.ok(obj.name.startsWith(zone.biome));
        assert.equal(obj.geometry.attributes.color.count, obj.geometry.attributes.position.count);
      }
      obj.geometry.computeBoundingBox();
      obj.updateWorldMatrix(true, false);
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, matrix);
        box.copy(obj.geometry.boundingBox!).applyMatrix4(matrix.premultiply(obj.matrixWorld));
        for (let z = box.min.z; z <= box.max.z; z += 1) {
          const center = getHighwayLateralOffset(distance - z);
          assert.ok(box.min.x > center + ROAD_HALF_WIDTH || box.max.x < center - ROAD_HALF_WIDTH, obj.name);
        }
      }
    });
  }
  assert.equal(visited.size, 8);
});

test('district props remain fixed in world space across zone boundaries and jumps', (t) => {
  setActiveProceduralMap(null);
  const { scene, at } = sceneForRoute();
  t.after(() => scene.dispose());
  const matrix = new THREE.Matrix4();
  function positions(distance: number, name: string) {
    at(distance);
    const mesh = scene.group.getObjectByName(name) as THREE.InstancedMesh;
    const anchors = [];
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      const world = distance - matrix.elements[14];
      if (world >= 1470 && world <= 1680) anchors.push(world);
    }
    return anchors;
  }
  for (const name of ['metropolis-structure', 'bridge-structure']) {
    const anchors = positions(1390, name);
    assert.ok(anchors.length > 0);
    assert.ok(anchors.every((m) => (name.startsWith('bridge') ? m > 1500 : m < 1500)));
    assert.deepEqual(positions(1510, name), anchors);
    assert.deepEqual(positions(1390, name), anchors);
  }
  const wheel = scene.group.getObjectByName('observation-wheel')!;
  assert.ok(wheel.visible);
  const cabins = wheel.children.find((obj) => obj instanceof THREE.InstancedMesh) as THREE.InstancedMesh;
  cabins.getMatrixAt(0, matrix);
  const x = matrix.elements[12];
  at(1510, 9);
  cabins.getMatrixAt(0, matrix);
  assert.notEqual(matrix.elements[12], x);
  assert.equal(matrix.elements[5], 1);
  assert.ok(Math.abs(Math.hypot(matrix.elements[12], matrix.elements[13] - 26) - 22) < 1e-5);
  at(0);
  assert.equal(wheel.visible, false);
});

test('shoreline is clipped at both bridge ends and stays on the developed side of the bay', (t) => {
  setActiveProceduralMap(null);
  const { scene, at } = sceneForRoute();
  t.after(() => scene.dispose());
  const win = createVisibleBiomeWindow();
  resolveVisibleBiomeWindow(1500, win);
  const bridge = win.player;
  assert.equal(bridge.biome, 'bridge');
  assert.equal(fitsZone(bridge, bridge.startMeters + 10, 25), false);
  assert.equal(fitsZone(bridge, bridge.endMeters - 10, 25), false);
  assert.equal(fitsZone(bridge, bridge.startMeters + 30, 25), true);
  const quay = scene.group.getObjectByName('harbor-quay') as THREE.Mesh;
  for (const distance of [1450, 1590, bridge.endMeters - 50]) {
    at(distance);
    assert.ok(quay.visible);
    const p = quay.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const meters = distance - p.getZ(i);
      assert.ok(meters >= bridge.startMeters && meters <= bridge.endMeters);
      const x = (p.getX(i) - getHighwayLateralOffset(meters)) * coastSide(bridge.style);
      assert.ok(x > 37.9);
    }
  }
  assert.ok(QUAY_Y > -5.4);
  at(500);
  assert.equal(quay.visible, false);
});
