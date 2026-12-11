import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createAcousticWallBayGeometries,
  createBillboardFrameGeometry,
  createBridgeSuspensionSpanGeometries,
  createChannelBuoyGeometries,
  createContainerStackGeometries,
  createCoinGeometry,
  createHorizonSilhouetteGeometry,
  createIndustrialCraneGeometry,
  createIndustrialSiloClusterGeometries,
  createMaritimeShipGeometries,
  createMidriseBuildingGeometries,
  createOverpassBridgeGeometries,
  createPortFloodlightGeometries,
  createRibbedTowerGeometries,
  createRoadsideSignPostGeometries,
  createRoadsideTreeGeometries,
  createSkywayPortalArchGeometries,
  createSteppedGlassTowerGeometries,
  createTowerCrownGeometry,
  createTunnelPortalMassifGeometries,
  createViaductPierGeometry,
} from './roadsideAssets';

function assertFiniteGeometry(geo: THREE.BufferGeometry, name: string, minVerts = 12): void {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  assert.ok(pos && pos.count >= minVerts, `${name}: expected >= ${minVerts} vertices, got ${pos?.count}`);
  assert.ok(norm && norm.count === pos.count, `${name}: missing normals`);
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  assert.ok(
    Number.isFinite(bb.min.x) &&
      Number.isFinite(bb.max.x) &&
      Number.isFinite(bb.min.y) &&
      Number.isFinite(bb.max.y) &&
      Number.isFinite(bb.min.z) &&
      Number.isFinite(bb.max.z),
    `${name}: non-finite bounding box`,
  );
  for (let i = 0; i < norm.count; i++) {
    const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    assert.ok(Number.isFinite(len) && Math.abs(len - 1) < 0.05, `${name}: invalid normal at ${i}`);
  }
}

test('createRoadsideTreeGeometries creates grounded trunk and organic multi-cluster canopy', () => {
  const { trunkGeo, foliageGeo } = createRoadsideTreeGeometries();
  assertFiniteGeometry(trunkGeo, 'tree.trunk', 60);
  assertFiniteGeometry(foliageGeo, 'tree.foliage', 200);
  assert.ok(trunkGeo.boundingBox!.min.y >= -0.05 && trunkGeo.boundingBox!.min.y <= 0.05);
  assert.ok(foliageGeo.boundingBox!.max.y > 8.0);
  trunkGeo.dispose();
  foliageGeo.dispose();
});

test('architectural building archetypes are normalized, grounded, and finite', () => {
  const mid = createMidriseBuildingGeometries();
  const glass = createSteppedGlassTowerGeometries();
  const ribbed = createRibbedTowerGeometries();

  for (const [label, g] of [
    ['mid.facade', mid.facadeGeo],
    ['mid.roof', mid.roofGeo],
    ['glass.facade', glass.facadeGeo],
    ['glass.detail', glass.detailGeo],
    ['ribbed.facade', ribbed.facadeGeo],
    ['ribbed.detail', ribbed.detailGeo],
  ] as const) {
    assertFiniteGeometry(g, label);
    assert.ok(g.boundingBox!.min.y >= -0.02, `${label}: expected grounded >= 0, got ${g.boundingBox!.min.y}`);
    g.dispose();
  }
});

test('highway overpass, acoustic barrier bay, roadside sign, pier, crane, and horizon ring build cleanly', () => {
  const overpass = createOverpassBridgeGeometries(14.8);
  const wall = createAcousticWallBayGeometries();
  const sign = createRoadsideSignPostGeometries();
  const pier = createViaductPierGeometry();
  const frame = createBillboardFrameGeometry();
  const crane = createIndustrialCraneGeometry();
  const horizon = createHorizonSilhouetteGeometry();

  for (const [label, g] of [
    ['overpass.concrete', overpass.concreteGeo],
    ['overpass.steel', overpass.steelGeo],
    ['overpass.light', overpass.lightGeo],
    ['wall.frame', wall.frameGeo],
    ['wall.pane', wall.paneGeo],
    ['sign.post', sign.postGeo],
    ['sign.board', sign.signBoardGeo],
    ['sign.sos', sign.sosBoxGeo],
    ['pier', pier],
    ['billboardFrame', frame],
    ['crane', crane],
    ['horizon', horizon],
  ] as const) {
    assertFiniteGeometry(g, label);
    g.dispose();
  }
});

test('location-specific landmarks (suspension bridge spans, refinery silos, skyway arches) build valid geometry', () => {
  const bridgeSpan = createBridgeSuspensionSpanGeometries(14.8, 128);
  const silos = createIndustrialSiloClusterGeometries();
  const skyArch = createSkywayPortalArchGeometries(14.8);

  for (const [label, g] of [
    ['bridgeSpan.tower', bridgeSpan.towerGeo],
    ['bridgeSpan.cable', bridgeSpan.cableGeo],
    ['bridgeSpan.light', bridgeSpan.lightGeo],
    ['silos.tank', silos.tankGeo],
    ['silos.stack', silos.stackGeo],
    ['silos.beacon', silos.beaconGeo],
    ['skyArch.frame', skyArch.frameGeo],
    ['skyArch.glow', skyArch.glowGeo],
  ] as const) {
    assertFiniteGeometry(g, label);
    g.dispose();
  }
});

