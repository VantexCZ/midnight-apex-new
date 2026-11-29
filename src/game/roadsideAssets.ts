import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m4 = new THREE.Matrix4();
const _v3 = new THREE.Vector3();
const _eu = new THREE.Euler();
const _q4 = new THREE.Quaternion();
const _s3 = new THREE.Vector3();

function bake(
  geo: THREE.BufferGeometry,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  _v3.set(x, y, z);
  _eu.set(rx, ry, rz);
  _q4.setFromEuler(_eu);
  _s3.set(sx, sy, sz);
  _m4.compose(_v3, _q4, _s3);
  g.applyMatrix4(_m4);
  if (!g.attributes.normal) g.computeVertexNormals();
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

function mergeList(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error('Failed to merge roadside asset geometries');
  }
  return merged;
}

function detHash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Generates a realistic urban roadside street tree:
 * - Tapered branching dark bark trunk & limbs (grounded at y = 0)
 * - Dense 3D multi-card botanical foliage canopy designed for alpha-cutout leaf clusters,
 *   with smooth outward-biased spherical crown normals so overhead streetlamps & moonlight
 *   shade the tree volumetrically instead of showing flat polygon facets.
 */
export function createRoadsideTreeGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  foliageGeo: THREE.BufferGeometry;
} {
  const trunkParts: THREE.BufferGeometry[] = [];
  const mainTrunk = new THREE.CylinderGeometry(0.14, 0.32, 5.2, 8);
  const flareBase = new THREE.CylinderGeometry(0.30, 0.44, 0.7, 8);
  const branchA = new THREE.CylinderGeometry(0.06, 0.14, 3.1, 6);
  const branchB = new THREE.CylinderGeometry(0.06, 0.13, 2.9, 6);
  const branchC = new THREE.CylinderGeometry(0.05, 0.12, 2.7, 6);
  const branchD = new THREE.CylinderGeometry(0.05, 0.11, 2.6, 6);

  trunkParts.push(
    bake(flareBase, 0, 0.35, 0),
    bake(mainTrunk, 0, 2.6, 0, 0.02, 0, -0.02),
    bake(branchA, 0.72, 4.9, 0.38, 0.34, 0, -0.56),
    bake(branchB, -0.68, 4.8, -0.30, -0.28, 0, 0.52),
    bake(branchC, 0.18, 5.3, -0.66, -0.48, 0, -0.16),
    bake(branchD, -0.24, 5.4, 0.62, 0.46, 0, 0.22),
  );
  mainTrunk.dispose();
  flareBase.dispose();
  branchA.dispose();
  branchB.dispose();
  branchC.dispose();
  branchD.dispose();

  // 36 layered botanical foliage bough cards arranged organically across 3 crown tiers
  const foliageParts: THREE.BufferGeometry[] = [];
  const rawCard = new THREE.PlaneGeometry(1, 1, 1, 1);

  const crownCenterY = 6.95;
  const tiers: Array<{ count: number; yBase: number; yJitter: number; radius: number; cardSize: number }> = [
    { count: 14, yBase: 5.7, yJitter: 0.75, radius: 1.85, cardSize: 2.95 },
    { count: 13, yBase: 7.1, yJitter: 0.85, radius: 1.65, cardSize: 2.85 },
    { count: 9, yBase: 8.45, yJitter: 0.55, radius: 0.95, cardSize: 2.45 },
  ];

  let cardSeed = 1;
  for (const tier of tiers) {
    for (let i = 0; i < tier.count; i++) {
      const h1 = detHash(cardSeed * 13.7);
      const h2 = detHash(cardSeed * 29.3);
      const h3 = detHash(cardSeed * 53.1);
      const h4 = detHash(cardSeed * 71.9);
      cardSeed++;

      const angle = (i / tier.count) * Math.PI * 2 + (h1 - 0.5) * 0.55;
      const r = tier.radius * (0.65 + h2 * 0.55);
      const cx = Math.cos(angle) * r;
      const cz = Math.sin(angle) * r;
      const cy = tier.yBase + (h3 - 0.5) * tier.yJitter;

      const s = tier.cardSize * (0.82 + h4 * 0.36);
      // Tilt cards organically outward & cross-pitched so silhouette is dense from every angle
      const rx = (h2 - 0.5) * 1.15;
      const ry = angle + (h3 - 0.5) * 1.4;
      const rz = (h4 - 0.5) * 0.9;

      foliageParts.push(bake(rawCard, cx, cy, cz, rx, ry, rz, s, s, 1));
    }
  }
  rawCard.dispose();

  const foliageGeo = mergeList(foliageParts);

  // Volumetric spherical canopy normal transfer: smooth outward normals from crown center
  // so streetlamp & moonlight shading wraps smoothly across the entire tree crown!
  const posAttr = foliageGeo.attributes.position;
  const normAttr = foliageGeo.attributes.normal;
  const tmpDir = new THREE.Vector3();
  for (let i = 0; i < posAttr.count; i++) {
    tmpDir.set(
      posAttr.getX(i),
      (posAttr.getY(i) - crownCenterY) * 1.15 + 0.55,
      posAttr.getZ(i),
    );
    if (tmpDir.lengthSq() < 1e-6) {
      tmpDir.set(0, 1, 0);
    } else {
      tmpDir.normalize();
    }
    normAttr.setXYZ(i, tmpDir.x, tmpDir.y, tmpDir.z);
  }
  normAttr.needsUpdate = true;

  return {
    trunkGeo: mergeList(trunkParts),
    foliageGeo,
  };
}

