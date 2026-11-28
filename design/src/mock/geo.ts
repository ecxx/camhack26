/** Hand-drawn map geometry for the illustrated sky map. Approximate on purpose. */

export type LngLat = readonly [number, number];
export type XY = readonly [number, number];

export const VIEW = { lonMin: -10.6, lonMax: 2.4, latMin: 49.7, latMax: 59.2, scale: 60 };
const K = Math.cos((54.5 * Math.PI) / 180);
export const MAP_W = (VIEW.lonMax - VIEW.lonMin) * K * VIEW.scale;
export const MAP_H = (VIEW.latMax - VIEW.latMin) * VIEW.scale;

export function project([lon, lat]: LngLat): XY {
  return [(lon - VIEW.lonMin) * K * VIEW.scale, (VIEW.latMax - lat) * VIEW.scale];
}

export interface Place {
  id: string;
  name: string;
  at: LngLat;
  /** Not drawn on the map (too close to the home loft). */
  hidden?: boolean;
  /** Label side on the map. */
  label?: 'left' | 'right' | 'above' | 'below';
  minor?: boolean;
}

export const PLACES = {
  cambridge: { id: 'cambridge', name: 'Cambridge', at: [0.1218, 52.2053], label: 'right' },
  edinburgh: { id: 'edinburgh', name: 'Edinburgh', at: [-3.1883, 55.9533], label: 'right' },
  bristol: { id: 'bristol', name: 'Bristol', at: [-2.5879, 51.4545], label: 'left' },
  plymouth: { id: 'plymouth', name: 'Plymouth', at: [-4.1427, 50.3755], label: 'below' },
  swindon: { id: 'swindon', name: 'Swindon', at: [-1.78, 51.56], label: 'below', minor: true },
  stevenage: { id: 'stevenage', name: 'Stevenage', at: [-0.2, 51.9], label: 'left', minor: true, hidden: true },
  peterborough: { id: 'peterborough', name: 'Peterborough', at: [-0.24, 52.57], label: 'above', minor: true },
  york: { id: 'york', name: 'York', at: [-1.08, 53.96], label: 'right', minor: true },
  newcastle: { id: 'newcastle', name: 'Newcastle', at: [-1.61, 54.97], label: 'right', minor: true },
  manchester: { id: 'manchester', name: 'Manchester', at: [-2.24, 53.48], label: 'left', minor: true },
  birmingham: { id: 'birmingham', name: 'Birmingham', at: [-1.9, 52.48], label: 'left', minor: true },
  london: { id: 'london', name: 'London', at: [-0.13, 51.5], label: 'below', minor: true },
  oxford: { id: 'oxford', name: 'Oxford', at: [-1.26, 51.75], label: 'above', minor: true },
  glasgow: { id: 'glasgow', name: 'Glasgow', at: [-4.25, 55.86], label: 'left', minor: true },
  norwich: { id: 'norwich', name: 'Norwich', at: [1.3, 52.63], label: 'above', minor: true },
} as const satisfies Record<string, Place>;

export type PlaceId = keyof typeof PLACES;

