import * as THREE from 'three';

export interface RoadTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

export interface MaterialTextureLibrary {
  road: RoadTextureSet;
  concreteMap: THREE.CanvasTexture;
  concreteRoughness: THREE.CanvasTexture;
  concreteNormal: THREE.CanvasTexture;
  steelMap: THREE.CanvasTexture;
  steelRoughness: THREE.CanvasTexture;
  steelNormal: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonRoughness: THREE.CanvasTexture;
  carbonNormal: THREE.CanvasTexture;
  paintClearcoatNormal: THREE.CanvasTexture;
  grilleMeshMap: THREE.CanvasTexture;
  brakeRotorMap: THREE.CanvasTexture;
  tireTreadMap: THREE.CanvasTexture;
  trailerMap: THREE.CanvasTexture;
  trailerNormal: THREE.CanvasTexture;
  gantrySignMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  softGlowMap: THREE.CanvasTexture;
  sprayParticleMap: THREE.CanvasTexture;
  skylineWindowMap: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

// Tileable periodic value noise so seamless highway textures never show seams
function periodicNoise(u: number, v: number, periodX: number, periodY: number): number {
  const x = u * periodX;
  const y = v * periodY;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);

  const x0 = ((xi % periodX) + periodX) % periodX;
  const x1 = (x0 + 1) % periodX;
  const y0 = ((yi % periodY) + periodY) % periodY;
  const y1 = (y0 + 1) % periodY;