/**
 * Generates a realistic mid-rise urban building block (3-7 stories) normalized to unit footprint
 * (width=1, depth=1, height=1, grounded at y=0) with architectural parapet walls,
 * cantilevered awning/balcony cornices, rooftop elevator bulkhead, water tower, and HVAC units.
 */
export function createMidriseBuildingGeometries(): {
  facadeGeo: THREE.BufferGeometry;
  roofGeo: THREE.BufferGeometry;
} {
  const facadeRaw = new THREE.BoxGeometry(1, 1, 1);
  const facadeGeo = bake(facadeRaw, 0, 0.5, 0);
  facadeRaw.dispose();

  const roofParts: THREE.BufferGeometry[] = [];
  const parapetX = new THREE.BoxGeometry(1.04, 0.055, 0.055);
  const parapetZ = new THREE.BoxGeometry(0.055, 0.055, 1.04);
  const bulkhead = new THREE.BoxGeometry(0.32, 0.14, 0.28);
  const hvacA = new THREE.BoxGeometry(0.22, 0.075, 0.16);
  const hvacB = new THREE.BoxGeometry(0.16, 0.065, 0.14);
  const waterTank = new THREE.CylinderGeometry(0.085, 0.085, 0.14, 8);
  const awning = new THREE.BoxGeometry(1.06, 0.032, 1.06);

  roofParts.push(
    // Roof parapet perimeter
    bake(parapetX, 0, 1.025, 0.49),
    bake(parapetX, 0, 1.025, -0.49),
    bake(parapetZ, 0.49, 1.025, 0),
    bake(parapetZ, -0.49, 1.025, 0),
    // Ground-floor storefront cornice/awning ledge (at ~18% building height)
    bake(awning, 0, 0.20, 0),
    // Rooftop mechanical bulkhead, HVAC chillers & water tank
    bake(bulkhead, -0.18, 1.07, -0.14),
    bake(hvacA, 0.22, 1.038, 0.18),
    bake(hvacB, 0.24, 1.032, -0.18),
    bake(waterTank, -0.22, 1.18, 0.22),
  );

  parapetX.dispose();
  parapetZ.dispose();
  bulkhead.dispose();
  hvacA.dispose();
  hvacB.dispose();
  waterTank.dispose();
  awning.dispose();

  return {
    facadeGeo,
    roofGeo: mergeList(roofParts),
  };
}

