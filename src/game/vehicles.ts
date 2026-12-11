import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bar, panel } from './modelParts';
import { buildCabin, buildShell, section, type Axle } from './coachwork';
import { raceFascias, tailpipes } from './raceBody';
import type { MaterialTextureLibrary } from './textures';
import {
  CALIPER_PRESETS,
  RIM_FINISH_PRESETS,
  UNDERGLOW_PRESETS,
} from './tuning';
import type { CarId, CarTuningProfile, TrafficVehicleType } from './types';
import {
  computeCreasedNormals,
  createAeroMirrorGeometry,
  createAirfoilWingGeometry,
  createSculptedWheelBundle,
  createSwanNeckPylonGeometry,
  loftSymmetricCarBody,
  type BodyStation,
  type SculptedWheelBundle,
  type WheelSpokeStyle,
} from './vehicleGeometry';

export interface PlayerVehicleRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  hubs: THREE.Group;
  wheels: THREE.Object3D[];
  brakeDiscMat: THREE.MeshStandardMaterial;
  tailLightMat: THREE.MeshStandardMaterial;
  nitrousFlames: THREE.Mesh[];
  headlightCones: THREE.Mesh[];
  headlightSpot: THREE.SpotLight;
  headlightTarget: THREE.Object3D;
  rearBounceLight: THREE.PointLight;
  headlightGroundMat: THREE.MeshBasicMaterial;
  tailGroundMat: THREE.MeshBasicMaterial;
  nitrousGroundMat: THREE.MeshBasicMaterial;
  underglowGroup: THREE.Group;
  underglowGroundMat: THREE.MeshBasicMaterial;
  underglowStripMat: THREE.MeshStandardMaterial;
  shieldShell: THREE.Mesh;
  shieldShellMat: THREE.ShaderMaterial;
  getUnderglowHex: () => number;
  setEnvIntensityScale: (scale: number) => void;
  applyVisualTuning: (tuning: CarTuningProfile) => void;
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
  oncomingBeams: THREE.Group;
  type: TrafficVehicleType;
}

const TRAFFIC_PALETTE = [
  0x1c2738, // Midnight Slate Metallic
  0x7c1522, // Deep Carmine Metallic
  0xc0cbd8, // Liquid Titanium Silver
  0x152f4f, // Deep Sapphire Blue
  0x363c46, // Satin Gunmetal Graphite
  0x684b32, // Smoked Espresso Bronze
  0xdce3ec, // Glacier Metallic Pearl
  0x10382e, // British Racing Emerald
  0x22242a, // Obsidian Black Metallic
  0x0f4c5c, // Deep Midnight Teal
  0x8a3b14, // Burnt Copper Metallic
  0x1e40af, // Electric Cobalt Metallic
];

const _bakeMat = new THREE.Matrix4();
const _bakePos = new THREE.Vector3();
const _bakeEuler = new THREE.Euler();
const _bakeQuat = new THREE.Quaternion();
const _bakeScale = new THREE.Vector3();

function wheelCenters(axles: Axle[]): [number, number, number][] {
  return axles.flatMap(a => [-1, 1].map((side): [number, number, number] => [side * a.x, a.radius, a.z]));
}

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

function createSculptedExtrude(
  points: Array<[number, number]>,
  width: number,
  bevelSize = 0.04,
  bevelThickness = 0.05,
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
    bevelSegments: 3,
    curveSegments: 10,
  });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  computeCreasedNormals(geo, 44);
  return geo;
}

function createHeadlightCone(
  length: number,
  radius: number,
  color: number,
  opacity: number,
): THREE.Mesh {
  const geo = new THREE.ConeGeometry(radius, length, 24, 1, true);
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
      uScatter: { value: 1.0 },
      uLength: { value: length },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        vNormalView = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uScatter;
      uniform float uLength;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      void main() {
        float dist = clamp(-vLocalPos.z, 0.0, uLength);
        float normDist = dist / max(1.0, uLength);
        // Singularity-free inverse-square + Beer-Lambert atmospheric extinction
        float invSq = 1.0 / (1.0 + dist * dist * 0.022);
        float extinction = exp(-dist * 0.042);
        // Soft grazing silhouette edge & near-lens fade
        float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewPos))), 2.35);
        float nearFade = smoothstep(0.0, 0.08, normDist);
        float farFade = smoothstep(1.0, 0.65, normDist);
        // Automotive LED projector low-beam horizontal top cutoff
        float elevRatio = vLocalPos.y / (0.35 + dist * 0.14);
        float lowBeamCutoff = smoothstep(0.58, -0.15, elevRatio);
        // Slight Mie forward-scatter core glow near beam axis
        float mieIntensity = (0.35 + 0.65 * uScatter) * invSq * extinction * lowBeamCutoff;
        float alpha = edge * nearFade * farFade * mieIntensity * uOpacity * 2.4;
        gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.42));
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Per-hypercar longitudinal CAD station profiles (double-curved sculpted bodies!)
 * Each of the 4 playable cars has a truly distinct aerodynamic silhouette, greenhouse,
 * wheel style, rear aero wing, diffuser, and exhaust architecture.
 */
function getHypercarStations(carId: CarId): {
  body: BodyStation[];
  canopy: BodyStation[];
  wheelStyle: WheelSpokeStyle;
  frontWheelX: number;
  rearWheelX: number;
} {
  if (carId === 'phantom_hyperion') {
    // Sleek Speedtail / Koenigsegg longtail wedge with tapered nose & narrow tear-drop tail
    return {
      wheelStyle: 'turbine',
      frontWheelX: 0.89,
      rearWheelX: 0.92,
      body: [
        { z: -2.46, yBot: 0.14, yBelt: 0.28, yTop: 0.30, wBot: 0.64, wBelt: 0.72, wTop: 0.44 },
        { z: -2.18, yBot: 0.14, yBelt: 0.46, yTop: 0.46, wBot: 0.88, wBelt: 0.96, wTop: 0.64, crownLift: 0.02 },
        { z: -1.52, yBot: 0.14, yBelt: 0.64, yTop: 0.59, wBot: 0.96, wBelt: 1.03, wTop: 0.72, crownLift: -0.02 },
        { z: -0.96, yBot: 0.14, yBelt: 0.68, yTop: 0.66, wBot: 0.92, wBelt: 0.98, wTop: 0.74, sideSculpt: 0.09 },
        { z: 0.05, yBot: 0.14, yBelt: 0.72, yTop: 0.76, wBot: 0.89, wBelt: 0.94, wTop: 0.68, sideSculpt: 0.14 },
        { z: 0.92, yBot: 0.15, yBelt: 0.80, yTop: 0.82, wBot: 0.98, wBelt: 1.06, wTop: 0.74, sideSculpt: 0.06 },
        { z: 1.62, yBot: 0.17, yBelt: 0.82, yTop: 0.83, wBot: 0.99, wBelt: 1.05, wTop: 0.72 },
        { z: 2.38, yBot: 0.25, yBelt: 0.72, yTop: 0.74, wBot: 0.86, wBelt: 0.92, wTop: 0.66 },
        { z: 2.50, yBot: 0.30, yBelt: 0.66, yTop: 0.68, wBot: 0.78, wBelt: 0.84, wTop: 0.60 },
      ],
      canopy: [
        { z: -1.16, yBot: 0.62, yBelt: 0.67, yTop: 0.69, wBot: 0.56, wBelt: 0.56, wTop: 0.44 },
        { z: -0.58, yBot: 0.68, yBelt: 0.90, yTop: 1.03, wBot: 0.64, wBelt: 0.59, wTop: 0.42, crownLift: 0.03 },
        { z: 0.18, yBot: 0.72, yBelt: 0.96, yTop: 1.09, wBot: 0.65, wBelt: 0.57, wTop: 0.40, crownLift: 0.03 },
        { z: 0.96, yBot: 0.76, yBelt: 0.91, yTop: 0.99, wBot: 0.60, wBelt: 0.50, wTop: 0.34, crownLift: 0.02 },
        { z: 1.88, yBot: 0.74, yBelt: 0.80, yTop: 0.83, wBot: 0.46, wBelt: 0.38, wTop: 0.26 },
      ],
    };
  }

  if (carId === 'titan_vulcan') {
    // Brutalist widebody track hypercar with muscular flared box-haunches & power-bulge hood
    return {
      wheelStyle: 'deep_six',
      frontWheelX: 0.94,
      rearWheelX: 0.98,
      body: [
        { z: -2.42, yBot: 0.14, yBelt: 0.34, yTop: 0.38, wBot: 0.84, wBelt: 0.92, wTop: 0.64 },
        { z: -2.06, yBot: 0.14, yBelt: 0.58, yTop: 0.58, wBot: 1.00, wBelt: 1.08, wTop: 0.80, crownLift: 0.05 },
        { z: -1.36, yBot: 0.14, yBelt: 0.72, yTop: 0.70, wBot: 1.04, wBelt: 1.11, wTop: 0.84, crownLift: 0.06 },
        { z: -0.68, yBot: 0.14, yBelt: 0.74, yTop: 0.74, wBot: 0.98, wBelt: 1.03, wTop: 0.82, sideSculpt: 0.11 },
        { z: 0.25, yBot: 0.14, yBelt: 0.78, yTop: 0.80, wBot: 0.97, wBelt: 1.02, wTop: 0.80, sideSculpt: 0.14 },
        { z: 1.08, yBot: 0.15, yBelt: 0.88, yTop: 0.86, wBot: 1.06, wBelt: 1.14, wTop: 0.86, sideSculpt: 0.05 },
        { z: 1.78, yBot: 0.18, yBelt: 0.90, yTop: 0.88, wBot: 1.06, wBelt: 1.12, wTop: 0.84 },
        { z: 2.34, yBot: 0.24, yBelt: 0.82, yTop: 0.84, wBot: 0.96, wBelt: 1.04, wTop: 0.78 },
        { z: 2.44, yBot: 0.30, yBelt: 0.76, yTop: 0.78, wBot: 0.90, wBelt: 0.96, wTop: 0.72 },
      ],
      canopy: [
        { z: -1.04, yBot: 0.70, yBelt: 0.75, yTop: 0.77, wBot: 0.66, wBelt: 0.64, wTop: 0.50 },
        { z: -0.44, yBot: 0.74, yBelt: 0.98, yTop: 1.12, wBot: 0.72, wBelt: 0.64, wTop: 0.48, crownLift: 0.03 },
        { z: 0.34, yBot: 0.76, yBelt: 1.02, yTop: 1.15, wBot: 0.72, wBelt: 0.62, wTop: 0.46, crownLift: 0.02 },
        { z: 1.08, yBot: 0.80, yBelt: 0.95, yTop: 1.03, wBot: 0.66, wBelt: 0.56, wTop: 0.40 },
        { z: 1.78, yBot: 0.80, yBelt: 0.86, yTop: 0.89, wBot: 0.54, wBelt: 0.46, wTop: 0.34 },
      ],
    };
  }

  if (carId === 'spectre_v12') {
    // Le Mans Prototype / Valkyrie sculpted endurance racer with raised pontoon fenders & deep waist undercut
    return {
      wheelStyle: 'center_lock',
      frontWheelX: 0.90,
      rearWheelX: 0.94,
      body: [
        { z: -2.46, yBot: 0.13, yBelt: 0.30, yTop: 0.30, wBot: 0.74, wBelt: 0.82, wTop: 0.58 },
        { z: -2.02, yBot: 0.13, yBelt: 0.62, yTop: 0.52, wBot: 0.96, wBelt: 1.04, wTop: 0.76, crownLift: -0.05 },
        { z: -1.32, yBot: 0.13, yBelt: 0.72, yTop: 0.58, wBot: 0.98, wBelt: 1.05, wTop: 0.78, crownLift: -0.04 },
        { z: -0.52, yBot: 0.14, yBelt: 0.66, yTop: 0.64, wBot: 0.86, wBelt: 0.92, wTop: 0.72, sideSculpt: 0.16 },
        { z: 0.32, yBot: 0.14, yBelt: 0.74, yTop: 0.74, wBot: 0.88, wBelt: 0.94, wTop: 0.70, sideSculpt: 0.18 },
        { z: 1.12, yBot: 0.15, yBelt: 0.86, yTop: 0.80, wBot: 1.00, wBelt: 1.08, wTop: 0.78, sideSculpt: 0.08 },
        { z: 1.82, yBot: 0.18, yBelt: 0.86, yTop: 0.80, wBot: 1.00, wBelt: 1.07, wTop: 0.76 },
        { z: 2.38, yBot: 0.25, yBelt: 0.76, yTop: 0.74, wBot: 0.90, wBelt: 0.96, wTop: 0.68 },
        { z: 2.48, yBot: 0.32, yBelt: 0.70, yTop: 0.70, wBot: 0.82, wBelt: 0.88, wTop: 0.62 },
      ],
      canopy: [
        { z: -1.14, yBot: 0.56, yBelt: 0.66, yTop: 0.68, wBot: 0.54, wBelt: 0.52, wTop: 0.38 },
        { z: -0.50, yBot: 0.64, yBelt: 0.94, yTop: 1.10, wBot: 0.60, wBelt: 0.52, wTop: 0.36, crownLift: 0.04 },
        { z: 0.22, yBot: 0.68, yBelt: 0.98, yTop: 1.13, wBot: 0.60, wBelt: 0.50, wTop: 0.34, crownLift: 0.03 },
        { z: 0.96, yBot: 0.74, yBelt: 0.88, yTop: 0.98, wBot: 0.54, wBelt: 0.44, wTop: 0.28 },
        { z: 1.72, yBot: 0.74, yBelt: 0.80, yTop: 0.83, wBot: 0.46, wBelt: 0.36, wTop: 0.24 },
      ],
    };
  }

  if (carId === 'valkyrie_xr') {
    // Cryo-Turbine Track Hypercar (Jesko Absolut / Huayra R / Valkyrie AMR Pro):
    // Razor needle nose, deep Venturi side-tunnels, sculpted rear turbine deck & fighter teardrop canopy
    return {
      wheelStyle: 'aero_blade',
      frontWheelX: 0.92,
      rearWheelX: 0.96,
      body: [
        { z: -2.48, yBot: 0.13, yBelt: 0.27, yTop: 0.28, wBot: 0.66, wBelt: 0.74, wTop: 0.46 },
        { z: -2.10, yBot: 0.13, yBelt: 0.56, yTop: 0.49, wBot: 0.96, wBelt: 1.05, wTop: 0.74, crownLift: -0.04 },
        { z: -1.38, yBot: 0.13, yBelt: 0.70, yTop: 0.60, wBot: 1.00, wBelt: 1.08, wTop: 0.78, crownLift: -0.02 },
        { z: -0.58, yBot: 0.14, yBelt: 0.68, yTop: 0.66, wBot: 0.86, wBelt: 0.92, wTop: 0.72, sideSculpt: 0.20 },
        { z: 0.28, yBot: 0.14, yBelt: 0.74, yTop: 0.76, wBot: 0.88, wBelt: 0.95, wTop: 0.70, sideSculpt: 0.20 },
        { z: 1.08, yBot: 0.15, yBelt: 0.87, yTop: 0.83, wBot: 1.03, wBelt: 1.12, wTop: 0.80, sideSculpt: 0.08 },
        { z: 1.80, yBot: 0.17, yBelt: 0.87, yTop: 0.82, wBot: 1.02, wBelt: 1.10, wTop: 0.78 },
        { z: 2.38, yBot: 0.24, yBelt: 0.76, yTop: 0.76, wBot: 0.92, wBelt: 0.98, wTop: 0.70 },
        { z: 2.50, yBot: 0.31, yBelt: 0.68, yTop: 0.70, wBot: 0.82, wBelt: 0.88, wTop: 0.62 },
      ],
      canopy: [
        { z: -1.18, yBot: 0.58, yBelt: 0.66, yTop: 0.68, wBot: 0.55, wBelt: 0.53, wTop: 0.40 },
        { z: -0.52, yBot: 0.66, yBelt: 0.92, yTop: 1.06, wBot: 0.62, wBelt: 0.55, wTop: 0.38, crownLift: 0.04 },
        { z: 0.22, yBot: 0.70, yBelt: 0.97, yTop: 1.11, wBot: 0.62, wBelt: 0.52, wTop: 0.36, crownLift: 0.03 },
        { z: 0.98, yBot: 0.75, yBelt: 0.89, yTop: 0.99, wBot: 0.56, wBelt: 0.46, wTop: 0.30 },
        { z: 1.84, yBot: 0.74, yBelt: 0.80, yTop: 0.83, wBot: 0.44, wBelt: 0.36, wTop: 0.24 },
      ],
    };
  }

  // Default: APEX GT-R — Iconic low-slung twin-turbo mid-engine supercar (McLaren 765LT / Ferrari SF90)
  return {
    wheelStyle: 'y_spoke',
    frontWheelX: 0.90,
    rearWheelX: 0.93,
    body: [
      { z: -2.40, yBot: 0.15, yBelt: 0.32, yTop: 0.34, wBot: 0.74, wBelt: 0.82, wTop: 0.54 },
      { z: -2.06, yBot: 0.15, yBelt: 0.54, yTop: 0.53, wBot: 0.94, wBelt: 1.02, wTop: 0.72, crownLift: 0.02 },
      { z: -1.36, yBot: 0.15, yBelt: 0.68, yTop: 0.64, wBot: 0.98, wBelt: 1.04, wTop: 0.76, crownLift: 0.01 },
      { z: -0.72, yBot: 0.15, yBelt: 0.72, yTop: 0.72, wBot: 0.93, wBelt: 0.98, wTop: 0.76, sideSculpt: 0.09 },
      { z: 0.18, yBot: 0.15, yBelt: 0.76, yTop: 0.78, wBot: 0.92, wBelt: 0.97, wTop: 0.74, sideSculpt: 0.13 },
      { z: 1.04, yBot: 0.16, yBelt: 0.86, yTop: 0.84, wBot: 1.01, wBelt: 1.08, wTop: 0.80, sideSculpt: 0.06 },
      { z: 1.72, yBot: 0.18, yBelt: 0.87, yTop: 0.85, wBot: 1.01, wBelt: 1.07, wTop: 0.78 },
      { z: 2.30, yBot: 0.24, yBelt: 0.78, yTop: 0.80, wBot: 0.92, wBelt: 0.98, wTop: 0.74 },
      { z: 2.40, yBot: 0.30, yBelt: 0.72, yTop: 0.74, wBot: 0.84, wBelt: 0.90, wTop: 0.68 },
    ],
    canopy: [
      { z: -1.06, yBot: 0.68, yBelt: 0.73, yTop: 0.75, wBot: 0.62, wBelt: 0.60, wTop: 0.46 },
      { z: -0.46, yBot: 0.72, yBelt: 0.96, yTop: 1.11, wBot: 0.68, wBelt: 0.61, wTop: 0.44, crownLift: 0.03 },
      { z: 0.28, yBot: 0.75, yBelt: 1.00, yTop: 1.14, wBot: 0.68, wBelt: 0.58, wTop: 0.42, crownLift: 0.03 },
      { z: 1.02, yBot: 0.78, yBelt: 0.93, yTop: 1.01, wBot: 0.62, wBelt: 0.52, wTop: 0.36 },
      { z: 1.76, yBot: 0.78, yBelt: 0.84, yTop: 0.87, wBot: 0.50, wBelt: 0.42, wTop: 0.30 },
    ],
  };
}

