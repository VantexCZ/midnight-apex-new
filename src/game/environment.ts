import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  getHighwayLateralOffset,
  getNextZoneAfterDistance,
  getProceduralZoneAtDistance,
  getZoneAtDistance,
  sampleHighwayCurvature,
  type CurvatureSample,
  type HighwayBiome,
} from './generator';
import {
  createBiomeStyle,
  createSeededRng,
  LAYOUT_COUNTS,
  type ProceduralBiomeStyle,
  type ProceduralMapBlueprint,
} from './proceduralMap';
import {
  createAcousticWallBayGeometries,
  createBillboardFrameGeometry,
  createBridgeSuspensionSpanGeometries,
  createHorizonSilhouetteGeometry,
  createIndustrialCraneGeometry,
  createIndustrialSiloClusterGeometries,
  createMidriseBuildingGeometries,
  createOverpassBridgeGeometries,
  createRibbedTowerGeometries,
  createRoadsideSignPostGeometries,
  createRoadsideTreeGeometries,
  createSkywayPortalArchGeometries,
  createSteppedGlassTowerGeometries,
  createViaductPierGeometry,
} from './roadsideAssets';
import { LANE_WIDTH, ROAD_HALF_WIDTH, ROAD_WIDTH } from './simulation';
import { paintGantrySignCanvas, type MaterialTextureLibrary } from './textures';
import type { CoinEntity, TrafficMode } from './types';

const ROAD_LENGTH = 440;
const LAMP_COUNT = LAYOUT_COUNTS.LAMP_COUNT;
const LAMP_SPACING = LAYOUT_COUNTS.LAMP_SPACING;
const GANTRY_COUNT = LAYOUT_COUNTS.GANTRY_COUNT;
const GANTRY_SPACING = LAYOUT_COUNTS.GANTRY_SPACING;
const OVERPASS_COUNT = LAYOUT_COUNTS.OVERPASS_COUNT;
const OVERPASS_SPACING = LAYOUT_COUNTS.OVERPASS_SPACING;
const ACOUSTIC_BAY_COUNT = LAYOUT_COUNTS.ACOUSTIC_BAY_COUNT;
const SIGN_POST_COUNT = LAYOUT_COUNTS.SIGN_POST_COUNT;
const PIER_ROWS = 14;
const PIER_SPACING = 32;
const TREE_COUNT = LAYOUT_COUNTS.TREE_COUNT;
const TREE_SPAN = LAYOUT_COUNTS.TREE_SPAN;
const MIDRISE_COUNT = LAYOUT_COUNTS.MIDRISE_COUNT;
const MIDRISE_SPAN = LAYOUT_COUNTS.MIDRISE_SPAN;
const STUD_ROWS = 48;
const STUD_SPACING = 9;
const GUARDPOST_ROWS = 74;
const GUARDPOST_SPACING = 6;
const SKYLINE_COUNT = LAYOUT_COUNTS.SKYLINE_COUNT;
const SKYLINE_SPAN = LAYOUT_COUNTS.SKYLINE_SPAN;
const CRANE_COUNT = LAYOUT_COUNTS.CRANE_COUNT;
const SILO_COUNT = LAYOUT_COUNTS.SILO_COUNT;
const BRIDGE_SPAN_COUNT = LAYOUT_COUNTS.BRIDGE_SPAN_COUNT;
const BRIDGE_SPAN_SPACING = LAYOUT_COUNTS.BRIDGE_SPAN_SPACING;
const SKY_ARCH_COUNT = LAYOUT_COUNTS.SKY_ARCH_COUNT;
const SKY_ARCH_SPACING = LAYOUT_COUNTS.SKY_ARCH_SPACING;

const STUD_XS = [
  -ROAD_HALF_WIDTH + 0.35,
  -LANE_WIDTH,
  0,
  LANE_WIDTH,
  ROAD_HALF_WIDTH - 0.35,
] as const;

const _tempMatrix = new THREE.Matrix4();
const _tempPos = new THREE.Vector3();
const _tempQuat = new THREE.Quaternion();
const _tempScale = new THREE.Vector3();
const _tempEuler = new THREE.Euler();
const _tempColor = new THREE.Color();
const _tempColor2 = new THREE.Color();
const _curveScratch: CurvatureSample = { curvature: 0, lateralOffset: 0 };

/**
 * Precomputed unique-Z slice lookup table for longitudinal highway geometry deformation.
 * Reduces per-frame curvature evaluations from ~30,000 vertices to ~141 unique Z slices (~99% CPU win, 0 GC).
 */
interface CurveSliceLut {
  basePositions: Float32Array;
  uniqueWorldZ: Float32Array;
  vertexSliceIdx: Uint16Array;
  sliceOffsets: Float32Array;
}

function buildCurveSliceLut(geo: THREE.BufferGeometry, zShift = 0): CurveSliceLut {
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const basePositions = new Float32Array(posAttr.array as Float32Array);
  const vertexCount = posAttr.count;
  const vertexSliceIdx = new Uint16Array(vertexCount);
  const zKeyToSlice = new Map<number, number>();
  const uniqueZs: number[] = [];

  for (let v = 0; v < vertexCount; v++) {
    const worldZ = basePositions[v * 3 + 2] + zShift;
    const key = Math.round(worldZ * 1000);
    let slice = zKeyToSlice.get(key);
    if (slice === undefined) {
      slice = uniqueZs.length;
      zKeyToSlice.set(key, slice);
      uniqueZs.push(worldZ);
    }
    vertexSliceIdx[v] = slice;
  }

  return {
    basePositions,
    uniqueWorldZ: new Float32Array(uniqueZs),
    vertexSliceIdx,
    sliceOffsets: new Float32Array(uniqueZs.length),
  };
}

function applyCurveSliceLut(
  geo: THREE.BufferGeometry,
  lut: CurveSliceLut,
  currentDistanceMeters: number,
): void {
  const uniqueWorldZ = lut.uniqueWorldZ;
  const sliceOffsets = lut.sliceOffsets;
  const sliceCount = uniqueWorldZ.length;
  for (let s = 0; s < sliceCount; s++) {
    sliceOffsets[s] = getHighwayLateralOffset(currentDistanceMeters - uniqueWorldZ[s]);
  }

  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const arr = posAttr.array as Float32Array;
  const base = lut.basePositions;
  const vMap = lut.vertexSliceIdx;
  const count = posAttr.count;
  for (let v = 0; v < count; v++) {
    const idx = v * 3;
    arr[idx] = base[idx] + sliceOffsets[vMap[v]];
  }
  posAttr.needsUpdate = true;
}

/** Writes a column-major Y-rotation + scale + translation 4x4 matrix directly into an InstancedMesh buffer. */
function writeYRotScaleMat(
  mesh: THREE.InstancedMesh,
  index: number,
  x: number,
  y: number,
  z: number,
  cosY: number,
  sinY: number,
  sx = 1,
  sy = 1,
  sz = 1,
): void {
  const a = mesh.instanceMatrix.array as Float32Array;
  const o = index * 16;
  a[o] = cosY * sx;
  a[o + 1] = 0;
  a[o + 2] = -sinY * sx;
  a[o + 3] = 0;
  a[o + 4] = 0;
  a[o + 5] = sy;
  a[o + 6] = 0;
  a[o + 7] = 0;
  a[o + 8] = sinY * sz;
  a[o + 9] = 0;
  a[o + 10] = cosY * sz;
  a[o + 11] = 0;
  a[o + 12] = x;
  a[o + 13] = y;
  a[o + 14] = z;
  a[o + 15] = 1;
}

/** Writes a column-major axis-aligned scale + translation 4x4 matrix directly into an InstancedMesh buffer. */
function writeNoRotScaleMat(
  mesh: THREE.InstancedMesh,
  index: number,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
): void {
  const a = mesh.instanceMatrix.array as Float32Array;
  const o = index * 16;
  a[o] = sx;
  a[o + 1] = 0;
  a[o + 2] = 0;
  a[o + 3] = 0;
  a[o + 4] = 0;
  a[o + 5] = sy;
  a[o + 6] = 0;
  a[o + 7] = 0;
  a[o + 8] = 0;
  a[o + 9] = 0;
  a[o + 10] = sz;
  a[o + 11] = 0;
  a[o + 12] = x;
  a[o + 13] = y;
  a[o + 14] = z;
  a[o + 15] = 1;
}

function setDynamicInstanced(mesh: THREE.InstancedMesh): void {
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
}

function bakeGeometry(
  geo: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  _tempPos.set(x, y, z);
  _tempEuler.set(rx, ry, rz);
  _tempQuat.setFromEuler(_tempEuler);
  _tempScale.set(sx, sy, sz);
  _tempMatrix.compose(_tempPos, _tempQuat, _tempScale);
  g.applyMatrix4(_tempMatrix);
  if (!g.attributes.normal) g.computeVertexNormals();
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

function mergeStaticGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error('Failed to merge static environment geometries');
  }
  return merged;
}

/**
 * Extrudes a 2D (x, y) cross-section profile smoothly along Z from -length/2 to +length/2
 * with zSegments longitudinal slices so barriers and W-beam guardrails deform cleanly
 * along highway curves while showing authentic sculpted cross-sections!
 */