/**
 * Generates Archetype A: Stepped Modern Glass Corporate Skyscraper (normalized footprint 1x1, height 1, y in [0, 1])
 * with lower podium, main tapered shaft, upper architectural setback tier, and roof mechanical fins.
 */
export function createSteppedGlassTowerGeometries(): {
  facadeGeo: THREE.BufferGeometry;
  detailGeo: THREE.BufferGeometry;
} {
  const facadeParts: THREE.BufferGeometry[] = [];
  const lower = new THREE.BoxGeometry(1.0, 0.62, 1.0);
  const upper = new THREE.BoxGeometry(0.84, 0.28, 0.84);
  const crown = new THREE.BoxGeometry(0.66, 0.12, 0.66);

  facadeParts.push(
    bake(lower, 0, 0.31, 0),
    bake(upper, 0, 0.76, 0),
    bake(crown, 0, 0.96, 0),
  );
  lower.dispose();
  upper.dispose();
  crown.dispose();

  const detailParts: THREE.BufferGeometry[] = [];
  const bandLower = new THREE.BoxGeometry(1.03, 0.018, 1.03);
  const bandUpper = new THREE.BoxGeometry(0.87, 0.016, 0.87);
  const penthouse = new THREE.BoxGeometry(0.42, 0.055, 0.42);
  const mast = new THREE.CylinderGeometry(0.012, 0.025, 0.18, 6);

  detailParts.push(
    bake(bandLower, 0, 0.62, 0),
    bake(bandUpper, 0, 0.90, 0),
    bake(penthouse, 0, 1.045, 0),
    bake(mast, -0.09, 1.14, 0.06),
    bake(mast, 0.10, 1.11, -0.07, 0, 0, 0, 0.8, 0.72, 0.8),
  );
  bandLower.dispose();
  bandUpper.dispose();
  penthouse.dispose();
  mast.dispose();

  return {
    facadeGeo: mergeList(facadeParts),
    detailGeo: mergeList(detailParts),
  };
}

/**
 * Generates Archetype B: Ribbed Architectural Concrete & Glass Tower (normalized 1x1x1, grounded at y=0)
 * with external structural corner pilasters, recessed mid-level sky-lobby, and helipad penthouse.
 */
export function createRibbedTowerGeometries(): {
  facadeGeo: THREE.BufferGeometry;
  detailGeo: THREE.BufferGeometry;
} {
  const facadeRaw = new THREE.BoxGeometry(0.94, 0.98, 0.94);
  const facadeGeo = bake(facadeRaw, 0, 0.49, 0);
  facadeRaw.dispose();

  const detailParts: THREE.BufferGeometry[] = [];
  const cornerCol = new THREE.BoxGeometry(0.11, 1.0, 0.11);
  const midRib = new THREE.BoxGeometry(0.05, 0.98, 0.05);
  const cornice = new THREE.BoxGeometry(1.04, 0.032, 1.04);
  const helipad = new THREE.CylinderGeometry(0.28, 0.30, 0.03, 12);

  for (const sx of [-0.46, 0.46]) {
    for (const sz of [-0.46, 0.46]) {
      detailParts.push(bake(cornerCol, sx, 0.50, sz));
    }
    detailParts.push(
      bake(midRib, sx, 0.49, 0),
      bake(midRib, 0, 0.49, sx),
    );
  }
  detailParts.push(
    bake(cornice, 0, 0.995, 0),
    bake(cornice, 0, 0.52, 0),
    bake(helipad, 0, 1.025, 0),
  );

  cornerCol.dispose();
  midRib.dispose();
  cornice.dispose();
  helipad.dispose();

  return {
    facadeGeo,
    detailGeo: mergeList(detailParts),
  };
}

/**
 * Generates a realistic highway cross-street overpass bridge spanning cleanly above the expressway:
 * - Sculpted reinforced concrete box girders + tapered abutment piers flanking the highway
 * - Galvanized steel pedestrian safety railings & overhead cross-road lamp standards
 * - Warm glowing overhead deck light fixtures
 */
