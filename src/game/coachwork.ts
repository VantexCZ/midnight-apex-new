import * as THREE from 'three';
import { computeCreasedNormals, type BodyStation } from './vehicleGeometry';

export type Axle = { x: number; z: number; radius: number; width: number };
type Point = [number, number, number];
type Profile = Point[];

// Build both halves with opposite winding. UVs follow the length of the car,
// including the vertical returns inside the wheel wells.
class Surface {
  private positions: number[] = [];
  private uv: number[] = [];

  triangle(a: Point, b: Point, c: Point, cap = false) {
    for (const sign of [1, -1]) {
      for (const [x, y, z] of sign === 1 ? [a, b, c] : [a, c, b]) {
        this.positions.push(sign * x, y, z);
        this.uv.push(0.5 + sign * (x + (cap ? 0 : y * 0.35)) * 0.32, cap ? y : z * 0.22);
      }
    }
  }

  strip(a: Profile, b: Profile, start: number, end: number) {
    for (let i = start; i < end; i++) {
      this.triangle(a[i], a[i + 1], b[i + 1]);
      this.triangle(a[i], b[i + 1], b[i]);
    }
  }

  cap(row: Profile, rear: boolean) {
    const contour = row.map(([x, y]) => new THREE.Vector2(x, y));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      this.triangle(row[a], row[rear ? b : c], row[rear ? c : b], true);
    }
  }

  finish(crease: number) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    computeCreasedNormals(geometry, crease);
    return geometry;
  }
}

// Monotone cubic profiles retain the designer's peaks and narrow waists
// even when stations are unevenly spaced near the bumpers.
export function section(stations: BodyStation[], z: number): BodyStation {
  let i = 0;
  while (i < stations.length - 2 && stations[i + 1].z < z) i++;
  const a = stations[i],
    b = stations[i + 1];
  const dz = b.z - a.z;
  const t = (z - a.z) / dz;
  function value(key: keyof BodyStation) {
    function slope(k: number) {
      const p = stations[k],
        q = stations[k + 1];
      return ((q[key] ?? 0) - (p[key] ?? 0)) / (q.z - p.z);
    }
    const tangent = (u: number, v: number) => (u * v > 0 ? (2 * u * v) / (u + v) : 0);
    const d = slope(i);
    const m = i ? tangent(slope(i - 1), d) : d;
    const n = i + 2 < stations.length ? tangent(d, slope(i + 1)) : d;
    return (a[key] ?? 0) + dz * t * (d + (1 - t) * ((m - d) * (1 - t) - (n - d) * t));
  }
  return {
    z,
    yBot: value('yBot'),
    yBelt: value('yBelt'),
    yTop: value('yTop'),
    wBot: value('wBot'),
    wBelt: value('wBelt'),
    wTop: value('wTop'),
    crownLift: value('crownLift'),
    sideSculpt: value('sideSculpt'),
  };
}

function samples(stations: BodyStation[], steps: number) {
  const zs = [stations[0].z];
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1].z,
      b = stations[i].z;
    for (let j = 1; j <= steps; j++) zs.push(THREE.MathUtils.lerp(a, b, j / steps));
  }
  return zs;
}

