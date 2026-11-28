import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MaterialTextureLibrary } from './textures';
import type { CarId, TrafficVehicleType } from './types';

export interface PlayerVehicleRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  brakeDiscMat: THREE.MeshStandardMaterial;
  tailLightMat: THREE.MeshStandardMaterial;
  nitrousFlames: THREE.Mesh[];
  headlightCones: THREE.Mesh[];
  headlightGroundMat: THREE.MeshBasicMaterial;
  tailGroundMat: THREE.MeshBasicMaterial;
  nitrousGroundMat: THREE.MeshBasicMaterial;
  shieldShell: THREE.Mesh;
  shieldShellMat: THREE.ShaderMaterial;
  dispose: () => void;
}

export interface TrafficVehicleRig {
  group: THREE.Group;
  paintMesh: THREE.Mesh;
  wheels: THREE.Object3D[];
  leftBlinkerMesh: THREE.Mesh;
  rightBlinkerMesh: THREE.Mesh;
  leftBlinkerLit: boolean;
  rightBlinkerLit: boolean;
  type: TrafficVehicleType;
}

const TRAFFIC_PALETTE = [
  0x202a3b, // Midnight Slate
  0x7a1622, // Deep Carmine Metallic
  0xb9c5d4, // Brushed Titanium Silver
  0x183252, // Deep Ocean Cobalt
  0x3c414b, // Satin Graphite
  0x6b4f36, // Smoked Bronze
  0xd6dde8, // Metallic Pearl
  0x123830, // British Racing Emerald
];

const _bakeMat = new THREE.Matrix4();
const _bakePos = new THREE.Vector3();
const _bakeEuler = new THREE.Euler();
const _bakeQuat = new THREE.Quaternion();
const _bakeScale = new THREE.Vector3();

function bakePart(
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
  _bakePos.set(x, y, z);
  _bakeEuler.set(rx, ry, rz);
  _bakeQuat.setFromEuler(_bakeEuler);
  _bakeScale.set(sx, sy, sz);
  _bakeMat.compose(_bakePos, _bakeQuat, _bakeScale);
  g.applyMatrix4(_bakeMat);
  if (!g.attributes.normal) g.computeVertexNormals();
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

function mergeBucket(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error('Failed to merge vehicle geometry bucket');
  }
  return merged;
}

/**
 * Computes crease-aware smooth vertex normals on non-indexed ExtrudeGeometry
 * so curved automotive hoods, windshields, and rooflines shade like silky painted metal
 * instead of flat horizontal facets.
 */
function smoothExtrudeNormals(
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

function createSculptedProfileGeometry(
  points: Array<[number, number]>,
  width: number,
  bevelSize = 0.08,
  bevelThickness = 0.1,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 4,
    curveSegments: 12,
  });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  smoothExtrudeNormals(geo, 44);
  return geo;
}

interface MergedWheelGeometries {
  tireGeo: THREE.BufferGeometry;
  alloyGeo: THREE.BufferGeometry;
  rotorGeo: THREE.BufferGeometry;
  caliperGeo: THREE.BufferGeometry | null;
}

/**
 * Merges tire, hub, spokes, brake rotor, and caliper into minimal shared geometries
 * so each wheel renders in 2–4 draw calls instead of 10!
 */
function buildMergedWheelGeometries(
  radius: number,
  width: number,
  isHero: boolean,
): MergedWheelGeometries {
  const rawTire = new THREE.CylinderGeometry(radius, radius, width, isHero ? 22 : 14);
  rawTire.rotateZ(Math.PI / 2);
  const rawHub = new THREE.CylinderGeometry(radius * 0.64, radius * 0.64, width + 0.014, 12);
  rawHub.rotateZ(Math.PI / 2);
  const tireGeo = mergeBucket([bakePart(rawTire), bakePart(rawHub)]);
  rawTire.dispose();
  rawHub.dispose();

  const rawBarrel = new THREE.CylinderGeometry(radius * 0.72, radius * 0.72, width + 0.012, isHero ? 18 : 12);
  rawBarrel.rotateZ(Math.PI / 2);
  const alloyParts: THREE.BufferGeometry[] = [bakePart(rawBarrel)];
  rawBarrel.dispose();

  const spokeCount = isHero ? 5 : 4;
  const rawSpoke = new THREE.BoxGeometry(width + 0.036, radius * 0.64, radius * 0.11);
  for (let i = 0; i < spokeCount; i++) {
    const angle = (i / spokeCount) * Math.PI * 2;
    alloyParts.push(
      bakePart(
        rawSpoke,
        0,
        Math.cos(angle) * radius * 0.31,
        Math.sin(angle) * radius * 0.31,
        angle,
        0,
        0,
      ),
    );
  }
  rawSpoke.dispose();
  const alloyGeo = mergeBucket(alloyParts);

  const rotorGeo = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width * 0.34, 14);
  rotorGeo.rotateZ(Math.PI / 2);

  let caliperGeo: THREE.BufferGeometry | null = null;
  if (isHero) {
    caliperGeo = new THREE.BoxGeometry(width * 0.44, radius * 0.32, radius * 0.22);
    caliperGeo.translate(0, radius * 0.14, radius * 0.38);
  }

  return { tireGeo, alloyGeo, rotorGeo, caliperGeo };
}