export function createOverpassBridgeGeometries(roadWidth: number): {
  concreteGeo: THREE.BufferGeometry;
  steelGeo: THREE.BufferGeometry;
  lightGeo: THREE.BufferGeometry;
} {
  const span = roadWidth + 28;
  const pierX = roadWidth * 0.5 + 3.2;
  const deckY = 7.6;

  const concParts: THREE.BufferGeometry[] = [];
  const mainDeck = new THREE.BoxGeometry(span, 1.35, 8.6);
  const soffitBeam = new THREE.BoxGeometry(span, 0.42, 7.2);
  const parapetWall = new THREE.BoxGeometry(span, 1.05, 0.42);
  const pierShaft = new THREE.CylinderGeometry(0.75, 0.96, deckY + 6.4, 10);
  const pierCap = new THREE.BoxGeometry(2.4, 0.95, 8.2);
  const abutment = new THREE.BoxGeometry(8.0, deckY + 7.2, 9.6);

  concParts.push(
    bake(mainDeck, 0, deckY, 0),
    bake(soffitBeam, 0, deckY - 0.84, 0),
    bake(parapetWall, 0, deckY + 1.15, 4.1),
    bake(parapetWall, 0, deckY + 1.15, -4.1),
  );
  for (const side of [-1, 1]) {
    concParts.push(
      bake(pierShaft, side * pierX, (deckY - 6.4) * 0.5, -2.2),
      bake(pierShaft, side * pierX, (deckY - 6.4) * 0.5, 2.2),
      bake(pierCap, side * pierX, deckY - 0.9, 0),
      bake(abutment, side * (span * 0.5 + 2.6), (deckY - 5.6) * 0.5, 0),
    );
  }
  mainDeck.dispose();
  soffitBeam.dispose();
  parapetWall.dispose();
  pierShaft.dispose();
  pierCap.dispose();
  abutment.dispose();

  const steelParts: THREE.BufferGeometry[] = [];
  const railBar = new THREE.BoxGeometry(span, 0.08, 0.08);
  const fencePost = new THREE.BoxGeometry(0.08, 1.35, 0.08);
  const deckLampPole = new THREE.CylinderGeometry(0.07, 0.11, 5.2, 7);

  for (const rz of [-4.1, 4.1]) {
    steelParts.push(
      bake(railBar, 0, deckY + 2.15, rz),
      bake(railBar, 0, deckY + 2.75, rz),
    );
    for (let x = -span * 0.46; x <= span * 0.46; x += 4.2) {
      steelParts.push(bake(fencePost, x, deckY + 2.25, rz));
    }
  }
  for (const lx of [-10, 0, 10]) {
    steelParts.push(bake(deckLampPole, lx, deckY + 3.4, -3.6));
  }
  railBar.dispose();
  fencePost.dispose();
  deckLampPole.dispose();

  const lightParts: THREE.BufferGeometry[] = [];
  const lampHead = new THREE.BoxGeometry(0.85, 0.18, 0.36);
  const underStrip = new THREE.BoxGeometry(2.6, 0.10, 0.28);
  for (const lx of [-10, 0, 10]) {
    lightParts.push(bake(lampHead, lx, deckY + 6.0, -3.2));
  }
  for (const ux of [-4.5, 0, 4.5]) {
    lightParts.push(bake(underStrip, ux, deckY - 1.06, 0));
  }
  lampHead.dispose();
  underStrip.dispose();

  return {
    concreteGeo: mergeList(concParts),
    steelGeo: mergeList(steelParts),
    lightGeo: mergeList(lightParts),
  };
}

/**
 * Generates an acoustic highway sound-barrier bay (4.0m long along Z, 2.35m tall above barrier cap)
 * consisting of galvanized steel H-beam frame + recessed translucent tinted glass pane.
 */
