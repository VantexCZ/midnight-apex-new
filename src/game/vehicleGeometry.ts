import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Cross-sectional station along the longitudinal Z axis (-Z = nose/front, +Z = tail/rear)
 * for generating double-curved, symmetric automotive body shells.
 */
export interface BodyStation {
  /** Longitudinal position in meters (negative = front, positive = rear). */
  z: number;
  /** Bottom rocker / undertray height in meters. */
  yBot: number;
  /** Side beltline / shoulder height in meters. */
  yBelt: number;
  /** Centerline hood / roof / rear deck height in meters. */
  yTop: number;
  /** Half-width at the lower rocker skirt (meters). */
  wBot: number;
  /** Half-width at the widest fender / shoulder beltline (meters). */
  wBelt: number;
  /** Half-width of the upper deck / crown plateau before rolling down to beltline (meters). */
  wTop: number;
  /** Optional subtle center power-dome / hood bulge offset (meters). */
  crownLift?: number;
  /** Optional lower side-skirt tuck-in curvature (0 = flat vertical, >0 = sculpted undercut). */
  sideSculpt?: number;
}

/**
 * Computes crease-aware smooth vertex normals on non-indexed BufferGeometry
 * so curved automotive hoods, fenders, and canopies shade like silky painted metal
 * while preserving crisp character lines and panel edges.
 */
export function computeCreasedNormals(
  geo: THREE.BufferGeometry,
  creaseAngleDeg = 46,
): void {
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  if (!pos || !norm) return;

  const count = pos.count;
  const buckets = new Map<string, number[]>();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(i);
  }

  const cosThreshold = Math.cos((creaseAngleDeg * Math.PI) / 180);
  const origNx = new Float32Array(count);
  const origNy = new Float32Array(count);
  const origNz = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    origNx[i] = norm.getX(i);
    origNy[i] = norm.getY(i);
    origNz[i] = norm.getZ(i);
  }

  for (const indices of buckets.values()) {
    if (indices.length < 2) continue;
    for (let a = 0; a < indices.length; a++) {
      const i = indices[a];
      const nx = origNx[i];
      const ny = origNy[i];
      const nz = origNz[i];
      let sx = nx;
      let sy = ny;
      let sz = nz;
      for (let b = 0; b < indices.length; b++) {
        if (a === b) continue;
        const j = indices[b];
        const dot = nx * origNx[j] + ny * origNy[j] + nz * origNz[j];
        if (dot >= cosThreshold) {
          sx += origNx[j];
          sy += origNy[j];
          sz += origNz[j];
        }
      }
      const len = Math.hypot(sx, sy, sz) || 1;
      norm.setXYZ(i, sx / len, sy / len, sz / len);
    }
  }
  norm.needsUpdate = true;
}

/**
 * Generates a single closed ring of 2D (x, y) cross-section points for a BodyStation
 * going clockwise when viewed from +Z (from bottom center -> right side -> top center -> left side -> bottom center).
 * Fixed ring vertex count (17 points, 16 segments) ensures clean quad-strip lofting between stations.
 */
function sampleStationRing(st: BodyStation): Array<[number, number]> {
  const lift = st.crownLift ?? 0;
  const sculpt = st.sideSculpt ?? 0;
  const midSideY = st.yBot + (st.yBelt - st.yBot) * 0.46;
  const midSideW = Math.max(0.02, (st.wBot + st.wBelt) * 0.52 - sculpt);
  const upperChineY = st.yBelt + (st.yTop - st.yBelt) * 0.48;
  const upperChineW = st.wBelt * 0.44 + st.wTop * 0.56;
  const crownShoulderW = st.wTop * 0.52;
  const crownShoulderY = st.yTop + lift * 0.42;

  // Right half from bottom-center (0) up to top-center (8)
  const right: Array<[number, number]> = [
    [0, st.yBot],
    [st.wBot * 0.68, st.yBot],
    [st.wBot, st.yBot + (st.yBelt - st.yBot) * 0.1],
    [midSideW, midSideY],
    [st.wBelt, st.yBelt],
    [upperChineW, upperChineY],
    [st.wTop, st.yTop - Math.max(0, (st.yTop - st.yBelt) * 0.06)],
    [crownShoulderW, crownShoulderY],
    [0, st.yTop + lift],
  ];

  // Mirror left half back down to bottom-center (excluding duplicate top & bottom centers)
  const ring: Array<[number, number]> = [...right];
  for (let i = right.length - 2; i >= 1; i--) {
    ring.push([-right[i][0], right[i][1]]);
  }
  return ring; // 16 unique points around perimeter
}

