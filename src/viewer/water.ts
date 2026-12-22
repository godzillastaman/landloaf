import type { BakedTerrain } from '../types.js';

/** A flat area must cover at least this share of the grid to count as a water surface. */
const FLAT_SHARE = 0.08;

export interface DetectedWater {
  levelM: number;
  /** A lake is only the flat area itself. The sea is everything at or below the level. */
  kind: 'lake' | 'sea';
}

/**
 * Guess where the water is. A guess, not a measurement:
 * 1. If one height covers a big share of the grid and sits in the lower half of the range,
 *    that is taken as a lake (the sources flatten lakes to one height).
 * 2. Otherwise, if the area crosses 0 m, 0 m is taken as sea level.
 * 3. Otherwise there is no water (`null`).
 */
export function detectWater(t: BakedTerrain): DetectedWater | null {
  const range = t.maxM - t.minM;
  if (range <= 0 || t.heights.length === 0) return null;

  const counts = new Map<number, number>();
  for (const h of t.heights) counts.set(h, (counts.get(h) ?? 0) + 1);
  let bestValue = 0;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      bestValue = value;
      bestCount = count;
    }
  }
  const level = t.minM + bestValue * t.unitM;
  if (bestCount / t.heights.length >= FLAT_SHARE && level - t.minM <= range / 2) return { levelM: level, kind: 'lake' };

  if (t.minM < 0 && t.maxM > 0) return { levelM: 0, kind: 'sea' };
  return null;
}

export function detectWaterLevelM(t: BakedTerrain): number | null {
  return detectWater(t)?.levelM ?? null;
}

/** Heights this close to the level count as the same water surface (the sources are noisy). */
const LAKE_TOLERANCE_M = 0.35;
/** Specks inside the lake up to this share of the grid, and this high above it, are water too. */
const SPECK_SHARE = 0.002;
const SPECK_HEIGHT_M = 1.5;

/** The connected groups of grid points that pass `test`, each with its indices. */
function groups(cols: number, total: number, test: (i: number) => boolean): number[][] {
  const seen = new Uint8Array(total);
  const out: number[][] = [];
  for (let start = 0; start < total; start++) {
    if (seen[start] || !test(start)) continue;
    const group = [start];
    seen[start] = 1;
    for (let at = 0; at < group.length; at++) {
      const i = group[at];
      const col = i % cols;
      for (const j of [col > 0 ? i - 1 : -1, col < cols - 1 ? i + 1 : -1, i - cols, i + cols]) {
        if (j >= 0 && j < total && !seen[j] && test(j)) {
          seen[j] = 1;
          group.push(j);
        }
      }
    }
    out.push(group);
  }
  return out;
}

/**
 * The grid points of the lake at `levelM`: the largest connected flat area at that height.
 * Low ground elsewhere stays dry. Returns 1 for water, 0 for land.
 */
export function lakeMask(cols: number, heightsM: ArrayLike<number>, levelM: number): Uint8Array {
  const total = heightsM.length;
  const mask = new Uint8Array(total);
  const flat = groups(cols, total, (i) => Math.abs(heightsM[i] - levelM) <= LAKE_TOLERANCE_M);
  const lake = flat.reduce<number[]>((best, g) => (g.length > best.length ? g : best), []);
  for (const i of lake) mask[i] = 1;

  const rows = total / cols;
  for (const speck of groups(cols, total, (i) => !mask[i])) {
    const inside = speck.every((i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      return col > 0 && col < cols - 1 && row > 0 && row < rows - 1 && heightsM[i] - levelM <= SPECK_HEIGHT_M;
    });
    if (inside && speck.length <= Math.ceil(total * SPECK_SHARE)) for (const i of speck) mask[i] = 1;
  }
  return mask;
}

/** A patch of sea away from the edge must cover this share of the grid. */
const SEA_PATCH_SHARE = 0.01;

/**
 * The grid points of the sea at `levelM`: every flat area at that height that reaches the edge
 * of the grid, or is large. Returns 1 for water, 0 for land. For sources that draw the sea flat.
 */
export function seaMask(cols: number, heightsM: ArrayLike<number>, levelM: number): Uint8Array {
  const total = heightsM.length;
  const rows = total / cols;
  const mask = new Uint8Array(total);
  const onEdge = (i: number): boolean => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return col === 0 || col === cols - 1 || row === 0 || row === rows - 1;
  };
  for (const group of groups(cols, total, (i) => Math.abs(heightsM[i] - levelM) <= LAKE_TOLERANCE_M)) {
    if (group.length >= total * SEA_PATCH_SHARE || (group.length > 1 && group.some(onEdge))) for (const i of group) mask[i] = 1;
  }
  return mask;
}