/** Great Britain, clockwise from Cape Wrath. [lon, lat]. */
const GB: LngLat[] = [
  [-5.0, 58.62], [-4.4, 58.55], [-3.37, 58.67], [-3.05, 58.64], [-3.09, 58.44], [-3.65, 58.11],
  [-3.9, 57.85], [-4.22, 57.5], [-3.87, 57.6], [-3.28, 57.72], [-2.5, 57.68], [-2.0, 57.69],
  [-1.78, 57.5], [-2.08, 57.15], [-2.2, 56.96], [-2.47, 56.71], [-2.75, 56.47], [-2.58, 56.28],
  [-3.15, 56.1], [-2.85, 56.03], [-2.52, 56.0], [-2.0, 55.77], [-1.71, 55.6], [-1.42, 55.02],
  [-1.2, 54.69], [-0.61, 54.49], [-0.4, 54.28], [-0.08, 54.12], [0.12, 53.58], [0.34, 53.14],
  [0.2, 52.9], [0.49, 52.95], [1.3, 52.93], [1.73, 52.6], [1.76, 52.3], [1.35, 51.96],
  [1.15, 51.79], [0.71, 51.54], [1.38, 51.39], [1.31, 51.13], [0.97, 50.91], [0.57, 50.85],
  [0.24, 50.74], [-0.14, 50.82], [-0.79, 50.73], [-1.4, 50.79], [-1.88, 50.71], [-2.45, 50.56],
  [-2.94, 50.72], [-3.4, 50.62], [-3.64, 50.22], [-4.14, 50.33], [-5.2, 49.96], [-5.71, 50.07],
  [-5.48, 50.21], [-5.07, 50.42], [-4.55, 50.83], [-4.53, 51.02], [-4.12, 51.21], [-3.47, 51.2],
  [-2.98, 51.35], [-2.65, 51.6], [-2.98, 51.55], [-3.17, 51.45], [-3.94, 51.6], [-4.32, 51.56],
  [-4.7, 51.67], [-5.3, 51.88], [-4.98, 52.01], [-4.66, 52.1], [-4.08, 52.41], [-4.06, 52.72],
  [-4.4, 52.88], [-4.72, 52.8], [-4.53, 52.95], [-4.27, 53.14], [-4.63, 53.31], [-4.35, 53.42],
  [-3.83, 53.33], [-3.49, 53.32], [-3.05, 53.42], [-3.01, 53.65], [-3.05, 53.82], [-2.87, 54.07],
  [-3.23, 54.11], [-3.63, 54.49], [-3.56, 54.64], [-3.39, 54.87], [-3.2, 54.95], [-4.05, 54.84],
  [-4.4, 54.68], [-4.86, 54.64], [-5.15, 55.0], [-4.86, 55.24], [-4.63, 55.46], [-4.87, 55.79],
  [-5.1, 55.95], [-5.45, 55.55], [-5.8, 55.3], [-5.68, 55.7], [-5.6, 56.05], [-5.47, 56.41],
  [-5.83, 57.0], [-5.71, 57.28], [-5.7, 57.73], [-5.16, 57.9], [-5.24, 58.15],
];

/** Ireland, clockwise from Malin Head. */
const IRELAND: LngLat[] = [
  [-7.37, 55.38], [-6.15, 55.23], [-5.7, 54.8], [-5.45, 54.4], [-6.0, 54.05], [-6.35, 54.0],
  [-6.1, 53.35], [-6.0, 52.98], [-6.36, 52.17], [-7.1, 52.13], [-8.3, 51.8], [-9.8, 51.45],
  [-10.4, 52.1], [-9.9, 52.56], [-9.05, 53.27], [-10.2, 53.4], [-10.1, 54.0], [-9.95, 54.25],
  [-8.6, 54.3], [-8.3, 55.15],
];

/** Closed Catmull-Rom spline through the points, so the coast looks hand-drawn. */
function smoothClosed(pts: XY[]): string {
  const n = pts.length;
  const p = (i: number) => pts[(i + n) % n];
  let d = `M${p(0)[0].toFixed(1)},${p(0)[1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    const c1: XY = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: XY = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d + 'Z';
}

export const GB_PATH = smoothClosed(GB.map(project));
export const IRELAND_PATH = smoothClosed(IRELAND.map(project));
export const IOM = project([-4.5, 54.23]);

/** Quadratic Bézier route between two places. `bend` pushes the control point sideways (scenic route). */
export function routeOf(a: LngLat, b: LngLat, bend = 0) {
  const A = project(a);
  const B = project(b);
  const mx = (A[0] + B[0]) / 2;
  const my = (A[1] + B[1]) / 2;
  const dx = B[0] - A[0];
  const dy = B[1] - A[1];
  const C: XY = [mx - dy * bend, my + dx * bend];
  const at = (t: number): XY => {
    const u = 1 - t;
    return [u * u * A[0] + 2 * u * t * C[0] + t * t * B[0], u * u * A[1] + 2 * u * t * C[1] + t * t * B[1]];
  };
  const d = `M${A[0].toFixed(1)},${A[1].toFixed(1)} Q${C[0].toFixed(1)},${C[1].toFixed(1)} ${B[0].toFixed(1)},${B[1].toFixed(1)}`;
  return { A, B, C, at, d };
}

/** Great-circle distance in km. */
export function kmBetween(a: LngLat, b: LngLat): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b[1] - a[1]);
  const dLon = r(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a[1])) * Math.cos(r(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
