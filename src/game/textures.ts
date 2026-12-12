import { laneTracks, outerDividers, roadU, shoulderX, ROAD_DECK_WIDTH } from './roadLayout';
import * as THREE from 'three';

export interface RoadTextureSet {
  map: THREE.CanvasTexture;
  twoWayMap: THREE.CanvasTexture;
  twoWayRoughness: THREE.CanvasTexture;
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
  cityGroundMap: THREE.CanvasTexture;
  cityGroundRoughness: THREE.CanvasTexture;
  industrialGroundMap: THREE.CanvasTexture;
  industrialGroundRoughness: THREE.CanvasTexture;
  abyssCityMap: THREE.CanvasTexture;
  tunnelTileMap: THREE.CanvasTexture;
  tunnelTileRoughness: THREE.CanvasTexture;
  tunnelExitSignMap: THREE.CanvasTexture;
  portalChevronMap: THREE.CanvasTexture;
  midriseFacadeMap: THREE.CanvasTexture;
  midriseFacadeNormal: THREE.CanvasTexture;
  glassTowerMap: THREE.CanvasTexture;
  glassTowerNormal: THREE.CanvasTexture;
  billboardAtlasMap: THREE.CanvasTexture;
  roadsideSignMap: THREE.CanvasTexture;
  treeFoliageMap: THREE.CanvasTexture;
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
      const microPores = periodicNoise(u, v, 320, 320);

      // Domain-warped puddle basin noise for organic standing-water pools
      const warpX = periodicNoise(u + 0.17, v + 0.41, 6, 6) * 0.085;
      const warpY = periodicNoise(u + 0.63, v + 0.29, 6, 6) * 0.085;
      const puddleNoise = periodicFbm(u + warpX, v + warpY, 4, 5, 4);

      // Long streaks of polished aggregate follow each wheel path.
      const polish = periodicNoise(u, v, 176, 6);
      let tireTrack = 0;
      for (let lane = 0; lane < laneTracks.length; lane++) {
        const cx = laneTracks[lane];
        const dL = Math.abs(u - (cx - 0.048));
        const dR = Math.abs(u - (cx + 0.048));
        tireTrack = Math.max(
          tireTrack,
          Math.exp(-(dL * dL) / 0.00036),
          Math.exp(-(dR * dR) / 0.00036),
        );
      }

      tireTrack *= 0.65 + polish * 0.55;

      // Standing water collects naturally along tire ruts and shoulder drainage gutters
      const gutterBias =
        Math.exp(-Math.pow(u - 0.08, 2) / 0.0022) + Math.exp(-Math.pow(u - 0.92, 2) / 0.0022);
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
      const oilNoise = periodicNoise(u + 0.3, v + 0.7, 83, 83);
      const oilEdge = Math.sin(smoothPuddle * Math.PI * 3.5 + oilNoise * 2.0);
      const hasOil = smoothPuddle > 0.06 && smoothPuddle < 0.90 ? Math.max(0, oilEdge) * 0.24 : 0;

      // Albedo: rich dark charcoal tarmac darkened naturally inside wet puddles & hairline seams
      let base =
        31 +
        (fineGrain - 0.5) * 18 + 5 +
        stoneAggregate * 15 +
        microPores * 6 +
        broadWear * 7 -
        tireTrack * 12 -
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
  const shoulderW = Math.round(size * 0.15 / ROAD_DECK_WIDTH);
  for (const side of [-1, 1]) {
    const stripe = Math.round(size * roadU(side * shoulderX) - shoulderW / 2);
    aCtx.fillStyle = side < 0 ? '#ffc155' : '#e0edff';
    aCtx.fillRect(stripe, 0, shoulderW, size);
    rCtx.fillStyle = '#606060';
    rCtx.fillRect(stripe, 0, shoulderW, size);
    const edge = Math.round(size * roadU(side * (shoulderX + 0.19)) - 4);
    for (let y = 0; y < size; y += 16) {
      aCtx.fillStyle = '#101726';
      aCtx.fillRect(edge, y, 8, 6);
      aCtx.fillStyle = '#647284';
      aCtx.fillRect(edge, y, 8, 1);
      rCtx.fillRect(edge, y, 8, 6);
    }
  }

  // Shared outer dividers for both traffic modes.
  const dashCount = 4;
  const dashStep = size / dashCount;
  const dashLen = dashStep * 0.44;
  const lineW = Math.round(size * 0.0108);

  for (const du of outerDividers) {
    const px = Math.round(du * size - lineW / 2);
    for (let d = 0; d < dashCount; d++) {
      const py = Math.round(d * dashStep + dashStep * 0.14);
      aCtx.fillStyle = 'rgba(228, 234, 244, 0.88)';
      aCtx.fillRect(px, py, lineW, dashLen);

      rCtx.fillStyle = 'rgb(92, 92, 92)';
      rCtx.fillRect(px, py, lineW, dashLen);
    }
  }

  // Clone base canvas BEFORE drawing center divider so two-way gets crisp twin solid amber-yellow lines
  const twoWayCanvas = document.createElement('canvas');
  twoWayCanvas.width = size;
  twoWayCanvas.height = size;
  const twCtx = twoWayCanvas.getContext('2d')!;
  twCtx.drawImage(albedoCanvas, 0, 0);

  const twoWaySurface = roughCanvas.cloneNode(false) as HTMLCanvasElement;
  const twinRough = twoWaySurface.getContext('2d')!;
  twinRough.drawImage(roughCanvas, 0, 0);
  twinRough.fillStyle = '#5c5c5c';