export function createAcousticWallBayGeometries(): {
  frameGeo: THREE.BufferGeometry;
  paneGeo: THREE.BufferGeometry;
} {
  const frameParts: THREE.BufferGeometry[] = [];
  const hPost = new THREE.BoxGeometry(0.14, 2.45, 0.16);
  const topRail = new THREE.BoxGeometry(0.10, 0.10, 4.0);
  const midRail = new THREE.BoxGeometry(0.08, 0.08, 4.0);
  const baseCurb = new THREE.BoxGeometry(0.18, 0.24, 4.0);

  frameParts.push(
    bake(hPost, 0, 1.22, -2.0),
    bake(hPost, 0, 1.22, 2.0),
    bake(topRail, 0, 2.42, 0),
    bake(midRail, 0, 1.28, 0),
    bake(baseCurb, 0, 0.12, 0),
  );
  hPost.dispose();
  topRail.dispose();
  midRail.dispose();
  baseCurb.dispose();

  const paneRaw = new THREE.BoxGeometry(0.04, 2.18, 3.84);
  const paneGeo = bake(paneRaw, 0, 1.32, 0);
  paneRaw.dispose();

  return {
    frameGeo: mergeList(frameParts),
    paneGeo,
  };
}

/**
 * Generates a roadside highway infrastructure unit (tall cantilevered sign post + emergency SOS box + backing).
 */
export function createRoadsideSignPostGeometries(): {
  postGeo: THREE.BufferGeometry;
  signBoardGeo: THREE.BufferGeometry;
  sosBoxGeo: THREE.BufferGeometry;
} {
  const postParts: THREE.BufferGeometry[] = [];
  const pole = new THREE.CylinderGeometry(0.065, 0.085, 4.1, 7);
  const bracket = new THREE.BoxGeometry(0.92, 0.06, 0.07);
  const flange = new THREE.BoxGeometry(0.28, 0.08, 0.28);

  postParts.push(
    bake(pole, 0, 2.05, 0),
    bake(bracket, 0, 3.85, 0.04),
    bake(bracket, 0, 3.25, 0.04),
    bake(flange, 0, 0.04, 0),
  );
  pole.dispose();
  bracket.dispose();
  flange.dispose();

  // Sign face centered on pole facing +Z (toward oncoming driver on both highway shoulders)
  const boardRaw = new THREE.BoxGeometry(1.15, 1.35, 0.055);
  const signBoardGeo = bake(boardRaw, 0, 3.55, 0.09);
  boardRaw.dispose();

  // Highway SOS call box mounted at chest height on shoulder post
  const sosRaw = new THREE.BoxGeometry(0.28, 0.56, 0.22);
  const sosBoxGeo = bake(sosRaw, 0, 1.45, 0.14);
  sosRaw.dispose();

  return {
    postGeo: mergeList(postParts),
    signBoardGeo,
    sosBoxGeo,
  };
}

/**
 * Generates a massive reinforced concrete elevated-expressway T-pier dropping down below the deck.
 */
export function createViaductPierGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const col = new THREE.BoxGeometry(1.45, 6.4, 1.95);
  const cap = new THREE.BoxGeometry(3.8, 0.92, 2.35);
  const baseFoot = new THREE.BoxGeometry(2.15, 0.7, 2.65);

  parts.push(
    bake(col, 0, -3.5, 0),
    bake(cap, 0, -0.55, 0),
    bake(baseFoot, 0, -6.5, 0),
  );
  col.dispose();
  cap.dispose();
  baseFoot.dispose();
  return mergeList(parts);
}

/**
 * Generates a realistic Steel Billboard Truss Frame mounted on building facades or roadside pylons
 * with overhead spotlight arms. Normalized to 1x1 face facing +X (rotated per side).
 */
