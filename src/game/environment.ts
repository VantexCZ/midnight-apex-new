import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getHighwayCurvature, getZoneAtDistance } from './generator';
import { LANE_WIDTH, ROAD_HALF_WIDTH, ROAD_WIDTH } from './simulation';
import type { MaterialTextureLibrary } from './textures';
import type { CoinEntity } from './types';

const ROAD_LENGTH = 440;
const LAMP_COUNT = 14;
const LAMP_SPACING = 30;
const GANTRY_COUNT = 3;
const GANTRY_SPACING = 145;
const STUD_ROWS = 48;
const STUD_SPACING = 9;
const GUARDPOST_ROWS = 74;
const GUARDPOST_SPACING = 6;
const SKYLINE_COUNT = 64;
const SKYLINE_SPAN = 440;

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
  hasCrown: boolean;
  crownH: number;
  crownIdx: number;
  hasTrim: boolean;
  trimIdx: number;
  hasSpire: boolean;
  spireY: number;
  spireIdx: number;
  beaconIdx: number;
  beaconPhase: number;
  hasBillboard: boolean;
  bbIdx: number;
  bbX: number;
  bbY: number;
  bbH: number;
  bbW: number;
  hasFlicker: boolean;
  flickerPhase: number;
  flickerSpeed: number;
  isLandmark: boolean;
}

export class HighwayEnvironment {
  public readonly group = new THREE.Group();
  private textures: MaterialTextureLibrary;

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

  // Instanced overhead steel lattice gantries
  private gantrySteelInstanced!: THREE.InstancedMesh;
  private gantryLedInstanced!: THREE.InstancedMesh;
  private gantryLaneStatusInstanced!: THREE.InstancedMesh;
  private gantrySigns: THREE.Mesh[] = [];
  private gantryZ: Float32Array = new Float32Array(GANTRY_COUNT);

  // Instanced metropolitan skyline
  private skylineShafts!: THREE.InstancedMesh;
  private skylineCrowns!: THREE.InstancedMesh;
  private skylineSpires!: THREE.InstancedMesh;
  private skylineNeons!: THREE.InstancedMesh;
  private skylineBeacons!: THREE.InstancedMesh;
  private skylineMeta: SkylineInstanceMeta[] = [];
  private skylineBldgMat!: THREE.MeshStandardMaterial;

  // 2 pooled leapfrogging overhead PointLights
  private overheadLampLights: THREE.PointLight[] = [];
  private overheadLightZ: Float32Array = new Float32Array([-12, -42]);
  private lamps: LampState[] = [];
  private coinMeshInstanced!: THREE.InstancedMesh;
  private bridgeGroup = new THREE.Group();
  private currentDistanceMeters = 0;

  private studScroll = 0;
  private postScroll = 0;
  private roadScroll = 0;
  private concreteScroll = 0;
  private steelScroll = 0;
  private roadMat: THREE.MeshStandardMaterial;
  private roadUniforms = {
    uRainTime: { value: 0 },
    uRoadScroll: { value: 0 },
    uInTunnel: { value: 0 },
  };
  private roadGeo: THREE.PlaneGeometry;
  private roadBasePositions!: Float32Array;

  private concreteMat: THREE.MeshStandardMaterial;
  private concreteMesh!: THREE.Mesh;
  private concreteBasePositions!: Float32Array;

  private railMesh!: THREE.Mesh;
  private railBasePositions!: Float32Array;

  // Biome Tunnel continuous shell enclosure, structural ribs & scrolling lights
  private tunnelShellMesh!: THREE.Mesh;
  private tunnelShellBasePositions!: Float32Array;
  private tunnelLightInstanced!: THREE.InstancedMesh;
  private tunnelRibInstanced!: THREE.InstancedMesh;
  private tunnelLightZ = new Float32Array(18);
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

            // Layered nocturnal rain clouds catching urban skyglow
            vec2 cloudUv = vDir.xz / (max(0.09, y + 0.14)) * 1.4 + vec2(0.0, uTime * 0.014);
            float cloud = noise(cloudUv * 2.0) * 0.55 + noise(cloudUv * 4.6) * 0.30 + noise(cloudUv * 9.2) * 0.15;
            float cloudMask = smoothstep(0.03, 0.24, y) * (1.0 - smoothstep(0.38, 0.86, y));
            vec3 cloudTint = mix(vec3(0.068, 0.082, 0.122), vec3(0.26, 0.11, 0.05), uSunset);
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
            vec3 glowTintNight = mix(vec3(0.085, 0.052, 0.028), vec3(0.032, 0.052, 0.092), step(0.0, -vDir.x));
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
    this.roadBasePositions = new Float32Array(roadGeo.attributes.position.array);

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

