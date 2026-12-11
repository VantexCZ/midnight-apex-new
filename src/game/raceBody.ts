import { RingGeometry, TorusGeometry, CylinderGeometry, type BufferGeometry } from 'three';
import { bar, panel } from './modelParts';
import type { CarId } from './types';

type Model = CarId | 'rival';
type Parts = BufferGeometry[];
type Path = [number, number][];

function strip(parts: Parts, path: Path, side: number, z: number, thickness = 0.026) {
  for (let i = 1; i < path.length; i++) {
    const [x, y] = path[i - 1],
      [u, v] = path[i];
    parts.push(bar([side * x, y, z], [side * u, v, z], thickness));
  }
}

function signature(parts: Parts, model: Model, side: number, z: number) {
  const line = (path: Path, size?: number) => strip(parts, path, side, z, size);
  switch (model) {
    case 'apex_gtr':
      for (const x of [0.46, 0.73]) {
        const r = x > 0.5 ? 0.106 : 0.08;
        parts.push(new TorusGeometry(r, 0.016, 6, 32).toNonIndexed().translate(side * x, 0.638, z));
        parts.push(new RingGeometry(r * 0.42, r * 0.58, 24).toNonIndexed().translate(side * x, 0.638, z));
      }
      break;
    case 'phantom_hyperion':
      line([
        [0, 0.57],
        [0.34, 0.59],
        [0.86, 0.715],
        [0.78, 0.59],
        [0.56, 0.56],
      ]);
      break;
    case 'titan_vulcan':
      for (let i = 0; i < 3; i++) {
        const x = 0.36 + i * 0.18;
        line(
          [
            [x, 0.56],
            [x + 0.08, 0.71],
            [x + 0.16, 0.71],
          ],
          0.05,
        );
      }
      break;
    case 'spectre_v12':
      line([
        [0.08, 0.66],
        [0.65, 0.66],
        [0.86, 0.73],
      ]);
      for (const x of [0.72, 0.79, 0.86])
        line([
          [x, 0.64],
          [x - 0.055, 0.51],
        ]);
      break;
    case 'valkyrie_xr':
      line(
        [
          [0.08, 0.71],
          [0.5, 0.565],
          [0.86, 0.72],
        ],
        0.033,
      );
      line(
        [
          [0.29, 0.71],
          [0.5, 0.64],
          [0.69, 0.72],
        ],
        0.019,
      );
      break;
    case 'rival':
      line(
        [
          [0, 0.7],
          [0.86, 0.7],
          [0.66, 0.535],
          [0.45, 0.535],
        ],
        0.034,
      );
      line([
        [0.19, 0.63],
        [0.66, 0.63],
      ]);
  }
}