function createHeadlightCone(
  length: number,
  radius: number,
  color: number,
  opacity: number,
): THREE.Mesh {
  const geo = new THREE.ConeGeometry(radius, length, 20, 1, true);
  geo.translate(0, -length / 2, 0);
  geo.rotateX(Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewPos))), 2.6);
        float along = smoothstep(0.0, 0.6, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        gl_FragColor = vec4(uColor, edge * along * uOpacity);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Builds the sculpted multi-part player hypercar ("APEX GT-R"):
 * - Keeps glossy Obsidian Sapphire clearcoat MeshPhysicalMaterial ONLY on the hero fuselage & canopy
 * - Merges static child meshes by material bucket (paint, carbon, dark recess, smoked lens,
 *   LED taillights, LED headlights, titanium tips) to slash draw calls from ~55 to ~16!
 * - Uses baked dark ground contact shadow + lightweight additive wet-road light planes
 *   (zero real-time SpotLights or castShadow passes!)
 */
export function buildPlayerHypercar(
  textures: MaterialTextureLibrary,
  colorScheme: 'default' | 'gold' | 'crimson' | 'white' = 'default',
  carId: CarId = 'apex_gtr',
): PlayerVehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Hero Clearcoat MeshPhysicalMaterial (ultra-realistic multi-coat automotive paint with clearcoat, iridescence & sheen)
  const paintProps: ConstructorParameters<typeof THREE.MeshPhysicalMaterial>[0] = (() => {
    if (colorScheme === 'default') {
      if (carId === 'phantom_hyperion') {
        return {
          color: 0x1f0b38,
          metalness: 0.94,
          roughness: 0.08,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          ior: 1.54,
          reflectivity: 0.96,
          iridescence: 0.28,
          iridescenceIOR: 1.38,
          sheen: 0.45,
          sheenRoughness: 0.2,
          sheenColor: new THREE.Color(0xd946ef),
          envMapIntensity: 2.75,
        };
      }
      if (carId === 'titan_vulcan') {
        return {
          color: 0x3d1406,
          metalness: 0.92,
          roughness: 0.12,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          ior: 1.54,
          reflectivity: 0.92,
          iridescence: 0.24,
          iridescenceIOR: 1.35,
          sheen: 0.4,
          sheenRoughness: 0.2,
          sheenColor: new THREE.Color(0xf97316),
          envMapIntensity: 2.75,
        };
      }
      if (carId === 'spectre_v12') {
        return {
          color: 0x0c5e4c,
          emissive: new THREE.Color(0x03221a),
          emissiveIntensity: 0.48,
          metalness: 0.84,
          roughness: 0.08,
          clearcoat: 1.0,
          clearcoatRoughness: 0.018,
          ior: 1.56,
          reflectivity: 0.98,
          iridescence: 0.38,
          iridescenceIOR: 1.4,
          sheen: 0.6,
          sheenRoughness: 0.14,
          sheenColor: new THREE.Color(0x34d399),
          envMapIntensity: 2.9,
        };
      }
    }

    switch (colorScheme) {
      case 'gold':
        return {
          color: 0x98741e,
          metalness: 0.94,
          roughness: 0.09,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          ior: 1.54,
          reflectivity: 0.95,
          iridescence: 0.22,
          iridescenceIOR: 1.38,
          sheen: 0.35,
          sheenRoughness: 0.2,
          sheenColor: new THREE.Color(0xffe070),
          envMapIntensity: 2.65,
        };
      case 'crimson':
        return {
          color: 0x750818,
          metalness: 0.88,
          roughness: 0.11,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          ior: 1.54,
          reflectivity: 0.92,
          iridescence: 0.18,
          iridescenceIOR: 1.35,
          sheen: 0.4,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0xff3355),
          envMapIntensity: 2.65,
        };
      case 'white':
        return {
          color: 0xe2e6ee,
          metalness: 0.82,
          roughness: 0.06,
          clearcoat: 1.0,
          clearcoatRoughness: 0.018,
          ior: 1.54,
          reflectivity: 0.94,
          iridescence: 0.25,
          iridescenceIOR: 1.34,
          sheen: 0.45,
          sheenRoughness: 0.15,
          sheenColor: new THREE.Color(0x90c5ff),
          envMapIntensity: 2.65,
        };
      default:
        return {
          color: 0x12243d,
          metalness: 0.90,
          roughness: 0.11,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          ior: 1.54,
          reflectivity: 0.95,
          iridescence: 0.2,
          iridescenceIOR: 1.36,
          sheen: 0.38,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0x38bdf8),
          envMapIntensity: 2.65,
        };
    }
  })();
  const paintMat = track(new THREE.MeshPhysicalMaterial(paintProps));

  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x070d18,
      metalness: 0.2,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.35,
    }),
  );

  const titaniumMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xa6b4c8,
      metalness: 0.94,
      roughness: 0.2,
      envMapIntensity: 1.8,
    }),
  );

  const carbonMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.carbonMap,
      roughnessMap: textures.carbonRoughness,
      roughness: 0.42,
      metalness: 0.28,
      envMapIntensity: 1.3,
    }),
  );

  const darkRecessMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x06080d,
      roughness: 0.9,
      metalness: 0.1,
    }),
  );

  const smokedLensMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0e0608,
      metalness: 0.18,
      roughness: 0.48,
      envMapIntensity: 0.85,
    }),
  );

  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x101216,
      roughness: 0.86,
      metalness: 0.04,
    }),
  );

  const alloyMat = track(
    new THREE.MeshStandardMaterial({
      color: colorScheme === 'gold' ? 0xC8A040 : 0xc2ccd9,
      metalness: 0.95,
      roughness: 0.14,
      envMapIntensity: 2.2,
    }),
  );

  const brakeDiscMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x48241b,
      emissive: new THREE.Color(0xff4a10),
      emissiveIntensity: 1.45,
      metalness: 0.82,
      roughness: 0.26,
    }),
  );

  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: carId === 'spectre_v12' ? 0x10b981 : 0xdd122c,
      emissive: new THREE.Color(carId === 'spectre_v12' ? 0x055038 : 0x60040e),
      emissiveIntensity: 0.65,
      metalness: 0.42,
      roughness: 0.22,
    }),
  );

  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf2f8ff,
      emissive: new THREE.Color(0xd6eeff),
      emissiveIntensity: 3.2,
      roughness: 0.08,
    }),
  );

  const tailLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff1426,
      emissive: new THREE.Color(0xff0e22),
      emissiveIntensity: 3.0,
      roughness: 0.08,
    }),
  );

  // Material buckets for merged static player geometry
  const paintParts: THREE.BufferGeometry[] = [];
  const carbonParts: THREE.BufferGeometry[] = [];
  const darkParts: THREE.BufferGeometry[] = [];
  const smokedParts: THREE.BufferGeometry[] = [];
  const tailParts: THREE.BufferGeometry[] = [];
  const headParts: THREE.BufferGeometry[] = [];
  const titaniumParts: THREE.BufferGeometry[] = [];

  // 1. Sculpted spline-extruded primary hypercar fuselage
  const profile = new THREE.Shape();
  profile.moveTo(-2.28, 0.21);
  profile.quadraticCurveTo(-2.22, 0.44, -1.92, 0.56);
  profile.quadraticCurveTo(-1.45, 0.68, -0.94, 0.74);
  profile.quadraticCurveTo(-0.52, 0.96, -0.18, 1.07);
  profile.quadraticCurveTo(0.28, 1.13, 0.72, 1.06);
  profile.quadraticCurveTo(1.42, 0.92, 2.18, 0.84);
  profile.lineTo(2.28, 0.72);
  profile.lineTo(2.26, 0.34);
  profile.lineTo(1.92, 0.19);
  profile.lineTo(-1.92, 0.19);
  profile.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(profile, {
    depth: 1.56,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.11,
    bevelSegments: 5,
    curveSegments: 24,
  });
  hullGeo.translate(0, 0, -0.78);
  hullGeo.rotateY(-Math.PI / 2);
  smoothExtrudeNormals(hullGeo, 52);
  paintParts.push(bakePart(hullGeo));
  hullGeo.dispose();

  // 2. Muscular curved flared wheel-arch haunches + dark aero scoops + wheel wells
  const frontFenderGeo = createSculptedProfileGeometry(
    [
      [-2.05, 0.28],
      [-1.88, 0.62],
      [-1.32, 0.74],
      [-0.76, 0.66],
      [-0.58, 0.3],
    ],
    0.24,
    0.06,
    0.08,
  );
  const rearFenderGeo = createSculptedProfileGeometry(
    [
      [0.48, 0.32],
      [0.82, 0.78],
      [1.45, 0.88],
      [2.08, 0.82],
      [2.16, 0.36],
    ],
    0.28,
    0.07,
    0.09,
  );
  const rawScoop = new THREE.BoxGeometry(0.14, 0.32, 0.62);
  const rawWell = new THREE.CylinderGeometry(0.41, 0.41, 0.34, 12);
  rawWell.rotateZ(Math.PI / 2);
  const rawMirror = new THREE.BoxGeometry(0.18, 0.075, 0.13);
  const rawStalk = new THREE.BoxGeometry(0.14, 0.03, 0.05);
  const endPlateGeo = createSculptedProfileGeometry(
    [
      [1.86, 1.03],
      [2.26, 1.06],
      [2.32, 1.24],
      [1.92, 1.22],
    ],
    0.035,
    0.008,
    0.008,
  );
  const rawPylon = new THREE.BoxGeometry(0.048, 0.36, 0.16);
  const rawSkirt = new THREE.BoxGeometry(0.16, 0.1, 2.38);

  for (const side of [-1, 1]) {
    paintParts.push(
      bakePart(frontFenderGeo, side * 0.86, 0, 0),
      bakePart(rearFenderGeo, side * 0.9, 0, 0),
      bakePart(endPlateGeo, side * 1.01, 0, 0),
      bakePart(rawMirror, side * 0.98, 0.85, -0.56),
    );
    carbonParts.push(
      bakePart(rawSkirt, side * 0.98, 0.21, 0),
      bakePart(rawPylon, side * 0.44, 0.96, 1.98, -0.22, 0, 0),
      bakePart(rawStalk, side * 0.88, 0.82, -0.58),
    );
    darkParts.push(
      bakePart(rawScoop, side * 0.92, 0.54, 0.52),
      bakePart(rawWell, side * 0.86, 0.36, -1.32),
      bakePart(rawWell, side * 0.89, 0.38, 1.28),
    );
  }
  frontFenderGeo.dispose();
  rearFenderGeo.dispose();
  endPlateGeo.dispose();
  rawScoop.dispose();
  rawWell.dispose();
  rawMirror.dispose();
  rawStalk.dispose();
  rawPylon.dispose();
  rawSkirt.dispose();

  // 3. Curved teardrop dark-tinted glass canopy
  const canopyProfile = new THREE.Shape();
  canopyProfile.moveTo(-1.02, 0.73);
  canopyProfile.quadraticCurveTo(-0.48, 1.12, 0.14, 1.15);
  canopyProfile.quadraticCurveTo(0.68, 1.13, 1.05, 0.98);
  canopyProfile.quadraticCurveTo(1.52, 0.88, 1.82, 0.82);
  canopyProfile.lineTo(-1.02, 0.73);

  const canopyGeo = track(
    new THREE.ExtrudeGeometry(canopyProfile, {
      depth: 1.16,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.08,
      bevelSegments: 4,
      curveSegments: 18,
    }),
  );
  canopyGeo.translate(0, 0, -0.58);
  canopyGeo.rotateY(-Math.PI / 2);
  smoothExtrudeNormals(canopyGeo, 52);
  bodyGroup.add(new THREE.Mesh(canopyGeo, glassMat));

  // 4. Carbon aero kit (louvers, hood vent, splitter, diffuser, aero fins, GT wing)
  const rawLouver = new THREE.BoxGeometry(0.92, 0.025, 0.1);
  for (let i = 0; i < 4; i++) {
    carbonParts.push(bakePart(rawLouver, 0, 0.99 - i * 0.042, 0.95 + i * 0.22, 0.18, 0, 0));
  }
  rawLouver.dispose();

  const rawHoodVent = new THREE.BoxGeometry(0.56, 0.025, 0.48);
  const rawSplitter = new THREE.BoxGeometry(carId === 'titan_vulcan' ? 2.24 : 2.04, 0.05, 0.52);
  const rawDiffuser = new THREE.BoxGeometry(1.88, 0.28, 0.38);
  const rawFin = new THREE.BoxGeometry(0.032, 0.22, 0.44);
  const rawWing = new THREE.BoxGeometry(
    carId === 'titan_vulcan' ? 2.32 : carId === 'phantom_hyperion' ? 1.78 : 2.02,
    0.05,
    carId === 'titan_vulcan' ? 0.42 : 0.32,
  );

  carbonParts.push(
    bakePart(rawHoodVent, 0, 0.69, -1.52, 0.18, 0, 0),
    bakePart(rawSplitter, 0, 0.18, -2.26),
    bakePart(rawDiffuser, 0, 0.27, 2.26),
  );

  if (carId === 'phantom_hyperion') {
    // Twin vertical cyber stabilizer fins on rear haunches
    const rawCyberFin = new THREE.BoxGeometry(0.04, 0.48, 0.62);
    carbonParts.push(
      bakePart(rawCyberFin, -0.82, 1.15, 1.88, 0.12, 0, -0.15),
      bakePart(rawCyberFin, 0.82, 1.15, 1.88, 0.12, 0, 0.15),
      bakePart(rawWing, 0, 1.08, 2.15, 0.05, 0, 0),
    );
    rawCyberFin.dispose();
  } else if (carId === 'titan_vulcan') {
    // Dual-deck high-downforce GT wing
    carbonParts.push(
      bakePart(rawWing, 0, 1.25, 2.08, 0.14, 0, 0),
      bakePart(rawWing, 0, 1.42, 2.18, 0.16, 0, 0),
    );
  } else if (carId === 'spectre_v12') {
    // Le Mans dorsal shark-fin spine + sculpted swan-neck aero wing + front canards
    const rawSharkFin = createSculptedProfileGeometry(
      [
        [0.12, 1.08],
        [0.85, 1.42],
        [1.98, 1.34],
        [2.08, 0.88],
        [0.32, 0.96],
      ],
      0.055,
      0.01,
      0.01,
    );
    const rawCanard = new THREE.BoxGeometry(0.24, 0.03, 0.34);
    const rawFinGlow = new THREE.BoxGeometry(0.03, 0.025, 1.55);
    carbonParts.push(
      bakePart(rawSharkFin, 0, 0, 0),
      bakePart(rawWing, 0, 1.28, 2.16, 0.08, 0, 0),
      bakePart(rawCanard, -1.02, 0.34, -2.02, 0.14, 0.18, 0.1),
      bakePart(rawCanard, 1.02, 0.34, -2.02, 0.14, -0.18, -0.1),
    );
    const spectreAccentMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: new THREE.Color(0x10b981),
        emissiveIntensity: 2.6,
        roughness: 0.12,
      }),
    );
    const finGlowMesh = new THREE.Mesh(
      track(bakePart(rawFinGlow, 0, 1.41, 1.24, -0.055, 0, 0)),
      spectreAccentMat,
    );
    bodyGroup.add(finGlowMesh);
    rawSharkFin.dispose();
    rawCanard.dispose();
    rawFinGlow.dispose();
  } else {
    // Classic single GT-R track wing
    carbonParts.push(bakePart(rawWing, 0, 1.15, 2.08, 0.11, 0, 0));
  }

  for (const fx of [-0.74, -0.44, -0.14, 0.14, 0.44, 0.74]) {
    carbonParts.push(bakePart(rawFin, fx, 0.23, 2.32));
  }
  rawHoodVent.dispose();
  rawSplitter.dispose();
  rawDiffuser.dispose();
  rawFin.dispose();
  rawWing.dispose();

  // Front grille & rear mesh vent
  const rawFrontGrille = new THREE.BoxGeometry(1.42, 0.2, 0.12);
  const rawRearVent = new THREE.BoxGeometry(1.76, 0.11, 0.04);
  darkParts.push(
    bakePart(rawFrontGrille, 0, 0.34, -2.38),
    bakePart(rawRearVent, 0, 0.54, 2.425),
  );
  rawFrontGrille.dispose();
  rawRearVent.dispose();

  // 5. Recessed LED Headlights & Razor-Thin OLED Taillight Signature
  const rawHlRecess = new THREE.BoxGeometry(0.46, 0.12, 0.14);
  const rawHlBlade = new THREE.BoxGeometry(0.4, 0.036, 0.06);
  for (const side of [-1, 1]) {
    smokedParts.push(bakePart(rawHlRecess, side * 0.68, 0.5, -2.32, 0, -side * 0.22, 0));
    headParts.push(bakePart(rawHlBlade, side * 0.68, 0.5, -2.39, 0, -side * 0.22, 0));
  }
  rawHlRecess.dispose();
  rawHlBlade.dispose();

  const rawTailHousing = new THREE.BoxGeometry(1.94, 0.26, 0.08);
  smokedParts.push(bakePart(rawTailHousing, 0, 0.65, 2.395));
  rawTailHousing.dispose();

  const rawTailCore = new THREE.BoxGeometry(1.88, 0.03, 0.045);
  const rawTailWing = new THREE.BoxGeometry(0.48, 0.028, 0.045);
  const rawTailCorner = new THREE.BoxGeometry(0.032, 0.095, 0.045);
  const rawSideWrap = new THREE.BoxGeometry(0.036, 0.03, 0.34);
  const rawF1Light = new THREE.BoxGeometry(0.075, 0.095, 0.05);

  tailParts.push(
    bakePart(rawTailCore, 0, 0.72, 2.445),
    bakePart(rawF1Light, 0, 0.26, 2.46),
  );
  for (const side of [-1, 1]) {
    tailParts.push(
      bakePart(rawTailWing, side * 0.68, 0.655, 2.445),
      bakePart(rawTailCorner, side * 0.925, 0.688, 2.445),
      bakePart(rawSideWrap, side * 0.975, 0.72, 2.28),
    );
  }
  rawTailCore.dispose();
  rawTailWing.dispose();
  rawTailCorner.dispose();
  rawSideWrap.dispose();
  rawF1Light.dispose();

  // 6. Quad Metallic Titanium Exhaust Tips (merged into 1 titanium mesh + dark bores)
  const rawExhaustOuter = new THREE.CylinderGeometry(0.068, 0.072, 0.24, 14);
  rawExhaustOuter.rotateX(Math.PI / 2);
  const rawExhaustBore = new THREE.CylinderGeometry(0.052, 0.052, 0.25, 10);
  rawExhaustBore.rotateX(Math.PI / 2);

  for (const ex of [-0.62, -0.45, 0.45, 0.62]) {
    titaniumParts.push(bakePart(rawExhaustOuter, ex, 0.3, 2.38));
    darkParts.push(bakePart(rawExhaustBore, ex, 0.3, 2.39));
  }
  rawExhaustOuter.dispose();
  rawExhaustBore.dispose();

  // Commit all merged player static buckets (7 draw calls for the ENTIRE sculpted body!)
  bodyGroup.add(
    new THREE.Mesh(track(mergeBucket(paintParts)), paintMat),
    new THREE.Mesh(track(mergeBucket(carbonParts)), carbonMat),
    new THREE.Mesh(track(mergeBucket(darkParts)), darkRecessMat),
    new THREE.Mesh(track(mergeBucket(smokedParts)), smokedLensMat),
    new THREE.Mesh(track(mergeBucket(tailParts)), tailLightMat),
    new THREE.Mesh(track(mergeBucket(headParts)), headlightMat),
    new THREE.Mesh(track(mergeBucket(titaniumParts)), titaniumMat),
  );

  // 7. Narrow Soft Volumetric Headlight Cones + Lightweight Additive Ground Beams & Contact Shadow
  const coneLeft = createHeadlightCone(24, 2.6, 0xd8eeff, 0.115);
  coneLeft.position.set(-0.68, 0.48, -2.42);
  coneLeft.rotation.x = -0.045;
  const coneRight = createHeadlightCone(24, 2.6, 0xd8eeff, 0.115);
  coneRight.position.set(0.68, 0.48, -2.42);
  coneRight.rotation.x = -0.045;
  bodyGroup.add(coneLeft, coneRight);

  // Baked dark ground contact shadow plane directly beneath hypercar (replaces castShadow!)
  const contactShadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    }),
  );
  const contactShadowGeo = track(new THREE.PlaneGeometry(2.75, 5.5));
  contactShadowGeo.rotateX(-Math.PI / 2);
  const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
  contactShadow.position.set(0, 0.015, 0.05);
  root.add(contactShadow);

  // Lightweight additive headlight wet-road beam cast (replaces expensive real-time SpotLight!)
  const headlightGroundMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xcce8ff,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const headlightGroundGeo = track(new THREE.PlaneGeometry(9.2, 28));
  headlightGroundGeo.rotateX(-Math.PI / 2);
  const headlightGround = new THREE.Mesh(headlightGroundGeo, headlightGroundMat);
  headlightGround.position.set(0, 0.022, -16.2);
  root.add(headlightGround);

  // Subtle crimson wet-asphalt reflection directly behind rear bumper (replaces tailPointLight!)
  const tailGroundMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xcc1020,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const tailGroundGeo = track(new THREE.PlaneGeometry(2.7, 3.2));
  tailGroundGeo.rotateX(-Math.PI / 2);
  const tailGround = new THREE.Mesh(tailGroundGeo, tailGroundMat);
  tailGround.position.set(0, 0.023, 3.35);
  root.add(tailGround);

  // Additive nitrous/backfire tarmac bounce plane behind quad tips (replaces nitrousPointLight!)
  const nitrousGroundMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0x28b8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const nitrousGroundGeo = track(new THREE.PlaneGeometry(3.1, 4.2));
  nitrousGroundGeo.rotateX(-Math.PI / 2);
  const nitrousGround = new THREE.Mesh(nitrousGroundGeo, nitrousGroundMat);
  nitrousGround.position.set(0, 0.025, 3.65);
  root.add(nitrousGround);

  // 8. Quad Rearward-Shooting Plasma Nitrous Flames
  const flameGeo = track(new THREE.ConeGeometry(0.07, 0.76, 10, 1, true));
  flameGeo.translate(0, 0.38, 0);
  flameGeo.rotateX(Math.PI / 2);

  const flameMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0x28b8ff) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float tipFade = smoothstep(1.0, 0.14, vUv.y) * smoothstep(0.0, 0.12, vUv.y);
          float core = smoothstep(0.48, 0.04, vUv.y);
          vec3 col = mix(uColor, vec3(0.96, 0.98, 1.0), core * 0.72);
          gl_FragColor = vec4(col, tipFade * 0.85);
        }
      `,
    }),
  );

  const nitrousFlames: THREE.Mesh[] = [];
  for (const ex of [-0.62, -0.45, 0.45, 0.62]) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(ex, 0.3, 2.48);
    flame.visible = false;
    bodyGroup.add(flame);
    nitrousFlames.push(flame);
  }

  // 9. Four Merged Recessed 5-Spoke Wheels with Glowing Brake Discs & Red Calipers
  const frontWheelGeos = buildMergedWheelGeometries(0.35, 0.28, true);
  const rearWheelGeos = buildMergedWheelGeometries(0.37, 0.3, true);
  track(frontWheelGeos.tireGeo);
  track(frontWheelGeos.alloyGeo);
  track(frontWheelGeos.rotorGeo);
  if (frontWheelGeos.caliperGeo) track(frontWheelGeos.caliperGeo);
  track(rearWheelGeos.tireGeo);
  track(rearWheelGeos.alloyGeo);
  track(rearWheelGeos.rotorGeo);
  if (rearWheelGeos.caliperGeo) track(rearWheelGeos.caliperGeo);

  const wheels: THREE.Object3D[] = [];
  const wheelSpecs: Array<[number, number, number, MergedWheelGeometries]> = [
    [-0.91, 0.35, -1.32, frontWheelGeos],
    [0.91, 0.35, -1.32, frontWheelGeos],
    [-0.95, 0.37, 1.28, rearWheelGeos],
    [0.95, 0.37, 1.28, rearWheelGeos],
  ];

  for (const [wx, wy, wz, wg] of wheelSpecs) {
    const w = new THREE.Group();
    w.add(
      new THREE.Mesh(wg.tireGeo, tireMat),
      new THREE.Mesh(wg.alloyGeo, alloyMat),
      new THREE.Mesh(wg.rotorGeo, brakeDiscMat),
    );
    if (wg.caliperGeo) {
      w.add(new THREE.Mesh(wg.caliperGeo, caliperMat));
    }
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }

  // 10. Translucent Fresnel Kinetic Aegis Shield Shell (shown when Titan Vulcan shield is intact)
  const shieldGeo = track(new THREE.SphereGeometry(1, 24, 16));
  shieldGeo.scale(1.22, 0.72, 2.66);
  const shieldShellMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0x34d399) },
      },
      vertexShader: `
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          vNormalView = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        varying vec3 vLocalPos;
        void main() {
          float ndv = abs(dot(normalize(vNormalView), normalize(vViewPos)));
          float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.8);
          float scan = 0.75 + 0.25 * sin(vLocalPos.z * 7.5 - uTime * 5.0);
          float groundFade = smoothstep(-0.55, 0.15, vLocalPos.y);
          float alpha = fresnel * scan * groundFade * 0.42;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    }),
  );
  const shieldShell = new THREE.Mesh(shieldGeo, shieldShellMat);
  shieldShell.position.set(0, 0.62, 0);
  shieldShell.visible = false;
  bodyGroup.add(shieldShell);

  return {
    group: root,
    bodyGroup,
    wheels,
    brakeDiscMat,
    tailLightMat,
    nitrousFlames,
    headlightCones: [coneLeft, coneRight],
    headlightGroundMat,
    tailGroundMat,
    nitrousGroundMat,
    shieldShell,
    shieldShellMat,
    dispose: () => {
      for (const d of disposables) d.dispose();
      coneLeft.geometry.dispose();
      (coneLeft.material as THREE.Material).dispose();
      coneRight.geometry.dispose();
      (coneRight.material as THREE.Material).dispose();
    },
  };
}