test('tunnel portal massif builds cleanly and keeps the drivable highway bore completely unobstructed', () => {
  const roadWidth = 14.8;
  const wOut = roadWidth * 0.5 + 1.25;
  const hCeil = 6.9;
  const portal = createTunnelPortalMassifGeometries(roadWidth);

  for (const [label, g] of [
    ['portal.rock', portal.rockGeo],
    ['portal.concrete', portal.concreteGeo],
    ['portal.chevron', portal.chevronGeo],
    ['portal.led', portal.ledGeo],
  ] as const) {
    assertFiniteGeometry(g, label);
  }

  // Verify no mountain rock vertex intrudes into the hollow highway bore envelope
  const rockPos = portal.rockGeo.attributes.position;
  for (let i = 0; i < rockPos.count; i++) {
    const x = rockPos.getX(i);
    const y = rockPos.getY(i);
    const insideBore = Math.abs(x) < wOut + 0.5 && y < hCeil + 1.0;
    assert.ok(
      !insideBore,
      `portal.rock vertex ${i} intrudes into tunnel bore clearance at (${x.toFixed(2)}, ${y.toFixed(2)}, ${rockPos.getZ(i).toFixed(2)})`,
    );
  }

  portal.rockGeo.dispose();
  portal.concreteGeo.dispose();
  portal.chevronGeo.dispose();
  portal.ledGeo.dispose();
});

test('maritime, port industrial, and skyscraper crown biome assets are grounded and finite', () => {
  const ship = createMaritimeShipGeometries();
  const buoy = createChannelBuoyGeometries();
  const containers = createContainerStackGeometries();
  const floodlight = createPortFloodlightGeometries();
  const crown = createTowerCrownGeometry();

  for (const [label, g, minYFloor] of [
    ['ship.hull', ship.hullGeo, -0.15],
    ['ship.light', ship.lightGeo, 4.0],
    ['buoy.body', buoy.bodyGeo, -0.05],
    ['buoy.beacon', buoy.beaconGeo, 5.0],
    ['containers', containers, -0.05],
    ['floodlight.mast', floodlight.mastGeo, -0.05],
    ['floodlight.lamp', floodlight.lampGeo, 25.0],
    ['towerCrown', crown, 0.7],
  ] as const) {
    assertFiniteGeometry(g, label);
    assert.ok(
      g.boundingBox!.min.y >= minYFloor,
      `${label}: expected min.y >= ${minYFloor}, got ${g.boundingBox!.min.y}`,
    );
    g.dispose();
  }
});

test('createHorizonSilhouetteGeometry varies mountain/skyline ridge profile per procedural seed', () => {
  const h1 = createHorizonSilhouetteGeometry(345, 96, 1.25);
  const h2 = createHorizonSilhouetteGeometry(345, 96, 42.75);
  assertFiniteGeometry(h1, 'horizon.seed1');
  assertFiniteGeometry(h2, 'horizon.seed2');

  const p1 = h1.attributes.position;
  const p2 = h2.attributes.position;
  let maxDeltaY = 0;
  for (let i = 0; i < p1.count; i++) {
    maxDeltaY = Math.max(maxDeltaY, Math.abs(p1.getY(i) - p2.getY(i)));
  }
  assert.ok(maxDeltaY > 4.0, `Expected seeded horizon profiles to differ clearly, got maxDeltaY=${maxDeltaY}`);
  h1.dispose();
  h2.dispose();
});


test('coin has a raised emblem on both sides within the existing pickup radius', () => {
  const geo = createCoinGeometry();
  assertFiniteGeometry(geo, 'coin');
  const box = geo.boundingBox!;
  assert.ok(Math.abs(box.max.x - 0.36) < 0.003);
  assert.ok(box.min.z < -0.05 && box.max.z > 0.05);
  assert.equal(geo.attributes.color.count, geo.attributes.position.count);
  geo.dispose();
});

test('overhead landmarks keep both shoulders clear below the bridge deck', () => {
  const width = 14.8;
  const geometries = [
    ...Object.values(createOverpassBridgeGeometries(width)),
    ...Object.values(createBridgeSuspensionSpanGeometries(width)),
    ...Object.values(createSkywayPortalArchGeometries(width)),
  ];
  for (const geo of geometries) {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < 5) assert.ok(Math.abs(pos.getX(i)) > width / 2);
    }
    geo.dispose();
  }
});