function extrudeLongitudinalProfile(
  profile: Array<[number, number]>,
  length: number,
  zSegments: number,
  uvRepeatZ: number,
): THREE.BufferGeometry {
  const n = profile.length;
  const positions: number[] = [];
  const uvs: number[] = [];

  // Perimeter arc-length for clean UVs
  const arcU: number[] = [0];
  let totalPerim = 0;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = profile[i];
    const [x1, y1] = profile[(i + 1) % n];
    totalPerim += Math.hypot(x1 - x0, y1 - y0);
    arcU.push(totalPerim);
  }
  if (totalPerim < 1e-5) totalPerim = 1;

  for (let s = 0; s < zSegments; s++) {
    const t0 = s / zSegments;
    const t1 = (s + 1) / zSegments;
    const z0 = (t0 - 0.5) * length;
    const z1 = (t1 - 0.5) * length;
    const v0 = t0 * uvRepeatZ;
    const v1 = t1 * uvRepeatZ;

    for (let i = 0; i < n; i++) {
      const inext = (i + 1) % n;
      const [ax, ay] = profile[i];
      const [bx, by] = profile[inext];
      const u0 = arcU[i] / totalPerim;
      const u1 = arcU[i + 1] / totalPerim;

      // Quad (a0, b1, a1) and (a0, b0, b1) -> outward CCW triangles for CCW XY profile extruded along +Z
      positions.push(ax, ay, z0, bx, by, z1, ax, ay, z1);
      uvs.push(v0, u0, v1, u1, v1, u0);

      positions.push(ax, ay, z0, bx, by, z0, bx, by, z1);
      uvs.push(v0, u0, v0, u1, v1, u1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

interface LampState {
  z: number;
  isWarm: boolean;
}

interface SkylineInstanceMeta {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  side: -1 | 1;
  archetype: 'glass' | 'ribbed';
  hasBeacon: boolean;
  beaconPhase: number;
  hasBillboard: boolean;
  bbQuad: number;
  bbX: number;
  bbY: number;
  bbH: number;
  bbW: number;
  isLandmark: boolean;
  slotNorm: number;
}

interface MidriseInstanceMeta {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  side: -1 | 1;
  rotY: number;
  slotNorm: number;
}

interface TreeInstanceMeta {
  x: number;
  z: number;
  scale: number;
  rotY: number;
  side: -1 | 1;
  slotNorm: number;
}

interface CraneInstanceMeta {
  x: number;
  z: number;
  side: -1 | 1;
  scale: number;
  yawOffset: number;
  slotNorm: number;
}

interface SiloInstanceMeta {
  x: number;
  z: number;
  side: -1 | 1;
  scale: number;
  rotY: number;
  beaconPhase: number;
  slotNorm: number;
}

const FALLBACK_BIOME_STYLES: Record<HighwayBiome, ProceduralBiomeStyle> = {
  metropolis: createBiomeStyle('metropolis', createSeededRng(101)),
  bridge: createBiomeStyle('bridge', createSeededRng(202)),
  tunnel: createBiomeStyle('tunnel', createSeededRng(303)),
  industrial: createBiomeStyle('industrial', createSeededRng(404)),
  skyline: createBiomeStyle('skyline', createSeededRng(505)),
};

export class HighwayEnvironment {
  public readonly group = new THREE.Group();
  private textures: MaterialTextureLibrary;
  private activeMap: ProceduralMapBlueprint | null = null;
  private activeStyle: ProceduralBiomeStyle = FALLBACK_BIOME_STYLES.metropolis;
  private lastGantrySignKey = '';
  private lastGantryCheckBucket = -1;
  private lastGantrySeedKey = -1;
  private lastMaterialBiome: HighwayBiome | null = null;
  private lastMaterialStyle: ProceduralBiomeStyle | null = null;
  private lastMaterialSunset = -1;
  private sunsetVal = 0;
  private trafficMode: TrafficMode = 'one_way';

  // Instanced highway props
  private studsInstanced: THREE.InstancedMesh;
  private guardPostsInstanced: THREE.InstancedMesh;
  private delineatorsInstanced: THREE.InstancedMesh;
  private lampSteelInstanced!: THREE.InstancedMesh;
  private lampHousingInstanced!: THREE.InstancedMesh;
  private lampWarmLensInstanced!: THREE.InstancedMesh;
  private lampCoolLensInstanced!: THREE.InstancedMesh;
  private lampWarmConeInstanced!: THREE.InstancedMesh;
  private lampCoolConeInstanced!: THREE.InstancedMesh;
  private lampWarmPoolInstanced!: THREE.InstancedMesh;
  private lampCoolPoolInstanced!: THREE.InstancedMesh;
  private coolLensMat!: THREE.MeshStandardMaterial;
  private coolConeMat!: THREE.ShaderMaterial;
  private coolRoadPoolMat!: THREE.MeshBasicMaterial;

  // Instanced overhead steel lattice gantries
  private gantrySteelInstanced!: THREE.InstancedMesh;
  private gantryLedInstanced!: THREE.InstancedMesh;
  private gantryLaneLeftInstanced!: THREE.InstancedMesh;
  private gantryLaneRightInstanced!: THREE.InstancedMesh;
  private gantryLaneLeftMat!: THREE.MeshStandardMaterial;
  private gantrySigns: THREE.Mesh[] = [];
  private gantryZ: Float32Array = new Float32Array(GANTRY_COUNT);

  // Realistic roadside infrastructure: cross-street overpasses, acoustic sound walls, signs, viaduct piers
  private overpassConcreteInstanced!: THREE.InstancedMesh;
  private overpassSteelInstanced!: THREE.InstancedMesh;
  private overpassLightInstanced!: THREE.InstancedMesh;
  private overpassZ: Float32Array = new Float32Array(OVERPASS_COUNT);

  private acousticFrameInstanced!: THREE.InstancedMesh;
  private acousticGlassInstanced!: THREE.InstancedMesh;
  private acousticMeta: Array<{ side: -1 | 1; z: number; clusterNorm: number }> = [];
  private acousticWrapSpan = 4 * 96;

  private signPostInstanced!: THREE.InstancedMesh;
  private signBoardInstanced!: THREE.InstancedMesh;
  private signSosInstanced!: THREE.InstancedMesh;
  private signZ: Float32Array = new Float32Array(SIGN_POST_COUNT);

  private viaductPiersInstanced!: THREE.InstancedMesh;
  private pierScroll = 0;

  // Location-specific bespoke 3D landmarks:
  // 1) Bridge Suspension Tower Pylons & Catenary Cables
  private bridgeTowerInstanced!: THREE.InstancedMesh;
  private bridgeCableInstanced!: THREE.InstancedMesh;
  private bridgeLightInstanced!: THREE.InstancedMesh;
  private bridgeTowerMat!: THREE.MeshStandardMaterial;
  private bridgeCableMat!: THREE.MeshStandardMaterial;
  private bridgeSpanLightMat!: THREE.MeshStandardMaterial;
  private bridgeSpanZ: Float32Array = new Float32Array(BRIDGE_SPAN_COUNT);

  // 2) Industrial Waterfront Petrochemical Silos & Refinery Flare Stacks
  private siloTankInstanced!: THREE.InstancedMesh;
  private siloStackInstanced!: THREE.InstancedMesh;
  private siloBeaconInstanced!: THREE.InstancedMesh;
  private siloMeta: SiloInstanceMeta[] = [];

  // 3) Orbital Skyway Aerodynamic Portal Arches
  private skyArchFrameInstanced!: THREE.InstancedMesh;
  private skyArchGlowInstanced!: THREE.InstancedMesh;
  private skyArchGlowMat!: THREE.MeshStandardMaterial;
  private skyArchZ: Float32Array = new Float32Array(SKY_ARCH_COUNT);

  // Realistic roadside trees & mid-rise street-level urban blocks
  private treeTrunksInstanced!: THREE.InstancedMesh;
  private treeFoliageInstanced!: THREE.InstancedMesh;
  private treeMeta: TreeInstanceMeta[] = [];

  private midriseFacadesInstanced!: THREE.InstancedMesh;
  private midriseRoofsInstanced!: THREE.InstancedMesh;
  private midriseMeta: MidriseInstanceMeta[] = [];

  // Multi-archetype architectural skyline + steel-framed textured billboards + cranes + horizon ridge
  private glassTowersInstanced!: THREE.InstancedMesh;
  private glassTowerDetailsInstanced!: THREE.InstancedMesh;
  private ribbedTowersInstanced!: THREE.InstancedMesh;
  private ribbedTowerDetailsInstanced!: THREE.InstancedMesh;
  private billboardFramesInstanced!: THREE.InstancedMesh;
  private billboardFaceMeshes: THREE.InstancedMesh[] = [];
  private skylineBeacons!: THREE.InstancedMesh;
  private skylineMeta: SkylineInstanceMeta[] = [];
  private glassTowerMat!: THREE.MeshStandardMaterial;
  private ribbedTowerMat!: THREE.MeshStandardMaterial;
  private midriseMat!: THREE.MeshStandardMaterial;
  private treeFoliageMat!: THREE.MeshStandardMaterial;
  private groundMesh!: THREE.Mesh;
  private groundMat!: THREE.MeshStandardMaterial;
  private horizonMesh!: THREE.Mesh;
  private horizonMat!: THREE.MeshBasicMaterial;
  private cranesInstanced!: THREE.InstancedMesh;
  private craneMeta: CraneInstanceMeta[] = [];

  // 2 pooled leapfrogging overhead PointLights
  private overheadLampLights: THREE.PointLight[] = [];
  private overheadLightZ: Float32Array = new Float32Array([-12, -42]);
  private lamps: LampState[] = [];
  private coinMeshInstanced!: THREE.InstancedMesh;
  private bridgeGroup = new THREE.Group();
  private distantBridgeMeshMat!: THREE.MeshStandardMaterial;
  private distantBridgeCableMat!: THREE.MeshBasicMaterial;
  private distantBridgeOffsetX = ROAD_HALF_WIDTH + 92;
  private distantBridgeZ = -255;
  private currentDistanceMeters = 0;

  private studScroll = 0;
  private postScroll = 0;
  private roadScroll = 0;
  private cityGroundScroll = 0;
  private concreteScroll = 0;
  private steelScroll = 0;
  private roadMat: THREE.MeshStandardMaterial;
  private roadUniforms = {
    uRainTime: { value: 0 },
    uRoadScroll: { value: 0 },
    uInTunnel: { value: 0 },
    uRainIntensity: { value: 1 },
  };
  private roadGeo: THREE.PlaneGeometry;
  private roadCurveLut!: CurveSliceLut;

  private concreteMat: THREE.MeshStandardMaterial;
  private concreteMesh!: THREE.Mesh;
  private concreteCurveLut!: CurveSliceLut;

  private railMesh!: THREE.Mesh;
  private railCurveLut!: CurveSliceLut;

  // 3D Highway Speed Trap Radar Portal Gate (twin stanchions, laser scan beam & camera flash strobe)
  private speedTrapGroup = new THREE.Group();
  private speedTrapBeamMat!: THREE.MeshBasicMaterial;
  private speedTrapFlashMat!: THREE.MeshBasicMaterial;
  private speedTrapFlashMesh!: THREE.Mesh;

  // Biome Tunnel continuous shell enclosure, structural ribs & scrolling lights
  private tunnelShellMesh!: THREE.Mesh;
  private tunnelCurveLut!: CurveSliceLut;
  private tunnelWallMat!: THREE.MeshStandardMaterial;
  private tunnelStripMat!: THREE.MeshStandardMaterial;
  private tunnelLightInstanced!: THREE.InstancedMesh;
  private tunnelRibInstanced!: THREE.InstancedMesh;
  private tunnelLightZ = new Float32Array(18);
  private activeTunnelBaySpacing = 24;
  private skyDomeMesh!: THREE.Mesh;
  private inTunnel = false;

  private skyDomeMat: THREE.ShaderMaterial;
  private disposables: Array<{ dispose: () => void }> = [];

  private readonly _dummy = new THREE.Object3D();

  constructor(textures: MaterialTextureLibrary) {
    this.textures = textures;

    // 1. Atmospheric midnight/sunset sky dome with storm clouds, horizon city glow & solar scattering
    const skyGeo = this.track(new THREE.SphereGeometry(420, 28, 18));
    this.skyDomeMat = this.track(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uOverdrive: { value: 0 },
          uTime: { value: 0 },
          uSunset: { value: 0 },
          uLightning: { value: 0 },
          uBiomeGlow: { value: new THREE.Color(0x2a3c60) },
        },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uOverdrive;
          uniform float uTime;
          uniform float uSunset;
          uniform float uLightning;
          uniform vec3 uBiomeGlow;
          varying vec3 vDir;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }

          void main() {
            float y = clamp(vDir.y, -0.2, 1.0);

            // Photorealistic Midnight Rain sky palette
            vec3 zenithNight = vec3(0.008, 0.015, 0.038);
            vec3 midNight = mix(vec3(0.018, 0.032, 0.068), vec3(0.038, 0.026, 0.078), uOverdrive);
            vec3 horizonNight = mix(vec3(0.016, 0.024, 0.044), vec3(0.042, 0.028, 0.052), uOverdrive);

            // Golden-Hour Sunset palette with horizon sun halo
            vec3 zenithSunset = vec3(0.06, 0.035, 0.16);
            vec3 midSunset = vec3(0.48, 0.16, 0.10);
            vec3 horizonSunset = vec3(0.98, 0.44, 0.09);

            vec3 zenith = mix(zenithNight, zenithSunset, uSunset);
            vec3 mid = mix(midNight, midSunset, uSunset);
            vec3 horizon = mix(horizonNight, horizonSunset, uSunset);

            vec3 col = mix(horizon, mid, smoothstep(-0.02, 0.22, y));
            col = mix(col, zenith, smoothstep(0.18, 0.65, y));

            // Layered nocturnal rain clouds catching urban/location skyglow
            vec2 cloudUv = vDir.xz / (max(0.09, y + 0.14)) * 1.4 + vec2(0.0, uTime * 0.014);
            float cloud = noise(cloudUv * 2.0) * 0.55 + noise(cloudUv * 4.6) * 0.30 + noise(cloudUv * 9.2) * 0.15;
            float cloudMask = smoothstep(0.03, 0.24, y) * (1.0 - smoothstep(0.38, 0.86, y));
            vec3 cloudTint = mix(mix(vec3(0.068, 0.082, 0.122), uBiomeGlow * 0.42, 0.55), vec3(0.26, 0.11, 0.05), uSunset);
            col += cloudTint * smoothstep(0.40, 0.84, cloud) * cloudMask;

            // Golden-hour solar disc & Mie scattering ahead on the horizon
            if (uSunset > 0.01) {
              vec3 sunDir = normalize(vec3(0.14, 0.075, -1.0));
              float sunDot = max(0.0, dot(normalize(vDir), sunDir));
              col += vec3(1.6, 0.72, 0.22) * pow(sunDot, 16.0) * uSunset * 0.65;
              col += vec3(2.8, 1.8, 0.85) * smoothstep(0.9985, 0.9996, sunDot) * uSunset;
            }

            // Distant atmospheric storm sheet lightning illumination
            if (uLightning > 0.001) {
              float lSheet = noise(vDir.xz * 1.8 + vec2(uTime * 0.3, 0.0));
              vec3 lColor = mix(vec3(0.45, 0.58, 0.95), vec3(0.92, 0.96, 1.0), lSheet * 0.6);
              col += lColor * uLightning * smoothstep(0.04, 0.65, y) * (0.4 + 0.6 * cloud) * (1.0 - uSunset);
            }

            float cityGlow = exp(-abs(y - 0.02) * 20.0);
            float sideBias = smoothstep(0.16, 0.88, abs(vDir.x));
            vec3 glowTintNight = mix(vec3(0.085, 0.052, 0.028), uBiomeGlow * 0.46, 0.52);
            vec3 glowTintSunset = vec3(0.46, 0.22, 0.05);
            vec3 glowTint = mix(glowTintNight, glowTintSunset, uSunset);
            col += glowTint * cityGlow * (0.38 + sideBias * 0.62);

            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    );
    this.skyDomeMesh = new THREE.Mesh(skyGeo, this.skyDomeMat);
    this.group.add(this.skyDomeMesh);

    // 2. Wet asphalt highway deck with real-time animated raindrop puddle ripples via onBeforeCompile!
    const roadGeo = this.track(new THREE.PlaneGeometry(ROAD_WIDTH + 2.4, ROAD_LENGTH, 1, 140));
    roadGeo.rotateX(-Math.PI / 2);
    this.roadGeo = roadGeo;
    this.roadCurveLut = buildCurveSliceLut(roadGeo, -ROAD_LENGTH / 2 + 44);

    this.roadMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.road.map,
        roughnessMap: textures.road.roughnessMap,
        normalMap: textures.road.normalMap,
        normalScale: new THREE.Vector2(0.42, 0.42),
        roughness: 1.0,
        metalness: 0.20,
        envMapIntensity: 2.6,
      }),
    );
    // Inject animated concentric raindrop splash ripples inside mirror puddles (pure PBR lighting preserved!)
    this.roadMat.onBeforeCompile = (shader) => {
      shader.uniforms.uRainTime = this.roadUniforms.uRainTime;
      shader.uniforms.uRoadScroll = this.roadUniforms.uRoadScroll;
      shader.uniforms.uInTunnel = this.roadUniforms.uInTunnel;
      shader.uniforms.uRainIntensity = this.roadUniforms.uRainIntensity;

      shader.fragmentShader =
        `
        uniform float uRainTime;
        uniform float uRoadScroll;
        uniform float uInTunnel;
        uniform float uRainIntensity;
        float roadHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        vec2 rainRippleGrad(vec2 uv, float t) {
          vec2 cell = floor(uv);
          vec2 f = fract(uv) - 0.5;
          float h = roadHash(cell);
          float phase = fract(t * (1.15 + h * 0.65) + h * 6.2831);
          vec2 center = (vec2(roadHash(cell + 13.7), roadHash(cell + 37.2)) - 0.5) * 0.45;
          vec2 d = f - center;
          float r = length(d);
          float ringR = phase * 0.48;
          float wave = exp(-pow((r - ringR) * 26.0, 2.0)) * (1.0 - phase) * sin((r - ringR) * 52.0);
          return normalize(d + vec2(0.0001)) * wave;
        }
        ` + shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(max(roughnessFactor, 0.58), roughnessFactor, uRainIntensity);
        `,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `
        #include <normal_fragment_maps>
        #ifdef USE_ROUGHNESSMAP
          float puddleMask = smoothstep(0.24, 0.05, roughnessFactor) * (1.0 - uInTunnel) * uRainIntensity;
          if (puddleMask > 0.01) {
            vec2 ripUv = vRoughnessMapUv * vec2(22.0, 26.0);
            vec2 rip = rainRippleGrad(ripUv, uRainTime) + rainRippleGrad(ripUv * 1.65 + 4.3, uRainTime * 1.18) * 0.65;
            normal = normalize(normal + vec3(rip.x, rip.y, 0.0) * 0.085 * puddleMask);
          }
        #endif
        `,
      );
    };
    this.roadMat.customProgramCacheKey = () => 'midnight-apex-wet-puddle-ripples-v3';

    const roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
    roadMesh.position.set(0, 0, -ROAD_LENGTH / 2 + 44);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    // Wet lower-level urban street-grid ground plane beneath & flanking the elevated expressway
    const groundGeo = this.track(new THREE.PlaneGeometry(540, ROAD_LENGTH, 1, 80));
    groundGeo.rotateX(-Math.PI / 2);
    this.groundMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.cityGroundMap,
        roughnessMap: textures.cityGroundRoughness,
        emissive: new THREE.Color(0x283448),
        emissiveMap: textures.cityGroundMap,
        emissiveIntensity: 0.42,
        roughness: 0.72,
        metalness: 0.14,
        envMapIntensity: 0.65,
      }),
    );
    const groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    groundMesh.position.set(0, -5.4, -ROAD_LENGTH / 2 + 44);
    this.groundMesh = groundMesh;
    this.group.add(groundMesh);

    // 360-degree distant horizon mountain & metropolitan ridge silhouette
    const horizonGeo = createHorizonSilhouetteGeometry(345, 96, 0);
    this.horizonMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x070d1a,
        fog: true,
      }),
    );
    this.horizonMesh = new THREE.Mesh(horizonGeo, this.horizonMat);
    this.horizonMesh.position.set(0, -4, -30);
    this.group.add(this.horizonMesh);

    // 3. Sculpted New Jersey Concrete Barriers + Elevated Viaduct Deck Fascia & Catwalk + W-Beam Guardrails
    const concreteMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.concreteMap,
        roughnessMap: textures.concreteRoughness,
        normalMap: textures.concreteNormal,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughness: 0.88,
        metalness: 0.06,
      }),
    );
    this.concreteMat = concreteMat;

    const steelMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.steelMap,
        roughnessMap: textures.steelRoughness,
        normalMap: textures.steelNormal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.36,
        metalness: 0.88,
        envMapIntensity: 1.65,
      }),
    );

    const deckZ = -ROAD_LENGTH / 2 + 44;

    // Authentic New Jersey barrier + outer maintenance catwalk + elevated concrete viaduct fascia beam (CCW)
    const rightNJProfile: Array<[number, number]> = [
      [0.0, 0.0],
      [0.0, -1.75],
      [1.85, -1.75],
      [2.12, -0.35],
      [2.12, 0.22],
      [0.92, 0.22],
      [0.86, 1.06],
      [0.44, 1.06],
      [0.32, 0.34],
      [0.06, 0.14],
    ];
    const leftNJProfile: Array<[number, number]> = rightNJProfile
      .map(([px, py]): [number, number] => [-px, py])
      .reverse();

    // Sculpted W-beam corrugated guardrail cross-section
    const rightWBeamProfile: Array<[number, number]> = [
      [0.0, 0.56],
      [0.08, 0.60],
      [0.03, 0.68],
      [0.08, 0.76],
      [0.0, 0.80],
      [-0.04, 0.78],
      [-0.04, 0.58],
    ];
    const leftWBeamProfile: Array<[number, number]> = rightWBeamProfile
      .map(([px, py]): [number, number] => [-px, py])
      .reverse();

    const leftBarrierGeo = extrudeLongitudinalProfile(leftNJProfile, ROAD_LENGTH, 140, 1);
    const rightBarrierGeo = extrudeLongitudinalProfile(rightNJProfile, ROAD_LENGTH, 140, 1);
    const leftRailGeo = extrudeLongitudinalProfile(leftWBeamProfile, ROAD_LENGTH, 140, 1);
    const rightRailGeo = extrudeLongitudinalProfile(rightWBeamProfile, ROAD_LENGTH, 140, 1);

    const mergedConcreteGeo = this.track(
      mergeStaticGeometries([
        bakeGeometry(leftBarrierGeo, -(ROAD_HALF_WIDTH + 0.12), 0, deckZ),
        bakeGeometry(rightBarrierGeo, ROAD_HALF_WIDTH + 0.12, 0, deckZ),
      ]),
    );
    const mergedRailGeo = this.track(
      mergeStaticGeometries([
        bakeGeometry(leftRailGeo, -(ROAD_HALF_WIDTH + 0.08), 0, deckZ),
        bakeGeometry(rightRailGeo, ROAD_HALF_WIDTH + 0.08, 0, deckZ),
      ]),
    );
    leftBarrierGeo.dispose();
    rightBarrierGeo.dispose();
    leftRailGeo.dispose();
    rightRailGeo.dispose();

    this.concreteCurveLut = buildCurveSliceLut(mergedConcreteGeo, 0);
    this.railCurveLut = buildCurveSliceLut(mergedRailGeo, 0);

    this.concreteMesh = new THREE.Mesh(mergedConcreteGeo, concreteMat);
    this.concreteMesh.receiveShadow = true;
    this.railMesh = new THREE.Mesh(mergedRailGeo, steelMat);
    this.railMesh.receiveShadow = true;
    this.group.add(this.concreteMesh);
    this.group.add(this.railMesh);

    // 3b. Instanced Galvanized I-Beam Guardrail Support Posts + Retro-Reflective Barrier Delineators
    const postGeo = this.track(new THREE.BoxGeometry(0.11, 0.86, 0.11));
    this.guardPostsInstanced = new THREE.InstancedMesh(postGeo, steelMat, GUARDPOST_ROWS * 2);
    setDynamicInstanced(this.guardPostsInstanced);
    this.group.add(this.guardPostsInstanced);

    const delineatorGeo = this.track(new THREE.BoxGeometry(0.05, 0.16, 0.08));
    const delineatorMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0xff5522),
        emissiveIntensity: 2.2,
        roughness: 0.2,
      }),
    );
    this.delineatorsInstanced = new THREE.InstancedMesh(delineatorGeo, delineatorMat, GUARDPOST_ROWS * 2);
    setDynamicInstanced(this.delineatorsInstanced);
    const redDelin = new THREE.Color(0xff3838);
    const amberDelin = new THREE.Color(0xffb428);
    for (let i = 0; i < GUARDPOST_ROWS * 2; i++) {
      this.delineatorsInstanced.setColorAt(i, i % 2 === 0 ? amberDelin : redDelin);
    }
    if (this.delineatorsInstanced.instanceColor) {
      this.delineatorsInstanced.instanceColor.needsUpdate = true;
    }
    this.group.add(this.delineatorsInstanced);
    this.updateGuardPostInstances();

    // 4. Instanced Reflective Cat's-Eye Road Studs (beveled low-profile prism)
    const studGeo = this.track(new THREE.BoxGeometry(0.095, 0.022, 0.18));
    const studMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0xd6eeff),
        emissiveIntensity: 1.5,
        roughness: 0.18,
      }),
    );
    const totalStuds = STUD_ROWS * STUD_XS.length;
    this.studsInstanced = new THREE.InstancedMesh(studGeo, studMat, totalStuds);
    setDynamicInstanced(this.studsInstanced);

    const whiteCol = new THREE.Color(0xd8eeff);
    const amberCol = new THREE.Color(0xffad38);
    let sIdx = 0;
    for (let r = 0; r < STUD_ROWS; r++) {
      for (let col = 0; col < STUD_XS.length; col++) {
        this.studsInstanced.setColorAt(sIdx++, col === 0 || col === 4 ? amberCol : whiteCol);
      }
    }
    if (this.studsInstanced.instanceColor) {
      this.studsInstanced.instanceColor.needsUpdate = true;
    }
    this.group.add(this.studsInstanced);
    this.updateStudInstances();

    // 5. Instanced Curved Cantilevered Highway Streetlamps + 2 Leapfrogging Dynamic Overhead PointLights
    this.buildInstancedStreetLamps(steelMat);

    // 6. Instanced 3D Space-Frame Lattice Truss Overhead Gantries
    this.buildInstancedGantries(steelMat);

    // 6b. Realistic Roadside Infrastructure (Overpasses, Acoustic Glass Sound Walls, Signs/SOS, Viaduct Piers)
    this.buildRoadsideInfrastructure(concreteMat, steelMat);

    // 6c. Bespoke Location-Specific 3D Landmarks (Suspension Bridge Spans, Refinery Silos, Skyway Portal Arches)
    this.buildLocationLandmarks(steelMat);

    // 6d. 3D Highway Speed Trap Radar Gate (curved-road aligned laser gantry & strobe flash)
    this.buildSpeedTrapGate(steelMat);

    // 7. Layered Photorealistic Metropolitan World (Roadside Trees, Mid-Rise Storefronts, Multi-Archetype Towers & Cranes)
    this.buildInstancedSkyline(steelMat);

    // 8. Instanced Glowing Road Coins
    this.buildInstancedCoins();

    // 9. Continuous Ribbed Tunnel Enclosure & Ceiling Jet Ventilation Fans
    this.buildContinuousTunnelEnclosure();

    // Mark every per-frame scrolled InstancedMesh with DynamicDrawUsage for optimal WebGL VBO streaming
    for (const child of this.group.children) {
      if (child instanceof THREE.InstancedMesh) {
        child.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      }
    }
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  /**
   * Builds 28 gracefully arched cantilevered highway streetlamps (tapered octagonal poles,
   * curved TubeGeometry gooseneck arms, finned luminaire housings & volumetric rain-mist cones).
   */
  private buildInstancedStreetLamps(steelMat: THREE.Material): void {
    const darkHousingMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1a202a,
        metalness: 0.85,
        roughness: 0.30,
        envMapIntensity: 1.5,
      }),
    );

    const poleX = -(ROAD_HALF_WIDTH + 1.05);
    const lampX = poleX + 3.25;

    // Tapered octagonal highway pole + curved TubeGeometry cantilevered arm + mounting base flange
    const rawPole = new THREE.CylinderGeometry(0.085, 0.16, 9.6, 8);
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(poleX, 9.2, 0),
      new THREE.Vector3(poleX + 0.55, 10.15, 0),
      new THREE.Vector3(poleX + 1.85, 10.42, 0),
      new THREE.Vector3(lampX - 0.18, 10.18, 0),
    ]);
    const rawCurvedArm = new THREE.TubeGeometry(armCurve, 12, 0.068, 7, false);
    const rawFlange = new THREE.CylinderGeometry(0.28, 0.32, 0.14, 8);

    const mergedLampSteel = this.track(
      mergeStaticGeometries([
        bakeGeometry(rawPole, poleX, 4.8, 0),
        bakeGeometry(rawCurvedArm, 0, 0, 0),
        bakeGeometry(rawFlange, poleX, 0.78, 0),
      ]),
    );
    rawPole.dispose();
    rawCurvedArm.dispose();
    rawFlange.dispose();

    // Sculpted cobra-head luminaire housing with concrete plinth + upper heatsink dome
    const rawPlinth = new THREE.CylinderGeometry(0.26, 0.34, 0.74, 8);
    const rawHood = new THREE.BoxGeometry(1.18, 0.14, 0.44);
    const rawFinTop = new THREE.BoxGeometry(0.92, 0.08, 0.32);
    const rawVisor = new THREE.BoxGeometry(1.24, 0.055, 0.48);
    const mergedLampHousing = this.track(
      mergeStaticGeometries([
        bakeGeometry(rawPlinth, poleX, 0.37, 0),
        bakeGeometry(rawHood, lampX, 10.12, 0, 0, 0, -0.04),
        bakeGeometry(rawFinTop, lampX - 0.08, 10.22, 0, 0, 0, -0.04),
        bakeGeometry(rawVisor, lampX, 10.04, 0, 0, 0, -0.04),
      ]),
    );
    rawPlinth.dispose();
    rawHood.dispose();
    rawFinTop.dispose();
    rawVisor.dispose();

    const lensGeo = this.track(new THREE.PlaneGeometry(0.96, 0.34));
    lensGeo.rotateX(Math.PI / 2);
    lensGeo.translate(lampX, 9.99, 0);

    const coneGeo = this.track(new THREE.ConeGeometry(4.2, 10.5, 18, 1, true));
    coneGeo.translate(lampX, 9.97 - 5.25, 0);

    const roadGlowGeo = this.track(new THREE.PlaneGeometry(7.6, 10.2));
    roadGlowGeo.rotateX(-Math.PI / 2);
    roadGlowGeo.translate(lampX, 0.019, 0);

    const amberLensMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffd592,
        emissive: new THREE.Color(0xff9e38),
        emissiveIntensity: 4.0,
        roughness: 0.14,
      }),
    );
    const coolLensMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xecf6ff,
        emissive: new THREE.Color(0xbce0ff),
        emissiveIntensity: 3.6,
        roughness: 0.14,
      }),
    );
    this.coolLensMat = coolLensMat;

    const createInstancedConeMat = (hex: number, opacity: number) =>
      this.track(
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.FrontSide,
          uniforms: {
            uColor: { value: new THREE.Color(hex) },
            uOpacity: { value: opacity },
          },
          vertexShader: `
            varying vec2 vUv;
            varying vec3 vNormalView;
            varying vec3 vViewPos;
            void main() {
              vUv = uv;
              vec4 localPos = vec4(position, 1.0);
              vec3 localNorm = normal;
              #ifdef USE_INSTANCING
                localPos = instanceMatrix * localPos;
                localNorm = mat3(instanceMatrix) * localNorm;
              #endif
              vNormalView = normalize(normalMatrix * localNorm);
              vec4 mv = modelViewMatrix * localPos;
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
              float fresnel = pow(abs(dot(normalize(vNormalView), normalize(vViewPos))), 2.5);
              float vertFade = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
              gl_FragColor = vec4(uColor, fresnel * vertFade * uOpacity);
            }
          `,
        }),
      );

    const amberConeMat = createInstancedConeMat(0xffa444, 0.11);
    const coolConeMat = createInstancedConeMat(0xa6d4ff, 0.095);
    this.coolConeMat = coolConeMat;

    const amberRoadPoolMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.textures.softGlowMap,
        color: 0xffa042,
        transparent: true,
        opacity: 0.15,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const coolRoadPoolMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.textures.softGlowMap,
        color: 0x9acaff,
        transparent: true,
        opacity: 0.13,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.coolRoadPoolMat = coolRoadPoolMat;

    const totalUnits = LAMP_COUNT * 2;

    this.lampSteelInstanced = new THREE.InstancedMesh(mergedLampSteel, steelMat, totalUnits);
    this.lampHousingInstanced = new THREE.InstancedMesh(mergedLampHousing, darkHousingMat, totalUnits);
    // Full totalUnits capacity on both warm and cool pools so any location can be 100% sodium or 100% cool/orbital LED!
    this.lampWarmLensInstanced = new THREE.InstancedMesh(lensGeo, amberLensMat, totalUnits);
    this.lampCoolLensInstanced = new THREE.InstancedMesh(lensGeo, coolLensMat, totalUnits);
    this.lampWarmConeInstanced = new THREE.InstancedMesh(coneGeo, amberConeMat, totalUnits);
    this.lampCoolConeInstanced = new THREE.InstancedMesh(coneGeo, coolConeMat, totalUnits);
    this.lampWarmPoolInstanced = new THREE.InstancedMesh(roadGlowGeo, amberRoadPoolMat, totalUnits);
    this.lampCoolPoolInstanced = new THREE.InstancedMesh(roadGlowGeo, coolRoadPoolMat, totalUnits);

    const allLampInstanced = [
      this.lampSteelInstanced,
      this.lampHousingInstanced,
      this.lampWarmLensInstanced,
      this.lampCoolLensInstanced,
      this.lampWarmConeInstanced,
      this.lampCoolConeInstanced,
      this.lampWarmPoolInstanced,
      this.lampCoolPoolInstanced,
    ];
    for (const im of allLampInstanced) {
      setDynamicInstanced(im);
      this.group.add(im);
    }

    for (let i = 0; i < LAMP_COUNT; i++) {
      this.lamps.push({
        z: 25 - i * LAMP_SPACING,
        isWarm: i % 2 === 0,
      });
    }
    this.updateLampInstances();

    // 2 pooled leapfrogging overhead PointLights
    for (let k = 0; k < 2; k++) {
      const pl = new THREE.PointLight(0xffb45c, 34, 44, 1.5);
      pl.position.set(0, 9.4, -k * LAMP_SPACING);
      this.group.add(pl);
      this.overheadLampLights.push(pl);
    }
  }

  private updateLampInstances(): void {
    let allIdx = 0;
    let warmIdx = 0;
    let coolIdx = 0;
    const mode = this.activeStyle.lampColorMode;

    for (let i = 0; i < LAMP_COUNT; i++) {
      const lamp = this.lamps[i];
      const curve = sampleHighwayCurvature(this.currentDistanceMeters - lamp.z, _curveScratch);
      const curveRotY = -curve.curvature * 0.015;
      const cos0 = Math.cos(curveRotY);
      const sin0 = Math.sin(curveRotY);
      const useWarm =
        mode === 'warm_sodium'
          ? true
          : mode === 'cool_led' || mode === 'cyan_orbital'
            ? false
            : lamp.isWarm;

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        // Adding Math.PI negates cos and sin cleanly (zero second trig call!)
        const c = sideIdx === 0 ? cos0 : -cos0;
        const s = sideIdx === 0 ? sin0 : -sin0;

        writeYRotScaleMat(this.lampSteelInstanced, allIdx, curve.lateralOffset, 0, lamp.z, c, s);
        writeYRotScaleMat(this.lampHousingInstanced, allIdx, curve.lateralOffset, 0, lamp.z, c, s);
        allIdx++;

        if (useWarm) {
          writeYRotScaleMat(this.lampWarmLensInstanced, warmIdx, curve.lateralOffset, 0, lamp.z, c, s);
          writeYRotScaleMat(this.lampWarmConeInstanced, warmIdx, curve.lateralOffset, 0, lamp.z, c, s);
          writeYRotScaleMat(this.lampWarmPoolInstanced, warmIdx, curve.lateralOffset, 0, lamp.z, c, s);
          warmIdx++;
        } else {
          writeYRotScaleMat(this.lampCoolLensInstanced, coolIdx, curve.lateralOffset, 0, lamp.z, c, s);
          writeYRotScaleMat(this.lampCoolConeInstanced, coolIdx, curve.lateralOffset, 0, lamp.z, c, s);
          writeYRotScaleMat(this.lampCoolPoolInstanced, coolIdx, curve.lateralOffset, 0, lamp.z, c, s);
          coolIdx++;
        }
      }
    }

    this.lampWarmLensInstanced.count = warmIdx;
    this.lampWarmConeInstanced.count = warmIdx;
    this.lampWarmPoolInstanced.count = warmIdx;
    this.lampCoolLensInstanced.count = coolIdx;
    this.lampCoolConeInstanced.count = coolIdx;
    this.lampCoolPoolInstanced.count = coolIdx;

    this.lampSteelInstanced.instanceMatrix.needsUpdate = true;
    this.lampHousingInstanced.instanceMatrix.needsUpdate = true;
    if (warmIdx > 0) {
      this.lampWarmLensInstanced.instanceMatrix.needsUpdate = true;
      this.lampWarmConeInstanced.instanceMatrix.needsUpdate = true;
      this.lampWarmPoolInstanced.instanceMatrix.needsUpdate = true;
    }
    if (coolIdx > 0) {
      this.lampCoolLensInstanced.instanceMatrix.needsUpdate = true;
      this.lampCoolConeInstanced.instanceMatrix.needsUpdate = true;
      this.lampCoolPoolInstanced.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Builds authentic 3D space-frame steel lattice truss highway gantries with diagonal cross-braces,
   * sign floodlight brackets, and overhead LED lane-status indicators.
   */
  private buildInstancedGantries(steelMat: THREE.Material): void {
    const span = ROAD_WIDTH + 3.8;
    const legX = ROAD_HALF_WIDTH + 1.55;
    const parts: THREE.BufferGeometry[] = [];

    const rawLegTube = new THREE.CylinderGeometry(0.14, 0.16, 8.9, 8);
    const rawChord = new THREE.CylinderGeometry(0.11, 0.11, span, 8);
    rawChord.rotateZ(Math.PI / 2);
    const rawBrace = new THREE.CylinderGeometry(0.055, 0.055, 1.65, 6);
    const rawLightArm = new THREE.BoxGeometry(0.08, 0.08, 1.15);

    // Twin front & back lattice legs per side + horizontal leg rungs
    for (const side of [-1, 1]) {
      parts.push(
        bakeGeometry(rawLegTube, side * legX, 4.45, -0.42),
        bakeGeometry(rawLegTube, side * legX, 4.45, 0.42),
      );
      for (let h = 1.4; h <= 7.4; h += 1.5) {
        parts.push(bakeGeometry(rawBrace, side * legX, h, 0, Math.PI / 2, 0, 0, 1, 0.52, 1));
        parts.push(bakeGeometry(rawBrace, side * legX, h + 0.72, 0, 0.65, 0, 0, 1, 0.96, 1));
      }
    }

    // 4 main horizontal space-frame truss chords (top/bottom x front/back)
    for (const cy of [7.15, 8.65]) {
      for (const cz of [-0.42, 0.42]) {
        parts.push(bakeGeometry(rawChord, 0, cy, cz));
      }
    }

    // Diagonal space-frame cross bracing across the entire overhead span
    const bays = 10;
    const bayW = span / bays;
    for (let b = 0; b < bays; b++) {
      const bx = -span * 0.5 + (b + 0.5) * bayW;
      const dir = b % 2 === 0 ? 1 : -1;
      parts.push(
        bakeGeometry(rawBrace, bx, 7.9, 0.42, 0, 0, dir * 0.74, 1, 1.25, 1),
        bakeGeometry(rawBrace, bx, 7.9, -0.42, 0, 0, -dir * 0.74, 1, 1.25, 1),
      );
    }

    // Floodlight mounting brackets overhanging in front of highway sign
    for (const ax of [-4.2, -1.4, 1.4, 4.2]) {
      parts.push(bakeGeometry(rawLightArm, ax, 9.15, 0.72));
    }

    rawLegTube.dispose();
    rawChord.dispose();
    rawBrace.dispose();
    rawLightArm.dispose();

    const mergedTruss = this.track(mergeStaticGeometries(parts));
    this.gantrySteelInstanced = new THREE.InstancedMesh(mergedTruss, steelMat, GANTRY_COUNT);
    this.gantrySteelInstanced.frustumCulled = false;
    this.group.add(this.gantrySteelInstanced);

    // Overhead sign floodlight bar
    const ledStripGeo = this.track(new THREE.BoxGeometry(10.8, 0.065, 0.08));
    ledStripGeo.translate(0, 9.12, 1.22);
    const ledStripMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0xdcf2ff),
        emissiveIntensity: 2.3,
      }),
    );
    this.gantryLedInstanced = new THREE.InstancedMesh(ledStripGeo, ledStripMat, GANTRY_COUNT);
    this.gantryLedInstanced.frustumCulled = false;
    this.group.add(this.gantryLedInstanced);

    // Glowing overhead LED lane-status beacons centered over left (0-1) and right (2-3) lanes
    // Left pair dynamically shifts to amber warning in Two-Way oncoming mode
    const laneLampRaw = new THREE.BoxGeometry(0.55, 0.22, 0.10);
    const leftLaneParts: THREE.BufferGeometry[] = [];
    const rightLaneParts: THREE.BufferGeometry[] = [];
    for (let lane = 0; lane < 4; lane++) {
      const lx = -ROAD_HALF_WIDTH + LANE_WIDTH * (lane + 0.5);
      const baked = bakeGeometry(laneLampRaw, lx, 6.45, 0.52);
      if (lane < 2) {
        leftLaneParts.push(baked);
      } else {
        rightLaneParts.push(baked);
      }
    }
    laneLampRaw.dispose();
    const mergedLeftLanes = this.track(mergeStaticGeometries(leftLaneParts));
    const mergedRightLanes = this.track(mergeStaticGeometries(rightLaneParts));

    this.gantryLaneLeftMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: new THREE.Color(0x10b981),
        emissiveIntensity: 2.8,
        roughness: 0.15,
      }),
    );
    const rightLaneStatusMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: new THREE.Color(0x10b981),
        emissiveIntensity: 2.8,
        roughness: 0.15,
      }),
    );
    this.gantryLaneLeftInstanced = new THREE.InstancedMesh(
      mergedLeftLanes,
      this.gantryLaneLeftMat,
      GANTRY_COUNT,
    );
    this.gantryLaneRightInstanced = new THREE.InstancedMesh(
      mergedRightLanes,
      rightLaneStatusMat,
      GANTRY_COUNT,
    );
    this.gantryLaneLeftInstanced.frustumCulled = false;
    this.gantryLaneRightInstanced.frustumCulled = false;
    this.group.add(this.gantryLaneLeftInstanced, this.gantryLaneRightInstanced);

    // Retro-reflective weathered aluminum highway sign board
    const signGeo = this.track(new THREE.BoxGeometry(12.2, 2.85, 0.16));
    const signMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.gantrySignMap,
        emissive: new THREE.Color(0x1f7a58),
        emissiveMap: this.textures.gantrySignMap,
        emissiveIntensity: 0.72,
        roughness: 0.28,
        metalness: 0.18,
      }),
    );
    const signBackMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1a2028,
        roughness: 0.65,
        metalness: 0.52,
      }),
    );
    const signMaterials = [
      signBackMat,
      signBackMat,
      signBackMat,
      signBackMat,
      signMat,
      signBackMat,
    ];

    for (let i = 0; i < GANTRY_COUNT; i++) {
      this.gantryZ[i] = -78 - i * GANTRY_SPACING;
      const signBoard = new THREE.Mesh(signGeo, signMaterials);
      signBoard.position.set(0, 7.82, this.gantryZ[i] + 0.50);
      this.group.add(signBoard);
      this.gantrySigns.push(signBoard);
    }
    this.updateGantryInstances();
  }

  private updateGantryInstances(): void {
    for (let i = 0; i < GANTRY_COUNT; i++) {
      const z = this.gantryZ[i];
      const curve = sampleHighwayCurvature(this.currentDistanceMeters - z, _curveScratch);
      const rotY = -curve.curvature * 0.015;
      const c = Math.cos(rotY);
      const s = Math.sin(rotY);
      writeYRotScaleMat(this.gantrySteelInstanced, i, curve.lateralOffset, 0, z, c, s);
      writeYRotScaleMat(this.gantryLedInstanced, i, curve.lateralOffset, 0, z, c, s);
      writeYRotScaleMat(this.gantryLaneLeftInstanced, i, curve.lateralOffset, 0, z, c, s);
      writeYRotScaleMat(this.gantryLaneRightInstanced, i, curve.lateralOffset, 0, z, c, s);
      this.gantrySigns[i].position.set(curve.lateralOffset, 7.82, z + 0.50);
      this.gantrySigns[i].rotation.y = rotY;
    }
    this.gantrySteelInstanced.instanceMatrix.needsUpdate = true;
    this.gantryLedInstanced.instanceMatrix.needsUpdate = true;
    this.gantryLaneLeftInstanced.instanceMatrix.needsUpdate = true;
    this.gantryLaneRightInstanced.instanceMatrix.needsUpdate = true;
  }

  /**
   * Builds realistic elevated-highway roadside infrastructure:
   * - Cross-street concrete box-girder highway overpasses with deck lamps & piers
   * - Intermittent glazed acoustic sound walls mounted atop the outer NJ barrier cap
   * - Retro-reflective 120 KM/H highway sign posts & orange emergency SOS call boxes
   * - Massive reinforced concrete viaduct T-piers supporting the elevated expressway deck
   */
  private buildRoadsideInfrastructure(
    concreteMat: THREE.Material,
    steelMat: THREE.Material,
  ): void {
    // 1. Cross-street concrete overpasses (positioned halfway between gantries forever)
    const overpassGeos = createOverpassBridgeGeometries(ROAD_WIDTH);
    const overpassConcGeo = this.track(overpassGeos.concreteGeo);
    const overpassSteelGeo = this.track(overpassGeos.steelGeo);
    const overpassLightGeo = this.track(overpassGeos.lightGeo);

    const overpassLightMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffe4b0,
        emissive: new THREE.Color(0xffb44c),
        emissiveIntensity: 3.1,
        roughness: 0.2,
      }),
    );

    this.overpassConcreteInstanced = new THREE.InstancedMesh(
      overpassConcGeo,
      concreteMat,
      OVERPASS_COUNT,
    );
    this.overpassSteelInstanced = new THREE.InstancedMesh(
      overpassSteelGeo,
      steelMat,
      OVERPASS_COUNT,
    );
    this.overpassLightInstanced = new THREE.InstancedMesh(
      overpassLightGeo,
      overpassLightMat,
      OVERPASS_COUNT,
    );
    for (const im of [
      this.overpassConcreteInstanced,
      this.overpassSteelInstanced,
      this.overpassLightInstanced,
    ]) {
      im.frustumCulled = false;
      this.group.add(im);
    }
    for (let i = 0; i < OVERPASS_COUNT; i++) {
      this.overpassZ[i] = -150.5 - i * OVERPASS_SPACING;
    }
    this.updateOverpassInstances();

    // 2. Intermittent glazed acoustic highway sound walls (4m bays in realistic runs with skyline gaps)
    const acousticGeos = createAcousticWallBayGeometries();
    const acousticFrameGeo = this.track(acousticGeos.frameGeo);
    const acousticPaneGeo = this.track(acousticGeos.paneGeo);

    const acousticGlassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x3b5876,
        transparent: true,
        opacity: 0.30,
        roughness: 0.09,
        metalness: 0.68,
        envMapIntensity: 2.1,
        depthWrite: false,
      }),
    );

    this.acousticFrameInstanced = new THREE.InstancedMesh(
      acousticFrameGeo,
      steelMat,
      ACOUSTIC_BAY_COUNT,
    );
    this.acousticGlassInstanced = new THREE.InstancedMesh(
      acousticPaneGeo,
      acousticGlassMat,
      ACOUSTIC_BAY_COUNT,
    );
    this.acousticFrameInstanced.frustumCulled = false;
    this.acousticGlassInstanced.frustumCulled = false;
    this.group.add(this.acousticFrameInstanced, this.acousticGlassInstanced);

    // Place 4 runs of 5-6 contiguous 4m bays per side across the 420m highway span (staggered L/R)
    const baysPerSide = ACOUSTIC_BAY_COUNT / 2;
    for (let s = 0; s < 2; s++) {
      const side: -1 | 1 = s === 0 ? -1 : 1;
      const sidePhase = s === 0 ? 0 : 48;
      for (let b = 0; b < baysPerSide; b++) {
        const cluster = Math.floor(b / 5);
        const withinCluster = b % 5;
        const z = 24 - sidePhase - cluster * 96 - withinCluster * 4.02;
        this.acousticMeta.push({ side, z, clusterNorm: (cluster % 4) / 4 });
      }
    }
    this.updateAcousticInstances();

    // 3. Roadside 120 KM/H highway signs & emergency SOS call boxes on outer maintenance catwalk
    const signGeos = createRoadsideSignPostGeometries();
    const signPostGeo = this.track(signGeos.postGeo);
    const signBoardGeo = this.track(signGeos.signBoardGeo);
    const signSosGeo = this.track(signGeos.sosBoxGeo);

    const roadsideSignMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xdbe3ec,
        map: this.textures.roadsideSignMap,
        emissive: new THREE.Color(0x3a4a5e),
        emissiveMap: this.textures.roadsideSignMap,
        emissiveIntensity: 0.24,
        roughness: 0.34,
        metalness: 0.24,
      }),
    );
    const sosBoxMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xd94f0a,
        emissive: new THREE.Color(0x7c2d12),
        emissiveIntensity: 0.36,
        roughness: 0.38,
        metalness: 0.32,
      }),
    );

    this.signPostInstanced = new THREE.InstancedMesh(signPostGeo, steelMat, SIGN_POST_COUNT);
    this.signBoardInstanced = new THREE.InstancedMesh(
      signBoardGeo,
      roadsideSignMat,
      SIGN_POST_COUNT,
    );
    this.signSosInstanced = new THREE.InstancedMesh(signSosGeo, sosBoxMat, SIGN_POST_COUNT);
    for (const im of [this.signPostInstanced, this.signBoardInstanced, this.signSosInstanced]) {
      im.frustumCulled = false;
      this.group.add(im);
    }
    for (let i = 0; i < SIGN_POST_COUNT; i++) {
      this.signZ[i] = 10 - i * 31;
    }
    this.updateSignPostInstances();

    // 4. Reinforced concrete elevated viaduct T-piers dropping into the lower city grid
    const pierGeo = this.track(createViaductPierGeometry());
    this.viaductPiersInstanced = new THREE.InstancedMesh(pierGeo, concreteMat, PIER_ROWS * 2);
    this.viaductPiersInstanced.frustumCulled = false;
    this.group.add(this.viaductPiersInstanced);
    this.updatePierInstances();
  }

  private updateOverpassInstances(): void {
    for (let i = 0; i < OVERPASS_COUNT; i++) {
      const z = this.overpassZ[i];
      const curve = sampleHighwayCurvature(this.currentDistanceMeters - z, _curveScratch);
      const rotY = -curve.curvature * 0.015;
      const c = Math.cos(rotY);
      const s = Math.sin(rotY);
      writeYRotScaleMat(this.overpassConcreteInstanced, i, curve.lateralOffset, 0, z, c, s);
      writeYRotScaleMat(this.overpassSteelInstanced, i, curve.lateralOffset, 0, z, c, s);
      writeYRotScaleMat(this.overpassLightInstanced, i, curve.lateralOffset, 0, z, c, s);
    }
    this.overpassConcreteInstanced.instanceMatrix.needsUpdate = true;
    this.overpassSteelInstanced.instanceMatrix.needsUpdate = true;
    this.overpassLightInstanced.instanceMatrix.needsUpdate = true;
  }

  private updateAcousticInstances(): void {
    const wallXOffset = ROAD_HALF_WIDTH + 0.84;
    const coverage = this.activeStyle.acousticWallCoverage;
    let activeIdx = 0;
    if (coverage > 0) {
      for (let i = 0; i < this.acousticMeta.length; i++) {
        const m = this.acousticMeta[i];
        if (m.clusterNorm > coverage) continue;
        const curve = sampleHighwayCurvature(this.currentDistanceMeters - m.z, _curveScratch);
        const rotY = -curve.curvature * 0.015;
        const c = Math.cos(rotY);
        const s = Math.sin(rotY);
        const x = curve.lateralOffset + m.side * wallXOffset;
        writeYRotScaleMat(this.acousticFrameInstanced, activeIdx, x, 1.04, m.z, c, s);
        writeYRotScaleMat(this.acousticGlassInstanced, activeIdx, x, 1.04, m.z, c, s);
        activeIdx++;
      }
    }
    this.acousticFrameInstanced.count = activeIdx;
    this.acousticGlassInstanced.count = activeIdx;
    if (activeIdx > 0) {
      this.acousticFrameInstanced.instanceMatrix.needsUpdate = true;
      this.acousticGlassInstanced.instanceMatrix.needsUpdate = true;
    }
  }

  private updateSignPostInstances(): void {
    const signXOffset = ROAD_HALF_WIDTH + 1.56;
    for (let i = 0; i < SIGN_POST_COUNT; i++) {
      const z = this.signZ[i];
      const side = i % 2 === 0 ? -1 : 1;
      const curve = sampleHighwayCurvature(this.currentDistanceMeters - z, _curveScratch);
      const rotY = -curve.curvature * 0.015;
      const c = Math.cos(rotY);
      const s = Math.sin(rotY);
      const x = curve.lateralOffset + side * signXOffset;
      writeYRotScaleMat(this.signPostInstanced, i, x, 0.22, z, c, s);
      writeYRotScaleMat(this.signBoardInstanced, i, x, 0.22, z, c, s);
      writeYRotScaleMat(this.signSosInstanced, i, x, 0.22, z, c, s);
    }
    this.signPostInstanced.instanceMatrix.needsUpdate = true;
    this.signBoardInstanced.instanceMatrix.needsUpdate = true;
    this.signSosInstanced.instanceMatrix.needsUpdate = true;
  }

  private updatePierInstances(): void {
    const pierX = ROAD_HALF_WIDTH + 0.85;
    let idx = 0;
    for (let r = 0; r < PIER_ROWS; r++) {
      const z = 32 - r * PIER_SPACING + this.pierScroll;
      const curve = sampleHighwayCurvature(this.currentDistanceMeters - z, _curveScratch);
      const rotY = -curve.curvature * 0.015;
      const c = Math.cos(rotY);
      const s = Math.sin(rotY);
      writeYRotScaleMat(this.viaductPiersInstanced, idx++, -pierX + curve.lateralOffset, -1.0, z, c, s);
      writeYRotScaleMat(this.viaductPiersInstanced, idx++, pierX + curve.lateralOffset, -1.0, z, c, s);
    }
    this.viaductPiersInstanced.instanceMatrix.needsUpdate = true;
  }

  /**
   * Builds location-exclusive 3D architectural landmarks pre-allocated in InstancedMesh pools:
   * - Suspension Bridge Pylon Spans & Catenary Cables (`bridge` biome)
   * - Petrochemical Refinery Silo Clusters & Flare Stacks (`industrial` biome)
   * - Orbital Skyway Aerodynamic Portal Arches (`skyline` biome)
   */
  private buildLocationLandmarks(steelMat: THREE.Material): void {
    // 1. Suspension Bridge Pylon Spans + Catenary Cables
    const bridgeSpanGeos = createBridgeSuspensionSpanGeometries(ROAD_WIDTH, BRIDGE_SPAN_SPACING);
    const bridgeTowerGeo = this.track(bridgeSpanGeos.towerGeo);
    const bridgeCableGeo = this.track(bridgeSpanGeos.cableGeo);
    const bridgeLightGeo = this.track(bridgeSpanGeos.lightGeo);

    this.bridgeTowerMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1c314a,
        map: this.textures.steelMap,
        emissive: new THREE.Color(0x1c314a),
        emissiveIntensity: 0.22,
        roughness: 0.38,
        metalness: 0.68,
        envMapIntensity: 1.6,
      }),
    );
    this.bridgeCableMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x7ab4e8,
        emissive: new THREE.Color(0x1f4978),
        emissiveIntensity: 0.42,
        roughness: 0.34,
        metalness: 0.82,
        envMapIntensity: 1.8,
      }),
    );
    this.bridgeSpanLightMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: new THREE.Color(0x38bdf8),
        emissiveIntensity: 1.85,
        roughness: 0.16,
      }),
    );

    this.bridgeTowerInstanced = new THREE.InstancedMesh(
      bridgeTowerGeo,
      this.bridgeTowerMat,
      BRIDGE_SPAN_COUNT,
    );
    this.bridgeCableInstanced = new THREE.InstancedMesh(
      bridgeCableGeo,
      this.bridgeCableMat,
      BRIDGE_SPAN_COUNT,
    );
    this.bridgeLightInstanced = new THREE.InstancedMesh(
      bridgeLightGeo,
      this.bridgeSpanLightMat,
      BRIDGE_SPAN_COUNT,
    );
    for (const im of [
      this.bridgeTowerInstanced,
      this.bridgeCableInstanced,
      this.bridgeLightInstanced,
    ]) {
      im.frustumCulled = false;
      im.visible = false;
      this.group.add(im);
    }
    for (let i = 0; i < BRIDGE_SPAN_COUNT; i++) {
      this.bridgeSpanZ[i] = -28 - i * BRIDGE_SPAN_SPACING;
    }

    // 2. Industrial Petrochemical Silos & Refinery Flare Stacks
    const siloGeos = createIndustrialSiloClusterGeometries();
    const siloTankGeo = this.track(siloGeos.tankGeo);
    const siloStackGeo = this.track(siloGeos.stackGeo);
    const siloBeaconGeo = this.track(siloGeos.beaconGeo);

    const siloTankMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x7c8a99,
        map: this.textures.steelMap,
        emissive: new THREE.Color(0x281c14),
        emissiveIntensity: 0.32,
        roughness: 0.36,
        metalness: 0.72,
        envMapIntensity: 1.55,
      }),
    );
    const siloStackMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x262930,
        roughness: 0.68,
        metalness: 0.56,
      }),
    );
    const siloBeaconMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      }),
    );

    this.siloTankInstanced = new THREE.InstancedMesh(siloTankGeo, siloTankMat, SILO_COUNT);
    this.siloStackInstanced = new THREE.InstancedMesh(siloStackGeo, siloStackMat, SILO_COUNT);
    this.siloBeaconInstanced = new THREE.InstancedMesh(siloBeaconGeo, siloBeaconMat, SILO_COUNT);
    for (const im of [
      this.siloTankInstanced,
      this.siloStackInstanced,
      this.siloBeaconInstanced,
    ]) {
      im.frustumCulled = false;
      im.visible = false;
      this.group.add(im);
    }
    for (let i = 0; i < SILO_COUNT; i++) {
      const side: -1 | 1 = i % 2 === 0 ? 1 : -1;
      this.siloMeta.push({
        x: side * (ROAD_HALF_WIDTH + 26 + (i % 3) * 8),
        z: 18 - (i / SILO_COUNT) * SKYLINE_SPAN,
        side,
        scale: 0.9 + (i % 3) * 0.14,
        rotY: (i * 1.17) % (Math.PI * 2),
        beaconPhase: i * 0.9,
        slotNorm: (i * 0.37) % 1,
      });
    }

    // 3. Orbital Skyway Aerodynamic Portal Arches
    const skyArchGeos = createSkywayPortalArchGeometries(ROAD_WIDTH);
    const skyArchFrameGeo = this.track(skyArchGeos.frameGeo);
    const skyArchGlowGeo = this.track(skyArchGeos.glowGeo);

    this.skyArchGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: new THREE.Color(0x38bdf8),
        emissiveIntensity: 1.95,
        roughness: 0.14,
      }),
    );

    this.skyArchFrameInstanced = new THREE.InstancedMesh(
      skyArchFrameGeo,
      steelMat,
      SKY_ARCH_COUNT,
    );
    this.skyArchGlowInstanced = new THREE.InstancedMesh(
      skyArchGlowGeo,
      this.skyArchGlowMat,
      SKY_ARCH_COUNT,
    );
    for (const im of [this.skyArchFrameInstanced, this.skyArchGlowInstanced]) {
      im.frustumCulled = false;
      im.visible = false;
      this.group.add(im);
    }
    for (let i = 0; i < SKY_ARCH_COUNT; i++) {
      this.skyArchZ[i] = -24 - i * SKY_ARCH_SPACING;
    }
  }

  private updateBridgeSpanInstances(): void {
    for (let i = 0; i < BRIDGE_SPAN_COUNT; i++) {
      const z = this.bridgeSpanZ[i];
      const curve = sampleHighwayCurvature(this.currentDistanceMeters - z, _curveScratch);
      const rotY = -curve.curvature * 0.015;
      const c = Math.cos(rotY);
      const s = Math.sin(rotY);
      writeYRotScaleMat(this.bridgeTowerInstanced, i, curve.lateralOffset, 0, z, c, s);
      writeYRotScaleMat(this.bridgeCableInstanced, i, curve.lateralOffset, 0, z, c, s);
      writeYRotScaleMat(this.bridgeLightInstanced, i, curve.lateralOffset, 0, z, c, s);
    }
    this.bridgeTowerInstanced.instanceMatrix.needsUpdate = true;
    this.bridgeCableInstanced.instanceMatrix.needsUpdate = true;
    this.bridgeLightInstanced.instanceMatrix.needsUpdate = true;
  }

  private updateSkyArchInstances(): void {
    for (let i = 0; i < SKY_ARCH_COUNT; i++) {
      const z = this.skyArchZ[i];
      const curve = sampleHighwayCurvature(this.currentDistanceMeters - z, _curveScratch);
      const rotY = -curve.curvature * 0.015;
      const c = Math.cos(rotY);
      const s = Math.sin(rotY);
      writeYRotScaleMat(this.skyArchFrameInstanced, i, curve.lateralOffset, 0, z, c, s);
      writeYRotScaleMat(this.skyArchGlowInstanced, i, curve.lateralOffset, 0, z, c, s);
    }
    this.skyArchFrameInstanced.instanceMatrix.needsUpdate = true;
    this.skyArchGlowInstanced.instanceMatrix.needsUpdate = true;
  }

  /**
   * Builds the multi-layered realistic urban environment flanking the elevated expressway:
   * 1. Foreground wet nocturnal street trees rising along the lower boulevard
   * 2. Mid-ground 3-7 story retail & residential blocks with warm glowing storefronts & detailed rooftops
   * 3. Background multi-archetype glass & ribbed skyscrapers with steel-framed commercial LED billboards
   * 4. Waterfront industrial container gantry cranes & iconic diamond-pylon bay bridge landmark
   */
  private buildInstancedSkyline(steelMat: THREE.Material): void {
    // --- Layer 1: Roadside Urban Street Trees ---
    const treeGeos = createRoadsideTreeGeometries();
    const trunkGeo = this.track(treeGeos.trunkGeo);
    const foliageGeo = this.track(treeGeos.foliageGeo);

    const barkMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1e1712,
        roughness: 0.94,
        metalness: 0.03,
      }),
    );
    this.treeFoliageMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xc8dcd0,
        map: this.textures.treeFoliageMap,
        alphaTest: 0.38,
        side: THREE.DoubleSide,
        roughness: 0.48,
        metalness: 0.04,
        envMapIntensity: 0.68,
      }),
    );

    this.treeTrunksInstanced = new THREE.InstancedMesh(trunkGeo, barkMat, TREE_COUNT);
    this.treeFoliageInstanced = new THREE.InstancedMesh(foliageGeo, this.treeFoliageMat, TREE_COUNT);
    this.treeTrunksInstanced.frustumCulled = false;
    this.treeFoliageInstanced.frustumCulled = false;

    for (let i = 0; i < TREE_COUNT; i++) {
      const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
      const hashA = Math.abs(Math.sin(i * 19.31 + 0.7) * 43758.5453) % 1;
      const hashB = Math.abs(Math.sin(i * 63.71 + 3.2) * 28461.123) % 1;
      const hashC = Math.abs(Math.sin(i * 41.13 + 6.5) * 19532.771) % 1;
      const distOut = ROAD_HALF_WIDTH + 6.4 + hashA * 4.2;
      const scale = 0.84 + hashB * 0.36;
      this.treeMeta.push({
        x: side * distOut,
        z: 30 - (i / TREE_COUNT) * TREE_SPAN,
        scale,
        rotY: hashC * Math.PI * 2,
        side,
        slotNorm: hashA,
      });
      const shade = 0.72 + hashC * 0.36;
      _tempColor.setRGB(shade * 0.88, shade * 1.0, shade * 0.90);
      this.treeFoliageInstanced.setColorAt(i, _tempColor);
    }
    if (this.treeFoliageInstanced.instanceColor) {
      this.treeFoliageInstanced.instanceColor.needsUpdate = true;
    }
    this.group.add(this.treeTrunksInstanced, this.treeFoliageInstanced);

    // --- Layer 2: Mid-Rise Urban Storefront & Apartment Blocks (3-7 stories) ---
    const midriseGeos = createMidriseBuildingGeometries();
    const midriseFacadeGeo = this.track(midriseGeos.facadeGeo);
    const midriseRoofGeo = this.track(midriseGeos.roofGeo);

    this.midriseMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xcfd9e8,
        map: this.textures.midriseFacadeMap,
        normalMap: this.textures.midriseFacadeNormal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        emissive: new THREE.Color(0xdbe8f8),
        emissiveMap: this.textures.midriseFacadeMap,
        emissiveIntensity: 0.64,
        roughness: 0.62,
        metalness: 0.22,
        envMapIntensity: 0.9,
      }),
    );
    const roofDetailMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1b2230,
        roughness: 0.72,
        metalness: 0.38,
      }),
    );

    this.midriseFacadesInstanced = new THREE.InstancedMesh(
      midriseFacadeGeo,
      this.midriseMat,
      MIDRISE_COUNT,
    );
    this.midriseRoofsInstanced = new THREE.InstancedMesh(
      midriseRoofGeo,
      roofDetailMat,
      MIDRISE_COUNT,
    );
    this.midriseFacadesInstanced.frustumCulled = false;
    this.midriseRoofsInstanced.frustumCulled = false;

    for (let i = 0; i < MIDRISE_COUNT; i++) {
      const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
      const hashA = Math.abs(Math.sin(i * 23.17 + 2.1) * 43758.5453) % 1;
      const hashB = Math.abs(Math.sin(i * 51.83 + 5.4) * 28461.123) % 1;
      const hashC = Math.abs(Math.sin(i * 87.29 + 1.1) * 19532.771) % 1;
      const width = 10.5 + hashA * 9.5;
      const depth = 11.5 + hashB * 10.5;
      const height = 14.5 + hashC * 13.5;
      const distOut = ROAD_HALF_WIDTH + 14.8 + width * 0.5 + hashB * 7.5;

      this.midriseMeta.push({
        x: side * distOut,
        z: 36 - (i / MIDRISE_COUNT) * MIDRISE_SPAN,
        width,
        depth,
        height,
        side,
        rotY: hashA > 0.5 ? 0 : Math.PI * 0.5,
        slotNorm: hashB,
      });

      const warmShift = 0.86 + hashA * 0.26;
      _tempColor.setRGB(warmShift, 0.90 + hashC * 0.14, 0.88 + hashB * 0.18);
      this.midriseFacadesInstanced.setColorAt(i, _tempColor);
    }
    if (this.midriseFacadesInstanced.instanceColor) {
      this.midriseFacadesInstanced.instanceColor.needsUpdate = true;
    }
    this.group.add(this.midriseFacadesInstanced, this.midriseRoofsInstanced);

    // --- Layer 3: Multi-Archetype Background Skyscrapers (Stepped Glass + Ribbed Concrete) ---
    const glassTowerGeos = createSteppedGlassTowerGeometries();
    const ribbedTowerGeos = createRibbedTowerGeometries();
    const glassFacadeGeo = this.track(glassTowerGeos.facadeGeo);
    const glassDetailGeo = this.track(glassTowerGeos.detailGeo);
    const ribbedFacadeGeo = this.track(ribbedTowerGeos.facadeGeo);
    const ribbedDetailGeo = this.track(ribbedTowerGeos.detailGeo);

    this.glassTowerMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xaec8e8,
        map: this.textures.glassTowerMap,
        normalMap: this.textures.glassTowerNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        emissive: new THREE.Color(0xcce4ff),
        emissiveMap: this.textures.glassTowerMap,
        emissiveIntensity: 0.76,
        roughness: 0.24,
        metalness: 0.68,
        envMapIntensity: 1.85,
      }),
    );

    this.ribbedTowerMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x0b1220,
        map: this.textures.skylineWindowMap,
        emissive: new THREE.Color(0xdbe8fa),
        emissiveMap: this.textures.skylineWindowMap,
        emissiveIntensity: 0.74,
        roughness: 0.46,
        metalness: 0.38,
        envMapIntensity: 1.35,
      }),
    );

    const towerDetailMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x151c29,
        roughness: 0.56,
        metalness: 0.54,
        envMapIntensity: 1.15,
      }),
    );

    const beaconGeo = this.track(new THREE.SphereGeometry(0.58, 6, 5));
    const beaconMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const bbFrameGeo = this.track(createBillboardFrameGeometry());

    for (let i = 0; i < SKYLINE_COUNT; i++) {
      const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
      const hashA = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      const hashB = Math.abs(Math.sin(i * 78.233 + 1.4) * 28461.123) % 1;
      const hashC = Math.abs(Math.sin(i * 39.425 + 4.1) * 19532.771) % 1;
      const hashD = Math.abs(Math.sin(i * 91.17 + 7.7) * 14923.519) % 1;

      const isLandmark = i === 6 || i === 21 || i === 38;
      const archetype: 'glass' | 'ribbed' = hashA > 0.46 || isLandmark ? 'glass' : 'ribbed';

      const width = isLandmark ? 24 : 15 + hashA * 18;
      const depth = isLandmark ? 24 : 15 + hashB * 18;
      const height = isLandmark
        ? 155 + hashC * 42
        : hashC > 0.78
          ? 102 + hashC * 54
          : 44 + hashC * 62;
      const distOut = ROAD_HALF_WIDTH + 34 + width * 0.5 + hashB * 46;

      const hasBeacon = height > 74 || isLandmark;
      const hasBillboard = hashD > 0.56 && distOut < ROAD_HALF_WIDTH + 68;
      const bbQuad = i % 4;
      const bbW = Math.min(depth * 0.72, 13.5);
      const bbH = bbW * 0.62;
      const bbX = -side * (width * 0.5 + 0.35);
      const bbY = Math.min(height * 0.46, 36 + hashC * 18);

      this.skylineMeta.push({
        x: side * distOut,
        z: 42 - (i / SKYLINE_COUNT) * SKYLINE_SPAN,
        width,
        depth,
        height,
        side,
        archetype,
        hasBeacon,
        beaconPhase: hashD * Math.PI * 2,
        hasBillboard,
        bbQuad,
        bbX,
        bbY,
        bbH,
        bbW,
        isLandmark,
        slotNorm: isLandmark ? 0.05 : hashD,
      });
    }

    // Allocate full SKYLINE_COUNT capacity on every pool so procedural map hot-swaps never reallocate GPU buffers
    this.glassTowersInstanced = new THREE.InstancedMesh(
      glassFacadeGeo,
      this.glassTowerMat,
      SKYLINE_COUNT,
    );
    this.glassTowerDetailsInstanced = new THREE.InstancedMesh(
      glassDetailGeo,
      towerDetailMat,
      SKYLINE_COUNT,
    );
    this.ribbedTowersInstanced = new THREE.InstancedMesh(
      ribbedFacadeGeo,
      this.ribbedTowerMat,
      SKYLINE_COUNT,
    );
    this.ribbedTowerDetailsInstanced = new THREE.InstancedMesh(
      ribbedDetailGeo,
      towerDetailMat,
      SKYLINE_COUNT,
    );
    this.billboardFramesInstanced = new THREE.InstancedMesh(
      bbFrameGeo,
      steelMat,
      SKYLINE_COUNT,
    );
    this.skylineBeacons = new THREE.InstancedMesh(
      beaconGeo,
      beaconMat,
      SKYLINE_COUNT,
    );

    // 4 quadrant-sliced textured billboard face instanced meshes sharing ONE material & atlas texture
    const billboardFaceMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.billboardAtlasMap,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: this.textures.billboardAtlasMap,
        emissiveIntensity: 0.92,
        roughness: 0.24,
        metalness: 0.15,
      }),
    );
    const quadUvBounds: Array<[number, number, number, number]> = [
      [0.0, 0.5, 0.5, 1.0], // KAZE GT
      [0.5, 0.5, 1.0, 1.0], // AERO // 09
      [0.0, 0.0, 0.5, 0.5], // HORIZON
      [0.5, 0.0, 1.0, 0.5], // NEXUS
    ];
    for (let q = 0; q < 4; q++) {
      const [u0, v0, u1, v1] = quadUvBounds[q];
      const faceGeo = this.track(new THREE.PlaneGeometry(1, 1));
      const uvAttr = faceGeo.attributes.uv;
      for (let k = 0; k < uvAttr.count; k++) {
        const u = uvAttr.getX(k);
        const v = uvAttr.getY(k);
        uvAttr.setXY(k, u0 + u * (u1 - u0), v0 + v * (v1 - v0));
      }
      uvAttr.needsUpdate = true;
      faceGeo.rotateY(Math.PI / 2);
      faceGeo.translate(0.03, 0, 0);
      const im = new THREE.InstancedMesh(faceGeo, billboardFaceMat, SKYLINE_COUNT);
      im.frustumCulled = false;
      this.billboardFaceMeshes.push(im);
      this.group.add(im);
    }

    _tempColor.setRGB(1.9, 0.14, 0.14);
    for (let i = 0; i < SKYLINE_COUNT; i++) {
      this.skylineBeacons.setColorAt(i, _tempColor);
    }
    if (this.skylineBeacons.instanceColor) {
      this.skylineBeacons.instanceColor.needsUpdate = true;
    }

    for (const im of [
      this.glassTowersInstanced,
      this.glassTowerDetailsInstanced,
      this.ribbedTowersInstanced,
      this.ribbedTowerDetailsInstanced,
      this.billboardFramesInstanced,
      this.skylineBeacons,
    ]) {
      im.frustumCulled = false;
      this.group.add(im);
    }

    // --- Layer 4: Waterfront Industrial Container Gantry Cranes (revealed in industrial/harbor biomes) ---
    const craneGeo = this.track(createIndustrialCraneGeometry());
    const craneMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x9c3d1e,
        roughness: 0.58,
        metalness: 0.62,
        envMapIntensity: 1.15,
      }),
    );
    this.cranesInstanced = new THREE.InstancedMesh(craneGeo, craneMat, CRANE_COUNT);
    this.cranesInstanced.frustumCulled = false;
    this.cranesInstanced.visible = false;
    for (let i = 0; i < CRANE_COUNT; i++) {
      const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
      this.craneMeta.push({
        x: side * (ROAD_HALF_WIDTH + 34 + (i % 3) * 10),
        z: 20 - (i / CRANE_COUNT) * SKYLINE_SPAN,
        side,
        scale: 0.92 + (i % 3) * 0.14,
        yawOffset: 0,
        slotNorm: (i * 0.31) % 1,
      });
    }
    this.group.add(this.cranesInstanced);

    this.buildBridgeLandmark();
    this.updateSkylineInstances(0);
  }

  /**
   * Builds an iconic cable-stayed diamond-pylon bay bridge landmark centered at local origin
   * so each procedural map can place it on either coast of the bay and tint its steel/cables.
   */
  private buildBridgeLandmark(): void {
    const bridgeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x101828,
        roughness: 0.65,
        metalness: 0.58,
        emissive: new THREE.Color(0x102236),
        emissiveIntensity: 0.35,
      }),
    );
    this.distantBridgeMeshMat = bridgeMat;

    const cableMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x7ab4e8,
        transparent: true,
        opacity: 0.68,
      }),
    );
    this.distantBridgeCableMat = cableMat;

    const bridgeLightMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffcc44 }));

    const parts: THREE.BufferGeometry[] = [];
    const rawLeg = new THREE.BoxGeometry(3.2, 118, 3.8);
    const rawCross = new THREE.BoxGeometry(16, 3.2, 3.6);
    const rawDeck = new THREE.BoxGeometry(132, 2.8, 7.2);

    // Twin A-frame tapered towers (local space centered at x=0, z=0)
    for (const tx of [-36, 36]) {
      parts.push(
        bakeGeometry(rawLeg, tx - 4.2, 58, 0, 0, 0, -0.068),
        bakeGeometry(rawLeg, tx + 4.2, 58, 0, 0, 0, 0.068),
        bakeGeometry(rawCross, tx, 22, 0),
        bakeGeometry(rawCross, tx, 78, 0, 0, 0, 0, 0.62, 1, 1),
      );
    }
    parts.push(bakeGeometry(rawDeck, 0, 20, 0));
    rawLeg.dispose();
    rawCross.dispose();
    rawDeck.dispose();

    this.bridgeGroup.add(new THREE.Mesh(this.track(mergeStaticGeometries(parts)), bridgeMat));

    // Fan of real angled diagonal stay cables radiating from both pylon summits down to the deck
    const cableParts: THREE.BufferGeometry[] = [];
    const unitCyl = new THREE.CylinderGeometry(0.28, 0.28, 1, 5);
    const pTop = new THREE.Vector3();
    const pDeck = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const quat = new THREE.Quaternion();
    const mat4 = new THREE.Matrix4();

    for (const tx of [-36, 36]) {
      for (const side of [-1, 1]) {
        for (let c = 1; c <= 5; c++) {
          pTop.set(tx, 112 - c * 4.5, 0);
          pDeck.set(tx + side * (c * 6.8), 21.5, 0);
          const len = pTop.distanceTo(pDeck);
          mid.addVectors(pTop, pDeck).multiplyScalar(0.5);
          dir.subVectors(pTop, pDeck).normalize();
          quat.setFromUnitVectors(up, dir);
          const g = unitCyl.toNonIndexed();
          mat4.compose(mid, quat, new THREE.Vector3(1, len, 1));
          g.applyMatrix4(mat4);
          cableParts.push(g);
        }
      }
    }
    unitCyl.dispose();
    this.bridgeGroup.add(new THREE.Mesh(this.track(mergeStaticGeometries(cableParts)), cableMat));

    // Warm summit beacons
    const beaconGeo = this.track(new THREE.SphereGeometry(0.95, 6, 5));
    const topLight1 = new THREE.Mesh(beaconGeo, bridgeLightMat);
    topLight1.position.set(-36, 117, 0);
    const topLight2 = new THREE.Mesh(beaconGeo, bridgeLightMat);
    topLight2.position.set(36, 117, 0);
    this.bridgeGroup.add(topLight1, topLight2);
    this.bridgeGroup.position.set(this.distantBridgeOffsetX, 0, this.distantBridgeZ);
    this.group.add(this.bridgeGroup);
  }

  private buildInstancedCoins(): void {
    // Beveled minted-edge gold coin via Lathe / Cylinder + rim ring
    const coinGeo = this.track(new THREE.CylinderGeometry(0.36, 0.36, 0.085, 20));
    coinGeo.rotateX(Math.PI / 2);
    const coinMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffd700,
        emissive: new THREE.Color(0xd99508),
        emissiveIntensity: 1.55,
        metalness: 0.96,
        roughness: 0.10,
        envMapIntensity: 2.8,
      }),
    );
    this.coinMeshInstanced = new THREE.InstancedMesh(coinGeo, coinMat, 72);
    setDynamicInstanced(this.coinMeshInstanced);
    this.coinMeshInstanced.count = 0;
    this.coinMeshInstanced.visible = false;
    this.group.add(this.coinMeshInstanced);
  }

  /**
   * Continuous enclosed underground tunnel shell with chamfered ceiling, structural concrete ribs,
   * mounted jet ventilation fans, and sodium ceiling luminaires.
   */
  private buildContinuousTunnelEnclosure(): void {
    const TUNNEL_LENGTH = ROAD_LENGTH;
    const Z_SEGMENTS = 140;
    const tunnelDeckZ = -ROAD_LENGTH / 2 + 44;

    const wOut = ROAD_HALF_WIDTH + 1.25;
    const wCeil = ROAD_HALF_WIDTH - 1.2;
    const hWall = 5.2;
    const hCeil = 6.9;

    const rawLeftWall = new THREE.BoxGeometry(0.8, hWall, TUNNEL_LENGTH, 1, 1, Z_SEGMENTS);
    const rawRightWall = new THREE.BoxGeometry(0.8, hWall, TUNNEL_LENGTH, 1, 1, Z_SEGMENTS);
    const rawCeiling = new THREE.BoxGeometry(wCeil * 2 + 0.6, 0.8, TUNNEL_LENGTH, 1, 1, Z_SEGMENTS);

    const chamferW = Math.hypot(wOut - wCeil, hCeil - hWall);
    const chamferAngle = Math.atan2(hCeil - hWall, wOut - wCeil);
    const rawLeftChamfer = new THREE.BoxGeometry(chamferW + 0.4, 0.75, TUNNEL_LENGTH, 1, 1, Z_SEGMENTS);
    const rawRightChamfer = new THREE.BoxGeometry(chamferW + 0.4, 0.75, TUNNEL_LENGTH, 1, 1, Z_SEGMENTS);

    const mergedTunnelGeo = this.track(
      mergeStaticGeometries([
        bakeGeometry(rawLeftWall, -wOut, hWall * 0.5, tunnelDeckZ),
        bakeGeometry(rawRightWall, wOut, hWall * 0.5, tunnelDeckZ),
        bakeGeometry(rawCeiling, 0, hCeil, tunnelDeckZ),
        bakeGeometry(rawLeftChamfer, -(wOut + wCeil) * 0.5, (hWall + hCeil) * 0.5, tunnelDeckZ, 0, 0, -chamferAngle),
        bakeGeometry(rawRightChamfer, (wOut + wCeil) * 0.5, (hWall + hCeil) * 0.5, tunnelDeckZ, 0, 0, chamferAngle),
      ]),
    );
    rawLeftWall.dispose();
    rawRightWall.dispose();
    rawCeiling.dispose();
    rawLeftChamfer.dispose();
    rawRightChamfer.dispose();

    const tunnelMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x161b26,
        map: this.textures.concreteMap,
        roughnessMap: this.textures.concreteRoughness,
        normalMap: this.textures.concreteNormal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.84,
        metalness: 0.14,
      }),
    );
    this.tunnelWallMat = tunnelMat;

    this.tunnelShellMesh = new THREE.Mesh(mergedTunnelGeo, tunnelMat);
    this.tunnelCurveLut = buildCurveSliceLut(mergedTunnelGeo, 0);
    this.tunnelShellMesh.visible = false;
    this.group.add(this.tunnelShellMesh);

    // Structural concrete arch ribs + twin ceiling jet-ventilation turbine shrouds per tunnel bay!
    const LIGHT_SPANS = 18;
    const LIGHT_SPACING = 24;
    const rawRibWall = new THREE.BoxGeometry(0.45, 5.2, 0.65);
    const rawRibCeil = new THREE.BoxGeometry(wCeil * 2, 0.42, 0.65);
    const rawJetFan = new THREE.CylinderGeometry(0.46, 0.46, 1.85, 12, 1, true);
    rawJetFan.rotateX(Math.PI / 2);

    const mergedRib = this.track(
      mergeStaticGeometries([
        bakeGeometry(rawRibWall, -(wOut - 0.35), 2.6, 0),
        bakeGeometry(rawRibWall, wOut - 0.35, 2.6, 0),
        bakeGeometry(rawRibCeil, 0, 6.45, 0),
        bakeGeometry(rawJetFan, -3.2, 5.82, 4.5),
        bakeGeometry(rawJetFan, 3.2, 5.82, 4.5),
      ]),
    );
    rawRibWall.dispose();
    rawRibCeil.dispose();
    rawJetFan.dispose();

    const ribMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x222936,
        roughness: 0.62,
        metalness: 0.45,
      }),
    );
    this.tunnelRibInstanced = new THREE.InstancedMesh(mergedRib, ribMat, LIGHT_SPANS);
    this.tunnelRibInstanced.frustumCulled = false;
    this.tunnelRibInstanced.visible = false;
    this.group.add(this.tunnelRibInstanced);

    // Ceiling luminaire bars + side safety reflectors (tinted procedurally per tunnel district!)
    const rawAmberCeiling = new THREE.BoxGeometry(ROAD_WIDTH - 2.6, 0.14, 1.05);
    const rawLeftReflector = new THREE.BoxGeometry(0.12, 0.28, 1.45);
    const rawRightReflector = new THREE.BoxGeometry(0.12, 0.28, 1.45);

    const mergedLightFixture = this.track(
      mergeStaticGeometries([
        bakeGeometry(rawAmberCeiling, 0, 6.42, 0),
        bakeGeometry(rawLeftReflector, -(ROAD_HALF_WIDTH + 0.72), 1.55, 0),
        bakeGeometry(rawRightReflector, ROAD_HALF_WIDTH + 0.72, 1.55, 0),
      ]),
    );
    rawAmberCeiling.dispose();
    rawLeftReflector.dispose();
    rawRightReflector.dispose();

    const stripMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffbc58,
        emissive: new THREE.Color(0xff9412),
        emissiveIntensity: 3.6,
        roughness: 0.18,
      }),
    );
    this.tunnelStripMat = stripMat;

    this.tunnelLightInstanced = new THREE.InstancedMesh(mergedLightFixture, stripMat, LIGHT_SPANS);
    this.tunnelLightInstanced.frustumCulled = false;
    this.tunnelLightInstanced.visible = false;

    for (let i = 0; i < LIGHT_SPANS; i++) {
      this.tunnelLightZ[i] = 20 - i * LIGHT_SPACING;
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.set(0.001, 0.001, 0.001);
      this._dummy.updateMatrix();
      this.tunnelLightInstanced.setMatrixAt(i, this._dummy.matrix);
      this.tunnelRibInstanced.setMatrixAt(i, this._dummy.matrix);
    }
    this.tunnelLightInstanced.instanceMatrix.needsUpdate = true;
    this.tunnelRibInstanced.instanceMatrix.needsUpdate = true;
    this.group.add(this.tunnelLightInstanced);
  }

  /**
   * Hot-swaps the entire 3D highway world to a freshly generated ProceduralMapBlueprint
   * with zero WebGL shader recompiles or buffer leaks.
   */
  public applyProceduralMap(map: ProceduralMapBlueprint): void {
    this.activeMap = map;
    this.lastGantrySignKey = '';
    this.lastGantryCheckBucket = -1;
    this.lastGantrySeedKey = -1;
    this.lastMaterialStyle = null;

    // 1. Rebuild 360-degree distant horizon ridge with this map's unique mountain/skyline seed
    const oldHorizonGeo = this.horizonMesh.geometry;
    this.horizonMesh.geometry = createHorizonSilhouetteGeometry(345, 96, map.horizonProfileSeed);
    oldHorizonGeo.dispose();

    const layout = map.layout;

    // 2. Populate boulevard trees + seeded shade tints
    this.treeMeta = layout.trees.map((t) => ({
      x: t.x,
      z: t.z,
      scale: t.scale,
      rotY: t.rotY,
      side: t.side,
      slotNorm: t.slotNorm,
    }));
    for (let i = 0; i < layout.trees.length && i < TREE_COUNT; i++) {
      const shade = layout.trees[i].shade;
      _tempColor.setRGB(shade * 0.88, shade * 1.0, shade * 0.90);
      this.treeFoliageInstanced.setColorAt(i, _tempColor);
    }
    if (this.treeFoliageInstanced.instanceColor) {
      this.treeFoliageInstanced.instanceColor.needsUpdate = true;
    }

    // 3. Populate mid-rise storefronts / industrial warehouses + seeded facade tints
    this.midriseMeta = layout.midrises.map((m) => ({
      x: m.x,
      z: m.z,
      width: m.width,
      depth: m.depth,
      height: m.height,
      side: m.side,
      rotY: m.rotY,
      slotNorm: m.slotNorm,
    }));
    for (let i = 0; i < layout.midrises.length && i < MIDRISE_COUNT; i++) {
      const [r, g, b] = layout.midrises[i].tint;
      _tempColor.setRGB(r, g, b);
      this.midriseFacadesInstanced.setColorAt(i, _tempColor);
    }
    if (this.midriseFacadesInstanced.instanceColor) {
      this.midriseFacadesInstanced.instanceColor.needsUpdate = true;
    }

    // 4. Populate skyscrapers, billboards & aviation beacons
    this.skylineMeta = layout.skyline.map((s) => ({
      x: s.x,
      z: s.z,
      width: s.width,
      depth: s.depth,
      height: s.height,
      side: s.side,
      archetype: s.archetype,
      hasBeacon: s.hasBeacon,
      beaconPhase: s.beaconPhase,
      hasBillboard: s.hasBillboard,
      bbQuad: s.bbQuad,
      bbX: s.bbX,
      bbY: s.bbY,
      bbH: s.bbH,
      bbW: s.bbW,
      isLandmark: s.isLandmark,
      slotNorm: s.slotNorm,
    }));

    // 5. Populate industrial waterfront gantry cranes & petrochemical refinery silos
    this.craneMeta = layout.cranes.map((c) => ({
      x: c.x,
      z: c.z,
      side: c.side,
      scale: c.scale,
      yawOffset: c.yawOffset,
      slotNorm: c.slotNorm,
    }));
    this.siloMeta = layout.silos.map((s) => ({
      x: s.x,
      z: s.z,
      side: s.side,
      scale: s.scale,
      rotY: s.rotY,
      beaconPhase: s.beaconPhase,
      slotNorm: s.slotNorm,
    }));

    // 6. Populate acoustic walls, streetlamps, gantries, overpasses, signs, bridge spans & skyway arches
    this.acousticMeta = layout.acousticBays.map((b) => ({
      side: b.side,
      z: b.z,
      clusterNorm: b.clusterNorm,
    }));
    if (this.acousticMeta.length > 0) {
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < this.acousticMeta.length; i++) {
        const bz = this.acousticMeta[i].z;
        if (bz < minZ) minZ = bz;
        if (bz > maxZ) maxZ = bz;
      }
      this.acousticWrapSpan = Math.max(384, maxZ - minZ + 92);
    } else {
      this.acousticWrapSpan = 4 * 96;
    }
    this.lamps = layout.lamps.map((l) => ({ z: l.z, isWarm: l.isWarm }));
    for (let i = 0; i < GANTRY_COUNT; i++) {
      this.gantryZ[i] = layout.gantryZ[i] ?? -78 - i * GANTRY_SPACING;
    }
    for (let i = 0; i < OVERPASS_COUNT; i++) {
      this.overpassZ[i] = layout.overpassZ[i] ?? -150.5 - i * OVERPASS_SPACING;
    }
    for (let i = 0; i < SIGN_POST_COUNT; i++) {
      this.signZ[i] = layout.signZ[i] ?? 10 - i * 31;
    }
    for (let i = 0; i < BRIDGE_SPAN_COUNT; i++) {
      this.bridgeSpanZ[i] = layout.bridgeSpanZ[i] ?? -28 - i * BRIDGE_SPAN_SPACING;
    }
    for (let i = 0; i < SKY_ARCH_COUNT; i++) {
      this.skyArchZ[i] = layout.skyArchZ[i] ?? -24 - i * SKY_ARCH_SPACING;
    }

    this.distantBridgeOffsetX = layout.distantBridgeOffsetX;
    this.distantBridgeZ = layout.distantBridgeZ;
    this.bridgeGroup.position.set(this.distantBridgeOffsetX, 0, this.distantBridgeZ);

    // 7. Reset scrolling phase & immediately synchronize all 3D geometry & biome styling at distance = 0
    this.studScroll = 0;
    this.postScroll = 0;
    this.pierScroll = 0;
    this.currentDistanceMeters = 0;
    this.update(0, 0, 0, 0, 0);
  }

  /**
   * Returns the atmospheric fog/background color hex appropriate for the active location
   * (used by MidnightApexEngine to smoothly shift nocturnal atmosphere between districts).
   */
  public getTargetFogColorHex(): number {
    return this.activeStyle.fogTintHex;
  }

  /**
   * Repaints the overhead expressway gantry sign texture in-place whenever the active or next
   * procedural highway zone changes so highway signage always fits the exact route.
   */
  private syncGantrySignForDistance(distanceMeters: number): void {
    const seedKey = this.activeMap ? this.activeMap.seed : 0;
    const distBucket = Math.floor(distanceMeters / 25);
    if (distBucket === this.lastGantryCheckBucket && seedKey === this.lastGantrySeedKey) {
      return;
    }
    this.lastGantryCheckBucket = distBucket;
    this.lastGantrySeedKey = seedKey;

    const procZone = getProceduralZoneAtDistance(distanceMeters);
    const zone = procZone ?? getZoneAtDistance(distanceMeters);
    const next = getNextZoneAfterDistance(distanceMeters);
    const roundedKm = (Math.round(next.distanceRemainingKm * 2) / 2).toFixed(1);
    const key = `${seedKey}|${zone.name}|${next.zone.name}|${roundedKm}`;
    if (key === this.lastGantrySignKey) return;
    this.lastGantrySignKey = key;

    const img = this.textures.gantrySignMap.image;
    if (img instanceof HTMLCanvasElement) {
      const accentColor = procZone
        ? `#${procZone.style.accentHex.toString(16).padStart(6, '0')}`
        : '#b91c1c';
      paintGantrySignCanvas(img, {
        currentShield: procZone?.routeShield ?? 'W1',
        currentTitle: zone.name,
        currentSubtitle: `${procZone?.districtTag ?? 'EXPRESSWAY'}  ·  ${this.activeMap?.routeCode ?? 'NORTH'}`,
        nextShield: next.routeShield,
        nextTitle: next.zone.name,
        nextSubtitle: `AHEAD  ${roundedKm} KM`,
        accentHex: accentColor,
      });
      this.textures.gantrySignMap.needsUpdate = true;
    }
  }

  public updateCoins(coins: CoinEntity[], elapsedTime: number): void {
    const len = Math.min(coins.length, 72);
    let activeCount = 0;
    for (let i = 0; i < len; i++) {
      const c = coins[i];
      if (c.collected) continue;
      const bob = Math.sin(elapsedTime * 6.0 + c.id * 1.5) * 0.08;
      const latOffset = getHighwayLateralOffset(this.currentDistanceMeters - c.z);
      this._dummy.position.set(c.x + latOffset, 0.55 + bob, c.z);
      this._dummy.rotation.set(0, elapsedTime * 4.2 + c.id * 0.8, 0.12);
      this._dummy.scale.set(1, 1, 1);
      this._dummy.updateMatrix();
      this.coinMeshInstanced.setMatrixAt(activeCount++, this._dummy.matrix);
    }
    this.coinMeshInstanced.count = activeCount;
    this.coinMeshInstanced.visible = activeCount > 0;
    if (activeCount > 0) {
      this.coinMeshInstanced.instanceMatrix.needsUpdate = true;
    }
  }

  private updateSkylineInstances(elapsedTime: number): void {
    const style = this.activeStyle;
    const showOutdoor = !this.inTunnel;

    // 1. Update roadside boulevard trees (strictly culled to zero on bridges, industrial ports, tunnels & skyways)
    let treeCount = 0;
    if (showOutdoor && style.treeDensity > 0) {
      for (let i = 0; i < this.treeMeta.length; i++) {
        const t = this.treeMeta[i];
        if (t.slotNorm > style.treeDensity) continue;
        const latOffset = getHighwayLateralOffset(this.currentDistanceMeters - t.z);
        const c = Math.cos(t.rotY);
        const s = Math.sin(t.rotY);
        const x = t.x + latOffset;
        writeYRotScaleMat(this.treeTrunksInstanced, treeCount, x, -5.2, t.z, c, s, t.scale, t.scale, t.scale);
        writeYRotScaleMat(this.treeFoliageInstanced, treeCount, x, -5.2, t.z, c, s, t.scale, t.scale, t.scale);
        treeCount++;
      }
    }
    this.treeTrunksInstanced.count = treeCount;
    this.treeFoliageInstanced.count = treeCount;
    this.treeTrunksInstanced.visible = treeCount > 0;
    this.treeFoliageInstanced.visible = treeCount > 0;
    if (treeCount > 0) {
      this.treeTrunksInstanced.instanceMatrix.needsUpdate = true;
      this.treeFoliageInstanced.instanceMatrix.needsUpdate = true;
    }

    // 2. Update mid-rise urban storefront blocks OR flattened industrial warehouses
    let midCount = 0;
    if (showOutdoor && style.midriseDensity > 0) {
      const hMul = style.midriseIndustrial ? 0.56 : 1.0;
      const wMul = style.midriseIndustrial ? 1.24 : 1.0;
      const dMul = style.midriseIndustrial ? 1.15 : 1.0;
      for (let i = 0; i < this.midriseMeta.length; i++) {
        const mb = this.midriseMeta[i];
        if (mb.slotNorm > style.midriseDensity) continue;
        const latOffset = getHighwayLateralOffset(this.currentDistanceMeters - mb.z);
        const c = Math.cos(mb.rotY);
        const s = Math.sin(mb.rotY);
        const x = mb.x + latOffset;
        const sx = mb.width * wMul;
        const sy = mb.height * hMul;
        const sz = mb.depth * dMul;
        writeYRotScaleMat(this.midriseFacadesInstanced, midCount, x, -5.4, mb.z, c, s, sx, sy, sz);
        writeYRotScaleMat(this.midriseRoofsInstanced, midCount, x, -5.4, mb.z, c, s, sx, sy, sz);
        midCount++;
      }
    }
    this.midriseFacadesInstanced.count = midCount;
    this.midriseRoofsInstanced.count = midCount;
    this.midriseFacadesInstanced.visible = midCount > 0;
    this.midriseRoofsInstanced.visible = midCount > 0;
    if (midCount > 0) {
      this.midriseFacadesInstanced.instanceMatrix.needsUpdate = true;
      this.midriseRoofsInstanced.instanceMatrix.needsUpdate = true;
    }

    // 3. Update multi-archetype background skyscrapers, textured billboards & beacons with location filtering
    let glassCount = 0;
    let ribbedCount = 0;
    let beaconCount = 0;
    let bbCount = 0;
    let bbQ0 = 0;
    let bbQ1 = 0;
    let bbQ2 = 0;
    let bbQ3 = 0;

    const hasAsymmetry = Math.abs(style.sideAsymmetry) > 0.05;
    const preferredCoastSide: -1 | 1 = style.sideAsymmetry >= 0 ? 1 : -1;
    const oppositeKeepFactor = 1 - Math.abs(style.sideAsymmetry);

    if (showOutdoor && style.skyscraperDensity > 0) {
      for (let i = 0; i < this.skylineMeta.length; i++) {
        const m = this.skylineMeta[i];
        if (m.slotNorm > style.skyscraperDensity) continue;

        // On bridge coastlines, cull buildings on the open-bay water side so the ocean vista stays authentic
        if (hasAsymmetry && m.side !== preferredCoastSide) {
          if (m.slotNorm > style.skyscraperDensity * oppositeKeepFactor) continue;
        }

        const latOffset = getHighwayLateralOffset(this.currentDistanceMeters - m.z);
        const bldgX = m.x + m.side * style.skylineLateralPush + latOffset;
        const scaledHeight = m.height * style.skylineHeightScale;
        const baseY = style.skylineElevationY;

        // Enforce glassTowerRatio strictly (e.g. 0 glass towers in industrial refinery ports)
        let useGlass = false;
        if (style.glassTowerRatio <= 0.001) {
          useGlass = false;
        } else if (style.glassTowerRatio >= 0.99) {
          useGlass = true;
        } else {
          useGlass = m.archetype === 'glass' && m.slotNorm <= style.glassTowerRatio + 0.32;
        }

        if (useGlass && glassCount < SKYLINE_COUNT) {
          writeNoRotScaleMat(this.glassTowersInstanced, glassCount, bldgX, baseY, m.z, m.width, scaledHeight, m.depth);
          writeNoRotScaleMat(this.glassTowerDetailsInstanced, glassCount, bldgX, baseY, m.z, m.width, scaledHeight, m.depth);
          glassCount++;
        } else if (ribbedCount < SKYLINE_COUNT) {
          writeNoRotScaleMat(this.ribbedTowersInstanced, ribbedCount, bldgX, baseY, m.z, m.width, scaledHeight, m.depth);
          writeNoRotScaleMat(this.ribbedTowerDetailsInstanced, ribbedCount, bldgX, baseY, m.z, m.width, scaledHeight, m.depth);
          ribbedCount++;
        }

        if (m.hasBeacon && beaconCount < SKYLINE_COUNT) {
          const beaconY = (useGlass ? scaledHeight * 1.22 : scaledHeight * 1.05) + baseY;
          writeNoRotScaleMat(this.skylineBeacons, beaconCount, bldgX, beaconY, m.z, 1, 1, 1);

          const s = 0.5 + 0.5 * Math.sin(elapsedTime * 2.4 + m.beaconPhase);
          const pulse = 0.25 + 0.75 * s * s * s;
          _tempColor.setRGB(1.95 * pulse, 0.14 * pulse, 0.14 * pulse);
          this.skylineBeacons.setColorAt(beaconCount, _tempColor);
          beaconCount++;
        }

        if (
          style.billboardDensity > 0 &&
          m.hasBillboard &&
          m.slotNorm <= style.billboardDensity &&
          bbCount < SKYLINE_COUNT
        ) {
          const bbY = m.bbY * style.skylineHeightScale + (baseY + 6.0);
          const bbCos = m.side === -1 ? 1 : -1;
          writeYRotScaleMat(this.billboardFramesInstanced, bbCount, bldgX + m.bbX, bbY, m.z, bbCos, 0, 1.0, m.bbH, m.bbW);
          bbCount++;
          const q = m.bbQuad & 3;
          const qIdx = q === 0 ? bbQ0 : q === 1 ? bbQ1 : q === 2 ? bbQ2 : bbQ3;
          if (qIdx < SKYLINE_COUNT) {
            writeYRotScaleMat(this.billboardFaceMeshes[q], qIdx, bldgX + m.bbX, bbY, m.z, bbCos, 0, 1.0, m.bbH, m.bbW);
            if (q === 0) bbQ0++;
            else if (q === 1) bbQ1++;
            else if (q === 2) bbQ2++;
            else bbQ3++;
          }
        }
      }
    }

    this.glassTowersInstanced.count = glassCount;
    this.glassTowerDetailsInstanced.count = glassCount;
    this.glassTowersInstanced.visible = glassCount > 0;
    this.glassTowerDetailsInstanced.visible = glassCount > 0;
    if (glassCount > 0) {
      this.glassTowersInstanced.instanceMatrix.needsUpdate = true;
      this.glassTowerDetailsInstanced.instanceMatrix.needsUpdate = true;
    }

    this.ribbedTowersInstanced.count = ribbedCount;
    this.ribbedTowerDetailsInstanced.count = ribbedCount;
    this.ribbedTowersInstanced.visible = ribbedCount > 0;
    this.ribbedTowerDetailsInstanced.visible = ribbedCount > 0;
    if (ribbedCount > 0) {
      this.ribbedTowersInstanced.instanceMatrix.needsUpdate = true;
      this.ribbedTowerDetailsInstanced.instanceMatrix.needsUpdate = true;
    }

    this.billboardFramesInstanced.count = bbCount;
    this.billboardFramesInstanced.visible = bbCount > 0;
    if (bbCount > 0) {
      this.billboardFramesInstanced.instanceMatrix.needsUpdate = true;
    }
    for (let q = 0; q < this.billboardFaceMeshes.length; q++) {
      const fm = this.billboardFaceMeshes[q];
      const qCount = q === 0 ? bbQ0 : q === 1 ? bbQ1 : q === 2 ? bbQ2 : bbQ3;
      fm.count = qCount;
      fm.visible = qCount > 0;
      if (qCount > 0) {
        fm.instanceMatrix.needsUpdate = true;
      }
    }

    this.skylineBeacons.count = beaconCount;
    this.skylineBeacons.visible = beaconCount > 0;
    if (beaconCount > 0) {
      this.skylineBeacons.instanceMatrix.needsUpdate = true;
      if (this.skylineBeacons.instanceColor) {
        this.skylineBeacons.instanceColor.needsUpdate = true;
      }
    }

    // 4. Update waterfront industrial gantry cranes (industrial ports + optional distant bridge shoreline docks)
    let craneCount = 0;
    if (showOutdoor && style.craneDensity > 0) {
      const isBridgeCoast = style.groundMode === 'ocean';
      for (let i = 0; i < this.craneMeta.length; i++) {
        const c = this.craneMeta[i];
        if (c.slotNorm > style.craneDensity) continue;
        if (isBridgeCoast && hasAsymmetry && c.side !== preferredCoastSide) continue;
        const latOffset = getHighwayLateralOffset(this.currentDistanceMeters - c.z);
        const lateralPush = isBridgeCoast ? c.side * (style.skylineLateralPush * 0.72) : 0;
        const rotY = (c.side === -1 ? Math.PI : 0) + c.yawOffset;
        writeYRotScaleMat(
          this.cranesInstanced,
          craneCount,
          c.x + lateralPush + latOffset,
          -5.4,
          c.z,
          Math.cos(rotY),
          Math.sin(rotY),
          c.scale,
          c.scale,
          c.scale,
        );
        craneCount++;
      }
    }
    this.cranesInstanced.count = craneCount;
    this.cranesInstanced.visible = craneCount > 0;
    if (craneCount > 0) {
      this.cranesInstanced.instanceMatrix.needsUpdate = true;
    }

    // 5. Update petrochemical refinery storage silos & pulsing flare stacks (strictly industrial)
    let siloCount = 0;
    if (showOutdoor && style.siloDensity > 0) {
      for (let i = 0; i < this.siloMeta.length; i++) {
        const s = this.siloMeta[i];
        if (s.slotNorm > style.siloDensity) continue;
        const latOffset = getHighwayLateralOffset(this.currentDistanceMeters - s.z);
        const cosY = Math.cos(s.rotY);
        const sinY = Math.sin(s.rotY);
        const x = s.x + latOffset;
        writeYRotScaleMat(this.siloTankInstanced, siloCount, x, -5.4, s.z, cosY, sinY, s.scale, s.scale, s.scale);
        writeYRotScaleMat(this.siloStackInstanced, siloCount, x, -5.4, s.z, cosY, sinY, s.scale, s.scale, s.scale);
        writeYRotScaleMat(this.siloBeaconInstanced, siloCount, x, -5.4, s.z, cosY, sinY, s.scale, s.scale, s.scale);

        const flare = 0.55 + 0.45 * Math.sin(elapsedTime * 5.2 + s.beaconPhase);
        _tempColor.setRGB(1.8 * flare, 0.56 * flare, 0.12 * flare);
        this.siloBeaconInstanced.setColorAt(siloCount, _tempColor);
        siloCount++;
      }
    }
    this.siloTankInstanced.count = siloCount;
    this.siloStackInstanced.count = siloCount;
    this.siloBeaconInstanced.count = siloCount;
    this.siloTankInstanced.visible = siloCount > 0;
    this.siloStackInstanced.visible = siloCount > 0;
    this.siloBeaconInstanced.visible = siloCount > 0;
    if (siloCount > 0) {
      this.siloTankInstanced.instanceMatrix.needsUpdate = true;
      this.siloStackInstanced.instanceMatrix.needsUpdate = true;
      this.siloBeaconInstanced.instanceMatrix.needsUpdate = true;
      if (this.siloBeaconInstanced.instanceColor) {
        this.siloBeaconInstanced.instanceColor.needsUpdate = true;
      }
    }
  }

  private updateGuardPostInstances(): void {
    const xPos = ROAD_HALF_WIDTH + 0.16;
    const delinX = ROAD_HALF_WIDTH + 0.04;
    let idx = 0;
    for (let r = 0; r < GUARDPOST_ROWS; r++) {
      const z = 36 - r * GUARDPOST_SPACING + this.postScroll;
      const curve = sampleHighwayCurvature(this.currentDistanceMeters - z, _curveScratch);
      const rotY = -curve.curvature * 0.015;
      const c = Math.cos(rotY);
      const s = Math.sin(rotY);
      const lat = curve.lateralOffset;

      // Left post + amber delineator reflector
      writeYRotScaleMat(this.guardPostsInstanced, idx, -xPos + lat, 0.42, z, c, s);
      writeYRotScaleMat(this.delineatorsInstanced, idx++, -delinX + lat, 0.88, z, c, s);

      // Right post + red delineator reflector
      writeYRotScaleMat(this.guardPostsInstanced, idx, xPos + lat, 0.42, z, c, s);
      writeYRotScaleMat(this.delineatorsInstanced, idx++, delinX + lat, 0.88, z, c, s);
    }
    this.guardPostsInstanced.instanceMatrix.needsUpdate = true;
    this.delineatorsInstanced.instanceMatrix.needsUpdate = true;
  }

  private updateStudInstances(): void {
    let idx = 0;
    for (let r = 0; r < STUD_ROWS; r++) {
      const z = 32 - r * STUD_SPACING + this.studScroll;
      const curve = sampleHighwayCurvature(this.currentDistanceMeters - z, _curveScratch);
      const rotY = -curve.curvature * 0.015;
      const c = Math.cos(rotY);
      const s = Math.sin(rotY);
      const lat = curve.lateralOffset;

      for (let col = 0; col < STUD_XS.length; col++) {
        writeYRotScaleMat(this.studsInstanced, idx++, STUD_XS[col] + lat, 0.016, z, c, s);
      }
    }
    this.studsInstanced.instanceMatrix.needsUpdate = true;
  }

  public setSunset(val: number): void {
    this.sunsetVal = val;
    this.skyDomeMat.uniforms.uSunset.value = val;
    this.roadUniforms.uRainIntensity.value = 1 - val;
    this.roadMat.color.setRGB(
      1.0 + val * 0.10,
      0.98 + val * 0.01,
      1.0 - val * 0.14,
    );
    this.horizonMat.color.setRGB(
      0.028 + val * 0.11,
      0.048 + val * 0.032,
      0.098 - val * 0.01,
    );
    this.treeFoliageMat.color.setRGB(
      0.78 + val * 0.24,
      0.86 + val * 0.06,
      0.82 - val * 0.24,
    );
    this.glassTowerMat.emissiveIntensity = 0.76 - val * 0.34;
  }

  private lightningVal = 0;

  public setTrafficMode(mode: TrafficMode): void {
    if (this.trafficMode === mode) return;
    this.trafficMode = mode;
    this.roadMat.map = mode === 'two_way' ? this.textures.road.twoWayMap : this.textures.road.map;
    this.roadMat.needsUpdate = true;

    // Tint center cat's-eye road studs amber in two-way mode so the dividing line pops at 300+ km/h
    _tempColor.setHex(0xd8eeff);
    _tempColor2.setHex(0xffad38);
    let sIdx = 0;
    for (let r = 0; r < STUD_ROWS; r++) {
      for (let col = 0; col < STUD_XS.length; col++) {
        const isAmber = col === 0 || col === 4 || (mode === 'two_way' && col === 2);
        this.studsInstanced.setColorAt(sIdx++, isAmber ? _tempColor2 : _tempColor);
      }
    }
    if (this.studsInstanced.instanceColor) {
      this.studsInstanced.instanceColor.needsUpdate = true;
    }

    // Switch overhead gantry beacons over lanes 0-1 to warning amber in two-way oncoming mode
    if (this.gantryLaneLeftMat) {
      if (mode === 'two_way') {
        this.gantryLaneLeftMat.color.setHex(0xf59e0b);
        this.gantryLaneLeftMat.emissive.setHex(0xef4444);
      } else {
        this.gantryLaneLeftMat.color.setHex(0x34d399);
        this.gantryLaneLeftMat.emissive.setHex(0x10b981);
      }
    }
  }

  public setLightning(val: number): void {
    this.lightningVal = val;
    this.skyDomeMat.uniforms.uLightning.value = val;
  }

  public update(
    speedMs: number,
    dt: number,
    elapsedTime: number,
    overdriveIntensity: number,
    distanceMeters = 0,
  ): void {
    this.currentDistanceMeters = distanceMeters;
    const dz = speedMs * dt;

    // Resolve active procedural location & style FIRST so all geometry/materials stay 100% location-authentic
    const procZone = getProceduralZoneAtDistance(this.currentDistanceMeters);
    const zone = procZone ?? getZoneAtDistance(this.currentDistanceMeters);
    const biome = zone.biome;
    const style = procZone ? procZone.style : FALLBACK_BIOME_STYLES[biome];
    this.activeStyle = style;
    this.inTunnel = biome === 'tunnel';
    this.roadUniforms.uInTunnel.value = this.inTunnel ? 1 : 0;
    this.syncGantrySignForDistance(this.currentDistanceMeters);

    // 1. Scroll wet puddle asphalt, concrete & steel textures seamlessly
    this.roadScroll = (this.roadScroll + dz / (ROAD_LENGTH / 18)) % 1;
    this.textures.road.map.offset.y = -this.roadScroll;
    this.textures.road.twoWayMap.offset.y = -this.roadScroll;
    this.textures.road.roughnessMap.offset.y = -this.roadScroll;
    this.textures.road.normalMap.offset.y = -this.roadScroll;
    this.roadUniforms.uRainTime.value = elapsedTime;
    this.roadUniforms.uRoadScroll.value = this.roadScroll;

    this.concreteScroll = (this.concreteScroll + dz / 12.2) % 1;
    this.textures.concreteMap.offset.x = this.concreteScroll;
    this.textures.concreteRoughness.offset.x = this.concreteScroll;
    this.textures.concreteNormal.offset.x = this.concreteScroll;

    this.steelScroll = (this.steelScroll + dz / 9.2) % 1;
    this.textures.steelMap.offset.x = this.steelScroll;
    this.textures.steelRoughness.offset.x = this.steelScroll;
    this.textures.steelNormal.offset.x = this.steelScroll;

    // Scroll lower urban street-grid / bay water ground cleanly in sync with viaduct motion
    this.cityGroundScroll = (this.cityGroundScroll + dz / (ROAD_LENGTH / 18)) % 1;
    this.textures.cityGroundMap.offset.y = -this.cityGroundScroll;
    this.textures.cityGroundRoughness.offset.y = -this.cityGroundScroll;

    // 1b. Deform road asphalt, NJ concrete barriers, and W-beam guardrails along highway curve
    // Uses precomputed Z-slice LUTs (~141 scalar samples/mesh instead of ~28,842 per-vertex calls; 0 GC!)
    applyCurveSliceLut(this.roadGeo, this.roadCurveLut, this.currentDistanceMeters);
    applyCurveSliceLut(this.concreteMesh.geometry, this.concreteCurveLut, this.currentDistanceMeters);
    applyCurveSliceLut(this.railMesh.geometry, this.railCurveLut, this.currentDistanceMeters);
    if (this.inTunnel) {
      applyCurveSliceLut(this.tunnelShellMesh.geometry, this.tunnelCurveLut, this.currentDistanceMeters);
    }

    // 2. Scroll cat's-eye studs, guardrail posts, barrier delineators & viaduct piers
    this.studScroll = (this.studScroll + dz) % STUD_SPACING;
    this.updateStudInstances();

    this.postScroll = (this.postScroll + dz) % GUARDPOST_SPACING;
    this.updateGuardPostInstances();

    this.pierScroll = (this.pierScroll + dz) % PIER_SPACING;
    if (!this.inTunnel && style.groundMode !== 'abyss') {
      this.updatePierInstances();
    }

    // 3. Recycle curved cantilevered streetlamps & 2 pooled dynamic overhead PointLights
    const lampSpan = LAMP_COUNT * LAMP_SPACING;
    for (let i = 0; i < this.lamps.length; i++) {
      const lamp = this.lamps[i];
      lamp.z += dz;
      if (lamp.z > 32) {
        lamp.z -= lampSpan;
      }
    }
    if (!this.inTunnel) {
      this.updateLampInstances();
    }

    const lightSpan = 60;
    for (let k = 0; k < 2; k++) {
      let lz = this.overheadLightZ[k] + dz;
      if (lz > 14) lz -= lightSpan;
      this.overheadLightZ[k] = lz;

      const normZ = (lz + 46) / lightSpan;
      const fade = Math.max(0, Math.sin(Math.max(0, Math.min(1, normZ)) * Math.PI));
      const pl = this.overheadLampLights[k];
      const latOffset = getHighwayLateralOffset(this.currentDistanceMeters - lz);
      pl.position.set(latOffset, this.inTunnel ? 7.8 : 9.4, lz);
      if (this.inTunnel) {
        pl.color.setHex(style.tunnelLightHex);
        pl.intensity = 34.0 * fade;
      } else if (style.lampColorMode === 'warm_sodium') {
        pl.color.setHex(0xffa63d);
        pl.intensity = 38.0 * fade;
      } else if (style.lampColorMode === 'cyan_orbital') {
        pl.color.setHex(k === 0 ? 0x38bdf8 : 0x9cd8ff);
        pl.intensity = 35.0 * fade;
      } else if (style.lampColorMode === 'cool_led') {
        pl.color.setHex(0xb8ddff);
        pl.intensity = 34.0 * fade;
      } else {
        pl.color.setHex(k === 0 ? 0xffba55 : 0xb2daff);
        pl.intensity = (k === 0 ? 38.0 : 32.0) * fade;
      }
    }

    // 4. Recycle overhead space-frame gantries, cross-street overpasses, acoustic walls, signs & location landmarks
    const gantrySpan = GANTRY_COUNT * GANTRY_SPACING;
    for (let i = 0; i < GANTRY_COUNT; i++) {
      let z = this.gantryZ[i] + dz;
      if (z > 28) z -= gantrySpan;
      this.gantryZ[i] = z;
    }
    if (!this.inTunnel) {
      this.updateGantryInstances();
    }

    const overpassSpan = OVERPASS_COUNT * OVERPASS_SPACING;
    for (let i = 0; i < OVERPASS_COUNT; i++) {
      let z = this.overpassZ[i] + dz;
      if (z > 36) z -= overpassSpan;
      this.overpassZ[i] = z;
    }
    if (!this.inTunnel && style.overpassEnabled) {
      this.updateOverpassInstances();
    }

    const acousticSpan = this.acousticWrapSpan;
    for (let i = 0; i < this.acousticMeta.length; i++) {
      let z = this.acousticMeta[i].z + dz;
      if (z > 34) z -= acousticSpan;
      this.acousticMeta[i].z = z;
    }
    if (!this.inTunnel) {
      this.updateAcousticInstances();
    }

    const signSpan = SIGN_POST_COUNT * 31;
    for (let i = 0; i < SIGN_POST_COUNT; i++) {
      let z = this.signZ[i] + dz;
      if (z > 30) z -= signSpan;
      this.signZ[i] = z;
    }
    if (!this.inTunnel) {
      this.updateSignPostInstances();
    }

    // Location-exclusive landmark 1: Suspension Bridge Pylon Spans & Catenary Cables
    const bridgeSpanTotal = BRIDGE_SPAN_COUNT * BRIDGE_SPAN_SPACING;
    for (let i = 0; i < BRIDGE_SPAN_COUNT; i++) {
      let z = this.bridgeSpanZ[i] + dz;
      if (z > BRIDGE_SPAN_SPACING * 0.65) z -= bridgeSpanTotal;
      this.bridgeSpanZ[i] = z;
    }
    if (style.suspensionSpansEnabled && !this.inTunnel) {
      this.updateBridgeSpanInstances();
    }

    // Location-exclusive landmark 2: Orbital Skyway Aerodynamic Portal Arches
    const skyArchTotal = SKY_ARCH_COUNT * SKY_ARCH_SPACING;
    for (let i = 0; i < SKY_ARCH_COUNT; i++) {
      let z = this.skyArchZ[i] + dz;
      if (z > 30) z -= skyArchTotal;
      this.skyArchZ[i] = z;
    }
    if (style.skyArchesEnabled && !this.inTunnel) {
      this.updateSkyArchInstances();
    }

    // 5. Tunnel enclosure & outdoor lighting switches
    const LIGHT_SPANS = 18;
    const LIGHT_SPACING = Math.max(16, style.tunnelBaySpacing || 24);
    const lightSpanTotal = LIGHT_SPANS * LIGHT_SPACING;

    if (this.inTunnel) {
      if (Math.abs(this.activeTunnelBaySpacing - LIGHT_SPACING) > 0.25) {
        this.activeTunnelBaySpacing = LIGHT_SPACING;
        for (let i = 0; i < LIGHT_SPANS; i++) {
          this.tunnelLightZ[i] = 20 - i * LIGHT_SPACING;
        }
      }
      this.tunnelWallMat.color.setHex(style.tunnelWallHex);
      this.tunnelStripMat.color.setHex(style.tunnelLightHex);
      this.tunnelStripMat.emissive.setHex(style.tunnelLightHex);

      this.tunnelShellMesh.visible = true;
      this.tunnelLightInstanced.visible = true;
      this.tunnelRibInstanced.visible = true;
      this.skyDomeMesh.visible = false;
      this.horizonMesh.visible = false;
      this.lampSteelInstanced.visible = false;
      this.lampHousingInstanced.visible = false;
      this.lampWarmLensInstanced.visible = false;
      this.lampCoolLensInstanced.visible = false;
      this.lampWarmConeInstanced.visible = false;
      this.lampCoolConeInstanced.visible = false;
      this.lampWarmPoolInstanced.visible = false;
      this.lampCoolPoolInstanced.visible = false;

      for (let i = 0; i < LIGHT_SPANS; i++) {
        let z = this.tunnelLightZ[i] + dz;
        if (z > 24) z -= lightSpanTotal;
        this.tunnelLightZ[i] = z;

        const curve = sampleHighwayCurvature(this.currentDistanceMeters - z, _curveScratch);
        const rotY = -curve.curvature * 0.015;
        const c = Math.cos(rotY);
        const s = Math.sin(rotY);
        writeYRotScaleMat(this.tunnelLightInstanced, i, curve.lateralOffset, 0, z, c, s);
        writeYRotScaleMat(this.tunnelRibInstanced, i, curve.lateralOffset, 0, z, c, s);
      }
      this.tunnelLightInstanced.instanceMatrix.needsUpdate = true;
      this.tunnelRibInstanced.instanceMatrix.needsUpdate = true;
    } else {
      this.tunnelShellMesh.visible = false;
      this.tunnelLightInstanced.visible = false;
      this.tunnelRibInstanced.visible = false;
      this.skyDomeMesh.visible = true;
      this.horizonMesh.visible = true;
      this.lampSteelInstanced.visible = true;
      this.lampHousingInstanced.visible = true;
      this.lampWarmLensInstanced.visible = this.lampWarmLensInstanced.count > 0;
      this.lampCoolLensInstanced.visible = this.lampCoolLensInstanced.count > 0;
      this.lampWarmConeInstanced.visible = this.lampWarmConeInstanced.count > 0;
      this.lampCoolConeInstanced.visible = this.lampCoolConeInstanced.count > 0;
      this.lampWarmPoolInstanced.visible = this.lampWarmPoolInstanced.count > 0;
      this.lampCoolPoolInstanced.visible = this.lampCoolPoolInstanced.count > 0;
    }

    // 6. Strict location-authentic infrastructure visibility & bespoke material palettes
    const showOutdoor = !this.inTunnel;
    const showOverpasses = showOutdoor && style.overpassEnabled;
    const showAcoustic = showOutdoor && style.acousticWallCoverage > 0 && this.acousticFrameInstanced.count > 0;
    const showBridgeSpans = showOutdoor && style.suspensionSpansEnabled;
    const showSkyArches = showOutdoor && style.skyArchesEnabled;

    this.bridgeGroup.visible = showOutdoor && style.distantBridgeVisible;
    this.gantrySteelInstanced.visible = showOutdoor;
    this.gantryLedInstanced.visible = showOutdoor;
    this.gantryLaneLeftInstanced.visible = showOutdoor;
    this.gantryLaneRightInstanced.visible = showOutdoor;
    for (let i = 0; i < this.gantrySigns.length; i++) {
      this.gantrySigns[i].visible = showOutdoor;
    }
    this.overpassConcreteInstanced.visible = showOverpasses;
    this.overpassSteelInstanced.visible = showOverpasses;
    this.overpassLightInstanced.visible = showOverpasses;
    this.acousticFrameInstanced.visible = showAcoustic;
    this.acousticGlassInstanced.visible = showAcoustic;
    this.signPostInstanced.visible = showOutdoor;
    this.signBoardInstanced.visible = showOutdoor;
    this.signSosInstanced.visible = showOutdoor;
    this.viaductPiersInstanced.visible = showOutdoor && style.groundMode !== 'abyss';

    this.bridgeTowerInstanced.visible = showBridgeSpans;
    this.bridgeCableInstanced.visible = showBridgeSpans;
    this.bridgeLightInstanced.visible = showBridgeSpans;
    this.skyArchFrameInstanced.visible = showSkyArches;
    this.skyArchGlowInstanced.visible = showSkyArches;

    // Apply biome/district material palette only when biome, style, or sunset state changes
    if (
      this.lastMaterialBiome !== biome ||
      this.lastMaterialStyle !== style ||
      this.lastMaterialSunset !== this.sunsetVal
    ) {
      this.lastMaterialBiome = biome;
      this.lastMaterialStyle = style;
      this.lastMaterialSunset = this.sunsetVal;

      if (style.lampColorMode === 'cyan_orbital') {
        this.coolLensMat.color.setHex(0xd8f6ff);
        this.coolLensMat.emissive.setHex(0x38bdf8);
        this.coolConeMat.uniforms.uColor.value.setHex(0x28b8ff);
        this.coolRoadPoolMat.color.setHex(0x28b8ff);
      } else {
        this.coolLensMat.color.setHex(0xf2f8ff);
        this.coolLensMat.emissive.setHex(0xbce0ff);
        this.coolConeMat.uniforms.uColor.value.setHex(0x96ceff);
        this.coolRoadPoolMat.color.setHex(0x96ceff);
      }

      // Tint suspension bridge & orbital skyway materials to match this procedural district's colorway
      this.bridgeTowerMat.color.setHex(style.bridgePaintHex);
      this.bridgeTowerMat.emissive.setHex(style.bridgePaintHex);
      this.bridgeCableMat.color.setHex(style.bridgeCableHex);
      this.bridgeSpanLightMat.color.setHex(style.accentHex);
      this.bridgeSpanLightMat.emissive.setHex(style.accentHex);
      this.distantBridgeMeshMat.color.setHex(style.bridgePaintHex);
      this.distantBridgeCableMat.color.setHex(style.bridgeCableHex);
      this.skyArchGlowMat.color.setHex(style.skyArchGlowHex);
      this.skyArchGlowMat.emissive.setHex(style.skyArchGlowHex);

      // Location-authentic ground deck (Bay ocean mirror vs elevated skyline abyss vs port yard vs city streets)
      if (style.groundMode === 'ocean') {
        this.groundMesh.position.y = -5.4;
        this.groundMat.color.setHex(0x081a2e);
        this.groundMat.roughness = 0.14;
        this.groundMat.metalness = 0.62;
        this.groundMat.emissiveIntensity = 0.06;
      } else if (style.groundMode === 'abyss') {
        this.groundMesh.position.y = -34.0;
        this.groundMat.color.setHex(0x16243d);
        this.groundMat.roughness = 0.56;
        this.groundMat.metalness = 0.24;
        this.groundMat.emissiveIntensity = Math.max(0.18, 0.54 - this.sunsetVal * 0.18);
      } else if (style.groundMode === 'industrial') {
        this.groundMesh.position.y = -5.4;
        this.groundMat.color.setHex(0x3a3e48);
        this.groundMat.roughness = 0.62;
        this.groundMat.metalness = 0.24;
        this.groundMat.emissiveIntensity = 0.18;
      } else {
        this.groundMesh.position.y = -5.4;
        this.groundMat.color.setHex(0xffffff);
        this.groundMat.roughness = 0.72;
        this.groundMat.metalness = 0.14;
        this.groundMat.emissiveIntensity = Math.max(0.14, 0.42 - this.sunsetVal * 0.18);
      }

      // Location-authentic midrise storefronts vs dark industrial warehouses
      if (style.midriseIndustrial) {
        this.midriseMat.color.setHex(0x3c4250);
        this.midriseMat.emissive.setHex(0xff9b4a);
        this.midriseMat.emissiveIntensity = Math.max(0.12, 0.28 - this.sunsetVal * 0.10);
      } else {
        this.midriseMat.color.setHex(0xffffff);
        this.midriseMat.emissive.setHex(0xffffff);
        this.midriseMat.emissiveIntensity = Math.max(0.22, 0.56 - this.sunsetVal * 0.26);
      }

      // Location-authentic tower facades & window illumination
      if (biome === 'industrial') {
        this.ribbedTowerMat.color.setHex(0x12161f);
        this.ribbedTowerMat.emissive.setHex(0xf97316);
        this.ribbedTowerMat.emissiveIntensity = 0.56;
        this.glassTowerMat.emissive.setHex(0xffc98a);
      } else if (biome === 'skyline') {
        this.ribbedTowerMat.color.setHex(0x081020);
        this.ribbedTowerMat.emissive.setHex(style.skyArchGlowHex);
        this.ribbedTowerMat.emissiveIntensity = 0.84;
        this.glassTowerMat.emissive.setHex(style.skyArchGlowHex);
      } else {
        this.ribbedTowerMat.color.setHex(0x0b1220);
        this.ribbedTowerMat.emissive.setHex(0xdbe8fa);
        this.ribbedTowerMat.emissiveIntensity = 0.74;
        this.glassTowerMat.emissive.setHex(0xffffff);
      }
    }

    // 7. Depth-layered parallax scrolling (trees 1.0x, midrises 0.92x, skyline/cranes/silos 0.62x)
    for (let i = 0; i < this.treeMeta.length; i++) {
      let z = this.treeMeta[i].z + dz;
      if (z > 36) z -= TREE_SPAN;
      this.treeMeta[i].z = z;
    }
    const midDz = dz * 0.92;
    for (let i = 0; i < this.midriseMeta.length; i++) {
      let z = this.midriseMeta[i].z + midDz;
      if (z > 44) z -= MIDRISE_SPAN;
      this.midriseMeta[i].z = z;
    }
    const cityDz = dz * 0.62;
    for (let i = 0; i < this.skylineMeta.length; i++) {
      let z = this.skylineMeta[i].z + cityDz;
      if (z > 55) z -= SKYLINE_SPAN;
      this.skylineMeta[i].z = z;
    }
    if (style.craneDensity > 0) {
      for (let i = 0; i < this.craneMeta.length; i++) {
        let z = this.craneMeta[i].z + cityDz;
        if (z > 55) z -= SKYLINE_SPAN;
        this.craneMeta[i].z = z;
      }
    }
    if (style.siloDensity > 0) {
      for (let i = 0; i < this.siloMeta.length; i++) {
        let z = this.siloMeta[i].z + cityDz;
        if (z > 55) z -= SKYLINE_SPAN;
        this.siloMeta[i].z = z;
      }
    }
    this.updateSkylineInstances(elapsedTime);

    if (this.bridgeGroup.visible) {
      const bridgeLat = getHighwayLateralOffset(this.currentDistanceMeters - this.distantBridgeZ);
      this.bridgeGroup.position.set(
        this.distantBridgeOffsetX + bridgeLat,
        0,
        this.distantBridgeZ,
      );
    }

    // Smoothly shift nocturnal atmospheric horizon glow toward the active district's palette
    _tempColor.setHex(style.skyGlowTintHex);
    const glowBlend = dt > 0 ? Math.min(1, dt * 2.8) : 1;
    (this.skyDomeMat.uniforms.uBiomeGlow.value as THREE.Color).lerp(_tempColor, glowBlend);

    this.skyDomeMat.uniforms.uOverdrive.value = overdriveIntensity;
    this.skyDomeMat.uniforms.uTime.value = elapsedTime;
    this.roadMat.envMapIntensity =
      Math.max(1.4, 2.4 - this.sunsetVal * 0.65) + overdriveIntensity * 0.45 + this.lightningVal * 1.4;
  }

  private buildSpeedTrapGate(steelMat: THREE.MeshStandardMaterial): void {
    const spanX = ROAD_HALF_WIDTH + 0.85;
    const rawPost = new THREE.BoxGeometry(0.46, 6.2, 0.52);
    const rawCross = new THREE.BoxGeometry(spanX * 2 + 0.9, 0.42, 0.56);
    const rawCamPod = new THREE.BoxGeometry(0.62, 0.36, 0.78);

    const frameGeo = this.track(
      mergeStaticGeometries([
        bakeGeometry(rawPost, -spanX, 3.1, 0),
        bakeGeometry(rawPost, spanX, 3.1, 0),
        bakeGeometry(rawCross, 0, 6.0, 0),
        bakeGeometry(rawCamPod, -3.6, 5.65, 0.25),
        bakeGeometry(rawCamPod, 3.6, 5.65, 0.25),
      ]),
    );
    rawPost.dispose();
    rawCross.dispose();
    rawCamPod.dispose();
    this.speedTrapGroup.add(new THREE.Mesh(frameGeo, steelMat));

    // Twin laser scan beams (wide glowing asphalt radar line + overhead light bar + vertical side lasers)
    const rawGroundLaser = new THREE.PlaneGeometry(ROAD_WIDTH + 0.8, 0.72);
    rawGroundLaser.rotateX(-Math.PI / 2);
    const rawTopLaser = new THREE.BoxGeometry(ROAD_WIDTH + 1.0, 0.24, 0.24);
    const rawSideLaser = new THREE.BoxGeometry(0.22, 5.7, 0.22);
    const rawCamLens = new THREE.BoxGeometry(0.42, 0.22, 0.16);
    const laserGeo = this.track(
      mergeStaticGeometries([
        bakeGeometry(rawGroundLaser, 0, 0.06, 0),
        bakeGeometry(rawTopLaser, 0, 5.72, 0.28),
        bakeGeometry(rawSideLaser, -(spanX - 0.28), 2.9, 0.26),
        bakeGeometry(rawSideLaser, spanX - 0.28, 2.9, 0.26),
        bakeGeometry(rawCamLens, -3.6, 5.65, 0.68),
        bakeGeometry(rawCamLens, 3.6, 5.65, 0.68),
      ]),
    );
    rawGroundLaser.dispose();
    rawTopLaser.dispose();
    rawSideLaser.dispose();
    rawCamLens.dispose();

    this.speedTrapBeamMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.speedTrapGroup.add(new THREE.Mesh(laserGeo, this.speedTrapBeamMat));

    // Camera strobe flash curtain when crossing the radar beam
    const flashGeo = this.track(new THREE.PlaneGeometry(ROAD_WIDTH + 1.4, 5.8));
    this.speedTrapFlashMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.speedTrapFlashMesh = new THREE.Mesh(flashGeo, this.speedTrapFlashMat);
    this.speedTrapFlashMesh.position.set(0, 2.9, 0.1);
    this.speedTrapGroup.add(this.speedTrapFlashMesh);

    this.speedTrapGroup.visible = false;
    this.group.add(this.speedTrapGroup);
  }

  public updateSpeedTrapGate(
    gateDistanceMeters: number,
    playerDistanceMeters: number,
    playerMeetsTarget: boolean,
    flashTimer: number,
    flashPassed: boolean,
    elapsedTime: number,
    visibleInState: boolean,
  ): void {
    if (!visibleInState) {
      this.speedTrapGroup.visible = false;
      return;
    }
    const z = -(gateDistanceMeters - playerDistanceMeters);
    if (z < -310 || z > 28) {
      this.speedTrapGroup.visible = false;
      return;
    }

    const curve = sampleHighwayCurvature(gateDistanceMeters, _curveScratch);
    this.speedTrapGroup.visible = true;
    this.speedTrapGroup.position.set(curve.lateralOffset, 0, z);
    this.speedTrapGroup.rotation.set(0, -curve.curvature * 0.015, 0);

    const pulse = 0.72 + 0.28 * Math.sin(elapsedTime * 11.0);
    if (flashTimer > 0) {
      this.speedTrapBeamMat.color.setHex(flashPassed ? 0x34d399 : 0xf43f5e);
      this.speedTrapBeamMat.opacity = 1.0;
      this.speedTrapFlashMesh.visible = true;
      this.speedTrapFlashMat.color.setHex(flashPassed ? 0xd1fae5 : 0xfda4af);
      this.speedTrapFlashMat.opacity = Math.min(0.65, flashTimer * 1.4);
    } else {
      this.speedTrapBeamMat.color.setHex(playerMeetsTarget ? 0x34d399 : 0x22d3ee);
      this.speedTrapBeamMat.opacity = 0.76 * pulse;
      this.speedTrapFlashMesh.visible = false;
    }
  }

  public isTunnelBiome(): boolean {
    return this.inTunnel;
  }

  public dispose(): void {
    this.horizonMesh.geometry.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
