import { bar, panel } from './modelParts';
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
  // Fold each leaf cluster along its spine so edge-on branches keep volume.
  const rawCard = new THREE.PlaneGeometry(1, 1, 2, 1);
  rawCard.attributes.position.setZ(1, 0.19);
  rawCard.attributes.position.setZ(4, 0.12);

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
  const facadeGeo = mergeList([
    bake(facadeRaw, 0, 0.10, 0, 0, 0, 0, 0.94, 0.2, 0.94),
    bake(facadeRaw, 0, 0.60, 0, 0, 0, 0, 1, 0.80, 1),
  ]);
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
    bake(waterTank, -0.22, 1.055, 0.22, 0, 0, 0, 0.56, 0.86, 0.56),
    bake(awning, 0, 0.58, 0, 0, 0, 0, 0.98, 0.48, 0.98),
    bake(awning, 0, 0.93, 0, 0, 0, 0, 0.98, 0.48, 0.98),
    ...[-1, 1].flatMap(side => [-0.38, 0.38].map(z =>
      bar([side * 0.48, 0, z], [side * 0.48, 0.2, z], 0.055))),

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
    bake(upper, 0.067, 0.76, -0.067),
    bake(crown, 0.145, 0.96, -0.145),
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
    bake(bandUpper, 0.067, 0.90, -0.067),
    bake(penthouse, 0.125, 1.045, -0.125),
    bake(mast, 0.04, 1.14, -0.04),
    bake(mast, 0.10, 1.11, -0.07, 0, 0, 0, 0.8, 0.72, 0.8),
  );
  for (const z of [-0.41, 0.04]) {
    detailParts.push(bar([0.497, 0, z], [0.497, 1.03, z], 0.036));
    detailParts.push(bar([-z, 0, -0.497], [-z, 1.03, -0.497], 0.036));
  }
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
  const facadeGeo = mergeList([
    bake(facadeRaw, 0, 0.24, 0, 0, 0, 0, 1, 0.49, 1),
    bake(facadeRaw, 0, 0.50, 0, 0, 0, 0, 0.80, 0.05, 0.80),
    bake(facadeRaw, 0, 0.75, 0, 0, 0, 0, 1, 0.47, 1),
  ]);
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
    bake(cornice, 0, 0.52, 0, 0, 0, 0, 1, 0.55, 1),
    bake(cornice, 0, 0.48, 0, 0, 0, 0, 1, 0.55, 1),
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
  for (const z of [-3.1, -1.55, 0, 1.55, 3.1]) {
    concParts.push(bake(soffitBeam, 0, deckY - 1.11, z, 0, 0, 0, 1, 0.64, 0.07));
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
    steelParts.push(bake(deckLampPole, lx, deckY + 3.4, -3.6),
      bar([lx, deckY + 5.94, -3.6], [lx, deckY + 6.08, -3.2], 0.12));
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
    for (const z of [-3.1, 3.1]) lightParts.push(bake(underStrip, ux, deckY - 1.26, z));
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
    bake(topRail, 0.17, 2.82, 0),
    ...[-2, 2].map(z => bar([0, 2.4, z], [0.17, 2.82, z], 0.12)),
    bake(midRail, 0, 0.47, 0),
    bake(midRail, 0, 1.28, 0),
    bake(baseCurb, 0, 0.12, 0),
  );
  hPost.dispose();
  topRail.dispose();
  midRail.dispose();
  baseCurb.dispose();

  const paneRaw = new THREE.BoxGeometry(0.04, 2.18, 3.84);
  const paneGeo = mergeList([
    bake(paneRaw, 0, 1.32, 0),
    bake(paneRaw, 0.085, 2.62, 0, 0, 0, -0.40, 1, 0.2, 1),
  ]);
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
    bake(flange, 0, 1.76, 0.15, 0.16, 0, 0, 1.32, 0.58, 1.28),
    bake(flange, 0, 1.48, 0.25, 0, 0, 0, 0.62, 2.6, 0.08),
    bake(bracket, 0, 4.24, 0.07, 0, 0, 0, 1.31, 1.4, 2.4),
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
    ...[-1, 1].map(side => bar([0, -3.6, 0], [side * 1.46, -0.95, 0], 0.63, 1.78)),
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
    bar([0, 28, 0], [0, 41, 0], 1.1),
    ...[-5.7, 5.7].map(x => bar([x, 28.5, -4.5], [x, 28.5, 4.5], 1.3)),
    ...[-27, -16, 15].map(x => bar([0, 41, 0], [x, 28, 0], 0.29)),
    ...[-22, -19].map(x => bar([x, 15, 0], [x, 28, 0], 0.13)),
    bar([-23, 15, 0], [-18, 15, 0], 1.25, 0.7),
  );
  leg.dispose();
  beam.dispose();
  boom.dispose();
  cab.dispose();

  return mergeList(parts);
}