  const a = hash2(x0, y0);
  const b = hash2(x1, y0);
  const c = hash2(x0, y1);
  const d = hash2(x1, y1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function periodicFbm(u: number, v: number, basePeriodX: number, basePeriodY: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let px = basePeriodX;
  let py = basePeriodY;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise(u, v, px, py);
    px *= 2;
    py *= 2;
    amp *= 0.5;
  }
  return sum;
}

function heightToNormalCanvas(
  heightData: Float32Array,
  width: number,
  height: number,
  strength: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const d = img.data;

  for (let y = 0; y < height; y++) {
    const ym = (y - 1 + height) % height;
    const yp = (y + 1) % height;
    for (let x = 0; x < width; x++) {
      const xm = (x - 1 + width) % width;
      const xp = (x + 1) % width;

      const tl = heightData[ym * width + xm];
      const t = heightData[ym * width + x];
      const tr = heightData[ym * width + xp];
      const l = heightData[y * width + xm];
      const r = heightData[y * width + xp];
      const bl = heightData[yp * width + xm];
      const b = heightData[yp * width + x];
      const br = heightData[yp * width + xp];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * width + x) * 4;
      d[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Generates high-resolution (1024x1024) rain-drenched highway asphalt PBR textures:
 * - Multi-scale stone aggregate grain + glossy bitumen tar crack repairs
 * - Distinct dark mirror-like rain puddles (roughness ~0.025, optically flat normals)
 *   contrasting sharply against gritty damp porous tarmac (roughness ~0.72-0.86)
 * - Realistic tire wear channels, drainage gutter darkness & subtle petroleum sheen
 * - Weathered retro-reflective thermoplastic lane dashes & amber/white shoulder lines
 */
function generateRoadTextures(maxAniso: number): RoadTextureSet {
  const size = 1024;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const heightField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Multi-scale mineral aggregate grain
      const fineGrain = hash2(x * 1.13, y * 1.13);
      const stoneAggregate = periodicNoise(u, v, 112, 112);
      const broadWear = periodicFbm(u, v, 4, 4, 3);
      const microPores = periodicNoise(u * 2.5, v * 2.5, 128, 128);

      // Domain-warped puddle basin noise for organic standing-water pools
      const warpX = periodicNoise(u + 0.17, v + 0.41, 6, 6) * 0.085;
      const warpY = periodicNoise(u + 0.63, v + 0.29, 6, 6) * 0.085;
      const puddleNoise = periodicFbm(u + warpX, v + warpY, 4, 5, 4);

      // 4 highway lanes (centers at 0.125, 0.375, 0.625, 0.875)
      let tireTrack = 0;
      for (let lane = 0; lane < 4; lane++) {
        const cx = (lane + 0.5) / 4;
        const dL = Math.abs(u - (cx - 0.048));
        const dR = Math.abs(u - (cx + 0.048));
        tireTrack = Math.max(
          tireTrack,
          Math.exp(-(dL * dL) / 0.00036),
          Math.exp(-(dR * dR) / 0.00036),
        );
      }

      // Standing water collects naturally along tire ruts and shoulder drainage gutters
      const gutterBias =
        Math.exp(-Math.pow(u - 0.055, 2) / 0.0022) + Math.exp(-Math.pow(u - 0.945, 2) / 0.0022);
      const waterLevel = puddleNoise + tireTrack * 0.17 + gutterBias * 0.16;

      // Crisp puddle meniscus transition: distinct mirror pools vs damp gritty asphalt
      const rawPuddle = (waterLevel - 0.60) * 10.5;
      const puddle = Math.max(0, Math.min(1, rawPuddle));
      const smoothPuddle = puddle * puddle * (3 - 2 * puddle);

      // Subtle glossy bitumen tar-seal hairline cracks
      const crackRaw = Math.abs(periodicFbm(u + 0.22, v + 0.51, 7, 7, 3) - 0.5);
      const tarSeam = crackRaw < 0.0040 ? (1 - crackRaw / 0.0040) * (1 - smoothPuddle * 0.8) : 0;

      // Subtle pavement longitudinal paving seam along lane divider 0.5
      const centerSeam = Math.exp(-Math.pow(u - 0.5, 2) / 0.000018) * 0.42;

      // Subtle thin-film oil sheen around puddle edges
      const oilNoise = periodicNoise(u * 5.2 + 0.3, v * 5.2 + 0.7, 16, 16);
      const oilEdge = Math.sin(smoothPuddle * Math.PI * 3.5 + oilNoise * 2.0);
      const hasOil = smoothPuddle > 0.06 && smoothPuddle < 0.90 ? Math.max(0, oilEdge) * 0.24 : 0;

      // Albedo: rich dark charcoal tarmac darkened naturally inside wet puddles & hairline seams
      let base =
        31 +
        fineGrain * 11 +
        stoneAggregate * 11 +
        microPores * 6 +
        broadWear * 7 -
        tireTrack * 8 -
        smoothPuddle * 17 -
        tarSeam * 10 -
        centerSeam * 9;
      base = Math.max(6, Math.min(62, base));

      const idx = (y * size + x) * 4;
      const rOil = hasOil * (Math.sin(oilNoise * 6.28) * 7 + 3);
      const gOil = hasOil * (Math.sin(oilNoise * 6.28 + 2.1) * 6 + 4);
      const bOil = hasOil * (Math.sin(oilNoise * 6.28 + 4.2) * 8 + 5);

      aImg.data[idx] = Math.round(Math.max(0, Math.min(255, base * 0.93 + rOil)));
      aImg.data[idx + 1] = Math.round(Math.max(0, Math.min(255, base * 0.96 + gOil)));
      aImg.data[idx + 2] = Math.round(Math.max(0, Math.min(255, base * 1.05 + bOil)));
      aImg.data[idx + 3] = 255;

      // Roughness:
      // - Gritty damp asphalt = 0.74 - 0.86
      // - Polished tire tracks = 0.38 - 0.48
      // - Glossy tar seams = 0.14
      // - Mirror puddles = 0.02 - 0.04
      let asphaltRough = 0.80 - tireTrack * 0.28 + (fineGrain - 0.5) * 0.12;
      asphaltRough = asphaltRough * (1 - tarSeam) + 0.14 * tarSeam;
      const finalRough = asphaltRough * (1 - smoothPuddle) + 0.025 * smoothPuddle;
      const roughByte = Math.round(Math.max(5, Math.min(244, finalRough * 255)));
      rImg.data[idx] = roughByte;
      rImg.data[idx + 1] = roughByte;
      rImg.data[idx + 2] = roughByte;
      rImg.data[idx + 3] = 255;

      // Micro-relief height field: completely optically flat inside puddles
      const h =
        (fineGrain * 0.36 + stoneAggregate * 0.54 + microPores * 0.25 + tarSeam * 0.28 - centerSeam * 0.4) *
        (1 - smoothPuddle);
      heightField[y * size + x] = h;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Crisp weathered thermoplastic highway lane markings
  const shoulderW = Math.round(size * 0.0115);
  aCtx.fillStyle = 'rgba(235, 168, 42, 0.92)';
  aCtx.fillRect(Math.round(size * 0.018), 0, shoulderW, size);
  aCtx.fillStyle = 'rgba(236, 240, 248, 0.92)';
  aCtx.fillRect(Math.round(size * 0.970), 0, shoulderW, size);

  rCtx.fillStyle = 'rgb(96, 96, 96)';
  rCtx.fillRect(Math.round(size * 0.018), 0, shoulderW, size);
  rCtx.fillRect(Math.round(size * 0.970), 0, shoulderW, size);

  // Dashed lane dividers at 0.25, 0.50, 0.75
  const dividerUs = [0.25, 0.5, 0.75];
  const dashCount = 4;
  const dashStep = size / dashCount;
  const dashLen = dashStep * 0.44;
  const lineW = Math.round(size * 0.0108);

  for (const du of dividerUs) {
    const px = Math.round(du * size - lineW / 2);
    for (let d = 0; d < dashCount; d++) {
      const py = Math.round(d * dashStep + dashStep * 0.14);
      aCtx.fillStyle = du === 0.5 ? 'rgba(244, 248, 255, 0.94)' : 'rgba(228, 234, 244, 0.88)';
      aCtx.fillRect(px, py, lineW, dashLen);

      rCtx.fillStyle = 'rgb(92, 92, 92)';
      rCtx.fillRect(px, py, lineW, dashLen);
    }
  }

  // Subtle asphalt grit chipping over paint lines for photorealistic wear
  aCtx.fillStyle = 'rgba(16, 19, 25, 0.28)';
  for (let i = 0; i < 320; i++) {
    const sx = hash2(i, 19.3) * size;
    const sy = hash2(i, 41.7) * size;
    aCtx.fillRect(sx, sy, 2 + hash2(i, 5.1) * 3, 3 + hash2(i, 9.7) * 5);
  }

  const normalCanvas = heightToNormalCanvas(heightField, size, size, 1.55);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 18);
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 18);
  roughnessMap.anisotropy = maxAniso;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(1, 18);
  normalMap.anisotropy = maxAniso;

  return { map, roughnessMap, normalMap };
}

function generateConcreteTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const size = 256;
  const aCanvas = document.createElement('canvas');
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const heightField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const wetBase = Math.pow(v, 1.55) * 0.54;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = periodicFbm(u, v, 8, 8, 3);
      const streak = periodicNoise(u, v, 28, 4);
      const grit = hash2(x, y);
      const seam = Math.abs(((u * 2) % 1) - 0.5) > 0.484 ? 1 : 0;

      const val = Math.max(
        20,
        Math.min(126, (86 + n * 26 - streak * 18 + grit * 10) * (1 - wetBase) - seam * 30),
      );
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(val * 0.94);
      aImg.data[idx + 1] = Math.round(val * 0.97);
      aImg.data[idx + 2] = Math.round(val * 1.03);
      aImg.data[idx + 3] = 255;

      const rough = Math.round(Math.max(40, Math.min(245, (0.86 - wetBase * 0.54 - streak * 0.12) * 255)));
      rImg.data[idx] = rough;
      rImg.data[idx + 1] = rough;
      rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;

      heightField[y * size + x] = n * 0.65 + grit * 0.35 - seam * 1.1;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle retro-reflective amber highway safety stripe along barrier face
  aCtx.fillStyle = 'rgba(228, 168, 34, 0.36)';
  aCtx.fillRect(0, Math.round(size * 0.68), size, 7);

  const normalCanvas = heightToNormalCanvas(heightField, size, size, 1.5);

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(36, 1);
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(36, 1);
  roughnessMap.anisotropy = maxAniso;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(36, 1);
  normalMap.anisotropy = maxAniso;

  return { map, roughnessMap, normalMap };
}

function generateSteelTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 128;
  const aCanvas = document.createElement('canvas');
  aCanvas.width = w;
  aCanvas.height = h;
  const aCtx = aCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d')!;