export function buildShell(stations: BodyStation[], axles: Axle[], hero = false) {
  const body = new Surface(),
    liner = new Surface();
  const zs = samples(stations, hero ? 5 : 2);
  const clearance = hero ? 0.054 : 0.035;
  const segments = hero ? 20 : 10;
  for (const axle of axles) {
    const r = axle.radius + clearance;
    zs.push(axle.z - r - 0.022, axle.z + r + 0.022);
    for (let i = 0; i <= segments; i++) zs.push(axle.z + r * Math.cos((Math.PI * i) / segments));
  }
  zs.sort((a, b) => a - b);
  let prev: Profile | undefined;
  for (const z of zs) {
    if (prev && z - prev[0][2] < 0.003) continue;
    const s = section(stations, z);
    const { yBot: floor, wBot, yTop, wTop } = s;
    let opening = floor + 0.012,
      width = s.wBelt,
      flare = 0;
    let inner = wBot * 0.68;
    for (const axle of axles) {
      const dz = Math.abs(z - axle.z),
        r = axle.radius + clearance;
      const weight = 1 - THREE.MathUtils.smoothstep(dz, r, r + 0.24);
      if (weight <= 0) continue;
      flare = weight;
      const tireEdge = axle.x + axle.width * 0.52;
      width += weight * (Math.max(width, tireEdge + 0.012) - width);
      inner = THREE.MathUtils.lerp(inner, axle.x - axle.width * 0.56 - 0.018, weight);
      if (dz <= r + 1e-6) opening = axle.radius + Math.sqrt(Math.max(0, r * r - dz * dz));
    }
    const belt = Math.max(s.yBelt, opening + 0.045);
    const h = belt - opening;
    const rocker = THREE.MathUtils.lerp(wBot, width - 0.008, flare);
    const waist = (rocker + width) / 2 - (s.sideSculpt ?? 0) * (1 - flare);
    // Keep the entire tread under the fender even on a low, dished hood.
    // The top of the arch must span the inboard edge of the tire as well.
    const deckEdge = THREE.MathUtils.lerp(wTop, Math.min(wTop, inner), flare);
    const fender = Math.max(yTop, opening + 0.023);
    const lift = s.crownLift ?? 0;
    const row: Profile = [
      [0, floor, z],
      [inner, floor, z],
      [inner, opening, z],
      [rocker - 0.025, opening, z],
      [rocker, opening + h * 0.09, z],
      [waist, opening + h * 0.44, z],
      [width - 0.018, belt - h * 0.22, z],
      [width, belt - h * 0.09, z],
      [width - 0.018, belt, z],
      [width * 0.73 + deckEdge * 0.27, belt + (fender - belt) * 0.18 + 0.012, z],
      [deckEdge, fender, z],
      [deckEdge * 0.81, yTop + lift * 0.35, z],
      [deckEdge * 0.55, yTop + lift * 0.57, z],
      [0, yTop + lift, z],
    ];
    if (prev) {
      liner.strip(prev, row, 0, 3);
      body.strip(prev, row, 3, row.length - 1);
    } else body.cap(row, false);
    prev = row;
  }
  body.cap(prev!, true);
  return { paint: body.finish(48), trim: liner.finish(36) };
}

// Roof, pillars and glazing share the same vertices, so every cabin follows
// its own windscreen rake without overlapping plates or detached roof caps.
export function buildCabin(stations: BodyStation[], hero = false) {
  const frame = new Surface(),
    glass = new Surface();
  const start = stations[1].z,
    end = stations[2].z;
  const zs = samples(stations, hero ? 7 : 3);
  const pillar = start + (end - start) * 0.55;
  if (end - start > 1) zs.push(pillar - 0.038, pillar + 0.038);
  zs.sort((a, b) => a - b);
  let prev: Profile | undefined;
  for (const z of zs) {
    const s = section(stations, z);
    const roof = s.yTop + (s.crownLift ?? 0);
    const base = s.yBot - 0.045,
      h = roof - base;
    const edge = s.wTop * 1.07;
    const row: Profile = [
      [0, base, z],
      [s.wBot, base, z],
      [s.wBot * 0.99, base + h * 0.16, z],
      [s.wBelt, base + h * 0.65, z],
      [edge + 0.06, roof - h * 0.14, z],
      [edge + 0.025, roof - h * 0.065, z],
      [edge - 0.025, roof - h * 0.032, z],
      [edge * 0.56, roof - h * 0.008, z],
      [0, roof, z],
    ];
    if (prev) {
      const mid = (prev[0][2] + z) / 2;
      const post =
        mid > end + (stations.at(-1)!.z - end) * 0.38 || (end - start > 1 && Math.abs(mid - pillar) < 0.038);
      frame.strip(prev, row, 0, 2);
      (post ? frame : glass).strip(prev, row, 2, 4);
      frame.strip(prev, row, 4, 6);
      (mid > start && mid < end ? frame : glass).strip(prev, row, 6, 8);
    } else frame.cap(row, false);
    prev = row;
  }
  frame.cap(prev!, true);
  return { paint: frame.finish(54), glass: glass.finish(66) };
}
