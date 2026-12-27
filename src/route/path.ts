/** The line itself, as plain numbers: reading GeoJSON, smoothing, sideways directions. */
import { CatmullRomCurve3, Vector3 } from 'three';


/** A point in the scene. `heightM` is optional: without it the point lies on the ground. */
export interface RoutePoint {
  x: number;
  z: number;
  heightM?: number;
}

/** `[lon, lat]` or `[lon, lat, metres]`. */
export type Position = readonly number[];

export interface LineString {
  type: 'LineString';
  coordinates: readonly Position[];
}

export type RouteGeoJSON =
  | LineString
  | { type: 'Feature'; geometry: LineString }
  | { type: 'FeatureCollection'; features: readonly { type: 'Feature'; geometry: { type: string } }[] };

/** The first LineString of the data. */
export function coordinatesOf(data: RouteGeoJSON): readonly Position[] {
  if (data.type === 'LineString') return data.coordinates;
  if (data.type === 'Feature' && data.geometry.type === 'LineString') return data.geometry.coordinates;
  if (data.type === 'FeatureCollection') {
    const found = data.features.find((f) => f.geometry.type === 'LineString');
    if (found) return (found.geometry as LineString).coordinates;
  }
  throw new Error('The route needs a GeoJSON LineString.');
}

export type Vec3 = [number, number, number];

/** Drops a repeated last point and says whether the line is a loop. */
export function asLoop(points: readonly Vec3[], closed?: boolean): { points: Vec3[]; closed: boolean } {
  const out = points.filter((p, i) => i === 0 || Math.hypot(p[0] - points[i - 1][0], p[2] - points[i - 1][2]) > 1e-6);
  const first = out[0];
  const last = out[out.length - 1];
  const meets = out.length > 2 && Math.hypot(first[0] - last[0], first[2] - last[2]) < 1e-6;
  if (meets) out.pop();
  return { points: out, closed: closed ?? meets };
}

/**
 * A smooth curve through every point (centripetal Catmull-Rom, which does not loop back where
 * points are unevenly spaced), with `steps` points per stretch.
 */
export function smooth(points: readonly Vec3[], closed: boolean, steps: number): Vec3[] {
  const curve = new CatmullRomCurve3(
    points.map((p) => new Vector3(...p)),
    closed,
    'centripetal',
  );
  const stretches = closed ? points.length : points.length - 1;
  const count = stretches * steps + (closed ? 0 : 1);
  return Array.from({ length: count }, (_, i) => curve.getPoint(i / (stretches * steps)).toArray());
}

/** A corner may push the edge out this far at most, as a factor of the half width. */
const MITER_LIMIT = 2;

/**
 * The left of the line at each point, on the ground plane. One unit long on a straight; longer
 * in a corner, so that a band built with it keeps its width (a mitre joint).
 */
export function leftOf(points: readonly Vec3[], closed: boolean): [number, number][] {
  const n = points.length;
  return points.map((cur, i) => {
    const prev = closed || i > 0 ? points[(i + n - 1) % n] : cur;
    const next = closed || i < n - 1 ? points[(i + 1) % n] : cur;
    const side = (from: Vec3, to: Vec3): [number, number] | null => {
      const dx = to[0] - from[0];
      const dz = to[2] - from[2];
      const length = Math.hypot(dx, dz);
      return length > 0 ? [dz / length, -dx / length] : null;
    };
    const a = side(prev, cur) ?? side(cur, next) ?? [0, -1];
    const b = side(cur, next) ?? a;
    const mx = a[0] + b[0];
    const mz = a[1] + b[1];
    const length = Math.hypot(mx, mz);
    if (length < 1e-6) return a;
    const cos = (mx * a[0] + mz * a[1]) / length;
    const scale = Math.min(1 / Math.max(cos, 1e-6), MITER_LIMIT) / length;
    return [mx * scale, mz * scale];
  });
}

/** How far along the line each point is, 0 to 1. A loop ends just short of 1. */
export function fractions(points: readonly Vec3[], closed: boolean): number[] {
  const run = [0];
  for (let i = 1; i < points.length; i++) run.push(run[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][2] - points[i - 1][2]));
  const last = points[points.length - 1];
  const total = run[run.length - 1] + (closed ? Math.hypot(points[0][0] - last[0], points[0][2] - last[2]) : 0);
  return run.map((d) => d / (total || 1));
}

/** The parts of a line inside the block, cut at its sides. Heights are kept, also at the cuts. */
export function clipToBlock(points: readonly RoutePoint[], halfWidth: number, halfDepth: number): RoutePoint[][] {
  const pieces: RoutePoint[][] = [];
  let piece: RoutePoint[] = [];
  const close = (): void => {
    if (piece.length > 1) pieces.push(piece);
    piece = [];
  };
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    // Liang-Barsky: the share of the stretch that is inside
    let [from, to] = [0, 1];
    for (const [start, delta, half] of [[a.x, b.x - a.x, halfWidth], [a.z, b.z - a.z, halfDepth]] as const) {
      if (delta === 0) {
        if (Math.abs(start) > half) to = -1;
        continue;
      }
      const [t1, t2] = [(-half - start) / delta, (half - start) / delta];
      from = Math.max(from, Math.min(t1, t2));
      to = Math.min(to, Math.max(t1, t2));
    }
    if (from > to) {
      close();
      continue;
    }
    const at = (t: number): RoutePoint => {
      if (t === 0) return a;
      if (t === 1) return b;
      const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      return a.heightM === undefined || b.heightM === undefined ? p : { ...p, heightM: a.heightM + (b.heightM - a.heightM) * t };
    };
    if (from > 0) close();
    if (piece.length === 0) piece.push(at(from));
    piece.push(at(to));
    if (to < 1) close();
  }
  close();
  return pieces;
}