  const aImg = aCtx.createImageData(w, h);
  const rImg = rCtx.createImageData(w, h);
  const heightField = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const brushBand = periodicNoise(0.2, y / h, 4, 24);
    const wFlute = Math.sin((y / h) * Math.PI * 4);
    for (let x = 0; x < w; x++) {
      const micro = hash2(x * 0.4, y * 1.9);
      const spangle = periodicNoise(x / w, y / h, 24, 12);
      const val = Math.max(52, Math.min(182, 114 + brushBand * 24 + wFlute * 18 + spangle * 12 + micro * 8));
      const idx = (y * w + x) * 4;
      aImg.data[idx] = Math.round(val * 0.94);
      aImg.data[idx + 1] = Math.round(val * 0.98);
      aImg.data[idx + 2] = Math.round(val * 1.05);
      aImg.data[idx + 3] = 255;

      const rVal = Math.round(Math.max(42, Math.min(180, (0.34 + brushBand * 0.18 + micro * 0.08) * 255)));
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;

      heightField[y * w + x] = wFlute * 0.65 + spangle * 0.15 + micro * 0.08;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const normalCanvas = heightToNormalCanvas(heightField, w, h, 1.6);

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(48, 1);
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(48, 1);
  roughnessMap.anisotropy = maxAniso;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(48, 1);
  normalMap.anisotropy = maxAniso;

  return { map, roughnessMap, normalMap };
}

function generateCarbonTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const size = 256;
  const aCanvas = document.createElement('canvas');
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const heightField = new Float32Array(size * size);

