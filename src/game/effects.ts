import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { MaterialTextureLibrary } from './textures';
import type { QualityPreset } from './types';

/**
 * Refined Cinematic Rain-Lens & Optics GLSL Shader:
 * - Subtle, realistic refracting rain droplets & gravity streaks near the outer edges of the camera lens
 *   (keeping the central road view razor-sharp and unobstructed)
 * - Calibrated speed & Nitrous reactive radial chromatic aberration
 * - Fine film grain, Apex Overdrive contrast boost, and gentle lens vignette
 */
const CinematicRainLensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSpeedNorm: { value: 0 },
    uNitrous: { value: 0 },
    uOverdrive: { value: 0 },
    uRainStrength: { value: 0.25 },
    uLightning: { value: 0 },
    uAspect: { value: 1.77 },
    uExposure: { value: 1.24 },
    uStreakTaps: { value: 3.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uSpeedNorm;
    uniform float uNitrous;
    uniform float uOverdrive;
    uniform float uRainStrength;
    uniform float uLightning;
    uniform float uAspect;
    uniform float uExposure;
    uniform float uStreakTaps;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    // Ultra-realistic optical rain droplet layer with dynamic wind-streak slant
    vec3 lensDropLayer(vec2 uv, float scale, float speed, float t, float windSlant) {
      vec2 grid = vec2(scale * uAspect, scale * 0.62);
      vec2 st = uv * grid;
      st.y += t * speed;
      st.x += t * windSlant;
      vec2 id = floor(st);
      vec2 gv = fract(st) - 0.5;

      float n = hash12(id);
      if (n < 0.70) return vec3(0.0);

      float phase = fract(t * (0.22 + n * 0.32) + n * 6.2831);
      float xOff = (hash12(id + 23.1) - 0.5) * 0.44 + sin(phase * 6.2831 + n * 8.0) * 0.04;
      float yOff = (phase - 0.5) * 0.82;

      vec2 d = gv - vec2(xOff, yOff);
      d.y *= (1.28 + uSpeedNorm * 0.45); // droplets elongate backward as air speed increases
      float r = length(d);
      float drop = smoothstep(0.07, 0.01, r);
      float rim = smoothstep(0.07, 0.04, r) * smoothstep(0.01, 0.04, r);

      // Trailing micro-droplet bead stream behind sliding main droplet
      vec2 trailD = gv - vec2(xOff, yOff + 0.10);
      float trail = smoothstep(0.02, 0.0, abs(trailD.x)) * smoothstep(0.20, 0.0, abs(trailD.y)) * step(0.0, gv.y - yOff);

      return vec3(d * (drop * 0.16 + trail * 0.028), rim * 0.42 + trail * 0.07);
    }

    // ACES Filmic Tone Curve for authentic photographic rolloff
    vec3 acesFilmic(vec3 x) {
      float a = 2.51;
      float b = 0.03;
      float c = 2.43;
      float d = 0.59;
      float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    void main() {
      vec2 uv = vUv;
      vec2 centered = uv - 0.5;
      float dist = length(centered);

      // 1. Aerodynamic Heat Haze behind exhaust pipes during Nitrous / high acceleration
      if (uNitrous > 0.01 && uv.y < 0.42 && abs(centered.x) < 0.35) {
        float heatMask = smoothstep(0.42, 0.1, uv.y) * smoothstep(0.35, 0.05, abs(centered.x));
        float heatNoise = sin(uv.x * 75.0 + uTime * 48.0) * cos(uv.y * 60.0 + uTime * 35.0);
        uv += vec2(heatNoise * 0.0035 * heatMask * uNitrous, heatNoise * 0.002 * heatMask);
        centered = uv - 0.5;
        dist = length(centered);
      }

      // 2. Optical Lens Wetness with tiny peripheral speed-reactive droplet refraction
      // Skip evaluating both multi-octave droplet hash/trig layers in center viewport where edgeMask == 0!
      vec3 dropData = vec3(0.0);
      if (uRainStrength > 0.01 && dist > 0.28) {
        float edgeMask = smoothstep(0.28, 0.68, dist);
        float windSlant = (uv.x - 0.5) * uSpeedNorm * 1.8;
        dropData += lensDropLayer(uv, 12.0, 0.52 + uSpeedNorm * 0.8, uTime, windSlant) * vec3(0.026, 0.026, 1.0);
        dropData += lensDropLayer(uv + 0.41, 20.0, 0.82 + uSpeedNorm * 1.1, uTime * 1.15, windSlant) * vec3(0.016, 0.016, 0.7);
        dropData *= uRainStrength * edgeMask;
      }

      vec2 refractedUv = clamp(uv + dropData.xy, 0.001, 0.999);

      // 3. Calibrated Peripheral Radial Motion Blur (60% reduced baseline; engages strongly during Nitrous/Overdrive)
      float boostDrive = clamp(uNitrous + uOverdrive * 0.85, 0.0, 1.0);
      vec3 col;
      if (uSpeedNorm > 0.18 && (boostDrive > 0.01 || dist > 0.28)) {
        float blurFactor = (uSpeedNorm - 0.18) * 0.0056 * (0.28 + boostDrive * 0.72) * smoothstep(0.22, 0.78, dist);
        vec3 accum = texture2D(tDiffuse, refractedUv).rgb;
        accum += texture2D(tDiffuse, clamp(centered * (1.0 - blurFactor * 1.0) + 0.5 + dropData.xy, 0.001, 0.999)).rgb;
        accum += texture2D(tDiffuse, clamp(centered * (1.0 - blurFactor * 2.0) + 0.5 + dropData.xy, 0.001, 0.999)).rgb;
        accum += texture2D(tDiffuse, clamp(centered * (1.0 - blurFactor * 3.0) + 0.5 + dropData.xy, 0.001, 0.999)).rgb;
        col = accum * 0.25;
      } else {
        col = texture2D(tDiffuse, refractedUv).rgb;
      }

      // 4. Crisp Radial Chromatic Aberration (reuses already-computed dist to skip extra sqrt)
      float caAmount = (0.0003 + uSpeedNorm * 0.0006 + uNitrous * 0.0042 + uOverdrive * 0.0024) * smoothstep(0.22, 0.85, dist);
      if (caAmount > 0.0001) {
        vec2 caDir = (centered / max(dist, 0.0001)) * caAmount;
        float rChannel = texture2D(tDiffuse, clamp(refractedUv + caDir, 0.001, 0.999)).r;
        float bChannel = texture2D(tDiffuse, clamp(refractedUv - caDir, 0.001, 0.999)).b;
        col.r = mix(col.r, rChannel, 0.65);
        col.b = mix(col.b, bChannel, 0.65);
      }

      // 5. Restrained Anamorphic Horizontal Optical Streak from pure peak light cores only (quality-scaled taps)
      vec3 streak = vec3(0.0);
      float streakSpread = 0.008 + uSpeedNorm * 0.009 + uNitrous * 0.015;
      for (int s = 1; s <= 3; s++) {
        if (float(s) > uStreakTaps) break;
        float off = float(s) * streakSpread;
        vec3 tR = texture2D(tDiffuse, clamp(refractedUv + vec2(off, 0.0), 0.001, 0.999)).rgb;
        vec3 tL = texture2D(tDiffuse, clamp(refractedUv - vec2(off, 0.0), 0.001, 0.999)).rgb;
        float lumaR = max(0.0, dot(tR, vec3(0.299, 0.587, 0.114)) - 0.94);
        float lumaL = max(0.0, dot(tL, vec3(0.299, 0.587, 0.114)) - 0.94);
        streak += (tR * lumaR + tL * lumaL) * (1.0 / (float(s) * 1.45 + 0.45));
      }
      col += streak * vec3(0.25, 0.65, 1.35) * 0.105;

      // Delicate refractive rim highlight on edge lens droplets
      col += vec3(0.14, 0.20, 0.30) * clamp(dropData.z, 0.0, 0.10);

      // Subtle optical atmospheric scatter lift during outdoor lightning discharges (3D lights provide real surface irradiance)
      if (uLightning > 0.001) {
        col += vec3(0.038, 0.056, 0.10) * uLightning;
      }

      // 6. Linear HDR Exposure -> ACES Filmic Tone Mapping -> sRGB Display Space
      col = max(col, 0.0) * uExposure;
      col = acesFilmic(col);
      col = pow(col, vec3(1.0 / 2.2));

      // 7. Subtle Photographic Color Grading (Nocturnal contrast & subtle split-toning)
      float contrast = 1.04 + uOverdrive * 0.10;
      col = (col - 0.5) * contrast + 0.5;
      float luma = dot(col, vec3(0.299, 0.587, 0.114));

      // Subtle Teal-Amber split-toning in shadows and highlights
      vec3 shadowTint = vec3(0.95, 0.99, 1.05);
      vec3 highlightTint = vec3(1.04, 1.01, 0.96);
      col = mix(col * shadowTint, col * highlightTint, smoothstep(0.18, 0.85, luma));
      col = mix(vec3(luma), col, 1.05 + uOverdrive * 0.14 + uNitrous * 0.06);

      // 8. Fine Organic 35mm Cinema Film Grain
      float grain = (hash12(uv * 1024.0 + fract(uTime * 19.7)) - 0.5) * 0.018;
      col += grain;

      // 9. Calibrated Optical Lens Vignette
      float vig = smoothstep(0.94, 0.34, dist * (1.01 + uNitrous * 0.07));
      col *= mix(0.76, 1.0, vig);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

const RAIN_COUNT = 1050;
const SPRAY_CAPACITY = 280;
const SPARK_CAPACITY = 220;

interface SprayParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  scale: number;
}

interface SparkParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  isGlass: boolean;
}

export class WeatherAndEffects {
  public readonly group = new THREE.Group();

  // Ultra-fine depth-faded rain streaks with headlight & streetlamp illumination response
  private rainMesh: THREE.InstancedMesh;
  private rainMat: THREE.ShaderMaterial;
  private rainData: Float32Array; // [x, y, z, fallSpeed, lenMult, alphaMult] per drop

  // Dense low-lying wet tire spray mist pool
  private sprayMesh: THREE.InstancedMesh;
  private sprayPool: SprayParticle[] = [];
  private sprayCursor = 0;

  // Incandescent sparks & collision glass shards pool
  private sparkMesh: THREE.InstancedMesh;
  private sparkPool: SparkParticle[] = [];
  private sparkCursor = 0;

  // Post-processing stack (GPU only, calibrated UnrealBloom threshold 0.90!)
  private composer: EffectComposer | null = null;
  private composerTarget: THREE.WebGLRenderTarget | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private lensPass: ShaderPass | null = null;

  private sprayDirty = false;
  private sparkDirty = false;
  private activeSprayCount = 0;
  private activeSparkCount = 0;
  private readonly _dummy = new THREE.Object3D();
  private readonly _color = new THREE.Color();
  private disposables: Array<{ dispose: () => void }> = [];

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    textures: MaterialTextureLibrary,
    isSoftwareGl: boolean,
  ) {
    // 1. Ultra-fine, semi-transparent, depth-faded rain streaks (NO thick white sticks!)
    const rainGeo = this.track(new THREE.PlaneGeometry(0.014, 0.78));
    const rainAlphas = new Float32Array(RAIN_COUNT);
    this.rainData = new Float32Array(RAIN_COUNT * 6);

    for (let i = 0; i < RAIN_COUNT; i++) {
      const o = i * 6;
      this.rainData[o] = (Math.random() - 0.5) * 32;
      this.rainData[o + 1] = Math.random() * 17;
      this.rainData[o + 2] = 6 - Math.random() * 98;
      this.rainData[o + 3] = 22 + Math.random() * 14;
      this.rainData[o + 4] = 0.55 + Math.random() * 0.95; // varied length
      this.rainData[o + 5] = 0.25 + Math.random() * 0.75; // varied opacity
      rainAlphas[i] = this.rainData[o + 5];
    }
    rainGeo.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(rainAlphas, 1));

    this.rainMat = this.track(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uPlayerX: { value: 0 },
          uOverdrive: { value: 0 },
        },
        vertexShader: `
          attribute float aAlpha;
          varying vec2 vUv;
          varying float vAlpha;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vAlpha = aAlpha;
            vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uPlayerX;
          uniform float uOverdrive;
          varying vec2 vUv;
          varying float vAlpha;
          varying vec3 vWorldPos;

          void main() {
            // Soft tapered ends along streak length & crisp hairline across width
            float along = sin(vUv.y * 3.14159265);
            float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
            float shape = pow(along, 1.6) * smoothstep(0.0, 0.85, across);

            // Smooth near & far depth fade so drops never pop right in front of the lens
            float depthFade = smoothstep(5.5, -1.0, vWorldPos.z) * smoothstep(-92.0, -16.0, vWorldPos.z);

            // Dynamic headlight illumination catch in forward cone ahead of player hypercar
            float dxHead = abs(vWorldPos.x - uPlayerX);
            float inHeadlight = smoothstep(-36.0, -3.0, vWorldPos.z) * smoothstep(-1.5, -5.0, vWorldPos.z)
              * exp(-dxHead * dxHead * 0.14) * smoothstep(4.5, 0.25, vWorldPos.y);

            // Subtle overhead streetlamp catch
            float lampBand = smoothstep(2.8, 9.5, vWorldPos.y) * smoothstep(13.0, 5.5, abs(vWorldPos.x));

            vec3 baseCol = vec3(0.58, 0.74, 0.92);
            vec3 litCol = mix(baseCol, vec3(0.95, 0.98, 1.0), clamp(inHeadlight * 0.9, 0.0, 1.0));
            litCol = mix(litCol, vec3(1.0, 0.84, 0.62), lampBand * 0.42);

            float alpha = shape * depthFade * vAlpha * (0.26 + inHeadlight * 0.50 + lampBand * 0.24 + uOverdrive * 0.08);
            if (alpha < 0.008) discard;
            gl_FragColor = vec4(litCol, alpha);
          }
        `,
      }),
    );

    this.rainMesh = new THREE.InstancedMesh(rainGeo, this.rainMat, RAIN_COUNT);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.rainMesh);

    // 2. Dense low-lying volumetric wet tire spray mist
    const sprayGeo = this.track(new THREE.PlaneGeometry(1, 1));
    const sprayMat = this.track(
      new THREE.MeshBasicMaterial({
        map: textures.sprayParticleMap,
        color: 0xc0d4ec,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    );
    this.sprayMesh = new THREE.InstancedMesh(sprayGeo, sprayMat, SPRAY_CAPACITY);
    this.sprayMesh.frustumCulled = false;
    this.sprayMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const defaultMist = new THREE.Color(0xaec6e2);
    for (let i = 0; i < SPRAY_CAPACITY; i++) {
      this.sprayPool.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.5,
        scale: 1,
      });
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.set(0.001, 0.001, 0.001);
      this._dummy.updateMatrix();
      this.sprayMesh.setMatrixAt(i, this._dummy.matrix);
      this.sprayMesh.setColorAt(i, defaultMist);
    }
    if (this.sprayMesh.instanceColor) {
      this.sprayMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.sprayMesh);

    // 3. Pooled incandescent sparks & collision glass shards
    const sparkGeo = this.track(new THREE.BoxGeometry(0.038, 0.038, 0.48));
    const sparkMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_CAPACITY);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const warmSpark = new THREE.Color(0xffb44c);
    for (let i = 0; i < SPARK_CAPACITY; i++) {
      this.sparkPool.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.5,
        isGlass: false,
      });
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.set(0.001, 0.001, 0.001);
      this._dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this._dummy.matrix);
      this.sparkMesh.setColorAt(i, warmSpark);
    }
    if (this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.sparkMesh);

    // 4. Recalibrated GPU Post-Processing Stack with safe HalfFloat/UnsignedByte render target
    if (!isSoftwareGl && renderer.capabilities.isWebGL2) {
      try {
        const width = Math.max(1, window.innerWidth);
        const height = Math.max(1, window.innerHeight);
        const pr = renderer.getPixelRatio();

        this.composerTarget = new THREE.WebGLRenderTarget(
          Math.max(1, Math.floor(width * pr)),
          Math.max(1, Math.floor(height * pr)),
          {
            type: THREE.HalfFloatType,
            samples: 0,
          },
        );
        this.composer = new EffectComposer(renderer, this.composerTarget);
        this.composer.setPixelRatio(pr);
        this.composer.setSize(width, height);
        this.composer.addPass(new RenderPass(scene, camera));

        this.bloomPass = new UnrealBloomPass(
          new THREE.Vector2(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2))),
          0.18, // crisp restrained strength (pure light cores only, zero milky asphalt haze)
          0.16, // tight optical radius
          0.95, // high peak luminance threshold
        );
        this.composer.addPass(this.bloomPass);

        this.lensPass = new ShaderPass(CinematicRainLensShader);
        this.lensPass.uniforms.uAspect.value = width / Math.max(1, height);
        this.composer.addPass(this.lensPass);
      } catch {
        this.composerTarget?.dispose();
        this.composerTarget = null;
        this.bloomPass?.dispose();
        this.bloomPass = null;
        this.lensPass?.dispose();
        this.lensPass = null;
        this.composer = null;
      }
    }
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  public emitTireSpray(
    x: number,
    z: number,
    speedMs: number,
    count = 1,
    tailTint = false,
  ): void {
    for (let k = 0; k < count; k++) {
      const idx = this.sprayCursor;
      const p = this.sprayPool[idx];
      this.sprayCursor = (this.sprayCursor + 1) % SPRAY_CAPACITY;
      if (!p.active) this.activeSprayCount++;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.46;
      p.y = 0.2 + Math.random() * 0.24;
      p.z = z + Math.random() * 0.65;
      p.vx = (Math.random() - 0.5) * 1.8;
      p.vy = 0.8 + Math.random() * 1.3;
      p.vz = speedMs * 0.26 + Math.random() * 5.0;
      p.age = 0;
      p.life = 0.38 + Math.random() * 0.28;
      p.scale = 1.15 + Math.random() * 1.05;

      // Subtle crimson taillight scatter inside low-lying tire spray right behind rear bumper!
      if (tailTint && Math.random() < 0.45) {
        this._color.setHex(0xd48e96);
      } else {
        this._color.setHex(0xa8c2de);
      }
      this.sprayMesh.setColorAt(idx, this._color);
    }
    if (this.sprayMesh.instanceColor) {
      this.sprayMesh.instanceColor.needsUpdate = true;
    }
    this.sprayMesh.visible = true;
    this.sprayDirty = true;
  }

  public emitSparks(
    x: number,
    y: number,
    z: number,
    count: number,
    dirX = 0,
    includeGlass = false,
  ): void {
    for (let k = 0; k < count; k++) {
      const idx = this.sparkCursor;
      const p = this.sparkPool[idx];
      this.sparkCursor = (this.sparkCursor + 1) % SPARK_CAPACITY;

      if (!p.active) this.activeSparkCount++;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.45;
      p.y = y + Math.random() * 0.45;
      p.z = z + (Math.random() - 0.5) * 0.6;
      p.vx = dirX * (2.5 + Math.random() * 5.5) + (Math.random() - 0.5) * 7.5;
      p.vy = 2.4 + Math.random() * 6.5;
      p.vz = 8 + Math.random() * 18;
      p.age = 0;
      p.life = 0.32 + Math.random() * 0.48;
      p.isGlass = includeGlass && Math.random() < 0.36;

      if (p.isGlass) {
        this._color.setHex(0xd6f0ff);
      } else {
        this._color.setHex(Math.random() < 0.55 ? 0xffc65c : 0xff6e24);
      }
      this.sparkMesh.setColorAt(idx, this._color);
    }
    if (this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.needsUpdate = true;
    }
    this.sparkMesh.visible = true;
    this.sparkDirty = true;
  }

  public setWeatherVisibility(inTunnel: boolean, isSunset: boolean, quality: QualityPreset = 'high'): void {
    const suppressRain = inTunnel || isSunset;
    const activeRain = suppressRain ? 0 : quality === 'smooth' ? 520 : RAIN_COUNT;
    this.rainMesh.visible = activeRain > 0;
    this.rainMesh.count = activeRain;
    if (this.lensPass) {
      this.lensPass.uniforms.uRainStrength.value = suppressRain ? 0.0 : 1.0;
    }
  }

  public update(
    dt: number,
    elapsedTime: number,
    playerX: number,
    speedMs: number,
    overdriveIntensity: number,
    nitrousActive: boolean,
    quality: QualityPreset,
    lightningIntensity = 0,
    inTunnel = false,
    isSunset = false,
    tunnelPresence?: number,
    tunnelClipMinZ = 1e6,
    tunnelClipMaxZ = -1e6,
  ): void {
    // 1. Update ultra-fine rain streaks (clear & dry during Golden Sunset and inside enclosed tunnel bores,
    //    while remaining visible outside tunnel entry and exit portals!)
    const effectiveTunnelPresence = tunnelPresence !== undefined ? tunnelPresence : (inTunnel ? 1 : 0);
    const hasTunnelClip = tunnelClipMaxZ > tunnelClipMinZ;
    const fullyInsideTunnel = hasTunnelClip
      ? (tunnelClipMinZ <= -96 && tunnelClipMaxZ >= 6)
      : inTunnel;
    const suppressRain = isSunset || fullyInsideTunnel;
    const targetRain = suppressRain ? 0 : quality === 'smooth' ? 520 : RAIN_COUNT;
    const rainTilt = Math.min(0.42, speedMs * 0.0045);
    const baseLen = 0.72 + speedMs * 0.011 + overdriveIntensity * 0.32;
    const zMove = speedMs * dt * 0.85;

    this.rainMat.uniforms.uPlayerX.value = playerX;
    this.rainMat.uniforms.uOverdrive.value = overdriveIntensity;

    if (targetRain > 0) {
      // Precompute shared Euler(rainTilt, 0, 0.04, 'XYZ') rotation basis ONCE per frame!
      // Eliminates 1,050 per-frame Euler -> Quaternion -> Matrix4.compose trig conversions.
      const cx = Math.cos(rainTilt);
      const sx = Math.sin(rainTilt);
      const cz = Math.cos(0.04);
      const sz = Math.sin(0.04);
      const r00 = cz;
      const r10 = cx * sz;
      const r20 = sx * sz;
      const r01 = -sz;
      const r11 = cx * cz;
      const r21 = sx * cz;
      const r12 = -sx;
      const r22 = cx;

      const rainArr = this.rainMesh.instanceMatrix.array as Float32Array;
      const data = this.rainData;
      const fallMult = 1 + overdriveIntensity * 0.3;
      let writtenRain = 0;

      for (let i = 0; i < targetRain; i++) {
        const o = i * 6;
        let rx = data[o];
        let ry = data[o + 1] - data[o + 3] * fallMult * dt;
        let rz = data[o + 2] + zMove;

        if (ry < 0 || rz > 6) {
          rx = playerX + (Math.random() - 0.5) * 30;
          ry = 13 + Math.random() * 6;
          rz = -2 - Math.random() * 94;
        }
        data[o] = rx;
        data[o + 1] = ry;
        data[o + 2] = rz;

        // Clip raindrops strictly outside the visible tunnel bore so rain never falls through the tunnel roof
        if (hasTunnelClip && rz < tunnelClipMaxZ && rz > tunnelClipMinZ) {
          continue;
        }

        const sy = baseLen * data[o + 4];
        const m = writtenRain * 16;
        rainArr[m] = r00;
        rainArr[m + 1] = r10;
        rainArr[m + 2] = r20;
        rainArr[m + 3] = 0;
        rainArr[m + 4] = r01 * sy;
        rainArr[m + 5] = r11 * sy;
        rainArr[m + 6] = r21 * sy;
        rainArr[m + 7] = 0;
        rainArr[m + 8] = 0;
        rainArr[m + 9] = r12;
        rainArr[m + 10] = r22;
        rainArr[m + 11] = 0;
        rainArr[m + 12] = rx;
        rainArr[m + 13] = ry;
        rainArr[m + 14] = rz;
        rainArr[m + 15] = 1;
        writtenRain++;
      }
      this.rainMesh.count = writtenRain;
      this.rainMesh.visible = writtenRain > 0;
      if (writtenRain > 0) {
        this.rainMesh.instanceMatrix.needsUpdate = true;
      }
    } else {
      this.rainMesh.count = 0;
      this.rainMesh.visible = false;
    }

    // 2. Update dense low-lying wet tire spray mist (O(1) short-circuit when idle + direct matrix writes)
    if (this.activeSprayCount > 0 || this.sprayDirty) {
      const sprayArr = this.sprayMesh.instanceMatrix.array as Float32Array;
      let sprayMoved = this.sprayDirty;
      for (let i = 0; i < SPRAY_CAPACITY; i++) {
        const p = this.sprayPool[i];
        if (!p.active) continue;
        sprayMoved = true;
        p.age += dt;
        const m = i * 16;
        if (p.age >= p.life) {
          p.active = false;
          this.activeSprayCount = Math.max(0, this.activeSprayCount - 1);
          sprayArr[m] = 0.001;
          sprayArr[m + 1] = 0;
          sprayArr[m + 2] = 0;
          sprayArr[m + 3] = 0;
          sprayArr[m + 4] = 0;
          sprayArr[m + 5] = 0.001;
          sprayArr[m + 6] = 0;
          sprayArr[m + 7] = 0;
          sprayArr[m + 8] = 0;
          sprayArr[m + 9] = 0;
          sprayArr[m + 10] = 0.001;
          sprayArr[m + 11] = 0;
          sprayArr[m + 12] = 0;
          sprayArr[m + 13] = -100;
          sprayArr[m + 14] = 0;
          sprayArr[m + 15] = 1;
          continue;
        }
        const t = p.age / p.life;
        p.x += p.vx * dt;
        p.y += p.vy * dt * (1 - t);
        p.z += p.vz * dt;
        const size = p.scale * (0.75 + t * 2.2) * (1 - t * 0.35);
        const sx = size * 1.25;
        const sy = size * 0.78;
        const rotZ = t * 1.1;
        const cz = Math.cos(rotZ);
        const sz = Math.sin(rotZ);
        sprayArr[m] = cz * sx;
        sprayArr[m + 1] = sz * sx;
        sprayArr[m + 2] = 0;
        sprayArr[m + 3] = 0;
        sprayArr[m + 4] = -sz * sy;
        sprayArr[m + 5] = cz * sy;
        sprayArr[m + 6] = 0;
        sprayArr[m + 7] = 0;
        sprayArr[m + 8] = 0;
        sprayArr[m + 9] = 0;
        sprayArr[m + 10] = 1;
        sprayArr[m + 11] = 0;
        sprayArr[m + 12] = p.x;
        sprayArr[m + 13] = p.y;
        sprayArr[m + 14] = p.z;
        sprayArr[m + 15] = 1;
      }
      if (sprayMoved) {
        this.sprayMesh.instanceMatrix.needsUpdate = true;
        this.sprayDirty = false;
      }
      this.sprayMesh.visible = this.activeSprayCount > 0;
    }

    // 3. Update incandescent sparks & collision glass shards (O(1) short-circuit when idle)
    if (this.activeSparkCount > 0 || this.sparkDirty) {
      let sparkMoved = this.sparkDirty;
      for (let i = 0; i < SPARK_CAPACITY; i++) {
        const p = this.sparkPool[i];
        if (!p.active) continue;
        sparkMoved = true;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          this.activeSparkCount = Math.max(0, this.activeSparkCount - 1);
          this._dummy.position.set(0, -100, 0);
          this._dummy.scale.set(0.001, 0.001, 0.001);
          this._dummy.updateMatrix();
          this.sparkMesh.setMatrixAt(i, this._dummy.matrix);
          continue;
        }
        p.vy -= 18 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < 0.05) {
          p.y = 0.05;
          p.vy = Math.abs(p.vy) * 0.45;
        }

        const fade = 1 - p.age / p.life;
        this._dummy.position.set(p.x, p.y, p.z);
        this._dummy.rotation.set(p.vy * 0.05, p.vx * 0.05, p.isGlass ? p.age * 10 : 0);
        if (p.isGlass) {
          this._dummy.scale.set(2.0 * fade, 2.0 * fade, 0.35 * fade);
        } else {
          this._dummy.scale.set(1 * fade, 1 * fade, (1.15 + speedMs * 0.022) * fade);
        }
        this._dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, this._dummy.matrix);
      }
      if (sparkMoved) {
        this.sparkMesh.instanceMatrix.needsUpdate = true;
        this.sparkDirty = false;
      }
      this.sparkMesh.visible = this.activeSparkCount > 0;
    }

    // 4. Update calibrated Post-Processing uniforms (GPU)
    if (this.bloomPass && this.lensPass) {
      const speedNorm = Math.max(0, Math.min(1, (speedMs * 3.6 - 140) / 240));
      this.bloomPass.enabled = quality !== 'smooth';
      this.bloomPass.threshold = 0.95;
      this.bloomPass.radius = 0.16;
      this.bloomPass.strength = Math.min(
        0.26,
        (quality === 'ultra' ? 0.18 : 0.14) + overdriveIntensity * 0.05 + (nitrousActive ? 0.03 : 0),
      );

      this.lensPass.enabled = quality !== 'smooth';
      this.lensPass.uniforms.uTime.value = elapsedTime;
      this.lensPass.uniforms.uSpeedNorm.value = speedNorm;
      this.lensPass.uniforms.uNitrous.value = nitrousActive ? 1 : 0;
      this.lensPass.uniforms.uOverdrive.value = overdriveIntensity;
      const dryFactor = isSunset ? 0 : Math.max(0, 1 - effectiveTunnelPresence);
      const baseRainLens = quality === 'ultra' ? 0.25 + overdriveIntensity * 0.06 : 0.12;
      this.lensPass.uniforms.uRainStrength.value = baseRainLens * dryFactor;
      this.lensPass.uniforms.uLightning.value = isSunset ? 0 : lightningIntensity * dryFactor;
      this.lensPass.uniforms.uStreakTaps.value = quality === 'ultra' ? 3.0 : 2.0;
    }
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    isSoftwareGl: boolean,
    quality: QualityPreset,
  ): void {
    if (!isSoftwareGl && this.composer && quality !== 'smooth') {
      if (this.lensPass) {
        this.lensPass.uniforms.uExposure.value = renderer.toneMappingExposure;
      }
      this.composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  public setPixelRatio(pixelRatio: number): void {
    if (this.composer) {
      this.composer.setPixelRatio(pixelRatio);
    }
  }

  public resize(width: number, height: number): void {
    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(
        Math.max(1, Math.floor(width / 2)),
        Math.max(1, Math.floor(height / 2)),
      );
    }
    if (this.lensPass) {
      this.lensPass.uniforms.uAspect.value = width / Math.max(1, height);
    }
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.bloomPass?.dispose();
    this.lensPass?.dispose();
    this.composerTarget?.dispose();
    this.composer?.dispose();
  }
}
