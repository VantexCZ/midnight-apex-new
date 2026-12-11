import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  coastSide,
  fitsZone,
  QUAY_Y,
  getSliceAtWorldDistance,
  isWithinTunnelPortalClearance,
  type VisibleBiomeWindow,
} from './biomeTransition';
import { sampleHighwayCurvature, type HighwayBiome } from './generator';
import { sampleHighwayRelativeElevation } from './horizonOptics';
import { bar } from './modelParts';

type Point = [number, number, number];
type Outdoor = Exclude<HighwayBiome, 'tunnel'>;
type Kit = { structure: Batch; lights: Batch };

// Bake local geometry once, including all lamp colours. Each repeating assembly
// then costs one instanced pass for its solid parts and one for the lit parts.
class Batch {
  private parts: THREE.BufferGeometry[] = [];

  add(raw: THREE.BufferGeometry, hex: number) {
    const geo = raw.index ? raw.toNonIndexed() : raw;
    if (geo !== raw) raw.dispose();
    const c = new THREE.Color(hex);
    const colors = new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, c.r, c.g, c.b);
    geo.setAttribute('color', colors);
    this.parts.push(geo);
  }

  box(size: Point, pos: Point, color: number) {
    this.add(new THREE.BoxGeometry(...size).translate(...pos), color);
  }

  beam(a: Point, b: Point, width: number, color: number) {
    this.add(bar(a, b, width), color);
  }

  finish() {
    const result = mergeGeometries(this.parts, false);
    for (const part of this.parts) part.dispose();
    this.parts.length = 0;
    if (!result) throw new Error('Invalid district geometry');
    return result;
  }
}

function arcade({ structure: frame, lights }: Kit) {
  // Narrow entertainment-district towers with a glazed lift shaft, lit
  // projecting canopies and a rooftop communications mast.
  frame.box([6.2, 29, 8], [0, 9.1, 0], 0x243249);
  frame.box([1.2, 24, 3.2], [-3.35, 7, 1.65], 0x112339);
  frame.box([3.8, 2.8, 5], [0.52, 24.9, 0], 0x304364);
  frame.beam([0, 25.8, 0], [0, 31, 0], 0.21, 0x405169);
  lights.box([0.3, 0.52, 0.3], [0, 30.95, 0], 0xff506e);
  for (let i = 0; i < 7; i++) {
    const y = 0.55 + i * 3.25;
    frame.box([6.7, 0.32, 8.6], [0, y, 0], 0x41597b);
    lights.box([0.12, 0.11, 8.6], [-3.36, y, 0], i % 3 ? 0x43cfff : 0xff448c);
    lights.box([6.7, 0.11, 0.12], [0, y, 4.31], 0x609cff);
    for (let j = 0; j < 4; j++) {
      const col = [0xffe6bc, 0x547497, 0x72ccff, 0x1e344f, 0x81a8dd][(i * 3 + j * 7) % 5];
      lights.box([1.19, 1.55, 0.06], [j * 1.5 - 2.25, y + 1.53, 4.01], col);
      lights.box([1.19, 1.55, 0.06], [j * 1.5 - 2.25, y + 1.53, -4.01], col);
    }
  }
  for (const z of [0.12, 3.18]) lights.box([0.12, 21, 0.12], [-3.98, 8.5, z], 0xff4294);
  frame.box([3.64, 13.42, 0.44], [-2.84, 10.1, 4.52], 0x1b2538);
  frame.box([3.64, 13.42, 0.44], [-2.84, 10.1, -4.52], 0x1b2538);
  for (const z of [-4.26, 4.26]) {
    for (const y of [5, 15]) frame.box([1.2, 0.26, 1], [-2.42, y, z], 0x41597b);
  }
}