export function raceFascias(
  model: Model,
  nose: number,
  tail: number,
  parts: {
    paint: Parts;
    trim: Parts;
    lens: Parts;
    grille: Parts;
    rear: Parts;
    front: Parts;
    metal: Parts;
  },
) {
  const { paint, trim, lens, grille, rear, front, metal } = parts;
  const wide = model === 'titan_vulcan' || model === 'rival';
  const w = wide ? 1.035 : 0.965;
  const drl: Record<Model, Path> = {
    apex_gtr: [
      [0.47, 0.405],
      [w - 0.07, 0.475],
      [w - 0.08, 0.412],
    ],
    titan_vulcan: [
      [0.5, 0.393],
      [0.67, 0.495],
      [0.95, 0.516],
    ],
    phantom_hyperion: [
      [0.48, 0.405],
      [0.77, 0.44],
      [0.9, 0.476],
    ],
    spectre_v12: [
      [0.5, 0.4],
      [0.86, 0.45],
      [0.86, 0.392],
    ],
    valkyrie_xr: [
      [0.51, 0.38],
      [0.69, 0.413],
      [0.89, 0.478],
      [0.83, 0.41],
    ],
    rival: [
      [0.5, 0.396],
      [0.96, 0.473],
      [0.86, 0.401],
    ],
  };
  // Chamfered rear surround with an inset smoked panel and a painted upper lip.
  const half: Path = [
    [0, 0.435],
    [0.69, 0.435],
    [w - 0.05, 0.49],
    [w, 0.735],
    [w - 0.08, 0.785],
    [0, 0.758],
  ];
  const mirror = (points: Path): Path => [
    ...points,
    ...points
      .slice(1, -1)
      .reverse()
      .map(([x, y]): [number, number] => [-x, y]),
  ];
  paint.push(panel(mirror(half), tail - 0.078, 0.17, 0.012));
  lens.push(
    panel(
      mirror([
        [0, 0.5],
        [0.63, 0.474],
        [w - 0.076, 0.505],
        [w - 0.025, 0.742],
        [0, 0.739],
      ]),
      tail + 0.014,
      0.035,
      0.006,
    ),
  );
  // Flat floor leading into the rising diffuser and split front air dams.
  trim.push(
    panel(
      mirror([
        [0, 0.146],
        [0.79, 0.146],
        [w, 0.2],
        [w - 0.025, 0.4],
        [0.69, 0.474],
        [0, 0.45],
      ]),
      tail - 0.193,
      0.41,
      0.012,
    ),
  );
  grille.push(
    panel(
      mirror([
        [0, 0.18],
        [0.75, 0.18],
        [w - 0.062, 0.24],
        [0.8, 0.393],
        [0, 0.425],
      ]),
      tail + 0.023,
      0.022,
    ),
  );
  trim.push(
    panel(
      mirror([
        [0, 0.12],
        [0.69, 0.12],
        [w, 0.16],
        [w, 0.19],
        [0, 0.17],
      ]),
      nose + 0.19,
      0.51,
      0.008,
    ),
  );
  grille.push(
    panel(
      [
        [-0.55, 0.164],
        [0.55, 0.164],
        [0.4, 0.321],
        [-0.4, 0.321],
      ],
      nose + 0.02,
      0.102,
      0.008,
    ),
  );
  for (const side of [-1, 1]) {
    const face = (path: Path, z: number, depth: number) =>
      panel(
        path.map(([x, y]) => [x * side, y]),
        z,
        depth,
        0.009,
      );
    const brow = model === 'titan_vulcan' ? 0.56 : model === 'spectre_v12' ? 0.49 : 0.513;
    const cheek = face(
      [
        [0.34, 0.31],
        [0.49, 0.16],
        [w, 0.185],
        [w - 0.01, brow - 0.035],
        [0.78, brow],
        [0.46, 0.415],
      ],
      nose + 0.22,
      0.42,
    );
    // Blend the backs of the headlamp castings down into the sloped hood.
    const positions = cheek.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const t = (positions.getZ(i) - nose) / 0.45;
      positions.setY(i, positions.getY(i) * (1 - 0.22 * t));
      positions.setX(i, positions.getX(i) * (1 - 0.09 * t));
    }
    cheek.computeVertexNormals();
    paint.push(cheek);
    grille.push(
      face(
        [
          [0.56, 0.21],
          [w - 0.09, 0.21],
          [w - 0.04, 0.363],
          [0.49, 0.33],
        ],
        nose + 0.005,
        0.045,
      ),
    );
    lens.push(
      face(
        [
          [0.46, 0.405],
          [0.52, 0.348],
          [w - 0.045, 0.397],
          [w - 0.06, brow - 0.022],
          [0.67, brow - 0.048],
        ],
        nose,
        0.058,
      ),
    );
    strip(front, drl[model], side, nose - 0.047);
    for (let i = 0; i < 3; i++) {
      const x = 0.61 + i * 0.084;
      const top = model === 'titan_vulcan' ? 0.45 : 0.39 + i * 0.012;
      front.push(bar([x * side, top, nose - 0.04], [(x + 0.048) * side, top + 0.007, nose - 0.04], 0.023));
    }
    signature(rear, model, side, tail + 0.052);
    for (const x of [0.31, 0.72, 0.86]) {
      const fin = panel(
        [
          [-0.44, 0.18],
          [0.075, 0.106],
          [0.115, 0.186],
          [-0.08, 0.32],
        ],
        0,
        0.018,
        0.004,
      );
      trim.push(fin.rotateY(-Math.PI / 2).translate(side * x, 0, tail));
    }
    // Small split chevron badge.
    metal.push(bar([0, 0.599, tail + 0.05], [side * 0.087, 0.657, tail + 0.05], 0.017));
  }
  for (let i = 0; i < 3; i++)
    rear.push(bar([-0.04, 0.204 + i * 0.027, tail + 0.046], [0.04, 0.204 + i * 0.027, tail + 0.046], 0.016));
}

export function tailpipes(points: [number, number][], z: number, metal: Parts, dark: Parts) {
  for (const [x, y] of points) {
    const pipe = new CylinderGeometry(0.071, 0.064, 0.19, 20, 1, true);
    metal.push(
      pipe
        .rotateX(Math.PI / 2)
        .translate(x, y, z - 0.008)
        .toNonIndexed(),
    );
    metal.push(new TorusGeometry(0.065, 0.007, 6, 20).translate(x, y, z + 0.087).toNonIndexed());
    dark.push(
      new CylinderGeometry(0.06, 0.06, 0.02, 20)
        .rotateX(Math.PI / 2)
        .translate(x, y, z + 0.05)
        .toNonIndexed(),
    );
  }
}
