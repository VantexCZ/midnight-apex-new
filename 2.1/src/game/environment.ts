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
  // Strip extra attributes so mergeGeometries never fails on mismatch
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

  // Instanced highway props (slashing hundreds of draw calls down to single-digit batches!)
  private studsInstanced: THREE.InstancedMesh;
  private guardPostsInstanced: THREE.InstancedMesh;
  private lampSteelInstanced!: THREE.InstancedMesh;
  private lampHousingInstanced!: THREE.InstancedMesh;
  private lampWarmLensInstanced!: THREE.InstancedMesh;
  private lampCoolLensInstanced!: THREE.InstancedMesh;
  private lampWarmConeInstanced!: THREE.InstancedMesh;
  private lampCoolConeInstanced!: THREE.InstancedMesh;
  private lampWarmPoolInstanced!: THREE.InstancedMesh;
  private lampCoolPoolInstanced!: THREE.InstancedMesh;

  // Instanced overhead highway gantries
  private gantrySteelInstanced!: THREE.InstancedMesh;
  private gantryLedInstanced!: THREE.InstancedMesh;
  private gantrySigns: THREE.Mesh[] = [];
  private gantryZ: Float32Array = new Float32Array(GANTRY_COUNT);

  // Instanced living metropolitan skyline
  private skylineShafts!: THREE.InstancedMesh;
  private skylineCrowns!: THREE.InstancedMesh;
  private skylineSpires!: THREE.InstancedMesh;
  private skylineNeons!: THREE.InstancedMesh;
  private skylineBeacons!: THREE.InstancedMesh;
  private skylineMeta: SkylineInstanceMeta[] = [];
  private skylineBldgMat!: THREE.MeshStandardMaterial;

  // 2 pooled leapfrogging overhead PointLights (the ONLY dynamic point lights in the scene!)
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
  private roadGeo: THREE.PlaneGeometry;
  private roadBasePositions!: Float32Array;

  private concreteMat: THREE.MeshStandardMaterial;
  private concreteMesh!: THREE.Mesh;
  private concreteBasePositions!: Float32Array;

  private railMesh!: THREE.Mesh;
  private railBasePositions!: Float32Array;

  // Biome Tunnel continuous shell enclosure & scrolling lights
  private tunnelShellMesh!: THREE.Mesh;
  private tunnelShellBasePositions!: Float32Array;
  private tunnelLightInstanced!: THREE.InstancedMesh;
  private tunnelLightZ = new Float32Array(36);
  private skyDomeMesh!: THREE.Mesh;
  private inTunnel = false;

  private skyDomeMat: THREE.ShaderMaterial;
  private disposables: Array<{ dispose: () => void }> = [];

  private readonly _dummy = new THREE.Object3D();

  constructor(textures: MaterialTextureLibrary) {
    this.textures = textures;

    // 1. Atmospheric midnight sky dome with moody city-glow horizon mist & storm clouds
    const skyGeo = this.track(new THREE.SphereGeometry(420, 24, 16));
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

            // Night mode colors
            vec3 zenithNight = vec3(0.01, 0.018, 0.044);
            vec3 midNight = mix(vec3(0.02, 0.032, 0.065), vec3(0.038, 0.026, 0.075), uOverdrive);
            vec3 horizonNight = mix(vec3(0.012, 0.018, 0.036), vec3(0.035, 0.024, 0.045), uOverdrive);

            // Sunset mode colors
            vec3 zenithSunset = vec3(0.08, 0.04, 0.18);
            vec3 midSunset = vec3(0.52, 0.18, 0.08);
            vec3 horizonSunset = vec3(0.95, 0.42, 0.06);

            // Mix between night and sunset
            vec3 zenith = mix(zenithNight, zenithSunset, uSunset);
            vec3 mid = mix(midNight, midSunset, uSunset);
            vec3 horizon = mix(horizonNight, horizonSunset, uSunset);

            vec3 col = mix(horizon, mid, smoothstep(-0.02, 0.2, y));
            col = mix(col, zenith, smoothstep(0.18, 0.65, y));

            vec2 cloudUv = vDir.xz / (max(0.09, y + 0.14)) * 1.35 + vec2(0.0, uTime * 0.012);
            float cloud = noise(cloudUv * 2.1) * 0.6 + noise(cloudUv * 4.8) * 0.4;
            float cloudMask = smoothstep(0.03, 0.26, y) * (1.0 - smoothstep(0.36, 0.85, y));
            vec3 cloudTint = mix(vec3(0.06, 0.072, 0.108), vec3(0.18, 0.09, 0.03), uSunset);
            col += cloudTint * smoothstep(0.42, 0.84, cloud) * cloudMask;

            // Distant atmospheric storm sheet lightning illumination
            if (uLightning > 0.001) {
              float lSheet = noise(vDir.xz * 1.8 + vec2(uTime * 0.3, 0.0));
              vec3 lColor = mix(vec3(0.45, 0.58, 0.95), vec3(0.9, 0.95, 1.0), lSheet * 0.6);
              col += lColor * uLightning * smoothstep(0.04, 0.65, y) * (0.4 + 0.6 * cloud) * (1.0 - uSunset);
            }

            float cityGlow = exp(-abs(y - 0.02) * 22.0);
            float sideBias = smoothstep(0.18, 0.88, abs(vDir.x));
            vec3 glowTintNight = mix(vec3(0.06, 0.04, 0.025), vec3(0.025, 0.04, 0.07), step(0.0, -vDir.x));
            vec3 glowTintSunset = vec3(0.42, 0.22, 0.04);
            vec3 glowTint = mix(glowTintNight, glowTintSunset, uSunset);
            col += glowTint * cityGlow * (0.35 + sideBias * 0.65);

            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    );
    this.skyDomeMesh = new THREE.Mesh(skyGeo, this.skyDomeMat);
    this.group.add(this.skyDomeMesh);

    // 2. Wet asphalt deck driven cleanly by high-contrast 1024px puddle roughnessMap
    // Subdivided longitudinally with 140 segments for seamless highway curvature deformation!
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
        normalScale: new THREE.Vector2(0.36, 0.36),
        roughness: 1.0,
        metalness: 0.18,
        envMapIntensity: 2.4,
      }),
    );
    const roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
    roadMesh.position.set(0, 0, -ROAD_LENGTH / 2 + 44);
    this.group.add(roadMesh);

    // Dark wet urban ground embankments extending far beyond barriers
    const groundGeo = this.track(new THREE.PlaneGeometry(480, ROAD_LENGTH, 1, 140));
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x03050a,
        roughness: 0.9,
        metalness: 0.04,
      }),
    );
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.set(0, -0.18, -ROAD_LENGTH / 2 + 44);
    this.group.add(groundMesh);

    // 3. Merged Concrete Jersey Barriers + Curbs & Brushed Galvanized Steel Guardrails (2 draw calls total!)
    // Subdivided longitudinally (140 segments along Z) so barriers curve in exact lockstep with asphalt!
    const concreteMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.concreteMap,
        roughnessMap: textures.concreteRoughness,
        normalMap: textures.concreteNormal,
        normalScale: new THREE.Vector2(0.6, 0.6),
        roughness: 0.92,
        metalness: 0.05,
      }),
    );
    this.concreteMat = concreteMat;

    const steelMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.steelMap,
        roughnessMap: textures.steelRoughness,
        roughness: 0.42,
        metalness: 0.85,
        envMapIntensity: 1.45,
      }),
    );

    const rawBarrier = new THREE.BoxGeometry(0.72, 0.96, ROAD_LENGTH, 1, 1, 140);
    const rawCurb = new THREE.BoxGeometry(0.45, 0.22, ROAD_LENGTH, 1, 1, 140);
    const rawRail = new THREE.BoxGeometry(0.15, 0.26, ROAD_LENGTH, 1, 1, 140);
    const deckZ = -ROAD_LENGTH / 2 + 44;

    const concreteParts: THREE.BufferGeometry[] = [];
    const railParts: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      concreteParts.push(
        bakeGeometry(rawBarrier, side * (ROAD_HALF_WIDTH + 0.52), 0.48, deckZ),
        bakeGeometry(rawCurb, side * (ROAD_HALF_WIDTH + 0.18), 0.11, deckZ),
      );
      railParts.push(
        bakeGeometry(rawRail, side * (ROAD_HALF_WIDTH + 0.08), 0.74, deckZ),
      );
    }
    rawBarrier.dispose();
    rawCurb.dispose();
    rawRail.dispose();

    const mergedConcreteGeo = this.track(mergeStaticGeometries(concreteParts));
    const mergedRailGeo = this.track(mergeStaticGeometries(railParts));
    this.concreteBasePositions = new Float32Array(mergedConcreteGeo.attributes.position.array);
    this.railBasePositions = new Float32Array(mergedRailGeo.attributes.position.array);

    this.concreteMesh = new THREE.Mesh(mergedConcreteGeo, concreteMat);
    this.railMesh = new THREE.Mesh(mergedRailGeo, steelMat);
    this.group.add(this.concreteMesh);
    this.group.add(this.railMesh);

    // 3b. Instanced Galvanized Steel Guardrail Support Posts (1 draw call for all 148 posts!)
    const postGeo = this.track(new THREE.BoxGeometry(0.12, 0.84, 0.12));
    this.guardPostsInstanced = new THREE.InstancedMesh(postGeo, steelMat, GUARDPOST_ROWS * 2);
    this.guardPostsInstanced.frustumCulled = false;
    this.group.add(this.guardPostsInstanced);
    this.updateGuardPostInstances();

    // 4. Instanced Reflective Cat's-Eye Road Studs (1 draw call for all 240 studs!)
    const studGeo = this.track(new THREE.BoxGeometry(0.095, 0.022, 0.18));
    const studMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0xd2e8ff),
        emissiveIntensity: 1.35,
        roughness: 0.22,
      }),
    );
    const totalStuds = STUD_ROWS * STUD_XS.length;
    this.studsInstanced = new THREE.InstancedMesh(studGeo, studMat, totalStuds);
    this.studsInstanced.frustumCulled = false;

    const whiteCol = new THREE.Color(0xd6ebff);
    const amberCol = new THREE.Color(0xffaa38);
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

    // 5. Instanced Metal Cobra-Head Streetlamps + 2 Leapfrogging Dynamic Overhead PointLights
    this.buildInstancedStreetLamps(steelMat);

    // 6. Instanced Overhead Steel-Truss Highway Gantries
    this.buildInstancedGantries(steelMat);

    // 7. Instanced Metropolitan Skyline (5 draw calls for all 54 multi-tiered skyscrapers + beacons!)
    this.buildInstancedSkyline();

    // 8. Instanced Glowing Road Coins
    this.buildInstancedCoins();

    // 9. Continuous Tunnel Enclosure Tube & Scrolling Lighting
    this.buildContinuousTunnelEnclosure();
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  /**
   * Builds all 28 highway streetlamps (14 spans x 2 sides) using merged unit geometries
   * and InstancedMesh batches — slashing 252 draw calls down to 8 draw calls!
   */
  private buildInstancedStreetLamps(steelMat: THREE.Material): void {
    const darkHousingMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1c212b,
        metalness: 0.82,
        roughness: 0.34,
        envMapIntensity: 1.4,
      }),
    );

    // Build canonical LEFT-side lamp unit (pole at x = -(ROAD_HALF_WIDTH + 0.98), arm pointing +X).
    // Right-side lamps simply rotate Y by Math.PI!
    const poleX = -(ROAD_HALF_WIDTH + 0.98);
    const lampX = poleX + 3.12;

    const rawPole = new THREE.CylinderGeometry(0.09, 0.15, 10.2, 8);
    const rawArm = new THREE.BoxGeometry(3.45, 0.14, 0.16);
    const rawBrace = new THREE.BoxGeometry(1.4, 0.08, 0.08);
    const mergedLampSteel = this.track(
      mergeStaticGeometries([
        bakeGeometry(rawPole, poleX, 5.1, 0),
        bakeGeometry(rawArm, poleX + 1.55, 10.12, 0, 0, 0, -0.075),
        bakeGeometry(rawBrace, poleX + 0.65, 9.55, 0, 0, 0, 0.62),
      ]),
    );
    rawPole.dispose();
    rawArm.dispose();
    rawBrace.dispose();

    const rawPlinth = new THREE.BoxGeometry(0.54, 0.72, 0.54);
    const rawHood = new THREE.BoxGeometry(1.22, 0.18, 0.46);
    const rawVisor = new THREE.BoxGeometry(1.26, 0.06, 0.5);
    const mergedLampHousing = this.track(
      mergeStaticGeometries([
        bakeGeometry(rawPlinth, poleX, 0.36, 0),
        bakeGeometry(rawHood, lampX, 9.96, 0),
        bakeGeometry(rawVisor, lampX, 9.88, 0),
      ]),
    );
    rawPlinth.dispose();
    rawHood.dispose();
    rawVisor.dispose();

    const lensGeo = this.track(new THREE.PlaneGeometry(0.96, 0.32));
    lensGeo.rotateX(Math.PI / 2);
    lensGeo.translate(lampX, 9.84, 0);

    const coneGeo = this.track(new THREE.ConeGeometry(4.1, 10.4, 16, 1, true));
    coneGeo.translate(lampX, 9.82 - 5.2, 0);

    const roadGlowGeo = this.track(new THREE.PlaneGeometry(7.2, 9.6));
    roadGlowGeo.rotateX(-Math.PI / 2);
    roadGlowGeo.translate(lampX, 0.019, 0);

    const amberLensMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffd38e,
        emissive: new THREE.Color(0xff9d38),
        emissiveIntensity: 3.8,
        roughness: 0.15,
      }),
    );
    const coolLensMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xeaf4ff,
        emissive: new THREE.Color(0xb8dcff),
        emissiveIntensity: 3.4,
        roughness: 0.15,
      }),
    );

    // Lightweight instanced additive Fresnel-feathered volumetric cone shader (zero SpotLight cost!)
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
              float fresnel = pow(abs(dot(normalize(vNormalView), normalize(vViewPos))), 2.4);
              float vertFade = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
              gl_FragColor = vec4(uColor, fresnel * vertFade * uOpacity);
            }
          `,
        }),
      );

    const amberConeMat = createInstancedConeMat(0xffa444, 0.11);
    const coolConeMat = createInstancedConeMat(0xa6d2ff, 0.095);

    const amberRoadPoolMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.textures.softGlowMap,
        color: 0xffa042,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const coolRoadPoolMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.textures.softGlowMap,
        color: 0x9ac8ff,
        transparent: true,
        opacity: 0.12,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );

    const totalUnits = LAMP_COUNT * 2;
    const halfUnits = LAMP_COUNT; // 7 warm spans * 2 sides = 14; 7 cool spans * 2 sides = 14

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

    // 2 pooled leapfrogging overhead PointLights that glide smoothly over car roofs & wet tarmac
    for (let k = 0; k < 2; k++) {
      const pl = new THREE.PointLight(0xffb45c, 32, 42, 1.5);
      pl.position.set(0, 9.2, -k * LAMP_SPACING);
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

  private buildInstancedGantries(steelMat: THREE.Material): void {
    const rawPillar = new THREE.BoxGeometry(0.65, 8.6, 0.65);
    const rawBeam = new THREE.BoxGeometry(ROAD_WIDTH + 3.6, 0.72, 0.58);
    const mergedTruss = this.track(
      mergeStaticGeometries([
        bakeGeometry(rawPillar, -(ROAD_HALF_WIDTH + 1.45), 4.3, 0),
        bakeGeometry(rawPillar, ROAD_HALF_WIDTH + 1.45, 4.3, 0),
        bakeGeometry(rawBeam, 0, 8.45, 0),
        bakeGeometry(rawBeam, 0, 7.15, 0),
      ]),
    );
    rawPillar.dispose();
    rawBeam.dispose();

    this.gantrySteelInstanced = new THREE.InstancedMesh(mergedTruss, steelMat, GANTRY_COUNT);
    this.gantrySteelInstanced.frustumCulled = false;
    this.group.add(this.gantrySteelInstanced);

    const ledStripGeo = this.track(new THREE.BoxGeometry(11.2, 0.06, 0.06));
    ledStripGeo.translate(0, 9.2, 0.85);
    const ledStripMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(0xd8f1ff),
        emissiveIntensity: 2.1,
      }),
    );
    this.gantryLedInstanced = new THREE.InstancedMesh(ledStripGeo, ledStripMat, GANTRY_COUNT);
    this.gantryLedInstanced.frustumCulled = false;
    this.group.add(this.gantryLedInstanced);

    const signGeo = this.track(new THREE.BoxGeometry(11.8, 2.75, 0.16));
    const signMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.gantrySignMap,
        emissive: new THREE.Color(0x1f7a58),
        emissiveMap: this.textures.gantrySignMap,
        emissiveIntensity: 0.65,
        roughness: 0.3,
        metalness: 0.15,
      }),
    );
    const signBackMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1c2129,
        roughness: 0.65,
        metalness: 0.5,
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
      signBoard.position.set(0, 7.75, this.gantryZ[i] + 0.36);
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
      this.gantrySigns[i].position.set(curve.lateralOffset, 7.75, z + 0.36);
      this.gantrySigns[i].rotation.y = -curve.curvature * 0.015;
    }
    this.gantrySteelInstanced.instanceMatrix.needsUpdate = true;
    this.gantryLedInstanced.instanceMatrix.needsUpdate = true;
  }

  /**
   * Builds all 64 multi-tiered skyscrapers (shafts, penthouses, spires, neon trims/billboards,
   * and pulsing red aviation beacons) in just 5 InstancedMesh draw calls!
   * Includes landmark tower, bridge arch, animated window flickers, and rich neon variety.
   */
  private buildInstancedSkyline(): void {
    const bldgMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x070b15,
        map: this.textures.skylineWindowMap,
        emissive: new THREE.Color(0xdbe6f8),
        emissiveMap: this.textures.skylineWindowMap,
        emissiveIntensity: 0.72,
        roughness: 0.62,
        metalness: 0.28,
      }),
    );
    this.skylineBldgMat = bldgMat;

    const penthouseMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x0b101d,
        roughness: 0.72,
        metalness: 0.35,
      }),
    );

    const neonMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      }),
    );

    const beaconMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      }),
    );

    const unitBox = this.track(new THREE.BoxGeometry(1, 1, 1));
    const spireGeo = this.track(new THREE.CylinderGeometry(0.12, 0.28, 12, 6));
    const beaconGeo = this.track(new THREE.SphereGeometry(0.52, 6, 5));

    // Extended neon palette — cyan, orange, green, crimson, gold, violet, pink, teal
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

      // Landmark buildings: index 8 (left) and 24 (right) are super-tall towers
      const isLandmark = i === 8 || i === 24;
      const width = isLandmark ? 18 : 12 + hashA * 22;
      const depth = isLandmark ? 18 : 12 + hashB * 20;
      // More height variety: regular 20–130, landmark 160–200
      const height = isLandmark
        ? 165 + hashC * 35
        : hashC > 0.85
          ? 110 + hashC * 60   // occasional ultra-tall tower
          : 20 + hashC * 90;
      const distOut = ROAD_HALF_WIDTH + 22 + hashB * 52;

      const hasCrown = height > 54;
      const crownH = hasCrown ? 6 + hashA * 10 : 0;
      const crownIdx = hasCrown ? crownCount++ : -1;

      // More neon trims — lower threshold
      const hasTrim = hasCrown && hashD > 0.3;
      const trimIdx = hasTrim ? neonCount++ : -1;
      if (hasTrim) neonColors.push(billboardColors[i % billboardColors.length]);

      const hasSpire = height > 55 || isLandmark;
      const spireY = height + (hasCrown ? 8 : 0);
      const spireIdx = hasSpire ? spireCount++ : -1;
      const beaconIdx = spireIdx;

      // More billboards — lower threshold to 0.42
      const hasBillboard = hashD > 0.42;
      const isVertical = hashA > 0.5;
      const bbW = isVertical ? 2.2 : Math.min(width * 0.55, 9.5);
      const bbH = isVertical ? Math.min(height * 0.28, 15) : 3.2;
      const bbX = -side * (width / 2 + 0.22);
      const bbY = height * (0.42 + hashC * 0.28);
      const bbIdx = hasBillboard ? neonCount++ : -1;
      if (hasBillboard) neonColors.push(billboardColors[(i + 2) % billboardColors.length]);

      // Window flicker: ~40% of buildings have animated window light variation
      const hasFlicker = hashE > 0.6;
      const flickerPhase = hashE * Math.PI * 6;
      const flickerSpeed = 0.4 + hashA * 1.6; // 0.4–2.0 Hz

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

    // Seed per-instance building colors (white for normal, slightly warmer for landmark)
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

    _tempColor.setRGB(1.8, 0.14, 0.14);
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

    // Add a static bridge arch silhouette spanning across the far side
    this.buildBridgeLandmark();

    this.updateSkylineInstances(0);
  }

  /** Builds a simple iconic cable-stayed bridge arch silhouette on the right skyline edge */
  private buildBridgeLandmark(): void {
    const bridgeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x0d1522,
        roughness: 0.78,
        metalness: 0.55,
        emissive: new THREE.Color(0x102030),
        emissiveIntensity: 0.3,
      }),
    );
    const cableMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1a2a3a,
        roughness: 0.6,
        metalness: 0.7,
        emissive: new THREE.Color(0x1a3040),
        emissiveIntensity: 0.2,
      }),
    );
    const bridgeLightMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xffcc44 }),
    );

    const bridgeX = ROAD_HALF_WIDTH + 95;
    const bridgeZ = -260;
    const pylon = new THREE.BoxGeometry(4, 110, 4);
    const deck = new THREE.BoxGeometry(90, 2, 6);

    // Left & right pylons
    const p1 = new THREE.Mesh(pylon, bridgeMat);
    p1.position.set(bridgeX - 30, 55, bridgeZ);
    const p2 = new THREE.Mesh(pylon, bridgeMat);
    p2.position.set(bridgeX + 30, 55, bridgeZ);
    const d = new THREE.Mesh(deck, bridgeMat);
    d.position.set(bridgeX, 20, bridgeZ);

    // Cable wires reusing a single tracked unit BoxGeometry scaled per cable height
    const cableGeo = this.track(new THREE.BoxGeometry(0.5, 1, 0.5));
    const cableCount = 8;
    for (let c = 0; c < cableCount; c++) {
      const t = c / (cableCount - 1);
      const cx = bridgeX - 30 + t * 60;
      const topY = 108 - Math.abs(t - 0.5) * 2 * 20; // arc shape
      const h = topY - 20;
      const angle = Math.atan2(topY - 20, cx - (bridgeX - 30 + (t < 0.5 ? -1 : 1) * 0));
      const cm = new THREE.Mesh(cableGeo, cableMat);
      cm.scale.set(1, h, 1);
      cm.position.set(cx, 20 + h / 2, bridgeZ);
      cm.rotation.z = angle * 0.05;
      this.bridgeGroup.add(cm);
    }

    // Small warm beacon lights along top of pylons
    const topLight1 = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.8, 6, 5)), bridgeLightMat);
    topLight1.position.set(bridgeX - 30, 112, bridgeZ);
    const topLight2 = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.8, 6, 5)), bridgeLightMat);
    topLight2.position.set(bridgeX + 30, 112, bridgeZ);

    this.bridgeGroup.add(p1, p2, d, topLight1, topLight2);
    this.group.add(this.bridgeGroup);
    pylon.dispose();
    deck.dispose();
  }

  private buildInstancedCoins(): void {
    const coinGeo = this.track(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 16));
    coinGeo.rotateX(Math.PI / 2);
    const coinMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffd700,
        emissive: new THREE.Color(0xd99508),
        emissiveIntensity: 1.5,
        metalness: 0.95,
        roughness: 0.12,
        envMapIntensity: 2.6,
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
   * Continuous enclosed underground tunnel shell with chamfered ceiling and walls.
   * Completely encloses the highway with zero gaps to the sky.
   */
  private buildContinuousTunnelEnclosure(): void {
    const TUNNEL_LENGTH = ROAD_LENGTH;
    const Z_SEGMENTS = 140;
    const tunnelDeckZ = -ROAD_LENGTH / 2 + 44;

    // Build cross-section geometry:
    // Left wall: x = -(ROAD_HALF_WIDTH + 1.2), y: 0 to 5.2
    // Left chamfer: (-ROAD_HALF_WIDTH - 1.2, 5.2) to (-ROAD_HALF_WIDTH + 1.2, 6.8)
    // Ceiling: x from -(ROAD_HALF_WIDTH - 1.2) to (ROAD_HALF_WIDTH - 1.2) at y = 6.8
    // Right chamfer: (ROAD_HALF_WIDTH - 1.2, 6.8) to (ROAD_HALF_WIDTH + 1.2, 5.2)
    // Right wall: x = ROAD_HALF_WIDTH + 1.2, y: 5.2 to 0
    const wOut = ROAD_HALF_WIDTH + 1.2;
    const wCeil = ROAD_HALF_WIDTH - 1.2;
    const hWall = 5.2;
    const hCeil = 6.8;

    const rawLeftWall = new THREE.BoxGeometry(0.8, hWall, TUNNEL_LENGTH, 1, 1, Z_SEGMENTS);
    const rawRightWall = new THREE.BoxGeometry(0.8, hWall, TUNNEL_LENGTH, 1, 1, Z_SEGMENTS);
    const rawCeiling = new THREE.BoxGeometry(wCeil * 2 + 0.6, 0.8, TUNNEL_LENGTH, 1, 1, Z_SEGMENTS);

    // Chamfers: angled boxes connecting walls to ceiling
    const chamferW = Math.hypot(wOut - wCeil, hCeil - hWall);
    const chamferAngle = Math.atan2(hCeil - hWall, wOut - wCeil); // ~33.7 deg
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
        color: 0x141822,
        map: this.textures.concreteMap,
        roughnessMap: this.textures.concreteRoughness,
        normalMap: this.textures.concreteNormal,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughness: 0.88,
        metalness: 0.12,
      }),
    );

    this.tunnelShellMesh = new THREE.Mesh(mergedTunnelGeo, tunnelMat);
    this.tunnelShellBasePositions = new Float32Array(mergedTunnelGeo.attributes.position.array);
    this.tunnelShellMesh.visible = false;
    this.group.add(this.tunnelShellMesh);

    // Instanced light fixtures: 18 spans x 2 (ceiling amber strips + side wall reflectors) = 36 total units
    const LIGHT_SPANS = 18;
    const LIGHT_SPACING = 24;
    const rawAmberCeiling = new THREE.BoxGeometry(ROAD_WIDTH - 2.8, 0.16, 0.95);
    const rawLeftReflector = new THREE.BoxGeometry(0.12, 0.28, 1.4);
    const rawRightReflector = new THREE.BoxGeometry(0.12, 0.28, 1.4);

    const mergedLightFixture = this.track(
      mergeStaticGeometries([
        bakeGeometry(rawAmberCeiling, 0, 6.38, 0),
        bakeGeometry(rawLeftReflector, -(ROAD_HALF_WIDTH + 0.72), 1.6, 0),
        bakeGeometry(rawRightReflector, ROAD_HALF_WIDTH + 0.72, 1.6, 0),
      ]),
    );
    rawAmberCeiling.dispose();
    rawLeftReflector.dispose();
    rawRightReflector.dispose();

    const stripMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffb74d,
        emissive: new THREE.Color(0xff9100),
        emissiveIntensity: 3.5,
        roughness: 0.2,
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
    }
    this.tunnelLightInstanced.instanceMatrix.needsUpdate = true;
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

      // 1. Skyscraper main windowed shaft (anchored 8m into the ground to prevent floating)
      this._dummy.position.set(bldgX, m.height * 0.5 - 8.0, m.z);
      this._dummy.scale.set(m.width, m.height + 8.0, m.depth);
      this._dummy.updateMatrix();
      this.skylineShafts.setMatrixAt(i, this._dummy.matrix);

      // 2. Stepped penthouse setback
      if (m.hasCrown) {
        this._dummy.position.set(bldgX, m.height + m.crownH * 0.5 - 0.5, m.z);
        this._dummy.scale.set(m.width * 0.68, m.crownH, m.depth * 0.68);
        this._dummy.updateMatrix();
        this.skylineCrowns.setMatrixAt(m.crownIdx, this._dummy.matrix);
      }

      // 3. Crown luminous neon trim
      if (m.hasTrim) {
        this._dummy.position.set(bldgX, m.height + m.crownH - 1.1, m.z);
        this._dummy.scale.set(m.width * 0.7, 0.45, m.depth * 0.7);
        this._dummy.updateMatrix();
        this.skylineNeons.setMatrixAt(m.trimIdx, this._dummy.matrix);
      }

      // 4. Rooftop spire & pulsing red aviation beacon
      if (m.hasSpire) {
        this._dummy.position.set(bldgX, m.spireY + 5.5, m.z);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        this.skylineSpires.setMatrixAt(m.spireIdx, this._dummy.matrix);

        this._dummy.position.set(bldgX, m.spireY + 11.6, m.z);
        this._dummy.updateMatrix();
        this.skylineBeacons.setMatrixAt(m.beaconIdx, this._dummy.matrix);

        const s = 0.5 + 0.5 * Math.sin(elapsedTime * 2.4 + m.beaconPhase);
        const pulse = 0.25 + 0.75 * s * s * s;
        _tempColor.setRGB(1.9 * pulse, 0.14 * pulse, 0.14 * pulse);
        this.skylineBeacons.setColorAt(m.beaconIdx, _tempColor);
      }

      // 5. Distant glowing neon facade billboard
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

      this._dummy.position.set(-xPos + curve.lateralOffset, 0.42, z);
      this._dummy.updateMatrix();
      this.guardPostsInstanced.setMatrixAt(idx++, this._dummy.matrix);

      this._dummy.position.set(xPos + curve.lateralOffset, 0.42, z);
      this._dummy.updateMatrix();
      this.guardPostsInstanced.setMatrixAt(idx++, this._dummy.matrix);
    }
    this.guardPostsInstanced.instanceMatrix.needsUpdate = true;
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
    // Warm the road ambient in sunset mode
    this.roadMat.color.setRGB(
      1.0 + val * 0.08,
      0.98 + val * 0.02,
      1.0 - val * 0.12,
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

    // 1. Scroll 1024px wet puddle asphalt & barrier textures seamlessly
    this.roadScroll = (this.roadScroll + dz / (ROAD_LENGTH / 18)) % 1;
    this.textures.road.map.offset.y = -this.roadScroll;
    this.textures.road.roughnessMap.offset.y = -this.roadScroll;
    this.textures.road.normalMap.offset.y = -this.roadScroll;

    this.concreteScroll = (this.concreteScroll + dz / 12.2) % 1;
    this.textures.concreteMap.offset.x = this.concreteScroll;
    this.textures.concreteRoughness.offset.x = this.concreteScroll;
    this.textures.concreteNormal.offset.x = this.concreteScroll;

    this.steelScroll = (this.steelScroll + dz / 9.2) % 1;
    this.textures.steelMap.offset.x = this.steelScroll;
    this.textures.steelRoughness.offset.x = this.steelScroll;

    // 1b. Deform road asphalt and concrete/rail barrier geometry along Z to match curvature
    const roadPos = this.roadGeo.attributes.position;
    const roadArr = roadPos.array as Float32Array;
    const roadBase = this.roadBasePositions;
    const roadDeckZ = -ROAD_LENGTH / 2 + 44; // world origin Z of the road mesh
    const roadVertexCount = roadPos.count;

    for (let v = 0; v < roadVertexCount; v++) {
      const idx = v * 3;
      const worldZ = roadDeckZ + roadBase[idx + 2]; // PlaneGeometry rotatedX(-PI/2) has longitudinal coordinate along local +Z
      const c = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - worldZ));
      roadArr[idx] = roadBase[idx] + c.lateralOffset; // apply curve X offset
    }
    roadPos.needsUpdate = true;

    // Deform merged concrete barriers & curbs
    const concPos = this.concreteMesh.geometry.attributes.position;
    const concArr = concPos.array as Float32Array;
    const concBase = this.concreteBasePositions;
    const concVertexCount = concPos.count;
    for (let v = 0; v < concVertexCount; v++) {
      const idx = v * 3;
      const worldZ = concBase[idx + 2];
      const c = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - worldZ));
      concArr[idx] = concBase[idx] + c.lateralOffset;
    }
    concPos.needsUpdate = true;

    // Deform merged galvanized steel guardrails
    const railPos = this.railMesh.geometry.attributes.position;
    const railArr = railPos.array as Float32Array;
    const railBase = this.railBasePositions;
    const railVertexCount = railPos.count;
    for (let v = 0; v < railVertexCount; v++) {
      const idx = v * 3;
      const worldZ = railBase[idx + 2];
      const c = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - worldZ));
      railArr[idx] = railBase[idx] + c.lateralOffset;
    }
    railPos.needsUpdate = true;

    // Deform continuous tunnel shell enclosure along Z when in tunnel
    if (this.inTunnel) {
      const tunPos = this.tunnelShellMesh.geometry.attributes.position;
      const tunArr = tunPos.array as Float32Array;
      const tunBase = this.tunnelShellBasePositions;
      const tunVertexCount = tunPos.count;
      for (let v = 0; v < tunVertexCount; v++) {
        const idx = v * 3;
        const worldZ = tunBase[idx + 2];
        const c = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - worldZ));
        tunArr[idx] = tunBase[idx] + c.lateralOffset;
      }
      tunPos.needsUpdate = true;
    }

    // 2. Scroll instanced cat's-eye studs & guardrail support posts
    this.studScroll = (this.studScroll + dz) % STUD_SPACING;
    this.updateStudInstances();

    this.postScroll = (this.postScroll + dz) % GUARDPOST_SPACING;
    this.updateGuardPostInstances();

    // 3. Recycle instanced streetlamps & leapfrog the 2 pooled dynamic overhead PointLights
    const lampSpan = LAMP_COUNT * LAMP_SPACING;
    for (let i = 0; i < LAMP_COUNT; i++) {
      const lamp = this.lamps[i];
      lamp.z += dz;
      if (lamp.z > 32) {
        lamp.z -= lampSpan;
      }
    }
    this.updateLampInstances();

    // Smooth continuous overhead luminaire tracking (completely glitch-free lighting with zero popping)
    const lightSpan = 60;
    for (let k = 0; k < 2; k++) {
      let lz = this.overheadLightZ[k] + dz;
      if (lz > 14) lz -= lightSpan;
      this.overheadLightZ[k] = lz;

      const normZ = (lz + 46) / lightSpan; // 0..1
      const fade = Math.max(0, Math.sin(Math.max(0, Math.min(1, normZ)) * Math.PI));
      const pl = this.overheadLampLights[k];
      const lightCurve = getHighwayCurvature(Math.max(0, this.currentDistanceMeters - lz));
      pl.position.set(lightCurve.lateralOffset, 9.2, lz);
      pl.color.setHex(k === 0 ? 0xffba55 : 0xaad4ff);
      pl.intensity = (k === 0 ? 36.0 : 30.0) * fade;
    }

    // 4. Recycle instanced overhead highway gantries
    const gantrySpan = GANTRY_COUNT * GANTRY_SPACING;
    for (let i = 0; i < GANTRY_COUNT; i++) {
      let z = this.gantryZ[i] + dz;
      if (z > 28) z -= gantrySpan;
      this.gantryZ[i] = z;
    }
    this.updateGantryInstances();

    // 5. Parallax-scroll instanced metropolitan skyline & adapt biomes
    const zone = getZoneAtDistance(this.currentDistanceMeters);
    const biome = zone.biome;
    this.inTunnel = biome === 'tunnel';

    // Biome Adaptations:
    // Tunnel: continuous solid enclosure tube + scrolling amber LED strips & wall reflectors
    const LIGHT_SPANS = 18;
    const LIGHT_SPACING = 24;
    const lightSpanTotal = LIGHT_SPANS * LIGHT_SPACING;

    if (this.inTunnel) {
      this.tunnelShellMesh.visible = true;
      this.tunnelLightInstanced.visible = true;
      this.skyDomeMesh.visible = false;
      this.lampSteelInstanced.visible = false;
      this.lampHousingInstanced.visible = false;
      this.lampWarmLensInstanced.visible = false;
      this.lampCoolLensInstanced.visible = false;
      this.lampWarmConeInstanced.visible = false;
      this.lampCoolConeInstanced.visible = false;
      this.lampWarmPoolInstanced.visible = false;
      this.lampCoolPoolInstanced.visible = false;

      // Scroll ceiling strips & wall reflector fixtures forward with dz = speedMs * dt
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
      }
      this.tunnelLightInstanced.instanceMatrix.needsUpdate = true;
    } else {
      this.tunnelShellMesh.visible = false;
      this.tunnelLightInstanced.visible = false;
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

    // Bridge: hide roadside skyscrapers and emphasize the ocean suspension bridge
    const isBridge = biome === 'bridge';
    this.bridgeGroup.visible = isBridge || biome === 'metropolis';
    const showSkyline = biome !== 'tunnel';
    this.skylineShafts.visible = showSkyline && !isBridge;
    this.skylineCrowns.visible = showSkyline && !isBridge;
    this.skylineSpires.visible = showSkyline && !isBridge;
    this.skylineNeons.visible = showSkyline && !isBridge;
    this.skylineBeacons.visible = showSkyline && !isBridge;

    // Industrial / Skyline fog & emissive tint modulation
    if (biome === 'industrial') {
      this.skylineBldgMat.color.setHex(0x0e1118);
      this.skylineBldgMat.emissive.setHex(0xf97316); // amber warning industrial glow
      this.skylineBldgMat.emissiveIntensity = 0.58;
    } else if (biome === 'skyline') {
      this.skylineBldgMat.color.setHex(0x050811);
      this.skylineBldgMat.emissive.setHex(0x38bdf8); // electric cyan orbital skyway
      this.skylineBldgMat.emissiveIntensity = 0.85;
    } else {
      this.skylineBldgMat.color.setHex(0x070b15);
      this.skylineBldgMat.emissive.setHex(0xdbe6f8);
      this.skylineBldgMat.emissiveIntensity = 0.72;
    }

    const cityDz = dz * 0.5;
    for (let i = 0; i < SKYLINE_COUNT; i++) {
      let z = this.skylineMeta[i].z + cityDz;
      if (z > 55) z -= SKYLINE_SPAN;
      this.skylineMeta[i].z = z;
    }
    this.updateSkylineInstances(elapsedTime);

    // 5b. Update procedural suspension bridge landmark position & curve
    const bridgeCurve = getHighwayCurvature(Math.max(0, this.currentDistanceMeters + 260));
    this.bridgeGroup.position.x = bridgeCurve.lateralOffset;

    // 6. Modulate atmospheric sky & wet puddle reflectivity during APEX OVERDRIVE & lightning
    this.skyDomeMat.uniforms.uOverdrive.value = overdriveIntensity;
    this.skyDomeMat.uniforms.uTime.value = elapsedTime;
    this.roadMat.envMapIntensity = 2.2 + overdriveIntensity * 0.45 + this.lightningVal * 1.4;
  }

  public isTunnelBiome(): boolean {
    return this.inTunnel;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