function refinery({ structure, lights }: Kit) {
  // Pipe rack, access platforms, striped distillation column and safety lights.
  const steel = 0x687886,
    rust = 0x983f1e;
  for (const z of [-5, 5]) {
    for (const x of [-1.6, 1.6]) {
      structure.box([0.34, 15.6, 0.34], [x, 2.4, z], rust);
      structure.beam([x, -3, z], [-x, 2.5, z], 0.16, steel);
      structure.beam([x, 2.5, z], [-x, 9.5, z], 0.16, steel);
    }
    structure.box([4.3, 0.42, 0.64], [0, 8.6, z], steel);
    lights.box([0.22, 0.26, 1.35], [-1.86, 7.8, z], 0xffac41);
  }
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 1.25;
    const pipe = new THREE.CylinderGeometry(0.52, 0.52, 14, 10).rotateX(Math.PI / 2);
    structure.add(pipe.translate(x, 9.31, 0), i === 1 ? rust : 0xb7bdc2);
    for (const z of [-7, 7]) {
      structure.add(new THREE.CylinderGeometry(0.52, 0.52, 14.7, 10).translate(x, 1.95, z), steel);
      structure.add(new THREE.SphereGeometry(0.53, 10, 6).translate(x, 9.31, z), steel);
    }
  }
  structure.add(new THREE.CylinderGeometry(1.1, 1.9, 33, 12).translate(3.4, 11.1, -0.5), 0x95969f);
  for (const y of [5, 12, 19, 26]) {
    structure.add(new THREE.CylinderGeometry(2.42, 2.42, 0.42, 12).translate(3.4, y, -0.5), rust);
    lights.add(
      new THREE.CylinderGeometry(2.45, 2.45, 0.15, 12, 1, true).translate(3.4, y - 0.09, -0.5),
      0xff8a30,
    );
  }
  structure.box([0.55, 25, 0.35], [3.4, 13.5, 1.45], steel);
  lights.box([0.35, 0.56, 0.35], [3.4, 27.86, -0.5], 0xff3c1a);
  for (const h of [2.4, 5.2]) {
    structure.box([0.5, 0.5, 10.6], [-1.6, h, 0], rust);
    lights.box([0.1, 0.1, 10.6], [-1.86, h, 0], 0xff932d);
  }
}

function skyBeacon({ structure, lights }: Kit) {
  // A pair of cantilevered observation decks around a tapered central spire.
  structure.add(new THREE.CylinderGeometry(1.08, 3.65, 78, 8).translate(0, 5, 0), 0x374b71);
  for (const h of [10, 28]) {
    structure.add(new THREE.CylinderGeometry(6.7, 2.1, 3.8, 12).translate(0, h, 0), 0x425581);
    structure.add(new THREE.CylinderGeometry(5.3, 6.7, 1.6, 12).translate(0, h + 2.7, 0), 0x172340);
    for (const dy of [1.85, 3.5]) {
      const r = dy < 2 ? 6.76 : 5.47;
      lights.add(
        new THREE.CylinderGeometry(r, r, 0.26, 24, 1, true).translate(0, h + dy, 0),
        dy < 2 ? 0x39e9ff : 0xac70ff,
      );
    }
  }
  for (const z of [-2, 2]) {
    structure.beam([-4, -32, z], [-1.2, 39, 0], 0.63, 0x596686);
    lights.beam([-4.35, -32, z], [-1.55, 39, 0], 0.18, 0x53dbff);
  }
  lights.box([0.38, 4.5, 0.38], [0, 46, 0], 0xf46dff);
}

function pier({ structure, lights }: Kit) {
  structure.box([5, 3.5, 5], [0, -3.72, 0], 0x354762);
  for (const x of [-1.7, 1.7]) {
    structure.beam([x, -2, 0], [0, 7, 0], 0.42, 0x567184);
    lights.beam([x, -1.7, 0.24], [0, 7, 0.24], 0.12, 0xffcb70);
  }
  structure.box([1.5, 0.5, 1.5], [0, 7, 0], 0x7189a7);
  lights.box([0.62, 1.2, 0.62], [0, 7.8, 0], 0x77deff);
}

const designs = {
  metropolis: { build: arcade, spacing: 28, offset: 16.8 },
  industrial: { build: refinery, spacing: 39, offset: 16.2 },
  skyline: { build: skyBeacon, spacing: 58, offset: 23 },
  bridge: { build: pier, spacing: 54, offset: 19 },
};

function districtGeometry(biome: Outdoor) {
  const kit = { structure: new Batch(), lights: new Batch() };
  designs[biome].build(kit);
  return { structure: kit.structure.finish(), lights: kit.lights.finish() };
}

function signAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 768;
  const ctx = canvas.getContext('2d')!;
  const labels = ['SORA', 'WAVE', 'LUNA', 'KAZE'];
  const colors = ['#ff2579', '#00d7fa', '#ac60ff', '#ff7739'];
  for (let i = 0; i < labels.length; i++) {
    ctx.save();
    ctx.translate(256 * i, 0);
    const color = colors[i];
    const g = ctx.createLinearGradient(0, 0, 180, 768);
    g.addColorStop(0, color);
    g.addColorStop(0.36, '#0f1533');
    g.addColorStop(0.85, '#180d27');
    g.addColorStop(1, color);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 768);
    ctx.strokeStyle = ctx.shadowColor = color;
    ctx.shadowBlur = 20;
    ctx.lineWidth = 7;
    ctx.strokeRect(12, 12, 232, 744);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fffaff';
    ctx.font = 'italic 900 142px sans-serif';
    for (let j = 0; j < 4; j++) ctx.fillText(labels[i][j], 128, 212 + j * 134);
    ctx.font = 'bold 36px monospace';
    ctx.fillText('TOKYO', 128, 69);
    ctx.fillRect(64, 681, 128, 8);
    ctx.fillRect(85, 702, 86, 8);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Prepare one large wheel per stretch of waterfront. Each cabin hangs level