  // One-way center white dashed line at u = 0.50
  const centerPx = Math.round(0.5 * size - lineW / 2);
  for (let d = 0; d < dashCount; d++) {
    const py = Math.round(d * dashStep + dashStep * 0.14);
    aCtx.fillStyle = 'rgba(244, 248, 255, 0.94)';
    aCtx.fillRect(centerPx, py, lineW, dashLen);

    rCtx.fillStyle = 'rgb(92, 92, 92)';
    rCtx.fillRect(centerPx, py, lineW, dashLen);
  }

  // Two-way double solid amber-yellow center divider at u = 0.491 and u = 0.509
  const yellowW = Math.max(4, Math.round(size * 0.0082));
  twCtx.fillStyle = 'rgba(245, 178, 36, 0.95)';
  for (const center of [0.491, 0.509]) {
    const left = Math.round(size * center - yellowW / 2);
    twCtx.fillRect(left, 0, yellowW, size);
    twinRough.fillRect(left, 0, yellowW, size);
  }

  // Subtle asphalt grit chipping over paint lines for photorealistic wear
  aCtx.fillStyle = 'rgba(16, 19, 25, 0.28)';
  twCtx.fillStyle = 'rgba(16, 19, 25, 0.28)';
  for (let i = 0; i < 320; i++) {
    const sx = hash2(i, 19.3) * size;
    const sy = hash2(i, 41.7) * size;
    const sw = 2 + hash2(i, 5.1) * 3;
    const sh = 3 + hash2(i, 9.7) * 5;
    aCtx.fillRect(sx, sy, sw, sh);
    twCtx.fillRect(sx, sy, sw, sh);
  }

  const normalCanvas = heightToNormalCanvas(heightField, size, size, 1.55);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 18);
  map.anisotropy = maxAniso;

  const twoWayMap = new THREE.CanvasTexture(twoWayCanvas);
  twoWayMap.colorSpace = THREE.SRGBColorSpace;
  twoWayMap.wrapS = THREE.RepeatWrapping;
  twoWayMap.wrapT = THREE.RepeatWrapping;
  twoWayMap.repeat.set(1, 18);
  twoWayMap.anisotropy = maxAniso;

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

  const twoWayRoughness = new THREE.CanvasTexture(twoWaySurface);
  twoWayRoughness.wrapS = twoWayRoughness.wrapT = THREE.RepeatWrapping;
  twoWayRoughness.repeat.copy(roughnessMap.repeat);
  twoWayRoughness.anisotropy = maxAniso;

  return { map, twoWayMap, roughnessMap, twoWayRoughness, normalMap };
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
      const runoff = Math.max(0, periodicNoise(u, v, 96, 3) - 0.55) * v;
      const pore = Math.max(0, (0.04 - hash2(x, y)) * 25);
      const grit = hash2(x, y);
      const seam = Math.abs(((u * 2) % 1) - 0.5) > 0.484 ? 1 : 0;

      const val = Math.max(
        20,
        Math.min(126, (86 + n * 26 - streak * 18 + grit * 10) * (1 - wetBase) - seam * 30 - runoff * 65 - pore * 33),
      );
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(val * 0.94);
      aImg.data[idx + 1] = Math.round(val * 0.97);
      aImg.data[idx + 2] = Math.round(val * 1.03);
      aImg.data[idx + 3] = 255;

      const rough = Math.round(Math.max(40, Math.min(245, (0.86 - wetBase * 0.54 - streak * 0.12 - runoff * 0.6) * 255)));
      rImg.data[idx] = rough;
      rImg.data[idx + 1] = rough;
      rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;

      heightField[y * size + x] = n * 0.65 + grit * 0.35 - seam * 1.1 - pore * 0.4;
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

export interface GantrySignInfo {
  currentShield: string;
  currentTitle: string;
  currentSubtitle: string;
  nextShield: string;
  nextTitle: string;
  nextSubtitle: string;
  accentHex?: string;
}

const DEFAULT_GANTRY_SIGN: GantrySignInfo = {
  currentShield: 'W1',
  currentTitle: 'NEO-TOKYO EXPRESSWAY',
  currentSubtitle: 'CENTRAL RING  ·  NORTH',
  nextShield: 'B1',
  nextTitle: 'BAYSIDE SUSPENSION',
  nextSubtitle: 'NEXT  1.5 KM',
};

function fitSignText(text: string, maxChars: number): string {
  const clean = text.trim().toUpperCase();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

/**
 * Repaints the overhead highway gantry sign canvas in-place to display the active
 * procedural route's current district, route shield, and next upcoming location.
 */
export function paintGantrySignCanvas(
  canvas: HTMLCanvasElement,
  info: GantrySignInfo,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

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

  // Retro-reflective white outer border
  ctx.strokeStyle = '#e8f3ee';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 996, 228);

  // Center lane divider rule
  ctx.fillStyle = 'rgba(232, 241, 238, 0.65)';
  ctx.fillRect(510, 26, 4, 204);

  // Route shield badge (LEFT — current location)
  ctx.fillStyle = '#0f3c7a';
  ctx.fillRect(40, 40, 72, 54);
  ctx.strokeStyle = '#eff8f4';
  ctx.lineWidth = 3;
  ctx.strokeRect(40, 40, 72, 54);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 24px "Oxanium", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(fitSignText(info.currentShield, 3), 76, 76);

  ctx.fillStyle = '#f2faf6';
  ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(fitSignText(info.currentTitle, 19), 308, 82);

  ctx.fillStyle = '#f8c957';
  ctx.font = '700 23px "JetBrains Mono", monospace';
  ctx.fillText(fitSignText(info.currentSubtitle, 24), 266, 132);

  // Route shield badge (RIGHT — upcoming location)
  ctx.fillStyle = info.accentHex || '#b91c1c';
  ctx.fillRect(536, 40, 72, 54);
  ctx.strokeStyle = '#eff8f4';
  ctx.lineWidth = 3;
  ctx.strokeRect(536, 40, 72, 54);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 24px "Oxanium", sans-serif';
  ctx.fillText(fitSignText(info.nextShield, 3), 572, 76);

  ctx.fillStyle = '#f2faf6';
  ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(fitSignText(info.nextTitle, 19), 800, 82);

  ctx.fillStyle = '#cce7dc';
  ctx.font = '600 23px "JetBrains Mono", monospace';
  ctx.fillText(fitSignText(info.nextSubtitle, 24), 762, 132);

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
}

function generateGantrySignTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  paintGantrySignCanvas(canvas, DEFAULT_GANTRY_SIGN);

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

/**
 * Generates wet urban city street-grid ground textures (albedo + roughness) surrounding the elevated expressway:
 * parallel wet avenues, concrete sidewalks, illuminated crosswalks, building courtyards & puddle sheen.
 */
function generateCityGroundTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const aCanvas = document.createElement('canvas');
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  // Base dark wet city block concrete
  aCtx.fillStyle = '#090d16';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(165, 165, 165)';
  rCtx.fillRect(0, 0, size, size);

  // Sidewalk tile grid & urban plaza blocks
  for (let gx = 0; gx < size; gx += 128) {
    for (let gy = 0; gy < size; gy += 128) {
      aCtx.fillStyle = '#0e131e';
      aCtx.fillRect(gx + 14, gy + 14, 100, 100);
      aCtx.strokeStyle = 'rgba(42, 54, 76, 0.45)';
      aCtx.lineWidth = 2;
      aCtx.strokeRect(gx + 14, gy + 14, 100, 100);
    }
  }

  // Wet asphalt parallel service streets & cross-streets
  aCtx.fillStyle = '#060910';
  rCtx.fillStyle = 'rgb(54, 54, 54)';
  for (let p = 0; p < size; p += 128) {
    aCtx.fillRect(p - 12, 0, 24, size);
    aCtx.fillRect(0, p - 12, size, 24);
    rCtx.fillRect(p - 12, 0, 24, size);
    rCtx.fillRect(0, p - 12, size, 24);
  }

  // Subtle dashed lane lines & glowing zebra crosswalks at intersections
  aCtx.fillStyle = 'rgba(180, 194, 214, 0.34)';
  for (let p = 0; p < size; p += 128) {
    for (let d = 24; d < size; d += 128) {
      for (let s = 0; s < 4; s++) {
        aCtx.fillRect(p - 8 + s * 4.5, d - 8, 2.5, 10);
        aCtx.fillRect(d - 8, p - 8 + s * 4.5, 10, 2.5);
      }
    }
    // Warm amber street-corner lamp spill on wet pavement
    for (let q = 0; q < size; q += 128) {
      const grad = aCtx.createRadialGradient(p, q, 2, p, q, 26);
      grad.addColorStop(0, 'rgba(255, 178, 88, 0.24)');
      grad.addColorStop(0.5, 'rgba(130, 175, 235, 0.08)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      aCtx.fillStyle = grad;
      aCtx.fillRect(p - 26, q - 26, 52, 52);
    }
  }

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(20, 18);
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(20, 18);
  roughnessMap.anisotropy = maxAniso;

  return { map, roughnessMap };
}

/**
 * Generates realistic mid-rise urban facade textures (albedo + normal):
 * - Warm glowing ground-floor retail storefronts, glass awnings & convenience store windows
 * - Concrete & ceramic-tile residential/commercial upper floors with balconies & AC units
 */
function generateMidriseFacadeTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const heightField = new Float32Array(w * h);

  // Weathered architectural concrete / dark ceramic tile wall
  ctx.fillStyle = '#181e2a';
  ctx.fillRect(0, 0, w, h);

  // Subtle tile courses & concrete expansion seams
  for (let y = 0; y < h; y++) {
    const seamY = y % 64 < 3 ? -0.7 : 0;
    for (let x = 0; x < w; x++) {
      const seamX = x % 64 < 2 ? -0.45 : 0;
      const grit = (hash2(x * 0.7, y * 0.7) - 0.5) * 0.18;
      heightField[y * w + x] = 0.5 + seamY + seamX + grit;
    }
  }

  // Horizontal concrete balcony slabs & rain-streaked spandrels (upper 78%)
  const floors = 6;
  const floorH = Math.floor((h * 0.78) / floors);
  for (let f = 0; f < floors; f++) {
    const fy = f * floorH;
    // Weathered dark concrete balcony slab & shadow line
    ctx.fillStyle = '#202836';
    ctx.fillRect(0, fy + floorH - 10, w, 10);
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, fy + floorH - 14, w, 4);

    // Windows & recessed dark balconies along each floor (natural ~36% clustered occupancy)
    const cols = 8;
    const colW = w / cols;
    const floorBias = hash2(f * 3.7, 11.4);
    let suiteLit = false;
    let suiteTemp = 0.5;
    for (let c = 0; c < cols; c++) {
      if (c % 2 === 0 || hash2(c * 3.1, f * 7.3) > 0.65) {
        suiteLit = hash2(c * 4.3, f * 9.7) > (floorBias > 0.62 ? 0.48 : 0.70);
        suiteTemp = hash2(c * 2.1, f * 5.9);
      }
      const wx = Math.round(c * colW + 8);
      const wy = Math.round(fy + 10);
      const ww = Math.round(colW - 16);
      const wh = Math.round(floorH - 25);

      if (suiteLit) {
        const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
        const dim = 0.52 + hash2(c * 6.7, f * 4.1) * 0.42;
        if (suiteTemp > 0.56) {
          g.addColorStop(0, `rgba(255, 206, 138, ${dim.toFixed(2)})`);
          g.addColorStop(1, `rgba(148, 96, 48, ${(dim * 0.68).toFixed(2)})`);
        } else if (suiteTemp > 0.24) {
          g.addColorStop(0, `rgba(182, 214, 248, ${(dim * 0.88).toFixed(2)})`);
          g.addColorStop(1, `rgba(74, 106, 148, ${(dim * 0.55).toFixed(2)})`);
        } else {
          g.addColorStop(0, `rgba(248, 162, 92, ${(dim * 0.82).toFixed(2)})`);
          g.addColorStop(1, `rgba(116, 62, 34, ${(dim * 0.52).toFixed(2)})`);
        }
        ctx.fillStyle = g;
      } else {
        // Dark reflective nocturnal glass pane with faint sky tint
        ctx.fillStyle = '#080d17';
      }
      ctx.fillRect(wx, wy, ww, wh);

      // Partial window curtain / Venetian blind depth on ~45% of lit windows
      if (suiteLit && hash2(c * 8.1, f * 6.3) > 0.55) {
        ctx.fillStyle = 'rgba(6, 10, 18, 0.46)';
        ctx.fillRect(wx, wy, ww, Math.round(wh * 0.42));
      }

      // Window frame, mullion & exterior AC condenser unit on dark corner
      ctx.strokeStyle = '#0e131e';
      ctx.lineWidth = 2;
      ctx.strokeRect(wx, wy, ww, wh);
      ctx.fillStyle = '#0e131e';
      ctx.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
      if (hash2(c * 5.9, f * 2.3) > 0.58) {
        ctx.fillStyle = '#1b2330';
        ctx.fillRect(wx + 2, wy + wh - 9, 12, 8);
      }

      // Recess height field inside window bays
      for (let py = wy; py < wy + wh && py < h; py++) {
        for (let px = wx; px < wx + ww && px < w; px++) {
          heightField[py * w + px] = -0.35;
        }
      }
    }
  }

  // Subtle vertical rain grime & runoff streaks down the weathered concrete wall
  for (let s = 0; s < 38; s++) {
    const sx = hash2(s, 14.2) * w;
    const sw = 2 + hash2(s, 29.1) * 6;
    ctx.fillStyle = 'rgba(4, 7, 13, 0.24)';
    ctx.fillRect(sx, 0, sw, h * 0.78);
  }

  // Ground-floor illuminated urban retail storefronts (bottom 22% of facade)
  const storeY = Math.floor(h * 0.78);
  const storeH = h - storeY;
  ctx.fillStyle = '#101520';
  ctx.fillRect(0, storeY, w, storeH);

  // Awning band
  ctx.fillStyle = '#1f293b';
  ctx.fillRect(0, storeY, w, 14);
  ctx.fillStyle = '#d97706';
  ctx.fillRect(16, storeY + 3, 216, 7);
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(268, storeY + 3, 228, 7);

  // Bright warm storefront glass bays
  const bays = [
    { x: 18, bw: 102, warm: true },
    { x: 132, bw: 98, warm: true },
    { x: 268, bw: 108, warm: false },
    { x: 388, bw: 104, warm: true },
  ];
  for (const b of bays) {
    const sg = ctx.createLinearGradient(b.x, storeY + 18, b.x, h - 8);
    if (b.warm) {
      sg.addColorStop(0, 'rgba(255, 224, 166, 0.96)');
      sg.addColorStop(0.7, 'rgba(235, 168, 92, 0.82)');
      sg.addColorStop(1, 'rgba(95, 62, 34, 0.72)');
    } else {
      sg.addColorStop(0, 'rgba(210, 240, 255, 0.92)');
      sg.addColorStop(0.7, 'rgba(128, 192, 232, 0.76)');
      sg.addColorStop(1, 'rgba(42, 76, 108, 0.68)');
    }
    ctx.fillStyle = sg;
    ctx.fillRect(b.x, storeY + 18, b.bw, storeH - 26);
    ctx.strokeStyle = '#0a0e16';
    ctx.lineWidth = 3;
    ctx.strokeRect(b.x, storeY + 18, b.bw, storeH - 26);
  }

  const normalCanvas = heightToNormalCanvas(heightField, w, h, 1.5);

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

/**
 * Generates modern reflective steel-and-glass curtain-wall skyscraper textures (albedo + normal)
 * with architectural spandrel bands, glowing office suites, and subtle diagonal sky reflection gradients.
 */
function generateGlassTowerTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const heightField = new Float32Array(w * h);

  // Dark blue-slate structural glass curtain wall base
  const baseGrad = ctx.createLinearGradient(0, 0, w, h);
  baseGrad.addColorStop(0, '#0a1426');
  baseGrad.addColorStop(0.5, '#0e1d36');
  baseGrad.addColorStop(1, '#070e1c');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  const cols = 16;
  const rows = 48;
  const cw = w / cols;
  const rh = h / rows;

  for (let r = 0; r < rows; r++) {
    const isMech = r % 16 === 0;
    const floorLitBias = hash2(r * 1.9, 8.3);
    for (let c = 0; c < cols; c++) {
      const x0 = Math.round(c * cw + 3);
      const y0 = Math.round(r * rh + 4);
      const ww = Math.round(cw - 6);
      const wh = Math.round(rh - 7);

      if (!isMech && hash2(c * 3.1, r * 5.7) > (floorLitBias > 0.55 ? 0.42 : 0.68)) {
        const temp = hash2(c * 1.7, r * 4.1);
        const alpha = 0.28 + hash2(c * 7.3, r * 2.9) * 0.62;
        ctx.fillStyle =
          temp > 0.52
            ? `rgba(212, 234, 255, ${alpha.toFixed(2)})`
            : `rgba(255, 214, 156, ${alpha.toFixed(2)})`;
        ctx.fillRect(x0, y0, ww, wh);
      } else {
        // Subtle reflective dark glass pane
        ctx.fillStyle = isMech ? '#060a12' : 'rgba(26, 48, 82, 0.36)';
        ctx.fillRect(x0, y0, ww, wh);
      }
    }
    // Crisp structural floor spandrel beam
    ctx.fillStyle = '#070c16';
    ctx.fillRect(0, Math.round(r * rh), w, 4);
  }

  // Vertical stainless aluminum curtain-wall mullions
  ctx.fillStyle = 'rgba(46, 68, 102, 0.55)';
  for (let c = 0; c <= cols; c++) {
    ctx.fillRect(Math.round(c * cw) - 1, 0, 2, h);
  }

  for (let y = 0; y < h; y++) {
    const onSpandrel = y % Math.round(rh) < 4 ? 0.65 : 0;
    for (let x = 0; x < w; x++) {
      const onMullion = x % Math.round(cw) < 2 ? 0.55 : 0;
      heightField[y * w + x] = Math.max(onSpandrel, onMullion);
    }
  }

  const normalCanvas = heightToNormalCanvas(heightField, w, h, 1.35);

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