/**
 * Builds the photorealistic sculpted multi-part player hypercar:
 * - Double-curved lofted automotive fuselage with pinched waist, wheel arch flares, hood ducts & rear fascia
 * - Multi-coat clearcoat MeshPhysicalMaterial with micro-beaded rainwater clearcoatNormalMap
 * - Tinted glass canopy with visible sculpted cockpit headrests/dashboard & illuminated engine bay plenum
 * - Woven carbon fiber aero kit (splitter, side skirts, Venturi diffuser, cambered airfoil wing on swan-neck pylons)
 * - Lathe contoured tires + concave forged multi-spoke alloy rims + drilled ceramic rotors + Brembo calipers
 * - Static components merged per material with separate animated wheels and effects.
 */
export function buildPlayerHypercar(
  textures: MaterialTextureLibrary,
  colorScheme: 'default' | 'gold' | 'crimson' | 'white' = 'default',
  carId: CarId = 'apex_gtr',
  initialTuning?: CarTuningProfile,
): PlayerVehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Multi-coat automotive metallic paint with micro-beaded rainwater clearcoatNormalMap
  const paintProps: ConstructorParameters<typeof THREE.MeshPhysicalMaterial>[0] = (() => {
    const baseClearcoat = {
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      clearcoatNormalMap: textures.paintClearcoatNormal,
      clearcoatNormalScale: new THREE.Vector2(0.065, 0.065),
      ior: 1.54,
      reflectivity: 0.96,
    };

    if (colorScheme === 'default') {
      if (carId === 'phantom_hyperion') {
        return {
          ...baseClearcoat,
          color: 0x632ea1,
          metalness: 0.94,
          roughness: 0.09,
          iridescence: 0.34,
          iridescenceIOR: 1.38,
          sheen: 0.45,
          sheenRoughness: 0.2,
          sheenColor: new THREE.Color(0xd946ef),
          envMapIntensity: 2.85,
        };
      }
      if (carId === 'titan_vulcan') {
        return {
          ...baseClearcoat,
          color: 0xb74910,
          metalness: 0.92,
          roughness: 0.12,
          iridescence: 0.25,
          iridescenceIOR: 1.35,
          sheen: 0.42,
          sheenRoughness: 0.2,
          sheenColor: new THREE.Color(0xf97316),
          envMapIntensity: 2.85,
        };
      }
      if (carId === 'spectre_v12') {
        return {
          ...baseClearcoat,
          color: 0x078261,
          emissive: new THREE.Color(0x03221a),
          emissiveIntensity: 0.42,
          metalness: 0.86,
          roughness: 0.09,
          iridescence: 0.40,
          iridescenceIOR: 1.4,
          sheen: 0.58,
          sheenRoughness: 0.14,
          sheenColor: new THREE.Color(0x34d399),
          envMapIntensity: 2.95,
        };
      }
      if (carId === 'valkyrie_xr') {
        return {
          ...baseClearcoat,
          color: 0x9c1239,
          emissive: new THREE.Color(0x1f030d),
          emissiveIntensity: 0.45,
          metalness: 0.93,
          roughness: 0.08,
          iridescence: 0.46,
          iridescenceIOR: 1.42,
          sheen: 0.62,
          sheenRoughness: 0.14,
          sheenColor: new THREE.Color(0xfb7185),
          envMapIntensity: 3.05,
        };
      }
    }

    switch (colorScheme) {
      case 'gold':
        return {
          ...baseClearcoat,
          color: 0xa27c20,
          metalness: 0.94,
          roughness: 0.10,
          iridescence: 0.22,
          iridescenceIOR: 1.38,
          sheen: 0.35,
          sheenRoughness: 0.2,
          sheenColor: new THREE.Color(0xffe070),
          envMapIntensity: 2.75,
        };
      case 'crimson':
        return {
          ...baseClearcoat,
          color: 0x82091c,
          metalness: 0.88,
          roughness: 0.11,
          iridescence: 0.18,
          iridescenceIOR: 1.35,
          sheen: 0.4,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0xff3355),
          envMapIntensity: 2.75,
        };
      case 'white':
        return {
          ...baseClearcoat,
          color: 0xe4e9f2,
          metalness: 0.80,
          roughness: 0.07,
          iridescence: 0.24,
          iridescenceIOR: 1.34,
          sheen: 0.42,
          sheenRoughness: 0.15,
          sheenColor: new THREE.Color(0x90c5ff),
          envMapIntensity: 2.75,
        };
      default:
        return {
          ...baseClearcoat,
          color: 0x1957a1,
          metalness: 0.91,
          roughness: 0.11,
          iridescence: 0.22,
          iridescenceIOR: 1.36,
          sheen: 0.40,
          sheenRoughness: 0.18,
          sheenColor: new THREE.Color(0x38bdf8),
          envMapIntensity: 2.8,
        };
    }
  })();
  const paintMat = track(new THREE.MeshPhysicalMaterial(paintProps));

  // Optical tinted laminated automotive glass with glossy sky reflections
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x060c16,
      metalness: 0.16,
      roughness: 0.03,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      clearcoatNormalMap: textures.paintClearcoatNormal,
      clearcoatNormalScale: new THREE.Vector2(0.08, 0.08),
      transparent: true,
      opacity: 0.86,
      envMapIntensity: 2.7,
    }),
  );

  // Heat-blued brushed titanium for exhaust tips & engine manifold accents
  const titaniumMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xb6c4d8,
      metalness: 0.96,
      roughness: 0.18,
      iridescence: 0.55,
      iridescenceIOR: 1.42,
      envMapIntensity: 2.2,
    }),
  );

  // Woven 2x2 twill clearcoated carbon fiber
  const carbonMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: textures.carbonMap,
      roughnessMap: textures.carbonRoughness,
      normalMap: textures.carbonNormal,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughness: 0.36,
      metalness: 0.30,
      clearcoat: 0.72,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.65,
    }),
  );

  // Motorsport hexagonal honeycomb intake mesh
  const grilleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.grilleMeshMap,
      roughness: 0.78,
      metalness: 0.35,
    }),
  );

  const darkRecessMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x05070b,
      roughness: 0.92,
      metalness: 0.12,
    }),
  );

  const smokedLensMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x100507,
      metalness: 0.18,
      roughness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.6,
    }),
  );

  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.tireTreadMap,
      roughness: 0.86,
      metalness: 0.04,
    }),
  );

  const alloyMat = track(
    new THREE.MeshStandardMaterial({
      color:
        colorScheme === 'gold'
          ? 0xd4aa48
          : carId === 'valkyrie_xr'
            ? 0xe8b4c4
            : carId === 'spectre_v12'
              ? 0x98cbb8
              : carId === 'titan_vulcan'
                ? 0x454d5a
                : 0xcbd5e4,
      metalness: 0.96,
      roughness: 0.14,
      envMapIntensity: 2.4,
    }),
  );

  const brakeDiscMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x8a7066,
      map: textures.brakeRotorMap,
      emissive: new THREE.Color(0xff4a10),
      emissiveIntensity: 0.08,
      metalness: 0.86,
      roughness: 0.24,
    }),
  );

  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color:
        carId === 'valkyrie_xr'
          ? 0xf43f5e
          : carId === 'spectre_v12'
            ? 0x10b981
            : carId === 'phantom_hyperion'
              ? 0xc026d3
              : carId === 'titan_vulcan'
                ? 0xf59e0b
                : 0xe11d38,
      emissive: new THREE.Color(
        carId === 'valkyrie_xr'
          ? 0x7f0b25
          : carId === 'spectre_v12'
            ? 0x054a32
            : carId === 'phantom_hyperion'
              ? 0x4c0b58
              : carId === 'titan_vulcan'
                ? 0x5c3600
                : 0x5c0410,
      ),
      emissiveIntensity: 0.55,
      metalness: 0.45,
      roughness: 0.20,
    }),
  );

  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf6fbff,
      emissive: new THREE.Color(0xdaf0ff),
      emissiveIntensity: 3.4,
      roughness: 0.06,
    }),
  );

  const tailLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcc020c,
      emissive: new THREE.Color(0xd8000c),
      emissiveIntensity: 2.1,
      roughness: 0.08,
    }),
  );

  // Material geometry buckets for merged static player meshes
  const paintParts: THREE.BufferGeometry[] = [];
  const carbonParts: THREE.BufferGeometry[] = [];
  const grilleParts: THREE.BufferGeometry[] = [];
  const darkParts: THREE.BufferGeometry[] = [];
  const smokedParts: THREE.BufferGeometry[] = [];
  const tailParts: THREE.BufferGeometry[] = [];
  const headParts: THREE.BufferGeometry[] = [];
  const titaniumParts: THREE.BufferGeometry[] = [];

  const spec = getHypercarStations(carId);
  const axles: Axle[] = [
    { x: spec.frontWheelX, z: -1.32, radius: 0.35, width: 0.28 },
    { x: spec.rearWheelX, z: 1.28, radius: 0.37, width: 0.32 },
  ];
  const shell = buildShell(spec.body, axles, true);
  const cabin = buildCabin(spec.canopy, true);
  paintParts.push(shell.paint, cabin.paint);
  darkParts.push(shell.trim);
  const canopyMesh = new THREE.Mesh(track(cabin.glass), glassMat);
  canopyMesh.castShadow = true;
  bodyGroup.add(canopyMesh);
  const nose = spec.body[0].z;
  const tailZ = spec.body.at(-1)!.z;
  const roofY = spec.canopy[2].yTop;

  // Interior cockpit silhouette visible through tinted glass (bucket seat backs, dash, roll hoop, engine plenum)
  const rawSeat = new THREE.BoxGeometry(0.32, 0.44, 0.14);
  const rawHeadrest = new THREE.BoxGeometry(0.18, 0.16, 0.10);
  const rawDash = new THREE.BoxGeometry(0.87, 0.095, 0.28);
  const rawEnginePlenum = new THREE.CylinderGeometry(0.11, 0.12, 0.72, 10);
  rawEnginePlenum.rotateX(Math.PI / 2);
  const rawStrutBar = new THREE.CylinderGeometry(0.018, 0.018, 0.76, 8);
  rawStrutBar.rotateZ(Math.PI / 2);

  darkParts.push(
    bakePart(rawSeat, -0.26, 0.78, 0.12, -0.22, 0, 0),
    bakePart(rawSeat, 0.26, 0.78, 0.12, -0.22, 0, 0),
    bakePart(rawHeadrest, -0.24, roofY - 0.115, 0.18, -0.1, 0, 0),
    bakePart(rawHeadrest, 0.24, roofY - 0.115, 0.18, -0.1, 0, 0),
    bakePart(rawDash, 0, spec.canopy[1].yBot, -0.58, 0.18, 0, 0),
  );
  // Metallic V10/V12 engine intake manifolds & cross-brace gleaming under rear glass engine deck
  titaniumParts.push(
    bakePart(rawEnginePlenum, -0.16, 0.82, 1.24, -0.10, 0, 0),
    bakePart(rawEnginePlenum, 0.16, 0.82, 1.24, -0.10, 0, 0),
    bakePart(rawStrutBar, 0, 0.88, 1.15, 0, 0.32, 0),
    bakePart(rawStrutBar, 0, 0.88, 1.15, 0, -0.32, 0),
  );
  rawSeat.dispose();
  rawHeadrest.dispose();
  rawDash.dispose();
  rawEnginePlenum.dispose();
  rawStrutBar.dispose();

  const rawMirrorPod = createAeroMirrorGeometry();
  const sideX = spec.body[4].wBelt;
  const scoop = createSculptedExtrude(
    [[-0.58, 0.255], [0.52, 0.27], [0.8, 0.68], [0.52, 0.66]], 0.072, 0.012, 0.008,
  );
  const skirt = createSculptedExtrude(
    [[-0.9, 0.12], [0.83, 0.12], [0.84, 0.4], [0.54, 0.219], [-0.78, 0.18]], 0.155, 0.01, 0.012,
  );
  for (const side of [-1, 1]) {
    const x = side * sideX;
    paintParts.push(
      bakePart(rawMirrorPod, x + side * 0.095, 0.86, -0.58, 0, side * 0.15),
      bar([x - side * 0.06, 0.23, -0.6], [x + side * 0.064, 0.695, 0.795], 0.045),
    );
    carbonParts.push(
      bar([side * 0.71, 0.68, -0.62], [x + side * 0.085, 0.855, -0.58], 0.044),
      bakePart(skirt, x - side * 0.018, 0, 0),
    );
    grilleParts.push(bakePart(scoop, x - side * 0.046, 0, 0, 0, side * 0.11));
    for (let i = 0; i < 3; i++) {
      carbonParts.push(bar([x, 0.33, 0.52 - i * 0.14], [x + side * 0.03, 0.59 - i * 0.063, 0.69 - i * 0.14], 0.021));
    }
    const duct = panel([[0.24, -1.75], [0.55, -1.65], [0.47, -1.11], [0.34, -1.14]]
      .map(([u, v]) => [u * side, v]), 0, 0.012, 0.002);
    duct.rotateX(Math.PI / 2);
    const pos = duct.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const row = section(spec.body, pos.getZ(i));
      const lift = (row.crownLift ?? 0) * (1 - 0.79 * Math.abs(pos.getX(i)) / row.wTop);
      pos.setY(i, pos.getY(i) + row.yTop + lift + 0.01);
    }
    duct.computeVertexNormals();
    grilleParts.push(duct);
    for (let i = 0; i < 4; i++) {
      const z = -1.6 + i * 0.118;
      const row = section(spec.body, z);
      const y = row.yTop + (row.crownLift ?? 0) * 0.6 + 0.021;
      carbonParts.push(bar([side * (0.296 + i * 0.016), y, z], [side * (0.53 - i * 0.017), y, z], 0.046, 0.022));
    }
  }
  rawMirrorPod.dispose();
  scoop.dispose();
  skirt.dispose();
  for (let i = 0; i < 5; i++) {
    const z = 0.94 + i * 0.178;
    const deck = section(spec.canopy, z);
    const y = deck.yTop + (deck.crownLift ?? 0) + 0.014;
    const x = deck.wTop * 1.06;
    carbonParts.push(bar([-x, y, z], [x, y, z], 0.096, 0.03));
  }

  // Car-specific signature rear aero architecture (cambered airfoils + swan-neck pylons!)
  const pylonGeo = createSwanNeckPylonGeometry(0.36, 0.22, 0.034);
  const endPlateGeo = createSculptedExtrude(
    [
      [1.86, 1.02],
      [2.28, 1.05],
      [2.34, 1.28],
      [1.92, 1.24],
    ],
    0.032,
    0.008,
    0.008,
  );

  if (carId === 'phantom_hyperion') {
    // Sculpted flying buttresses + twin swept cyber stabilizer fins + sleek active low-drag airfoil
    const buttressGeo = createSculptedExtrude(
      [
        [0.42, 1.02],
        [1.18, 0.96],
        [2.04, 0.80],
        [1.94, 0.72],
        [0.42, 0.84],
      ],
      0.08,
      0.015,
      0.015,
    );
    const finGeo = createSculptedExtrude(
      [
        [1.48, 0.82],
        [2.16, 0.84],
        [2.36, 1.32],
        [1.82, 1.18],
      ],
      0.035,
      0.008,
      0.008,
    );
    const wingGeo = createAirfoilWingGeometry(1.86, 0.30, 0.044, 0.025);
    for (const side of [-1, 1]) {
      paintParts.push(bakePart(buttressGeo, side * 0.62, 0, 0));
      carbonParts.push(bakePart(finGeo, side * 0.88, 0, 0));
    }
    carbonParts.push(bakePart(wingGeo, 0, 1.06, 2.22, 0.08, 0, 0));
    buttressGeo.dispose();
    finGeo.dispose();
    wingGeo.dispose();
  } else if (carId === 'titan_vulcan') {
    // Massive widebody dual-deck GT3 airfoil wing + front bumper twin canards
    const mainWing = createAirfoilWingGeometry(2.34, 0.40, 0.056, 0.034);
    const upperFlap = createAirfoilWingGeometry(2.30, 0.22, 0.036, 0.028);
    const tallPylon = createSwanNeckPylonGeometry(0.46, 0.24, 0.04);
    const tallEndPlate = createSculptedExtrude(
      [
        [1.82, 1.02],
        [2.34, 1.06],
        [2.42, 1.48],
        [1.90, 1.42],
      ],
      0.038,
      0.008,
      0.008,
    );
    const rawCanard = new THREE.BoxGeometry(0.28, 0.028, 0.36);

    carbonParts.push(
      bakePart(mainWing, 0, 1.24, 2.12, 0.10, 0, 0),
      bakePart(upperFlap, 0, 1.41, 2.24, 0.18, 0, 0),
    );
    for (const side of [-1, 1]) {
      carbonParts.push(
        bakePart(tallPylon, side * 0.48, 0.815, 2.04, 0, 0, 0, 1, 0.94),
        bakePart(rawCanard, side * 1.08, 0.36, -2.02, 0.16, -side * 0.2, -side * 0.12),
        bakePart(rawCanard, side * 1.06, 0.50, -1.96, 0.16, -side * 0.2, -side * 0.12),
      );
      paintParts.push(bakePart(tallEndPlate, side * 1.18, 0, 0));
    }
    mainWing.dispose();
    upperFlap.dispose();
    tallPylon.dispose();
    tallEndPlate.dispose();
    rawCanard.dispose();
  } else if (carId === 'spectre_v12') {
    // Le Mans dorsal shark-fin spine + roof air snorkel + curved LMP airfoil wing + emerald accent spine
    const sharkFinGeo = createSculptedExtrude(
      [
        [0.08, 1.08],
        [0.78, 1.42],
        [2.02, 1.32],
        [2.12, 0.84],
        [0.32, 0.94],
      ],
      0.048,
      0.01,
      0.01,
    );
    const snorkelGeo = new THREE.BoxGeometry(0.32, 0.14, 0.52);
    const lmpWing = createAirfoilWingGeometry(2.08, 0.34, 0.048, 0.032);
    const rawCanard = new THREE.BoxGeometry(0.24, 0.028, 0.34);
    const rawFinGlow = new THREE.BoxGeometry(0.065, 0.024, 1.235);

    carbonParts.push(
      bakePart(sharkFinGeo, 0, 0, 0),
      bakePart(snorkelGeo, 0, 1.17, 0.18, 0.08, 0, 0),
      bakePart(lmpWing, 0, 1.28, 2.18, 0.08, 0, 0),
    );
    for (const side of [-1, 1]) {
      carbonParts.push(
        bakePart(pylonGeo, side * 0.44, 0.78, 2.08, 0, 0, 0, 1, 1.4),
        bakePart(rawCanard, side * 1.02, 0.34, -2.04, 0.14, -side * 0.18, -side * 0.1),
      );
      paintParts.push(bakePart(endPlateGeo, side * 1.05, 0.08, 0.04));
    }
    const spectreAccentMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: new THREE.Color(0x10b981),
        emissiveIntensity: 2.8,
        roughness: 0.10,
      }),
    );
    bodyGroup.add(
      new THREE.Mesh(track(bakePart(rawFinGlow, 0, 1.375, 1.40, 0.08, 0, 0)), spectreAccentMat),
    );
    sharkFinGeo.dispose();
    snorkelGeo.dispose();
    lmpWing.dispose();
    rawCanard.dispose();
    rawFinGlow.dispose();
  } else if (carId === 'valkyrie_xr') {
    // VALKYRIE X-R: Twin sculpted cryo-turbine roof rails + sweeping boomerang active rear wing
    // + twin outboard rear aero-stabs + glowing crimson-rose trailing LED blade & front dive planes
    const roofRailGeo = createSculptedExtrude(
      [
        [-0.36, 1.04],
        [0.18, 1.19],
        [1.12, 1.10],
        [1.76, 0.86],
        [1.56, 0.80],
        [0.14, 1.07],
      ],
      0.068,
      0.012,
      0.012,
    );
    const boomerangWing = createAirfoilWingGeometry(2.20, 0.36, 0.052, 0.036);
    const activeFlap = createAirfoilWingGeometry(1.56, 0.16, 0.028, 0.022);
    const sweptPylon = createSwanNeckPylonGeometry(0.42, 0.26, 0.036);
    const rawDrsStrut = new THREE.BoxGeometry(0.032, 0.14, 0.10);
    const wingEndBlade = createSculptedExtrude(
      [
        [1.94, 1.12],
        [2.38, 1.16],
        [2.44, 1.38],
        [2.06, 1.34],
      ],
      0.028,
      0.007,
      0.007,
    );
    const rawDivePlane = new THREE.BoxGeometry(0.28, 0.026, 0.38);
    const rawLedStrip = new THREE.BoxGeometry(2.10, 0.020, 0.030);
    const rawRailGlow = new THREE.BoxGeometry(0.032, 0.022, 0.96);

    carbonParts.push(
      bakePart(boomerangWing, 0, 1.26, 2.18, 0.10, 0, 0),
      bakePart(activeFlap, 0, 1.37, 2.27, 0.19, 0, 0),
    );
    for (const side of [-1, 1]) {
      paintParts.push(
        bakePart(roofRailGeo, side * 0.24, 0, 0),
        bakePart(wingEndBlade, side * 1.11, 0, 0),
      );
      carbonParts.push(
        bakePart(sweptPylon, side * 0.34, 0.785, 2.06, 0, 0, 0, 1, 1.15),
        bakePart(rawDrsStrut, side * 0.44, 1.31, 2.24, 0.12, 0, 0),
        bakePart(rawDivePlane, side * 1.04, 0.34, -2.06, 0.15, -side * 0.22, -side * 0.12),
      );
    }

    const valkyrieAccentMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xfb7185,
        emissive: new THREE.Color(0xf43f5e),
        emissiveIntensity: 3.1,
        roughness: 0.08,
      }),
    );
    bodyGroup.add(
      new THREE.Mesh(track(bakePart(rawLedStrip, 0, 1.28, 2.38)), valkyrieAccentMat),
      new THREE.Mesh(track(bakePart(rawRailGlow, -0.24, 1.161, 0.65, 0.096, 0, 0)), valkyrieAccentMat),
      new THREE.Mesh(track(bakePart(rawRailGlow, 0.24, 1.161, 0.65, 0.096, 0, 0)), valkyrieAccentMat),
    );

    roofRailGeo.dispose();
    boomerangWing.dispose();
    activeFlap.dispose();
    sweptPylon.dispose();
    rawDrsStrut.dispose();
    wingEndBlade.dispose();
    rawDivePlane.dispose();
    rawLedStrip.dispose();
    rawRailGlow.dispose();
  } else {
    // APEX GT-R: Cambered swan-neck GT airfoil wing with sculpted endplates
    const gtWing = createAirfoilWingGeometry(2.04, 0.34, 0.050, 0.030);
    carbonParts.push(bakePart(gtWing, 0, 1.18, 2.12, 0.09, 0, 0));
    for (const side of [-1, 1]) {
      carbonParts.push(bakePart(pylonGeo, side * 0.44, 0.795, 2.02, 0, 0, 0, 1, 1.08));
      paintParts.push(bakePart(endPlateGeo, side * 1.03, 0, 0));
    }
    gtWing.dispose();
  }
  pylonGeo.dispose();
  endPlateGeo.dispose();

  raceFascias(carId, nose, tailZ, {
    paint: paintParts, trim: carbonParts, lens: smokedParts, grille: grilleParts,
    rear: tailParts, front: headParts, metal: titaniumParts,
  });

  const exhaustPositions: Array<[number, number]> =
    carId === 'valkyrie_xr'
      ? [
          [-0.14, 0.44],
          [0.14, 0.44],
          [-0.14, 0.29],
          [0.14, 0.29],
        ]
      : carId === 'phantom_hyperion'
        ? [
            [-0.24, 0.34],
            [-0.08, 0.34],
            [0.08, 0.34],
            [0.24, 0.34],
          ]
        : [
            [-0.62, 0.30],
            [-0.45, 0.30],
            [0.45, 0.30],
            [0.62, 0.30],
          ];

  tailpipes(exhaustPositions, tailZ, titaniumParts, darkParts);

  // Commit all merged player static buckets (8 draw calls for the ENTIRE sculpted body!)
  const paintMesh = new THREE.Mesh(track(mergeBucket(paintParts)), paintMat);
  paintMesh.castShadow = true;
  paintMesh.receiveShadow = true;

  const carbonMesh = new THREE.Mesh(track(mergeBucket(carbonParts)), carbonMat);
  carbonMesh.castShadow = true;
  carbonMesh.receiveShadow = true;

  bodyGroup.add(
    paintMesh,
    carbonMesh,
    new THREE.Mesh(track(mergeBucket(grilleParts)), grilleMat),
    new THREE.Mesh(track(mergeBucket(darkParts)), darkRecessMat),
    new THREE.Mesh(track(mergeBucket(smokedParts)), smokedLensMat),
    new THREE.Mesh(track(mergeBucket(tailParts)), tailLightMat),
    new THREE.Mesh(track(mergeBucket(headParts)), headlightMat),
    new THREE.Mesh(track(mergeBucket(titaniumParts)), titaniumMat),
  );

  // 7. Physical Dual-Optic Projector Headlight SpotLight + Rear Dynamic Bounce PointLight + Mie Cones
  const headlightSpot = new THREE.SpotLight(0xdceeff, 150, 76, 0.64, 0.68, 2);
  headlightSpot.position.set(0, 0.56, nose - 0.055);
  headlightSpot.castShadow = false;
  const headlightTarget = new THREE.Object3D();
  headlightTarget.position.set(0, 0.12, -26);
  root.add(headlightSpot, headlightTarget);
  headlightSpot.target = headlightTarget;

  const rearBounceLight = new THREE.PointLight(0xe11d2e, 5.5, 16, 2);
  rearBounceLight.position.set(0, 0.37, tailZ - 0.085);
  rearBounceLight.castShadow = false;
  root.add(rearBounceLight);

  const coneLeft = createHeadlightCone(28, 2.75, 0xd8eeff, 0.12);
  coneLeft.position.set(-0.68, 0.46, nose - 0.064);
  coneLeft.rotation.x = -0.04;
  const coneRight = createHeadlightCone(28, 2.75, 0xd8eeff, 0.12);
  coneRight.position.set(0.68, 0.46, nose - 0.064);
  coneRight.rotation.x = -0.04;
  bodyGroup.add(coneLeft, coneRight);

  const contactShadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    }),
  );
  const contactShadowGeo = track(new THREE.PlaneGeometry(2.85, 5.65));
  contactShadowGeo.rotateX(-Math.PI / 2);
  const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
  contactShadow.position.set(0, 0.015, 0.04);
  root.add(contactShadow);

  const headlightGroundMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xcce8ff,
      transparent: true,
      opacity: 0.23,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const headlightGroundGeo = track(new THREE.PlaneGeometry(9.6, 30));
  headlightGroundGeo.rotateX(-Math.PI / 2);
  const headlightGround = new THREE.Mesh(headlightGroundGeo, headlightGroundMat);
  headlightGround.position.set(0, 0.022, -16.8);
  root.add(headlightGround);

  const tailGroundMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xd81224,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const tailGroundGeo = track(new THREE.PlaneGeometry(2.9, 3.6));
  tailGroundGeo.rotateX(-Math.PI / 2);
  const tailGround = new THREE.Mesh(tailGroundGeo, tailGroundMat);
  tailGround.position.set(0, 0.023, 3.45);
  root.add(tailGround);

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
  const nitrousGroundGeo = track(new THREE.PlaneGeometry(3.2, 4.4));
  nitrousGroundGeo.rotateX(-Math.PI / 2);
  const nitrousGround = new THREE.Mesh(nitrousGroundGeo, nitrousGroundMat);
  nitrousGround.position.set(0, 0.025, 3.7);
  root.add(nitrousGround);

  // 8. Quad Rearward-Shooting Plasma Nitrous Flames
  const flameGeo = track(new THREE.ConeGeometry(0.068, 0.80, 12, 1, true));
  flameGeo.translate(0, 0.40, 0);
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
          vec3 col = mix(uColor, vec3(0.96, 0.99, 1.0), core * 0.78);
          gl_FragColor = vec4(col, tipFade * 0.88);
        }
      `,
    }),
  );

  const nitrousFlames: THREE.Mesh[] = [];
  for (const [ex, ey] of exhaustPositions) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(ex, ey, tailZ + 0.09);
    flame.visible = false;
    bodyGroup.add(flame);
    nitrousFlames.push(flame);
  }

  // 9. Four Sculpted Concave Forged Alloy Wheels + Lathe Contoured Tires + Drilled Rotors + Brembo Calipers
  const wheels: THREE.Object3D[] = [];
  const hubs = new THREE.Group();
  root.add(hubs);
  for (const { x, z: wz, radius: wy, width } of axles) {
    const wg = createSculptedWheelBundle(wy, width, true, spec.wheelStyle);
    track(wg.tireGeo);
    track(wg.rimGeo);
    track(wg.rotorGeo);
    if (wg.caliperGeo) track(wg.caliperGeo);
    for (const side of [-1, 1]) {
      const wx = side * x;
      const spin = new THREE.Group();
      spin.position.set(wx, wy, wz);
      const tire = new THREE.Mesh(wg.tireGeo, tireMat);
      tire.castShadow = true;
      const rim = new THREE.Mesh(wg.rimGeo, alloyMat);
      if (side < 0) rim.rotation.y = Math.PI;
      spin.add(tire, rim, new THREE.Mesh(wg.rotorGeo, brakeDiscMat));
      hubs.add(spin);
      wheels.push(spin);
      if (wg.caliperGeo) {
        const caliper = new THREE.Mesh(wg.caliperGeo, caliperMat);
        caliper.position.set(wx, wy, wz);
        if (wz < 0) caliper.rotation.x = Math.PI;
        hubs.add(caliper);
      }
    }
  }

  // 10. Translucent Fresnel Kinetic Aegis Shield Shell (Titan Vulcan perk)
  const shieldGeo = track(new THREE.SphereGeometry(1, 24, 16));
  shieldGeo.scale(1.24, 0.74, 2.68);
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

  // 11. Custom Underglow Kit (zero extra PointLights — additive tarmac glow plane + under-sill & rear neon strips)
  const underglowGroup = new THREE.Group();
  const underglowGroundMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.76,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const underglowGroundGeo = track(new THREE.PlaneGeometry(4.0, 6.5));
  underglowGroundGeo.rotateX(-Math.PI / 2);
  const underglowGroundMesh = new THREE.Mesh(underglowGroundGeo, underglowGroundMat);
  underglowGroundMesh.position.set(0, 0.032, 0.04);
  // Ground wash stays level while the strips move with the sprung body.
  hubs.add(underglowGroundMesh);
  underglowGroundMesh.visible = false;

  const underglowStripMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: new THREE.Color(0x22d3ee),
      emissiveIntensity: 3.8,
      roughness: 0.12,
    }),
  );
  const sillStripGeo = track(new THREE.BoxGeometry(0.045, 0.025, 1.64));
  const lipStripGeo = track(new THREE.BoxGeometry(1.58, 0.03, 0.055));
  const leftSill = new THREE.Mesh(sillStripGeo, underglowStripMat);
  leftSill.position.set(-(sideX + 0.064), 0.145, 0.02);
  const rightSill = new THREE.Mesh(sillStripGeo, underglowStripMat);
  rightSill.position.set(sideX + 0.064, 0.145, 0.02);
  const frontLip = new THREE.Mesh(lipStripGeo, underglowStripMat);
  frontLip.position.set(0, 0.125, nose - 0.066);
  const rearDiffuserStrip = new THREE.Mesh(lipStripGeo, underglowStripMat);
  rearDiffuserStrip.position.set(0, 0.149, tailZ + 0.034);
  underglowGroup.add(leftSill, rightSill, frontLip, rearDiffuserStrip);
  underglowGroup.visible = false;
  bodyGroup.add(underglowGroup);

  // Capture baseline paint/rim/caliper material properties so visual tuning mutates in-place cleanly
  const basePaintRoughness = paintMat.roughness;
  const basePaintMetalness = paintMat.metalness;
  const basePaintClearcoat = paintMat.clearcoat;
  const basePaintClearcoatRough = paintMat.clearcoatRoughness;
  const basePaintEnvIntensity = paintMat.envMapIntensity;
  const basePaintColor = paintMat.color.clone();
  const baseAlloyColor = alloyMat.color.clone();
  const baseAlloyMetalness = alloyMat.metalness;
  const baseAlloyRoughness = alloyMat.roughness;
  const baseCaliperColor = caliperMat.color.clone();
  const baseCaliperEmissive = caliperMat.emissive.clone();

  let currentPaintEnvBase = basePaintEnvIntensity;
  let activeUnderglowHex = 0;

  const setEnvIntensityScale = (scale: number): void => {
    paintMat.envMapIntensity = currentPaintEnvBase * scale;
    glassMat.envMapIntensity = 2.6 * scale;
    alloyMat.envMapIntensity = 1.65 * scale;
  };

  const applyVisualTuning = (tuning: CarTuningProfile): void => {
    // 1. Underglow kit
    const glowPreset = UNDERGLOW_PRESETS.find((p) => p.id === tuning.underglow);
    if (!glowPreset || glowPreset.id === 'none' || glowPreset.threeHex === 0) {
      underglowGroup.visible = false;
      activeUnderglowHex = 0;
    } else {
      underglowGroup.visible = true;
      activeUnderglowHex = glowPreset.threeHex;
      underglowGroundMat.color.setHex(glowPreset.threeHex);
      underglowStripMat.color.setHex(glowPreset.threeHex);
      underglowStripMat.emissive.setHex(glowPreset.threeHex);
    }

    underglowGroundMesh.visible = underglowGroup.visible;

    // 2. Body finish (factory gloss vs forged carbon wrap vs satin stealth matte)
    if (tuning.finish === 'stealth_matte') {
      paintMat.map = null;
      paintMat.normalMap = null;
      paintMat.roughnessMap = null;
      paintMat.color.copy(basePaintColor).multiplyScalar(0.76);
      paintMat.roughness = 0.50;
      paintMat.metalness = 0.42;
      paintMat.clearcoat = 0.14;
      paintMat.clearcoatRoughness = 0.44;
      currentPaintEnvBase = 1.25;
      paintMat.envMapIntensity = currentPaintEnvBase;
      paintMat.needsUpdate = true;
    } else if (tuning.finish === 'carbon_hood') {
      paintMat.map = textures.carbonMap;
      paintMat.normalMap = null;
      paintMat.roughnessMap = textures.carbonRoughness;
      paintMat.color.copy(basePaintColor).lerp(new THREE.Color(0x94a3b8), 0.28);
      paintMat.roughness = 0.36;
      paintMat.metalness = 0.40;
      paintMat.clearcoat = 0.82;
      paintMat.clearcoatRoughness = 0.14;
      currentPaintEnvBase = 1.65;
      paintMat.envMapIntensity = currentPaintEnvBase;
      paintMat.needsUpdate = true;
    } else {
      paintMat.map = null;
      paintMat.normalMap = null;
      paintMat.roughnessMap = null;
      paintMat.color.copy(basePaintColor);
      paintMat.roughness = basePaintRoughness;
      paintMat.metalness = basePaintMetalness;
      paintMat.clearcoat = basePaintClearcoat;
      paintMat.clearcoatRoughness = basePaintClearcoatRough;
      currentPaintEnvBase = basePaintEnvIntensity;
      paintMat.envMapIntensity = currentPaintEnvBase;
      paintMat.needsUpdate = true;
    }

    // 3. Rim finish
    const rimPreset = RIM_FINISH_PRESETS.find((r) => r.id === tuning.rimFinish);
    if (!rimPreset || rimPreset.threeHex === null) {
      alloyMat.color.copy(baseAlloyColor);
      alloyMat.metalness = baseAlloyMetalness;
      alloyMat.roughness = baseAlloyRoughness;
    } else {
      alloyMat.color.setHex(rimPreset.threeHex);
      alloyMat.metalness = rimPreset.metalness ?? 0.94;
      alloyMat.roughness = rimPreset.roughness ?? 0.16;
    }

    // 4. Brake caliper finish
    const calPreset = CALIPER_PRESETS.find((c) => c.id === tuning.caliperColor);
    if (!calPreset || calPreset.threeHex === null) {
      caliperMat.color.copy(baseCaliperColor);
      caliperMat.emissive.copy(baseCaliperEmissive);
    } else {
      caliperMat.color.setHex(calPreset.threeHex);
      caliperMat.emissive.setHex(calPreset.emissiveHex ?? calPreset.threeHex);
    }
  };

  if (initialTuning) {
    applyVisualTuning(initialTuning);
  }

  return {
    group: root,
    bodyGroup,
    hubs,
    wheels,
    brakeDiscMat,
    tailLightMat,
    nitrousFlames,
    headlightCones: [coneLeft, coneRight],
    headlightSpot,
    headlightTarget,
    rearBounceLight,
    headlightGroundMat,
    tailGroundMat,
    nitrousGroundMat,
    underglowGroup,
    underglowGroundMat,
    underglowStripMat,
    shieldShell,
    shieldShellMat,
    getUnderglowHex: () => activeUnderglowHex,
    setEnvIntensityScale,
    applyVisualTuning,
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
  wheelGeos: SculptedWheelBundle;
}

/**
 * Pooled, geometry-merged TrafficVehicleFactory:
 * - Sculpted double-curved lofted automotive bodies for Sedan, Sports Coupe, SUV, Semi-Truck Cab,
 *   plus detailed Sportbike + Crouched Rider silhouette!
 * - Corrugated aluminum semi-trailer texture & normal map with DOT reflective safety tape
 * - Lathe contoured tires + concave multi-spoke rims across all traffic
 * - Pre-warmed archetype object pool (ZERO runtime allocations mid-race!)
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
  private oncomingConeGeo: THREE.BufferGeometry;
  private oncomingConeMat: THREE.ShaderMaterial;
  private oncomingGlareGeo: THREE.BufferGeometry;
  private oncomingGlareMat: THREE.MeshBasicMaterial;

  private archetypes: Record<TrafficVehicleType, ArchetypeGeometries>;
  private freePools: Record<TrafficVehicleType, TrafficVehicleRig[]> = {
    sedan: [],
    suv: [],
    van: [],
    sports: [],
    truck: [],
    motorcycle: [],
    supercar: [],
  };
  private allRigs: TrafficVehicleRig[] = [];

  constructor(textures: MaterialTextureLibrary) {
    // Rich PMREM-driven glossy automotive metallic finishes (fast Standard shader)
    this.paintMaterials = TRAFFIC_PALETTE.map(
      (hex) =>
        new THREE.MeshStandardMaterial({
          color: hex,
          metalness: 0.78,
          roughness: 0.19,
          envMapIntensity: 2.15,
        }),
    );

    this.glassMat = new THREE.MeshStandardMaterial({
      color: 0x050a14,
      metalness: 0.25,
      roughness: 0.05,
      envMapIntensity: 2.3,
    });

    this.smokedLensMat = new THREE.MeshStandardMaterial({
      color: 0x120507,
      metalness: 0.22,
      roughness: 0.28,
      envMapIntensity: 1.2,
    });

    this.trimMat = new THREE.MeshStandardMaterial({
      color: 0x11151d,
      roughness: 0.76,
      metalness: 0.28,
    });

    this.tireMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.tireTreadMap,
      roughness: 0.88,
      metalness: 0.04,
    });

    this.alloyMat = new THREE.MeshStandardMaterial({
      color: 0xc2cddb,
      metalness: 0.92,
      roughness: 0.20,
      envMapIntensity: 1.85,
    });

    this.headLightMat = new THREE.MeshStandardMaterial({
      color: 0xf6faff,
      emissive: new THREE.Color(0xfff1d8),
      emissiveIntensity: 2.4,
      roughness: 0.10,
    });

    this.tailLightMat = new THREE.MeshStandardMaterial({
      color: 0xff1626,
      emissive: new THREE.Color(0xff1022),
      emissiveIntensity: 2.5,
      roughness: 0.12,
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
      emissiveIntensity: 4.8,
      roughness: 0.16,
    });

    this.truckBoxMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.trailerMap,
      normalMap: textures.trailerNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.48,
      metalness: 0.42,
      envMapIntensity: 1.35,
    });

    this.stripeMat = new THREE.MeshStandardMaterial({
      color: 0xe64b22,
      emissive: new THREE.Color(0x9c2008),
      emissiveIntensity: 0.95,
      roughness: 0.30,
    });

    this.shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.80,
      depthWrite: false,
    });

    this.roadReflectMat = new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xc81020,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.headlightBeamMat = new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xffe8c8,
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Shared high-visibility xenon oncoming headlight beams + glare flares (zero per-car material allocations)
    this.oncomingConeGeo = new THREE.ConeGeometry(1.75, 16.5, 14, 1, true);
    this.oncomingConeGeo.translate(0, -8.25, 0);
    this.oncomingConeGeo.rotateX(Math.PI / 2);
    this.oncomingConeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xfff4d6) },
        uOpacity: { value: 0.18 },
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
          float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewPos))), 2.2);
          float along = smoothstep(0.0, 0.55, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
          gl_FragColor = vec4(uColor, edge * along * uOpacity);
        }
      `,
    });

    this.oncomingGlareGeo = new THREE.PlaneGeometry(1.45, 0.82);
    this.oncomingGlareMat = new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xfff8e6,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.archetypes = {
      sedan: this.buildSedanArchetype(),
      suv: this.buildSuvArchetype(),
      van: this.buildVanArchetype(),
      sports: this.buildSportsArchetype(),
      truck: this.buildTruckArchetype(),
      motorcycle: this.buildMotorcycleArchetype(),
      supercar: this.buildSupercarArchetype(),
    };

    this.prewarmPool('sedan', 8);
    this.prewarmPool('suv', 7);
    this.prewarmPool('van', 6);
    this.prewarmPool('sports', 7);
    this.prewarmPool('truck', 5);
    this.prewarmPool('motorcycle', 6);
    this.prewarmPool('supercar', 5);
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
    rig.oncomingBeams.visible = false;
    this.freePools[rig.type].push(rig);
  }

  private instantiateRig(type: TrafficVehicleType): TrafficVehicleRig {
    const a = this.archetypes[type];
    const group = new THREE.Group();

    const paintMesh = new THREE.Mesh(a.paintGeo, this.paintMaterials[0]);
    paintMesh.castShadow = true;
    paintMesh.receiveShadow = true;
    group.add(paintMesh);

    const glassMesh = new THREE.Mesh(a.glassGeo, this.glassMat);
    glassMesh.castShadow = true;
    group.add(glassMesh);

    group.add(new THREE.Mesh(a.trimGeo, this.trimMat));
    if (a.smokedGeo) group.add(new THREE.Mesh(a.smokedGeo, this.smokedLensMat));
    if (a.alloyGeo) group.add(new THREE.Mesh(a.alloyGeo, this.alloyMat));
    if (a.cargoGeo) {
      const cargoMesh = new THREE.Mesh(a.cargoGeo, this.truckBoxMat);
      cargoMesh.castShadow = true;
      cargoMesh.receiveShadow = true;
      group.add(cargoMesh);
    }
    if (a.stripeGeo) group.add(new THREE.Mesh(a.stripeGeo, this.stripeMat));
    group.add(new THREE.Mesh(a.tailGeo, this.tailLightMat));
    group.add(new THREE.Mesh(a.headGeo, this.headLightMat));

    const leftBlinkerMesh = new THREE.Mesh(a.leftBlinkerGeo, this.blinkerOffMat);
    const rightBlinkerMesh = new THREE.Mesh(a.rightBlinkerGeo, this.blinkerOffMat);
    group.add(leftBlinkerMesh, rightBlinkerMesh);

    group.add(new THREE.Mesh(a.shadowGeo, this.shadowMat));
    group.add(new THREE.Mesh(a.tailReflectGeo, this.roadReflectMat));
    group.add(new THREE.Mesh(a.headCastGeo, this.headlightBeamMat));

    // Oncoming xenon headlight cones + glare flares (hidden for same-way traffic, visible when direction === -1)
    const oncomingBeams = new THREE.Group();
    if (!a.headGeo.boundingBox) a.headGeo.computeBoundingBox();
    const bounds = a.headGeo.boundingBox!;
    const beamFrontZ = bounds.min.z - 0.015;
    const beamY = (bounds.min.y + bounds.max.y) / 2;
    const x = bounds.max.x - 0.18;
    const beamXs = type === 'motorcycle' ? [0] : [-x, x];
    for (const bx of beamXs) {
      const cone = new THREE.Mesh(this.oncomingConeGeo, this.oncomingConeMat);
      cone.position.set(bx, beamY, beamFrontZ);
      cone.rotation.x = -0.05;
      oncomingBeams.add(cone);

      const glare = new THREE.Mesh(this.oncomingGlareGeo, this.oncomingGlareMat);
      glare.position.set(bx, beamY, beamFrontZ - 0.14);
      oncomingBeams.add(glare);
    }
    oncomingBeams.visible = false;
    group.add(oncomingBeams);

    const wheels: THREE.Object3D[] = [];
    for (let i = 0; i < a.wheelPositions.length; i++) {
      const [wx, wy, wz] = a.wheelPositions[i];
      const w = new THREE.Group();
      w.add(
        new THREE.Mesh(a.wheelGeos.tireGeo, this.tireMat),
        new THREE.Mesh(a.wheelGeos.rimGeo, this.alloyMat),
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
      oncomingBeams,
      type,
    };
  }

  private buildGroundGeos(w: number, l: number, rearZ: number, frontZ: number) {
    const shadowGeo = new THREE.PlaneGeometry(w, l);
    shadowGeo.rotateX(-Math.PI / 2);
    shadowGeo.translate(0, 0.015, 0);

    const tailReflectGeo = new THREE.PlaneGeometry(w * 0.88, 2.4);
    tailReflectGeo.rotateX(-Math.PI / 2);
    tailReflectGeo.translate(0, 0.02, rearZ + 1.1);

    const headCastGeo = new THREE.PlaneGeometry(w * 1.15, 5.2);
    headCastGeo.rotateX(-Math.PI / 2);
    headCastGeo.translate(0, 0.02, frontZ - 2.7);

    return { shadowGeo, tailReflectGeo, headCastGeo };
  }

  /**
   * Sculpted Superbike + Crouched Armored Rider with Full-Face Helmet & Tinted Visor
   */
  private buildMotorcycleArchetype(): ArchetypeGeometries {
    // Sculpted aerodynamic fairing & tail cowl
    const fairingGeo = loftSymmetricCarBody(
      [
        { z: -0.96, yBot: 0.635, yBelt: 0.66, yTop: 0.78, wBot: 0.12, wBelt: 0.19, wTop: 0.12 },
        { z: -0.52, yBot: 0.59, yBelt: 0.68, yTop: 0.88, wBot: 0.20, wBelt: 0.25, wTop: 0.16, crownLift: 0.03 },
        { z: -0.05, yBot: 0.26, yBelt: 0.64, yTop: 0.86, wBot: 0.18, wBelt: 0.22, wTop: 0.15, crownLift: 0.02 },
        { z: 0.46, yBot: 0.56, yBelt: 0.72, yTop: 0.78, wBot: 0.14, wBelt: 0.18, wTop: 0.12 },
        { z: 0.98, yBot: 0.68, yBelt: 0.82, yTop: 0.88, wBot: 0.08, wBelt: 0.12, wTop: 0.07 },
      ],
      48,
    );
    const fenderRaw = new THREE.CylinderGeometry(0.35, 0.35, 0.14, 12, 1, true, 0, Math.PI * 0.7);
    fenderRaw.rotateZ(Math.PI / 2);
    const paintGeo = mergeBucket([
      bakePart(fairingGeo),
      bakePart(fenderRaw, 0, 0.34, -0.78, -0.3, 0, 0),
    ]);
    fairingGeo.dispose();
    fenderRaw.dispose();

    // Tinted bubble windscreen + rider glossy helmet visor
    const screenRaw = new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI, 0, Math.PI * 0.5);
    const visorRaw = new THREE.SphereGeometry(0.145, 12, 8);
    const glassGeo = mergeBucket([
      bakePart(screenRaw, 0, 0.82, -0.58, -0.45, Math.PI, 0, 0.9, 1.0, 1.45),
      bakePart(visorRaw, 0, 1.32, -0.20, 0, 0, 0, 0.92, 0.78, 1.05),
    ]);
    screenRaw.dispose();
    visorRaw.dispose();

    // Matte armored rider jacket, legs, helmet shell, seat, engine block, swingarm & handlebars
    const torsoRaw = new THREE.CapsuleGeometry(0.18, 0.36, 6, 10);
    const helmetRaw = new THREE.SphereGeometry(0.142, 12, 10);
    const limbRaw = new THREE.CapsuleGeometry(0.068, 0.36, 4, 8);
    const seatRaw = new THREE.BoxGeometry(0.26, 0.08, 0.44);
    const barRaw = new THREE.CylinderGeometry(0.018, 0.018, 0.68, 8);
    barRaw.rotateZ(Math.PI / 2);
    const engineRaw = new THREE.BoxGeometry(0.30, 0.30, 0.44);
    const swingRaw = new THREE.BoxGeometry(0.22, 0.07, 0.56);

    const trimGeo = mergeBucket([
      bakePart(torsoRaw, 0, 1.06, 0.062, -0.83, 0, 0, 1.05, 1.0, 0.88),
      bakePart(helmetRaw, 0, 1.33, -0.16, 0.15, 0, 0, 0.96, 1.0, 1.12),
      bakePart(limbRaw, -0.21, 1.02, -0.22, 0.96, 0.25, 0),
      bakePart(limbRaw, 0.21, 1.02, -0.22, 0.96, -0.25, 0),
      bakePart(limbRaw, -0.19, 0.68, 0.13, 0.64, 0, 0.15),
      bakePart(limbRaw, 0.19, 0.68, 0.13, 0.64, 0, -0.15),
      bakePart(seatRaw, 0, 0.78, 0.30),
      bakePart(barRaw, 0, 0.92, -0.46),
      bakePart(engineRaw, 0, 0.38, -0.04),
      ...[-1, 1].flatMap(side => [
        bakePart(swingRaw, side * 0.104, 0.34, 0.52, 0, 0, 0, 0.21),
        bakePart(limbRaw, side * 0.21, 0.42, 0.15, -0.95, 0, 0, 0.84, 0.78, 0.84),
        bar([0, 0.78, 0.92], [side * 0.22, 0.78, 0.92], 0.026),
      ]),
    ]);
    torsoRaw.dispose();
    helmetRaw.dispose();
    limbRaw.dispose();
    seatRaw.dispose();
    barRaw.dispose();
    engineRaw.dispose();
    swingRaw.dispose();

    // Telescopic metallic front forks + angled stainless exhaust silencer
    const forkRaw = new THREE.CylinderGeometry(0.024, 0.024, 0.68, 8);
    const exhaustRaw = new THREE.CylinderGeometry(0.042, 0.056, 0.58, 10);
    exhaustRaw.rotateX(Math.PI / 2);
    const alloyGeo = mergeBucket([
      ...[-1, 1].flatMap(side => [
        bar([side * 0.14, 0.38, 0.31], [side * 0.18, 0.76, 0.68], 0.038),
        bar([side * 0.19, 0.39, 0.25], [side * 0.19, 0.77, -0.38], 0.043),
        bar([side * 0.17, 0.75, 0.42], [side * 0.16, 0.76, 0.88], 0.03),
      ]),
      bakePart(forkRaw, -0.11, 0.60, -0.62, 0.36, 0, 0),
      bakePart(forkRaw, 0.11, 0.60, -0.62, 0.36, 0, 0),
      bakePart(exhaustRaw, 0.19, 0.48, 0.56, -0.32, 0.08, 0),
    ]);
    forkRaw.dispose();
    exhaustRaw.dispose();

    const wheelPositions: Array<[number, number, number]> = [
      [0, 0.32, -0.78],
      [0, 0.32, 0.78],
    ];

    const tailGeo = new THREE.BoxGeometry(0.18, 0.055, 0.04);
    tailGeo.translate(0, 0.80, 0.98);

    const headGeo = new THREE.BoxGeometry(0.24, 0.09, 0.05);
    headGeo.translate(0, 0.68, -0.96);

    const leftBlinkerGeo = new THREE.BoxGeometry(0.08, 0.04, 0.04);
    leftBlinkerGeo.translate(-0.22, 0.78, 0.92);

    const rightBlinkerGeo = new THREE.BoxGeometry(0.08, 0.04, 0.04);
    rightBlinkerGeo.translate(0.22, 0.78, 0.92);

    return {
      paintGeo,
      glassGeo,
      trimGeo,
      smokedGeo: null,
      alloyGeo,
      tailGeo,
      headGeo,
      cargoGeo: null,
      stripeGeo: null,
      leftBlinkerGeo,
      rightBlinkerGeo,
      ...this.buildGroundGeos(1.15, 2.6, 0.96, -0.96),
      wheelPositions,
      wheelGeos: createSculptedWheelBundle(0.32, 0.14, false, 'standard'),
    };
  }

  /**
   * Sculpted Executive Sport-Sedan (BMW M5 / Audi RS6 proportions)
   */
  private buildSedanArchetype(): ArchetypeGeometries {
    const axles: Axle[] = [
      { x: 0.855, z: -1.42, radius: 0.34, width: 0.24 },
      { x: 0.855, z: 1.38, radius: 0.34, width: 0.24 },
    ];
    const wheelPositions = wheelCenters(axles);
    const shell = buildShell(
      [
        { z: -2.32, yBot: 0.24, yBelt: 0.54, yTop: 0.56, wBot: 0.74, wBelt: 0.82, wTop: 0.60 },
        { z: -2.02, yBot: 0.22, yBelt: 0.74, yTop: 0.76, wBot: 0.88, wBelt: 0.94, wTop: 0.74, crownLift: 0.02 },
        { z: -1.16, yBot: 0.22, yBelt: 0.84, yTop: 0.86, wBot: 0.90, wBelt: 0.95, wTop: 0.78, sideSculpt: 0.04 },
        { z: 0.20, yBot: 0.22, yBelt: 0.88, yTop: 0.89, wBot: 0.90, wBelt: 0.95, wTop: 0.78, sideSculpt: 0.05 },
        { z: 1.38, yBot: 0.23, yBelt: 0.92, yTop: 0.93, wBot: 0.91, wBelt: 0.96, wTop: 0.78 },
        { z: 2.22, yBot: 0.26, yBelt: 0.86, yTop: 0.88, wBot: 0.86, wBelt: 0.91, wTop: 0.74 },
        { z: 2.34, yBot: 0.30, yBelt: 0.78, yTop: 0.80, wBot: 0.80, wBelt: 0.84, wTop: 0.68 },
      ],
      axles,
    );

    const cabin = buildCabin(
      [
        { z: -1.10, yBot: 0.84, yBelt: 0.89, yTop: 0.90, wBot: 0.74, wBelt: 0.72, wTop: 0.60 },
        { z: -0.52, yBot: 0.86, yBelt: 1.24, yTop: 1.35, wBot: 0.78, wBelt: 0.68, wTop: 0.56 },
        { z: 0.64, yBot: 0.88, yBelt: 1.25, yTop: 1.36, wBot: 0.78, wBelt: 0.66, wTop: 0.54 },
        { z: 1.38, yBot: 0.88, yBelt: 0.95, yTop: 0.97, wBot: 0.72, wBelt: 0.66, wTop: 0.54 },
      ],
    );
    const glassGeo = cabin.glass;
    const mirrorRaw = createAeroMirrorGeometry();

    const paintGeo = mergeBucket([
      shell.paint, cabin.paint,
      bakePart(mirrorRaw, -0.96, 0.96, -0.58),
      bakePart(mirrorRaw, 0.96, 0.96, -0.58),
    ]);
    mirrorRaw.dispose();

    const grilleRaw = new THREE.BoxGeometry(1.14, 0.24, 0.10);
    const valenceRaw = new THREE.BoxGeometry(1.68, 0.18, 0.14);
    const trimParts = [
      bakePart(grilleRaw, 0, 0.46, -2.33),
      bakePart(valenceRaw, 0, 0.30, 2.31),
    ];
    grilleRaw.dispose();
    valenceRaw.dispose();
    for (const side of [-1, 1]) {
      const x = side * 0.96;
      trimParts.push(bar([x * 0.79, 0.82, -0.58], [x, 0.94, -0.58], 0.045));
      trimParts.push(bar([x * 0.965, 0.82, 0.21], [x * 0.965, 0.82, 0.37], 0.032));
    }
    trimParts.push(shell.trim);
    const trimGeo = mergeBucket(trimParts);

    const tipRaw = new THREE.CylinderGeometry(0.048, 0.048, 0.18, 10);
    tipRaw.rotateX(Math.PI / 2);
    const plateRaw = new THREE.BoxGeometry(0.46, 0.11, 0.02);
    const alloyGeo = mergeBucket([
      bakePart(tipRaw, -0.56, 0.28, 2.36),
      bakePart(tipRaw, 0.56, 0.28, 2.36),
      bakePart(plateRaw, 0, 0.56, 2.35),
    ]);
    tipRaw.dispose();
    plateRaw.dispose();

    const smokedGeo = new THREE.BoxGeometry(1.66, 0.14, 0.08);
    smokedGeo.translate(0, 0.74, 2.31);

    const tailGeo = mergeBucket([-1, 1].flatMap(side => [
      bar([side * 0.31, 0.74, 2.37], [side * 0.81, 0.78, 2.37], 0.036),
      bar([side * 0.31, 0.74, 2.37], [side * 0.44, 0.68, 2.37], 0.035),
    ]));

    const hlRaw = new THREE.BoxGeometry(0.36, 0.065, 0.08);
    const headGeo = mergeBucket([
      bakePart(hlRaw, -0.62, 0.58, -2.30, 0, 0.18, 0),
      bakePart(hlRaw, 0.62, 0.58, -2.30, 0, -0.18, 0),
    ]);
    hlRaw.dispose();

    const leftBlinkerGeo = new THREE.BoxGeometry(0.18, 0.04, 0.05);
    leftBlinkerGeo.translate(-0.74, 0.69, 2.36);
    const rightBlinkerGeo = new THREE.BoxGeometry(0.18, 0.04, 0.05);
    rightBlinkerGeo.translate(0.74, 0.69, 2.36);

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
      wheelGeos: createSculptedWheelBundle(axles[0].radius, axles[0].width, false, 'standard'),
    };
  }

  /**
   * Sculpted Fastback Sports Coupe (Porsche 911 / Aston Vantage silhouette)
   */
  private buildSportsArchetype(): ArchetypeGeometries {
    const axles: Axle[] = [
      { x: 0.89, z: -1.32, radius: 0.35, width: 0.26 },
      { x: 0.89, z: 1.32, radius: 0.35, width: 0.26 },
    ];
    const wheelPositions = wheelCenters(axles);
    const shell = buildShell(
      [
        { z: -2.26, yBot: 0.18, yBelt: 0.42, yTop: 0.44, wBot: 0.72, wBelt: 0.80, wTop: 0.56 },
        { z: -1.86, yBot: 0.18, yBelt: 0.64, yTop: 0.62, wBot: 0.90, wBelt: 0.97, wTop: 0.72 },
        { z: -0.96, yBot: 0.18, yBelt: 0.74, yTop: 0.74, wBot: 0.91, wBelt: 0.96, wTop: 0.76, sideSculpt: 0.08 },
        { z: 0.30, yBot: 0.18, yBelt: 0.80, yTop: 0.82, wBot: 0.92, wBelt: 0.98, wTop: 0.76, sideSculpt: 0.10 },
        { z: 1.38, yBot: 0.20, yBelt: 0.88, yTop: 0.88, wBot: 0.96, wBelt: 1.03, wTop: 0.78 },
        { z: 2.22, yBot: 0.26, yBelt: 0.78, yTop: 0.80, wBot: 0.88, wBelt: 0.94, wTop: 0.72 },
        { z: 2.30, yBot: 0.32, yBelt: 0.72, yTop: 0.74, wBot: 0.80, wBelt: 0.86, wTop: 0.66 },
      ],
      axles,
    );
    const cabin = buildCabin(
      [
        { z: -0.96, yBot: 0.72, yBelt: 0.77, yTop: 0.78, wBot: 0.66, wBelt: 0.64, wTop: 0.50 },
        { z: -0.28, yBot: 0.76, yBelt: 1.06, yTop: 1.18, wBot: 0.72, wBelt: 0.62, wTop: 0.46, crownLift: 0.03 },
        { z: 0.56, yBot: 0.78, yBelt: 1.07, yTop: 1.17, wBot: 0.70, wBelt: 0.58, wTop: 0.42, crownLift: 0.02 },
        { z: 1.56, yBot: 0.82, yBelt: 0.88, yTop: 0.90, wBot: 0.62, wBelt: 0.54, wTop: 0.40 },
      ],
    );
    const glassGeo = cabin.glass;
    const mirrorRaw = createAeroMirrorGeometry();
    const paintGeo = mergeBucket([
      shell.paint, cabin.paint,
      bakePart(mirrorRaw, -0.98, 0.84, -0.52),
      bakePart(mirrorRaw, 0.98, 0.84, -0.52),
    ]);
    mirrorRaw.dispose();

    const splitterRaw = new THREE.BoxGeometry(1.86, 0.045, 0.36);
    const grilleRaw = new THREE.BoxGeometry(1.24, 0.18, 0.10);
    const diffuserRaw = new THREE.BoxGeometry(1.78, 0.22, 0.20);
    const spoilerRaw = createAirfoilWingGeometry(1.82, 0.24, 0.04, 0.02);
    const trimParts = [
      bakePart(splitterRaw, 0, 0.18, -2.22),
      bakePart(grilleRaw, 0, 0.34, -2.28),
      bakePart(diffuserRaw, 0, 0.26, 2.26),
      bakePart(spoilerRaw, 0, 0.94, 2.12, 0.08, 0, 0),
    ];
    splitterRaw.dispose();
    grilleRaw.dispose();
    diffuserRaw.dispose();
    spoilerRaw.dispose();
    for (const side of [-1, 1]) {
      const x = side * 0.98;
      trimParts.push(bar([x * 0.79, 0.74, -0.52], [x, 0.86, -0.52], 0.045));
      trimParts.push(bar([x * 0.965, 0.74, 0.21], [x * 0.965, 0.74, 0.37], 0.032));
    }
    for (const side of [-1, 1]) {
      trimParts.push(bar([side * 0.53, 0.74, 2.04], [side * 0.53, 0.94, 2.12], 0.052));
    }
    trimParts.push(shell.trim);
    const trimGeo = mergeBucket(trimParts);

    const tipRaw = new THREE.CylinderGeometry(0.055, 0.055, 0.18, 10);
    tipRaw.rotateX(Math.PI / 2);
    const plateRaw = new THREE.BoxGeometry(0.44, 0.10, 0.02);
    const alloyGeo = mergeBucket([
      bakePart(tipRaw, -0.48, 0.27, 2.32),
      bakePart(tipRaw, 0.48, 0.27, 2.32),
      bakePart(plateRaw, 0, 0.48, 2.31),
    ]);
    tipRaw.dispose();
    plateRaw.dispose();

    const smokedGeo = new THREE.BoxGeometry(1.74, 0.15, 0.08);
    smokedGeo.translate(0, 0.65, 2.27);

    const bladeRaw = new THREE.BoxGeometry(0.56, 0.032, 0.045);
    const tailGeo = mergeBucket([
      bakePart(bladeRaw, -0.54, 0.66, 2.32),
      bakePart(bladeRaw, 0.54, 0.66, 2.32),
    ]);
    bladeRaw.dispose();

    const hlRaw = new THREE.BoxGeometry(0.36, 0.052, 0.08);
    const headGeo = mergeBucket([
      bakePart(hlRaw, -0.64, 0.48, -2.24, 0, 0.22, 0),
      bakePart(hlRaw, 0.64, 0.48, -2.24, 0, -0.22, 0),
    ]);
    hlRaw.dispose();

    const leftBlinkerGeo = new THREE.BoxGeometry(0.16, 0.038, 0.05);
    leftBlinkerGeo.translate(-0.78, 0.60, 2.32);
    const rightBlinkerGeo = new THREE.BoxGeometry(0.16, 0.038, 0.05);
    rightBlinkerGeo.translate(0.78, 0.60, 2.32);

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
      ...this.buildGroundGeos(2.5, 5.0, 2.28, -2.28),
      wheelPositions,
      wheelGeos: createSculptedWheelBundle(axles[0].radius, axles[0].width, false, 'y_spoke'),
    };
  }

  /**
   * Sculpted Luxury Performance SUV (Range Rover Sport / Cayenne silhouette)
   */
  private buildSuvArchetype(): ArchetypeGeometries {
    const axles: Axle[] = [
      { x: 0.935, z: -1.48, radius: 0.41, width: 0.28 },
      { x: 0.935, z: 1.48, radius: 0.41, width: 0.28 },
    ];
    const wheelPositions = wheelCenters(axles);
    const shell = buildShell(
      [
        { z: -2.44, yBot: 0.30, yBelt: 0.78, yTop: 0.84, wBot: 0.84, wBelt: 0.92, wTop: 0.72 },
        { z: -2.06, yBot: 0.30, yBelt: 1.00, yTop: 1.04, wBot: 0.96, wBelt: 1.04, wTop: 0.86, crownLift: 0.03 },
        { z: -1.08, yBot: 0.30, yBelt: 1.08, yTop: 1.12, wBot: 0.98, wBelt: 1.05, wTop: 0.88, sideSculpt: 0.04 },
        { z: 0.45, yBot: 0.30, yBelt: 1.12, yTop: 1.14, wBot: 0.98, wBelt: 1.05, wTop: 0.88, sideSculpt: 0.04 },
        { z: 1.88, yBot: 0.32, yBelt: 1.14, yTop: 1.16, wBot: 0.97, wBelt: 1.04, wTop: 0.86 },
        { z: 2.42, yBot: 0.36, yBelt: 1.04, yTop: 1.08, wBot: 0.90, wBelt: 0.96, wTop: 0.80 },
      ],
      axles,
    );
    const cabin = buildCabin(
      [
        { z: -1.06, yBot: 1.08, yBelt: 1.14, yTop: 1.16, wBot: 0.84, wBelt: 0.82, wTop: 0.70 },
        { z: -0.56, yBot: 1.10, yBelt: 1.54, yTop: 1.65, wBot: 0.86, wBelt: 0.78, wTop: 0.68 },
        { z: 1.58, yBot: 1.12, yBelt: 1.52, yTop: 1.63, wBot: 0.85, wBelt: 0.76, wTop: 0.66 },
        { z: 2.18, yBot: 1.12, yBelt: 1.18, yTop: 1.20, wBot: 0.80, wBelt: 0.74, wTop: 0.62 },
      ],
    );
    const glassGeo = cabin.glass;
    const mirrorRaw = createAeroMirrorGeometry();
    const spoilerRaw = new THREE.BoxGeometry(1.66, 0.06, 0.28);

    const paintGeo = mergeBucket([
      shell.paint, cabin.paint,
      bakePart(spoilerRaw, 0, 1.68, 1.82),
      bakePart(mirrorRaw, -1.08, 1.18, -0.66),
      bakePart(mirrorRaw, 1.08, 1.18, -0.66),
    ]);
    mirrorRaw.dispose();
    spoilerRaw.dispose();

    const claddingRaw = new THREE.BoxGeometry(2.04, 0.22, 2.02);
    const grilleRaw = new THREE.BoxGeometry(1.24, 0.42, 0.12);
    const trimParts = [
      bakePart(claddingRaw, 0, 0.36, 0),
      bakePart(grilleRaw, 0, 0.72, -2.44),
    ];
    claddingRaw.dispose();
    grilleRaw.dispose();
    for (const side of [-1, 1]) {
      const x = side * 1.08;
      trimParts.push(bar([x * 0.79, 1.064, -0.66], [x, 1.184, -0.66], 0.045));
      trimParts.push(bar([x * 0.965, 1.064, 0.21], [x * 0.965, 1.064, 0.37], 0.032));
    }
    for (const side of [-1, 1]) {
      trimParts.push(bar([side * 0.68, 1.59, 1.45], [side * 0.68, 1.68, 1.84], 0.065));
      for (const z of [-0.46, 1.43]) trimParts.push(bar([side * 0.72, 1.52, z], [side * 0.72, 1.74, z], 0.055));
    }
    trimParts.push(shell.trim);
    const trimGeo = mergeBucket(trimParts);

    const railRaw = new THREE.BoxGeometry(0.055, 0.055, 2.10);
    const plateRaw = new THREE.BoxGeometry(0.46, 0.11, 0.02);
    const tipRaw = new THREE.CylinderGeometry(0.055, 0.055, 0.18, 10);
    tipRaw.rotateX(Math.PI / 2);
    const alloyGeo = mergeBucket([
      bakePart(railRaw, -0.72, 1.74, 0.50),
      bakePart(railRaw, 0.72, 1.74, 0.50),
      bakePart(plateRaw, 0, 0.72, 2.43),
      bakePart(tipRaw, -0.64, 0.36, 2.44),
      bakePart(tipRaw, 0.64, 0.36, 2.44),
    ]);
    railRaw.dispose();
    plateRaw.dispose();
    tipRaw.dispose();

    const smokedGeo = new THREE.BoxGeometry(1.82, 0.20, 0.08);
    smokedGeo.translate(0, 0.98, 2.38);

    const barRaw = new THREE.BoxGeometry(1.74, 0.036, 0.045);
    const vertRaw = new THREE.BoxGeometry(0.042, 0.19, 0.045);
    const tailGeo = mergeBucket([
      bakePart(barRaw, 0, 0.99, 2.43),
      bakePart(vertRaw, -0.85, 0.98, 2.43),
      bakePart(vertRaw, 0.85, 0.98, 2.43),
    ]);
    barRaw.dispose();
    vertRaw.dispose();

    const hlRaw = new THREE.BoxGeometry(0.40, 0.085, 0.08);
    const headGeo = mergeBucket([
      bakePart(hlRaw, -0.68, 0.84, -2.43, 0, 0.14, 0),
      bakePart(hlRaw, 0.68, 0.84, -2.43, 0, -0.14, 0),
    ]);
    hlRaw.dispose();

    const leftBlinkerGeo = new THREE.BoxGeometry(0.20, 0.048, 0.05);
    leftBlinkerGeo.translate(-0.82, 0.86, 2.43);
    const rightBlinkerGeo = new THREE.BoxGeometry(0.20, 0.048, 0.05);
    rightBlinkerGeo.translate(0.82, 0.86, 2.43);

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
      wheelGeos: createSculptedWheelBundle(axles[0].radius, axles[0].width, false, 'deep_six'),
    };
  }

  /**
   * Photorealistic Articulated Highway Semi-Truck:
   * - Aerodynamic lofted cab with roof wind-deflector fairing & side mirrors
   * - Twin chrome vertical exhaust stacks, fuel tanks & front bumper grille
   * - Corrugated riveted aluminum box trailer with rear steel frame, mudflaps, underrun guard & clearance lights
   */
  private buildTruckArchetype(): ArchetypeGeometries {
    const axles: Axle[] = [
      { x: 1.04, z: -3.15, radius: 0.48, width: 0.34 },
      { x: 1.04, z: 1.35, radius: 0.48, width: 0.34 },
      { x: 1.04, z: 2.75, radius: 0.48, width: 0.34 },
    ];
    const wheelPositions = wheelCenters(axles);
    const shell = buildShell(
      [
        { z: -4.34, yBot: 0.42, yBelt: 1.24, yTop: 1.38, wBot: 0.96, wBelt: 1.04, wTop: 0.88 },
        { z: -4.06, yBot: 0.42, yBelt: 1.88, yTop: 2.26, wBot: 1.04, wBelt: 1.12, wTop: 0.98 },
        { z: -3.45, yBot: 0.42, yBelt: 2.48, yTop: 2.86, wBot: 1.06, wBelt: 1.14, wTop: 1.02 },
        { z: -2.20, yBot: 0.42, yBelt: 2.74, yTop: 3.04, wBot: 1.06, wBelt: 1.14, wTop: 1.04 },
      ],
      axles.slice(0, 1),
    );
    const mirrorRaw = new THREE.BoxGeometry(0.14, 0.42, 0.08);
    const paintGeo = mergeBucket([
      shell.paint,
      bakePart(mirrorRaw, -1.26, 1.82, -3.76),
      bakePart(mirrorRaw, 1.26, 1.82, -3.76),
    ]);
    mirrorRaw.dispose();

    const glassGeo = mergeBucket([
      bar([-0.99, 1.82, -4.19], [0.99, 1.82, -4.19], 0.22, 0.74),
      ...[-1, 1].map(side => bar([side * 1.195, 1.97, -3.92], [side * 1.195, 1.97, -2.68], 0.091, 0.58)),
    ]);

    const grilleRaw = new THREE.BoxGeometry(1.52, 0.68, 0.12);
    const chassisRaw = new THREE.BoxGeometry(1.65, 0.40, 8.35);
    const underrunRaw = new THREE.BoxGeometry(0.10, 0.16, 2.6);
    const mudflapRaw = new THREE.BoxGeometry(0.42, 0.56, 0.04);
    const rearBumperRaw = new THREE.BoxGeometry(2.38, 0.18, 0.14);
    const trimParts = [
      bakePart(grilleRaw, 0, 0.94, -4.34),
      bakePart(chassisRaw, 0, 0.54, 0),
      bakePart(underrunRaw, -1.16, 0.56, -0.63),
      bakePart(underrunRaw, 1.16, 0.56, -0.63),
      bakePart(mudflapRaw, -1.04, 0.38, 3.45),
      bakePart(mudflapRaw, 1.04, 0.38, 3.45),
      bakePart(rearBumperRaw, 0, 0.48, 4.30),
    ];
    grilleRaw.dispose();
    chassisRaw.dispose();
    underrunRaw.dispose();
    mudflapRaw.dispose();
    rearBumperRaw.dispose();
    trimParts.push(shell.trim);
    for (const side of [-1, 1]) {
      const x = side * 1.12;
      trimParts.push(
        bar([x, 1.74, -3.76], [side * 1.27, 1.78, -3.76], 0.07),
        bar([x, 0.87, -1.96], [x, 0.87, 4.3], 0.19, 0.24),
        bar([side * 0.81, 0.64, 4.24], [side * 0.81, 1.03, 4.24], 0.36),
      );
      for (const height of [1.32, 2.01, 2.73]) {
        trimParts.push(bar([side * 0.9, height, 4.31], [side * 1.21, height, 4.31], 0.082));
      }
    }
    for (let i=0; i<5; i++) trimParts.push(bar([-0.76, 0.68 + i * 0.13, -4.41], [0.76, 0.68 + i * 0.13, -4.41], 0.052));
    const trimGeo = mergeBucket(trimParts);

    // Corrugated aluminum cargo box trailer
    const cargoGeo = new THREE.BoxGeometry(2.44, 2.15, 6.26);
    cargoGeo.translate(0, 2.075, 1.16);

    // Chrome vertical exhaust stacks behind cab, fuel tanks, rear door frame bars & locking rods
    const stackRaw = new THREE.CylinderGeometry(0.068, 0.068, 2.45, 10);
    const tankRaw = new THREE.CylinderGeometry(0.24, 0.24, 1.15, 10);
    tankRaw.rotateX(Math.PI / 2);
    const railRaw = new THREE.BoxGeometry(0.08, 2.68, 0.08);
    const lockRodRaw = new THREE.CylinderGeometry(0.024, 0.024, 2.34, 6);
    const alloyGeo = mergeBucket([
      bakePart(stackRaw, -1.14, 1.95, -2.08),
      bakePart(stackRaw, 1.14, 1.95, -2.08),
      bakePart(tankRaw, -1.06, 0.56, -1.87),
      bakePart(tankRaw, 1.06, 0.56, -1.87),
      bakePart(railRaw, -1.21, 1.82, 4.28),
      bakePart(railRaw, 1.21, 1.82, 4.28),
      bakePart(lockRodRaw, -0.24, 1.96, 4.31),
      bakePart(lockRodRaw, 0.24, 1.96, 4.31),
    ]);
    stackRaw.dispose();
    tankRaw.dispose();
    railRaw.dispose();
    lockRodRaw.dispose();

    const stripeGeo = new THREE.BoxGeometry(2.38, 0.11, 0.08);
    stripeGeo.translate(0, 0.84, 4.31);

    const tailRaw = new THREE.BoxGeometry(0.42, 0.14, 0.06);
    const markerRaw = new THREE.BoxGeometry(0.18, 0.09, 0.06);
    const tailGeo = mergeBucket([
      bakePart(tailRaw, -0.82, 0.68, 4.32),
      bakePart(tailRaw, 0.82, 0.68, 4.32),
      bakePart(markerRaw, -1.06, 3.06, 4.31),
      bakePart(markerRaw, 0, 3.06, 4.31),
      bakePart(markerRaw, 1.06, 3.06, 4.31),
    ]);
    tailRaw.dispose();
    markerRaw.dispose();

    const hlRaw = new THREE.BoxGeometry(0.36, 0.16, 0.08);
    const headGeo = mergeBucket([
      bakePart(hlRaw, -0.82, 0.78, -4.36),
      bakePart(hlRaw, 0.82, 0.78, -4.36),
    ]);
    hlRaw.dispose();

    const leftBlinkerGeo = new THREE.BoxGeometry(0.24, 0.10, 0.06);
    leftBlinkerGeo.translate(-1.02, 0.54, 4.33);
    const rightBlinkerGeo = new THREE.BoxGeometry(0.24, 0.10, 0.06);
    rightBlinkerGeo.translate(1.02, 0.54, 4.33);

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
      ...this.buildGroundGeos(3.05, 9.2, 4.34, -4.34),
      wheelPositions,
      wheelGeos: createSculptedWheelBundle(axles[0].radius, axles[0].width, false, 'deep_six'),
    };
  }

  /**
   * Sculpted Nocturnal Express Cargo Van (Mercedes Sprinter / High-Roof Commercial silhouette)
   */
  private buildVanArchetype(): ArchetypeGeometries {
    const axles: Axle[] = [
      { x: 0.945, z: -1.68, radius: 0.38, width: 0.25 },
      { x: 0.945, z: 1.72, radius: 0.38, width: 0.25 },
    ];
    const wheelPositions = wheelCenters(axles);
    const shell = buildShell(
      [
        { z: -2.74, yBot: 0.30, yBelt: 0.86, yTop: 0.96, wBot: 0.86, wBelt: 0.94, wTop: 0.78 },
        { z: -2.30, yBot: 0.30, yBelt: 1.12, yTop: 1.24, wBot: 0.98, wBelt: 1.04, wTop: 0.90 },
        { z: -1.52, yBot: 0.30, yBelt: 1.62, yTop: 2.22, wBot: 1.00, wBelt: 1.06, wTop: 0.92, crownLift: 0.04 },
        { z: 0.65, yBot: 0.30, yBelt: 1.66, yTop: 2.24, wBot: 1.00, wBelt: 1.06, wTop: 0.92, crownLift: 0.04 },
        { z: 2.58, yBot: 0.32, yBelt: 1.62, yTop: 2.18, wBot: 0.98, wBelt: 1.04, wTop: 0.90 },
        { z: 2.74, yBot: 0.36, yBelt: 1.48, yTop: 2.04, wBot: 0.92, wBelt: 0.98, wTop: 0.86 },
      ],
      axles,
    );
    const mirrorRaw = new THREE.BoxGeometry(0.12, 0.28, 0.07);
    const paintGeo = mergeBucket([
      shell.paint,
      bakePart(mirrorRaw, -1.12, 1.38, -1.78),
      bakePart(mirrorRaw, 1.12, 1.38, -1.78),
    ]);
    mirrorRaw.dispose();

    const frontGlassRaw = new THREE.BoxGeometry(1.74, 0.72, 0.10);
    const sideGlassRaw = new THREE.BoxGeometry(0.085, 0.48, 0.9);
    const glassGeo = mergeBucket([
      ...[-1, 1].map(side => panel([[side * 0.065, 1.12], [side * 0.77, 1.12], [side * 0.74, 1.89], [side * 0.065, 1.89]], 2.747, 0.036, 0.018)),
      bakePart(frontGlassRaw, 0, 1.64, -2.04, 0.64, 0, 0),
      bakePart(sideGlassRaw, -1.055, 1.56, -1.25),
      bakePart(sideGlassRaw, 1.055, 1.56, -1.25),
    ]);
    frontGlassRaw.dispose();
    sideGlassRaw.dispose();

    const bumperFrontRaw = new THREE.BoxGeometry(1.98, 0.28, 0.22);
    const bumperRearRaw = new THREE.BoxGeometry(2.02, 0.24, 0.18);
    const grilleRaw = new THREE.BoxGeometry(1.22, 0.34, 0.10);
    const rubStripRaw = new THREE.BoxGeometry(0.06, 0.16, 2.52);
    const doorSeamRaw = new THREE.BoxGeometry(0.03, 1.54, 0.04);
    const trimParts = [
      bakePart(bumperFrontRaw, 0, 0.42, -2.72),
      bakePart(bumperRearRaw, 0, 0.42, 2.72),
      bakePart(grilleRaw, 0, 0.78, -2.74),
      bakePart(rubStripRaw, -1.04, 0.62, 0.08),
      bakePart(rubStripRaw, 1.04, 0.62, 0.08),
      bakePart(doorSeamRaw, 0, 1.28, 2.75),
    ];
    bumperFrontRaw.dispose();
    bumperRearRaw.dispose();
    grilleRaw.dispose();
    rubStripRaw.dispose();
    doorSeamRaw.dispose();
    trimParts.push(shell.trim);
    for (const side of [-1, 1]) {
      const x = side * 1.06;
      trimParts.push(
        bar([x * 0.86, 1.35, -1.78], [side * 1.12, 1.36, -1.78], 0.07),
        bar([x, 1.46, -0.68], [x, 1.46, 2.31], 0.042),
        bar([x, 0.75, -0.68], [x, 1.53, -0.68], 0.024),
        bar([x, 1.19, -0.48], [x, 1.19, -0.26], 0.045),
      );
      for (const z of [-0.95, 0.45, 1.85]) trimParts.push(bar([side * 0.72, 2.13, z], [side * 0.72, 2.3, z], 0.07));
    }
    const trimGeo = mergeBucket(trimParts);

    const rackRailRaw = new THREE.BoxGeometry(0.05, 0.05, 3.65);
    const crossBarRaw = new THREE.BoxGeometry(1.48, 0.04, 0.06);
    const plateRaw = new THREE.BoxGeometry(0.46, 0.11, 0.02);
    const alloyGeo = mergeBucket([
      bakePart(rackRailRaw, -0.72, 2.30, 0.45),
      bakePart(rackRailRaw, 0.72, 2.30, 0.45),
      bakePart(crossBarRaw, 0, 2.31, -0.95),
      bakePart(crossBarRaw, 0, 2.31, 0.45),
      bakePart(crossBarRaw, 0, 2.31, 1.85),
      bakePart(plateRaw, -0.34, 0.76, 2.76),
    ]);
    rackRailRaw.dispose();
    crossBarRaw.dispose();
    plateRaw.dispose();

    const tailPillarRaw = new THREE.BoxGeometry(0.11, 0.64, 0.06);
    const highStopRaw = new THREE.BoxGeometry(0.34, 0.05, 0.05);
    const tailGeo = mergeBucket([
      bakePart(tailPillarRaw, -0.92, 1.18, 2.75),
      bakePart(tailPillarRaw, 0.92, 1.18, 2.75),
      bakePart(highStopRaw, 0, 2.12, 2.72),
    ]);
    tailPillarRaw.dispose();
    highStopRaw.dispose();

    const hlRaw = new THREE.BoxGeometry(0.36, 0.14, 0.08);
    const headGeo = mergeBucket([
      bakePart(hlRaw, -0.72, 0.88, -2.72, 0, 0.14, 0),
      bakePart(hlRaw, 0.72, 0.88, -2.72, 0, -0.14, 0),
    ]);
    hlRaw.dispose();

    const leftBlinkerGeo = new THREE.BoxGeometry(0.14, 0.12, 0.06);
    leftBlinkerGeo.translate(-0.92, 0.76, 2.76);
    const rightBlinkerGeo = new THREE.BoxGeometry(0.14, 0.12, 0.06);
    rightBlinkerGeo.translate(0.92, 0.76, 2.76);

    const stripeGeo = new THREE.BoxGeometry(1.88, 0.07, 0.05);
    stripeGeo.translate(0, 0.56, 2.76);

    return {
      paintGeo,
      glassGeo,
      trimGeo,
      smokedGeo: null,
      alloyGeo,
      tailGeo,
      headGeo,
      cargoGeo: null,
      stripeGeo,
      leftBlinkerGeo,
      rightBlinkerGeo,
      ...this.buildGroundGeos(2.65, 6.0, 2.74, -2.74),
      wheelPositions,
      wheelGeos: createSculptedWheelBundle(axles[0].radius, axles[0].width, false, 'standard'),
    };
  }

  /**
   * Sculpted Ultra-Low Widebody Midnight Exotic Supercar (Mid-Engine Wedge Interceptor)
   */
  private buildSupercarArchetype(): ArchetypeGeometries {
    const axles: Axle[] = [
      { x: 0.93, z: -1.36, radius: 0.35, width: 0.28 },
      { x: 0.93, z: 1.34, radius: 0.35, width: 0.28 },
    ];
    const wheelPositions = wheelCenters(axles);
    const shell = buildShell(
      [
        { z: -2.38, yBot: 0.14, yBelt: 0.34, yTop: 0.36, wBot: 0.78, wBelt: 0.88, wTop: 0.62 },
        { z: -1.88, yBot: 0.14, yBelt: 0.58, yTop: 0.56, wBot: 0.98, wBelt: 1.06, wTop: 0.76, crownLift: 0.03 },
        { z: -0.96, yBot: 0.14, yBelt: 0.66, yTop: 0.68, wBot: 0.96, wBelt: 1.02, wTop: 0.78, sideSculpt: 0.11 },
        { z: 0.24, yBot: 0.14, yBelt: 0.74, yTop: 0.76, wBot: 0.98, wBelt: 1.06, wTop: 0.78, sideSculpt: 0.13 },
        { z: 1.38, yBot: 0.16, yBelt: 0.82, yTop: 0.82, wBot: 1.04, wBelt: 1.12, wTop: 0.82 },
        { z: 2.26, yBot: 0.24, yBelt: 0.74, yTop: 0.76, wBot: 0.94, wBelt: 1.02, wTop: 0.74 },
        { z: 2.38, yBot: 0.30, yBelt: 0.66, yTop: 0.68, wBot: 0.86, wBelt: 0.94, wTop: 0.68 },
      ],
      axles,
    );
    const cabin = buildCabin(
      [
        { z: -1.04, yBot: 0.66, yBelt: 0.72, yTop: 0.74, wBot: 0.66, wBelt: 0.62, wTop: 0.48 },
        { z: -0.26, yBot: 0.70, yBelt: 0.98, yTop: 1.09, wBot: 0.72, wBelt: 0.60, wTop: 0.44, crownLift: 0.03 },
        { z: 0.56, yBot: 0.72, yBelt: 0.98, yTop: 1.07, wBot: 0.68, wBelt: 0.54, wTop: 0.38, crownLift: 0.02 },
        { z: 1.72, yBot: 0.76, yBelt: 0.82, yTop: 0.84, wBot: 0.58, wBelt: 0.48, wTop: 0.34 },
      ],
    );
    const glassGeo = cabin.glass;
    const mirrorRaw = createAeroMirrorGeometry();
    const paintGeo = mergeBucket([
      shell.paint, cabin.paint,
      bakePart(mirrorRaw, -1.04, 0.78, -0.58),
      bakePart(mirrorRaw, 1.04, 0.78, -0.58),
    ]);
    mirrorRaw.dispose();

    const splitterRaw = new THREE.BoxGeometry(2.02, 0.04, 0.42);
    const skirtRaw = new THREE.BoxGeometry(0.10, 0.08, 1.88);
    const diffuserRaw = new THREE.BoxGeometry(1.92, 0.24, 0.24);
    const wingRaw = createAirfoilWingGeometry(2.04, 0.30, 0.045, 0.024);
    const strutRaw = new THREE.BoxGeometry(0.04, 0.28, 0.24);
    const louverRaw = new THREE.BoxGeometry(0.74, 0.024, 0.14);
    const trimParts = [
      bakePart(splitterRaw, 0, 0.14, -2.32),
      bakePart(skirtRaw, -1.01, 0.16, -0.02),
      bakePart(skirtRaw, 1.01, 0.16, -0.02),
      bakePart(diffuserRaw, 0, 0.24, 2.32),
      bakePart(wingRaw, 0, 0.99, 2.18, 0.09, 0, 0),
      bakePart(strutRaw, -0.52, 0.84, 2.16),
      bakePart(strutRaw, 0.52, 0.84, 2.16),
      bakePart(louverRaw, 0, 0.85, 1.08, -0.14, 0, 0),
      bakePart(louverRaw, 0, 0.83, 1.34, -0.14, 0, 0),
      bakePart(louverRaw, 0, 0.81, 1.60, -0.14, 0, 0),
    ];
    splitterRaw.dispose();
    skirtRaw.dispose();
    diffuserRaw.dispose();
    wingRaw.dispose();
    strutRaw.dispose();
    louverRaw.dispose();
    for (const side of [-1, 1]) {
      const x = side * 1.04;
      trimParts.push(bar([x * 0.79, 0.68, -0.58], [x, 0.8, -0.58], 0.045));
      trimParts.push(bar([x * 0.965, 0.68, 0.21], [x * 0.965, 0.68, 0.37], 0.032));
    }
    trimParts.push(shell.trim);
    const trimGeo = mergeBucket(trimParts);

    const tipRaw = new THREE.CylinderGeometry(0.052, 0.052, 0.20, 10);
    tipRaw.rotateX(Math.PI / 2);
    const plateRaw = new THREE.BoxGeometry(0.44, 0.10, 0.02);
    const alloyGeo = mergeBucket([
      bakePart(tipRaw, -0.22, 0.34, 2.40),
      bakePart(tipRaw, -0.08, 0.34, 2.40),
      bakePart(tipRaw, 0.08, 0.34, 2.40),
      bakePart(tipRaw, 0.22, 0.34, 2.40),
      bakePart(plateRaw, 0, 0.46, 2.39),
    ]);
    tipRaw.dispose();
    plateRaw.dispose();

    const smokedGeo = new THREE.BoxGeometry(1.90, 0.16, 0.08);
    smokedGeo.translate(0, 0.62, 2.35);

    const bladeOuter = new THREE.BoxGeometry(0.48, 0.032, 0.045);
    const bladeInner = new THREE.BoxGeometry(0.28, 0.026, 0.045);
    const tailGeo = mergeBucket([
      bakePart(bladeOuter, -0.66, 0.64, 2.40),
      bakePart(bladeOuter, 0.66, 0.64, 2.40),
      bakePart(bladeInner, -0.66, 0.57, 2.40),
      bakePart(bladeInner, 0.66, 0.57, 2.40),
    ]);
    bladeOuter.dispose();
    bladeInner.dispose();

    const hlRaw = new THREE.BoxGeometry(0.38, 0.044, 0.08);
    const headGeo = mergeBucket([
      bakePart(hlRaw, -0.70, 0.42, -2.34, 0, 0.26, 0),
      bakePart(hlRaw, 0.70, 0.42, -2.34, 0, -0.26, 0),
    ]);
    hlRaw.dispose();

    const leftBlinkerGeo = new THREE.BoxGeometry(0.18, 0.036, 0.05);
    leftBlinkerGeo.translate(-0.88, 0.58, 2.40);
    const rightBlinkerGeo = new THREE.BoxGeometry(0.18, 0.036, 0.05);
    rightBlinkerGeo.translate(0.88, 0.58, 2.40);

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
      ...this.buildGroundGeos(2.70, 5.25, 2.38, -2.38),
      wheelPositions,
      wheelGeos: createSculptedWheelBundle(axles[0].radius, axles[0].width, false, 'y_spoke'),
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
    this.oncomingConeGeo.dispose();
    this.oncomingConeMat.dispose();
    this.oncomingGlareGeo.dispose();
    this.oncomingGlareMat.dispose();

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
      a.wheelGeos.rimGeo.dispose();
      a.wheelGeos.rotorGeo.dispose();
      a.wheelGeos.caliperGeo?.dispose();
    }
  }
}