  const cell = 16;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      const lx = (x % cell) / cell;
      const ly = (y % cell) / cell;
      const isWarp = (cx + cy) % 4 < 2;

      // Smooth pillowed fiber bundle height inside each 2x2 twill cell
      const arch = isWarp ? Math.sin(lx * Math.PI) * (0.7 + 0.3 * Math.sin(ly * Math.PI)) : Math.sin(ly * Math.PI) * (0.7 + 0.3 * Math.sin(lx * Math.PI));
      const shade = isWarp ? 26 + arch * 26 : 16 + arch * 18;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(shade * 0.95);
      aImg.data[idx + 1] = Math.round(shade * 0.99);
      aImg.data[idx + 2] = Math.round(shade * 1.08);
      aImg.data[idx + 3] = 255;

      const rByte = Math.round((isWarp ? 0.24 : 0.42) * 255 + (1 - arch) * 30);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      heightField[y * size + x] = arch * (isWarp ? 0.85 : 0.55);
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const normalCanvas = heightToNormalCanvas(heightField, size, size, 1.35);

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(10, 10);
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(10, 10);
  roughnessMap.anisotropy = maxAniso;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(10, 10);
  normalMap.anisotropy = maxAniso;

  return { map, roughnessMap, normalMap };
}

/**
 * Generates a delicate tileable clearcoat normal map simulating fine micro-beaded rainwater
 * droplets on waxed automotive clearcoat paint.
 */
