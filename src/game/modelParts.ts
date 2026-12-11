import * as THREE from 'three';

type Point = [number, number, number];

/** A thin shaped casting in the XY plane. */
export function panel(points: [number, number][], z: number, depth: number, bevel = 0) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 1,
  });
  return geo.translate(0, 0, z - depth / 2);
}

/** Bar between two attachment points, with the short axis along local Y. */
export function bar(a: Point, b: Point, width: number, height = width) {
  const from = new THREE.Vector3(...a),
    to = new THREE.Vector3(...b);
  const g = new THREE.BoxGeometry(width, height, from.distanceTo(to)).toNonIndexed();
  const rotation = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    to.clone().sub(from).normalize(),
  );
  g.applyQuaternion(rotation);
  return g.translate(...from.lerp(to, 0.5).toArray());
}