// from its pivot, independently of the rotating spokes.
function observationWheel() {
  const base = new Batch(),
    rim = new Batch(),
    cabin = new Batch();
  base.box([54, 4, 18], [0, -3.5, 0], 0x28364c);
  for (const z of [-3, 3]) {
    for (const x of [-13, 13]) base.beam([x, -1.5, z], [0, 26, z], 1.2, 0x4782a4);
    base.box([46, 0.48, 0.48], [0, -0.5, z], 0x219ab7);
  }
  base.beam([0, 26, -4], [0, 26, 4], 2, 0xedeaff);
  for (const radius of [5, 20.6, 22]) {
    rim.add(new THREE.TorusGeometry(radius, 0.22, 5, 80), radius === 20.6 ? 0xff417e : 0x70edff);
  }
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    const x = 22 * Math.cos(a),
      y = 22 * Math.sin(a);
    rim.beam([0, 0, 0], [x, y, 0], 0.126, i % 2 ? 0xff7099 : 0x41baff);
    rim.beam([x, y, 0], [x, y, 1.5], 0.19, 0xe3f6ff);
  }
  cabin.box([2.24, 2.12, 1.72], [0, -1.02, 0], 0x293881);
  cabin.box([2.36, 1.25, 1.86], [0, -0.91, 0], 0xffe1ad);
  return { base: base.finish(), rim: rim.finish(), cabin: cabin.finish() };
}