export interface RivalVehicleRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  exhaustFlames: THREE.Mesh[];
  tailLightMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  underglowMat: THREE.MeshBasicMaterial;
  tailGroundMat: THREE.MeshBasicMaterial;
  flameMat: THREE.ShaderMaterial;
  setAccentHex: (hex: string) => void;
  dispose: () => void;
}

export function buildRivalSupercar(textures: MaterialTextureLibrary): RivalVehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Satin midnight obsidian base coat with deep clearcoat reflection
  const paintMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0b0f18,
      metalness: 0.92,
      roughness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 2.3,
    }),
  );

  // Forged carbon aero package
  const carbonMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x161c26,
      map: textures.carbonMap,
      roughness: 0.24,
      metalness: 0.45,
      clearcoat: 0.72,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.5,
    }),
  );

  // Dynamic rival signature accent (livery stripes, aero blades, calipers, roof fin)
  const accentMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0xa855f7,
      emissiveIntensity: 1.85,
      roughness: 0.22,
      metalness: 0.4,
    }),
  );

  // Blazing signature OLED rear lightbar
  const tailLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff2846,
      emissive: 0xff1638,
      emissiveIntensity: 4.4,
      roughness: 0.12,
    }),
  );

  const headLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf4faff,
      emissive: 0xbce6ff,
      emissiveIntensity: 4.8,
      roughness: 0.08,
    }),
  );

  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x04070e,
      metalness: 0.18,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.5,
    }),
  );

  const titaniumMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x9fb0c8,
      metalness: 0.92,
      roughness: 0.24,
    }),
  );

  // Widebody wedge hypercar hull (distinct low aggressive silhouette)
  const hullStations: BodyStation[] = [
    { z: -2.52, yBot: 0.20, yBelt: 0.34, yTop: 0.36, wBot: 0.58, wBelt: 0.66, wTop: 0.44, crownLift: 0.02, sideSculpt: 0.04 },
    { z: -2.26, yBot: 0.17, yBelt: 0.46, yTop: 0.50, wBot: 0.90, wBelt: 0.98, wTop: 0.74, crownLift: 0.03, sideSculpt: 0.06 },
    { z: -1.62, yBot: 0.16, yBelt: 0.60, yTop: 0.66, wBot: 1.00, wBelt: 1.08, wTop: 0.80, crownLift: 0.03, sideSculpt: 0.08 },
    { z: -0.92, yBot: 0.16, yBelt: 0.66, yTop: 0.76, wBot: 0.96, wBelt: 1.04, wTop: 0.76, crownLift: 0.02, sideSculpt: 0.10 },
    { z: -0.20, yBot: 0.16, yBelt: 0.70, yTop: 0.76, wBot: 0.98, wBelt: 1.06, wTop: 0.54, crownLift: 0.04, sideSculpt: 0.10 },
    { z: 0.62, yBot: 0.16, yBelt: 0.76, yTop: 0.78, wBot: 1.04, wBelt: 1.12, wTop: 0.52, crownLift: 0.03, sideSculpt: 0.08 },
    { z: 1.48, yBot: 0.18, yBelt: 0.80, yTop: 0.88, wBot: 1.06, wBelt: 1.14, wTop: 0.74, crownLift: 0.02, sideSculpt: 0.06 },
    { z: 2.26, yBot: 0.23, yBelt: 0.76, yTop: 0.82, wBot: 0.98, wBelt: 1.06, wTop: 0.84, crownLift: 0.01, sideSculpt: 0.04 },
    { z: 2.48, yBot: 0.28, yBelt: 0.68, yTop: 0.74, wBot: 0.88, wBelt: 0.94, wTop: 0.78, crownLift: 0.0, sideSculpt: 0.02 },
  ];
  const axles: Axle[] = [
    { x: 0.98, z: -1.52, radius: 0.36, width: 0.30 },
    { x: 1.02, z: 1.46, radius: 0.36, width: 0.30 },
  ];
  const shell = buildShell(hullStations, axles, true);

  // Tinted fighter-jet canopy greenhouse
  const canopyStations: BodyStation[] = [
    { z: -1.04, yBot: 0.68, yBelt: 0.74, yTop: 0.78, wBot: 0.66, wBelt: 0.68, wTop: 0.56, crownLift: 0.02 },
    { z: -0.32, yBot: 0.70, yBelt: 0.96, yTop: 1.11, wBot: 0.70, wBelt: 0.72, wTop: 0.48, crownLift: 0.03 },
    { z: 0.58, yBot: 0.74, yBelt: 0.98, yTop: 1.09, wBot: 0.68, wBelt: 0.70, wTop: 0.44, crownLift: 0.02 },
    { z: 1.38, yBot: 0.76, yBelt: 0.86, yTop: 0.89, wBot: 0.60, wBelt: 0.62, wTop: 0.38, crownLift: 0.01 },
  ];
  const cabin = buildCabin(canopyStations, true);
  const paintParts = [shell.paint, cabin.paint];
  bodyGroup.add(new THREE.Mesh(track(cabin.glass), glassMat));
  const carbonParts: THREE.BufferGeometry[] = [shell.trim];
  for (const side of [-1, 1]) {
    const x = side * 1.065;
    carbonParts.push(bar([x, 0.17, -1.08], [x, 0.17, 1.02], 0.14, 0.095));
    paintParts.push(bar([x, 0.22, -0.81], [x, 0.77, 0.96], 0.06));
  }

  // Swan-neck GT rear wing
  const wingSpan = 2.18;
  const rawWing = createAirfoilWingGeometry(wingSpan, 0.34, 0.055);
  carbonParts.push(bakePart(rawWing, 0, 1.18, 2.28, 0.12, 0, 0));
  rawWing.dispose();

  const rawEndplate = new THREE.BoxGeometry(0.032, 0.28, 0.44);
  carbonParts.push(
    bakePart(rawEndplate, -wingSpan * 0.5, 1.16, 2.30),
    bakePart(rawEndplate, wingSpan * 0.5, 1.16, 2.30),
  );
  rawEndplate.dispose();

  const rawPylon = createSwanNeckPylonGeometry(0.42, 0.22, 0.036);
  carbonParts.push(
    bakePart(rawPylon, -0.44, 0.80, 2.14),
    bakePart(rawPylon, 0.44, 0.80, 2.14),
  );
  rawPylon.dispose();

  // Aero mirrors
  const rawMirror = createAeroMirrorGeometry();
  carbonParts.push(
    bakePart(rawMirror, -0.84, 0.78, -0.48, 0, 0.16, 0),
    bakePart(rawMirror, 0.84, 0.78, -0.48, 0, -0.16, 0),
  );
  rawMirror.dispose();

  // Rival custom glowing accent trim (side strakes, wing endplate trim, roof shark-fin, front canards, rear diffuser lip)
  const accentParts: THREE.BufferGeometry[] = [];
  const rawRoofFin = new THREE.BoxGeometry(0.035, 0.11, 0.84);
  accentParts.push(bakePart(rawRoofFin, 0, 1.12, 0.34));
  rawRoofFin.dispose();

  const rawSideBlade = new THREE.BoxGeometry(0.035, 0.045, 2.02);
  accentParts.push(
    bakePart(rawSideBlade, -1.12, 0.21, 0.04),
    bakePart(rawSideBlade, 1.12, 0.21, 0.04),
  );
  rawSideBlade.dispose();

  const rawWingTrim = new THREE.BoxGeometry(0.04, 0.05, 0.44);
  accentParts.push(
    bakePart(rawWingTrim, -wingSpan * 0.5 - 0.01, 1.26, 2.30),
    bakePart(rawWingTrim, wingSpan * 0.5 + 0.01, 1.26, 2.30),
  );
  rawWingTrim.dispose();

  const tailParts: THREE.BufferGeometry[] = [];
  const headParts: THREE.BufferGeometry[] = [];
  const exhaustParts: THREE.BufferGeometry[] = [];
  raceFascias('rival', hullStations[0].z, hullStations.at(-1)!.z, {
    paint: paintParts, trim: carbonParts, lens: carbonParts, grille: carbonParts,
    rear: tailParts, front: headParts, metal: accentParts,
  });
  const pipeXs = [-0.56, -0.395, 0.395, 0.56];
  tailpipes(pipeXs.map(x => [x, 0.32]), 2.48, exhaustParts, carbonParts);

  const paintMesh = new THREE.Mesh(track(mergeBucket(paintParts)), paintMat);
  paintMesh.castShadow = true;
  paintMesh.receiveShadow = true;

  const carbonMesh = new THREE.Mesh(track(mergeBucket(carbonParts)), carbonMat);
  carbonMesh.castShadow = true;

  bodyGroup.add(
    paintMesh,
    carbonMesh,
    new THREE.Mesh(track(mergeBucket(accentParts)), accentMat),
    new THREE.Mesh(track(mergeBucket(tailParts)), tailLightMat),
    new THREE.Mesh(track(mergeBucket(headParts)), headLightMat),
    new THREE.Mesh(track(mergeBucket(exhaustParts)), titaniumMat),
  );

  // Forged Y-spoke wheels
  const wheelBundle = createSculptedWheelBundle(0.36, 0.30, true, 'y_spoke');
  track(wheelBundle.tireGeo);
  track(wheelBundle.rimGeo);
  track(wheelBundle.rotorGeo);
  if (wheelBundle.caliperGeo) track(wheelBundle.caliperGeo);

  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x161922,
      map: textures.tireTreadMap,
      roughness: 0.72,
      metalness: 0.08,
    }),
  );
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e2430,
      metalness: 0.94,
      roughness: 0.16,
    }),
  );
  const rotorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x808998,
      map: textures.brakeRotorMap,
      emissive: 0xff4218,
      emissiveIntensity: 1.2,
      metalness: 0.85,
      roughness: 0.32,
    }),
  );

  const wheels: THREE.Object3D[] = [];
  const wheelCoords = wheelCenters(axles);
  for (const [wx, wy, wz] of wheelCoords) {
    const side = wx < 0 ? -1 : 1;
    const wGroup = new THREE.Group();
    wGroup.position.set(wx, wy, wz);
    const tire = new THREE.Mesh(wheelBundle.tireGeo, tireMat);
    const rim = new THREE.Mesh(wheelBundle.rimGeo, rimMat);
    const rotor = new THREE.Mesh(wheelBundle.rotorGeo, rotorMat);
    if (wx < 0) {
      rim.rotation.y = Math.PI;
    }
    wGroup.add(tire, rim, rotor);
    root.add(wGroup);
    wheels.push(wGroup);

    // Mount rival brake caliper stationary on hub so it never spins with the wheel
    if (wheelBundle.caliperGeo) {
      const caliper = new THREE.Mesh(wheelBundle.caliperGeo, accentMat);
      caliper.position.set(wx - side * 0.02, wy, wz);
      if (wz < 0) caliper.rotation.x = Math.PI;
      root.add(caliper);
    }
  }

  // Contact shadow + dramatic rival tarmac underglow + crimson rear taillight wash
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    }),
  );
  const shadowGeo = track(new THREE.PlaneGeometry(2.95, 5.8));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.set(0, 0.015, 0.04);
  root.add(shadowMesh);

  const underglowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xa855f7,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const underglowGeo = track(new THREE.PlaneGeometry(3.8, 6.4));
  underglowGeo.rotateX(-Math.PI / 2);
  const underglowMesh = new THREE.Mesh(underglowGeo, underglowMat);
  underglowMesh.position.set(0, 0.022, 0.05);
  root.add(underglowMesh);

  const tailGroundMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.softGlowMap,
      color: 0xff1c44,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const tailGroundGeo = track(new THREE.PlaneGeometry(3.2, 4.4));
  tailGroundGeo.rotateX(-Math.PI / 2);
  const tailGroundMesh = new THREE.Mesh(tailGroundGeo, tailGroundMat);
  tailGroundMesh.position.set(0, 0.024, 3.85);
  root.add(tailGroundMesh);

  // Twin-turbo rearward exhaust plasma flames
  const flameGeo = track(new THREE.ConeGeometry(0.068, 0.92, 10, 1, true));
  flameGeo.translate(0, 0.46, 0);
  flameGeo.rotateX(Math.PI / 2);

  const flameMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xa855f7) },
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
          float fade = pow(1.0 - vUv.y, 1.7);
          float core = smoothstep(0.65, 0.0, vUv.y);
          vec3 col = mix(uColor, vec3(1.0, 0.97, 0.92), core * 0.72);
          gl_FragColor = vec4(col, fade * 0.92);
        }
      `,
    }),
  );

  const exhaustFlames: THREE.Mesh[] = [];
  for (const px of pipeXs) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(px, 0.32, 2.57);
    bodyGroup.add(flame);
    exhaustFlames.push(flame);
  }

  const setAccentHex = (hex: string): void => {
    const parsed = new THREE.Color(hex || '#a855f7');
    accentMat.color.copy(parsed);
    accentMat.emissive.copy(parsed);
    underglowMat.color.copy(parsed);
    flameMat.uniforms.uColor.value.copy(parsed);
  };

  root.visible = false;

  return {
    group: root,
    bodyGroup,
    wheels,
    exhaustFlames,
    tailLightMat,
    accentMat,
    underglowMat,
    tailGroundMat,
    flameMat,
    setAccentHex,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