      shader.fragmentShader =
        `
        uniform float uRainTime;
        uniform float uRoadScroll;
        uniform float uInTunnel;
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
        '#include <normal_fragment_maps>',
        `
        #include <normal_fragment_maps>
        #ifdef USE_ROUGHNESSMAP
          float puddleMask = smoothstep(0.24, 0.05, roughnessFactor) * (1.0 - uInTunnel);
          if (puddleMask > 0.01) {
            vec2 ripUv = vRoughnessMapUv * vec2(22.0, 26.0);
            vec2 rip = rainRippleGrad(ripUv, uRainTime) + rainRippleGrad(ripUv * 1.65 + 4.3, uRainTime * 1.18) * 0.65;
            normal = normalize(normal + vec3(rip.x, rip.y, 0.0) * 0.085 * puddleMask);
          }
        #endif
        `,
      );
    };
    this.roadMat.customProgramCacheKey = () => 'midnight-apex-wet-puddle-ripples-v1';

    const roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
    roadMesh.position.set(0, 0, -ROAD_LENGTH / 2 + 44);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    // Dark wet urban ground / harbor water plane extending beyond barriers
    const groundGeo = this.track(new THREE.PlaneGeometry(520, ROAD_LENGTH, 1, 140));
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x04070e,
        roughness: 0.78,
        metalness: 0.08,
        envMapIntensity: 0.45,
      }),
    );
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.set(0, -0.22, -ROAD_LENGTH / 2 + 44);
    this.group.add(groundMesh);

    // 3. Sculpted New Jersey Concrete Barriers + Corrugated W-Beam Steel Guardrails (2 draw calls!)
    const concreteMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.concreteMap,
        roughnessMap: textures.concreteRoughness,
        normalMap: textures.concreteNormal,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughness: 0.90,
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
        roughness: 0.38,
        metalness: 0.88,
        envMapIntensity: 1.65,
      }),
    );

    const deckZ = -ROAD_LENGTH / 2 + 44;

    // Authentic New Jersey highway barrier cross-section (angled base toe + sloped face + top cap)
    const rightNJProfile: Array<[number, number]> = [
      [0.0, 0.0],
      [0.86, 0.0],
      [0.86, 1.04],
      [0.44, 1.04],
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

    this.concreteBasePositions = new Float32Array(mergedConcreteGeo.attributes.position.array);
    this.railBasePositions = new Float32Array(mergedRailGeo.attributes.position.array);

    this.concreteMesh = new THREE.Mesh(mergedConcreteGeo, concreteMat);
    this.concreteMesh.receiveShadow = true;
    this.railMesh = new THREE.Mesh(mergedRailGeo, steelMat);
    this.railMesh.receiveShadow = true;
    this.group.add(this.concreteMesh);
    this.group.add(this.railMesh);

    // 3b. Instanced Galvanized I-Beam Guardrail Support Posts + Retro-Reflective Barrier Delineators
    const postGeo = this.track(new THREE.BoxGeometry(0.11, 0.86, 0.11));
    this.guardPostsInstanced = new THREE.InstancedMesh(postGeo, steelMat, GUARDPOST_ROWS * 2);
    this.guardPostsInstanced.frustumCulled = false;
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
    this.delineatorsInstanced.frustumCulled = false;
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
    this.studsInstanced.frustumCulled = false;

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

    // 7. Instanced Metropolitan Architectural Skyline + Sculpted Cable-Stayed Bridge
    this.buildInstancedSkyline();

    // 8. Instanced Glowing Road Coins
    this.buildInstancedCoins();

    // 9. Continuous Ribbed Tunnel Enclosure & Ceiling Jet Ventilation Fans
    this.buildContinuousTunnelEnclosure();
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

    const totalUnits = LAMP_COUNT * 2;
    const halfUnits = LAMP_COUNT;

    this.lampSteelInstanced = new THREE.InstancedMesh(mergedLampSteel, steelMat, totalUnits);
    this.lampHousingInstanced = new THREE.InstancedMesh(mergedLampHousing, darkHousingMat, totalUnits);
    this.lampWarmLensInstanced = new THREE.InstancedMesh(lensGeo, amberLensMat, halfUnits);
    this.lampCoolLensInstanced = new THREE.InstancedMesh(lensGeo, coolLensMat, halfUnits);
    this.lampWarmConeInstanced = new THREE.InstancedMesh(coneGeo, amberConeMat, halfUnits);
    this.lampCoolConeInstanced = new THREE.InstancedMesh(coneGeo, coolConeMat, halfUnits);
    this.lampWarmPoolInstanced = new THREE.InstancedMesh(roadGlowGeo, amberRoadPoolMat, halfUnits);
    this.lampCoolPoolInstanced = new THREE.InstancedMesh(roadGlowGeo, coolRoadPoolMat, halfUnits);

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
      im.frustumCulled = false;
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

    for (let i = 0; i < LAMP_COUNT; i++) {
      const lamp = this.lamps[i];
      const curve = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - lamp.z));
      const curveRotY = -curve.curvature * 0.015;

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        this._dummy.position.set(curve.lateralOffset, 0, lamp.z);
        this._dummy.rotation.set(0, (sideIdx === 0 ? 0 : Math.PI) + curveRotY, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();

        this.lampSteelInstanced.setMatrixAt(allIdx, this._dummy.matrix);
        this.lampHousingInstanced.setMatrixAt(allIdx, this._dummy.matrix);
        allIdx++;

        if (lamp.isWarm) {
          this.lampWarmLensInstanced.setMatrixAt(warmIdx, this._dummy.matrix);
          this.lampWarmConeInstanced.setMatrixAt(warmIdx, this._dummy.matrix);
          this.lampWarmPoolInstanced.setMatrixAt(warmIdx, this._dummy.matrix);
          warmIdx++;
        } else {
          this.lampCoolLensInstanced.setMatrixAt(coolIdx, this._dummy.matrix);
          this.lampCoolConeInstanced.setMatrixAt(coolIdx, this._dummy.matrix);
          this.lampCoolPoolInstanced.setMatrixAt(coolIdx, this._dummy.matrix);
          coolIdx++;
        }
      }
    }

    this.lampSteelInstanced.instanceMatrix.needsUpdate = true;
    this.lampHousingInstanced.instanceMatrix.needsUpdate = true;
    this.lampWarmLensInstanced.instanceMatrix.needsUpdate = true;
    this.lampCoolLensInstanced.instanceMatrix.needsUpdate = true;
    this.lampWarmConeInstanced.instanceMatrix.needsUpdate = true;
    this.lampCoolConeInstanced.instanceMatrix.needsUpdate = true;
    this.lampWarmPoolInstanced.instanceMatrix.needsUpdate = true;
    this.lampCoolPoolInstanced.instanceMatrix.needsUpdate = true;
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

    // Glowing green LED lane-open status beacons centered over each of the 4 lanes
    const laneLampRaw = new THREE.BoxGeometry(0.55, 0.22, 0.10);
    const laneLampParts: THREE.BufferGeometry[] = [];
    for (let lane = 0; lane < 4; lane++) {
      const lx = -ROAD_HALF_WIDTH + LANE_WIDTH * (lane + 0.5);
      laneLampParts.push(bakeGeometry(laneLampRaw, lx, 6.45, 0.52));
    }
    laneLampRaw.dispose();
    const mergedLaneStatus = this.track(mergeStaticGeometries(laneLampParts));
    const laneStatusMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: new THREE.Color(0x10b981),
        emissiveIntensity: 2.8,
        roughness: 0.15,
      }),
    );
    this.gantryLaneStatusInstanced = new THREE.InstancedMesh(
      mergedLaneStatus,
      laneStatusMat,
      GANTRY_COUNT,
    );
    this.gantryLaneStatusInstanced.frustumCulled = false;
    this.group.add(this.gantryLaneStatusInstanced);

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
      this.gantryZ[i] = -95 - i * GANTRY_SPACING;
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
      const curve = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - z));
      this._dummy.position.set(curve.lateralOffset, 0, z);
      this._dummy.rotation.set(0, -curve.curvature * 0.015, 0);
      this._dummy.scale.set(1, 1, 1);
      this._dummy.updateMatrix();
      this.gantrySteelInstanced.setMatrixAt(i, this._dummy.matrix);
      this.gantryLedInstanced.setMatrixAt(i, this._dummy.matrix);
      this.gantryLaneStatusInstanced.setMatrixAt(i, this._dummy.matrix);
      this.gantrySigns[i].position.set(curve.lateralOffset, 7.82, z + 0.50);
      this.gantrySigns[i].rotation.y = -curve.curvature * 0.015;
    }
    this.gantrySteelInstanced.instanceMatrix.needsUpdate = true;
    this.gantryLedInstanced.instanceMatrix.needsUpdate = true;
    this.gantryLaneStatusInstanced.instanceMatrix.needsUpdate = true;
  }

  /**
   * Builds 64 multi-tiered architectural skyscrapers + iconic diamond-pylon suspension bridge.
   */
  private buildInstancedSkyline(): void {
    const bldgMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x070c16,
        map: this.textures.skylineWindowMap,
        emissive: new THREE.Color(0xdbe8fa),
        emissiveMap: this.textures.skylineWindowMap,
        emissiveIntensity: 0.78,
        roughness: 0.44,
        metalness: 0.42,
        envMapIntensity: 1.4,
      }),
    );
    this.skylineBldgMat = bldgMat;

    const penthouseMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x0b101d,
        roughness: 0.68,
        metalness: 0.45,
      }),
    );

    const neonMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const beaconMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffffff }));

    const unitBox = this.track(new THREE.BoxGeometry(1, 1, 1));
    const spireGeo = this.track(new THREE.CylinderGeometry(0.10, 0.30, 14, 6));
    const beaconGeo = this.track(new THREE.SphereGeometry(0.56, 6, 5));

    const billboardColors = [
      0x26b8ff, 0xff8a2b, 0x16c784, 0xe83354, 0xffc145,
      0xc44dff, 0xff3dab, 0x00e5cc, 0xff5533, 0x44aaff,
    ];

    let crownCount = 0;
    let spireCount = 0;
    let neonCount = 0;
    const neonColors: number[] = [];

    for (let i = 0; i < SKYLINE_COUNT; i++) {
      const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
      const hashA = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      const hashB = Math.abs(Math.sin(i * 78.233 + 1.4) * 28461.123) % 1;
      const hashC = Math.abs(Math.sin(i * 39.425 + 4.1) * 19532.771) % 1;
      const hashD = Math.abs(Math.sin(i * 91.17 + 7.7) * 14923.519) % 1;
      const hashE = Math.abs(Math.sin(i * 57.321 + 2.9) * 36812.447) % 1;

      const isLandmark = i === 8 || i === 24;
      const width = isLandmark ? 20 : 12 + hashA * 22;
      const depth = isLandmark ? 20 : 12 + hashB * 20;
      const height = isLandmark
        ? 172 + hashC * 38
        : hashC > 0.85
          ? 112 + hashC * 60
          : 22 + hashC * 92;
      const distOut = ROAD_HALF_WIDTH + 22 + hashB * 52;

      const hasCrown = height > 52;
      const crownH = hasCrown ? 7 + hashA * 11 : 0;
      const crownIdx = hasCrown ? crownCount++ : -1;

      const hasTrim = hasCrown && hashD > 0.28;
      const trimIdx = hasTrim ? neonCount++ : -1;
      if (hasTrim) neonColors.push(billboardColors[i % billboardColors.length]);

      const hasSpire = height > 54 || isLandmark;
      const spireY = height + (hasCrown ? crownH : 0);
      const spireIdx = hasSpire ? spireCount++ : -1;
      const beaconIdx = spireIdx;

      const hasBillboard = hashD > 0.40;
      const isVertical = hashA > 0.5;
      const bbW = isVertical ? 2.4 : Math.min(width * 0.56, 9.8);
      const bbH = isVertical ? Math.min(height * 0.28, 15.5) : 3.4;
      const bbX = -side * (width / 2 + 0.24);
      const bbY = height * (0.42 + hashC * 0.28);
      const bbIdx = hasBillboard ? neonCount++ : -1;
      if (hasBillboard) neonColors.push(billboardColors[(i + 2) % billboardColors.length]);

      const hasFlicker = hashE > 0.6;
      const flickerPhase = hashE * Math.PI * 6;
      const flickerSpeed = 0.4 + hashA * 1.6;

      this.skylineMeta.push({
        x: side * distOut,
        z: 40 - (i / SKYLINE_COUNT) * SKYLINE_SPAN,
        width,
        depth,
        height,
        side,
        hasCrown,
        crownH,
        crownIdx,
        hasTrim,
        trimIdx,
        hasSpire,
        spireY,
        spireIdx,
        beaconIdx,
        beaconPhase: hashD * Math.PI * 2,
        hasBillboard,
        bbIdx,
        bbX,
        bbY,
        bbH,
        bbW,
        hasFlicker,
        flickerPhase,
        flickerSpeed,
        isLandmark,
      });
    }

    this.skylineShafts = new THREE.InstancedMesh(unitBox, bldgMat, SKYLINE_COUNT);
    this.skylineCrowns = new THREE.InstancedMesh(unitBox, penthouseMat, Math.max(1, crownCount));
    this.skylineSpires = new THREE.InstancedMesh(spireGeo, penthouseMat, Math.max(1, spireCount));
    this.skylineNeons = new THREE.InstancedMesh(unitBox, neonMat, Math.max(1, neonCount));
    this.skylineBeacons = new THREE.InstancedMesh(beaconGeo, beaconMat, Math.max(1, spireCount));

    for (let i = 0; i < SKYLINE_COUNT; i++) {
      _tempColor.setRGB(1, 1, 1);
      this.skylineShafts.setColorAt(i, _tempColor);
    }
    if (this.skylineShafts.instanceColor) {
      this.skylineShafts.instanceColor.needsUpdate = true;
    }

    for (let i = 0; i < neonColors.length; i++) {
      _tempColor.setHex(neonColors[i]);
      this.skylineNeons.setColorAt(i, _tempColor);
    }
    if (this.skylineNeons.instanceColor) {
      this.skylineNeons.instanceColor.needsUpdate = true;
    }

    _tempColor.setRGB(1.9, 0.14, 0.14);
    for (let i = 0; i < Math.max(1, spireCount); i++) {
      this.skylineBeacons.setColorAt(i, _tempColor);
    }
    if (this.skylineBeacons.instanceColor) {
      this.skylineBeacons.instanceColor.needsUpdate = true;
    }

    const skylineMeshes = [
      this.skylineShafts,
      this.skylineCrowns,
      this.skylineSpires,
      this.skylineNeons,
      this.skylineBeacons,
    ];
    for (const im of skylineMeshes) {
      im.frustumCulled = false;
      this.group.add(im);
    }

    this.buildBridgeLandmark();
    this.updateSkylineInstances(0);
  }

  /**
   * Builds an iconic cable-stayed diamond-pylon bay bridge landmark with real taut angled stay cables
   * fanning from the pylon summits to the bridge deck and illuminated aviation beacons.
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
    const cableMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x7ab4e8,
        transparent: true,
        opacity: 0.68,
      }),
    );
    const bridgeLightMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffcc44 }));

    const bridgeX = ROAD_HALF_WIDTH + 92;
    const bridgeZ = -255;
    const parts: THREE.BufferGeometry[] = [];
    const rawLeg = new THREE.BoxGeometry(3.2, 118, 3.8);
    const rawCross = new THREE.BoxGeometry(16, 3.2, 3.6);
    const rawDeck = new THREE.BoxGeometry(132, 2.8, 7.2);

    // Twin A-frame tapered towers
    for (const tx of [bridgeX - 36, bridgeX + 36]) {
      parts.push(
        bakeGeometry(rawLeg, tx - 4.2, 58, bridgeZ, 0, 0, -0.068),
        bakeGeometry(rawLeg, tx + 4.2, 58, bridgeZ, 0, 0, 0.068),
        bakeGeometry(rawCross, tx, 22, bridgeZ),
        bakeGeometry(rawCross, tx, 78, bridgeZ, 0, 0, 0, 0.62, 1, 1),
      );
    }
    parts.push(bakeGeometry(rawDeck, bridgeX, 20, bridgeZ));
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

    for (const tx of [bridgeX - 36, bridgeX + 36]) {
      for (const side of [-1, 1]) {
        for (let c = 1; c <= 5; c++) {
          pTop.set(tx, 112 - c * 4.5, bridgeZ);
          pDeck.set(tx + side * (c * 6.8), 21.5, bridgeZ);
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

    // Warm summit beacons & deck luminaire dots
    const beaconGeo = this.track(new THREE.SphereGeometry(0.95, 6, 5));
    const topLight1 = new THREE.Mesh(beaconGeo, bridgeLightMat);
    topLight1.position.set(bridgeX - 36, 117, bridgeZ);
    const topLight2 = new THREE.Mesh(beaconGeo, bridgeLightMat);
    topLight2.position.set(bridgeX + 36, 117, bridgeZ);
    this.bridgeGroup.add(topLight1, topLight2);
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
    this.coinMeshInstanced.frustumCulled = false;
    for (let i = 0; i < 72; i++) {
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.set(0.001, 0.001, 0.001);
      this._dummy.updateMatrix();
      this.coinMeshInstanced.setMatrixAt(i, this._dummy.matrix);
    }
    this.coinMeshInstanced.instanceMatrix.needsUpdate = true;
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

    this.tunnelShellMesh = new THREE.Mesh(mergedTunnelGeo, tunnelMat);
    this.tunnelShellBasePositions = new Float32Array(mergedTunnelGeo.attributes.position.array);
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

    // Ceiling sodium luminaire bars + side safety reflectors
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

  public updateCoins(coins: CoinEntity[], elapsedTime: number): void {
    const count = Math.min(coins.length, 72);
    for (let i = 0; i < 72; i++) {
      if (i < count && !coins[i].collected) {
        const c = coins[i];
        const bob = Math.sin(elapsedTime * 6.0 + c.id * 1.5) * 0.08;
        const curve = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - c.z));
        this._dummy.position.set(c.x + curve.lateralOffset, 0.55 + bob, c.z);
        this._dummy.rotation.set(0, elapsedTime * 4.2 + c.id * 0.8, 0.12);
        this._dummy.scale.set(1, 1, 1);
      } else {
        this._dummy.position.set(0, -100, 0);
        this._dummy.scale.set(0.001, 0.001, 0.001);
      }
      this._dummy.updateMatrix();
      this.coinMeshInstanced.setMatrixAt(i, this._dummy.matrix);
    }
    this.coinMeshInstanced.instanceMatrix.needsUpdate = true;
  }

  private updateSkylineInstances(elapsedTime: number): void {
    this._dummy.rotation.set(0, 0, 0);

    for (let i = 0; i < SKYLINE_COUNT; i++) {
      const m = this.skylineMeta[i];
      const curve = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - m.z));
      const bldgX = m.x + curve.lateralOffset;

      this._dummy.position.set(bldgX, m.height * 0.5 - 8.0, m.z);
      this._dummy.scale.set(m.width, m.height + 8.0, m.depth);
      this._dummy.updateMatrix();
      this.skylineShafts.setMatrixAt(i, this._dummy.matrix);

      if (m.hasCrown) {
        this._dummy.position.set(bldgX, m.height + m.crownH * 0.5 - 0.5, m.z);
        this._dummy.scale.set(m.width * 0.68, m.crownH, m.depth * 0.68);
        this._dummy.updateMatrix();
        this.skylineCrowns.setMatrixAt(m.crownIdx, this._dummy.matrix);
      }

      if (m.hasTrim) {
        this._dummy.position.set(bldgX, m.height + m.crownH - 1.1, m.z);
        this._dummy.scale.set(m.width * 0.7, 0.45, m.depth * 0.7);
        this._dummy.updateMatrix();
        this.skylineNeons.setMatrixAt(m.trimIdx, this._dummy.matrix);
      }

      if (m.hasSpire) {
        this._dummy.position.set(bldgX, m.spireY + 6.5, m.z);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        this.skylineSpires.setMatrixAt(m.spireIdx, this._dummy.matrix);

        this._dummy.position.set(bldgX, m.spireY + 13.6, m.z);
        this._dummy.updateMatrix();
        this.skylineBeacons.setMatrixAt(m.beaconIdx, this._dummy.matrix);

        const s = 0.5 + 0.5 * Math.sin(elapsedTime * 2.4 + m.beaconPhase);
        const pulse = 0.25 + 0.75 * s * s * s;
        _tempColor.setRGB(1.95 * pulse, 0.14 * pulse, 0.14 * pulse);
        this.skylineBeacons.setColorAt(m.beaconIdx, _tempColor);
      }

      if (m.hasBillboard) {
        this._dummy.position.set(bldgX + m.bbX, m.bbY, m.z);
        this._dummy.scale.set(0.35, m.bbH, m.bbW);
        this._dummy.updateMatrix();
        this.skylineNeons.setMatrixAt(m.bbIdx, this._dummy.matrix);
      }
    }

    this.skylineShafts.instanceMatrix.needsUpdate = true;
    this.skylineCrowns.instanceMatrix.needsUpdate = true;
    this.skylineSpires.instanceMatrix.needsUpdate = true;
    this.skylineNeons.instanceMatrix.needsUpdate = true;
    this.skylineBeacons.instanceMatrix.needsUpdate = true;
    if (this.skylineBeacons.instanceColor) {
      this.skylineBeacons.instanceColor.needsUpdate = true;
    }
  }

  private updateGuardPostInstances(): void {
    this._dummy.scale.set(1, 1, 1);
    const xPos = ROAD_HALF_WIDTH + 0.16;
    let idx = 0;
    for (let r = 0; r < GUARDPOST_ROWS; r++) {
      const z = 36 - r * GUARDPOST_SPACING + this.postScroll;
      const curve = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - z));
      this._dummy.rotation.set(0, -curve.curvature * 0.015, 0);

      // Left post + amber delineator reflector
      this._dummy.position.set(-xPos + curve.lateralOffset, 0.42, z);
      this._dummy.updateMatrix();
      this.guardPostsInstanced.setMatrixAt(idx, this._dummy.matrix);
      this._dummy.position.set(-(ROAD_HALF_WIDTH + 0.04) + curve.lateralOffset, 0.88, z);
      this._dummy.updateMatrix();
      this.delineatorsInstanced.setMatrixAt(idx++, this._dummy.matrix);

      // Right post + red delineator reflector
      this._dummy.position.set(xPos + curve.lateralOffset, 0.42, z);
      this._dummy.updateMatrix();
      this.guardPostsInstanced.setMatrixAt(idx, this._dummy.matrix);
      this._dummy.position.set(ROAD_HALF_WIDTH + 0.04 + curve.lateralOffset, 0.88, z);
      this._dummy.updateMatrix();
      this.delineatorsInstanced.setMatrixAt(idx++, this._dummy.matrix);
    }
    this.guardPostsInstanced.instanceMatrix.needsUpdate = true;
    this.delineatorsInstanced.instanceMatrix.needsUpdate = true;
  }

  private updateStudInstances(): void {
    this._dummy.scale.set(1, 1, 1);
    let idx = 0;
    for (let r = 0; r < STUD_ROWS; r++) {
      const z = 32 - r * STUD_SPACING + this.studScroll;
      const curve = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - z));
      this._dummy.rotation.set(0, -curve.curvature * 0.015, 0);

      for (let c = 0; c < STUD_XS.length; c++) {
        this._dummy.position.set(STUD_XS[c] + curve.lateralOffset, 0.016, z);
        this._dummy.updateMatrix();
        this.studsInstanced.setMatrixAt(idx++, this._dummy.matrix);
      }
    }
    this.studsInstanced.instanceMatrix.needsUpdate = true;
  }

  public setSunset(val: number): void {
    this.skyDomeMat.uniforms.uSunset.value = val;
    this.roadMat.color.setRGB(
      1.0 + val * 0.10,
      0.98 + val * 0.01,
      1.0 - val * 0.14,
    );
  }

  private lightningVal = 0;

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

    // 1. Scroll wet puddle asphalt, concrete & steel textures seamlessly
    this.roadScroll = (this.roadScroll + dz / (ROAD_LENGTH / 18)) % 1;
    this.textures.road.map.offset.y = -this.roadScroll;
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

    // 1b. Deform road asphalt, NJ concrete barriers, and W-beam guardrails along highway curve
    const roadPos = this.roadGeo.attributes.position;
    const roadArr = roadPos.array as Float32Array;
    const roadBase = this.roadBasePositions;
    const roadDeckZ = -ROAD_LENGTH / 2 + 44;
    const roadVertexCount = roadPos.count;

    for (let v = 0; v < roadVertexCount; v++) {
      const idx = v * 3;
      const worldZ = roadDeckZ + roadBase[idx + 2];
      const c = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - worldZ));
      roadArr[idx] = roadBase[idx] + c.lateralOffset;
    }
    roadPos.needsUpdate = true;

    const concPos = this.concreteMesh.geometry.attributes.position;
    const concArr = concPos.array as Float32Array;
    const concBase = this.concreteBasePositions;
    for (let v = 0; v < concPos.count; v++) {
      const idx = v * 3;
      const c = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - concBase[idx + 2]));
      concArr[idx] = concBase[idx] + c.lateralOffset;
    }
    concPos.needsUpdate = true;

    const railPos = this.railMesh.geometry.attributes.position;
    const railArr = railPos.array as Float32Array;
    const railBase = this.railBasePositions;
    for (let v = 0; v < railPos.count; v++) {
      const idx = v * 3;
      const c = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - railBase[idx + 2]));
      railArr[idx] = railBase[idx] + c.lateralOffset;
    }
    railPos.needsUpdate = true;

    if (this.inTunnel) {
      const tunPos = this.tunnelShellMesh.geometry.attributes.position;
      const tunArr = tunPos.array as Float32Array;
      const tunBase = this.tunnelShellBasePositions;
      for (let v = 0; v < tunPos.count; v++) {
        const idx = v * 3;
        const c = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - tunBase[idx + 2]));
        tunArr[idx] = tunBase[idx] + c.lateralOffset;
      }
      tunPos.needsUpdate = true;
    }

    // 2. Scroll cat's-eye studs, guardrail posts & barrier delineators
    this.studScroll = (this.studScroll + dz) % STUD_SPACING;
    this.updateStudInstances();

    this.postScroll = (this.postScroll + dz) % GUARDPOST_SPACING;
    this.updateGuardPostInstances();

    // 3. Recycle curved cantilevered streetlamps & 2 pooled dynamic overhead PointLights
    const lampSpan = LAMP_COUNT * LAMP_SPACING;
    for (let i = 0; i < LAMP_COUNT; i++) {
      const lamp = this.lamps[i];
      lamp.z += dz;
      if (lamp.z > 32) {
        lamp.z -= lampSpan;
      }
    }
    this.updateLampInstances();

    const lightSpan = 60;
    for (let k = 0; k < 2; k++) {
      let lz = this.overheadLightZ[k] + dz;
      if (lz > 14) lz -= lightSpan;
      this.overheadLightZ[k] = lz;

      const normZ = (lz + 46) / lightSpan;
      const fade = Math.max(0, Math.sin(Math.max(0, Math.min(1, normZ)) * Math.PI));
      const pl = this.overheadLampLights[k];
      const lightCurve = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - lz));
      pl.position.set(lightCurve.lateralOffset, 9.4, lz);
      pl.color.setHex(k === 0 ? 0xffba55 : 0xb2daff);
      pl.intensity = (k === 0 ? 38.0 : 32.0) * fade;
    }

    // 4. Recycle overhead space-frame gantries
    const gantrySpan = GANTRY_COUNT * GANTRY_SPACING;
    for (let i = 0; i < GANTRY_COUNT; i++) {
      let z = this.gantryZ[i] + dz;
      if (z > 28) z -= gantrySpan;
      this.gantryZ[i] = z;
    }
    this.updateGantryInstances();

    // 5. Parallax-scroll metropolitan skyline & biome transitions
    const zone = getZoneAtDistance(this.currentDistanceMeters);
    const biome = zone.biome;
    this.inTunnel = biome === 'tunnel';
    this.roadUniforms.uInTunnel.value = this.inTunnel ? 1 : 0;

    const LIGHT_SPANS = 18;
    const LIGHT_SPACING = 24;
    const lightSpanTotal = LIGHT_SPANS * LIGHT_SPACING;

    if (this.inTunnel) {
      this.tunnelShellMesh.visible = true;
      this.tunnelLightInstanced.visible = true;
      this.tunnelRibInstanced.visible = true;
      this.skyDomeMesh.visible = false;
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

        const curve = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - z));
        this._dummy.position.set(curve.lateralOffset, 0, z);
        this._dummy.rotation.set(0, -curve.curvature * 0.015, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        this.tunnelLightInstanced.setMatrixAt(i, this._dummy.matrix);
        this.tunnelRibInstanced.setMatrixAt(i, this._dummy.matrix);
      }
      this.tunnelLightInstanced.instanceMatrix.needsUpdate = true;
      this.tunnelRibInstanced.instanceMatrix.needsUpdate = true;
    } else {
      this.tunnelShellMesh.visible = false;
      this.tunnelLightInstanced.visible = false;
      this.tunnelRibInstanced.visible = false;
      this.skyDomeMesh.visible = true;
      this.lampSteelInstanced.visible = true;
      this.lampHousingInstanced.visible = true;
      this.lampWarmLensInstanced.visible = true;
      this.lampCoolLensInstanced.visible = true;
      this.lampWarmConeInstanced.visible = true;
      this.lampCoolConeInstanced.visible = true;
      this.lampWarmPoolInstanced.visible = true;
      this.lampCoolPoolInstanced.visible = true;
    }

    const isBridge = biome === 'bridge';
    this.bridgeGroup.visible = isBridge || biome === 'metropolis';
    const showSkyline = biome !== 'tunnel';
    this.skylineShafts.visible = showSkyline && !isBridge;
    this.skylineCrowns.visible = showSkyline && !isBridge;
    this.skylineSpires.visible = showSkyline && !isBridge;
    this.skylineNeons.visible = showSkyline && !isBridge;
    this.skylineBeacons.visible = showSkyline && !isBridge;

    if (biome === 'industrial') {
      this.skylineBldgMat.color.setHex(0x0e1118);
      this.skylineBldgMat.emissive.setHex(0xf97316);
      this.skylineBldgMat.emissiveIntensity = 0.62;
    } else if (biome === 'skyline') {
      this.skylineBldgMat.color.setHex(0x050811);
      this.skylineBldgMat.emissive.setHex(0x38bdf8);
      this.skylineBldgMat.emissiveIntensity = 0.88;
    } else {
      this.skylineBldgMat.color.setHex(0x070c16);
      this.skylineBldgMat.emissive.setHex(0xdbe8fa);
      this.skylineBldgMat.emissiveIntensity = 0.78;
    }

    const cityDz = dz * 0.5;
    for (let i = 0; i < SKYLINE_COUNT; i++) {
      let z = this.skylineMeta[i].z + cityDz;
      if (z > 55) z -= SKYLINE_SPAN;
      this.skylineMeta[i].z = z;
    }
    this.updateSkylineInstances(elapsedTime);

    const bridgeCurve = getHighwayCurvature(Math.max(0, this.currentDistanceMeters + 255));
    this.bridgeGroup.position.x = bridgeCurve.lateralOffset;

    this.skyDomeMat.uniforms.uOverdrive.value = overdriveIntensity;
    this.skyDomeMat.uniforms.uTime.value = elapsedTime;
    this.roadMat.envMapIntensity = 2.4 + overdriveIntensity * 0.45 + this.lightningVal * 1.4;
  }

  public isTunnelBiome(): boolean {
    return this.inTunnel;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