/**
 * Lofts an ordered list of longitudinal BodyStations (front -Z to rear +Z) into a
 * watertight, UV-mapped, double-curved automotive BufferGeometry with creased smooth normals.
 */
export function loftSymmetricCarBody(
  stations: BodyStation[],
  creaseAngleDeg = 44,
): THREE.BufferGeometry {
  if (stations.length < 2) {
    throw new Error('loftSymmetricCarBody requires at least 2 stations');
  }

  const rings = stations.map(sampleStationRing);
  const ringLen = rings[0].length;
  const zMin = stations[0].z;
  const zMax = stations[stations.length - 1].z;
  const zSpan = Math.max(0.001, zMax - zMin);

  const positions: number[] = [];
  const uvs: number[] = [];

  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    au: number,
    av: number,
    bx: number,
    by: number,
    bz: number,
    bu: number,
    bv: number,
    cx: number,
    cy: number,
    cz: number,
    cu: number,
    cv: number,
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    uvs.push(au, av, bu, bv, cu, cv);
  };

  // Side surface quad strips between consecutive stations
  for (let s = 0; s < stations.length - 1; s++) {
    const r0 = rings[s];
    const r1 = rings[s + 1];
    const z0 = stations[s].z;
    const z1 = stations[s + 1].z;
    const v0 = (z0 - zMin) / zSpan;
    const v1 = (z1 - zMin) / zSpan;

    for (let k = 0; k < ringLen; k++) {
      const kn = (k + 1) % ringLen;
      const u0 = k / ringLen;
      const u1 = (k + 1) / ringLen;

      const [ax, ay] = r0[k];
      const [bx, by] = r0[kn];
      const [cx, cy] = r1[kn];
      const [dx, dy] = r1[k];

      // Outward-facing winding (CCW when viewed from outside)
      // Ring runs CCW in XY (bottom -> right -> top -> left), Z increases front(-Z) -> rear(+Z).
      // Right flank: (B - A) = +Y, (C - A) = +Y + Z => (B - A) x (C - A) = +X (outward).
      pushTri(ax, ay, z0, u0, v0, cx, cy, z1, u1, v1, dx, dy, z1, u0, v1);
      pushTri(ax, ay, z0, u0, v0, bx, by, z0, u1, v0, cx, cy, z1, u1, v1);
    }
  }

  // Front cap (at stations[0], facing -Z)
  {
    const r = rings[0];
    const z = stations[0].z;
    let cy = 0;
    for (let k = 0; k < ringLen; k++) cy += r[k][1];
    cy /= ringLen;
    for (let k = 0; k < ringLen; k++) {
      const kn = (k + 1) % ringLen;
      pushTri(
        0,
        cy,
        z,
        0.5,
        0.5,
        r[kn][0],
        r[kn][1],
        z,
        0.5 + r[kn][0] * 0.4,
        0.5 + r[kn][1] * 0.4,
        r[k][0],
        r[k][1],
        z,
        0.5 + r[k][0] * 0.4,
        0.5 + r[k][1] * 0.4,
      );
    }
  }

  // Rear cap (at stations[last], facing +Z)
  {
    const r = rings[rings.length - 1];
    const z = stations[stations.length - 1].z;
    let cy = 0;
    for (let k = 0; k < ringLen; k++) cy += r[k][1];
    cy /= ringLen;
    for (let k = 0; k < ringLen; k++) {
      const kn = (k + 1) % ringLen;
      pushTri(
        0,
        cy,
        z,
        0.5,
        0.5,
        r[k][0],
        r[k][1],
        z,
        0.5 + r[k][0] * 0.4,
        0.5 + r[k][1] * 0.4,
        r[kn][0],
        r[kn][1],
        z,
        0.5 + r[kn][0] * 0.4,
        0.5 + r[kn][1] * 0.4,
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  computeCreasedNormals(geo, creaseAngleDeg);
  return geo;
}

/**
 * Generates a realistic sculpted automotive tire using LatheGeometry with rounded shoulders,
 * recessed rim bead lip, and sidewall curvature (oriented along the wheel X axle).
 */
export function createLatheTireGeometry(
  radius: number,
  width: number,
  radialSegments = 28,
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const innerR = radius * 0.67;
  const shoulderR = radius * 0.965;
  const bulgeW = hw * 1.045;

  // Lathe profile revolves around Y axis: Vector2(radialDistance, axleOffset)
  const profile = [
    new THREE.Vector2(innerR, -hw * 0.84),
    new THREE.Vector2(innerR + (radius - innerR) * 0.25, -hw * 0.98),
    new THREE.Vector2(innerR + (radius - innerR) * 0.62, -bulgeW),
    new THREE.Vector2(shoulderR, -hw * 0.94),
    new THREE.Vector2(radius, -hw * 0.72),
    new THREE.Vector2(radius, 0),
    new THREE.Vector2(radius, hw * 0.72),
    new THREE.Vector2(shoulderR, hw * 0.94),
    new THREE.Vector2(innerR + (radius - innerR) * 0.62, bulgeW),
    new THREE.Vector2(innerR + (radius - innerR) * 0.25, hw * 0.98),
    new THREE.Vector2(innerR, hw * 0.84),
  ];

  const lathe = new THREE.LatheGeometry(profile, radialSegments);
  // Rotate so wheel axle aligns with X axis (tire rolls around X)
  lathe.rotateZ(Math.PI / 2);
  const nonIndexed = lathe.index ? lathe.toNonIndexed() : lathe;
  if (nonIndexed !== lathe) lathe.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

const _m4 = new THREE.Matrix4();
const _v3 = new THREE.Vector3();
const _eu = new THREE.Euler();
const _q4 = new THREE.Quaternion();
const _s3 = new THREE.Vector3();

function transformCopy(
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

export interface SculptedWheelBundle {
  tireGeo: THREE.BufferGeometry;
  rimGeo: THREE.BufferGeometry;
  rotorGeo: THREE.BufferGeometry;
  caliperGeo: THREE.BufferGeometry | null;
}

export type WheelSpokeStyle =
  | 'y_spoke'
  | 'turbine'
  | 'deep_six'
  | 'center_lock'
  | 'aero_blade'
  | 'standard';

/**
 * Constructs a photorealistic multi-part concave forged alloy wheel:
 * - LatheGeometry contoured rubber tire
 * - Concave barrel rim + outer lip ring + styled forged spokes + center-lock lug hub
 * - Recessed ventilated brake disc rotor
 * - Sculpted multi-piston brake caliper (hero cars)
 */
export function createSculptedWheelBundle(
  radius: number,
  width: number,
  isHero: boolean,
  style: WheelSpokeStyle = 'y_spoke',
): SculptedWheelBundle {
  const tireGeo = createLatheTireGeometry(radius, width, isHero ? 28 : 18);

  const rimR = radius * 0.70;
  const hw = width * 0.5;
  const rimParts: THREE.BufferGeometry[] = [];

  // Deep stepped alloy rim barrel (Lathe profile with stepped lip)
  const barrelProfile = [
    new THREE.Vector2(rimR * 0.99, -hw * 0.86),
    new THREE.Vector2(rimR * 0.93, -hw * 0.86),
    new THREE.Vector2(rimR * 0.86, -hw * 0.56),
    new THREE.Vector2(rimR * 0.86, hw * 0.56),
    new THREE.Vector2(rimR * 0.93, hw * 0.86),
    new THREE.Vector2(rimR * 0.99, hw * 0.86),
    new THREE.Vector2(rimR * 1.02, hw * 0.76),
    new THREE.Vector2(rimR * 1.02, -hw * 0.76),
  ];
  const barrelRaw = new THREE.LatheGeometry(barrelProfile, isHero ? 26 : 16);
  barrelRaw.rotateZ(Math.PI / 2);
  rimParts.push(transformCopy(barrelRaw));
  barrelRaw.dispose();

  // Concave center hub cap + lug nut ring
  const hubRaw = new THREE.CylinderGeometry(rimR * 0.24, rimR * 0.28, width * 0.62, 12);
  hubRaw.rotateZ(Math.PI / 2);
  rimParts.push(transformCopy(hubRaw, 0, 0, 0));
  hubRaw.dispose();

  // Sculpted spokes per wheel style (concave dish angle on both outer faces)
  const spokeThickX = width * 0.72;
  if (style === 'y_spoke' || style === 'center_lock') {
    const pairs = style === 'center_lock' ? 7 : 5;
    const armRaw = new THREE.BoxGeometry(spokeThickX, rimR * 0.78, rimR * 0.082);
    for (let i = 0; i < pairs; i++) {
      const baseAngle = (i / pairs) * Math.PI * 2;
      for (const branch of [-1, 1]) {
        const a = baseAngle + branch * 0.16;
        const rMid = rimR * 0.54;
        rimParts.push(
          transformCopy(
            armRaw,
            0,
            Math.cos(baseAngle + branch * 0.09) * rMid,
            Math.sin(baseAngle + branch * 0.09) * rMid,
            a,
            0,
            0,
          ),
        );
      }
    }
    armRaw.dispose();
  } else if (style === 'aero_blade') {
    // 5 directional forged twin-fin aero fan blades with center ring accent (VALKYRIE X-R)
    const blades = 5;
    const mainBlade = new THREE.BoxGeometry(spokeThickX, rimR * 0.84, rimR * 0.13);
    const subStrut = new THREE.BoxGeometry(spokeThickX * 0.84, rimR * 0.78, rimR * 0.068);
    for (let i = 0; i < blades; i++) {
      const angle = (i / blades) * Math.PI * 2;
      const rMid = rimR * 0.52;
      rimParts.push(
        transformCopy(
          mainBlade,
          0,
          Math.cos(angle) * rMid,
          Math.sin(angle) * rMid,
          angle + 0.22,
          0.12,
          0,
        ),
        transformCopy(
          subStrut,
          0,
          Math.cos(angle + 0.26) * rMid,
          Math.sin(angle + 0.26) * rMid,
          angle + 0.08,
          -0.08,
          0,
        ),
      );
    }
    mainBlade.dispose();
    subStrut.dispose();
  } else if (style === 'turbine') {
    const blades = 10;
    const bladeRaw = new THREE.BoxGeometry(spokeThickX, rimR * 0.82, rimR * 0.11);
    for (let i = 0; i < blades; i++) {
      const angle = (i / blades) * Math.PI * 2;
      const rMid = rimR * 0.52;
      rimParts.push(
        transformCopy(
          bladeRaw,
          0,
          Math.cos(angle) * rMid,
          Math.sin(angle) * rMid,
          angle + 0.34,
          0.16,
          0,
        ),
      );
    }
    bladeRaw.dispose();
  } else {
    const count = style === 'deep_six' ? 6 : 5;
    const spokeW = style === 'deep_six' ? rimR * 0.145 : rimR * 0.115;
    const spokeRaw = new THREE.BoxGeometry(spokeThickX, rimR * 0.82, spokeW);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const rMid = rimR * 0.52;
      rimParts.push(
        transformCopy(spokeRaw, 0, Math.cos(angle) * rMid, Math.sin(angle) * rMid, angle, 0, 0),
      );
    }
    spokeRaw.dispose();
  }

  const rimGeo = mergeGeometries(rimParts, false);
  for (const p of rimParts) p.dispose();
  if (!rimGeo) throw new Error('Failed to merge wheel rim geometry');

  // Ventilated brake rotor disc
  const rotorGeo = new THREE.CylinderGeometry(rimR * 0.82, rimR * 0.82, width * 0.24, isHero ? 20 : 12);
  rotorGeo.rotateZ(Math.PI / 2);

  // Sculpted 6-piston Brembo caliper arc (hero vehicles)
  let caliperGeo: THREE.BufferGeometry | null = null;
  if (isHero) {
    const calShape = new THREE.Shape();
    const rIn = rimR * 0.54;
    const rOut = rimR * 0.88;
    const a0 = -0.35;
    const a1 = 0.65;
    calShape.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
    calShape.lineTo(Math.cos(a0) * rOut, Math.sin(a0) * rOut);
    calShape.absarc(0, 0, rOut, a0, a1, false);
    calShape.lineTo(Math.cos(a1) * rIn, Math.sin(a1) * rIn);
    calShape.absarc(0, 0, rIn, a1, a0, true);
    calShape.closePath();

    const calRaw = new THREE.ExtrudeGeometry(calShape, {
      depth: width * 0.42,
      bevelEnabled: true,
      bevelSize: 0.012,
      bevelThickness: 0.012,
      bevelSegments: 2,
      curveSegments: 8,
    });
    calRaw.translate(0, 0, -width * 0.21);
    calRaw.rotateY(Math.PI / 2);
    caliperGeo = calRaw.index ? calRaw.toNonIndexed() : calRaw;
    if (caliperGeo !== calRaw) calRaw.dispose();
    caliperGeo.computeVertexNormals();
  }

  return { tireGeo, rimGeo, rotorGeo, caliperGeo };
}

/**
 * Generates a true cambered aerodynamic GT rear wing airfoil with swept chord and upturned tips.
 */
export function createAirfoilWingGeometry(
  span: number,
  chord: number,
  thickness = 0.048,
  camber = 0.028,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Cross-section in (z, y) plane: leading edge at -chord/2, trailing edge at +chord/2
  const hc = chord * 0.5;
  shape.moveTo(-hc, 0);
  shape.quadraticCurveTo(-hc * 0.3, thickness * 0.72, hc, camber * 1.4);
  shape.lineTo(hc, camber * 1.4 - thickness * 0.22);
  shape.quadraticCurveTo(-hc * 0.2, -thickness * 0.35, -hc, -thickness * 0.14);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: span,
    bevelEnabled: true,
    bevelSize: 0.008,
    bevelThickness: 0.012,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -span * 0.5);
  geo.rotateY(-Math.PI / 2);
  computeCreasedNormals(geo, 48);
  return geo;
}

/**
 * Generates a sculpted swan-neck wing pylon using ExtrudeGeometry along an angled curved spine.
 */
export function createSwanNeckPylonGeometry(
  height: number,
  depth = 0.22,
  thickness = 0.036,
): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-depth * 0.45, 0);
  s.lineTo(depth * 0.45, 0);
  s.quadraticCurveTo(depth * 0.35, height * 0.58, depth * 0.55, height * 0.92);
  s.lineTo(depth * 0.2, height * 1.04);
  s.lineTo(-depth * 0.25, height * 0.96);
  s.quadraticCurveTo(-depth * 0.2, height * 0.52, -depth * 0.45, 0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelSize: 0.006,
    bevelThickness: 0.006,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.rotateY(-Math.PI / 2);
  computeCreasedNormals(geo, 40);
  return geo;
}

/**
 * Generates a sculpted contoured automotive side mirror housing (aerodynamic teardrop pod).
 */
export function createAeroMirrorGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 12, 8);
  geo.scale(0.115, 0.048, 0.088);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z > 0) {
      // Flatten rear mirror glass face
      pos.setZ(i, z * 0.35);
    }
  }
  geo.computeVertexNormals();
  return geo;
}