/**
 * Generates a realistic high-contrast metropolitan commercial LED billboard texture
 * (tactile typography, clean automotive & architectural brands, zero garish solid-color blocks).
 */
function generateBillboardAtlasTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const drawPanel = (
    px: number,
    py: number,
    pw: number,
    ph: number,
    bgA: string,
    bgB: string,
    accent: string,
    title: string,
    sub: string,
    code: string,
  ) => {
    const g = ctx.createLinearGradient(px, py, px + pw, py + ph);
    g.addColorStop(0, bgA);
    g.addColorStop(1, bgB);
    ctx.fillStyle = g;
    ctx.fillRect(px, py, pw, ph);

    // Subtle LED scanline grid
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = py; y < py + ph; y += 4) {
      ctx.fillRect(px, y, pw, 1);
    }

    // Accent diagonal graphic stripe
    ctx.fillStyle = accent;
    ctx.fillRect(px + 14, py + 16, 8, ph - 32);
    ctx.fillRect(px + 14, py + ph - 22, pw - 28, 4);

    // Crisp brand typography
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 30px "Oxanium", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(title, px + 32, py + ph * 0.44);

    ctx.fillStyle = accent;
    ctx.font = '700 16px "JetBrains Mono", monospace';
    ctx.fillText(sub, px + 32, py + ph * 0.68);

    ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.fillText(code, px + 32, py + ph * 0.84);
  };

  drawPanel(0, 0, 256, 256, '#091529', '#10284a', '#38bdf8', 'KAZE GT', 'TOKYO ENGINEERING', 'W1 // BAYSIDE');
  drawPanel(256, 0, 256, 256, '#1f0b14', '#381224', '#fb7185', 'AERO // 09', 'CARBON PERFORMANCE', 'SHUTO CIRCUIT');
  drawPanel(0, 256, 256, 256, '#161108', '#2e200d', '#f59e0b', 'HORIZON', 'GRAND BAY HOTEL', 'EXIT 4B · 1.2KM');
  drawPanel(256, 256, 256, 256, '#071d18', '#0e362c', '#34d399', 'NEXUS', 'OPTICAL PRECISION', 'GINZA DISTRICT');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Generates a realistic retro-reflective roadside highway sign (120 KM/H speed limit + hazard chevron band).
 */
function generateRoadsideSignTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Reflective weathered brushed aluminum sign face (realistic nocturnal luminance)
  ctx.fillStyle = '#bcc8d6';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, size - 16, size - 16);

  // Red circular speed limit ring
  ctx.strokeStyle = '#b91c1c';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(size / 2, 108, 72, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 58px "Oxanium", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('120', size / 2, 128);

  // Bottom yellow/black reflective highway caution stripe
  ctx.fillStyle = '#d97706';
  ctx.fillRect(14, 198, size - 28, 42);
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 22px "JetBrains Mono", monospace';
  ctx.fillText('EXPRESSWAY', size / 2, 226);

  // Subtle rain weathering streaks across sign face
  ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
  for (let i = 0; i < 18; i++) {
    ctx.fillRect(hash2(i, 4.1) * size, 0, 2 + hash2(i, 9.2) * 3, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Generates an organic high-detail alpha-cutout wet nocturnal tree foliage bough texture:
 * branching dark twigs layered with hundreds of individual overlapping pointed leaves
 * and rain-damp highlights so roadside trees look like real botanical silhouettes instead of polygons.
 */
function generateTreeFoliageTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.52;

  // 1. Woody branching twigs fanning outward from cluster hub
  ctx.strokeStyle = '#1b140f';
  ctx.lineCap = 'round';
  for (let b = 0; b < 9; b++) {
    const ang = (b / 9) * Math.PI * 2 + (hash2(b, 1.3) - 0.5) * 0.45;
    const len = 125 + hash2(b, 5.7) * 75;
    ctx.lineWidth = 4.5 + hash2(b, 8.1) * 3.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    const mx = cx + Math.cos(ang + 0.18) * len * 0.55;
    const my = cy + Math.sin(ang + 0.18) * len * 0.55;
    const ex = cx + Math.cos(ang) * len;
    const ey = cy + Math.sin(ang) * len;
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();

    // Secondary sub-twigs
    ctx.lineWidth = 2.4;
    for (const s of [-1, 1]) {
      const sAng = ang + s * (0.45 + hash2(b + s, 3.3) * 0.35);
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(sAng) * len * 0.42, my + Math.sin(sAng) * len * 0.42);
      ctx.stroke();
    }
  }

  // 2. Hundreds of individual layered botanical leaves (dark inner depth -> mid foliage -> wet outer rim)
  const leafCount = 260;
  for (let i = 0; i < leafCount; i++) {
    const layer = i / leafCount;
    const rDist = Math.pow(hash2(i, 2.7), 0.62) * (size * 0.41);
    const angle = hash2(i, 9.1) * Math.PI * 2;
    const lx = cx + Math.cos(angle) * rDist;
    const ly = cy + Math.sin(angle) * rDist * 0.94;
    const leafLen = (16 + hash2(i, 4.3) * 22) * (1.15 - rDist / (size * 0.72));
    const leafWid = leafLen * (0.42 + hash2(i, 6.9) * 0.24);
    const leafRot = angle + (hash2(i, 11.7) - 0.5) * 1.4;

    const shade = hash2(i, 15.3);
    // Deep realistic nocturnal forest & wet olive tones
    const r = Math.round(12 + layer * 16 + shade * 12);
    const g = Math.round(24 + layer * 30 + shade * 20);
    const b = Math.round(16 + layer * 18 + shade * 12);

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(leafRot);

    // Pointed botanical leaf silhouette via twin quadratic curves
    ctx.beginPath();
    ctx.moveTo(-leafLen * 0.55, 0);
    ctx.quadraticCurveTo(0, -leafWid, leafLen * 0.6, 0);
    ctx.quadraticCurveTo(0, leafWid, -leafLen * 0.55, 0);
    ctx.closePath();
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fill();

    // Subtle rain-damp midrib vein highlight on upper leaves
    if (layer > 0.58) {
      ctx.strokeStyle = `rgba(${r + 28}, ${g + 42}, ${b + 30}, 0.45)`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-leafLen * 0.4, 0);
      ctx.lineTo(leafLen * 0.42, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Generates weathered rain-soaked industrial cargo-port concrete apron textures:
 * crane steel rail tracks, amber safety staging bays, drainage grates & sodium lamp pools.
 */
function generateIndustrialGroundTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const aCanvas = document.createElement('canvas');
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  // Gritty dark industrial concrete slabs
  aCtx.fillStyle = '#0e1116';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(178, 178, 178)';
  rCtx.fillRect(0, 0, size, size);

  // Large concrete expansion slab joints + subtle tonal weathering
  for (let gx = 0; gx < size; gx += 64) {
    for (let gy = 0; gy < size; gy += 64) {
      const tone = 13 + Math.round(hash2(gx * 0.13, gy * 0.27) * 9);
      aCtx.fillStyle = `rgb(${tone + 2}, ${tone + 3}, ${tone + 5})`;
      aCtx.fillRect(gx + 1, gy + 1, 62, 62);
      const rough = 120 + Math.round(hash2(gx * 0.41, gy * 0.19) * 85);
      rCtx.fillStyle = `rgb(${rough}, ${rough}, ${rough})`;
      rCtx.fillRect(gx + 1, gy + 1, 62, 62);
    }
  }

  // Wet standing rain puddles across cargo apron
  for (let p = 0; p < 16; p++) {
    const px = hash2(p * 3.1, 7.2) * size;
    const py = hash2(p * 5.7, 2.9) * size;
    const rad = 26 + hash2(p * 1.9, 11.4) * 44;
    const rg = rCtx.createRadialGradient(px, py, 2, px, py, rad);
    rg.addColorStop(0, 'rgb(28, 28, 28)');
    rg.addColorStop(0.6, 'rgb(64, 64, 64)');
    rg.addColorStop(1, 'rgba(178, 178, 178, 0)');
    rCtx.fillStyle = rg;
    rCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);

    const ag = aCtx.createRadialGradient(px, py, 2, px, py, rad);
    ag.addColorStop(0, 'rgba(4, 6, 10, 0.58)');
    ag.addColorStop(1, 'rgba(4, 6, 10, 0)');
    aCtx.fillStyle = ag;
    aCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }

  // Parallel steel gantry crane rail tracks & drainage channels
  for (const rx of [96, 128, 384, 416]) {
    aCtx.fillStyle = '#07090d';
    aCtx.fillRect(rx - 4, 0, 8, size);
    aCtx.fillStyle = 'rgba(130, 146, 168, 0.42)';
    aCtx.fillRect(rx - 1, 0, 2, size);
    rCtx.fillStyle = 'rgb(68, 68, 68)';
    rCtx.fillRect(rx - 3, 0, 6, size);
  }

  // Yellow industrial container bay staging lines & hazard cross-hatching
  aCtx.strokeStyle = 'rgba(218, 152, 34, 0.46)';
  aCtx.lineWidth = 3;
  for (let y = 18; y < size; y += 128) {
    aCtx.strokeRect(156, y, 200, 92);
    aCtx.strokeRect(16, y, 64, 92);
    aCtx.strokeRect(432, y, 64, 92);
  }

  // Warm sodium port floodlight spills on wet dock concrete
  for (let q = 64; q < size; q += 256) {
    for (const lx of [128, 384]) {
      const grad = aCtx.createRadialGradient(lx, q, 4, lx, q, 62);
      grad.addColorStop(0, 'rgba(255, 166, 62, 0.30)');
      grad.addColorStop(0.55, 'rgba(220, 118, 36, 0.09)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      aCtx.fillStyle = grad;
      aCtx.fillRect(lx - 62, q - 62, 124, 124);
    }
  }

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(18, 16);
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(18, 16);
  roughnessMap.anisotropy = maxAniso;

  return { map, roughnessMap };
}

/**
 * Generates a high-altitude aerial megacity grid texture for the `skyline` orbital viaduct abyss:
 * dense luminous arterial avenues, glowing red/white traffic threads, and district plazas far below.
 */
function generateAbyssCityTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#03060f';
  ctx.fillRect(0, 0, size, size);

  // Dense aerial urban blocks with subtle rooftop HVAC & skylight dots
  const block = 32;
  for (let gx = 0; gx < size; gx += block) {
    for (let gy = 0; gy < size; gy += block) {
      const h = hash2(gx * 0.21, gy * 0.37);
      const bVal = 7 + Math.round(h * 11);
      ctx.fillStyle = `rgb(${bVal}, ${bVal + 4}, ${bVal + 13})`;
      ctx.fillRect(gx + 3, gy + 3, block - 6, block - 6);
      if (h > 0.68) {
        ctx.fillStyle = h > 0.85 ? 'rgba(56, 189, 248, 0.34)' : 'rgba(255, 198, 118, 0.26)';
        ctx.fillRect(gx + 7, gy + 7, 5, 5);
      }
    }
  }

  // Luminous primary & secondary arterial highways criss-crossing the metropolis far below
  for (let p = 0; p < size; p += 64) {
    const isMajor = p % 128 === 0;
    ctx.fillStyle = isMajor ? 'rgba(36, 68, 128, 0.44)' : 'rgba(24, 42, 82, 0.32)';
    ctx.fillRect(p - (isMajor ? 5 : 3), 0, isMajor ? 10 : 6, size);
    ctx.fillRect(0, p - (isMajor ? 5 : 3), size, isMajor ? 10 : 6);

    // Microscopic glowing headlight (warm white) & taillight (crimson) traffic streaks
    for (let k = 0; k < size; k += 18) {
      const jitter = hash2(p * 0.7, k * 1.3);
      if (jitter > 0.38) {
        ctx.fillStyle = jitter > 0.68 ? 'rgba(255, 226, 174, 0.72)' : 'rgba(248, 113, 113, 0.68)';
        ctx.fillRect(p - 2 + (jitter > 0.68 ? 3 : -1), k, 2, 7);
        ctx.fillRect(k, p - 2 + (jitter > 0.68 ? 3 : -1), 7, 2);
      }
    }
  }

  // Glowing major interchange nodes & cyan/amber neon plazas
  for (let x = 0; x < size; x += 128) {
    for (let y = 0; y < size; y += 128) {
      const cyan = hash2(x * 0.11, y * 0.17) > 0.45;
      const g = ctx.createRadialGradient(x, y, 2, x, y, 28);
      g.addColorStop(0, cyan ? 'rgba(72, 208, 255, 0.68)' : 'rgba(255, 192, 102, 0.64)');
      g.addColorStop(0.5, cyan ? 'rgba(30, 110, 200, 0.20)' : 'rgba(180, 96, 36, 0.18)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 28, y - 28, 56, 56);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Generates authentic Tokyo Wangan / C1 expressway tunnel wall finish:
 * glossy ceramic lower wainscoting tiles + subtle reflective safety stripe + dark acoustic upper concrete.
 */
function generateTunnelTileTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 256;
  const aCanvas = document.createElement('canvas');
  aCanvas.width = w;
  aCanvas.height = h;
  const aCtx = aCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d')!;

  // Upper soot-darkened structural tunnel concrete (top 48%)
  aCtx.fillStyle = '#1b202b';
  aCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = 'rgb(214, 214, 214)';
  rCtx.fillRect(0, 0, w, h);

  // Subtle concrete panel joints in upper half
  aCtx.fillStyle = 'rgba(8, 10, 15, 0.55)';
  for (let x = 0; x < w; x += 64) {
    aCtx.fillRect(x, 0, 2, Math.floor(h * 0.48));
  }

  // Lower glazed ceramic tunnel wainscoting tiles (bottom 52%) — bright clean cool-grey ceramic
  const tileTop = Math.floor(h * 0.48);
  aCtx.fillStyle = '#7c8b9c';
  aCtx.fillRect(0, tileTop, w, h - tileTop);
  rCtx.fillStyle = '#bcbcbc';
  rCtx.fillRect(0, tileTop, w, h - tileTop);

  // Subtle per-tile ceramic glaze variation so tiled walls read with architectural depth
  for (let y = tileTop; y < h; y += 16) {
    for (let x = 0; x < w; x += 32) {
      const shade = (hash2(x * 0.13, y * 0.19) - 0.5) * 18;
      const r = Math.round(122 + shade);
      const g = Math.round(136 + shade);
      const b = Math.round(152 + shade);
      aCtx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      aCtx.fillRect(x + 1, y + 1, 30, 14);
      aCtx.fillStyle = 'rgba(230, 245, 255, 0.32)';
      aCtx.fillRect(x + 1, y + 1, 30, 1);
      aCtx.fillStyle = 'rgba(10, 23, 38, 0.28)';
      aCtx.fillRect(x + 1, y + 14, 30, 1);
      const glaze = Math.round(82 - shade * 2);
      rCtx.fillStyle = `rgb(${glaze}, ${glaze}, ${glaze})`;
      rCtx.fillRect(x + 1, y + 1, 30, 14);
    }
  }

  // Crisp ceramic tile mortar grid
  aCtx.strokeStyle = 'rgba(24, 30, 40, 0.58)';
  aCtx.lineWidth = 1.5;
  for (let y = tileTop; y < h; y += 16) {
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(w, y);
    aCtx.stroke();
  }
  for (let x = 0; x < w; x += 32) {
    aCtx.beginPath();
    aCtx.moveTo(x, tileTop);
    aCtx.lineTo(x, h);
    aCtx.stroke();
  }

  // Subtle lower road-splash darkening gradient near walkway curb
  const grimeGrad = aCtx.createLinearGradient(0, tileTop, 0, h);
  grimeGrad.addColorStop(0, 'rgba(12, 16, 24, 0.08)');
  grimeGrad.addColorStop(0.72, 'rgba(12, 16, 24, 0.24)');
  grimeGrad.addColorStop(1, 'rgba(8, 10, 16, 0.56)');
  aCtx.fillStyle = grimeGrad;
  aCtx.fillRect(0, tileTop, w, h - tileTop);

  // Horizontal retro-reflective amber/white safety guide band at eye height
  aCtx.fillStyle = 'rgba(248, 186, 62, 0.92)';
  aCtx.fillRect(0, tileTop + 6, w, 7);
  rCtx.fillStyle = 'rgb(48, 48, 48)';
  rCtx.fillRect(0, tileTop + 6, w, 7);

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(32, 1);
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(32, 1);
  roughnessMap.anisotropy = maxAniso;

  return { map, roughnessMap };
}

/**
 * Generates an authentic backlit emerald-green Japanese/European expressway tunnel
 * emergency refuge EXIT sign with running-person pictogram and directional chevron.
 */
function generateTunnelExitSignTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 256;
  const h = 112;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Dark anodized aluminum frame housing
  ctx.fillStyle = '#0c1218';
  ctx.fillRect(0, 0, w, h);

  // Backlit emerald-green acrylic safety panel
  const grad = ctx.createLinearGradient(0, 10, 0, h - 10);
  grad.addColorStop(0, '#0ea66e');
  grad.addColorStop(0.5, '#059669');
  grad.addColorStop(1, '#047857');
  ctx.fillStyle = grad;
  ctx.fillRect(10, 10, w - 20, h - 20);

  // Crisp inner white safety border
  ctx.strokeStyle = '#ecfdf5';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, w - 32, h - 32);

  // White doorway & running-man emergency pictogram on left
  ctx.fillStyle = '#f0fdf4';
  ctx.fillRect(28, 26, 36, 60);
  ctx.fillStyle = '#059669';
  ctx.beginPath();
  ctx.arc(48, 39, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#059669';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(46, 46);
  ctx.lineTo(44, 64);
  ctx.moveTo(35, 55);
  ctx.lineTo(46, 51);
  ctx.lineTo(57, 56);
  ctx.moveTo(44, 64);
  ctx.lineTo(35, 78);
  ctx.moveTo(44, 64);
  ctx.lineTo(56, 76);
  ctx.stroke();

  // Bold EXIT typography + right directional chevron arrow
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 40px "Oxanium", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('EXIT', 76, 58);

  // Directional arrow
  ctx.beginPath();
  ctx.moveTo(192, 46);
  ctx.lineTo(212, 46);
  ctx.lineTo(212, 34);
  ctx.lineTo(232, 56);
  ctx.lineTo(212, 78);
  ctx.lineTo(212, 66);
  ctx.lineTo(192, 66);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Generates crisp diagonal yellow-and-black retro-reflective highway hazard chevron stripes
 * for tunnel portal jambs and bridge abutments.
 */
function generatePortalChevronTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#12151c';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#f5b324';
  const stripeW = 36;
  for (let i = -size; i < size * 2; i += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + stripeW, 0);
    ctx.lineTo(i + stripeW - size, size);
    ctx.lineTo(i - size, size);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle retro-reflective border frame
  ctx.strokeStyle = 'rgba(255, 232, 165, 0.72)';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, size - 8, size - 8);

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
  const cityGround = generateCityGroundTextures(maxAniso);
  const industrialGround = generateIndustrialGroundTextures(maxAniso);
  const abyssCityMap = generateAbyssCityTexture(maxAniso);
  const tunnelTile = generateTunnelTileTextures(maxAniso);
  const tunnelExitSignMap = generateTunnelExitSignTexture(maxAniso);
  const portalChevronMap = generatePortalChevronTexture(maxAniso);
  const midrise = generateMidriseFacadeTextures(maxAniso);
  const glassTower = generateGlassTowerTextures(maxAniso);
  const billboardAtlasMap = generateBillboardAtlasTexture(maxAniso);
  const roadsideSignMap = generateRoadsideSignTexture(maxAniso);
  const treeFoliageMap = generateTreeFoliageTexture(maxAniso);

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
    cityGroundMap: cityGround.map,
    cityGroundRoughness: cityGround.roughnessMap,
    industrialGroundMap: industrialGround.map,
    industrialGroundRoughness: industrialGround.roughnessMap,
    abyssCityMap,
    tunnelTileMap: tunnelTile.map,
    tunnelTileRoughness: tunnelTile.roughnessMap,
    tunnelExitSignMap,
    portalChevronMap,
    midriseFacadeMap: midrise.map,
    midriseFacadeNormal: midrise.normalMap,
    glassTowerMap: glassTower.map,
    glassTowerNormal: glassTower.normalMap,
    billboardAtlasMap,
    roadsideSignMap,
    treeFoliageMap,
    dispose: () => {
      road.map.dispose();
      road.twoWayMap.dispose();
      road.twoWayRoughness.dispose();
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
      cityGround.map.dispose();
      cityGround.roughnessMap.dispose();
      industrialGround.map.dispose();
      industrialGround.roughnessMap.dispose();
      abyssCityMap.dispose();
      tunnelTile.map.dispose();
      tunnelTile.roughnessMap.dispose();
      tunnelExitSignMap.dispose();
      portalChevronMap.dispose();
      midrise.map.dispose();
      midrise.normalMap.dispose();
      glassTower.map.dispose();
      glassTower.normalMap.dispose();
      billboardAtlasMap.dispose();
      roadsideSignMap.dispose();
      treeFoliageMap.dispose();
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