interface ArchetypeGeometries {
  paintGeo: THREE.BufferGeometry;
  glassGeo: THREE.BufferGeometry;
  trimGeo: THREE.BufferGeometry;
  smokedGeo: THREE.BufferGeometry | null;
  alloyGeo: THREE.BufferGeometry | null;
  tailGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  cargoGeo: THREE.BufferGeometry | null;
  stripeGeo: THREE.BufferGeometry | null;
  leftBlinkerGeo: THREE.BufferGeometry;
  rightBlinkerGeo: THREE.BufferGeometry;
  shadowGeo: THREE.BufferGeometry;
  tailReflectGeo: THREE.BufferGeometry;
  headCastGeo: THREE.BufferGeometry;
  wheelPositions: Array<[number, number, number]>;
  wheelGeos: MergedWheelGeometries;
}

/**
 * Pooled, geometry-merged TrafficVehicleFactory:
 * - Fast PMREM-driven MeshStandardMaterial across all traffic (zero expensive clearcoat!)
 * - Static child parts of every archetype merged per material bucket (~11 draw calls per car!)
 * - Shared global blinkerOffMat / blinkerOnMat (ZERO per-car material cloning!)
 * - Pre-warmed archetype object pool (ZERO runtime mesh creation or disposal mid-race!)
 */