/**
 * Generates a 360-degree distant horizon mountain & far metropolitan ridge ring (radius ~345m)
 * that grounds the sky dome and eliminates any barren horizon void at the end of the highway.
 * Accepts a procedural `profileSeed` so every generated map has its own skyline & ridge profile.
 */
export function createHorizonSilhouetteGeometry(
  radius = 345,
  segments = 96,
  profileSeed = 0,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const pA = 0.4 + profileSeed * 1.17;
  const pB = -1.2 + profileSeed * 2.31;
  const pC = 2.1 + profileSeed * 0.73;

  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;

    const ridgeHeight = (a: number) => {
      const mtn =
        16 +
        Math.sin(a * 5 + pA) * 11 +
        Math.cos(a * 11 + pB) * 7 +
        Math.sin(a * 23 + pC) * 4.5;
      // Subtle stepped urban horizon bumps varied by map seed
      const city = Math.floor(detHash(Math.round(a * 14) + profileSeed * 19.3) * 3) * 6;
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

/**
 * Generates a monumental highway Suspension Bridge Tower Pylon + Catenary Main Cables + Vertical Suspenders
 * that straddles the expressway deck in the `bridge` biome.
 * Spans `spanLength` along Z (default 92m) so repeated instances form a continuous golden-gate/bay-bridge span.
 */
export function createBridgeSuspensionSpanGeometries(
  roadWidth: number,
  spanLength = 92,
): {
  towerGeo: THREE.BufferGeometry;
  cableGeo: THREE.BufferGeometry;
  lightGeo: THREE.BufferGeometry;
} {
  const halfSpanX = roadWidth * 0.5 + 2.55;
  const towerHeight = 44;
  const halfZ = spanLength * 0.5;

  const towerParts: THREE.BufferGeometry[] = [];
  const mainLeg = new THREE.BoxGeometry(1.55, towerHeight + 10, 2.2);
  const legCap = new THREE.BoxGeometry(2.05, 1.4, 2.7);
  const crossPortal = new THREE.BoxGeometry(halfSpanX * 2 + 1.2, 1.85, 1.65);

  const saddle = new THREE.BoxGeometry(1.6, 1.15, 3.2);
  const pierFoot = new THREE.BoxGeometry(3.2, 9.0, 5.4);

  for (const side of [-1, 1]) {
    const px = side * halfSpanX;
    // Slight inward architectural taper via subtle Z-roll + lower ocean pier footing
    towerParts.push(
      bake(mainLeg, px, towerHeight * 0.5 - 5.0, 0, 0, 0, side * 0.022),
      bake(legCap, px * 0.96, towerHeight - 0.5, 0),
      bake(saddle, px * 0.96, towerHeight + 0.55, 0),
      bake(pierFoot, px * 1.03, -5.5, 0),
    );
  }

  // Horizontal portal struts high above traffic clearance (y = 14.5, 27.5, 40.2) + X-bracing
  towerParts.push(
    bake(crossPortal, 0, 14.5, 0),
    bake(crossPortal, 0, 27.5, 0, 0, 0, 0, 0.97, 0.92, 0.92),
    bake(crossPortal, 0, 40.2, 0, 0, 0, 0, 0.94, 0.95, 0.95),
    ...[-1, 1].flatMap(side => [
      bar([side * halfSpanX, 14.5, 0], [0, 27.5, 0], 0.72),
      bar([0, 27.5, 0], [side * halfSpanX * 0.94, 40.2, 0], 0.72),
      bar([side * halfSpanX, 10.1, 0], [side * (halfSpanX - 4.4), 14.5, 0], 1.02),
    ]),
  );

  mainLeg.dispose();
  legCap.dispose();
  crossPortal.dispose();

  saddle.dispose();
  pierFoot.dispose();

  // Catenary main suspension cables (TubeGeometry) + vertical steel suspender ropes along both flanks
  const cableParts: THREE.BufferGeometry[] = [];
  const lightParts: THREE.BufferGeometry[] = [];
  const cableLamp = new THREE.OctahedronGeometry(0.31);
  const cableSagLowY = 10.5;
  const cablePeakY = towerHeight + 0.3;

  for (const side of [-1, 1]) {
    const cx = side * (halfSpanX - 0.12);
    const curvePts: THREE.Vector3[] = [];
    const steps = 16;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps; // 0..1 across [-halfZ, +halfZ]
      const z = -halfZ + t * spanLength;
      // Catenary curve peaking at tower (z=0) and dipping smoothly to midspan (±halfZ)
      const u = Math.abs(z) / halfZ; // 0 at tower, 1 at midspan
      const y = cablePeakY - (cablePeakY - cableSagLowY) * (1 - (1 - u) * (1 - u));
      curvePts.push(new THREE.Vector3(cx, y, z));
    }
    const cableCurve = new THREE.CatmullRomCurve3(curvePts);
    const mainCable = new THREE.TubeGeometry(cableCurve, 20, 0.34, 6, false);
    cableParts.push(bake(mainCable, 0, 0, 0));
    mainCable.dispose();

    // Follow the same spline as the catenary, with lenses facing the road.
    for (let j = 0; j < 32; j++) {
      const pt = cableCurve.getPointAt((j + 0.5) / 32);
      lightParts.push(bake(cableLamp, pt.x - side * 0.35, pt.y - 0.16, pt.z));
    }

    // Vertical suspender hanger cables every ~11.5m anchoring the main cable down to the bridge deck
    const hangerStep = spanLength / 8;
    const unitHanger = new THREE.CylinderGeometry(0.065, 0.065, 1, 5);
    for (let h = -3; h <= 3; h++) {
      if (h === 0) continue; // tower stands at z=0
      const hz = h * hangerStep;
      const u = Math.abs(hz) / halfZ;
      const topY = cablePeakY - (cablePeakY - cableSagLowY) * (1 - (1 - u) * (1 - u));
      const hLen = Math.max(2, topY - 0.5);
      cableParts.push(bake(unitHanger, cx, 0.5 + hLen * 0.5, hz, 0, 0, 0, 1, hLen, 1));
    }
    unitHanger.dispose();
  }

  // Structural steel outer deck girders anchoring the suspender ropes along both bridge flanks
  const deckGirder = new THREE.BoxGeometry(0.46, 0.85, spanLength, 1, 1, 8);
  for (const side of [-1, 1]) {
    towerParts.push(bake(deckGirder, side * (halfSpanX - 0.12), 0.36, 0));
  }
  deckGirder.dispose();

  // Illuminated summit aviation beacons + sleek pylon accent strips + spaced hanger-anchor marker LEDs
  cableLamp.dispose();
  const beacon = new THREE.SphereGeometry(0.68, 8, 6);
  const pylonStrip = new THREE.BoxGeometry(0.18, 22, 0.22);
  const anchorLed = new THREE.BoxGeometry(0.16, 0.22, 0.95);
  const hangerStep = spanLength / 8;
  for (const side of [-1, 1]) {
    const px = side * (halfSpanX - 0.68);
    lightParts.push(
      bake(beacon, side * (halfSpanX * 0.96), towerHeight + 1.65, 0),
      bake(pylonStrip, px, 24.5, 1.1, 0, 0, side * 0.022),
      bake(pylonStrip, px, 24.5, -1.1, 0, 0, side * 0.022),
    );
    for (let h = -3; h <= 3; h++) {
      if (h === 0) continue;
      lightParts.push(bake(anchorLed, side * (halfSpanX - 0.42), 1.05, h * hangerStep));
    }
  }
  beacon.dispose();
  pylonStrip.dispose();
  anchorLed.dispose();

  return {
    towerGeo: mergeList(towerParts),
    cableGeo: mergeList(cableParts),
    lightGeo: mergeList(lightParts),
  };
}

/**
 * Generates a composite Industrial Waterfront Petrochemical Silo Cluster + Refinery Flare Stack
 * (grounded at y = 0) for the `industrial` port/refinery biome.
 */
export function createIndustrialSiloClusterGeometries(): {
  tankGeo: THREE.BufferGeometry;
  stackGeo: THREE.BufferGeometry;
  beaconGeo: THREE.BufferGeometry;
} {
  const tankParts: THREE.BufferGeometry[] = [];
  const pad = new THREE.BoxGeometry(20, 1.2, 16);
  const mainTank = new THREE.CylinderGeometry(5.2, 5.2, 13.5, 16);
  const dome = new THREE.SphereGeometry(5.2, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const subTank = new THREE.CylinderGeometry(3.4, 3.4, 10.5, 14);
  const subDome = new THREE.SphereGeometry(3.4, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const ribBand = new THREE.CylinderGeometry(5.45, 5.45, 0.45, 16);
  const pipeBridge = new THREE.CylinderGeometry(0.45, 0.45, 10.5, 8);
  pipeBridge.rotateZ(Math.PI / 2);

  tankParts.push(
    bake(pad, 0, 0.6, 0),
    bake(mainTank, -3.4, 7.95, 0),
    bake(dome, -3.4, 14.7, 0, 0, 0, 0, 1, 0.45, 1),
    bake(ribBand, -3.4, 5.2, 0),
    bake(ribBand, -3.4, 10.4, 0),
    bake(subTank, 5.2, 6.45, 1.6),
    bake(subDome, 5.2, 11.7, 1.6, 0, 0, 0, 1, 0.45, 1),
    bake(pipeBridge, 1.2, 10.8, 0.6),
  );
  pad.dispose();
  mainTank.dispose();
  dome.dispose();
  subTank.dispose();
  subDome.dispose();
  ribBand.dispose();
  pipeBridge.dispose();

  // Tall tapered steel refinery exhaust / flare stack + structural collar rings + catwalk
  const stackParts: THREE.BufferGeometry[] = [];
  const stack = new THREE.CylinderGeometry(0.95, 2.25, 42, 12);
  const stackCollar = new THREE.CylinderGeometry(1.75, 1.85, 0.9, 12);
  const stackRim = new THREE.CylinderGeometry(1.35, 1.05, 1.6, 12);
  const catwalk = new THREE.BoxGeometry(10.5, 0.35, 1.4);
  const gantryLeg = new THREE.BoxGeometry(0.45, 14.5, 0.45);

  stackParts.push(
    bake(stack, 4.6, 21.0, -4.4),
    bake(stackCollar, 4.6, 16.0, -4.4),
    bake(stackCollar, 4.6, 29.0, -4.4, 0, 0, 0, 0.82, 1, 0.82),
    bake(stackRim, 4.6, 42.2, -4.4),
    bake(catwalk, 1.0, 14.2, -1.6),
    bake(gantryLeg, 1.0, 7.25, -4.2),
    bake(gantryLeg, -2.5, 7.25, -4.2),
  );
  stack.dispose();
  stackCollar.dispose();
  stackRim.dispose();
  catwalk.dispose();
  gantryLeg.dispose();

  // Aviation red summit burner ring + wind-swept organic gas flare flame cluster + worklight bars
  const beaconParts: THREE.BufferGeometry[] = [];
  const topBeacon = new THREE.SphereGeometry(0.88, 10, 8);
  const flameLobe = new THREE.SphereGeometry(1.0, 10, 8);
  const workLight = new THREE.BoxGeometry(1.8, 0.32, 0.32);
  beaconParts.push(
    bake(topBeacon, 4.6, 43.25, -4.4),
    bake(flameLobe, 4.75, 44.35, -4.4, 0.14, 0.2, -0.18, 0.92, 1.45, 0.85),
    bake(flameLobe, 5.15, 45.35, -4.55, 0.22, 0.4, -0.34, 0.62, 1.25, 0.58),
    bake(flameLobe, 4.35, 44.55, -4.2, -0.1, 0.1, 0.16, 0.55, 0.95, 0.55),
    bake(workLight, -3.4, 15.2, 4.8),
    bake(workLight, 5.2, 12.1, 4.8),
  );
  topBeacon.dispose();
  flameLobe.dispose();
  workLight.dispose();

  return {
    tankGeo: mergeList(tankParts),
    stackGeo: mergeList(stackParts),
    beaconGeo: mergeList(beaconParts),
  };
}

/**
 * Generates a sleek aerodynamic Orbital Skyway Portal Arch spanning cleanly above the elevated
 * highway deck in the `skyline` stratospheric viaduct biome, with recessed continuous LED strips.
 */
export function createSkywayPortalArchGeometries(roadWidth: number): {
  frameGeo: THREE.BufferGeometry;
  glowGeo: THREE.BufferGeometry;
} {
  const halfX = roadWidth * 0.5 + 1.55;
  const crownY = 12.6;

  // Sweeping multi-segment aerodynamic arch via CatmullRomCurve3 + TubeGeometry + flanking fin piers
  const archPts = [
    new THREE.Vector3(-halfX - 0.65, -2.2, 0),
    new THREE.Vector3(-halfX - 0.15, 5.8, 0),
    new THREE.Vector3(-halfX * 0.62, 11.4, 0),
    new THREE.Vector3(0, crownY, 0),
    new THREE.Vector3(halfX * 0.62, 11.4, 0),
    new THREE.Vector3(halfX + 0.15, 5.8, 0),
    new THREE.Vector3(halfX + 0.65, -2.2, 0),
  ];
  const archCurve = new THREE.CatmullRomCurve3(archPts);
  const outerRib = new THREE.TubeGeometry(archCurve, 26, 0.42, 7, false);

  const frameParts: THREE.BufferGeometry[] = [
    bake(outerRib, 0, 0, -0.55),
    bake(outerRib, 0, 0, 0.55),
  ];
  outerRib.dispose();

  // Cross-ties joining twin swept ribs + tapered wing-like base stanchions
  const tie = new THREE.BoxGeometry(0.28, 0.26, 1.35);
  const finBase = new THREE.BoxGeometry(0.95, 4.6, 2.4);
  for (let i = 1; i <= 13; i++) {
    const p = archCurve.getPoint(i / 14);
    frameParts.push(bake(tie, p.x, p.y, 0));
  }
  frameParts.push(
    bake(finBase, -halfX - 0.42, 1.6, 0, 0, 0, -0.1),
    bake(finBase, halfX + 0.42, 1.6, 0, 0, 0, 0.1),
  );
  tie.dispose();
  finBase.dispose();

  // Continuous glowing neon inner rib strip tracing the arch soffit
  const innerPts = archPts.map(
    (pt) => new THREE.Vector3(pt.x * 0.94, Math.max(0.6, pt.y - 0.52), 0),
  );
  const innerCurve = new THREE.CatmullRomCurve3(innerPts);
  const glowTube = new THREE.TubeGeometry(innerCurve, 24, 0.13, 6, false);
  const glowParts = [bake(glowTube)];
  for (let i = 1; i <= 13; i++) {
    const a = archCurve.getPoint(i / 14);
    const b = innerCurve.getPoint(i / 14);
    frameParts.push(bar(a.toArray(), b.toArray(), 0.19));
    if (i > 2 && i < 12) {
      const c = archCurve.getPoint((i + 0.65) / 14);
      glowParts.push(bar([a.x, a.y, 0.967], [c.x, c.y, 0.967], 0.085));
    }
  }
  const glowGeo = mergeList(glowParts);
  glowTube.dispose();

  return {
    frameGeo: mergeList(frameParts),
    glowGeo,
  };
}

/**
 * Generates a monumental sculpted coastal headland / mountain tunnel portal massif so
 * tunnel entrances and exits sit physically buried inside a rocky hillside embankment
 * instead of floating as bare concrete boxes in open air.
 * Front portal face sits at z = 0; massif extends backward in -Z over the bore.
 */
export function createTunnelPortalMassifGeometries(roadWidth: number): {
  rockGeo: THREE.BufferGeometry;
  concreteGeo: THREE.BufferGeometry;
  chevronGeo: THREE.BufferGeometry;
  ledGeo: THREE.BufferGeometry;
} {
  const wOut = roadWidth * 0.5 + 1.25;
  const hCeil = 6.9;

  // 1. Reinforced architectural concrete headwall, wing retaining walls & cantilevered brow
  const concParts: THREE.BufferGeometry[] = [];
  const rawBrow = new THREE.BoxGeometry(wOut * 2 + 12.0, 4.9, 4.2);
  const rawCornice = new THREE.BoxGeometry(wOut * 2 + 14.0, 0.85, 5.0);
  const rawJamb = new THREE.BoxGeometry(5.2, 12.2, 4.4);
  const rawButtress = new THREE.BoxGeometry(2.4, 11.4, 3.6);
  const rawWingWall = new THREE.BoxGeometry(24.0, 14.8, 3.2);
  const rawCap = new THREE.BoxGeometry(wOut * 2 + 28.0, 5.2, 30.0);

  concParts.push(
    bake(rawBrow, 0, hCeil + 2.45, 0),
    bake(rawCornice, 0, hCeil + 5.1, 0.25),
    bake(rawJamb, -(wOut + 2.8), 5.4, 0),
    bake(rawJamb, wOut + 2.8, 5.4, 0),
    bake(rawButtress, -(wOut + 5.2), 4.6, 1.4, 0.16, 0, 0),
    bake(rawButtress, wOut + 5.2, 4.6, 1.4, 0.16, 0, 0),
    bake(rawWingWall, -(wOut + 15.8), 1.4, -2.2, 0, 0.28, 0),
    bake(rawWingWall, wOut + 15.8, 1.4, -2.2, 0, -0.28, 0),
    bake(rawCap, 0, hCeil + 3.2, -15.4),
  );
  rawBrow.dispose();
  rawCornice.dispose();
  rawJamb.dispose();
  rawButtress.dispose();
  rawWingWall.dispose();
  rawCap.dispose();

  // 2. Sculpted organic coastal mountain headland arching continuously over & flanking the tunnel bore
  // Built as a subdivided terrain ridge mesh (zero sharp pyramid cones) with strict bore clearance!
  const rockParts: THREE.BufferGeometry[] = [];
  const ridgeWidth = 256;
  const ridgeDepth = 96;
  const rawHeadland = new THREE.PlaneGeometry(ridgeWidth, ridgeDepth, 48, 20);
  rawHeadland.rotateX(-Math.PI / 2);
  const hPos = rawHeadland.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < hPos.count; i++) {
    const x = hPos.getX(i);
    // Map local z from [-ridgeDepth/2, +ridgeDepth/2] to [-98, -2] behind the concrete portal face
    const zWorld = hPos.getZ(i) - (ridgeDepth * 0.5 + 2.0);
    const zNorm = Math.max(0, Math.min(1, (-zWorld - 2.0) / ridgeDepth)); // 0 at portal front, 1 at back
    const xAbs = Math.abs(x);
    const xNorm = xAbs / (ridgeWidth * 0.5);

    // Broad organic coastal massif profile: highest over the bore & shoulders, rolling smoothly to sea/ground level
    const latEnvelope = Math.pow(Math.max(0, 1 - xNorm * xNorm), 1.35);
    const frontRamp = Math.sin(Math.min(1, zNorm * 1.35) * Math.PI * 0.5);
    const backTaper = 1.0 - Math.pow(Math.max(0, (zNorm - 0.65) / 0.35), 1.6) * 0.45;

    // Multi-octave natural mountain ridgeline & basalt strata terraces (asymmetric left/right peaks)
    const ridgeUndulation =
      Math.sin(x * 0.042 + 0.6) * 5.2 +
      Math.cos(x * 0.085 - zWorld * 0.045) * 3.4 +
      Math.sin(x * 0.16 + zWorld * 0.09) * 1.45 +
      Math.cos(x * 0.025 - 0.9) * 4.0;

    let y = -7.5 + latEnvelope * frontRamp * backTaper * (34.0 + ridgeUndulation);

    // Subtle geological rock strata terracing on slopes
    if (y > 4.0) {
      y += Math.sin(y * 0.55) * 0.42;
    }

    // Drop front and far edges smoothly into the terrain deck / concrete brow
    if (zNorm < 0.06) {
      const edgeT = zNorm / 0.06;
      const anchorY = xAbs < wOut + 12.0 ? hCeil + 4.4 : -6.5 + latEnvelope * 14.0;
      y = anchorY + (y - anchorY) * edgeT;
    }

    // Strict bore arch clearance: over the highway mouth keep rock safely above the concrete roof cap!
    if (xAbs < wOut + 6.5) {
      const archT = Math.max(0, 1 - Math.pow(xAbs / (wOut + 6.5), 2));
      const minArchY = hCeil + 4.2 + archT * 2.2;
      if (y < minArchY) y = minArchY;
    }

    hPos.setXYZ(i, x, y, zWorld);
  }
  rawHeadland.computeVertexNormals();
  rockParts.push(bake(rawHeadland, 0, 0, 0));
  rawHeadland.dispose();

  // Flanking rounded basalt boulder embankments tucking cleanly behind the angled concrete wing walls
  const rawBoulder = new THREE.IcosahedronGeometry(1, 1);
  for (const side of [-1, 1]) {
    rockParts.push(
      bake(rawBoulder, side * (wOut + 24), 2.8, -6.2, 0.25, side * 0.5, 0.15, 11, 8.5, 7.5),
      bake(rawBoulder, side * (wOut + 40), 0.8, -7.8, 0.15, side * 1.1, -0.1, 15, 7.5, 9.0),
    );
  }
  rawBoulder.dispose();

  // 3. High-visibility retro-reflective hazard chevron plates on both portal jambs
  const chevronParts: THREE.BufferGeometry[] = [];
  const rawChevron = new THREE.BoxGeometry(1.45, 4.6, 0.14);
  chevronParts.push(
    bake(rawChevron, -(wOut + 0.92), 2.6, 2.24),
    bake(rawChevron, wOut + 0.92, 2.6, 2.24),
  );
  rawChevron.dispose();

  // 4. Illuminated portal lintel strip + lane status markers + amber warning bars
  const ledParts: THREE.BufferGeometry[] = [];
  const rawLintelLed = new THREE.BoxGeometry(roadWidth + 2.2, 0.28, 0.20);
  const rawSideStrip = new THREE.BoxGeometry(0.24, 4.4, 0.20);

  ledParts.push(
    bake(rawLintelLed, 0, hCeil + 0.32, 2.14),
    bake(rawLintelLed, 0, hCeil + 0.32, -2.14),
    bake(rawSideStrip, -(wOut + 0.28), 2.6, 2.20),
    bake(rawSideStrip, wOut + 0.28, 2.6, 2.20),
  );
  const laneStep = roadWidth / 4;
  for (let l = 0; l < 4; l++) {
    const lx = -roadWidth * 0.5 + laneStep * (l + 0.5);
    for (const side of [-1, 1]) {
      ledParts.push(bar([lx, hCeil + 1.58, 2.22], [lx + side * 0.47, hCeil + 2.02, 2.22], 0.14));
    }
  }
  rawLintelLed.dispose();
  rawSideStrip.dispose();

  return {
    rockGeo: mergeList(rockParts),
    concreteGeo: mergeList(concParts),
    chevronGeo: mergeList(chevronParts),
    ledGeo: mergeList(ledParts),
  };
}

/**
 * Generates an illuminated nocturnal Bay Cargo Vessel / Harbor Freighter (grounded at waterline y = 0)
 * for the `bridge` ocean crossing biome: tapered hull, flared bow, deck cargo blocks, tiered bridge,
 * funnel, radar mast, and luminous cabin & masthead navigation lights.
 */
export function createMaritimeShipGeometries(): {
  hullGeo: THREE.BufferGeometry;
  lightGeo: THREE.BufferGeometry;
} {
  const hullParts: THREE.BufferGeometry[] = [];
  const hull = panel([[-4.5, 23], [-5.25, 19], [-5.25, -19], [-4.3, -25],
    [-2.4, -30], [0, -33], [2.4, -30], [4.3, -25], [5.25, -19], [5.25, 19], [4.5, 23]], 0, 4.6);
  hull.rotateX(Math.PI / 2).translate(0, 2.3, 0);
  const points = hull.attributes.position;
  for (let i = 0; i < points.count; i++) {
    if (points.getY(i) < 1) points.setXYZ(i, points.getX(i) * 0.82, 0, points.getZ(i) * 0.94);
  }
  hull.computeVertexNormals();
  const deckHouse1 = new THREE.BoxGeometry(9.2, 5.2, 9.6);
  const deckHouse2 = new THREE.BoxGeometry(8.4, 3.2, 6.2);
  const bridgeWing = new THREE.BoxGeometry(11.6, 1.8, 3.4);
  const funnel = new THREE.CylinderGeometry(1.15, 1.45, 4.8, 8);
  const mast = new THREE.CylinderGeometry(0.16, 0.28, 8.2, 6);
  const cargoBlock = new THREE.BoxGeometry(7.8, 3.6, 11.2);

  hullParts.push(
    hull,
    bar([0, 4.6, -29], [0, 6.4, -29], 0.25),
    bar([-2.2, 18.7, 15.6], [2.2, 18.7, 15.6], 0.33),
    ...[-4.76, 4.76].map(x => bar([x, 4.72, -21], [x, 4.72, 20], 0.36, 0.42)),
    bake(deckHouse1, 0, 7.1, 15.2),
    bake(deckHouse2, 0, 11.1, 16.0),
    bake(bridgeWing, 0, 12.6, 15.6),
    bake(funnel, 0, 11.8, 19.6),
    bake(mast, 0, 16.4, 15.6),
    bake(cargoBlock, 0, 6.2, -11.0),
    bake(cargoBlock, 0, 6.2, 1.8, 0, 0, 0, 0.96, 1.15, 0.95),
    bake(cargoBlock, 0, 9.6, -10.5, 0, 0, 0, 0.82, 0.68, 0.78),
  );

  deckHouse1.dispose();
  deckHouse2.dispose();
  bridgeWing.dispose();
  funnel.dispose();
  mast.dispose();
  cargoBlock.dispose();

  // Warm cabin porthole strips, deck floodlights & masthead beacons
  const lightParts: THREE.BufferGeometry[] = [];
  const cabinStrip = new THREE.BoxGeometry(9.4, 0.65, 0.45);
  const wingStrip = new THREE.BoxGeometry(11.8, 0.55, 0.55);
  const deckLamp = new THREE.BoxGeometry(0.9, 0.5, 0.9);
  const mastLight = new THREE.SphereGeometry(0.65, 6, 5);

  lightParts.push(
    bake(cabinStrip, 0, 7.6, 10.3),
    bake(cabinStrip, 0, 9.4, 10.3),
    bake(wingStrip, 0, 12.8, 13.8),
    bake(deckLamp, -4.6, 5.1, -18.0),
    bake(deckLamp, 4.6, 5.1, -18.0),
    bake(deckLamp, -4.6, 5.1, -4.0),
    bake(deckLamp, 4.6, 5.1, -4.0),
    bake(mastLight, 0, 20.6, 15.6),
    bake(mastLight, 0, 6.4, -29.0, 0, 0, 0, 0.85, 0.85, 0.85),
  );
  cabinStrip.dispose();
  wingStrip.dispose();
  deckLamp.dispose();
  mastLight.dispose();

  return {
    hullGeo: mergeList(hullParts),
    lightGeo: mergeList(lightParts),
  };
}

/**
 * Generates a floating maritime steel navigation channel buoy (grounded at waterline y = 0)
 * with cylindrical float hull, tapered lattice tower, and glowing navigation beacon.
 */
export function createChannelBuoyGeometries(): {
  bodyGeo: THREE.BufferGeometry;
  beaconGeo: THREE.BufferGeometry;
} {
  const bodyParts: THREE.BufferGeometry[] = [];
  const floatBase = new THREE.CylinderGeometry(1.45, 1.65, 1.3, 10);
  const deckRing = new THREE.CylinderGeometry(1.15, 1.45, 0.45, 10);
  const strut = new THREE.CylinderGeometry(0.08, 0.11, 3.9, 6);
  const topCage = new THREE.CylinderGeometry(0.45, 0.62, 0.65, 8);

  bodyParts.push(
    bake(floatBase, 0, 0.65, 0),
    bake(deckRing, 0, 1.48, 0),
    bake(strut, -0.52, 3.35, -0.52, 0.12, 0, -0.12),
    bake(strut, 0.52, 3.35, -0.52, 0.12, 0, 0.12),
    bake(strut, -0.52, 3.35, 0.52, -0.12, 0, -0.12),
    bake(strut, 0.52, 3.35, 0.52, -0.12, 0, 0.12),
    bake(topCage, 0, 5.35, 0),
  );
  floatBase.dispose();
  deckRing.dispose();
  strut.dispose();
  topCage.dispose();

  const beaconRaw = new THREE.SphereGeometry(0.48, 8, 6);
  const beaconGeo = bake(beaconRaw, 0, 6.05, 0);
  beaconRaw.dispose();

  return {
    bodyGeo: mergeList(bodyParts),
    beaconGeo,
  };
}

/**
 * Generates a tiered stack of 40-foot corrugated intermodal shipping containers (grounded at y = 0)
 * for the `industrial` cargo port biome. Intended for per-instance maritime shipping tinting.
 */
export function createContainerStackGeometries(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const unitBox = new THREE.BoxGeometry(2.55, 2.65, 12.0);
  const rib = new THREE.BoxGeometry(2.68, 2.52, 0.28);

  const placements: Array<[number, number, number]> = [
    [-2.75, 1.325, 0],
    [0, 1.325, 0.45],
    [2.75, 1.325, -0.35],
    [-2.75, 3.975, 0.25],
    [0, 3.975, -0.25],
    [-2.75, 6.625, 0],
  ];

  for (const [x, y, z] of placements) {
    parts.push(bake(unitBox, x, y, z));
    parts.push(
      bake(rib, x, y, z - 5.85),
      bake(rib, x, y, z + 5.85),
      ...[-0.58, 0.58].map(dx => bar([x + dx, y - 1.22, z + 6], [x + dx, y + 1.22, z + 6], 0.085)),
    );
  }
  unitBox.dispose();
  rib.dispose();
  return mergeList(parts);
}

/**
 * Generates a tall galvanized steel Port High-Mast Floodlight Tower (grounded at y = 0)
 * illuminating cargo container yards and refinery aprons in the `industrial` biome.
 */
export function createPortFloodlightGeometries(): {
  mastGeo: THREE.BufferGeometry;
  lampGeo: THREE.BufferGeometry;
} {
  const mastParts: THREE.BufferGeometry[] = [];
  const plinth = new THREE.BoxGeometry(2.2, 1.6, 2.2);
  const pole = new THREE.CylinderGeometry(0.24, 0.56, 27.5, 8);
  const collar = new THREE.BoxGeometry(1.4, 0.45, 1.4);
  const crossHead = new THREE.BoxGeometry(5.6, 0.42, 0.95);
  const hood = new THREE.BoxGeometry(5.8, 0.35, 1.45);

  mastParts.push(
    bake(plinth, 0, 0.8, 0),
    bake(pole, 0, 15.2, 0),
    bake(collar, 0, 10.0, 0),
    bake(collar, 0, 19.5, 0, 0, 0, 0, 0.82, 1, 0.82),
    bake(crossHead, 0, 28.6, 0.25),
    bake(hood, 0, 29.2, 0.38, 0.24, 0, 0),
  );
  plinth.dispose();
  pole.dispose();
  collar.dispose();
  crossHead.dispose();
  hood.dispose();

  const lampParts: THREE.BufferGeometry[] = [];
  const fixture = new THREE.BoxGeometry(0.85, 0.55, 0.28);
  for (const lx of [-2.1, -0.7, 0.7, 2.1]) {
    lampParts.push(bake(fixture, lx, 28.6, 0.86, 0.36, 0, 0));
  }
  fixture.dispose();

  return {
    mastGeo: mergeList(mastParts),
    lampGeo: mergeList(lampParts),
  };
}

/**
 * Generates a normalized (1x1x1, grounded at y = 0) luminous skyscraper rooftop crown frame
 * + upper corner vertical accent strips so urban & orbital megatowers carve crisp silhouettes.
 */
export function createTowerCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const barX = new THREE.BoxGeometry(0.72, 0.016, 0.032);
  const barZ = new THREE.BoxGeometry(0.032, 0.016, 0.72);
  const cornerVert = new THREE.BoxGeometry(0.026, 0.24, 0.026);
  const spireRing = new THREE.BoxGeometry(0.46, 0.014, 0.46);

  parts.push(
    bake(barX, 0, 1.018, 0.35),
    bake(barX, 0, 1.018, -0.35),
    bake(barZ, 0.35, 1.018, 0),
    bake(barZ, -0.35, 1.018, 0),
    bake(spireRing, 0, 1.072, 0),
    bake(cornerVert, -0.49, 0.86, -0.49),
    bake(cornerVert, 0.49, 0.86, -0.49),
    bake(cornerVert, -0.49, 0.86, 0.49),
    bake(cornerVert, 0.49, 0.86, 0.49),
  );
  barX.dispose();
  barZ.dispose();
  cornerVert.dispose();
  spireRing.dispose();
  return mergeList(parts);
}

/** One instanced pickup, with a recessed field and raised apex on both faces. */
export function createCoinGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  function tint(g: THREE.BufferGeometry, color: number) {
    const rgb = new THREE.Color(color);
    const colors = new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, rgb.r, rgb.g, rgb.b);
    g.setAttribute('color', colors);
    parts.push(g);
  }
  tint(new THREE.CylinderGeometry(0.35, 0.35, 0.075, 32).rotateX(Math.PI / 2).toNonIndexed(), 0x96500a);
  for (const sign of [-1, 1]) {
    const z = sign * 0.043;
    tint(new THREE.TorusGeometry(0.327, 0.033, 6, 32).translate(0, 0, z).toNonIndexed(), 0xffcb37);
    tint(panel([[-0.22, -0.13], [0, 0.222], [0.22, -0.13], [0.107, -0.13], [0, 0.05], [-0.107, -0.13]], z, 0.026, 0.007), 0xffed78);
    tint(panel([[-0.06, -0.14], [0, -0.035], [0.06, -0.14]], z, 0.026), 0xffcb37);
  }
  return mergeList(parts);
}
