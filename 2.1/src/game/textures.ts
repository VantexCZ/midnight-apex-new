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
  carbonMap: THREE.CanvasTexture;
  carbonRoughness: THREE.CanvasTexture;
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
 * Generates high-resolution (1024x1024) rain-drenched asphalt PBR textures:
 * - Distinct dark mirror-like rain puddles (roughness ~0.04, optically flat normals)
 *   contrasting sharply against gritty damp porous tarmac (roughness ~0.68-0.84)
 * - Realistic tire wear channels & subtle weathered tarmac cracks
 * - Crisp painted white dashed lane lines and solid shoulder lines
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
      const stoneAggregate = periodicNoise(u, v, 96, 96);
      const broadWear = periodicFbm(u, v, 4, 4, 3);
      const microPores = periodicNoise(u * 2.5, v * 2.5, 128, 128);

      // Domain-warped puddle basin noise for organic, distinct standing-water pools
      const warpX = periodicNoise(u + 0.17, v + 0.41, 6, 6) * 0.08;
      const warpY = periodicNoise(u + 0.63, v + 0.29, 6, 6) * 0.08;
      const puddleNoise = periodicFbm(u + warpX, v + warpY, 4, 5, 4);

      // 4 highway lanes (centers at 0.125, 0.375, 0.625, 0.875)
      let tireTrack = 0;
      for (let lane = 0; lane < 4; lane++) {
        const cx = (lane + 0.5) / 4;
        const dL = Math.abs(u - (cx - 0.048));
        const dR = Math.abs(u - (cx + 0.048));
        tireTrack = Math.max(
          tireTrack,
          Math.exp(-(dL * dL) / 0.00038),
          Math.exp(-(dR * dR) / 0.00038),
        );
      }

      // Standing water collects subtly along tire ruts and shoulder drainage gutters
      const gutterBias = Math.exp(-Math.pow(u - 0.06, 2) / 0.002) + Math.exp(-Math.pow(u - 0.94, 2) / 0.002);
      const waterLevel = puddleNoise + tireTrack * 0.15 + gutterBias * 0.14;

      // Crisp puddle meniscus transition: distinct mirror pools vs matte-damp gritty asphalt!
      const rawPuddle = (waterLevel - 0.62) * 9.5;
      const puddle = Math.max(0, Math.min(1, rawPuddle));
      const smoothPuddle = puddle * puddle * (3 - 2 * puddle);

      // Subtle hairline cracks in non-puddle tarmac
      const crackRaw = Math.abs(periodicFbm(u + 0.2, v + 0.5, 8, 8, 3) - 0.5);
      const crack = crackRaw < 0.007 ? (1 - crackRaw / 0.007) * (1 - smoothPuddle * 0.8) : 0;

      // Photorealistic Thin-Film Oil Sheen (iridescent oil slick rings around puddle edges)
      const oilNoise = periodicNoise(u * 5.2 + 0.3, v * 5.2 + 0.7, 16, 16);
      const oilEdge = Math.sin(smoothPuddle * Math.PI * 3.5 + oilNoise * 2.0);
      const hasOil = smoothPuddle > 0.05 && smoothPuddle < 0.92 ? Math.max(0, oilEdge) * 0.35 : 0;

      // Albedo: gritty charcoal tarmac darkened substantially inside wet puddles
      let base =
        30 +
        fineGrain * 11 +
        stoneAggregate * 10 +
        microPores * 7 +
        broadWear * 7 -
        tireTrack * 7 -
        smoothPuddle * 17 -
        crack * 15;
      base = Math.max(7, Math.min(60, base));

      const idx = (y * size + x) * 4;
      // Introduce subtle petroleum iridescence into wet edges
      const rOil = hasOil * (Math.sin(oilNoise * 6.28) * 8 + 4);
      const gOil = hasOil * (Math.sin(oilNoise * 6.28 + 2.1) * 7 + 5);
      const bOil = hasOil * (Math.sin(oilNoise * 6.28 + 4.2) * 9 + 6);

      aImg.data[idx] = Math.round(Math.max(0, Math.min(255, base * 0.94 + rOil)));
      aImg.data[idx + 1] = Math.round(Math.max(0, Math.min(255, base * 0.97 + gOil)));
      aImg.data[idx + 2] = Math.round(Math.max(0, Math.min(255, base * 1.05 + bOil)));
      aImg.data[idx + 3] = 255;

      // Roughness:
      // - Gritty damp asphalt = 0.76 - 0.88 (diffuses light naturally, never looks like plastic!)
      // - Damp tire ruts = 0.42 - 0.52
      // - Mirror puddles = 0.025 - 0.05 (crisp glassy reflections of streetlights & taillights!)
      const asphaltRough = 0.82 - tireTrack * 0.26 + (fineGrain - 0.5) * 0.12;
      const finalRough = asphaltRough * (1 - smoothPuddle) + 0.03 * smoothPuddle;
      const roughByte = Math.round(Math.max(6, Math.min(244, finalRough * 255)));
      rImg.data[idx] = roughByte;
      rImg.data[idx + 1] = roughByte;
      rImg.data[idx + 2] = roughByte;
      rImg.data[idx + 3] = 255;

      // Micro-relief height field: completely flat inside standing puddles for pure mirror reflections!
      const h = (fineGrain * 0.38 + stoneAggregate * 0.52 + microPores * 0.25 - crack * 0.85) * (1 - smoothPuddle);
      heightField[y * size + x] = h;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Crisp painted highway lane markings
  // Left & Right solid shoulder edge lines (warm amber-gold left, crisp reflective white right)
  const shoulderW = Math.round(size * 0.011);
  aCtx.fillStyle = 'rgba(232, 166, 44, 0.92)';
  aCtx.fillRect(Math.round(size * 0.018), 0, shoulderW, size);
  aCtx.fillStyle = 'rgba(232, 238, 246, 0.92)';
  aCtx.fillRect(Math.round(size * 0.971), 0, shoulderW, size);

  rCtx.fillStyle = 'rgb(115, 115, 115)';
  rCtx.fillRect(Math.round(size * 0.018), 0, shoulderW, size);
  rCtx.fillRect(Math.round(size * 0.971), 0, shoulderW, size);

  // Crisp white dashed lane dividers at 0.25, 0.50, 0.75
  const dividerUs = [0.25, 0.5, 0.75];
  const dashCount = 4;
  const dashStep = size / dashCount;
  const dashLen = dashStep * 0.44;
  const lineW = Math.round(size * 0.0105);

  for (const du of dividerUs) {
    const px = Math.round(du * size - lineW / 2);
    for (let d = 0; d < dashCount; d++) {
      const py = Math.round(d * dashStep + dashStep * 0.14);
      aCtx.fillStyle = du === 0.5 ? 'rgba(242, 246, 252, 0.94)' : 'rgba(226, 232, 242, 0.88)';
      aCtx.fillRect(px, py, lineW, dashLen);

      // Slight painted retro-reflective semi-gloss roughness
      rCtx.fillStyle = 'rgb(108, 108, 108)';
      rCtx.fillRect(px, py, lineW, dashLen);
    }
  }

  // Subtle asphalt wear speckles across paint lines for realism
  aCtx.fillStyle = 'rgba(18, 21, 28, 0.24)';
  for (let i = 0; i < 240; i++) {
    const sx = hash2(i, 19.3) * size;
    const sy = hash2(i, 41.7) * size;
    aCtx.fillRect(sx, sy, 3, 5);
  }

  const normalCanvas = heightToNormalCanvas(heightField, size, size, 1.35);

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
    const wetBase = Math.pow(v, 1.7) * 0.48;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = periodicFbm(u, v, 8, 8, 3);
      const streak = periodicNoise(u, v, 24, 4);
      const grit = hash2(x, y);
      const seam = Math.abs((u * 2) % 1 - 0.5) > 0.486 ? 1 : 0;

      const val = Math.max(
        22,
        Math.min(120, (82 + n * 24 - streak * 16 + grit * 9) * (1 - wetBase) - seam * 26),
      );
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(val * 0.94);
      aImg.data[idx + 1] = Math.round(val * 0.97);
      aImg.data[idx + 2] = Math.round(val * 1.03);
      aImg.data[idx + 3] = 255;

      const rough = Math.round(Math.max(48, Math.min(245, (0.88 - wetBase * 0.5 - streak * 0.12) * 255)));
      rImg.data[idx] = rough;
      rImg.data[idx + 1] = rough;
      rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;

      heightField[y * size + x] = n * 0.6 + grit * 0.4 - seam * 0.9;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  aCtx.fillStyle = 'rgba(218, 165, 38, 0.28)';
  aCtx.fillRect(0, Math.round(size * 0.72), size, 8);

  const normalCanvas = heightToNormalCanvas(heightField, size, size, 1.3);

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

  for (let y = 0; y < h; y++) {
    const brushBand = periodicNoise(0.2, y / h, 4, 24);
    const flute = Math.sin((y / h) * Math.PI * 4) * 14;
    for (let x = 0; x < w; x++) {
      const micro = hash2(x * 0.4, y * 1.9);
      const val = Math.max(48, Math.min(170, 108 + brushBand * 28 + flute + micro * 10));
      const idx = (y * w + x) * 4;
      aImg.data[idx] = Math.round(val * 0.94);
      aImg.data[idx + 1] = Math.round(val * 0.98);
      aImg.data[idx + 2] = Math.round(val * 1.04);
      aImg.data[idx + 3] = 255;

      const rVal = Math.round(Math.max(48, Math.min(185, (0.38 + brushBand * 0.2 + micro * 0.08) * 255)));
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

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

  return { map, roughnessMap };
}

function generateCarbonTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 128;
  const aCanvas = document.createElement('canvas');
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const diag = ((x / cell + y / cell) % 4) < 2;
      aCtx.fillStyle = diag ? '#1d222c' : '#101319';
      aCtx.fillRect(x, y, cell, cell);
      aCtx.fillStyle = diag ? '#29303e' : '#161a23';
      aCtx.fillRect(x + 1, y + 1, cell - 2, cell / 2);

      rCtx.fillStyle = diag ? '#3d3d3d' : '#6c6c6c';
      rCtx.fillRect(x, y, cell, cell);
    }
  }

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(8, 8);
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(8, 8);
  roughnessMap.anisotropy = maxAniso;

  return { map, roughnessMap };
}

function generateGantrySignTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const bgGrad = ctx.createLinearGradient(0, 0, 0, 256);
  bgGrad.addColorStop(0, '#083f2c');
  bgGrad.addColorStop(0.5, '#0b5138');
  bgGrad.addColorStop(1, '#063122');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1024, 256);

  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (let i = 0; i < 65; i++) {
    const sx = hash2(i, 3.1) * 1024;
    const sw = 2 + hash2(i, 7.4) * 5;
    ctx.fillRect(sx, 0, sw, 256);
  }

  ctx.strokeStyle = '#e2eee9';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 996, 228);

  ctx.fillStyle = 'rgba(232, 241, 238, 0.6)';
  ctx.fillRect(510, 26, 4, 204);

  ctx.fillStyle = '#eff8f4';
  ctx.font = '700 42px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('APEX EXPRESSWAY', 262, 92);

  ctx.fillStyle = '#f8c957';
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillText('SECTOR 09  ·  NORTH', 262, 138);

  ctx.fillStyle = '#eff8f4';
  ctx.font = '700 42px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('HARBOR TUNNEL', 762, 92);

  ctx.fillStyle = '#cce7dc';
  ctx.font = '600 28px "JetBrains Mono", monospace';
  ctx.fillText('DOWNTOWN  2.4 KM', 762, 138);

  const drawDownArrow = (cx: number, cy: number) => {
    ctx.fillStyle = '#eff8f4';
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
 * Dense architectural skyscraper facade texture (512x1024):
 * Thousands of crisp tiny warm-office, cool-fluorescent, and soft-amber windows
 * divided by structural dark glass curtain-wall spandrels and vertical mullions.
 */
function generateSkylineWindowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#04070e';
  ctx.fillRect(0, 0, 512, 1024);

  // Subtle metallic curtain-wall mullions
  ctx.fillStyle = 'rgba(20, 32, 54, 0.32)';
  for (let x = 0; x < 512; x += 12) {
    ctx.fillRect(x, 0, 1, 1024);
  }
  ctx.fillStyle = 'rgba(12, 18, 30, 0.5)';
  for (let y = 0; y < 1024; y += 16) {
    ctx.fillRect(0, y, 512, 4);
  }

  const cols = 42;
  const rows = 96;
  const cw = 512 / cols;
  const rh = 1024 / rows;

  for (let r = 2; r < rows - 2; r++) {
    // Mechanical dark floors every ~18 stories
    if (r % 18 === 0 || r % 18 === 1) continue;
    const floorOcc = hash2(r * 1.37, 17.9);
    if (floorOcc < 0.28) continue;

    // Contiguous office suites lit together across several adjacent panes
    let suiteLit = false;
    let suiteTemp = 0.5;
    for (let c = 1; c < cols - 1; c++) {
      if (c % 4 === 1 || hash2(c * 2.7, r * 5.3) > 0.72) {
        suiteLit = hash2(c * 3.9, r * 7.1) > (floorOcc > 0.72 ? 0.36 : 0.64);
        suiteTemp = hash2(c * 1.9, r * 2.9);
      }
      if (!suiteLit) continue;

      const alpha = 0.28 + hash2(c * 6.1, r * 4.7) * 0.58;
      if (suiteTemp > 0.64) {
        ctx.fillStyle = `rgba(255, 212, 146, ${alpha.toFixed(2)})`;
      } else if (suiteTemp > 0.26) {
        ctx.fillStyle = `rgba(182, 218, 255, ${(alpha * 0.88).toFixed(2)})`;
      } else {
        ctx.fillStyle = `rgba(255, 174, 110, ${(alpha * 0.78).toFixed(2)})`;
      }
      ctx.fillRect(Math.round(c * cw + 2), Math.round(r * rh + 2), Math.max(2, Math.round(cw - 4)), Math.max(2, Math.round(rh - 5)));
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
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
  const gantrySignMap = generateGantrySignTexture(maxAniso);
  const contactShadowMap = generateRadialTexture(
    'rgba(0, 0, 0, 0.90)',
    'rgba(0, 0, 0, 0.50)',
    'rgba(0, 0, 0, 0.0)',
    128,
  );
  const softGlowMap = generateRadialTexture(
    'rgba(255, 255, 255, 0.85)',
    'rgba(255, 255, 255, 0.22)',
    'rgba(255, 255, 255, 0.0)',
    128,
  );
  const sprayParticleMap = generateRadialTexture(
    'rgba(205, 224, 245, 0.44)',
    'rgba(155, 182, 215, 0.16)',
    'rgba(100, 130, 175, 0.0)',
    64,
  );
  const skylineWindowMap = generateSkylineWindowTexture();

  return {
    road,
    concreteMap: concrete.map,
    concreteRoughness: concrete.roughnessMap,
    concreteNormal: concrete.normalMap,
    steelMap: steel.map,
    steelRoughness: steel.roughnessMap,
    carbonMap: carbon.map,
    carbonRoughness: carbon.roughnessMap,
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
      carbon.map.dispose();
      carbon.roughnessMap.dispose();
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
 * Rich overhead sodium-amber & crisp cool-white lamp reflections glide across curved
 * clearcoat car bodies and mirror-smooth asphalt puddles without any artificial orbs.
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
        vec3 zenith = vec3(0.012, 0.022, 0.055);
        vec3 midSky = vec3(0.036, 0.062, 0.125);
        vec3 horizon = vec3(0.11, 0.12, 0.165);
        vec3 ground = vec3(0.012, 0.018, 0.028);
        vec3 col = h >= 0.0
          ? mix(horizon, mix(midSky, zenith, smoothstep(0.06, 0.62, h)), smoothstep(0.0, 0.34, h))
          : mix(horizon * 0.35, ground, smoothstep(0.0, -0.35, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Crisp overhead highway luminaire strips for gliding clearcoat body & puddle reflections
  const stripGeo = new THREE.PlaneGeometry(1.1, 16);
  const amberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.05, 0.82), side: THREE.DoubleSide });
  const coolMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 2.85, 4.1), side: THREE.DoubleSide });

  for (let i = -3; i <= 3; i++) {
    const z = i * 12;
    const isWarm = i % 2 === 0;
    const leftStrip = new THREE.Mesh(stripGeo, isWarm ? amberMat : coolMat);
    leftStrip.position.set(-13, 17, z);
    leftStrip.rotation.x = Math.PI / 2;
    envScene.add(leftStrip);

    const rightStrip = new THREE.Mesh(stripGeo, isWarm ? coolMat : amberMat);
    rightStrip.position.set(13, 17, z);
    rightStrip.rotation.x = Math.PI / 2;
    envScene.add(rightStrip);
  }

  // Subtle center overhead studio ribbon so the curved hypercar roof & spoiler gleam cleanly
  const topRibbon = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 46),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 1.12, 1.55), side: THREE.DoubleSide }),
  );
  topRibbon.position.set(0, 24, 0);
  topRibbon.rotation.x = Math.PI / 2;
  envScene.add(topRibbon);

  // Flanking skyline warm/cool reflection bands for sculpted side haunches
  const cityGeo = new THREE.PlaneGeometry(40, 5.5);
  const leftCityMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 0.72, 1.25), side: THREE.DoubleSide });
  const rightCityMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.15, 0.72, 0.36), side: THREE.DoubleSide });

  const leftPanel = new THREE.Mesh(cityGeo, leftCityMat);
  leftPanel.position.set(-32, 4.8, 0);
  leftPanel.rotation.y = Math.PI / 2;
  envScene.add(leftPanel);

  const rightPanel = new THREE.Mesh(cityGeo, rightCityMat);
  rightPanel.position.set(32, 4.8, 0);
  rightPanel.rotation.y = -Math.PI / 2;
  envScene.add(rightPanel);

  // High-rise glowing skyscraper silhouette blocks in PMREM for rich wet reflections
  const bldgGeo = new THREE.BoxGeometry(4, 18, 5);
  const bldgMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.12, 0.22, 0.42) });
  const neonCyanMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 2.5, 4.0) });
  const neonPinkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.0, 0.8, 2.2) });

  const extraMeshes: THREE.Mesh[] = [];
  for (let b = -4; b <= 4; b++) {
    if (b === 0) continue;
    const side = b > 0 ? 1 : -1;
    const bMesh = new THREE.Mesh(bldgGeo, bldgMat);
    bMesh.position.set(side * (24 + Math.abs(b) * 3), 9, b * 11);
    envScene.add(bMesh);
    extraMeshes.push(bMesh);

    // Neon accent ribbon on roofline
    const neonMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 0.8),
      b % 2 === 0 ? neonCyanMat : neonPinkMat,
    );
    neonMesh.position.set(side * (24 + Math.abs(b) * 3 - side * 2.1), 17.5, b * 11);
    neonMesh.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    envScene.add(neonMesh);
    extraMeshes.push(neonMesh);
  }

  const envRT = pmrem.fromScene(envScene, 0.032);
  pmrem.dispose();

  for (const m of extraMeshes) {
    m.geometry.dispose();
  }
  bldgGeo.dispose();
  bldgMat.dispose();
  neonCyanMat.dispose();
  neonPinkMat.dispose();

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