export class TrafficVehicleFactory {
  public readonly poolRoot = new THREE.Group();
  public readonly blinkerOffMat: THREE.MeshStandardMaterial;
  public readonly blinkerOnMat: THREE.MeshStandardMaterial;

  private paintMaterials: THREE.MeshStandardMaterial[];
  private glassMat: THREE.MeshStandardMaterial;
  private smokedLensMat: THREE.MeshStandardMaterial;
  private trimMat: THREE.MeshStandardMaterial;
  private tireMat: THREE.MeshStandardMaterial;
  private alloyMat: THREE.MeshStandardMaterial;
  private headLightMat: THREE.MeshStandardMaterial;
  private tailLightMat: THREE.MeshStandardMaterial;
  private truckBoxMat: THREE.MeshStandardMaterial;
  private stripeMat: THREE.MeshStandardMaterial;
  private shadowMat: THREE.MeshBasicMaterial;
  private roadReflectMat: THREE.MeshBasicMaterial;
  private headlightBeamMat: THREE.MeshBasicMaterial;

  private archetypes: Record<TrafficVehicleType, ArchetypeGeometries>;
  private freePools: Record<TrafficVehicleType, TrafficVehicleRig[]> = {
    sedan: [],
    sports: [],
    suv: [],
    truck: [],
    motorcycle: [],
  };
  private allRigs: TrafficVehicleRig[] = [];