export function createBillboardFrameGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const borderTop = new THREE.BoxGeometry(0.22, 0.06, 1.06);
  const borderSide = new THREE.BoxGeometry(0.22, 1.06, 0.06);
  const backPanel = new THREE.BoxGeometry(0.14, 1.02, 1.02);
  const lampArm = new THREE.BoxGeometry(0.24, 0.03, 0.03);

  parts.push(
    bake(backPanel, -0.10, 0, 0),
    bake(borderTop, -0.02, 0.52, 0),
    bake(borderTop, -0.02, -0.52, 0),
    bake(borderSide, -0.02, 0, 0.52),
    bake(borderSide, -0.02, 0, -0.52),
    bake(lampArm, 0.12, 0.53, -0.30),
    bake(lampArm, 0.12, 0.53, 0.0),
    bake(lampArm, 0.12, 0.53, 0.30),
  );

  borderTop.dispose();
  borderSide.dispose();
  backPanel.dispose();
  lampArm.dispose();
  return mergeList(parts);
}

/**
 * Generates a towering industrial waterfront container gantry crane + fuel silo silhouette
 * for the Kanto Industrial Waterfront biome.
 */
export function createIndustrialCraneGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const leg = new THREE.BoxGeometry(1.1, 34, 1.1);
  const beam = new THREE.BoxGeometry(16, 1.4, 1.6);
  const boom = new THREE.BoxGeometry(44, 1.8, 2.2);
  const cab = new THREE.BoxGeometry(3.8, 2.8, 2.6);
  const stay = new THREE.CylinderGeometry(0.22, 0.22, 22, 5);

  parts.push(
    bake(leg, -6.5, 17, -4.5, 0, 0, -0.06),
    bake(leg, 6.5, 17, -4.5, 0, 0, 0.06),
    bake(leg, -6.5, 17, 4.5, 0, 0, -0.06),
    bake(leg, 6.5, 17, 4.5, 0, 0, 0.06),
    bake(beam, 0, 14, -4.5),
    bake(beam, 0, 14, 4.5),
    bake(beam, 0, 29, -4.5, 0, 0, 0, 0.72, 1, 1),
    bake(beam, 0, 29, 4.5, 0, 0, 0, 0.72, 1, 1),
    bake(boom, -6, 28, 0),
    bake(cab, -12, 25.5, 0),
    bake(stay, -12, 34, 0, 0, 0, 0.82),
    bake(stay, 8, 34, 0, 0, 0, -0.82),
  );
  leg.dispose();
  beam.dispose();
  boom.dispose();
  cab.dispose();
  stay.dispose();
  return mergeList(parts);
}

/**
 * Generates a 360-degree distant horizon mountain & far metropolitan ridge ring (radius ~345m)
 * that grounds the sky dome and eliminates any barren horizon void at the end of the highway.
 */
export function createHorizonSilhouetteGeometry(radius = 345, segments = 96): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];

  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;

    const ridgeHeight = (a: number) => {
      const mtn =
        16 +
        Math.sin(a * 5 + 0.4) * 11 +
        Math.cos(a * 11 - 1.2) * 7 +
        Math.sin(a * 23 + 2.1) * 4.5;
      // Subtle stepped urban horizon bumps
      const city = Math.floor(detHash(Math.round(a * 14)) * 3) * 6;
      return Math.max(8, mtn + city);
    };

    const h0 = ridgeHeight(a0);
    const h1 = ridgeHeight(a1);
    const yBase = -14;

    const x0 = Math.cos(a0) * radius;
    const z0 = Math.sin(a0) * radius;
    const x1 = Math.cos(a1) * radius;
    const z1 = Math.sin(a1) * radius;

    const u0 = i / segments;
    const u1 = (i + 1) / segments;

    // Inward-facing cylinder strip (viewed from inside the ring toward horizon)
    positions.push(x0, yBase, z0, x1, h1, z1, x0, h0, z0);
    uvs.push(u0, 0, u1, 1, u0, 1);

    positions.push(x0, yBase, z0, x1, yBase, z1, x1, h1, z1);
    uvs.push(u0, 0, u1, 0, u1, 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