export class DistrictScenery {
  readonly group = new THREE.Group();
  private readonly metal = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.54,
    metalness: 0.39,
  });
  private readonly lit = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private readonly signs: THREE.MeshBasicMaterial;
  private readonly batches: { biome: Outdoor; structure: THREE.InstancedMesh; lights: THREE.InstancedMesh }[] =
    [];
  private readonly boards: THREE.InstancedMesh[] = [];
  private readonly quay = new THREE.Mesh(
    new THREE.BoxGeometry(234, 6, 1, 1, 1, 48),
    new THREE.MeshStandardMaterial({ color: 0x495367, roughness: 0.88 }),
  );
  private readonly quayBase = this.quay.geometry.attributes.position.clone();
  private readonly wheel = new THREE.Group();
  private readonly rim: THREE.Mesh;
  private readonly cabins: THREE.InstancedMesh;
  private readonly transform = new THREE.Object3D();
  private readonly curve = { curvature: 0, lateralOffset: 0 };

  constructor(atlas: THREE.Texture = signAtlas()) {
    this.quay.name = 'harbor-quay';
    this.quay.visible = false;
    this.quay.frustumCulled = false;
    (this.quay.geometry.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.quay);
    this.signs = new THREE.MeshBasicMaterial({ map: atlas, toneMapped: false });
    const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
      return mesh;
    };
    for (const biome of Object.keys(designs) as Outdoor[]) {
      const parts = districtGeometry(biome);
      const structure = instanced(parts.structure, this.metal, 20);
      const lights = instanced(parts.lights, this.lit, 20);
      structure.name = biome + '-structure';
      lights.name = biome + '-lights';
      this.batches.push({ biome, structure, lights });
    }
    for (let i = 0; i < 4; i++) {
      const face = new THREE.PlaneGeometry(3.42, 13.2);
      const uv = face.attributes.uv;
      for (let j = 0; j < uv.count; j++) uv.setX(j, (i + 0.02 + uv.getX(j) * 0.96) / 4);
      this.boards.push(instanced(face, this.signs, 20));
    }
    const parts = observationWheel();
    this.rim = new THREE.Mesh(parts.rim, this.lit);
    this.rim.position.y = 26;
    this.cabins = instanced(parts.cabin, this.lit, 24);
    this.cabins.count = 24;
    this.wheel.add(new THREE.Mesh(parts.base, this.metal), this.rim, this.cabins);
    this.wheel.name = 'observation-wheel';
    this.group.add(this.wheel);
  }

  update(win: VisibleBiomeWindow, seed: number, baseElev: number, slope: number, time: number, sunset: number) {
    const distance = win.currentDistanceMeters;
    const t = this.transform;
    this.lit.color.setScalar(1 - sunset * 0.36);
    for (const board of this.boards) board.count = 0;
    for (const { biome, structure, lights } of this.batches) {
      let count = 0;
      if (win.near.biome === biome || win.far.biome === biome) {
        const { spacing, offset } = designs[biome];
        const phase = (seed >>> 4) % spacing;
        const first = Math.ceil((distance - win.zNear - phase) / spacing);
        for (let i = first; i * spacing + phase <= distance - win.zFar; i++) {
          const world = i * spacing + phase;
          const slice = getSliceAtWorldDistance(win, world);
          if (slice.biome !== biome || isWithinTunnelPortalClearance(win.tunnel, world, 27)) continue;
          if (!fitsZone(slice, world, 10)) continue;
          const z = distance - world;
          const curve = sampleHighwayCurvature(world, this.curve);
          const ey = sampleHighwayRelativeElevation(z, distance, baseElev, slope);
          const side = (i + seed) & 1 ? 1 : -1;
          const scale = 0.88 + 0.08 * ((i + seed) & 3);
          t.position.set(
            curve.lateralOffset + side * offset,
            ey + (scale - 1) * (biome === 'skyline' ? 34 : 5.4),
            z,
          );
          t.rotation.set(0, side === 1 ? -0.24 : Math.PI + 0.24, 0);
          t.scale.set(1, scale, 1);
          t.updateMatrix();
          structure.setMatrixAt(count, t.matrix);
          lights.setMatrixAt(count++, t.matrix);
          if (biome === 'metropolis') {
            t.translateX(-2.84);
            t.translateZ(4.76 * side);
            t.position.y += 10.1 * scale;
            if (side < 0) t.rotateY(Math.PI);
            t.updateMatrix();
            const face = this.boards[(i + (seed >>> 8)) & 3];
            face.setMatrixAt(face.count++, t.matrix);
          }
        }
      }
      structure.count = lights.count = count;
      structure.visible = lights.visible = count > 0;
      if (count) structure.instanceMatrix.needsUpdate = lights.instanceMatrix.needsUpdate = true;
    }
    for (const board of this.boards) {
      board.visible = board.count > 0;
      if (board.visible) board.instanceMatrix.needsUpdate = true;
    }

    this.wheel.visible = false;
    this.quay.visible = false;
    const span = win.bridge;
    if (!span.visible || !span.style) return;
    // Bend the waterfront with the same elevation and lateral offsets as
    // the bridge. Clip both ends at the actual land/water boundaries.
    const side = coastSide(span.style);
    const near = span.startMeters === 0 ? win.zNear : Math.min(win.zNear, distance - span.startMeters);
    const far = Math.max(win.zFar, distance - span.endMeters);
    const pos = this.quay.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const z = far + (this.quayBase.getZ(i) + 0.5) * (near - far);
      const x = sampleHighwayCurvature(distance - z, this.curve).lateralOffset;
      const y = sampleHighwayRelativeElevation(z, distance, baseElev, slope);
      pos.setXYZ(i, x + side * 155 + this.quayBase.getX(i), y + QUAY_Y - 3 + this.quayBase.getY(i), z);
    }
    pos.needsUpdate = true;
    this.quay.visible = near > far;
    const origin = span.startMeters + 133;
    const anchor = origin + Math.max(0, Math.ceil((distance - 60 - origin) / 620)) * 620;
    const z = distance - anchor;
    if (z < win.zFar || anchor > span.endMeters - 65) return;
    this.wheel.visible = true;

    const curve = sampleHighwayCurvature(anchor, this.curve);
    this.wheel.position.set(
      curve.lateralOffset + side * 64,
      sampleHighwayRelativeElevation(z, distance, baseElev, slope),
      z,
    );
    this.wheel.rotation.y = -side * 0.62;
    this.rim.rotation.z = time * 0.055;
    t.rotation.set(0, 0, 0);
    t.scale.setScalar(1);
    for (let i = 0; i < this.cabins.count; i++) {
      const angle = (i * Math.PI) / 12 + this.rim.rotation.z;
      t.position.set(Math.cos(angle) * 22, 26 + Math.sin(angle) * 22, 1.5);
      t.updateMatrix();
      this.cabins.setMatrixAt(i, t.matrix);
    }
    this.cabins.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) obj.dispose();
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    this.quay.material.dispose();
    this.signs.map?.dispose();
    this.signs.dispose();
    this.lit.dispose();
    this.metal.dispose();
  }
}