function generatePaintClearcoatNormal(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const heightField = new Float32Array(size * size);

  // Subtle metallic orange-peel micro-texture
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      heightField[y * size + x] = periodicNoise(x / size, y / size, 32, 32) * 0.08;
    }
  }

  // Scatter crisp hemispherical rain beads on the clearcoat surface
  const dropCount = 95;
  for (let i = 0; i < dropCount; i++) {
    const cx = hash2(i * 3.17, 1.7) * size;
    const cy = hash2(i * 7.31, 4.3) * size;
    const rad = 2.2 + hash2(i * 2.1, 9.5) * 4.4;
    const rInt = Math.ceil(rad);

    for (let dy = -rInt; dy <= rInt; dy++) {
      for (let dx = -rInt; dx <= rInt; dx++) {
        const dist = Math.hypot(dx, dy);
        if (dist >= rad) continue;
        const px = ((Math.round(cx) + dx) % size + size) % size;
        const py = ((Math.round(cy) + dy) % size + size) % size;
        const dome = Math.sqrt(Math.max(0, 1 - (dist / rad) * (dist / rad)));
        heightField[py * size + px] = Math.max(heightField[py * size + px], dome * 0.72);
      }
    }
  }

  const normalCanvas = heightToNormalCanvas(heightField, size, size, 0.9);
  const tex = new THREE.CanvasTexture(normalCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Generates a dark hexagonal motorsport honeycomb mesh texture for radiator intakes & rear fascia grilles.
 */
function generateGrilleMeshTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#040508';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#252c38';
  ctx.lineWidth = 2.4;
  const r = 10;
  const dx = r * 1.732;
  const dy = r * 1.5;

  for (let row = -1; row < size / dy + 2; row++) {
    for (let col = -1; col < size / dx + 2; col++) {
      const cx = col * dx + (row % 2 === 0 ? 0 : dx * 0.5);
      const cy = row * dy;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 + Math.PI / 6;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 3);
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Generates a cross-drilled, radially brushed carbon-ceramic brake rotor texture.
 */
function generateBrakeRotorTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.fillStyle = '#362c28';
  ctx.fillRect(0, 0, size, size);

  // Concentric brushed machining grooves
  for (let r = 34; r < 124; r += 2) {
    const shade = 92 + Math.round(Math.sin(r * 0.7) * 18);
    ctx.strokeStyle = `rgb(${shade + 12}, ${shade}, ${shade - 8})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Dark anodized inner hat
  ctx.fillStyle = '#181c24';
  ctx.beginPath();
  ctx.arc(c, c, 44, 0, Math.PI * 2);
  ctx.fill();

  // Cross-drilled ventilation holes in curved arcs
  ctx.fillStyle = '#090a0d';
  const spokes = 12;
  for (let i = 0; i < spokes; i++) {
    const baseA = (i / spokes) * Math.PI * 2;
    for (let h = 0; h < 4; h++) {
      const a = baseA + h * 0.085;
      const rad = 58 + h * 15;
      ctx.beginPath();
      ctx.arc(c + Math.cos(a) * rad, c + Math.sin(a) * rad, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Generates a performance tire tread & sidewall micro-grain map.
 */
function generateTireTreadTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#14171d';
  ctx.fillRect(0, 0, size, size);

  // Longitudinal rain-evacuation channels
  ctx.fillStyle = '#07080a';
  for (const gx of [68, 108, 148, 188]) {
    ctx.fillRect(gx - 5, 0, 10, size);
  }

  // V-shaped directional water-siping grooves
  ctx.strokeStyle = '#090b0e';
  ctx.lineWidth = 5;
  for (let y = -size; y < size * 2; y += 22) {
    ctx.beginPath();
    ctx.moveTo(20, y);
    ctx.lineTo(128, y + 36);
    ctx.lineTo(236, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Generates corrugated riveted aluminum semi-trailer paneling + highway splash grime + DOT tape.
 */
function generateTrailerTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const heightField = new Float32Array(w * h);

  // Base brushed aluminum
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#a2adb9');
  grad.addColorStop(0.65, '#8a95a3');
  grad.addColorStop(1, '#58606c'); // lower road-spray dirt band
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Vertical corrugation ribs & panel rivets
  for (let x = 0; x < w; x++) {
    const rib = Math.sin((x / w) * Math.PI * 48);
    const panelSeam = x % 64 === 0 ? -0.9 : 0;
    for (let y = 0; y < h; y++) {
      heightField[y * w + x] = rib * 0.55 + panelSeam;
    }
    if (rib > 0.35) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(x, 0, 1, h);
    } else if (rib < -0.35) {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(x, 0, 1, h);
    }
    if (x % 64 === 0) {
      ctx.fillStyle = 'rgba(20, 26, 34, 0.45)';
      ctx.fillRect(x, 0, 2, h);
    }
  }

  // Red & white DOT reflective conspicuity tape near bottom edge
  const tapeY = Math.round(h * 0.86);
  for (let x = 0; x < w; x += 32) {
    ctx.fillStyle = (x / 32) % 2 === 0 ? '#dc2626' : '#f1f5f9';
    ctx.fillRect(x, tapeY, 32, 9);
  }

  const normalCanvas = heightToNormalCanvas(heightField, w, h, 1.4);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = maxAniso;

  return { map, normalMap };
}

function generateGantrySignTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const bgGrad = ctx.createLinearGradient(0, 0, 0, 256);
  bgGrad.addColorStop(0, '#07402c');
  bgGrad.addColorStop(0.5, '#0b543a');
  bgGrad.addColorStop(1, '#052c1e');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1024, 256);

  // Subtle vertical aluminum sign slat joints & rain streaks
  ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
  for (let x = 64; x < 1024; x += 64) {
    ctx.fillRect(x, 0, 2, 256);
  }
  for (let i = 0; i < 80; i++) {
    const sx = hash2(i, 3.1) * 1024;
    const sw = 1.5 + hash2(i, 7.4) * 4;
    ctx.fillRect(sx, 0, sw, 256);
  }

  // Retro-reflective white outer border with rounded feel
  ctx.strokeStyle = '#e8f3ee';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 996, 228);

  // Center lane divider rule
  ctx.fillStyle = 'rgba(232, 241, 238, 0.65)';
  ctx.fillRect(510, 26, 4, 204);

  // Route shield badge (LEFT)
  ctx.fillStyle = '#0f3c7a';
  ctx.fillRect(42, 40, 74, 54);
  ctx.strokeStyle = '#eff8f4';
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 40, 74, 54);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 24px "Oxanium", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('W1', 79, 76);

  ctx.fillStyle = '#f2faf6';
  ctx.font = '700 40px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('APEX EXPRESSWAY', 302, 84);

  ctx.fillStyle = '#f8c957';
  ctx.font = '700 26px "JetBrains Mono", monospace';
  ctx.fillText('SECTOR 09  ·  NORTH', 262, 134);

  // Route shield badge (RIGHT)
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(540, 40, 74, 54);
  ctx.strokeStyle = '#eff8f4';
  ctx.lineWidth = 3;
  ctx.strokeRect(540, 40, 74, 54);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 24px "Oxanium", sans-serif';
  ctx.fillText('E4', 577, 76);

  ctx.fillStyle = '#f2faf6';
  ctx.font = '700 40px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('HARBOR TUNNEL', 796, 84);

  ctx.fillStyle = '#cce7dc';
  ctx.font = '600 26px "JetBrains Mono", monospace';
  ctx.fillText('BAYSIDE  2.4 KM', 762, 134);

  const drawDownArrow = (cx: number, cy: number) => {
    ctx.fillStyle = '#f2faf6';
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy - 26);
    ctx.lineTo(cx + 10, cy - 26);
    ctx.lineTo(cx + 10, cy + 4);
    ctx.lineTo(cx + 26, cy + 4);
    ctx.lineTo(cx, cy + 32);
    ctx.lineTo(cx - 26, cy + 4);
    ctx.lineTo(cx - 10, cy + 4);
    ctx.closePath();
    ctx.fill();
  };
  drawDownArrow(160, 192);
  drawDownArrow(364, 192);
  drawDownArrow(660, 192);
  drawDownArrow(864, 192);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function generateRadialTexture(
  innerColor: string,
  midColor: string,
  outerColor: string,
  size = 128,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.45, midColor);
  grad.addColorStop(1, outerColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Dense architectural skyscraper curtain-wall facade texture (1024x1024):
 * Thousands of crisp warm-office, cool-LED, and soft-amber suites with interior ceiling depth,
 * partial Venetian blinds, dark mechanical floors, and crisp structural mullions.
 */
function generateSkylineWindowTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#04070e';
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural metallic curtain-wall mullions & floor slabs
  ctx.fillStyle = 'rgba(26, 40, 66, 0.36)';
  for (let x = 0; x < w; x += 12) {
    ctx.fillRect(x, 0, 1.5, h);
  }
  ctx.fillStyle = 'rgba(10, 16, 28, 0.65)';
  for (let y = 0; y < h; y += 16) {
    ctx.fillRect(0, y, w, 4);
  }

  const cols = 42;
  const rows = 96;
  const cw = w / cols;
  const rh = h / rows;

  for (let r = 2; r < rows - 2; r++) {
    // Dark mechanical ventilation louver floors every 18 stories
    if (r % 18 === 0 || r % 18 === 1) continue;
    const floorOcc = hash2(r * 1.37, 17.9);
    if (floorOcc < 0.24) continue;

    let suiteLit = false;
    let suiteTemp = 0.5;
    for (let c = 1; c < cols - 1; c++) {
      if (c % 4 === 1 || hash2(c * 2.7, r * 5.3) > 0.72) {
        suiteLit = hash2(c * 3.9, r * 7.1) > (floorOcc > 0.72 ? 0.34 : 0.62);
        suiteTemp = hash2(c * 1.9, r * 2.9);
      }
      if (!suiteLit) continue;

      const alpha = 0.30 + hash2(c * 6.1, r * 4.7) * 0.62;
      const wx = Math.round(c * cw + 2);
      const wy = Math.round(r * rh + 2);
      const ww = Math.max(2, Math.round(cw - 4));
      const wh = Math.max(2, Math.round(rh - 5));

      // Subtle top-bright interior ceiling light gradient inside each window pane
      if (suiteTemp > 0.64) {
        ctx.fillStyle = `rgba(255, 214, 152, ${alpha.toFixed(2)})`;
      } else if (suiteTemp > 0.28) {
        ctx.fillStyle = `rgba(186, 222, 255, ${(alpha * 0.9).toFixed(2)})`;
      } else {
        ctx.fillStyle = `rgba(255, 172, 108, ${(alpha * 0.82).toFixed(2)})`;
      }
      ctx.fillRect(wx, wy, ww, wh);

      // Simulate upper window blind / interior depth shadow on ~35% of panes
      if (hash2(c * 11.3, r * 8.9) > 0.65) {
        ctx.fillStyle = 'rgba(4, 8, 16, 0.45)';
        ctx.fillRect(wx, wy, ww, Math.max(1, Math.round(wh * 0.42)));
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createMaterialTextureLibrary(
  renderer: THREE.WebGLRenderer,
): MaterialTextureLibrary {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const road = generateRoadTextures(maxAniso);
  const concrete = generateConcreteTextures(maxAniso);
  const steel = generateSteelTextures(maxAniso);
  const carbon = generateCarbonTextures(maxAniso);
  const paintClearcoatNormal = generatePaintClearcoatNormal(maxAniso);
  const grilleMeshMap = generateGrilleMeshTexture(maxAniso);
  const brakeRotorMap = generateBrakeRotorTexture(maxAniso);
  const tireTreadMap = generateTireTreadTexture(maxAniso);
  const trailer = generateTrailerTextures(maxAniso);
  const gantrySignMap = generateGantrySignTexture(maxAniso);
  const contactShadowMap = generateRadialTexture(
    'rgba(0, 0, 0, 0.92)',
    'rgba(0, 0, 0, 0.54)',
    'rgba(0, 0, 0, 0.0)',
    128,
  );
  const softGlowMap = generateRadialTexture(
    'rgba(255, 255, 255, 0.88)',
    'rgba(255, 255, 255, 0.24)',
    'rgba(255, 255, 255, 0.0)',
    128,
  );
  const sprayParticleMap = generateRadialTexture(
    'rgba(205, 224, 245, 0.42)',
    'rgba(155, 182, 215, 0.15)',
    'rgba(100, 130, 175, 0.0)',
    64,
  );
  const skylineWindowMap = generateSkylineWindowTexture(maxAniso);

  return {
    road,
    concreteMap: concrete.map,
    concreteRoughness: concrete.roughnessMap,
    concreteNormal: concrete.normalMap,
    steelMap: steel.map,
    steelRoughness: steel.roughnessMap,
    steelNormal: steel.normalMap,
    carbonMap: carbon.map,
    carbonRoughness: carbon.roughnessMap,
    carbonNormal: carbon.normalMap,
    paintClearcoatNormal,
    grilleMeshMap,
    brakeRotorMap,
    tireTreadMap,
    trailerMap: trailer.map,
    trailerNormal: trailer.normalMap,
    gantrySignMap,
    contactShadowMap,
    softGlowMap,
    sprayParticleMap,
    skylineWindowMap,
    dispose: () => {
      road.map.dispose();
      road.roughnessMap.dispose();
      road.normalMap.dispose();
      concrete.map.dispose();
      concrete.roughnessMap.dispose();
      concrete.normalMap.dispose();
      steel.map.dispose();
      steel.roughnessMap.dispose();
      steel.normalMap.dispose();
      carbon.map.dispose();
      carbon.roughnessMap.dispose();
      carbon.normalMap.dispose();
      paintClearcoatNormal.dispose();
      grilleMeshMap.dispose();
      brakeRotorMap.dispose();
      tireTreadMap.dispose();
      trailer.map.dispose();
      trailer.normalMap.dispose();
      gantrySignMap.dispose();
      contactShadowMap.dispose();
      softGlowMap.dispose();
      sprayParticleMap.dispose();
      skylineWindowMap.dispose();
    },
  };
}

/**
 * Generates a high-contrast Night-City HDRI environment map via PMREMGenerator.
 * Crisp overhead sodium-amber & cool-white highway luminaire softbox strips + flanking
 * metropolitan light bands glide naturally across sculpted automotive bodywork and mirror puddles.
 */
export function createNightCityEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x03060e);

  const skyGeo = new THREE.SphereGeometry(50, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      void main() {
        float h = clamp(vPos.y, -1.0, 1.0);
        vec3 zenith = vec3(0.012, 0.022, 0.056);
        vec3 midSky = vec3(0.042, 0.072, 0.145);
        vec3 horizon = vec3(0.13, 0.14, 0.19);
        vec3 ground = vec3(0.01, 0.014, 0.022);
        vec3 col = h >= 0.0
          ? mix(horizon, mix(midSky, zenith, smoothstep(0.06, 0.62, h)), smoothstep(0.0, 0.34, h))
          : mix(horizon * 0.30, ground, smoothstep(0.0, -0.30, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // High-contrast overhead highway luminaire light-strips (authentic automotive studio reflection ribbons)
  const stripGeo = new THREE.PlaneGeometry(1.3, 18);
  const amberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.2, 2.45, 0.95), side: THREE.DoubleSide });
  const coolMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 3.35, 4.8), side: THREE.DoubleSide });

  for (let i = -3; i <= 3; i++) {
    const z = i * 11;
    const isWarm = i % 2 === 0;
    const leftStrip = new THREE.Mesh(stripGeo, isWarm ? amberMat : coolMat);
    leftStrip.position.set(-12, 16, z);
    leftStrip.rotation.x = Math.PI / 2;
    envScene.add(leftStrip);

    const rightStrip = new THREE.Mesh(stripGeo, isWarm ? coolMat : amberMat);
    rightStrip.position.set(12, 16, z);
    rightStrip.rotation.x = Math.PI / 2;
    envScene.add(rightStrip);
  }

  // Elongated studio-style overhead softbox strip so curved hypercar roofs & hood creases gleam like photography
  const topRibbon = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.05, 1.32, 1.82), side: THREE.DoubleSide }),
  );
  topRibbon.position.set(0, 23, 0);
  topRibbon.rotation.x = Math.PI / 2;
  envScene.add(topRibbon);

  // Flanking skyline warm/cool reflection bands for sculpted side haunches & door creases
  const cityGeo = new THREE.PlaneGeometry(44, 6.2);
  const leftCityMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.88, 1.55), side: THREE.DoubleSide });
  const rightCityMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 0.88, 0.42), side: THREE.DoubleSide });

  const leftPanel = new THREE.Mesh(cityGeo, leftCityMat);
  leftPanel.position.set(-30, 5.2, 0);
  leftPanel.rotation.y = Math.PI / 2;
  envScene.add(leftPanel);

  const rightPanel = new THREE.Mesh(cityGeo, rightCityMat);
  rightPanel.position.set(30, 5.2, 0);
  rightPanel.rotation.y = -Math.PI / 2;
  envScene.add(rightPanel);

  // Skyscraper neon silhouettes in PMREM for colorful wet reflections
  const bldgGeo = new THREE.BoxGeometry(4, 18, 5);
  const bldgMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.14, 0.25, 0.46) });
  const neonCyanMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 2.8, 4.4) });
  const neonAmberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.2, 1.5, 0.6) });

  const extraMeshes: THREE.Mesh[] = [];
  for (let b = -4; b <= 4; b++) {
    if (b === 0) continue;
    const side = b > 0 ? 1 : -1;
    const bMesh = new THREE.Mesh(bldgGeo, bldgMat);
    bMesh.position.set(side * (24 + Math.abs(b) * 3), 9, b * 11);
    envScene.add(bMesh);
    extraMeshes.push(bMesh);

    const neonMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 0.9),
      b % 2 === 0 ? neonCyanMat : neonAmberMat,
    );
    neonMesh.position.set(side * (24 + Math.abs(b) * 3 - side * 2.1), 17.5, b * 11);
    neonMesh.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    envScene.add(neonMesh);
    extraMeshes.push(neonMesh);
  }

  const envRT = pmrem.fromScene(envScene, 0.028);
  pmrem.dispose();

  for (const m of extraMeshes) m.geometry.dispose();
  bldgGeo.dispose();
  bldgMat.dispose();
  neonCyanMat.dispose();
  neonAmberMat.dispose();
  skyGeo.dispose();
  skyMat.dispose();
  stripGeo.dispose();
  amberMat.dispose();
  coolMat.dispose();
  topRibbon.geometry.dispose();
  (topRibbon.material as THREE.Material).dispose();
  cityGeo.dispose();
  leftCityMat.dispose();
  rightCityMat.dispose();

  return envRT.texture;
}

/**
 * Generates a rich Golden-Hour Sunset HDRI environment map via PMREMGenerator
 * so Sunset mode casts authentic amber-gold solar specular highlights & crimson-violet sky reflections
 * across clearcoat bodywork and wet asphalt puddles.
 */
export function createSunsetCityEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x160a14);

  const skyGeo = new THREE.SphereGeometry(50, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      void main() {
        float h = clamp(vPos.y, -1.0, 1.0);
        vec3 zenith = vec3(0.08, 0.05, 0.22);
        vec3 midSky = vec3(0.62, 0.20, 0.16);
        vec3 horizon = vec3(1.65, 0.68, 0.18);
        vec3 ground = vec3(0.04, 0.025, 0.03);
        vec3 col = h >= 0.0
          ? mix(horizon, mix(midSky, zenith, smoothstep(0.08, 0.62, h)), smoothstep(0.0, 0.34, h))
          : mix(horizon * 0.28, ground, smoothstep(0.0, -0.30, h));
        // Blazing low solar disc on the forward horizon (-Z)
        vec3 sunDir = normalize(vec3(0.18, 0.11, -1.0));
        float sunAmt = max(0.0, dot(normalize(vPos), sunDir));
        col += vec3(6.5, 3.2, 1.0) * pow(sunAmt, 42.0);
        col += vec3(1.5, 0.55, 0.2) * pow(sunAmt, 6.0);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  const stripGeo = new THREE.PlaneGeometry(1.6, 22);
  const warmMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.6, 2.2, 0.8), side: THREE.DoubleSide });
  const violetMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.9, 2.2), side: THREE.DoubleSide });

  for (let i = -2; i <= 2; i++) {
    const z = i * 14;
    const leftStrip = new THREE.Mesh(stripGeo, warmMat);
    leftStrip.position.set(-14, 17, z);
    leftStrip.rotation.x = Math.PI / 2;
    envScene.add(leftStrip);

    const rightStrip = new THREE.Mesh(stripGeo, i % 2 === 0 ? warmMat : violetMat);
    rightStrip.position.set(14, 17, z);
    rightStrip.rotation.x = Math.PI / 2;
    envScene.add(rightStrip);
  }

  const envRT = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  skyGeo.dispose();
  skyMat.dispose();
  stripGeo.dispose();
  warmMat.dispose();
  violetMat.dispose();

  return envRT.texture;
}