  constructor(textures: MaterialTextureLibrary) {
    // Fast PMREM-lit MeshStandardMaterial paint palette (no clearcoat dual-lobe overhead!)
    this.paintMaterials = TRAFFIC_PALETTE.map(
      (hex) =>
        new THREE.MeshStandardMaterial({
          color: hex,
          metalness: 0.72,
          roughness: 0.24,
          envMapIntensity: 1.8,
        }),
    );

    this.glassMat = new THREE.MeshStandardMaterial({
      color: 0x060b15,
      metalness: 0.25,
      roughness: 0.08,
      envMapIntensity: 2.0,
    });

    this.smokedLensMat = new THREE.MeshStandardMaterial({
      color: 0x140608,
      metalness: 0.2,
      roughness: 0.42,
      envMapIntensity: 0.9,
    });

    this.trimMat = new THREE.MeshStandardMaterial({
      color: 0x13171f,
      roughness: 0.72,
      metalness: 0.3,
    });

    this.tireMat = new THREE.MeshStandardMaterial({
      color: 0x101216,
      roughness: 0.88,
      metalness: 0.04,
    });

    this.alloyMat = new THREE.MeshStandardMaterial({
      color: 0xb0bccb,
      metalness: 0.88,
      roughness: 0.24,
      envMapIntensity: 1.5,
    });

    this.headLightMat = new THREE.MeshStandardMaterial({
      color: 0xf4f8ff,
      emissive: new THREE.Color(0xfff0d4),
      emissiveIntensity: 2.1,
      roughness: 0.12,
    });

    this.tailLightMat = new THREE.MeshStandardMaterial({
      color: 0xff1626,
      emissive: new THREE.Color(0xff1224),
      emissiveIntensity: 2.25,
      roughness: 0.14,
    });

    this.blinkerOffMat = new THREE.MeshStandardMaterial({
      color: 0x452600,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
      roughness: 0.28,
    });

    this.blinkerOnMat = new THREE.MeshStandardMaterial({
      color: 0xffaa22,
      emissive: new THREE.Color(0xff9900),
      emissiveIntensity: 4.5,
      roughness: 0.18,
    });

    this.truckBoxMat = new THREE.MeshStandardMaterial({
      color: 0x8e99a8,
      roughness: 0.58,
      metalness: 0.28,
      envMapIntensity: 1.1,
    });

    this.stripeMat = new THREE.MeshStandardMaterial({
      color: 0xe64b22,
      emissive: new THREE.Color(0x9c2008),
      emissiveIntensity: 0.85,
      roughness: 0.32,
    });

    this.shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
    });

    this.roadReflectMat = new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xb80e1c,
      transparent: true,
      opacity: 0.15,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.headlightBeamMat = new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xffe8c8,
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Pre-build merged static geometries for all archetypes ONCE at startup
    this.archetypes = {
      sedan: this.buildSedanArchetype(),
      sports: this.buildSportsArchetype(),
      suv: this.buildSuvArchetype(),
      truck: this.buildTruckArchetype(),
      motorcycle: this.buildMotorcycleArchetype(),
    };

    // Pre-warm reusable object pools so zero allocations occur during gameplay!
    this.prewarmPool('sedan', 7);
    this.prewarmPool('sports', 5);
    this.prewarmPool('suv', 6);
    this.prewarmPool('truck', 4);
    this.prewarmPool('motorcycle', 4);
  }

  private prewarmPool(type: TrafficVehicleType, count: number): void {
    for (let i = 0; i < count; i++) {
      const rig = this.instantiateRig(type);
      rig.group.visible = false;
      this.poolRoot.add(rig.group);
      this.freePools[type].push(rig);
      this.allRigs.push(rig);
    }
  }

  public acquire(type: TrafficVehicleType, colorIndex: number): TrafficVehicleRig {
    let rig = this.freePools[type].pop();
    if (!rig) {
      rig = this.instantiateRig(type);
      this.poolRoot.add(rig.group);
      this.allRigs.push(rig);
    }
    rig.paintMesh.material = this.paintMaterials[colorIndex % this.paintMaterials.length];
    if (rig.leftBlinkerLit) {
      rig.leftBlinkerMesh.material = this.blinkerOffMat;
      rig.leftBlinkerLit = false;
    }
    if (rig.rightBlinkerLit) {
      rig.rightBlinkerMesh.material = this.blinkerOffMat;
      rig.rightBlinkerLit = false;
    }
    rig.group.visible = true;
    return rig;
  }

  public release(rig: TrafficVehicleRig): void {
    rig.group.visible = false;
    this.freePools[rig.type].push(rig);
  }

  private instantiateRig(type: TrafficVehicleType): TrafficVehicleRig {
    const a = this.archetypes[type];
    const group = new THREE.Group();

    const paintMesh = new THREE.Mesh(a.paintGeo, this.paintMaterials[0]);
    group.add(paintMesh);
    group.add(new THREE.Mesh(a.glassGeo, this.glassMat));
    group.add(new THREE.Mesh(a.trimGeo, this.trimMat));
    if (a.smokedGeo) group.add(new THREE.Mesh(a.smokedGeo, this.smokedLensMat));
    if (a.alloyGeo) group.add(new THREE.Mesh(a.alloyGeo, this.alloyMat));
    if (a.cargoGeo) group.add(new THREE.Mesh(a.cargoGeo, this.truckBoxMat));
    if (a.stripeGeo) group.add(new THREE.Mesh(a.stripeGeo, this.stripeMat));
    group.add(new THREE.Mesh(a.tailGeo, this.tailLightMat));
    group.add(new THREE.Mesh(a.headGeo, this.headLightMat));

    const leftBlinkerMesh = new THREE.Mesh(a.leftBlinkerGeo, this.blinkerOffMat);
    const rightBlinkerMesh = new THREE.Mesh(a.rightBlinkerGeo, this.blinkerOffMat);
    group.add(leftBlinkerMesh, rightBlinkerMesh);

    group.add(new THREE.Mesh(a.shadowGeo, this.shadowMat));
    group.add(new THREE.Mesh(a.tailReflectGeo, this.roadReflectMat));
    group.add(new THREE.Mesh(a.headCastGeo, this.headlightBeamMat));

    const wheels: THREE.Object3D[] = [];
    for (let i = 0; i < a.wheelPositions.length; i++) {
      const [wx, wy, wz] = a.wheelPositions[i];
      const w = new THREE.Group();
      w.add(
        new THREE.Mesh(a.wheelGeos.tireGeo, this.tireMat),
        new THREE.Mesh(a.wheelGeos.alloyGeo, this.alloyMat),
      );
      w.position.set(wx, wy, wz);
      group.add(w);
      wheels.push(w);
    }

    return {
      group,
      paintMesh,
      wheels,
      leftBlinkerMesh,
      rightBlinkerMesh,
      leftBlinkerLit: false,
      rightBlinkerLit: false,
      type,
    };
  }

  private buildMotorcycleArchetype(): ArchetypeGeometries {
    const frameRaw = new THREE.BoxGeometry(0.38, 0.52, 1.35);
    const tankRaw = new THREE.CylinderGeometry(0.22, 0.26, 0.72, 8);
    tankRaw.rotateX(Math.PI / 2);
    const paintGeo = mergeBucket([
      bakePart(frameRaw, 0, 0.58, 0),
      bakePart(tankRaw, 0, 0.78, -0.22),
    ]);
    frameRaw.dispose();
    tankRaw.dispose();

    const windscreenRaw = new THREE.PlaneGeometry(0.32, 0.35);
    windscreenRaw.rotateX(-0.4);
    const glassGeo = mergeBucket([
      bakePart(windscreenRaw, 0, 0.95, -0.58),
    ]);
    windscreenRaw.dispose();

    const seatRaw = new THREE.BoxGeometry(0.32, 0.12, 0.55);
    const handlebarRaw = new THREE.BoxGeometry(0.74, 0.05, 0.05);
    const engineBlockRaw = new THREE.BoxGeometry(0.36, 0.32, 0.48);
    const trimGeo = mergeBucket([
      bakePart(seatRaw, 0, 0.74, 0.32),
      bakePart(handlebarRaw, 0, 0.94, -0.48),
      bakePart(engineBlockRaw, 0, 0.38, -0.05),
    ]);
    seatRaw.dispose();
    handlebarRaw.dispose();
    engineBlockRaw.dispose();

    const wheelPositions: Array<[number, number, number]> = [
      [0, 0.32, -0.78],
      [0, 0.32, 0.78],
    ];

    const tailGeo = new THREE.BoxGeometry(0.24, 0.08, 0.04);
    tailGeo.translate(0, 0.72, 0.68);

    const headGeo = new THREE.BoxGeometry(0.22, 0.16, 0.05);
    headGeo.translate(0, 0.82, -0.72);

    const leftBlinkerGeo = new THREE.BoxGeometry(0.08, 0.05, 0.04);
    leftBlinkerGeo.translate(-0.25, 0.82, -0.68);

    const rightBlinkerGeo = new THREE.BoxGeometry(0.08, 0.05, 0.04);
    rightBlinkerGeo.translate(0.25, 0.82, -0.68);

    return {
      paintGeo,
      glassGeo,
      trimGeo,
      smokedGeo: null,
      alloyGeo: null,
      tailGeo,
      headGeo,
      cargoGeo: null,
      stripeGeo: null,
      leftBlinkerGeo,
      rightBlinkerGeo,
      ...this.buildGroundGeos(1.1, 2.5, 0.85, -0.85),
      wheelPositions,
      wheelGeos: buildMergedWheelGeometries(0.32, 0.12, false),
    };
  }

  private buildGroundGeos(w: number, l: number, rearZ: number, frontZ: number) {
    const shadowGeo = new THREE.PlaneGeometry(w, l);
    shadowGeo.rotateX(-Math.PI / 2);
    shadowGeo.translate(0, 0.015, 0);

    const tailReflectGeo = new THREE.PlaneGeometry(w * 0.85, 2.2);
    tailReflectGeo.rotateX(-Math.PI / 2);
    tailReflectGeo.translate(0, 0.02, rearZ + 1.0);

    const headCastGeo = new THREE.PlaneGeometry(w * 1.1, 4.8);
    headCastGeo.rotateX(-Math.PI / 2);
    headCastGeo.translate(0, 0.02, frontZ - 2.6);

    return { shadowGeo, tailReflectGeo, headCastGeo };
  }

  private addWellParts(
    trimParts: THREE.BufferGeometry[],
    positions: Array<[number, number, number]>,
  ): void {
    const rawWell = new THREE.CylinderGeometry(0.4, 0.4, 0.28, 10);
    rawWell.rotateZ(Math.PI / 2);
    for (const [x, y, z] of positions) {
      trimParts.push(bakePart(rawWell, x * 0.94, y, z));
    }
    rawWell.dispose();
  }

  private buildSedanArchetype(): ArchetypeGeometries {
    const bodyRaw = createSculptedProfileGeometry(
      [
        [-2.26, 0.28],
        [-2.22, 0.64],
        [-1.92, 0.78],
        [-1.08, 0.88],
        [-0.52, 1.36],
        [0.58, 1.38],
        [1.26, 0.94],
        [2.16, 0.88],
        [2.26, 0.68],
        [2.22, 0.28],
      ],
      1.68,
      0.08,
      0.1,
    );
    const mirrorRaw = new THREE.BoxGeometry(0.16, 0.08, 0.12);
    const paintGeo = mergeBucket([
      bakePart(bodyRaw),
      bakePart(mirrorRaw, -0.96, 0.96, -0.58),
      bakePart(mirrorRaw, 0.96, 0.96, -0.58),
    ]);
    bodyRaw.dispose();
    mirrorRaw.dispose();

    const glassGeo = createSculptedProfileGeometry(
      [
        [-1.02, 0.89],
        [-0.48, 1.34],
        [0.54, 1.35],
        [1.22, 0.93],
      ],
      1.48,
      0.04,
      0.06,
    );

    const wheelPositions: Array<[number, number, number]> = [
      [-0.89, 0.34, -1.4],
      [0.89, 0.34, -1.4],
      [-0.89, 0.34, 1.38],
      [0.89, 0.34, 1.38],
    ];

    const grilleRaw = new THREE.BoxGeometry(1.18, 0.24, 0.1);
    const valenceRaw = new THREE.BoxGeometry(1.76, 0.2, 0.14);
    const trimParts = [
      bakePart(grilleRaw, 0, 0.5, -2.37),
      bakePart(valenceRaw, 0, 0.32, 2.34),
    ];
    grilleRaw.dispose();
    valenceRaw.dispose();
    this.addWellParts(trimParts, wheelPositions);
    const trimGeo = mergeBucket(trimParts);

    const tipRaw = new THREE.CylinderGeometry(0.048, 0.048, 0.18, 8);
    tipRaw.rotateX(Math.PI / 2);
    const alloyGeo = mergeBucket([
      bakePart(tipRaw, -0.54, 0.29, 2.4),
      bakePart(tipRaw, 0.54, 0.29, 2.4),
    ]);
    tipRaw.dispose();

    const smokedGeo = new THREE.BoxGeometry(1.76, 0.15, 0.08);
    smokedGeo.translate(0, 0.74, 2.35);

    const tailGeo = new THREE.BoxGeometry(1.66, 0.034, 0.045);
    tailGeo.translate(0, 0.75, 2.395);

    const hlRaw = new THREE.BoxGeometry(0.36, 0.07, 0.08);
    const headGeo = mergeBucket([
      bakePart(hlRaw, -0.64, 0.62, -2.37),
      bakePart(hlRaw, 0.64, 0.62, -2.37),
    ]);
    hlRaw.dispose();

    const leftBlinkerGeo = new THREE.BoxGeometry(0.18, 0.045, 0.05);
    leftBlinkerGeo.translate(-0.78, 0.69, 2.395);
    const rightBlinkerGeo = new THREE.BoxGeometry(0.18, 0.045, 0.05);
    rightBlinkerGeo.translate(0.78, 0.69, 2.395);

    return {
      paintGeo,
      glassGeo,
      trimGeo,
      smokedGeo,
      alloyGeo,
      tailGeo,
      headGeo,
      cargoGeo: null,
      stripeGeo: null,
      leftBlinkerGeo,
      rightBlinkerGeo,
      ...this.buildGroundGeos(2.45, 5.1, 2.32, -2.32),
      wheelPositions,
      wheelGeos: buildMergedWheelGeometries(0.34, 0.24, false),
    };
  }

  private buildSportsArchetype(): ArchetypeGeometries {
    const bodyRaw = createSculptedProfileGeometry(
      [
        [-2.22, 0.22],
        [-2.14, 0.52],
        [-1.65, 0.68],
        [-0.88, 0.76],
        [-0.3, 1.14],
        [0.54, 1.15],
        [1.46, 0.88],
        [2.18, 0.82],
        [2.22, 0.3],
      ],
      1.74,
      0.09,
      0.11,
    );
    const mirrorRaw = new THREE.BoxGeometry(0.16, 0.08, 0.12);
    const paintGeo = mergeBucket([
      bakePart(bodyRaw),
      bakePart(mirrorRaw, -0.98, 0.84, -0.52),
      bakePart(mirrorRaw, 0.98, 0.84, -0.52),
    ]);
    bodyRaw.dispose();
    mirrorRaw.dispose();

    const glassGeo = createSculptedProfileGeometry(
      [
        [-0.84, 0.77],
        [-0.28, 1.12],
        [0.52, 1.13],
        [1.4, 0.87],
      ],
      1.42,
      0.04,
      0.06,
    );

    const wheelPositions: Array<[number, number, number]> = [
      [-0.93, 0.34, -1.32],
      [0.93, 0.34, -1.32],
      [-0.95, 0.35, 1.32],
      [0.95, 0.35, 1.32],
    ];

    const splitterRaw = new THREE.BoxGeometry(1.9, 0.05, 0.34);
    const grilleRaw = new THREE.BoxGeometry(1.28, 0.18, 0.1);
    const diffuserRaw = new THREE.BoxGeometry(1.82, 0.22, 0.2);
    const spoilerRaw = new THREE.BoxGeometry(1.88, 0.045, 0.22);
    const trimParts = [
      bakePart(splitterRaw, 0, 0.2, -2.26),
      bakePart(grilleRaw, 0, 0.36, -2.34),
      bakePart(diffuserRaw, 0, 0.28, 2.31),
      bakePart(spoilerRaw, 0, 0.96, 2.12),
    ];
    splitterRaw.dispose();
    grilleRaw.dispose();
    diffuserRaw.dispose();
    spoilerRaw.dispose();
    this.addWellParts(trimParts, wheelPositions);
    const trimGeo = mergeBucket(trimParts);

    const smokedGeo = new THREE.BoxGeometry(1.82, 0.16, 0.08);
    smokedGeo.translate(0, 0.65, 2.32);

    const bladeRaw = new THREE.BoxGeometry(0.56, 0.034, 0.045);
    const tailGeo = mergeBucket([
      bakePart(bladeRaw, -0.56, 0.66, 2.365),
      bakePart(bladeRaw, 0.56, 0.66, 2.365),
    ]);
    bladeRaw.dispose();

    const hlRaw = new THREE.BoxGeometry(0.38, 0.055, 0.08);
    const headGeo = mergeBucket([
      bakePart(hlRaw, -0.66, 0.5, -2.34),
      bakePart(hlRaw, 0.66, 0.5, -2.34),
    ]);
    hlRaw.dispose();

    const leftBlinkerGeo = new THREE.BoxGeometry(0.16, 0.04, 0.05);
    leftBlinkerGeo.translate(-0.82, 0.6, 2.365);
    const rightBlinkerGeo = new THREE.BoxGeometry(0.16, 0.04, 0.05);
    rightBlinkerGeo.translate(0.82, 0.6, 2.365);

    return {
      paintGeo,
      glassGeo,
      trimGeo,
      smokedGeo,
      alloyGeo: null,
      tailGeo,
      headGeo,
      cargoGeo: null,
      stripeGeo: null,
      leftBlinkerGeo,
      rightBlinkerGeo,
      ...this.buildGroundGeos(2.5, 5.0, 2.28, -2.28),
      wheelPositions,
      wheelGeos: buildMergedWheelGeometries(0.34, 0.26, false),
    };
  }

  private buildSuvArchetype(): ArchetypeGeometries {
    const bodyRaw = createSculptedProfileGeometry(
      [
        [-2.38, 0.34],
        [-2.34, 0.88],
        [-2.05, 1.04],
        [-1.08, 1.1],
        [-0.58, 1.68],
        [1.58, 1.66],
        [2.18, 1.18],
        [2.38, 0.98],
        [2.34, 0.36],
      ],
      1.84,
      0.09,
      0.11,
    );
    const mirrorRaw = new THREE.BoxGeometry(0.16, 0.08, 0.12);
    const spoilerRaw = new THREE.BoxGeometry(1.76, 0.06, 0.24);
    const paintGeo = mergeBucket([
      bakePart(bodyRaw),
      bakePart(spoilerRaw, 0, 1.72, 1.72),
      bakePart(mirrorRaw, -1.06, 1.18, -0.66),
      bakePart(mirrorRaw, 1.06, 1.18, -0.66),
    ]);
    bodyRaw.dispose();
    mirrorRaw.dispose();
    spoilerRaw.dispose();

    const glassGeo = createSculptedProfileGeometry(
      [
        [-1.02, 1.11],
        [-0.54, 1.63],
        [1.54, 1.61],
        [2.12, 1.16],
      ],
      1.66,
      0.04,
      0.06,
    );

    const wheelPositions: Array<[number, number, number]> = [
      [-0.99, 0.41, -1.48],
      [0.99, 0.41, -1.48],
      [-0.99, 0.41, 1.48],
      [0.99, 0.41, 1.48],
    ];

    const claddingRaw = new THREE.BoxGeometry(2.04, 0.22, 4.92);
    const grilleRaw = new THREE.BoxGeometry(1.24, 0.42, 0.12);
    const trimParts = [
      bakePart(claddingRaw, 0, 0.36, 0),
      bakePart(grilleRaw, 0, 0.72, -2.5),
    ];
    claddingRaw.dispose();
    grilleRaw.dispose();
    this.addWellParts(trimParts, wheelPositions);
    const trimGeo = mergeBucket(trimParts);

    const railRaw = new THREE.BoxGeometry(0.055, 0.055, 2.15);
    const alloyGeo = mergeBucket([
      bakePart(railRaw, -0.74, 1.78, 0.48),
      bakePart(railRaw, 0.74, 1.78, 0.48),
    ]);
    railRaw.dispose();

    const smokedGeo = new THREE.BoxGeometry(1.88, 0.2, 0.08);
    smokedGeo.translate(0, 0.98, 2.48);

    const barRaw = new THREE.BoxGeometry(1.78, 0.038, 0.045);
    const vertRaw = new THREE.BoxGeometry(0.045, 0.2, 0.045);
    const tailGeo = mergeBucket([
      bakePart(barRaw, 0, 0.99, 2.525),
      bakePart(vertRaw, -0.87, 0.98, 2.525),
      bakePart(vertRaw, 0.87, 0.98, 2.525),
    ]);
    barRaw.dispose();
    vertRaw.dispose();

    const hlRaw = new THREE.BoxGeometry(0.4, 0.09, 0.08);
    const headGeo = mergeBucket([
      bakePart(hlRaw, -0.7, 0.86, -2.5),
      bakePart(hlRaw, 0.7, 0.86, -2.5),
    ]);
    hlRaw.dispose();

    const leftBlinkerGeo = new THREE.BoxGeometry(0.2, 0.05, 0.05);
    leftBlinkerGeo.translate(-0.84, 0.86, 2.525);
    const rightBlinkerGeo = new THREE.BoxGeometry(0.2, 0.05, 0.05);
    rightBlinkerGeo.translate(0.84, 0.86, 2.525);

    return {
      paintGeo,
      glassGeo,
      trimGeo,
      smokedGeo,
      alloyGeo,
      tailGeo,
      headGeo,
      cargoGeo: null,
      stripeGeo: null,
      leftBlinkerGeo,
      rightBlinkerGeo,
      ...this.buildGroundGeos(2.65, 5.45, 2.44, -2.44),
      wheelPositions,
      wheelGeos: buildMergedWheelGeometries(0.41, 0.27, false),
    };
  }

  private buildTruckArchetype(): ArchetypeGeometries {
    const cabRaw = createSculptedProfileGeometry(
      [
        [-4.24, 0.44],
        [-4.2, 1.38],
        [-3.95, 2.18],
        [-3.32, 2.74],
        [-2.15, 2.9],
        [-2.05, 0.44],
      ],
      2.06,
      0.09,
      0.1,
    );
    const mirrorRaw = new THREE.BoxGeometry(0.16, 0.08, 0.12);
    const paintGeo = mergeBucket([
      bakePart(cabRaw),
      bakePart(mirrorRaw, -1.24, 1.75, -3.55),
      bakePart(mirrorRaw, 1.24, 1.75, -3.55),
    ]);
    cabRaw.dispose();
    mirrorRaw.dispose();

    const glassGeo = new THREE.BoxGeometry(2.04, 0.68, 0.14);
    glassGeo.rotateX(-0.18);
    glassGeo.translate(0, 1.72, -4.16);

    const wheelPositions: Array<[number, number, number]> = [
      [-1.12, 0.48, -3.15],
      [1.12, 0.48, -3.15],
      [-1.12, 0.48, 1.35],
      [1.12, 0.48, 1.35],
      [-1.12, 0.48, 2.75],
      [1.12, 0.48, 2.75],
    ];

    const grilleRaw = new THREE.BoxGeometry(1.48, 0.66, 0.12);
    const chassisRaw = new THREE.BoxGeometry(2.14, 0.44, 8.35);
    const trimParts = [
      bakePart(grilleRaw, 0, 0.96, -4.32),
      bakePart(chassisRaw, 0, 0.56, 0),
    ];
    grilleRaw.dispose();
    chassisRaw.dispose();
    this.addWellParts(trimParts, wheelPositions);
    const trimGeo = mergeBucket(trimParts);

    const cargoGeo = new THREE.BoxGeometry(2.42, 2.28, 6.26);
    cargoGeo.translate(0, 1.9, 1.16);

    const railRaw = new THREE.BoxGeometry(0.08, 2.32, 0.08);
    const alloyGeo = mergeBucket([
      bakePart(railRaw, -1.2, 1.9, 4.28),
      bakePart(railRaw, 1.2, 1.9, 4.28),
    ]);
    railRaw.dispose();

    const stripeGeo = new THREE.BoxGeometry(2.36, 0.1, 0.08);
    stripeGeo.translate(0, 0.86, 4.32);

    const tailRaw = new THREE.BoxGeometry(0.42, 0.14, 0.06);
    const markerRaw = new THREE.BoxGeometry(0.18, 0.09, 0.06);
    const tailGeo = mergeBucket([
      bakePart(tailRaw, -0.82, 0.7, 4.32),
      bakePart(tailRaw, 0.82, 0.7, 4.32),
      bakePart(markerRaw, -1.02, 2.94, 4.31),
      bakePart(markerRaw, 0, 2.94, 4.31),
      bakePart(markerRaw, 1.02, 2.94, 4.31),
    ]);
    tailRaw.dispose();
    markerRaw.dispose();

    const hlRaw = new THREE.BoxGeometry(0.36, 0.16, 0.08);
    const headGeo = mergeBucket([
      bakePart(hlRaw, -0.82, 0.78, -4.34),
      bakePart(hlRaw, 0.82, 0.78, -4.34),
    ]);
    hlRaw.dispose();

    const leftBlinkerGeo = new THREE.BoxGeometry(0.24, 0.1, 0.06);
    leftBlinkerGeo.translate(-1.02, 0.56, 4.33);
    const rightBlinkerGeo = new THREE.BoxGeometry(0.24, 0.1, 0.06);
    rightBlinkerGeo.translate(1.02, 0.56, 4.33);

    return {
      paintGeo,
      glassGeo,
      trimGeo,
      smokedGeo: null,
      alloyGeo,
      tailGeo,
      headGeo,
      cargoGeo,
      stripeGeo,
      leftBlinkerGeo,
      rightBlinkerGeo,
      ...this.buildGroundGeos(3.0, 9.2, 4.34, -4.34),
      wheelPositions,
      wheelGeos: buildMergedWheelGeometries(0.48, 0.34, false),
    };
  }

  public dispose(): void {
    for (const m of this.paintMaterials) m.dispose();
    this.glassMat.dispose();
    this.smokedLensMat.dispose();
    this.trimMat.dispose();
    this.tireMat.dispose();
    this.alloyMat.dispose();
    this.headLightMat.dispose();
    this.tailLightMat.dispose();
    this.blinkerOffMat.dispose();
    this.blinkerOnMat.dispose();
    this.truckBoxMat.dispose();
    this.stripeMat.dispose();
    this.shadowMat.dispose();
    this.roadReflectMat.dispose();
    this.headlightBeamMat.dispose();

    for (const a of Object.values(this.archetypes)) {
      a.paintGeo.dispose();
      a.glassGeo.dispose();
      a.trimGeo.dispose();
      a.smokedGeo?.dispose();
      a.alloyGeo?.dispose();
      a.tailGeo.dispose();
      a.headGeo.dispose();
      a.cargoGeo?.dispose();
      a.stripeGeo?.dispose();
      a.leftBlinkerGeo.dispose();
      a.rightBlinkerGeo.dispose();
      a.shadowGeo.dispose();
      a.tailReflectGeo.dispose();
      a.headCastGeo.dispose();
      a.wheelGeos.tireGeo.dispose();
      a.wheelGeos.alloyGeo.dispose();
      a.wheelGeos.rotorGeo.dispose();
      a.wheelGeos.caliperGeo?.dispose();
    }
  }
}
