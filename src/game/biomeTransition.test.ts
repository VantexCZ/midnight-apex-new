import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createVisibleBiomeWindow,
  fillWorldLockedSpanZs,
  getSliceAtWorldDistance,
  isWithinTunnelPortalClearance,
  resolveVisibleBiomeWindow,
} from './biomeTransition';
import { setActiveProceduralMap } from './generator';
import { generateProceduralMap } from './proceduralMap';

test('resolveVisibleBiomeWindow detects upcoming biome boundary 396m ahead without teleporting', () => {
  setActiveProceduralMap(null);
  const win = createVisibleBiomeWindow();

  // Mid-metropolis (500m): entire visible window [456m..896m] is strictly inside metropolis (0..1500m)
  resolveVisibleBiomeWindow(500, win);
  assert.equal(win.hasSplit, false);
  assert.equal(win.near.biome, 'metropolis');
  assert.equal(win.far.biome, 'metropolis');
  assert.equal(win.bridge.visible, false);
  assert.equal(win.ground.hasSplit, false);

  // Approaching Bayside Bridge at 1250m (border at 1500m -> boundaryZ = -250m ahead!)
  resolveVisibleBiomeWindow(1250, win);
  assert.equal(win.hasSplit, true);
  assert.equal(win.boundaryMeters, 1500);
  assert.equal(win.boundaryZ, -250);
  assert.equal(win.player.biome, 'metropolis');
  assert.equal(win.near.biome, 'metropolis');
  assert.equal(win.far.biome, 'bridge');
  assert.equal(win.bridge.visible, true);
  assert.equal(win.ground.hasSplit, true);
  assert.equal(win.ground.nearMode, 'city');
  assert.equal(win.ground.farMode, 'ocean');
  assert.equal(win.ground.needsCoastBulkhead, true);

  // World-space slicing assigns instances on each side of 1500m deterministically
  assert.equal(getSliceAtWorldDistance(win, 1499).biome, 'metropolis');
  assert.equal(getSliceAtWorldDistance(win, 1500).biome, 'bridge');

  // Just past border at 1515m: player is on bridge, metropolis recedes cleanly behind camera (+15m)
  resolveVisibleBiomeWindow(1515, win);
  assert.equal(win.hasSplit, true);
  assert.equal(win.boundaryZ, 15);
  assert.equal(win.player.biome, 'bridge');
  assert.equal(win.near.biome, 'metropolis');
  assert.equal(win.far.biome, 'bridge');
});

test('tunnel entrance and exit spans clamp smoothly and expose sky before exit', () => {
  setActiveProceduralMap(null);
  const win = createVisibleBiomeWindow();
  // Classic Cyber Underpass Tunnel spans [3500m, 5500m)

  // 1. 200m before tunnel entrance (d = 3300m -> entry portal at z = -200m)
  resolveVisibleBiomeWindow(3300, win);
  assert.equal(win.tunnel.visible, true);
  assert.equal(win.tunnel.hasEntryPortal, true);
  assert.equal(win.tunnel.portalEntryZ, -200);
  assert.equal(win.tunnel.visMaxZ, -200);
  assert.equal(win.tunnel.visMinZ, -396);
  assert.equal(win.tunnel.presenceAtPlayer, 0);
  assert.equal(win.tunnel.deepInside, false);
  assert.equal(isWithinTunnelPortalClearance(win.tunnel, 3495, 10), true);
  assert.equal(isWithinTunnelPortalClearance(win.tunnel, 3450, 10), false);

  // 2. Passing directly through entry portal mouth (d = 3502m) -> smooth ramp between 0 and 1
  resolveVisibleBiomeWindow(3502, win);
  assert.ok(win.tunnel.presenceAtPlayer > 0 && win.tunnel.presenceAtPlayer < 1);
  assert.equal(win.tunnel.deepInside, false);

  // 3. Deep inside tunnel (d = 4500m) -> full enclosure, sky dome can safely hide
  resolveVisibleBiomeWindow(4500, win);
  assert.equal(win.tunnel.visible, true);
  assert.equal(win.tunnel.presenceAtPlayer, 1);
  assert.equal(win.tunnel.deepInside, true);
  assert.equal(win.tunnel.visMinZ, -396);
  assert.equal(win.tunnel.visMaxZ, 44);

  // 4. 250m before tunnel exit (d = 5250m -> exit portal at z = -250m, industrial visible ahead!)
  resolveVisibleBiomeWindow(5250, win);
  assert.equal(win.tunnel.visible, true);
  assert.equal(win.tunnel.portalExitZ, -250);
  assert.equal(win.tunnel.visMinZ, -250);
  assert.equal(win.tunnel.visMaxZ, 44);
  assert.equal(win.tunnel.deepInside, false, 'Sky & outside world must be visible through exit mouth');
  assert.equal(win.far.biome, 'industrial');
});

test('starting directly in forced tunnel biome extends bore behind spawn without camera-blocking entry portal', () => {
  const map = generateProceduralMap(777123, { forcedStartBiome: 'tunnel' });
  try {
    setActiveProceduralMap(map);
    const win = createVisibleBiomeWindow();
    resolveVisibleBiomeWindow(0, win);
    assert.equal(win.tunnel.visible, true);
    assert.equal(win.tunnel.hasEntryPortal, false);
    assert.ok(win.tunnel.portalEntryZ >= 44, 'Tunnel shell should extend behind camera at spawn');
    assert.equal(win.tunnel.presenceAtPlayer, 1);
    assert.equal(win.tunnel.deepInside, true);
  } finally {
    setActiveProceduralMap(null);
  }
});

test('fillWorldLockedSpanZs anchors structures to exact road meters with zero drift as player advances', () => {
  const outA = new Float32Array(12);
  const outB = new Float32Array(12);

  // Bridge spans [1500m, 3500m], first pylon at 1546m, spacing 88m
  const countA = fillWorldLockedSpanZs(1500, 3500, 46, 46, 88, 1300, -400, 60, outA);
  assert.ok(countA > 0);
  // First pylon is at worldDist = 1546m -> z = 1300 - 1546 = -246m
  assert.equal(outA[0], -246);
  assert.equal(outA[1], -246 - 88);

  // Advance player by exactly 37.5m -> every pylon must move closer by exactly +37.5m (zero drift!)
  const countB = fillWorldLockedSpanZs(1500, 3500, 46, 46, 88, 1337.5, -400, 60, outB);
  assert.ok(countB >= countA);
  assert.equal(outB[0], -246 + 37.5);
  assert.equal(outB[1], -246 - 88 + 37.5);

  // Ensure no pylon ever spawns past zoneEndMeters - endInset (3454m)
  const outEnd = new Float32Array(12);
  const countEnd = fillWorldLockedSpanZs(1500, 3500, 46, 46, 88, 3400, -400, 60, outEnd);
  for (let i = 0; i < countEnd; i++) {
    const worldDist = 3400 - outEnd[i];
    assert.ok(worldDist >= 1546 && worldDist <= 3454, `Out-of-bounds span at ${worldDist}m`);
  }
});
